/**
 * Particle effects and floating cartoon pop-up banners for Hill Climb Racing.
 * Handles dirt/snow/sand/moon dust kicks, exhaust puffs, coin sparkles,
 * fuel pickup bursts, impact stars, and classic yellow-outlined HCR trick texts.
 */
(function (HCR) {
  'use strict';

  class ParticleSystem {
  constructor() {
    this.particles = [];
    this.popups = [];
    this.screenPopups = []; // Big centered comic announcements (BACKFLIP, AIR TIME, NEW RECORD)
  }

  clear() {
    this.particles.length = 0;
    this.popups.length = 0;
    this.screenPopups.length = 0;
  }

  spawnDirt(x, y, vx, vy, color, count = 2, gravity = 520) {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        type: 'dirt',
        x: x + (Math.random() - 0.5) * 8,
        y: y + (Math.random() - 0.5) * 4,
        vx: vx + (Math.random() - 0.5) * 90,
        vy: vy - Math.random() * 85 - 20,
        size: 3 + Math.random() * 4.5,
        color,
        alpha: 1,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        gravity,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 10,
      });
    }
  }

  spawnExhaust(x, y, vx, vy, scale = 1) {
    this.particles.push({
      type: 'smoke',
      x,
      y,
      vx: vx + (Math.random() - 0.5) * 28,
      vy: vy - 18 - Math.random() * 25,
      size: (5 + Math.random() * 4) * scale,
      grow: 18 * scale,
      color: '#e5e7eb',
      alpha: 0.62,
      life: 0.45 + Math.random() * 0.25,
      maxLife: 0.7,
      gravity: -35,
    });
  }

  spawnCoinBurst(x, y, value) {
    for (let i = 0; i < 10; i++) {
      const ang = (Math.PI * 2 * i) / 10 + Math.random() * 0.4;
      const spd = 70 + Math.random() * 110;
      this.particles.push({
        type: 'spark',
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        size: 3 + Math.random() * 3.5,
        color: i % 2 === 0 ? '#ffe033' : '#ffffff',
        alpha: 1,
        life: 0.32 + Math.random() * 0.22,
        maxLife: 0.54,
        gravity: 220,
      });
    }
    this.addWorldPopup(x, y - 16, `+${value}`, '#ffd926', 24);
  }

  spawnFuelBurst(x, y) {
    for (let i = 0; i < 16; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 80 + Math.random() * 140;
      this.particles.push({
        type: 'spark',
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        size: 4 + Math.random() * 4,
        color: i % 3 === 0 ? '#ff3b30' : i % 3 === 1 ? '#ffd926' : '#4cd964',
        alpha: 1,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
        gravity: 240,
      });
    }
    this.addWorldPopup(x, y - 28, 'FUEL FULL!', '#4dff77', 26);
  }

  spawnImpactStars(x, y, count = 8) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.3;
      const spd = 85 + Math.random() * 115;
      this.particles.push({
        type: 'star',
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 60,
        size: 7 + Math.random() * 5,
        color: i % 2 === 0 ? '#ffe033' : '#ff5533',
        alpha: 1,
        life: 0.65 + Math.random() * 0.35,
        maxLife: 1.0,
        gravity: 340,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 12,
      });
    }
  }

  addWorldPopup(x, y, text, color = '#ffd926', fontSize = 24) {
    this.popups.push({
      x,
      y,
      vy: -65,
      text,
      color,
      fontSize,
      life: 0.95,
      maxLife: 0.95,
    });
  }

  addScreenBanner(title, subtitle = '', color = '#ffe033') {
    this.screenPopups.push({
      title,
      subtitle,
      color,
      life: 1.45,
      maxLife: 1.45,
      offsetY: this.screenPopups.length * 46,
    });
    if (this.screenPopups.length > 3) {
      this.screenPopups.shift();
    }
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += (p.gravity || 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.grow) p.size += p.grow * dt;
      if (p.vRot) p.rotation += p.vRot * dt;
      p.alpha = Math.max(0, p.life / p.maxLife);
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y += pop.vy * dt;
      pop.vy *= 0.95;
    }

    for (let i = this.screenPopups.length - 1; i >= 0; i--) {
      const sp = this.screenPopups[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        this.screenPopups.splice(i, 1);
      }
    }
  }

  renderWorld(ctx) {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      if (p.type === 'smoke') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'dirt') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#1b1410';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(-p.size * 0.5, -p.size * 0.45, p.size, p.size * 0.9, 2);
        ctx.fill();
        ctx.stroke();
      } else if (p.type === 'spark') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'star') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const a1 = (k * Math.PI * 2) / 5 - Math.PI / 2;
          const a2 = a1 + Math.PI / 5;
          const r1 = p.size;
          const r2 = p.size * 0.46;
          if (k === 0) ctx.moveTo(Math.cos(a1) * r1, Math.sin(a1) * r1);
          else ctx.lineTo(Math.cos(a1) * r1, Math.sin(a1) * r1);
          ctx.lineTo(Math.cos(a2) * r2, Math.sin(a2) * r2);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const pop of this.popups) {
      const t = 1 - pop.life / pop.maxLife;
      const alpha = pop.life < 0.25 ? pop.life / 0.25 : 1;
      const scale = t < 0.14 ? 0.65 + (t / 0.14) * 0.5 : 1.05;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(pop.x, pop.y);
      ctx.scale(scale, scale);
      ctx.font = `900 ${pop.fontSize}px "Arial Black", "Impact", "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1a1108';
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
  }

  renderScreenBanners(ctx, canvasWidth) {
    let idx = 0;
    for (const sp of this.screenPopups) {
      const progress = 1 - sp.life / sp.maxLife;
      const alpha = sp.life < 0.3 ? sp.life / 0.3 : 1;
      const popScale = progress < 0.12 ? 0.4 + (progress / 0.12) * 0.75 : progress < 0.2 ? 1.15 - ((progress - 0.12) / 0.08) * 0.15 : 1;
      const y = 112 + idx * 54 - progress * 24;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(canvasWidth * 0.5, y);
      ctx.scale(popScale, popScale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';

      ctx.font = '900 32px "Arial Black", "Impact", "PingFang SC", sans-serif';
      ctx.lineWidth = 7;
      ctx.strokeStyle = '#18100a';
      ctx.strokeText(sp.title, 0, 0);
      ctx.fillStyle = sp.color;
      ctx.fillText(sp.title, 0, 0);

      if (sp.subtitle) {
        ctx.font = '900 20px "Arial Black", "PingFang SC", sans-serif';
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#18100a';
        ctx.strokeText(sp.subtitle, 0, 26);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(sp.subtitle, 0, 26);
      }

      ctx.restore();
      idx++;
    }
  }
}

  HCR.ParticleSystem = ParticleSystem;
})(window.HCR = window.HCR || {});
