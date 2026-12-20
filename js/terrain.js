/**
 * Infinite deterministic procedural terrain generator for Hill Climb Racing.
 * Produces smooth yet progressively wilder hill splines, exact circle-to-segment
 * collision queries, coin arcs, fuel cans, distance signposts, and roadside props.
 */

(function (HCR) {
  'use strict';

  const PIXELS_PER_METER = 26;
  const TERRAIN_STEP = 18;

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Terrain {
  constructor(stage) {
    this.stage = stage;
    this.startX = -780;
    this.points = []; // array of y values at x = startX + i * TERRAIN_STEP
    this.coins = [];
    this.fuels = [];
    this.signs = [];
    this.props = [];

    this.rng = mulberry32(hashString(stage.id + '_hcr_v1'));

    // Build wave table for rich non-repeating organic hills
    this.waves = [];
    for (let i = 0; i < 6; i++) {
      this.waves.push({
        phase: this.rng() * Math.PI * 2,
        freq: (0.0022 + i * 0.00175) * stage.freqScale,
        weight: 1 / Math.pow(1.42, i),
      });
    }

    // Track procedural spawner cursors (in meters)
    this.nextFuelMeter = stage.fuelStartMeters;
    this.nextCoinMeter = 18;
    this.nextSignMeter = 100;
    this.nextPropMeter = 8;

    // Generate initial terrain chunk
    this.generateUpTo(3600);
  }

  indexToX(i) {
    return this.startX + i * TERRAIN_STEP;
  }

  xToFloatIndex(x) {
    return (x - this.startX) / TERRAIN_STEP;
  }

  computeRawY(x) {
    // Left boundary barrier wall far off-screen so Title/Menu shows a clean wide horizon
    if (x < -460) {
      const d = (-460 - x) / 180;
      return -Math.pow(d, 1.8) * 340;
    }
    // Smooth spawn plateau from -460 to +220
    if (x < 220) {
      return 0;
    }

    const dx = x - 220;
    const meters = dx / PIXELS_PER_METER;

    // Smooth ease-in envelope so first 25 meters are welcoming
    const easeIn = Math.min(1, meters / 32);
    const smoothEase = easeIn * easeIn * (3 - 2 * easeIn);

    // Difficulty ramps progressively from 0m to 2500m
    const diff = Math.min(1, meters / 1800);
    const amp = this.stage.baseAmp + (this.stage.maxAmp - this.stage.baseAmp) * Math.pow(diff, 0.78);

    // Primary rolling multi-octave hill curve
    let h = 0;
    let wSum = 0;
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i];
      // Higher octaves fade in as you drive farther for bumpier terrain!
      const octGain = i < 2 ? 1 : 0.32 + 0.68 * diff;
      const freqBoost = 1 + diff * 0.35 * (i * 0.25);
      h += Math.sin(dx * w.freq * freqBoost + w.phase) * w.weight * octGain;
      wSum += w.weight;
    }
    h = (h / wSum) * amp * 2.15;

    // Add signature medium rhythm bumps / hill crests
    const bumpFreq = (0.0082 + diff * 0.003) * this.stage.freqScale;
    const bumpAmp = (14 + diff * 46) * (0.65 + this.stage.jaggedness * 2.2);
    h += Math.sin(dx * bumpFreq + 1.3) * Math.cos(dx * 0.0029 + 0.5) * bumpAmp;

    // Gentle overall uphill/downhill macro valley undulation
    h += Math.sin(dx * 0.00055) * (95 + diff * 120);

    // Stage-specific signature flavor
    if (this.stage.id === 'moon') {
      // Crater-like rounded basins + lip bumps
      const crater = Math.abs(Math.sin(dx * 0.0058)) * 42;
      h += crater * (0.5 + diff * 0.5);
    } else if (this.stage.id === 'desert') {
      // Asymmetric dunes with sweeping launch lips
      h += Math.sin(dx * 0.0046 + Math.sin(dx * 0.0046) * 0.5) * (35 + diff * 45);
    } else if (this.stage.id === 'arctic') {
      // Sharper ridged crests
      h += Math.sin(dx * 0.0115) * (10 + diff * 26);
    }

    return h * smoothEase;
  }

  generateUpTo(targetX) {
    const neededCount = Math.ceil((targetX - this.startX) / TERRAIN_STEP) + 6;
    if (this.points.length >= neededCount) return;

    const prevCount = this.points.length;
    for (let i = prevCount; i < neededCount; i++) {
      const x = this.indexToX(i);
      let y = this.computeRawY(x);

      // Gentle slope limiter to prevent impossible vertical spikes
      if (i > 0 && x > 220) {
        const meters = Math.max(0, x / PIXELS_PER_METER);
        const maxRisePerStep = TERRAIN_STEP * (0.62 + Math.min(0.45, meters / 2400));
        const prevY = this.points[i - 1];
        const dy = y - prevY;
        if (dy > maxRisePerStep) y = prevY + maxRisePerStep;
        else if (dy < -maxRisePerStep) y = prevY - maxRisePerStep;
      }
      this.points.push(y);
    }

    const maxMeters = (this.indexToX(this.points.length - 1) - 120) / PIXELS_PER_METER;
    this.populateObjectsUpTo(maxMeters);
  }

  populateObjectsUpTo(maxMeters) {
    // 1. Spawn Fuel Cans at guaranteed reachable intervals
    while (this.nextFuelMeter < maxMeters) {
      const fx = this.nextFuelMeter * PIXELS_PER_METER;
      const fy = this.getHeightAt(fx) - 34;
      this.fuels.push({
        x: fx,
        y: fy,
        meter: Math.round(this.nextFuelMeter),
        collected: false,
        bobPhase: this.rng() * Math.PI * 2,
      });
      const spacing = Math.min(
        175,
        this.stage.fuelSpacingBase + this.nextFuelMeter * this.stage.fuelSpacingGrow
      );
      this.nextFuelMeter += spacing;
    }

    // 2. Spawn Coin Arcs
    while (this.nextCoinMeter < maxMeters) {
      const count = 4 + Math.floor(this.rng() * 5); // 4..8 coins
      const gap = 36;
      const isJumpArc = this.rng() < 0.35;
      const startX = this.nextCoinMeter * PIXELS_PER_METER;

      // Choose denomination scaled with distance & stage bonus
      const distScore = this.nextCoinMeter * this.stage.coinValueBias;
      let baseVal = 5;
      if (distScore > 650 && this.rng() < 0.3) baseVal = 500;
      else if (distScore > 260 && this.rng() < 0.45) baseVal = 100;
      else if (distScore > 70 && this.rng() < 0.58) baseVal = 25;

      for (let k = 0; k < count; k++) {
        const cx = startX + k * gap;
        const groundY = this.getHeightAt(cx);
        const arcNorm = count > 1 ? k / (count - 1) : 0.5;
        const archLift = isJumpArc ? Math.sin(arcNorm * Math.PI) * 58 : 0;
        const val = k === Math.floor(count / 2) && baseVal < 500 && this.rng() < 0.3
          ? (baseVal === 5 ? 25 : baseVal === 25 ? 100 : 500)
          : baseVal;

        this.coins.push({
          x: cx,
          y: groundY - 34 - archLift,
          value: val,
          collected: false,
          bobPhase: k * 0.45,
        });
      }

      this.nextCoinMeter += 20 + this.rng() * 18;
    }

    // 3. Distance signposts every 100m
    while (this.nextSignMeter < maxMeters) {
      const sx = this.nextSignMeter * PIXELS_PER_METER;
      const sy = this.getHeightAt(sx);
      this.signs.push({
        x: sx,
        y: sy,
        meters: this.nextSignMeter,
      });
      this.nextSignMeter += 100;
    }

    // 4. Roadside decorative props
    while (this.nextPropMeter < maxMeters) {
      const px = this.nextPropMeter * PIXELS_PER_METER;
      const py = this.getHeightAt(px);
      const scale = 0.65 + this.rng() * 0.55;
      this.props.push({
        x: px,
        y: py,
        scale,
        flip: this.rng() < 0.5,
        variant: Math.floor(this.rng() * 3),
        type: this.stage.propType,
      });
      this.nextPropMeter += 12 + this.rng() * 19;
    }
  }

  getHeightAt(x) {
    const f = this.xToFloatIndex(x);
    if (f <= 0) return this.points[0] ?? 0;
    const i = Math.floor(f);
    if (i >= this.points.length - 1) return this.points[this.points.length - 1] ?? 0;
    const t = f - i;
    return this.points[i] * (1 - t) + this.points[i + 1] * t;
  }

  getTangentAndNormalAt(x) {
    const f = this.xToFloatIndex(x);
    const i = Math.max(0, Math.min(this.points.length - 2, Math.floor(f)));
    const dy = this.points[i + 1] - this.points[i];
    const len = Math.hypot(TERRAIN_STEP, dy) || 1;
    const tx = TERRAIN_STEP / len;
    const ty = dy / len;
    // Upward normal in screen coords (+y down) is (ty, -tx)
    return { tx, ty, nx: ty, ny: -tx };
  }

  /**
   * Exact closest-point query against terrain polyline segments near px.
   * Returns { hit, dist, penetration, cx, cy, nx, ny, tx, ty }.
   * dist > 0 means circle center is above the surface; dist < 0 means below.
   */
  queryCircleCollision(px, py, radius) {
    const minIdx = Math.max(0, Math.floor(this.xToFloatIndex(px - radius - TERRAIN_STEP)));
    const maxIdx = Math.min(this.points.length - 2, Math.ceil(this.xToFloatIndex(px + radius + TERRAIN_STEP)));

    let bestDistSq = Infinity;
    let bestCx = px;
    let bestCy = this.getHeightAt(px);
    let bestTx = 1;
    let bestTy = 0;
    let bestNx = 0;
    let bestNy = -1;

    for (let i = minIdx; i <= maxIdx; i++) {
      const x1 = this.indexToX(i);
      const y1 = this.points[i];
      const x2 = x1 + TERRAIN_STEP;
      const y2 = this.points[i + 1];

      const vx = x2 - x1;
      const vy = y2 - y1;
      const segLenSq = vx * vx + vy * vy;
      let t = ((px - x1) * vx + (py - y1) * vy) / segLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;

      const cx = x1 + vx * t;
      const cy = y1 + vy * t;
      const dx = px - cx;
      const dy = py - cy;
      const dSq = dx * dx + dy * dy;

      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestCx = cx;
        bestCy = cy;
        const len = Math.sqrt(segLenSq) || 1;
        bestTx = vx / len;
        bestTy = vy / len;
        bestNx = bestTy;
        bestNy = -bestTx;
      }
    }

    const groundYAtX = this.getHeightAt(px);
    const belowSurface = py > groundYAtX;
    const rawDist = Math.sqrt(bestDistSq);

    // Direction vector from closest point to circle center
    let nx = bestNx;
    let ny = bestNy;
    if (!belowSurface && rawDist > 0.001) {
      // Smooth corner normal when touching a convex peak
      const vx = (px - bestCx) / rawDist;
      const vy = (py - bestCy) / rawDist;
      if (vx * bestNx + vy * bestNy > 0.1) {
        nx = vx;
        ny = vy;
      }
    }

    const signedDist = belowSurface ? -rawDist : rawDist;
    const penetration = radius - signedDist;

    return {
      hit: penetration > 0,
      penetration,
      signedDist,
      cx: bestCx,
      cy: bestCy,
      nx,
      ny,
      tx: -ny,
      ty: nx,
    };
  }
}

  HCR.PIXELS_PER_METER = PIXELS_PER_METER;
  HCR.TERRAIN_STEP = TERRAIN_STEP;
  HCR.Terrain = Terrain;
})(window.HCR = window.HCR || {});
