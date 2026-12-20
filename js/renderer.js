/**
 * High-craft 2D Canvas renderer for Hill Climb Racing.
 * Draws seamless parallax stage backgrounds, tiled cartoon terrain with scalloped
 * grassy/snowy/sandy crusts, roadside props, distance signs, best-record flags,
 * animated coil-spring suspension, vehicles, bobblehead driver, coins, fuel cans,
 * and iconic analog RPM/Boost dashboard dials.
 */
(function (HCR) {
  'use strict';

  const { PIXELS_PER_METER, TERRAIN_STEP } = HCR;

  class GameRenderer {
  constructor(canvas, assets) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.assets = assets;

    // Smooth camera state
    this.camX = 0;
    this.camY = 0;
    this.zoom = 1.0;
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.animTime = 0;
  }

  triggerShake(magnitude = 8, duration = 0.25) {
    this.shakeMag = Math.max(this.shakeMag, magnitude);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  snapCamera(vehicle, width, height) {
    const baseZoom = Math.min(1.05, Math.max(0.72, width / 1080));
    this.zoom = baseZoom;
    this.camX = vehicle.x + width * 0.16 / this.zoom;
    this.camY = vehicle.y - height * 0.04 / this.zoom;
  }

  render(dt, vehicle, terrain, stage, particles, bestRecordMeters, isPlaying) {
    this.animTime += dt;
    const ctx = this.ctx;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;

    if (this.canvas.width !== Math.floor(width * dpr) || this.canvas.height !== Math.floor(height * dpr)) {
      this.canvas.width = Math.floor(width * dpr);
      this.canvas.height = Math.floor(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Update smooth camera with look-ahead & airborne zoom-out
    const groundY = terrain.getHeightAt(vehicle.x);
    const heightAboveGround = Math.max(0, groundY - vehicle.y);
    const speed = Math.hypot(vehicle.vx, vehicle.vy);
    const responsiveBase = Math.min(1.06, Math.max(0.72, width / 1060));
    const dynamicZoomOut = Math.min(0.24, heightAboveGround * 0.00075 + speed * 0.00018);
    const targetZoom = responsiveBase * (1 - dynamicZoomOut);
    this.zoom += (targetZoom - this.zoom) * Math.min(1, dt * 3.2);

    const lookAheadX = width * 0.17 / this.zoom + Math.max(-40, Math.min(150, vehicle.vx * 0.28));
    const targetCamX = vehicle.x + lookAheadX;
    const targetCamY = vehicle.y - height * 0.04 / this.zoom + Math.min(55, heightAboveGround * 0.22);

    this.camX += (targetCamX - this.camX) * Math.min(1, dt * 7.5);
    this.camY += (targetCamY - this.camY) * Math.min(1, dt * 6.2);

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      const factor = Math.max(0, this.shakeTime * 4);
      shakeX = (Math.random() - 0.5) * this.shakeMag * factor;
      shakeY = (Math.random() - 0.5) * this.shakeMag * factor;
    }

    // 2. Render sky & seamless scrolling parallax backdrop
    this.renderBackdrop(ctx, width, height, stage);

    // 3. Enter world camera transform
    ctx.save();
    ctx.translate(width * 0.5 + shakeX, height * 0.54 + shakeY);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    const viewHalfW = (width * 0.55) / this.zoom + 160;
    const viewHalfH = (height * 0.65) / this.zoom + 240;
    const minVisibleX = this.camX - viewHalfW;
    const maxVisibleX = this.camX + viewHalfW;
    const bottomWorldY = this.camY + viewHalfH;

    // 4. Roadside props & signposts behind terrain rim
    this.renderRoadsideProps(ctx, terrain, minVisibleX, maxVisibleX);
    this.renderDistanceSigns(ctx, terrain, minVisibleX, maxVisibleX, bestRecordMeters);

    // 5. Layered textured Hill Climb Racing terrain
    this.renderTerrain(ctx, terrain, stage, minVisibleX, maxVisibleX, bottomWorldY);

    // 6. Collectibles (Coins & Fuel Cans)
    this.renderCollectibles(ctx, terrain, minVisibleX, maxVisibleX);

    // 7. Ground shadow & Vehicle + Suspension + Driver + Wheels
    this.renderVehicleShadow(ctx, vehicle, terrain);
    this.renderVehicle(ctx, vehicle);

    // 8. World-space particles & coin popups
    particles.renderWorld(ctx);

    ctx.restore(); // Exit world space

    // 9. Next-fuel offscreen arrow indicator when fuel is below 60%
    if (isPlaying && !vehicle.driverDown) {
      this.renderNextFuelHint(ctx, width, vehicle, terrain, maxVisibleX);
    }

    // 10. Big comic screen banners (BACKFLIP +1000, AIR TIME +1000, NEW RECORD!)
    particles.renderScreenBanners(ctx, width);

    ctx.restore();
  }

  renderBackdrop(ctx, width, height, stage) {
    // Base sky gradient fallback
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, stage.skyTop);
    grad.addColorStop(1, stage.skyBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const bg = this.assets.get(stage.bgSprite);
    if (!bg) return;

    // Cover screen height generously with subtle vertical parallax
    const drawH = Math.max(height * 1.08, 520);
    const drawW = (bg.width / bg.height) * drawH;
    const scrollX = (this.camX * 0.14) % drawW;
    const startX = -((scrollX + drawW) % drawW);

    // Gentle vertical parallax clamped cleanly
    const vShift = Math.max(-drawH * 0.08, Math.min(drawH * 0.06, -this.camY * 0.035));
    const drawY = height - drawH + vShift + drawH * 0.04;

    for (let x = startX; x < width + drawW; x += drawW) {
      ctx.drawImage(bg, x, drawY, drawW + 1, drawH);
    }
  }

  renderRoadsideProps(ctx, terrain, minX, maxX) {
    for (const prop of terrain.props) {
      if (prop.x < minX - 120 || prop.x > maxX + 120) continue;

      if (prop.type === 'rock') {
        // Moon crater boulder tilted gently with local terrain slope and seated firmly into surface
        const { tx, ty } = terrain.getTangentAndNormalAt(prop.x);
        const slopeAng = Math.atan2(ty, tx) * 0.55;
        ctx.save();
        ctx.translate(prop.x, prop.y + 14);
        ctx.rotate(slopeAng);
        ctx.scale(prop.scale, prop.scale);
        ctx.fillStyle = '#8b95a3';
        ctx.strokeStyle = '#252a33';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-26, 4);
        ctx.quadraticCurveTo(-22, -24, -4, -27);
        ctx.quadraticCurveTo(18, -28, 28, 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#b4becb';
        ctx.beginPath();
        ctx.ellipse(-6, -14, 7, 4, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }

      const spriteKey =
        prop.type === 'cactus'
          ? 'prop_cactus'
          : prop.type === 'snowpine'
          ? 'prop_snowpine'
          : 'jeep_props_tree';
      const img = this.assets.get(spriteKey);
      if (!img) continue;

      const h = (prop.type === 'cactus' ? 92 : 138) * prop.scale;
      const w = (img.width / img.height) * h;

      // Seat trunk firmly below terrain ridge so props never float on steep slopes
      ctx.save();
      ctx.translate(prop.x, prop.y + 16);
      if (prop.flip) ctx.scale(-1, 1);
      ctx.drawImage(img, -w * 0.5, -h, w, h);
      ctx.restore();
    }
  }

  renderDistanceSigns(ctx, terrain, minX, maxX, bestRecordMeters) {
    // 100m, 200m, 300m wooden signposts
    for (const sign of terrain.signs) {
      if (sign.x < minX - 80 || sign.x > maxX + 80) continue;
      ctx.save();
      ctx.translate(sign.x, sign.y + 14);

      // Wooden post
      ctx.fillStyle = '#8b572a';
      ctx.strokeStyle = '#1b120b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-5, -66, 10, 76, 3);
      ctx.fill();
      ctx.stroke();

      // Signboard
      ctx.fillStyle = '#fff5d6';
      ctx.strokeStyle = '#1b120b';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(-34, -88, 68, 32, 6);
      ctx.fill();
      ctx.stroke();

      // Red top stripe
      ctx.fillStyle = '#e53935';
      ctx.fillRect(-31, -85, 62, 7);

      ctx.fillStyle = '#1f160f';
      ctx.font = '900 15px "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${sign.meters}m`, 0, -68);

      ctx.restore();
    }

    // Personal Best Record fluttering flag!
    if (bestRecordMeters >= 15) {
      const fx = 60 + bestRecordMeters * PIXELS_PER_METER;
      if (fx >= minX - 80 && fx <= maxX + 80) {
        const fy = terrain.getHeightAt(fx) + 6;
        const wave = Math.sin(this.animTime * 6) * 4;
        ctx.save();
        ctx.translate(fx, fy);

        // Pole
        ctx.fillStyle = '#e2e8f0';
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.roundRect(-3, -96, 6, 100, 2);
        ctx.fill();
        ctx.stroke();

        // Golden finial ball
        ctx.fillStyle = '#ffd926';
        ctx.beginPath();
        ctx.arc(0, -98, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Fluttering pennant flag
        ctx.fillStyle = '#ff3b30';
        ctx.beginPath();
        ctx.moveTo(3, -93);
        ctx.quadraticCurveTo(32, -96 + wave, 62, -88 - wave * 0.6);
        ctx.lineTo(52, -76 - wave * 0.3);
        ctx.lineTo(62, -64 + wave * 0.5);
        ctx.quadraticCurveTo(32, -68 + wave, 3, -64);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffe033';
        ctx.font = '900 11px "Arial Black", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('BEST', 28, -78 + wave * 0.3);
        ctx.restore();
      }
    }
  }

  renderTerrain(ctx, terrain, stage, minX, maxX, bottomY) {
    const startIdx = Math.max(0, Math.floor(terrain.xToFloatIndex(minX)) - 1);
    const endIdx = Math.min(terrain.points.length - 1, Math.ceil(terrain.xToFloatIndex(maxX)) + 1);
    if (endIdx <= startIdx) return;

    // 1. Main underground polygon filled with seamless Nano Banana cartoon dirt/rock/ice tile
    ctx.save();
    ctx.beginPath();
    const firstX = terrain.indexToX(startIdx);
    ctx.moveTo(firstX, bottomY);
    for (let i = startIdx; i <= endIdx; i++) {
      ctx.lineTo(terrain.indexToX(i), terrain.points[i]);
    }
    ctx.lineTo(terrain.indexToX(endIdx), bottomY);
    ctx.closePath();

    const pat = this.assets.getPattern(ctx, stage.terrainSprite);
    ctx.fillStyle = pat || stage.fallbackDirt;
    ctx.fill();

    // Subtle top shadow right under the grass/snow crust for lush 2D depth
    ctx.clip();
    ctx.strokeStyle = 'rgba(20, 12, 6, 0.34)';
    ctx.lineWidth = stage.crustThickness + 16;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = startIdx; i <= endIdx; i++) {
      const x = terrain.indexToX(i);
      const y = terrain.points[i] + 10;
      if (i === startIdx) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();

    // 2. Scalloped overhanging top crust ribbon (signature smooth Hill Climb Racing look!)
    const thick = stage.crustThickness;
    const getScallop = (idx) => {
      if (stage.crustStyle === 'grass') {
        return Math.sin(idx * 1.15) * 4.2 + Math.cos(idx * 0.55) * 2.4;
      }
      if (stage.crustStyle === 'snow') {
        return Math.sin(idx * 1.1) * 4.5 + Math.cos(idx * 0.6) * 2.2;
      }
      return Math.sin(idx * 0.85) * 2.4;
    };

    const buildCrustPath = () => {
      ctx.beginPath();
      for (let i = startIdx; i <= endIdx; i++) {
        const x = terrain.indexToX(i);
        const y = terrain.points[i];
        if (i === startIdx) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let i = endIdx; i >= startIdx; i--) {
        const x = terrain.indexToX(i);
        const y = terrain.points[i] + thick + getScallop(i);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
    };

    // Fill & clip inner highlights/texture strictly inside the crust polygon so edges stay razor-clean
    ctx.save();
    buildCrustPath();
    ctx.fillStyle = stage.crustTop;
    ctx.fill();
    ctx.clip();

    // Glossy sunlit top highlight strip inside the crust
    ctx.strokeStyle = stage.crustHighlight;
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = startIdx; i <= endIdx; i++) {
      const x = terrain.indexToX(i);
      const y = terrain.points[i] + 3.5;
      if (i === startIdx) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Subtle world-locked surface texture details INSIDE the crust (never jittering on scroll!)
    if (stage.crustStyle === 'grass') {
      const firstMark = Math.ceil(startIdx / 2) * 2;
      ctx.strokeStyle = 'rgba(26, 118, 22, 0.36)';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      for (let i = firstMark; i <= endIdx; i += 2) {
        const x = terrain.indexToX(i);
        const y = terrain.points[i];
        const lean = ((i * 7) % 5) - 2;
        ctx.beginPath();
        ctx.moveTo(x - 1, y + 6);
        ctx.lineTo(x + lean, y + thick - 3);
        ctx.stroke();
      }
    } else if (stage.crustStyle === 'snow') {
      const firstMark = Math.ceil(startIdx / 3) * 3;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      for (let i = firstMark; i <= endIdx; i += 3) {
        const x = terrain.indexToX(i);
        const y = terrain.points[i] + 7;
        ctx.beginPath();
        ctx.ellipse(x, y, 8, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (stage.crustStyle === 'sand') {
      const firstMark = Math.ceil(startIdx / 3) * 3;
      ctx.fillStyle = 'rgba(180, 92, 18, 0.28)';
      for (let i = firstMark; i <= endIdx; i += 3) {
        const x = terrain.indexToX(i);
        const y = terrain.points[i] + 9 + ((i * 5) % 4);
        ctx.beginPath();
        ctx.ellipse(x, y, 7, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (stage.crustStyle === 'moon') {
      const firstMark = Math.ceil(startIdx / 3) * 3;
      ctx.fillStyle = 'rgba(68, 76, 88, 0.32)';
      for (let i = firstMark; i <= endIdx; i += 3) {
        const x = terrain.indexToX(i);
        const y = terrain.points[i] + 8 + ((i * 3) % 4);
        ctx.beginPath();
        ctx.ellipse(x, y, 5.5, 2.4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Darker underside shade right inside the bottom scalloped edge of the crust
    ctx.strokeStyle = stage.crustShadow;
    ctx.lineWidth = 6.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = startIdx; i <= endIdx; i++) {
      const x = terrain.indexToX(i);
      const y = terrain.points[i] + thick + getScallop(i) - 1;
      if (i === startIdx) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();

    // Bold dark cartoon top & bottom crust outlines!
    ctx.save();
    ctx.strokeStyle = '#1b140d';
    ctx.lineWidth = 4.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = startIdx; i <= endIdx; i++) {
      const x = terrain.indexToX(i);
      const y = terrain.points[i];
      if (i === startIdx) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.lineWidth = 2.8;
    ctx.beginPath();
    for (let i = startIdx; i <= endIdx; i++) {
      const x = terrain.indexToX(i);
      const y = terrain.points[i] + thick + getScallop(i);
      if (i === startIdx) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  renderCollectibles(ctx, terrain, minX, maxX) {
    const coinImg = this.assets.get('gold_coin');
    const fuelImg = this.assets.get('fuel_can');

    // Coins
    for (const coin of terrain.coins) {
      if (coin.collected || coin.x < minX - 40 || coin.x > maxX + 40) continue;
      const bob = Math.sin(this.animTime * 4.5 + coin.bobPhase) * 3.5;
      const size = coin.value >= 500 ? 40 : coin.value >= 100 ? 36 : coin.value >= 25 ? 33 : 30;

      ctx.save();
      ctx.translate(coin.x, coin.y + bob);

      // Subtle glow for high-value coins
      if (coin.value >= 100) {
        const glow = ctx.createRadialGradient(0, 0, size * 0.2, 0, 0, size * 0.85);
        glow.addColorStop(0, coin.value >= 500 ? 'rgba(255, 215, 0, 0.5)' : 'rgba(255, 230, 80, 0.32)');
        glow.addColorStop(1, 'rgba(255, 215, 0, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }

      if (coinImg) {
        ctx.drawImage(coinImg, -size * 0.5, -size * 0.5, size, size);
      } else {
        ctx.fillStyle = '#ffd926';
        ctx.strokeStyle = '#6b4200';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.48, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Stamp authentic Hill Climb Racing coin value right in center!
      const fontSize = coin.value >= 100 ? 11 : coin.value >= 25 ? 13 : 15;
      ctx.font = `900 ${fontSize}px "Arial Black", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#6b3e00';
      ctx.strokeText(String(coin.value), 0, 1);
      ctx.fillStyle = '#fff5b8';
      ctx.fillText(String(coin.value), 0, 1);

      ctx.restore();
    }

    // Fuel Cans
    for (const fuel of terrain.fuels) {
      if (fuel.collected || fuel.x < minX - 60 || fuel.x > maxX + 60) continue;
      const bob = Math.sin(this.animTime * 3.8 + fuel.bobPhase) * 4.5;
      const pulse = 1 + Math.sin(this.animTime * 5 + fuel.bobPhase) * 0.05;
      const size = 50;

      ctx.save();
      ctx.translate(fuel.x, fuel.y + bob);
      ctx.scale(pulse, pulse);

      // Warm beckoning glow aura so players always see fuel cans coming!
      const aura = ctx.createRadialGradient(0, 0, 8, 0, 0, 38);
      aura.addColorStop(0, 'rgba(255, 230, 80, 0.55)');
      aura.addColorStop(0.6, 'rgba(255, 65, 54, 0.25)');
      aura.addColorStop(1, 'rgba(255, 65, 54, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, 38, 0, Math.PI * 2);
      ctx.fill();

      if (fuelImg) {
        ctx.drawImage(fuelImg, -size * 0.5, -size * 0.5, size, size);
      } else {
        ctx.fillStyle = '#e53935';
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 3;
        ctx.fillRect(-16, -20, 32, 40);
        ctx.strokeRect(-16, -20, 32, 40);
      }

      ctx.restore();
    }
  }

  renderVehicleShadow(ctx, vehicle, terrain) {
    const gy = terrain.getHeightAt(vehicle.x);
    const dist = gy - vehicle.y;
    if (dist < 10 || dist > 230) return;

    const alpha = Math.max(0, 0.34 * (1 - (dist - 30) / 200));
    const spread = Math.max(36, 76 - dist * 0.16);
    const { tx, ty } = terrain.getTangentAndNormalAt(vehicle.x);
    const slopeAng = Math.atan2(ty, tx);

    ctx.save();
    ctx.translate(vehicle.x, gy + 2);
    ctx.rotate(slopeAng);
    ctx.fillStyle = `rgba(12, 8, 4, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, spread, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  renderVehicle(ctx, vehicle) {
    const v = vehicle.vehicleDef;
    const chassisImg = this.assets.get(v.chassisSprite);
    const wheelImg = this.assets.get(v.wheelSprite);
    const c = Math.cos(vehicle.angle);
    const s = Math.sin(vehicle.angle);

    // 1. Draw coil-spring suspension struts between chassis mount and each wheel hub!
    for (const w of vehicle.wheels) {
      const mx = vehicle.x + w.mountX * c - w.mountY * s;
      const my = vehicle.y + w.mountX * s + w.mountY * c;
      this.drawCoilSpringStrut(ctx, mx, my, w.worldX, w.worldY, v.id === 'monster' ? 11 : 8);
    }

    // 2. For Jeep (open cockpit), draw driver seated INSIDE before drawing the Jeep body shell!
    if (!v.driver.drawInFrontOfChassis) {
      this.renderDriver(ctx, vehicle);
    }

    // 3. Draw chassis sprite in vehicle local frame
    ctx.save();
    ctx.translate(vehicle.x, vehicle.y);
    ctx.rotate(vehicle.angle);

    if (chassisImg) {
      ctx.drawImage(
        chassisImg,
        v.chassisOffsetX - v.chassisWidth * 0.5,
        v.chassisOffsetY - v.chassisHeight * 0.5,
        v.chassisWidth,
        v.chassisHeight
      );
    } else {
      ctx.fillStyle = '#e53935';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 3;
      ctx.fillRect(-65, -24, 130, 44);
      ctx.strokeRect(-65, -24, 130, 44);
    }
    ctx.restore();

    // 4. For Motocross Bike & Monster Truck cab window, draw driver over/in cab!
    if (v.driver.drawInFrontOfChassis) {
      this.renderDriver(ctx, vehicle);
    }

    // 5. Draw spinning tires on top of axle struts
    for (const w of vehicle.wheels) {
      ctx.save();
      ctx.translate(w.worldX, w.worldY);
      ctx.rotate(w.angle);
      const d = w.radius * 2.08;
      if (wheelImg) {
        ctx.drawImage(wheelImg, -d * 0.5, -d * 0.5, d, d);
      } else {
        ctx.fillStyle = '#222';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, w.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawCoilSpringStrut(ctx, x1, y1, x2, y2, width) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const ang = Math.atan2(dy, dx);

    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(ang);

    // Center hydraulic piston shaft
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len, 0);
    ctx.stroke();

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len, 0);
    ctx.stroke();

    // Iconic zig-zag metallic coil spring!
    const coils = 4;
    const startX = len * 0.12;
    const endX = len * 0.85;
    const span = endX - startX;

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const drawZigZag = (color, lw) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(startX, 0);
      for (let i = 0; i < coils; i++) {
        const px1 = startX + ((i + 0.25) / coils) * span;
        const px2 = startX + ((i + 0.75) / coils) * span;
        ctx.lineTo(px1, -width);
        ctx.lineTo(px2, width);
      }
      ctx.lineTo(endX, 0);
      ctx.stroke();
    };

    drawZigZag('#111111', 5.2);
    drawZigZag('#f1f5f9', 2.4);

    ctx.restore();
  }

  renderDriver(ctx, vehicle) {
    const v = vehicle.vehicleDef;
    const d = v.driver;
    const headImg = this.assets.get('driver_head');

    ctx.save();
    ctx.translate(vehicle.x, vehicle.y);
    ctx.rotate(vehicle.angle);

    if (d.insideCab) {
      // Monster Truck: iconic red-cap driver grinning right inside the cab window!
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(-10, -54, 34, 24, 5);
      ctx.clip();

      // Subtle dark interior backdrop
      ctx.fillStyle = '#25313d';
      ctx.fillRect(-12, -56, 38, 28);

      // Shoulders
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-4, -36, 18, 18, 6);
      ctx.fill();
      ctx.stroke();

      // Bobbling head peeking out the side window
      ctx.save();
      ctx.translate(d.neckX, d.neckY + 5);
      ctx.rotate(vehicle.headTilt * 0.65);
      const sz = d.headSpriteSize;
      if (headImg) {
        ctx.drawImage(headImg, -sz * 0.5, -sz * 0.78, sz, sz);
      }
      ctx.restore();

      // Diagonal cartoon window glare over cab glass
      ctx.fillStyle = 'rgba(200, 235, 255, 0.2)';
      ctx.beginPath();
      ctx.moveTo(-2, -54);
      ctx.lineTo(10, -54);
      ctx.lineTo(-4, -30);
      ctx.lineTo(-12, -30);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.restore();
      return;
    }

    // Open-cockpit driver (Jeep & Motocross Bike) — bold black-outlined cartoon Bill!
    // 1. Legs (visible on Motocross Bike)
    if (v.id === 'bike') {
      // Denim jeans leg & riding boot
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const drawLeg = (color, lw) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(d.torsoX - 4, d.torsoY + 12);
        ctx.lineTo(d.torsoX + 16, d.torsoY + 22);
        ctx.lineTo(d.torsoX + 12, d.torsoY + 40);
        ctx.stroke();
      };
      drawLeg('#111111', 15);
      drawLeg('#2c5aa0', 10);

      // Boot
      ctx.fillStyle = '#3b2416';
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(d.torsoX + 7, d.torsoY + 35, 16, 9, 4);
      ctx.fill();
      ctx.stroke();
    }

    // 2. Torso (classic HCR white tee + blue/gray overalls strap)
    ctx.save();
    ctx.translate(d.torsoX, d.torsoY);
    ctx.rotate(d.leanAngle + vehicle.headTilt * 0.14);

    // Shirt body
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-10, -21, 20, 28, 8);
    ctx.fill();
    ctx.stroke();

    // Denim overall strap & brass button
    ctx.fillStyle = '#3366aa';
    ctx.beginPath();
    ctx.roundRect(-6, -19, 8, 25, 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffd926';
    ctx.beginPath();
    ctx.arc(-2, -6, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. Arm reaching smoothly from shoulder to steering wheel / handlebars
    const shX = d.torsoX + 2;
    const shY = d.torsoY - 13;
    const elX = (shX + d.armTargetX) * 0.48;
    const elY = (shY + d.armTargetY) * 0.5 + 7;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const drawArm = (color, lw) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.lineTo(elX, elY);
      ctx.lineTo(d.armTargetX, d.armTargetY);
      ctx.stroke();
    };
    drawArm('#111111', 11.5);
    drawArm('#f6be92', 6.8);

    // Short t-shirt sleeve cap
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(shX + 1, shY + 1, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Brown leather driving glove gripping steering wheel / bars
    ctx.fillStyle = '#784421';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(d.armTargetX, d.armTargetY, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 4. Springy bobblehead with iconic backwards red baseball cap!
    ctx.save();
    ctx.translate(d.neckX, d.neckY);
    ctx.rotate(vehicle.headTilt);

    // Stubby cartoon neck bridge
    ctx.fillStyle = '#f6be92';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2.5;
    ctx.fillRect(-4.5, -5, 9, 10);
    ctx.strokeRect(-4.5, -5, 9, 10);

    const sz = d.headSpriteSize;
    if (headImg) {
      ctx.drawImage(headImg, -sz * 0.52, -sz * 0.86, sz, sz);
    } else {
      ctx.fillStyle = '#f6be92';
      ctx.beginPath();
      ctx.arc(0, -14, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
  }

  renderNextFuelHint(ctx, width, vehicle, terrain, maxVisibleX) {
    const fuelPct = vehicle.fuel / vehicle.maxFuel;
    if (fuelPct > 0.65) return;

    // Find next uncollected fuel can ahead of the player
    let nextFuel = null;
    for (const f of terrain.fuels) {
      if (!f.collected && f.x > vehicle.x + 60) {
        nextFuel = f;
        break;
      }
    }
    if (!nextFuel || nextFuel.x <= maxVisibleX - 40) return;

    const metersAway = Math.max(1, Math.round((nextFuel.x - vehicle.x) / PIXELS_PER_METER));
    const urgent = fuelPct < 0.25;
    const pulse = urgent ? 0.85 + Math.sin(this.animTime * 12) * 0.15 : 1;

    ctx.save();
    ctx.globalAlpha = pulse;
    const pillW = 114;
    const pillH = 38;
    const x = width - pillW - 14;
    const y = 78;

    ctx.fillStyle = urgent ? 'rgba(220, 38, 38, 0.92)' : 'rgba(24, 24, 28, 0.78)';
    ctx.strokeStyle = urgent ? '#ffe033' : '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(x, y, pillW, pillH, 10);
    ctx.fill();
    ctx.stroke();

    const fuelImg = this.assets.get('fuel_can');
    if (fuelImg) {
      ctx.drawImage(fuelImg, x + 7, y + 5, 26, 26);
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 15px "Arial Black", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${metersAway}m ▶`, x + 38, y + pillH * 0.52);
    ctx.restore();
  }
}

/**
 * Renders the iconic Hill Climb Racing bottom-center twin analog gauges
 * (RPM Tachometer & Boost Dial) on crisp small canvases.
 */
function drawAnalogGauge(canvas, valueNorm, label, isBoost = false) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 88;
  const h = canvas.clientHeight || 88;
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.5;
  const r = Math.min(w, h) * 0.45;

  // Metallic chrome outer bezel
  const bezelGrad = ctx.createLinearGradient(0, 0, w, h);
  bezelGrad.addColorStop(0, '#f8fafc');
  bezelGrad.addColorStop(0.45, '#64748b');
  bezelGrad.addColorStop(0.8, '#cbd5e1');
  bezelGrad.addColorStop(1, '#334155');
  ctx.fillStyle = bezelGrad;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Dark dial face
  const faceGrad = ctx.createRadialGradient(cx, cy - r * 0.25, 2, cx, cy, r);
  faceGrad.addColorStop(0, '#2c3440');
  faceGrad.addColorStop(1, '#11161d');
  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 2.5, 0, Math.PI * 2);
  ctx.fill();

  const startAng = Math.PI * 0.78;
  const endAng = Math.PI * 2.22;
  const span = endAng - startAng;

  // Colored power zones (green -> yellow -> red)
  const zones = isBoost
    ? [
        [0, 0.55, '#38bdf8'],
        [0.55, 0.82, '#fbbf24'],
        [0.82, 1.0, '#ef4444'],
      ]
    : [
        [0, 0.55, '#4ade80'],
        [0.55, 0.8, '#facc15'],
        [0.8, 1.0, '#ef4444'],
      ];

  for (const [z0, z1, col] of zones) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 9, startAng + span * z0, startAng + span * z1);
    ctx.stroke();
  }

  // Tick marks
  const ticks = 8;
  for (let i = 0; i <= ticks; i++) {
    const a = startAng + (span * i) / ticks;
    const inner = i % 2 === 0 ? r - 15 : r - 12;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = i % 2 === 0 ? 2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
    ctx.stroke();
  }

  // Label
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '900 9px "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, cy + r * 0.48);

  // Red glowing needle
  const clamped = Math.max(0, Math.min(1.05, valueNorm));
  const needleAng = startAng + span * clamped;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(needleAng);
  ctx.fillStyle = '#ff3b30';
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-6, -2.5);
  ctx.lineTo(r - 9, 0);
  ctx.lineTo(-6, 2.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Center chrome cap
  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Subtle top glass shine
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.ellipse(cx, cy - r * 0.42, r * 0.56, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

  HCR.GameRenderer = GameRenderer;
  HCR.drawAnalogGauge = drawAnalogGauge;
})(window.HCR = window.HCR || {});
