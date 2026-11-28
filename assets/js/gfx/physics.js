import { clamp } from '../core/format.js';

/**
 * 1D critically/under-damped spring oscillator for levels, pulses, bounces, and rotations.
 */
export class Spring1D {
  constructor(initial = 0, { stiffness = 120, damping = 14, min = -Infinity, max = Infinity } = {}) {
    this.value = initial;
    this.target = initial;
    this.velocity = 0;
    this.stiffness = stiffness;
    this.damping = damping;
    this.min = min;
    this.max = max;
  }

  impulse(deltaV) {
    this.velocity += deltaV;
  }

  setTarget(t) {
    this.target = clamp(t, this.min, this.max);
  }

  snap(v) {
    const c = clamp(v, this.min, this.max);
    this.value = c;
    this.target = c;
    this.velocity = 0;
  }

  step(dt) {
    const h = Math.min(dt, 0.04);
    const force = (this.target - this.value) * this.stiffness - this.velocity * this.damping;
    this.velocity += force * h;
    this.value += this.velocity * h;
    if (this.value < this.min) {
      this.value = this.min;
      if (this.velocity < 0) this.velocity *= -0.3;
    } else if (this.value > this.max) {
      this.value = this.max;
      if (this.velocity > 0) this.velocity *= -0.3;
    }
    return this.value;
  }
}

/**
 * 2D Slosh pendulum simulating physical liquid tilt, wobble, viscosity, and surface ripples.
 */
export class SloshPendulum2D {
  constructor({ stiffness = 42, damping = 2.6, maxTilt = 0.42 } = {}) {
    this.x = 0;
    this.z = 0;
    this.vx = 0;
    this.vz = 0;
    this.stiffness = stiffness;
    this.damping = damping;
    this.maxTilt = maxTilt;
    this.rippleAmp = 0;
    this.ripplePhase = 0;
    this.swirlSpeed = 0;
  }

  setViscosity(viscosity = 0.3) {
    // viscosity 0 (water/magic) -> lively fast slosh; 1 (thick honey) -> slow heavy viscous wave
    const v = clamp(viscosity, 0, 1);
    this.stiffness = 52 - v * 32;
    this.damping = 1.6 + v * 5.2;
  }

  impulse(strength = 1.0, angle = Math.random() * Math.PI * 2) {
    const s = clamp(strength, 0.1, 2.5);
    this.vx += Math.cos(angle) * s * 2.4;
    this.vz += Math.sin(angle) * s * 2.4;
    this.rippleAmp = clamp(this.rippleAmp + s * 0.55, 0, 1.5);
    this.swirlSpeed = clamp(this.swirlSpeed + s * 1.4, 0, 4.0);
  }

  step(dt, idleMotion = true, t = 0) {
    const h = Math.min(dt, 0.035);
    // Subtle living ambient slosh so liquid feels alive even between donations
    const idleX = idleMotion ? Math.sin(t * 1.45) * 0.032 + Math.cos(t * 2.3) * 0.015 : 0;
    const idleZ = idleMotion ? Math.cos(t * 1.2) * 0.028 + Math.sin(t * 1.95) * 0.014 : 0;

    const ax = (idleX - this.x) * this.stiffness - this.vx * this.damping;
    const az = (idleZ - this.z) * this.stiffness - this.vz * this.damping;
    this.vx += ax * h;
    this.vz += az * h;
    this.x = clamp(this.x + this.vx * h, -this.maxTilt, this.maxTilt);
    this.z = clamp(this.z + this.vz * h, -this.maxTilt, this.maxTilt);

    this.rippleAmp *= Math.exp(-h * (1.2 + this.damping * 0.28));
    this.ripplePhase += h * (7.5 + this.rippleAmp * 4.0);
    this.swirlSpeed *= Math.exp(-h * 0.85);
  }
}

/**
 * Multi-mode elastic oscillator for spherical harmonic jelly/slime deformation (l=2, l=3 modes).
 */
export class MultiModeJiggle {
  constructor() {
    this.squash = new Spring1D(0, { stiffness: 165, damping: 6.2, min: -0.55, max: 0.65 });
    this.mode2A = new Spring1D(0, { stiffness: 140, damping: 4.8, min: -0.6, max: 0.6 });
    this.mode2B = new Spring1D(0, { stiffness: 155, damping: 5.0, min: -0.6, max: 0.6 });
    this.mode3 = new Spring1D(0, { stiffness: 230, damping: 5.5, min: -0.5, max: 0.5 });
    this.hop = new Spring1D(0, { stiffness: 130, damping: 8.5, min: -0.25, max: 1.4 });
  }

  setElasticity(e = 0.7) {
    const k = clamp(e, 0.1, 1.0);
    this.squash.damping = 9.5 - k * 5.2;
    this.mode2A.damping = 8.0 - k * 4.5;
    this.mode2B.damping = 8.2 - k * 4.6;
    this.mode3.damping = 9.0 - k * 4.8;
  }

  impulse(power = 1.0) {
    const p = clamp(power, 0.2, 2.2);
    this.squash.impulse(-3.8 * p);
    this.hop.impulse(3.2 * p);
    this.mode2A.impulse((Math.random() > 0.5 ? 1 : -1) * 3.0 * p);
    this.mode2B.impulse((Math.random() > 0.5 ? 1 : -1) * 2.6 * p);
    this.mode3.impulse(3.4 * p);
  }

  step(dt, idle = true, t = 0) {
    this.squash.setTarget(idle ? Math.sin(t * 2.2) * 0.045 : 0);
    this.mode2A.setTarget(idle ? Math.sin(t * 1.7 + 0.5) * 0.025 : 0);
    this.mode2B.setTarget(idle ? Math.cos(t * 1.5) * 0.022 : 0);
    this.mode3.setTarget(0);
    this.hop.setTarget(0);

    this.squash.step(dt);
    this.mode2A.step(dt);
    this.mode2B.step(dt);
    this.mode3.step(dt);
    this.hop.step(dt);
  }
}

/**
 * Damped camera/object impact shake impulse.
 */
export class ShakeImpulse {
  constructor() {
    this.energy = 0;
    this.phase = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    this.roll = 0;
  }

  trigger(strength = 0.6) {
    this.energy = clamp(this.energy + strength, 0, 1.8);
  }

  step(dt) {
    const h = Math.min(dt, 0.04);
    this.phase += h * 36.0;
    this.energy *= Math.exp(-h * 4.8);
    const e2 = this.energy * this.energy;
    this.offsetX = Math.sin(this.phase * 1.13) * e2 * 0.07;
    this.offsetY = Math.cos(this.phase * 1.47) * e2 * 0.055;
    this.roll = Math.sin(this.phase * 0.89) * e2 * 0.035;
  }
}
