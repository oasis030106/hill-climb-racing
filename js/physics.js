/**
 * Custom 2D Hill Climb Racing physics simulation.
 * Rigid-body chassis + dual spring-damper wheel suspension + exact polyline circle contact +
 * wheelie/traction torque + mid-air pitch flip control + bobblehead neck-snap detector.
 */
(function (HCR) {
  'use strict';

  const { PIXELS_PER_METER, computeEffectiveStats } = HCR;

  class VehiclePhysics {
  constructor(vehicleDef, stageDef, upgradeLevels, terrain, callbacks = {}) {
    this.vehicleDef = vehicleDef;
    this.stage = stageDef;
    this.terrain = terrain;
    this.stats = computeEffectiveStats(vehicleDef, upgradeLevels);
    this.callbacks = callbacks;

    this.reset();
  }

  reset() {
    const v = this.vehicleDef;
    const spawnX = 60;
    const groundY = this.terrain.getHeightAt(spawnX);
    const wheelTotalY = Math.max(v.rearWheel.mountY + v.rearWheel.restLen + v.rearWheel.radius, v.frontWheel.mountY + v.frontWheel.restLen + v.frontWheel.radius);

    // Chassis rigid body
    this.x = spawnX;
    this.y = groundY - wheelTotalY + 4;
    this.vx = 0;
    this.vy = 0;
    this.angle = 0;
    this.omega = 0;

    // Suspension & wheel state
    this.wheels = [
      this.createWheelState(v.rearWheel, false),
      this.createWheelState(v.frontWheel, true),
    ];

    // Driver bobblehead physics
    this.headTilt = 0;
    this.headTiltVel = 0;
    this.prevVx = 0;
    this.prevVy = 0;
    this.headWorldX = this.x;
    this.headWorldY = this.y - 40;

    // Gameplay meters & state
    this.fuel = this.stats.fuelCapacity;
    this.maxFuel = this.stats.fuelCapacity;
    this.distanceMeters = 0;
    this.maxDistanceMeters = 0;
    this.runCoins = 0;
    this.flipsCount = 0;
    this.totalAirBonus = 0;

    // Live trick tracking
    this.airTime = 0;
    this.nextAirMilestone = 1.25;
    this.groundedTimer = 0;
    this.flipAccum = 0;

    // Gauges & visual feedback
    this.rpm = 0.12;
    this.boost = 0;
    this.exhaustTimer = 0;
    this.thudCooldown = 0;
    this.lowFuelTimer = 0;

    // End-of-run state
    this.driverDown = false;
    this.outOfFuel = false;
    this.outOfFuelStopTimer = 0;
    this.deadTimer = 0;

    this.updateDerivedTransforms();
  }

  createWheelState(def, isFront) {
    return {
      ...def,
      isFront,
      extension: def.restLen,
      angle: 0,
      omega: 0,
      grounded: false,
      worldX: 0,
      worldY: 0,
      contactX: 0,
      contactY: 0,
      nx: 0,
      ny: -1,
      slip: 0,
    };
  }

  localToWorld(lx, ly) {
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    return {
      x: this.x + lx * c - ly * s,
      y: this.y + lx * s + ly * c,
    };
  }

  updateDerivedTransforms() {
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const downX = -s;
    const downY = c;

    for (const w of this.wheels) {
      const mx = this.x + w.mountX * c - w.mountY * s;
      const my = this.y + w.mountX * s + w.mountY * c;
      w.worldX = mx + downX * w.extension;
      w.worldY = my + downY * w.extension;
    }

    const d = this.vehicleDef.driver;
    const neckWorld = this.localToWorld(d.neckX, d.neckY);
    const headAngle = this.angle + this.headTilt;
    const neckLen = d.headRadius * 0.72;
    this.headWorldX = neckWorld.x + Math.sin(headAngle) * neckLen;
    this.headWorldY = neckWorld.y - Math.cos(headAngle) * neckLen;
  }

  step(dt, input, particles, audio) {
    const clampedDt = Math.min(dt, 0.04);
    const substeps = 4;
    const subDt = clampedDt / substeps;

    const canDrive = !this.driverDown && this.fuel > 0;
    const gas = canDrive && input.gas;
    const brake = canDrive && input.brake;

    // Ensure terrain is always generated well ahead of the vehicle
    this.terrain.generateUpTo(this.x + 2800);

    if (this.thudCooldown > 0) this.thudCooldown -= clampedDt;

    for (let s = 0; s < substeps; s++) {
      this.substep(subDt, gas, brake, particles, audio);
    }

    // Update driver bobblehead spring
    const ax = (this.vx - this.prevVx) / Math.max(0.004, clampedDt);
    const ay = (this.vy - this.prevVy) / Math.max(0.004, clampedDt);
    this.prevVx = this.vx;
    this.prevVy = this.vy;

    if (!this.driverDown) {
      const targetTilt = Math.max(-0.55, Math.min(0.55, -ax * 0.00055 + Math.sin(this.angle) * 0.12));
      const springForce = (targetTilt - this.headTilt) * 105 - this.headTiltVel * 9.5;
      this.headTiltVel += (springForce - ay * 0.0002) * clampedDt;
      this.headTilt += this.headTiltVel * clampedDt;
      if (this.headTilt > 0.65) {
        this.headTilt = 0.65;
        this.headTiltVel *= -0.35;
      } else if (this.headTilt < -0.65) {
        this.headTilt = -0.65;
        this.headTiltVel *= -0.35;
      }
    } else {
      // Slumped dramatic tilt when driver is down
      this.headTilt += (1.1 - this.headTilt) * Math.min(1, clampedDt * 8);
    }

    this.updateDerivedTransforms();

    // Update distance progress
    this.distanceMeters = Math.max(0, Math.floor((this.x - 60) / PIXELS_PER_METER));
    if (this.distanceMeters > this.maxDistanceMeters) {
      this.maxDistanceMeters = this.distanceMeters;
    }

    // Fuel consumption
    if (!this.driverDown) {
      if (this.fuel > 0) {
        const throttleFactor = gas ? 1.48 : brake ? 1.12 : 0.72;
        this.fuel = Math.max(0, this.fuel - this.stats.fuelDrainRate * throttleFactor * clampedDt);

        if (this.fuel / this.maxFuel < 0.25 && this.fuel > 0) {
          this.lowFuelTimer -= clampedDt;
          if (this.lowFuelTimer <= 0) {
            this.lowFuelTimer = 0.72;
            if (audio) audio.playLowFuelBeep();
          }
        } else {
          this.lowFuelTimer = 0;
        }
      } else {
        // Out of fuel — allow coasting downhill, trigger end if nearly stopped!
        const speed = Math.hypot(this.vx, this.vy);
        if (speed < 28) {
          this.outOfFuelStopTimer += clampedDt;
          if (this.outOfFuelStopTimer >= 2.2 && !this.outOfFuel) {
            this.outOfFuel = true;
            if (this.callbacks.onOutOfFuel) this.callbacks.onOutOfFuel();
          }
        } else {
          this.outOfFuelStopTimer = Math.max(0, this.outOfFuelStopTimer - clampedDt * 0.6);
        }
      }
    } else {
      this.deadTimer += clampedDt;
    }

    // RPM & Boost gauges (authentic bouncy needle feel)
    const wheelSpeedAvg = (Math.abs(this.wheels[0].omega) + Math.abs(this.wheels[1].omega)) * 0.5;
    const speedRatio = wheelSpeedAvg / Math.max(1, this.stats.maxWheelSpeed);
    const targetRpm = !canDrive
      ? 0
      : gas
      ? Math.min(1.0, 0.32 + speedRatio * 0.68 + Math.sin(performance.now() * 0.04) * 0.035)
      : brake
      ? Math.min(0.65, 0.2 + speedRatio * 0.4)
      : Math.max(0.08, speedRatio * 0.32);

    this.rpm += (targetRpm - this.rpm) * Math.min(1, clampedDt * 9);

    const anyGrounded = this.wheels[0].grounded || this.wheels[1].grounded;
    const targetBoost = !canDrive
      ? 0
      : gas
      ? Math.min(1.0, (anyGrounded ? 0.55 : 0.35) + speedRatio * 0.45)
      : 0;
    this.boost += (targetBoost - this.boost) * Math.min(1, clampedDt * 6);

    if (audio) {
      audio.updateEngine(this.rpm, gas, canDrive);
    }

    // Exhaust smoke puffs
    if (canDrive && particles) {
      this.exhaustTimer -= clampedDt * (gas ? 2.6 : 1.0);
      if (this.exhaustTimer <= 0) {
        this.exhaustTimer = 0.14;
        const ex = this.localToWorld(this.vehicleDef.exhaust.x, this.vehicleDef.exhaust.y);
        const dirX = -Math.cos(this.angle);
        const dirY = -Math.sin(this.angle);
        particles.spawnExhaust(
          ex.x,
          ex.y,
          this.vx * 0.25 + dirX * (gas ? 75 : 30),
          this.vy * 0.25 + dirY * (gas ? 45 : 15),
          this.vehicleDef.id === 'monster' ? 1.25 : 0.85
        );
      }
    }

    // Dirt / snow / sand kick particles under spinning wheels
    if (particles) {
      for (const w of this.wheels) {
        if (w.grounded && (Math.abs(w.slip) > 22 || (gas && Math.abs(w.omega) > 6))) {
          if (Math.random() < (gas ? 0.68 : 0.25)) {
            const colors = this.stage.dirtColors;
            const col = colors[Math.floor(Math.random() * colors.length)];
            const tx = -w.ny;
            const ty = w.nx;
            const kickSign = w.omega >= 0 ? -1 : 1;
            const kickSpeed = Math.min(190, Math.abs(w.omega) * 5.2 + 30);
            particles.spawnDirt(
              w.contactX,
              w.contactY - 2,
              tx * kickSign * kickSpeed + this.vx * 0.2,
              ty * kickSign * kickSpeed - 45,
              col,
              1,
              this.stage.gravity
            );
          }
        }
      }
    }

    // Tricks (Air Time & Flips)
    this.updateTricks(clampedDt, particles, audio);

    // Collect coins and fuel cans
    this.checkCollectibles(particles, audio);
  }

  substep(dt, gas, brake, particles, audio) {
    const v = this.vehicleDef;
    const mass = v.mass;
    const inertia = v.inertia;
    const gravity = this.stage.gravity;

    let fx = 0;
    let fy = mass * gravity;
    let torque = 0;

    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const downX = -s;
    const downY = c;

    let groundedCount = 0;

    // 1. Dual spring-damper wheel suspension & tire traction
    for (const w of this.wheels) {
      const mx = this.x + w.mountX * c - w.mountY * s;
      const my = this.y + w.mountX * s + w.mountY * c;

      // Fully extended wheel hub position
      const extX = mx + downX * w.restLen;
      const extY = my + downY * w.restLen;

      const col = this.terrain.queryCircleCollision(extX, extY, w.radius);
      const align = -(col.nx * downX + col.ny * downY);

      if (col.hit && align > 0.15) {
        const wasGrounded = w.grounded;
        w.grounded = true;
        groundedCount++;
        w.contactX = col.cx;
        w.contactY = col.cy;
        w.nx = col.nx;
        w.ny = col.ny;

        const comp = Math.min(w.maxTravel, col.penetration / Math.max(0.55, align));
        w.extension = w.restLen - comp;
        w.worldX = mx + downX * w.extension;
        w.worldY = my + downY * w.extension;

        // Contact point velocity on rigid body
        const rx = w.worldX - this.x;
        const ry = w.worldY - this.y;
        const pvx = this.vx - this.omega * ry;
        const pvy = this.vy + this.omega * rx;
        const vNorm = pvx * col.nx + pvy * col.ny;

        // Play suspension landing thud on hard touchdown
        if (!wasGrounded && vNorm < -170 && this.thudCooldown <= 0 && audio) {
          audio.playThud(Math.min(1, Math.abs(vNorm) / 480));
          this.thudCooldown = 0.22;
        }

        // Spring + damper normal force
        const fSpring = this.stats.springK * comp * 24.5;
        const fDamp = -vNorm * this.stats.dampingC * 13.5;
        const fNormal = Math.max(0, fSpring + fDamp);

        const fnx = col.nx * fNormal;
        const fny = col.ny * fNormal;
        fx += fnx;
        fy += fny;
        // Torque from suspension force at wheel mount
        torque += (rx * fny - ry * fnx) * 0.92;

        // Hard bump-stop if suspension fully bottoms out
        const excessPen = col.penetration - w.maxTravel * align;
        if (excessPen > 0) {
          const push = Math.min(excessPen, 16) * 0.55;
          this.x += col.nx * push;
          this.y += col.ny * push;
          if (vNorm < 0) {
            const jn = -(1.08) * vNorm;
            this.vx += col.nx * jn * 0.65;
            this.vy += col.ny * jn * 0.65;
            const rCrossN = rx * col.ny - ry * col.nx;
            this.omega += (rCrossN * jn * mass / inertia) * 0.5;
          }
        }

        // Tangential tire traction & drive torque
        const tx = col.tx;
        const ty = col.ty;
        const vTan = pvx * tx + pvy * ty;
        const driveShare = w.isFront ? this.stats.fourWD : (1 - this.stats.fourWD);
        const maxGrip = (fNormal + mass * gravity * 0.52) * this.stats.grip * this.stage.friction * 1.18;

        let fTan = 0;
        if (gas) {
          // Accelerate driven wheel
          const targetWheelSpd = this.stats.maxWheelSpeed;
          const torqueCurve = Math.max(0.22, 1 - Math.max(0, w.omega) / (targetWheelSpd * 1.2));
          const driveEffort = this.stats.engineTorque * (0.45 + driveShare * 1.25) * torqueCurve;
          fTan = Math.min(maxGrip, driveEffort);
          // Wheel spin feedback
          const desiredOmega = Math.min(targetWheelSpd, vTan / w.radius + 7.5 * (0.3 + driveShare));
          w.omega += (desiredOmega - w.omega) * Math.min(1, dt * 18);
        } else if (brake) {
          if (vTan > 42) {
            // Braking while moving forward
            fTan = -Math.min(maxGrip * 1.05, this.stats.engineTorque * 0.95);
            w.omega *= Math.max(0, 1 - dt * 16);
          } else {
            // Reverse gear!
            const revTarget = -this.stats.maxWheelSpeed * 0.52;
            const revEffort = this.stats.engineTorque * (0.38 + driveShare * 0.72);
            fTan = -Math.min(maxGrip * 0.85, revEffort);
            const desiredOmega = Math.max(revTarget, vTan / w.radius - 4.5);
            w.omega += (desiredOmega - w.omega) * Math.min(1, dt * 14);
          }
        } else {
          // Natural rolling resistance
          fTan = -vTan * 0.42 * mass;
          w.omega = vTan / w.radius;
        }

        w.slip = w.omega * w.radius - vTan;
        fx += tx * fTan;
        fy += ty * fTan;

        // Authentic HCR wheelie weight transfer (subtle torque from traction patch below COM)
        const driveRy = ry + w.radius * 0.22;
        torque += (rx * (ty * fTan) - driveRy * (tx * fTan)) * 0.28;
      } else {
        // Airborne wheel droops smoothly to rest length
        w.grounded = false;
        w.extension += (w.restLen - w.extension) * Math.min(1, dt * 15);
        w.worldX = mx + downX * w.extension;
        w.worldY = my + downY * w.extension;
        w.slip = 0;

        const driveShare = w.isFront ? this.stats.fourWD : (1 - this.stats.fourWD);
        if (gas) {
          w.omega += (this.stats.maxWheelSpeed - w.omega) * Math.min(1, dt * (6 + driveShare * 10));
        } else if (brake) {
          w.omega += (-this.stats.maxWheelSpeed * 0.5 - w.omega) * Math.min(1, dt * 9);
        } else {
          w.omega *= Math.max(0, 1 - dt * 1.4);
        }
      }

      w.angle += w.omega * dt;
    }

    // 2. Signature Hill Climb Racing pitch control (Gas = nose up / backflip, Brake = nose down / frontflip)
    // Gentle on two wheels so full throttle doesn't uncontrollably backflip on flat ground,
    // full crisp rotation control in mid-air and wheelies!
    const airFactor = groundedCount === 0 ? 1.0 : groundedCount === 1 ? 0.52 : 0.1;
    if (gas) {
      torque -= this.stats.airTorque * inertia * airFactor;
    }
    if (brake) {
      torque += this.stats.airTorque * inertia * airFactor * 1.04;
    }

    // Integrate linear & angular motion
    this.vx += (fx / mass) * dt;
    this.vy += (fy / mass) * dt;
    this.omega += (torque / inertia) * dt;

    // Gentle aerodynamic & angular stability damping
    this.vx *= Math.pow(0.996, dt * 60);
    this.vy *= Math.pow(0.998, dt * 60);
    this.omega *= Math.pow(groundedCount > 0 ? 0.94 : 0.988, dt * 60);

    // Clamp max angular spin so flips stay crispy & readable
    const maxOmega = 6.2;
    if (this.omega > maxOmega) this.omega = maxOmega;
    else if (this.omega < -maxOmega) this.omega = -maxOmega;

    // Speed cap for clean camera tracking
    const maxVx = this.stats.maxWheelSpeed * 28;
    if (this.vx > maxVx) this.vx = maxVx;

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.angle += this.omega * dt;

    // Prevent escaping left wall
    if (this.x < -420) {
      this.x = -420;
      if (this.vx < 0) this.vx *= -0.3;
    }

    // 3. Chassis bumper & rollbar collisions
    const c2 = Math.cos(this.angle);
    const s2 = Math.sin(this.angle);
    for (const colDef of v.colliders) {
      const wx = this.x + colDef.x * c2 - colDef.y * s2;
      const wy = this.y + colDef.x * s2 + colDef.y * c2;
      const hit = this.terrain.queryCircleCollision(wx, wy, colDef.r);
      if (hit.hit) {
        const push = Math.min(hit.penetration, 18) * 0.72;
        this.x += hit.nx * push;
        this.y += hit.ny * push;

        const rx = wx - this.x;
        const ry = wy - this.y;
        const pvx = this.vx - this.omega * ry;
        const pvy = this.vy + this.omega * rx;
        const vNorm = pvx * hit.nx + pvy * hit.ny;
        if (vNorm < 0) {
          if (vNorm < -150 && this.thudCooldown <= 0 && audio) {
            audio.playThud(Math.min(1, Math.abs(vNorm) / 420));
            this.thudCooldown = 0.25;
          }
          const restitution = 0.22;
          const rCrossN = rx * hit.ny - ry * hit.nx;
          const denom = 1 / mass + (rCrossN * rCrossN) / inertia;
          const j = (-(1 + restitution) * vNorm) / denom;
          this.vx += (hit.nx * j) / mass;
          this.vy += (hit.ny * j) / mass;
          this.omega += (rCrossN * j) / inertia;

          // Friction scrape along ground
          const vTan = pvx * hit.tx + pvy * hit.ty;
          const jt = -vTan * 0.14;
          this.vx += hit.tx * jt;
          this.vy += hit.ty * jt;
        }
      }
    }

    // 4. Driver Head collision -> NECK SNAP / DRIVER DOWN!
    if (!this.driverDown) {
      const d = v.driver;
      const neckX = this.x + d.neckX * c2 - d.neckY * s2;
      const neckY = this.y + d.neckX * s2 + d.neckY * c2;
      const headAng = this.angle + this.headTilt;
      const neckLen = d.headRadius * 0.72;
      const hx = neckX + Math.sin(headAng) * neckLen;
      const hy = neckY - Math.cos(headAng) * neckLen;

      const headHit = this.terrain.queryCircleCollision(hx, hy, d.headRadius * 0.85);
      // Monster truck cab roof shields small scrapes unless strongly inverted
      const upsideDown = Math.cos(this.angle) < (d.insideCab ? -0.35 : 0.28);
      const hardHit = headHit.penetration > (d.insideCab ? 8 : 3.5);

      if (headHit.hit && (upsideDown || hardHit)) {
        this.driverDown = true;
        this.deadTimer = 0;
        // Bounce chassis slightly off head impact
        this.x += headHit.nx * headHit.penetration * 0.5;
        this.y += headHit.ny * headHit.penetration * 0.5;
        this.vx *= 0.45;
        this.vy = Math.min(this.vy, -80);
        this.omega *= 0.35;

        if (audio) audio.playNeckSnap();
        if (particles) {
          particles.spawnImpactStars(hx, hy, 10);
          particles.addScreenBanner('DRIVER DOWN!', '翻车撞头啦！', '#ff4d4d');
        }
        if (this.callbacks.onDriverDown) {
          this.callbacks.onDriverDown();
        }
      }
    }
  }

  updateTricks(dt, particles, audio) {
    if (this.driverDown) return;

    const anyGrounded = this.wheels[0].grounded || this.wheels[1].grounded;

    if (!anyGrounded) {
      this.airTime += dt;
      this.groundedTimer = 0;
      this.flipAccum += this.omega * dt;

      // Live Air Time bonus milestones (classic HCR style!)
      if (this.airTime >= this.nextAirMilestone) {
        const bonus = 1000;
        this.runCoins += bonus;
        this.totalAirBonus += bonus;
        this.nextAirMilestone += 1.05;
        if (audio) audio.playTrickBonus();
        if (particles) {
          particles.addScreenBanner(`AIR TIME +${bonus}`, `滞空特技 ${this.airTime.toFixed(1)}s`, '#ffe033');
        }
        if (this.callbacks.onBonusCoins) this.callbacks.onBonusCoins(bonus);
      }

      // Detect full 360 Backflip / Frontflip
      const flipThreshold = Math.PI * 1.72;
      if (this.flipAccum <= -flipThreshold) {
        this.flipAccum += Math.PI * 2;
        this.flipsCount++;
        const bonus = 1000;
        this.runCoins += bonus;
        if (audio) audio.playTrickBonus();
        if (particles) {
          particles.addScreenBanner(`BACKFLIP +${bonus}`, '完美后空翻！', '#ffae2b');
        }
        if (this.callbacks.onBonusCoins) this.callbacks.onBonusCoins(bonus);
      } else if (this.flipAccum >= flipThreshold) {
        this.flipAccum -= Math.PI * 2;
        this.flipsCount++;
        const bonus = 1000;
        this.runCoins += bonus;
        if (audio) audio.playTrickBonus();
        if (particles) {
          particles.addScreenBanner(`FRONTFLIP +${bonus}`, '炫酷前空翻！', '#ffae2b');
        }
        if (this.callbacks.onBonusCoins) this.callbacks.onBonusCoins(bonus);
      }
    } else {
      this.groundedTimer += dt;
      if (this.groundedTimer > 0.22) {
        this.airTime = 0;
        this.nextAirMilestone = 1.25;
        this.flipAccum = 0;
      }
    }
  }

  checkCollectibles(particles, audio) {
    const pickupPoints = [
      { x: this.x, y: this.y, r: 58 },
      { x: this.wheels[0].worldX, y: this.wheels[0].worldY, r: this.wheels[0].radius + 22 },
      { x: this.wheels[1].worldX, y: this.wheels[1].worldY, r: this.wheels[1].radius + 22 },
      { x: this.headWorldX, y: this.headWorldY, r: 30 },
    ];

    // Check coins near the vehicle
    for (const coin of this.terrain.coins) {
      if (coin.collected) continue;
      if (Math.abs(coin.x - this.x) > 160) continue;

      for (const pt of pickupPoints) {
        const dx = coin.x - pt.x;
        const dy = coin.y - pt.y;
        if (dx * dx + dy * dy <= pt.r * pt.r) {
          coin.collected = true;
          this.runCoins += coin.value;
          if (audio) audio.playCoin(coin.value);
          if (particles) particles.spawnCoinBurst(coin.x, coin.y, coin.value);
          if (this.callbacks.onCoinCollected) this.callbacks.onCoinCollected(coin.value);
          break;
        }
      }
    }

    // Check fuel cans near the vehicle
    for (const fuelCan of this.terrain.fuels) {
      if (fuelCan.collected) continue;
      if (Math.abs(fuelCan.x - this.x) > 160) continue;

      for (const pt of pickupPoints) {
        const dx = fuelCan.x - pt.x;
        const dy = fuelCan.y - pt.y;
        const r = pt.r + 12;
        if (dx * dx + dy * dy <= r * r) {
          fuelCan.collected = true;
          this.fuel = this.maxFuel;
          this.outOfFuelStopTimer = 0;
          if (audio) audio.playFuel();
          if (particles) particles.spawnFuelBurst(fuelCan.x, fuelCan.y);
          break;
        }
      }
    }
  }
}

  HCR.VehiclePhysics = VehiclePhysics;
})(window.HCR = window.HCR || {});
