/**
 * Vehicle definitions & upgrade curves for Hill Climb Racing.
 * Coordinates are in vehicle-local pixels (+x right/forward, +y down).
 * Anchor calibration (chassisDrawRect, wheel mounts, driver seat/head pivot)
 * will be tuned directly against our processed Nano Banana sprites.
 */
(function (HCR) {
  'use strict';

  const VEHICLES = [
  {
    id: 'jeep',
    name: '越野吉普',
    enName: 'HILL CLIMBER',
    cost: 0,
    description: '经典红色敞篷越野吉普！均衡耐撞，翻山越岭的传奇座驾。',
    chassisSprite: 'jeep_chassis',
    wheelSprite: 'jeep_wheel',
    // Visual drawing dimensions in world pixels (calibrated to 520x209 sprite)
    chassisWidth: 176,
    chassisHeight: 71,
    chassisOffsetX: -5,
    chassisOffsetY: -10,
    // Physics rigid-body properties
    mass: 1.0,
    inertia: 1680,
    // Wheel suspension mounts (calibrated to Jeep wheel arches at 23% and 82.5%)
    rearWheel: { mountX: -52, mountY: 10, radius: 24, restLen: 21, maxTravel: 22 },
    frontWheel: { mountX: 52, mountY: 10, radius: 24, restLen: 21, maxTravel: 22 },
    // Driver position relative to chassis center (seated back against brown bucket seat, hands on wheel)
    driver: {
      torsoX: -19,
      torsoY: -12,
      neckX: -16,
      neckY: -34,
      headRadius: 16,
      headSpriteSize: 40,
      armTargetX: 5,
      armTargetY: -18,
      leanAngle: -0.09,
      drawInFrontOfChassis: false,
    },
    // Exhaust pipe tip in chassis local coords
    exhaust: { x: -86, y: 12 },
    // Protective bumper / rollbar collision circles in local coords
    colliders: [
      { x: 74, y: 6, r: 14, kind: 'bumper' },
      { x: -78, y: 8, r: 14, kind: 'bumper' },
      { x: -37, y: -39, r: 10, kind: 'rollbar' },
      { x: 8, y: -36, r: 10, kind: 'rollbar' },
    ],
    // Base physics tuning (scaled up by upgrades 1..10)
    baseStats: {
      engineTorque: 880,
      maxWheelSpeed: 31, // rad/s
      springK: 42,
      dampingC: 6.4,
      grip: 1.02,
      fourWD: 0.38, // fraction of torque to front wheel (0 = pure RWD, 0.5 = full 4WD)
      airTorque: 4.5,
      fuelCapacity: 100,
      fuelDrainRate: 3.15, // per second idle-to-cruise
    },
    upgrades: [
      { key: 'engine', name: '发动机', icon: '⚙️', desc: '提升马力与爬坡爆发力', baseCost: 250, costMult: 1.55, maxLevel: 10 },
      { key: 'suspension', name: '悬挂系统', icon: '🔩', desc: '更稳的减震与着陆缓冲', baseCost: 220, costMult: 1.52, maxLevel: 10 },
      { key: 'tires', name: '越野轮胎', icon: '🛞', desc: '增强坡道与冰面抓地力', baseCost: 230, costMult: 1.52, maxLevel: 10 },
      { key: 'fourWD', name: '四驱系统', icon: '⛓️', desc: '平衡前后轮动力分配', baseCost: 260, costMult: 1.56, maxLevel: 10 },
    ],
  },
  {
    id: 'bike',
    name: '越野摩托',
    enName: 'MOTOCROSS BIKE',
    cost: 2500,
    description: '轻盈迅捷的极限特技摩托！超高空中翻转速度，空翻刷钱神器！',
    chassisSprite: 'bike_chassis',
    wheelSprite: 'bike_wheel',
    // Visual drawing dimensions in world pixels (calibrated to 499x290 sprite)
    chassisWidth: 138,
    chassisHeight: 80,
    chassisOffsetX: -2,
    chassisOffsetY: -14,
    mass: 0.74,
    inertia: 1080,
    // Calibrated to swingarm rear eyelet (~14%) & front fork eyelet (~89%)
    rearWheel: { mountX: -50, mountY: 12, radius: 24, restLen: 18, maxTravel: 21 },
    frontWheel: { mountX: 50, mountY: 12, radius: 24, restLen: 19, maxTravel: 23 },
    driver: {
      torsoX: -19,
      torsoY: -36,
      neckX: -11,
      neckY: -58,
      headRadius: 16,
      headSpriteSize: 38,
      armTargetX: 14,
      armTargetY: -42,
      leanAngle: 0.28,
      drawInFrontOfChassis: true,
    },
    exhaust: { x: -58, y: -15 },
    colliders: [
      { x: 52, y: -16, r: 12, kind: 'bumper' },
      { x: -56, y: -16, r: 12, kind: 'bumper' },
    ],
    baseStats: {
      engineTorque: 790,
      maxWheelSpeed: 37,
      springK: 36,
      dampingC: 5.5,
      grip: 1.06,
      fourWD: 0.14, // Rear-dominant for playful wheelies without instant unintentional backflips
      airTorque: 5.4, // Snappy controlled mid-air flips!
      fuelCapacity: 100,
      fuelDrainRate: 3.3,
    },
    upgrades: [
      { key: 'engine', name: '发动机', icon: '⚙️', desc: '二冲程高转极速与加速', baseCost: 300, costMult: 1.58, maxLevel: 10 },
      { key: 'suspension', name: '减震前叉', icon: '🔩', desc: '高空飞跃落地更平稳', baseCost: 260, costMult: 1.55, maxLevel: 10 },
      { key: 'tires', name: '钉齿轮胎', icon: '🛞', desc: '提升起步与陡坡咬地力', baseCost: 270, costMult: 1.55, maxLevel: 10 },
      { key: 'fourWD', name: '空中姿态', icon: '🌀', desc: '增强空中翻滚操控速度', baseCost: 280, costMult: 1.55, maxLevel: 10 },
    ],
  },
  {
    id: 'monster',
    name: '怪物卡车',
    enName: 'MONSTER TRUCK',
    cost: 5000,
    description: '巨无霸超大轮胎怪兽卡车！无视崎岖坑洼，强悍碾压一切险坡！',
    chassisSprite: 'monster_chassis',
    wheelSprite: 'monster_wheel',
    // Visual drawing dimensions in world pixels (calibrated to 560x232 sprite)
    chassisWidth: 192,
    chassisHeight: 80,
    chassisOffsetX: -3,
    chassisOffsetY: -24,
    mass: 1.48,
    inertia: 2850,
    // Calibrated to Monster Truck wheel wells (~21% and ~82.5%)
    rearWheel: { mountX: -57, mountY: 8, radius: 34, restLen: 24, maxTravel: 26 },
    frontWheel: { mountX: 57, mountY: 8, radius: 34, restLen: 24, maxTravel: 26 },
    driver: {
      torsoX: 4,
      torsoY: -26,
      neckX: 6,
      neckY: -43,
      headRadius: 14,
      headSpriteSize: 32,
      armTargetX: 22,
      armTargetY: -26,
      leanAngle: 0.0,
      insideCab: true,
      drawInFrontOfChassis: true,
    },
    exhaust: { x: -24, y: -62 },
    colliders: [
      { x: 78, y: -4, r: 15, kind: 'bumper' },
      { x: -82, y: -4, r: 15, kind: 'bumper' },
      { x: 6, y: -58, r: 15, kind: 'rollbar' },
    ],
    baseStats: {
      engineTorque: 1480,
      maxWheelSpeed: 28,
      springK: 64,
      dampingC: 8.8,
      grip: 1.2,
      fourWD: 0.45,
      airTorque: 4.8,
      fuelCapacity: 110,
      fuelDrainRate: 3.4,
    },
    upgrades: [
      { key: 'engine', name: 'V8 引擎', icon: '⚙️', desc: '巨兽扭矩，无惧任何陡坡', baseCost: 380, costMult: 1.6, maxLevel: 10 },
      { key: 'suspension', name: '重型悬挂', icon: '🔩', desc: '超大行程减震，减少弹跳', baseCost: 350, costMult: 1.56, maxLevel: 10 },
      { key: 'tires', name: '巨型大脚', icon: '🛞', desc: '抓地碾压能力再进化', baseCost: 360, costMult: 1.56, maxLevel: 10 },
      { key: 'fourWD', name: '全时四驱', icon: '⛓️', desc: '强化动力分配与爬坡稳度', baseCost: 380, costMult: 1.58, maxLevel: 10 },
    ],
  },
];

function getVehicleById(id) {
  return VEHICLES.find((v) => v.id === id) || VEHICLES[0];
}

function getUpgradeCost(upgradeDef, currentLevel) {
  if (currentLevel >= upgradeDef.maxLevel) return null;
  const raw = upgradeDef.baseCost * Math.pow(upgradeDef.costMult, currentLevel - 1);
  return Math.round(raw / 50) * 50;
}

function computeEffectiveStats(vehicle, upgradeLevels) {
  const b = vehicle.baseStats;
  const eng = (upgradeLevels.engine || 1) - 1;
  const susp = (upgradeLevels.suspension || 1) - 1;
  const tires = (upgradeLevels.tires || 1) - 1;
  const fwd = (upgradeLevels.fourWD || 1) - 1;

  return {
    engineTorque: b.engineTorque * (1 + eng * 0.115),
    maxWheelSpeed: b.maxWheelSpeed * (1 + eng * 0.068),
    springK: b.springK * (1 + susp * 0.045),
    dampingC: b.dampingC * (1 + susp * 0.085),
    grip: b.grip * (1 + tires * 0.085),
    fourWD: vehicle.id === 'bike'
      ? b.fourWD
      : Math.min(0.5, b.fourWD + fwd * 0.025),
    airTorque: b.airTorque * (1 + (vehicle.id === 'bike' ? fwd * 0.085 : susp * 0.025)),
    fuelCapacity: b.fuelCapacity * (1 + eng * 0.02),
    fuelDrainRate: b.fuelDrainRate,
  };
}

  HCR.VEHICLES = VEHICLES;
  HCR.getVehicleById = getVehicleById;
  HCR.getUpgradeCost = getUpgradeCost;
  HCR.computeEffectiveStats = computeEffectiveStats;
})(window.HCR = window.HCR || {});
