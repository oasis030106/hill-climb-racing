/**
 * Persistent player progression stored in localStorage:
 * coins, unlocked stages, unlocked vehicles, upgrade levels, and best distances per stage.
 */

(function (HCR) {
  'use strict';

  const STORAGE_KEY = 'hcr_antigravity_save_v1';

function createDefaultSave() {
  return {
    coins: 500, // Friendly starter pocket money so player can try an upgrade right away or save up!
    selectedStage: 'countryside',
    selectedVehicle: 'jeep',
    unlockedStages: ['countryside'],
    unlockedVehicles: ['jeep'],
    upgrades: {
      jeep: { engine: 1, suspension: 1, tires: 1, fourWD: 1 },
      bike: { engine: 1, suspension: 1, tires: 1, fourWD: 1 },
      monster: { engine: 1, suspension: 1, tires: 1, fourWD: 1 },
    },
    bestDistances: {
      countryside: 0,
      desert: 0,
      arctic: 0,
      moon: 0,
    },
    muted: false,
  };
}

class SaveManager {
  constructor() {
    this.data = this.load();
  }

  load() {
    const def = createDefaultSave();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw);
      return {
        ...def,
        ...parsed,
        unlockedStages: Array.isArray(parsed.unlockedStages) ? parsed.unlockedStages : def.unlockedStages,
        unlockedVehicles: Array.isArray(parsed.unlockedVehicles) ? parsed.unlockedVehicles : def.unlockedVehicles,
        upgrades: {
          jeep: { ...def.upgrades.jeep, ...(parsed.upgrades?.jeep || {}) },
          bike: { ...def.upgrades.bike, ...(parsed.upgrades?.bike || {}) },
          monster: { ...def.upgrades.monster, ...(parsed.upgrades?.monster || {}) },
        },
        bestDistances: { ...def.bestDistances, ...(parsed.bestDistances || {}) },
      };
    } catch (_) {
      return def;
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch (_) {}
  }

  addCoins(amount) {
    this.data.coins = Math.max(0, Math.floor(this.data.coins + amount));
    this.save();
  }

  spendCoins(amount) {
    if (this.data.coins < amount) return false;
    this.data.coins -= amount;
    this.save();
    return true;
  }

  getUpgrades(vehicleId) {
    if (!this.data.upgrades[vehicleId]) {
      this.data.upgrades[vehicleId] = { engine: 1, suspension: 1, tires: 1, fourWD: 1 };
    }
    return this.data.upgrades[vehicleId];
  }

  getBestDistance(stageId) {
    return this.data.bestDistances[stageId] || 0;
  }

  recordDistance(stageId, meters) {
    const prev = this.getBestDistance(stageId);
    if (meters > prev) {
      this.data.bestDistances[stageId] = meters;
      this.save();
      return true;
    }
    return false;
  }
}

  HCR.SaveManager = SaveManager;
})(window.HCR = window.HCR || {});
