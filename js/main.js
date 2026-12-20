/**
 * Main controller and game loop for Hill Climb Racing (登山赛车).
 * Orchestrates asset loading, state machine, keyboard/touch pedal input,
 * HUD gauges, garage upgrades, stage/vehicle unlocks, and run summaries.
 */
(function (HCR) {
  'use strict';

  const {
    AssetStore,
    SoundEngine,
    ParticleSystem,
    VehiclePhysics,
    GameRenderer,
    drawAnalogGauge,
    STAGES,
    getStageById,
    SaveManager,
    Terrain,
    VEHICLES,
    getVehicleById,
    getUpgradeCost,
  } = HCR;

const STATE = {
  LOADING: 'LOADING',
  MENU: 'MENU',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  ENDING: 'ENDING', // brief comedic settle after Driver Down or Out of Fuel
  GAMEOVER: 'GAMEOVER',
};

class HillClimbApp {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.assets = new AssetStore();
    this.audio = new SoundEngine();
    this.particles = new ParticleSystem();
    this.save = new SaveManager();
    this.renderer = new GameRenderer(this.canvas, this.assets);

    this.state = STATE.LOADING;
    this.activeTab = 'stages';

    // Active run world objects
    this.stage = getStageById(this.save.data.selectedStage);
    this.vehicleDef = getVehicleById(this.save.data.selectedVehicle);
    this.terrain = null;
    this.vehicle = null;

    this.runStartBest = 0;
    this.brokeRecordThisRun = false;
    this.endReason = 'driver_down';
    this.endDelayTimer = 0;

    // Input state (supports simultaneous keyboard + multi-touch pointers)
    this.keyInput = { gas: false, brake: false };
    this.pointerInput = { gas: false, brake: false };

    this.cacheDom();
    this.bindEvents();
    this.boot();
  }

  cacheDom() {
    this.dom = {
      loadingOverlay: document.getElementById('loading-overlay'),
      loadingBarFill: document.getElementById('loading-bar-fill'),
      loadingText: document.getElementById('loading-text'),

      hudLayer: document.getElementById('hud-layer'),
      fuelWidget: document.getElementById('fuel-widget'),
      fuelBarFill: document.getElementById('fuel-bar-fill'),
      fuelLowTag: document.getElementById('fuel-low-tag'),
      hudCoins: document.getElementById('hud-coins'),
      hudDistance: document.getElementById('hud-distance'),
      hudBest: document.getElementById('hud-best'),
      btnMute: document.getElementById('btn-mute'),
      btnQuickRestart: document.getElementById('btn-quick-restart'),
      btnPause: document.getElementById('btn-pause'),
      pedalBrake: document.getElementById('pedal-brake'),
      pedalGas: document.getElementById('pedal-gas'),
      gaugeRpm: document.getElementById('gauge-rpm'),
      gaugeBoost: document.getElementById('gauge-boost'),

      menuOverlay: document.getElementById('menu-overlay'),
      menuCoins: document.getElementById('menu-coins'),
      menuBtnMute: document.getElementById('menu-btn-mute'),
      liveStageLabel: document.getElementById('live-stage-label'),
      liveVehicleLabel: document.getElementById('live-vehicle-label'),
      btnStartRun: document.getElementById('btn-start-run'),
      dockTabs: Array.from(document.querySelectorAll('.dock-tab')),
      dockPanels: {
        stages: document.getElementById('tab-stages'),
        vehicles: document.getElementById('tab-vehicles'),
        tune: document.getElementById('tab-tune'),
      },
      stagesGrid: document.getElementById('stages-grid'),
      vehiclesGrid: document.getElementById('vehicles-grid'),
      tuneGrid: document.getElementById('tune-grid'),

      pauseOverlay: document.getElementById('pause-overlay'),
      btnResume: document.getElementById('btn-resume'),
      btnPauseRestart: document.getElementById('btn-pause-restart'),
      btnPauseMenu: document.getElementById('btn-pause-menu'),

      gameoverOverlay: document.getElementById('gameover-overlay'),
      goBadge: document.getElementById('go-badge'),
      goTitle: document.getElementById('go-title'),
      goNewRecord: document.getElementById('go-new-record'),
      goDistance: document.getElementById('go-distance'),
      goBest: document.getElementById('go-best'),
      goRunCoins: document.getElementById('go-run-coins'),
      goFlips: document.getElementById('go-flips'),
      goTotalCoins: document.getElementById('go-total-coins'),
      btnRetry: document.getElementById('btn-retry'),
      btnGoTune: document.getElementById('btn-go-tune'),
      btnGoMenu: document.getElementById('btn-go-menu'),
    };
  }

  async boot() {
    this.audio.setMuted(Boolean(this.save.data.muted));
    this.syncMuteIcons();

    await this.assets.loadAll((progress) => {
      this.dom.loadingBarFill.style.width = `${Math.round(progress * 100)}%`;
      this.dom.loadingText.textContent = `正在加载卡通贴图与赛车资源... ${Math.round(progress * 100)}%`;
    });

    this.dom.loadingOverlay.classList.add('hidden');

    // Optional URL preview params for testing/showcasing specific stages & vehicles
    const params = new URLSearchParams(window.location.search);
    if (params.has('preview')) {
      // Do not overwrite user's real localStorage during automated preview screenshots
      this.save.save = () => {};
    }
    const qStage = params.get('stage');
    const qVehicle = params.get('vehicle');
    if (qStage && STAGES.some((s) => s.id === qStage)) {
      this.save.data.selectedStage = qStage;
    }
    if (qVehicle && VEHICLES.some((v) => v.id === qVehicle)) {
      this.save.data.selectedVehicle = qVehicle;
    }

    this.setupWorldForSelection();
    if (params.get('preview') === 'play') {
      this.startRun();
      // Optionally advance a bit down the hill with gas held to inspect mid-run action
      const steps = parseInt(params.get('steps') || '0', 10);
      for (let i = 0; i < steps; i++) {
        this.vehicle.step(1 / 60, { gas: true, brake: false }, this.particles, null);
        this.particles.update(1 / 60);
      }
      if (steps > 0) {
        const w = this.canvas.clientWidth || window.innerWidth;
        const h = this.canvas.clientHeight || window.innerHeight;
        this.renderer.snapCamera(this.vehicle, w, h);
        this.syncHud();
      }
    } else if (params.get('preview') === 'tune') {
      this.enterMenu('tune');
    } else {
      this.enterMenu('stages');
    }

    this.lastFrameTime = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  setupWorldForSelection() {
    this.stage = getStageById(this.save.data.selectedStage);
    this.vehicleDef = getVehicleById(this.save.data.selectedVehicle);
    this.terrain = new Terrain(this.stage);
    this.particles.clear();

    const upgrades = this.save.getUpgrades(this.vehicleDef.id);
    this.runStartBest = this.save.getBestDistance(this.stage.id);
    this.brokeRecordThisRun = false;

    this.vehicle = new VehiclePhysics(
      this.vehicleDef,
      this.stage,
      upgrades,
      this.terrain,
      {
        onCoinCollected: (val) => {
          this.save.addCoins(val);
        },
        onBonusCoins: (val) => {
          this.save.addCoins(val);
        },
        onDriverDown: () => {
          this.renderer.triggerShake(13, 0.38);
          this.triggerRunEnd('driver_down');
        },
        onOutOfFuel: () => {
          this.particles.addScreenBanner('OUT OF FUEL!', '燃油耗尽！', '#f59e0b');
          this.triggerRunEnd('out_of_fuel');
        },
      }
    );

    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.snapCamera(this.vehicle, w, h);
    this.updateMenuLabels();
  }

  enterMenu(tab = this.activeTab) {
    this.state = STATE.MENU;
    this.audio.stopEngine();
    this.clearInputs();

    this.dom.hudLayer.classList.add('hidden');
    this.dom.pauseOverlay.classList.add('hidden');
    this.dom.gameoverOverlay.classList.add('hidden');
    this.dom.menuOverlay.classList.remove('hidden');

    this.setupWorldForSelection();
    this.setActiveTab(tab);
    this.renderGarageUI();
  }

  startRun() {
    this.audio.init();
    this.audio.playClick();
    this.clearInputs();
    this.setupWorldForSelection();

    this.state = STATE.PLAYING;
    this.dom.menuOverlay.classList.add('hidden');
    this.dom.pauseOverlay.classList.add('hidden');
    this.dom.gameoverOverlay.classList.add('hidden');
    this.dom.hudLayer.classList.remove('hidden');

    this.audio.startEngine(this.vehicleDef.id);
    this.syncHud();
  }

  pauseRun() {
    if (this.state !== STATE.PLAYING) return;
    this.state = STATE.PAUSED;
    this.clearInputs();
    this.audio.stopEngine();
    this.dom.pauseOverlay.classList.remove('hidden');
  }

  resumeRun() {
    if (this.state !== STATE.PAUSED) return;
    this.audio.playClick();
    this.state = STATE.PLAYING;
    this.dom.pauseOverlay.classList.add('hidden');
    this.audio.startEngine(this.vehicleDef.id);
  }

  triggerRunEnd(reason) {
    if (this.state !== STATE.PLAYING) return;
    this.state = STATE.ENDING;
    this.endReason = reason;
    this.endDelayTimer = reason === 'driver_down' ? 1.35 : 0.9;
    this.clearInputs();
    this.audio.stopEngine();
  }

  showGameOverModal() {
    this.state = STATE.GAMEOVER;
    const dist = this.vehicle.maxDistanceMeters;
    const isNewRecord = this.save.recordDistance(this.stage.id, dist) && dist >= 10;
    const best = this.save.getBestDistance(this.stage.id);

    if (this.endReason === 'out_of_fuel') {
      this.dom.goBadge.textContent = 'OUT OF FUEL!';
      this.dom.goBadge.classList.add('fuel');
      this.dom.goTitle.textContent = '燃油耗尽啦！';
    } else {
      this.dom.goBadge.textContent = 'DRIVER DOWN!';
      this.dom.goBadge.classList.remove('fuel');
      this.dom.goTitle.textContent = '翻车撞头啦！';
    }

    this.dom.goNewRecord.classList.toggle('hidden', !isNewRecord);
    this.dom.goDistance.textContent = `${dist}m`;
    this.dom.goBest.textContent = `${best}m`;
    this.dom.goRunCoins.textContent = `+${this.vehicle.runCoins.toLocaleString()}`;
    this.dom.goFlips.textContent = `${this.vehicle.flipsCount} 次`;
    this.dom.goTotalCoins.textContent = this.save.data.coins.toLocaleString();

    this.dom.gameoverOverlay.classList.remove('hidden');
  }

  clearInputs() {
    this.keyInput.gas = false;
    this.keyInput.brake = false;
    this.pointerInput.gas = false;
    this.pointerInput.brake = false;
    this.syncPedalVisuals();
  }

  getActiveInput() {
    return {
      gas: this.keyInput.gas || this.pointerInput.gas,
      brake: this.keyInput.brake || this.pointerInput.brake,
    };
  }

  syncPedalVisuals() {
    const inp = this.getActiveInput();
    this.dom.pedalGas.classList.toggle('pressed', inp.gas);
    this.dom.pedalBrake.classList.toggle('pressed', inp.brake);
  }

  toggleMute() {
    const next = !this.audio.muted;
    this.audio.setMuted(next);
    this.save.data.muted = next;
    this.save.save();
    this.syncMuteIcons();
    if (!next) this.audio.playClick();
  }

  syncMuteIcons() {
    const svgOn = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
    const svgOff = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
    const html = this.audio.muted ? svgOff : svgOn;
    this.dom.btnMute.innerHTML = html;
    this.dom.menuBtnMute.innerHTML = html;
  }

  setActiveTab(tab) {
    this.activeTab = tab;
    this.dom.dockTabs.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    Object.entries(this.dom.dockPanels).forEach(([k, el]) => {
      el.classList.toggle('active', k === tab);
    });
  }

  updateMenuLabels() {
    this.dom.menuCoins.textContent = this.save.data.coins.toLocaleString();
    this.dom.liveStageLabel.textContent = `${this.stage.name} (${this.stage.enName})`;
    this.dom.liveVehicleLabel.textContent = `${this.vehicleDef.name}`;
  }

  renderGarageUI() {
    this.updateMenuLabels();
    const coins = this.save.data.coins;

    // 1. Render Stage Cards
    this.dom.stagesGrid.innerHTML = '';
    for (const st of STAGES) {
      const unlocked = this.save.data.unlockedStages.includes(st.id);
      const selected = this.save.data.selectedStage === st.id;
      const best = this.save.getBestDistance(st.id);

      const card = document.createElement('div');
      card.className = `select-card ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''}`;
      card.innerHTML = `
        <div class="card-thumb" style="background-image: url('assets/sprites/${st.bgSprite}.png')">
          <span class="card-tag ${unlocked ? '' : 'locked-tag'}">
            ${unlocked ? (selected ? '✓ 已选' : '已解锁') : `<img src="assets/sprites/gold_coin.png" class="inline-coin-icon" alt="" /> ${st.cost.toLocaleString()}`}
          </span>
        </div>
        <div class="card-body">
          <div class="card-title-row">
            <span class="card-name">${st.name}</span>
            <span class="card-meta">最佳 ${best}m</span>
          </div>
          <p class="card-desc">${st.description}</p>
        </div>
      `;

      card.addEventListener('click', () => {
        this.audio.init();
        if (unlocked) {
          this.audio.playClick();
          this.save.data.selectedStage = st.id;
          this.save.save();
          this.setupWorldForSelection();
          this.renderGarageUI();
        } else if (coins >= st.cost) {
          this.save.spendCoins(st.cost);
          this.save.data.unlockedStages.push(st.id);
          this.save.data.selectedStage = st.id;
          this.save.save();
          this.audio.playUpgrade();
          this.setupWorldForSelection();
          this.renderGarageUI();
        } else {
          this.audio.playLowFuelBeep();
          card.animate([{ transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(0)' }], { duration: 180 });
        }
      });

      this.dom.stagesGrid.appendChild(card);
    }

    // 2. Render Vehicle Cards
    this.dom.vehiclesGrid.innerHTML = '';
    for (const vh of VEHICLES) {
      const unlocked = this.save.data.unlockedVehicles.includes(vh.id);
      const selected = this.save.data.selectedVehicle === vh.id;

      const card = document.createElement('div');
      card.className = `select-card ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''}`;
      card.innerHTML = `
        <div class="card-thumb vehicle-thumb-bg">
          <img src="assets/sprites/${vh.chassisSprite}.png" alt="${vh.name}" class="vehicle-preview-img" />
          <span class="card-tag ${unlocked ? '' : 'locked-tag'}">
            ${unlocked ? (selected ? '✓ 驾驶中' : '已拥有') : `<img src="assets/sprites/gold_coin.png" class="inline-coin-icon" alt="" /> ${vh.cost.toLocaleString()}`}
          </span>
        </div>
        <div class="card-body">
          <div class="card-title-row">
            <span class="card-name">${vh.name}</span>
            <span class="card-meta">${vh.enName}</span>
          </div>
          <p class="card-desc">${vh.description}</p>
        </div>
      `;

      card.addEventListener('click', () => {
        this.audio.init();
        if (unlocked) {
          this.audio.playClick();
          this.save.data.selectedVehicle = vh.id;
          this.save.save();
          this.setupWorldForSelection();
          this.renderGarageUI();
        } else if (coins >= vh.cost) {
          this.save.spendCoins(vh.cost);
          this.save.data.unlockedVehicles.push(vh.id);
          this.save.data.selectedVehicle = vh.id;
          this.save.save();
          this.audio.playUpgrade();
          this.setupWorldForSelection();
          this.renderGarageUI();
        } else {
          this.audio.playLowFuelBeep();
          card.animate([{ transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(0)' }], { duration: 180 });
        }
      });

      this.dom.vehiclesGrid.appendChild(card);
    }

    // 3. Render Upgrade / Tune Cards for currently selected vehicle
    this.dom.tuneGrid.innerHTML = '';
    const levels = this.save.getUpgrades(this.vehicleDef.id);
    for (const upg of this.vehicleDef.upgrades) {
      const lv = levels[upg.key] || 1;
      const cost = getUpgradeCost(upg, lv);
      const isMax = cost === null;
      const canAfford = !isMax && coins >= cost;

      let segHtml = '';
      for (let i = 1; i <= upg.maxLevel; i++) {
        segHtml += `<span class="tune-seg ${i <= lv ? 'filled' : ''}"></span>`;
      }

      const card = document.createElement('div');
      card.className = 'tune-card';
      card.innerHTML = `
        <div class="tune-top">
          <span class="tune-title"><span>${upg.icon}</span> ${upg.name}</span>
          <span class="tune-level">Lv.${lv} / ${upg.maxLevel}</span>
        </div>
        <p class="tune-desc">${upg.desc}</p>
        <div class="tune-segments">${segHtml}</div>
        <button class="btn-upgrade ${isMax ? 'maxed' : ''}" ${!canAfford ? 'disabled' : ''}>
          ${isMax ? '★ 已满级 MAX' : `<img src="assets/sprites/gold_coin.png" class="inline-coin-icon" alt="" /> 升级 (${cost.toLocaleString()})`}
        </button>
      `;

      const btn = card.querySelector('.btn-upgrade');
      btn.addEventListener('click', () => {
        if (!canAfford) return;
        this.audio.init();
        if (this.save.spendCoins(cost)) {
          levels[upg.key] = lv + 1;
          this.save.save();
          this.audio.playUpgrade();
          this.setupWorldForSelection();
          this.renderGarageUI();
        }
      });

      this.dom.tuneGrid.appendChild(card);
    }
  }

  bindEvents() {
    // Keyboard controls
    window.addEventListener('keydown', (e) => {
      if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        this.keyInput.gas = true;
        this.syncPedalVisuals();
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ArrowDown' || e.code === 'KeyS') {
        this.keyInput.brake = true;
        this.syncPedalVisuals();
      } else if (e.code === 'KeyR' && (this.state === STATE.PLAYING || this.state === STATE.PAUSED || this.state === STATE.GAMEOVER)) {
        this.startRun();
      } else if (e.code === 'KeyP' || e.code === 'Escape') {
        if (this.state === STATE.PLAYING) this.pauseRun();
        else if (this.state === STATE.PAUSED) this.resumeRun();
      } else if (e.code === 'Space' || e.code === 'Enter') {
        if (this.state === STATE.MENU) {
          e.preventDefault();
          this.startRun();
        } else if (this.state === STATE.GAMEOVER) {
          e.preventDefault();
          this.startRun();
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        this.keyInput.gas = false;
        this.syncPedalVisuals();
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ArrowDown' || e.code === 'KeyS') {
        this.keyInput.brake = false;
        this.syncPedalVisuals();
      }
    });

    window.addEventListener('blur', () => this.clearInputs());

    // Multi-touch & mouse pedal bindings
    const bindPedal = (el, key) => {
      const activePointers = new Set();
      const setState = () => {
        this.pointerInput[key] = activePointers.size > 0;
        this.syncPedalVisuals();
      };

      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.audio.init();
        el.setPointerCapture(e.pointerId);
        activePointers.add(e.pointerId);
        setState();
      });

      const release = (e) => {
        activePointers.delete(e.pointerId);
        setState();
      };

      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', release);
    };

    bindPedal(this.dom.pedalGas, 'gas');
    bindPedal(this.dom.pedalBrake, 'brake');

    // Menu & Dock navigation
    this.dom.dockTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.init();
        this.audio.playClick();
        this.setActiveTab(btn.dataset.tab);
      });
    });

    this.dom.btnStartRun.addEventListener('click', () => this.startRun());
    this.dom.btnMute.addEventListener('click', () => this.toggleMute());
    this.dom.menuBtnMute.addEventListener('click', () => this.toggleMute());
    this.dom.btnQuickRestart.addEventListener('click', () => this.startRun());
    this.dom.btnPause.addEventListener('click', () => this.pauseRun());

    this.dom.btnResume.addEventListener('click', () => this.resumeRun());
    this.dom.btnPauseRestart.addEventListener('click', () => this.startRun());
    this.dom.btnPauseMenu.addEventListener('click', () => {
      this.audio.playClick();
      this.enterMenu('stages');
    });

    this.dom.btnRetry.addEventListener('click', () => this.startRun());
    this.dom.btnGoTune.addEventListener('click', () => {
      this.audio.playClick();
      this.enterMenu('tune');
    });
    this.dom.btnGoMenu.addEventListener('click', () => {
      this.audio.playClick();
      this.enterMenu('stages');
    });
  }

  syncHud() {
    if (!this.vehicle) return;
    const fuelPct = Math.max(0, Math.min(1, this.vehicle.fuel / this.vehicle.maxFuel));
    this.dom.fuelBarFill.style.width = `${(fuelPct * 100).toFixed(1)}%`;

    const isLow = fuelPct < 0.25;
    const isWarn = fuelPct >= 0.25 && fuelPct < 0.5;
    this.dom.fuelBarFill.classList.toggle('danger', isLow);
    this.dom.fuelBarFill.classList.toggle('warn', isWarn);
    this.dom.fuelWidget.classList.toggle('low-fuel', isLow);
    this.dom.fuelLowTag.classList.toggle('hidden', !isLow);

    this.dom.hudCoins.textContent = this.save.data.coins.toLocaleString();
    this.dom.hudDistance.textContent = `${this.vehicle.distanceMeters}m`;

    const liveBest = Math.max(this.runStartBest, this.vehicle.maxDistanceMeters);
    if (!this.brokeRecordThisRun && this.runStartBest >= 15 && this.vehicle.maxDistanceMeters > this.runStartBest) {
      this.brokeRecordThisRun = true;
      this.audio.playTrickBonus();
      this.particles.addScreenBanner('NEW RECORD!', `突破 ${this.runStartBest}m 纪录！`, '#4ade80');
    }

    if (this.brokeRecordThisRun) {
      this.dom.hudBest.textContent = `🏆 新纪录 ${liveBest}m`;
      this.dom.hudBest.classList.add('record-broken');
    } else {
      this.dom.hudBest.textContent = `最佳 ${liveBest}m`;
      this.dom.hudBest.classList.remove('record-broken');
    }

    // Update iconic twin analog chrome dials
    drawAnalogGauge(this.dom.gaugeRpm, this.vehicle.rpm, 'RPM', false);
    drawAnalogGauge(this.dom.gaugeBoost, this.vehicle.boost, 'BOOST', true);
  }

  loop(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    if (this.vehicle && this.terrain) {
      if (this.state === STATE.MENU) {
        // Gentle idle settle on the starting hill so the vehicle looks alive in the menu!
        this.vehicle.step(dt, { gas: false, brake: false }, this.particles, null);
        this.vehicle.fuel = this.vehicle.maxFuel; // Keep fuel topped off while idling in menu
        this.particles.update(dt);
      } else if (this.state === STATE.PLAYING) {
        const inp = this.getActiveInput();
        this.vehicle.step(dt, inp, this.particles, this.audio);
        this.particles.update(dt);
        this.syncHud();
      } else if (this.state === STATE.ENDING) {
        // Dramatic slight slow-motion settle after Driver Down or Out of Fuel
        this.vehicle.step(dt * 0.55, { gas: false, brake: false }, this.particles, null);
        this.particles.update(dt * 0.7);
        this.syncHud();
        this.endDelayTimer -= dt;
        if (this.endDelayTimer <= 0) {
          this.showGameOverModal();
        }
      }

      this.renderer.render(
        dt,
        this.vehicle,
        this.terrain,
        this.stage,
        this.particles,
        this.runStartBest,
        this.state === STATE.PLAYING
      );
    }

    requestAnimationFrame((t) => this.loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__hcrApp = new HillClimbApp();
});
})(window.HCR = window.HCR || {});
