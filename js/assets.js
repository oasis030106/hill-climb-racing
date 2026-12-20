/**
 * Asset preloader for all Nano Banana generated and processed PNG sprites,
 * seamless terrain tiles, and stage parallax backgrounds.
 */

(function (HCR) {
  'use strict';

  const ASSET_PATHS = {
  jeep_chassis: 'assets/sprites/jeep_chassis.png',
  jeep_wheel: 'assets/sprites/jeep_wheel.png',
  bike_chassis: 'assets/sprites/bike_chassis.png',
  bike_wheel: 'assets/sprites/bike_wheel.png',
  monster_chassis: 'assets/sprites/monster_chassis.png',
  monster_wheel: 'assets/sprites/monster_wheel.png',
  driver_head: 'assets/sprites/driver_head.png',
  fuel_can: 'assets/sprites/fuel_can.png',
  gold_coin: 'assets/sprites/gold_coin.png',
  jeep_props_tree: 'assets/sprites/jeep_props_tree.png',
  prop_cactus: 'assets/sprites/prop_cactus.png',
  prop_snowpine: 'assets/sprites/prop_snowpine.png',
  terrain_countryside: 'assets/sprites/terrain_countryside.png',
  terrain_desert: 'assets/sprites/terrain_desert.png',
  terrain_arctic: 'assets/sprites/terrain_arctic.png',
  terrain_moon: 'assets/sprites/terrain_moon.png',
  bg_countryside: 'assets/sprites/bg_countryside.png',
  bg_desert: 'assets/sprites/bg_desert.png',
  bg_arctic: 'assets/sprites/bg_arctic.png',
  bg_moon: 'assets/sprites/bg_moon.png',
};

  class AssetStore {
  constructor() {
    this.images = {};
    this.patterns = {};
    this.loaded = false;
  }

  async loadAll(onProgress) {
    const entries = Object.entries(ASSET_PATHS);
    let done = 0;

    await Promise.all(
      entries.map(([key, src]) => {
        return new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            this.images[key] = img;
            done++;
            if (onProgress) onProgress(done / entries.length);
            resolve();
          };
          img.onerror = () => {
            console.warn('Failed to load asset:', src);
            done++;
            if (onProgress) onProgress(done / entries.length);
            resolve();
          };
          img.src = src;
        });
      })
    );

    this.loaded = true;
  }

  get(key) {
    return this.images[key] || null;
  }

  getPattern(ctx, key) {
    if (!this.patterns[key]) {
      const img = this.images[key];
      if (img) {
        this.patterns[key] = ctx.createPattern(img, 'repeat');
      }
    }
    return this.patterns[key] || null;
  }
}

  HCR.AssetStore = AssetStore;
})(window.HCR = window.HCR || {});
