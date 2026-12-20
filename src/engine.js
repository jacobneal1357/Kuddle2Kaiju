import * as THREE from 'three';
import {
  ISLAND_RADIUS,
  COLOSSEUM_RADIUS,
  SHOWDOWN_STOCKS,
  CLASSES,
  CLASS_ORDER,
  STAGE_CONFIG,
  STAGE_THRESHOLDS,
  MATCH_MODES,
  PHASE_INFO,
  FOOD_TYPES,
  CRITTER_TYPES,
  ALPHA_PREY_STATS,
  SHRINE_XP,
  SHRINE_HEAL_PCT,
  SHRINE_BUFF_DURATION,
  NET_PACKETS,
  getStageFromXp,
  getStageProgress,
  getTerrainHeight
} from './config.js';
import {
  createCreatureMesh,
  updateCreatureAnimation,
  createToonGradientMap,
  createNameplate,
  updateNameplate,
  disposeNameplate
} from './models.js';
import { WorldManager } from './world.js';

// Reusable scratch vectors to minimize GC churn in the 60fps loop
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function distSqXZ(ax, az, bx, bz) {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

function distXZ(ax, az, bx, bz) {
  return Math.hypot(ax - bx, az - bz);
}

/**
 * Procedural Web Audio API sound effects synthesizer.
 * Zero external audio assets; safe no-ops if locked, unavailable, or muted.
 */
export class SoundFX {
  constructor() {
    this._ctx = null;
    this._master = null;
    this._comp = null;
    this._noiseBuffer = null;
    this._muted = false;
  }

  _ensureContext() {
    if (this._muted) return null;
    if (!this._ctx) {
      try {
        const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
        if (!AC) return null;
        this._ctx = new AC();
        this._comp = this._ctx.createDynamicsCompressor();
        this._comp.threshold.value = -14;
        this._comp.knee.value = 18;
        this._comp.ratio.value = 6;
        this._comp.attack.value = 0.005;
        this._comp.release.value = 0.14;

        this._master = this._ctx.createGain();
        this._master.gain.value = 0.42;

        this._comp.connect(this._master);
        this._master.connect(this._ctx.destination);
      } catch {
        return null;
      }
    }
    if (this._ctx.state === 'suspended') {
      try {
        this._ctx.resume().catch(() => {});
      } catch {
        // Ignore autoplay rejection
      }
    }
    return this._ctx.state === 'running' ? this._ctx : null;
  }

  _getNoiseBuffer(ctx) {
    if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) {
      return this._noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 1.0);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuffer = buffer;
    return buffer;
  }

  unlock() {
    if (!this._ctx) {
      try {
        const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
        if (!AC) return;
        this._ctx = new AC();
        this._comp = this._ctx.createDynamicsCompressor();
        this._comp.threshold.value = -14;
        this._comp.knee.value = 18;
        this._comp.ratio.value = 6;
        this._comp.attack.value = 0.005;
        this._comp.release.value = 0.14;

        this._master = this._ctx.createGain();
        this._master.gain.value = this._muted ? 0 : 0.42;

        this._comp.connect(this._master);
        this._master.connect(this._ctx.destination);
      } catch {
        return;
      }
    }
    if (this._ctx && this._ctx.state === 'suspended') {
      try {
        this._ctx.resume().catch(() => {});
      } catch {
        // ignore
      }
    }
  }

  setMuted(muted) {
    this._muted = Boolean(muted);
    if (this._master && this._ctx) {
      this._master.gain.setTargetAtTime(this._muted ? 0 : 0.42, this._ctx.currentTime, 0.02);
    }
  }

  isMuted() {
    return this._muted;
  }

  _tone(ctx, { type = 'sine', fStart = 440, fEnd = 440, duration = 0.15, gain = 0.25, delay = 0, attack = 0.006, filterFreq = 0, filterQ = 1, detune = 0 }) {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, fStart), t0);
    if (fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), t0 + duration);
    }
    if (detune) osc.detune.value = detune;

    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    if (filterFreq > 0) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(filterFreq, t0);
      f.Q.value = filterQ;
      osc.connect(f);
      f.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(this._comp);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  _noise(ctx, { duration = 0.15, gain = 0.2, delay = 0, filterType = 'bandpass', fStart = 1200, fEnd = 600, q = 1.2, attack = 0.004 }) {
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this._getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, fStart), t0);
    if (fEnd !== fStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd), t0 + duration);
    }
    filter.Q.value = q;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this._comp);
    src.start(t0);
    src.stop(t0 + duration + 0.03);
  }

  playChomp() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._noise(ctx, { duration: 0.09, gain: 0.28, filterType: 'bandpass', fStart: 1800, fEnd: 420, q: 1.5 });
    this._tone(ctx, { type: 'triangle', fStart: 280, fEnd: 88, duration: 0.11, gain: 0.26 });
    this._tone(ctx, { type: 'sawtooth', fStart: 190, fEnd: 60, duration: 0.08, gain: 0.14, delay: 0.02, filterFreq: 700 });
  }

  playSqueak() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const base = 780 + Math.random() * 140;
    this._tone(ctx, { type: 'sine', fStart: base, fEnd: base * 1.48, duration: 0.075, gain: 0.18, attack: 0.008 });
    this._tone(ctx, { type: 'sine', fStart: base * 1.32, fEnd: base * 0.92, duration: 0.09, gain: 0.14, delay: 0.07, attack: 0.006 });
  }

  playJump() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._tone(ctx, { type: 'sine', fStart: 210, fEnd: 540, duration: 0.16, gain: 0.2, attack: 0.01 });
    this._tone(ctx, { type: 'triangle', fStart: 180, fEnd: 410, duration: 0.12, gain: 0.09, delay: 0.02 });
  }

  playEat(isCrystal = false) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (isCrystal) {
      const notes = [880, 1174.66, 1567.98, 2093];
      notes.forEach((n, i) => {
        this._tone(ctx, { type: 'sine', fStart: n, fEnd: n * 1.03, duration: 0.22, gain: 0.14, delay: i * 0.04, attack: 0.005 });
      });
      this._tone(ctx, { type: 'triangle', fStart: 1320, fEnd: 1760, duration: 0.26, gain: 0.08, delay: 0.05 });
    } else {
      // Crisp bubbly pop-chomp
      this._tone(ctx, { type: 'sine', fStart: 360, fEnd: 720, duration: 0.08, gain: 0.22, attack: 0.005 });
      this._tone(ctx, { type: 'sine', fStart: 520, fEnd: 980, duration: 0.09, gain: 0.18, delay: 0.055, attack: 0.005 });
      this._noise(ctx, { duration: 0.05, gain: 0.08, filterType: 'highpass', fStart: 2200, fEnd: 3200, q: 0.9 });
    }
  }

  playEvolve(stage = 2) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const isKaiju = stage >= 3;
    const roarDur = isKaiju ? 1.35 : 0.95;

    // Massive rising resonant roar
    const root = isKaiju ? 62 : 95;
    [-14, 0, 14].forEach((det) => {
      this._tone(ctx, {
        type: 'sawtooth',
        fStart: root * 0.85,
        fEnd: root * (isKaiju ? 2.1 : 2.3),
        duration: roarDur,
        gain: isKaiju ? 0.15 : 0.12,
        attack: 0.08,
        filterFreq: isKaiju ? 1400 : 1200,
        filterQ: 2.2,
        detune: det
      });
    });
    this._noise(ctx, {
      duration: roarDur * 0.9,
      gain: isKaiju ? 0.24 : 0.16,
      filterType: 'bandpass',
      fStart: 260,
      fEnd: isKaiju ? 1900 : 1400,
      q: 1.4,
      attack: 0.07
    });
    // Sub boom drop
    this._tone(ctx, { type: 'sine', fStart: isKaiju ? 110 : 130, fEnd: 36, duration: 0.75, gain: 0.36, delay: 0.04, attack: 0.01 });

    // Shimmering heroic chord burst
    const chord = isKaiju
      ? [261.63, 329.63, 392.0, 493.88, 587.33, 783.99, 1046.5]
      : [293.66, 369.99, 440.0, 587.33, 739.99];
    chord.forEach((freq, i) => {
      this._tone(ctx, {
        type: i < 2 ? 'triangle' : 'sine',
        fStart: freq * 0.98,
        fEnd: freq,
        duration: isKaiju ? 1.15 : 0.8,
        gain: 0.11,
        delay: 0.22 + i * 0.045,
        attack: 0.03
      });
    });
  }

  playHit(heavy = false) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (heavy) {
      this._tone(ctx, { type: 'sine', fStart: 155, fEnd: 42, duration: 0.24, gain: 0.36 });
      this._tone(ctx, { type: 'square', fStart: 140, fEnd: 55, duration: 0.12, gain: 0.15, filterFreq: 520 });
      this._noise(ctx, { duration: 0.16, gain: 0.28, filterType: 'lowpass', fStart: 1400, fEnd: 280, q: 1.0 });
    } else {
      this._tone(ctx, { type: 'triangle', fStart: 220, fEnd: 78, duration: 0.11, gain: 0.26 });
      this._noise(ctx, { duration: 0.08, gain: 0.18, filterType: 'bandpass', fStart: 1600, fEnd: 650, q: 1.1 });
    }
  }

  playBeam() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    // Sci-fi volcanic hum
    this._tone(ctx, { type: 'sawtooth', fStart: 110, fEnd: 72, duration: 0.65, gain: 0.16, attack: 0.03, filterFreq: 900, filterQ: 3.0 });
    this._tone(ctx, { type: 'sawtooth', fStart: 222, fEnd: 148, duration: 0.62, gain: 0.1, attack: 0.025, filterFreq: 1800, filterQ: 2.2, detune: 9 });
    this._tone(ctx, { type: 'sine', fStart: 68, fEnd: 44, duration: 0.7, gain: 0.28, attack: 0.02 });
    this._noise(ctx, { duration: 0.58, gain: 0.2, filterType: 'bandpass', fStart: 2400, fEnd: 720, q: 2.0, attack: 0.02 });
  }

  playSlam() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._tone(ctx, { type: 'sine', fStart: 130, fEnd: 28, duration: 0.52, gain: 0.44, attack: 0.004 });
    this._tone(ctx, { type: 'triangle', fStart: 95, fEnd: 34, duration: 0.38, gain: 0.26 });
    this._noise(ctx, { duration: 0.42, gain: 0.34, filterType: 'lowpass', fStart: 1100, fEnd: 160, q: 0.9 });
  }

  playBlink() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._noise(ctx, { duration: 0.18, gain: 0.2, filterType: 'bandpass', fStart: 400, fEnd: 3600, q: 2.6 });
    this._tone(ctx, { type: 'sine', fStart: 580, fEnd: 1620, duration: 0.16, gain: 0.18, attack: 0.008 });
    this._tone(ctx, { type: 'triangle', fStart: 1200, fEnd: 360, duration: 0.2, gain: 0.1, delay: 0.04 });
  }

  playTongue() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._noise(ctx, { duration: 0.14, gain: 0.22, filterType: 'bandpass', fStart: 600, fEnd: 2900, q: 3.0 });
    this._tone(ctx, { type: 'sine', fStart: 280, fEnd: 920, duration: 0.09, gain: 0.18 });
    this._tone(ctx, { type: 'sine', fStart: 920, fEnd: 260, duration: 0.14, gain: 0.16, delay: 0.09 });
  }

  playCloak() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._noise(ctx, { duration: 0.55, gain: 0.18, filterType: 'bandpass', fStart: 1400, fEnd: 320, q: 1.8, attack: 0.06 });
    this._tone(ctx, { type: 'sine', fStart: 520, fEnd: 190, duration: 0.45, gain: 0.12, attack: 0.04 });
    this._tone(ctx, { type: 'sine', fStart: 780, fEnd: 285, duration: 0.42, gain: 0.08, delay: 0.05, attack: 0.04 });
  }

  playBoulder() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._noise(ctx, { duration: 0.28, gain: 0.26, filterType: 'lowpass', fStart: 700, fEnd: 220, q: 1.3 });
    this._tone(ctx, { type: 'triangle', fStart: 140, fEnd: 52, duration: 0.24, gain: 0.28 });
  }

  playRoll() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._tone(ctx, { type: 'sawtooth', fStart: 90, fEnd: 240, duration: 0.28, gain: 0.16, filterFreq: 850, filterQ: 2.0 });
    this._tone(ctx, { type: 'triangle', fStart: 120, fEnd: 310, duration: 0.22, gain: 0.14, delay: 0.06 });
    this._noise(ctx, { duration: 0.34, gain: 0.22, filterType: 'bandpass', fStart: 420, fEnd: 1200, q: 1.5 });
  }

  playShield() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._tone(ctx, { type: 'sine', fStart: 440, fEnd: 660, duration: 0.25, gain: 0.18, attack: 0.015 });
    this._tone(ctx, { type: 'triangle', fStart: 880, fEnd: 1320, duration: 0.28, gain: 0.12, delay: 0.03, attack: 0.015 });
  }

  playBurrow() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._noise(ctx, { duration: 0.38, gain: 0.28, filterType: 'lowpass', fStart: 540, fEnd: 140, q: 1.2 });
    this._tone(ctx, { type: 'sine', fStart: 160, fEnd: 46, duration: 0.34, gain: 0.28 });
  }

  playDeflect() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._tone(ctx, { type: 'sine', fStart: 980, fEnd: 2100, duration: 0.18, gain: 0.24, attack: 0.004 });
    this._tone(ctx, { type: 'triangle', fStart: 1480, fEnd: 2800, duration: 0.22, gain: 0.14, delay: 0.025 });
  }

  playKO() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._tone(ctx, { type: 'sine', fStart: 180, fEnd: 26, duration: 0.85, gain: 0.45, attack: 0.005 });
    this._tone(ctx, { type: 'sawtooth', fStart: 220, fEnd: 55, duration: 0.72, gain: 0.18, filterFreq: 900 });
    this._noise(ctx, { duration: 0.65, gain: 0.32, filterType: 'lowpass', fStart: 1600, fEnd: 180, q: 0.8 });
    this._tone(ctx, { type: 'triangle', fStart: 523.25, fEnd: 261.63, duration: 0.55, gain: 0.14, delay: 0.06 });
  }

  playVictory() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const notes = [392.0, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this._tone(ctx, { type: 'triangle', fStart: n, fEnd: n, duration: i === notes.length - 1 ? 0.95 : 0.28, gain: 0.16, delay: i * 0.11, attack: 0.015 });
      this._tone(ctx, { type: 'sine', fStart: n * 1.5, fEnd: n * 1.5, duration: 0.4, gain: 0.06, delay: i * 0.11 + 0.02, attack: 0.02 });
    });
  }

  playDefeat() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const notes = [392.0, 349.23, 311.13, 261.63];
    notes.forEach((n, i) => {
      this._tone(ctx, { type: 'triangle', fStart: n, fEnd: n * 0.97, duration: i === notes.length - 1 ? 0.85 : 0.3, gain: 0.16, delay: i * 0.14, attack: 0.02 });
    });
  }

  playPhaseChange() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._tone(ctx, { type: 'sawtooth', fStart: 130.81, fEnd: 196.0, duration: 0.72, gain: 0.14, attack: 0.06, filterFreq: 750, filterQ: 2.0 });
    this._tone(ctx, { type: 'triangle', fStart: 261.63, fEnd: 392.0, duration: 0.65, gain: 0.14, delay: 0.08, attack: 0.04 });
    this._tone(ctx, { type: 'sine', fStart: 523.25, fEnd: 783.99, duration: 0.55, gain: 0.12, delay: 0.18, attack: 0.02 });
  }

  playShrine() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((n, i) => {
      this._tone(ctx, { type: 'sine', fStart: n, fEnd: n * 1.01, duration: 0.58, gain: 0.12, delay: i * 0.055, attack: 0.015 });
    });
  }

  playClick() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._tone(ctx, { type: 'sine', fStart: 620, fEnd: 420, duration: 0.045, gain: 0.12, attack: 0.003 });
  }
}

/**
 * Helper: point-to-segment distance squared in 3D (XZ weighted with Y tolerance)
 */
function pointToSegmentDistXZ(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return { dist: Math.hypot(px - ax, pz - az), t: 0 };
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / lenSq, 0, 1);
  const cx = ax + vx * t;
  const cz = az + vz * t;
  return { dist: Math.hypot(px - cx, pz - cz), t };
}

/**
 * Core 3D Game Engine for Cuddle to Kaiju 3D
 */
export class GameEngine {
  constructor({ container, minimapCanvas, input, net, onHudUpdate, onEvent, onMatchEnd } = {}) {
    this.container = container;
    this.minimapCanvas =
      minimapCanvas || (typeof document !== 'undefined' ? document.getElementById('minimap') : null);
    this._minimapCtx = this.minimapCanvas ? this.minimapCanvas.getContext('2d') : null;
    this.input = input || null;
    this.net = net || null;
    this.onHudUpdate = onHudUpdate || (() => {});
    this.onEvent = onEvent || (() => {});
    this.onMatchEnd = onMatchEnd || (() => {});

    this.sfx = new SoundFX();

    // Three.js core setup
    const width = Math.max(1, container?.clientWidth || window.innerWidth || 1280);
    const height = Math.max(1, container?.clientHeight || window.innerHeight || 720);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('toneMapping' in this.renderer) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.04;
    }
    if ('outputColorSpace' in this.renderer && THREE.SRGBColorSpace) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    if (container) {
      container.innerHTML = '';
      container.appendChild(this.renderer.domElement);
      this.renderer.domElement.style.display = 'block';
      this.renderer.domElement.style.width = '100%';
      this.renderer.domElement.style.height = '100%';
    }

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, width / height, 0.5, 650);
    this.camera.position.set(0, 52, 128);
    this.camera.lookAt(0, 4, 0);

    this.world = new WorldManager(this.scene);
    this.world.build();

    // Dynamic FX containers
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);
    this.projectiles = [];
    this.afterimages = [];
    this.sharedBoulderGeo = new THREE.DodecahedronGeometry(1, 0);
    this.sharedBoulderMat = new THREE.MeshToonMaterial({
      color: 0x8f7f72,
      gradientMap: createToonGradientMap()
    });
    this.sharedShieldGeo = new THREE.IcosahedronGeometry(1.55, 1);
    this.sharedRingGeo = new THREE.RingGeometry(1.15, 1.48, 28);
    this.sharedRingGeo.rotateX(-Math.PI / 2);

    // Match state
    this.active = false;
    this.matchEnded = false;
    this.mode = 'solo'; // 'solo' | 'online'
    this.isHost = true;
    this.matchSpeed = 'standard';
    this.modeCfg = MATCH_MODES.standard;
    this.phase = 1;
    this.matchTime = 0;
    this.elapsed = 0;
    this.lobbyAngle = 0.5;
    this.stormRadius = ISLAND_RADIUS;
    this.stormActive = false;

    this.localPlayer = null;
    this.remotePlayer = null;

    // Camera state
    this.camYaw = 0;
    this.camPos = new THREE.Vector3(0, 52, 128);
    this.camLook = new THREE.Vector3(0, 4, 0);
    this.shakeIntensity = 0;

    // Slow-mo & hitstop
    this.timeScale = 1;
    this.slowMoTimer = 0;
    this.banner = null; // { text, sub, color, timer }

    // Throttling timers
    this._hudTimer = 0;
    this._netStateTimer = 0;
    this._netWorldTimer = 0;
    this._fpsAccum = 0;
    this._fpsFrames = 0;
    this._fps = 60;
    this._lastFrameTime = performance.now();
    this._rafId = null;
    this._disposed = false;
    this._lastGamepadConnected = false;
    this._lastGamepadName = '';

    // Audio unlock on first gesture
    this._onFirstGesture = () => this.sfx.unlock();
    window.addEventListener('pointerdown', this._onFirstGesture, { passive: true });
    window.addEventListener('keydown', this._onFirstGesture, { passive: true });

    // Resize listener
    this._onResize = () => this._handleResize();
    window.addEventListener('resize', this._onResize);

    // Network subscriptions
    this._netUnsubs = [];
    if (this.net && typeof this.net.on === 'function') {
      this._netUnsubs.push(this.net.on('packet', (type, payload) => this._handleNetPacket(type, payload)));
      this._netUnsubs.push(this.net.on('disconnected', () => this._handleNetDisconnect()));
    }

    // Start scenic lobby loop immediately
    this._startLoop();
  }

  _handleResize() {
    if (this._disposed) return;
    const width = Math.max(1, this.container?.clientWidth || window.innerWidth || 1280);
    const height = Math.max(1, this.container?.clientHeight || window.innerHeight || 720);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  _startLoop() {
    if (this._rafId != null) return;
    this._lastFrameTime = performance.now();
    const tick = (now) => {
      if (this._disposed) return;
      this._rafId = requestAnimationFrame(tick);
      const rawDt = Math.max(0, (now - this._lastFrameTime) / 1000);
      this._lastFrameTime = now;
      const dt = Math.min(rawDt, 0.05);

      this._fpsAccum += rawDt;
      this._fpsFrames++;
      if (this._fpsAccum >= 0.4) {
        this._fps = Math.round(this._fpsFrames / Math.max(0.001, this._fpsAccum));
        this._fpsAccum = 0;
        this._fpsFrames = 0;
      }

      this._update(dt);
      this.renderer.render(this.scene, this.camera);
      if (this.active) {
        this._renderMinimap();
      }
    };
    this._rafId = requestAnimationFrame(tick);
  }

  _createPlayerEntity(id, classId, isLocal, spawnX, spawnZ, nickname = '') {
    const validClass = CLASSES[classId] ? classId : 'dragon';
    const cls = CLASSES[validClass];
    const cleanNickname = (typeof nickname === 'string' && nickname.trim())
      ? nickname.trim().slice(0, 16)
      : cls.name;
    const stage = 1;
    const stCfg = STAGE_CONFIG[stage];
    const y = getTerrainHeight(spawnX, spawnZ);

    const root = new THREE.Group();
    root.position.set(spawnX, y, spawnZ);

    const mesh = createCreatureMesh(validClass, stage);
    root.add(mesh);

    // Diegetic team/identity ring at feet
    const ringMat = new THREE.MeshBasicMaterial({
      color: isLocal ? 0x58e37b : 0xff4757,
      transparent: true,
      opacity: isLocal ? 0.52 : 0.45,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const baseRing = new THREE.Mesh(this.sharedRingGeo, ringMat);
    baseRing.position.y = 0.08;
    root.add(baseRing);

    // Buff aura ring (golden pulse when shrine buff active)
    const buffMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const buffRing = new THREE.Mesh(this.sharedRingGeo, buffMat);
    buffRing.scale.setScalar(1.28);
    buffRing.position.y = 0.14;
    buffRing.visible = false;
    root.add(buffRing);

    // Scale-shield dome (Pangolin ability 2)
    const shieldMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.34,
      roughness: 0.1,
      metalness: 0.25,
      wireframe: false,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const shieldMesh = new THREE.Mesh(this.sharedShieldGeo, shieldMat);
    shieldMesh.position.y = 1.1;
    shieldMesh.visible = false;

    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.55,
      wireframe: true,
      depthWrite: false
    });
    const shieldWire = new THREE.Mesh(this.sharedShieldGeo, wireMat);
    shieldWire.scale.setScalar(1.015);
    shieldMesh.add(shieldWire);
    root.add(shieldMesh);

    this.scene.add(root);

    const maxHp = Math.round(cls.baseStats.hp * stCfg.hpMult);
    const yaw = Math.atan2(-spawnX, -spawnZ); // Face center volcano
    root.rotation.y = yaw;

    const nameplate = createNameplate({
      nickname: cleanNickname,
      stage,
      hp: maxHp,
      maxHp,
      isLocal
    });
    nameplate.position.set(spawnX, y + 3.4, spawnZ);
    this.scene.add(nameplate);

    return {
      id,
      classId: validClass,
      nickname: cleanNickname,
      isLocal,
      root,
      mesh,
      baseRing,
      buffRing,
      shieldMesh,
      nameplate,
      stage,
      xp: 0,
      hp: maxHp,
      maxHp,
      stocks: SHOWDOWN_STOCKS,
      alive: true,
      respawnTimer: 0,
      x: spawnX,
      y,
      z: spawnZ,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw,
      grounded: true,
      visualScale: stCfg.scale,
      cooldowns: [0, 0, 0],
      attackTimer: 0,
      attackType: 0,
      hurtTimer: 0,
      invulnTimer: 1.5,
      stunTimer: 0,
      armorShredTimer: 0,
      buffTimer: 0,
      cloakTimer: 0,
      shieldTimer: 0,
      rollTimer: 0,
      rollTickTimer: 0,
      burrowTimer: 0,
      dashTimer: 0,
      dashVx: 0,
      dashVz: 0,
      leapSlam: null,
      flurry: null,
      hitSet: new Set(),
      // Network smoothing target (for remote player)
      netTarget: null,
      // Bot AI state
      bot: {
        thinkTimer: 0,
        strafeDir: Math.random() < 0.5 ? -1 : 1,
        strafeTimer: 2,
        jumpTimer: 1.5,
        aggroCooldown: 0
      },
      // Tracks storm damage sound throttling
      stormSfxTimer: 0
    };
  }

  _clearMatchEntities() {
    if (this.localPlayer?.root) {
      this.scene.remove(this.localPlayer.root);
    }
    if (this.localPlayer?.nameplate) {
      this.scene.remove(this.localPlayer.nameplate);
      disposeNameplate(this.localPlayer.nameplate);
    }
    if (this.remotePlayer?.root) {
      this.scene.remove(this.remotePlayer.root);
    }
    if (this.remotePlayer?.nameplate) {
      this.scene.remove(this.remotePlayer.nameplate);
      disposeNameplate(this.remotePlayer.nameplate);
    }
    this.localPlayer = null;
    this.remotePlayer = null;

    for (const proj of this.projectiles) {
      this.fxGroup.remove(proj.mesh);
    }
    this.projectiles.length = 0;

    for (const af of this.afterimages) {
      this.fxGroup.remove(af.mesh);
      if (af.mesh.material) af.mesh.material.dispose();
    }
    this.afterimages.length = 0;
  }

  startMatch({
    mode = 'solo',
    isHost = true,
    matchSpeed = 'standard',
    localClass = 'dragon',
    remoteClass = 'primate',
    localNickname = '',
    remoteNickname = ''
  } = {}) {
    this.sfx.unlock();
    this._clearMatchEntities();

    this.mode = mode === 'online' ? 'online' : 'solo';
    this.isHost = this.mode === 'solo' ? true : Boolean(isHost);
    this.matchSpeed = MATCH_MODES[matchSpeed] ? matchSpeed : 'standard';
    this.modeCfg = MATCH_MODES[this.matchSpeed];
    this.phase = 1;
    this.matchTime = 0;
    this.matchEnded = false;
    this.active = true;
    this.timeScale = 1;
    this.slowMoTimer = 0;
    this.shakeIntensity = 0;
    this.stormRadius = ISLAND_RADIUS;
    this.stormActive = false;
    this._hudTimer = 0;
    this._netStateTimer = 0;
    this._netWorldTimer = 0;

    // Reset world entities (host populates; guest awaits snapshot)
    this.world.reset(this.matchSpeed);
    if (this.world.setStorm) {
      this.world.setStorm(this.stormRadius, false);
    }

    // Opposite spawn points inside the safe island
    const spawnDist = 58;
    const hostSpawn = { x: spawnDist, z: 0 };
    const guestSpawn = { x: -spawnDist, z: 0 };

    const localSpawn = this.isHost ? hostSpawn : guestSpawn;
    const remoteSpawn = this.isHost ? guestSpawn : hostSpawn;
    const localId = this.isHost ? 'p1' : 'p2';
    const remoteId = this.isHost ? 'p2' : 'p1';

    const locNick = localNickname || this.net?.getLocalNickname?.(CLASSES[localClass]?.name) || '';
    const remNick =
      remoteNickname ||
      (this.mode === 'solo'
        ? CLASSES[remoteClass]?.name
        : this.net?.getRemoteNickname?.(CLASSES[remoteClass]?.name)) ||
      '';

    this.localPlayer = this._createPlayerEntity(localId, localClass, true, localSpawn.x, localSpawn.z, locNick);
    this.remotePlayer = this._createPlayerEntity(remoteId, remoteClass, false, remoteSpawn.x, remoteSpawn.z, remNick);

    // Orient camera nicely behind local creature looking toward center volcano
    this.camYaw = this.localPlayer.yaw + Math.PI;
    const dist = 13.5;
    this.camPos.set(
      this.localPlayer.x + Math.sin(this.camYaw) * dist,
      this.localPlayer.y + 7.5,
      this.localPlayer.z + Math.cos(this.camYaw) * dist
    );
    this.camLook.set(this.localPlayer.x, this.localPlayer.y + 2, this.localPlayer.z);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    if (this.input) {
      this.input.reset?.();
      this.input.setActive?.(true);
    }

    this._showBanner(PHASE_INFO[1].short, 'Eat & evolve before Apex Hunt!', PHASE_INFO[1].color, 2.8);
    this.sfx.playPhaseChange();
    this._emitHud();
  }

  stopMatch() {
    this.active = false;
    this.matchEnded = false;
    this.timeScale = 1;
    this.slowMoTimer = 0;
    this.banner = null;
    this._clearMatchEntities();
    this.stormActive = false;
    this.stormRadius = ISLAND_RADIUS;
    if (this.world.setStorm) {
      this.world.setStorm(this.stormRadius, false);
    }
    if (this.input) {
      this.input.setActive?.(false);
      this.input.reset?.();
    }
  }

  returnToLobby() {
    this.stopMatch();
  }

  requestRematch() {
    if (this.mode === 'online' && this.net?.isConnected) {
      this.net.send(NET_PACKETS.REMATCH, {
        classId: this.localPlayer?.classId || 'dragon',
        matchSpeed: this.matchSpeed
      });
    }
    if (this.localPlayer && this.remotePlayer) {
      this.startMatch({
        mode: this.mode,
        isHost: this.isHost,
        matchSpeed: this.matchSpeed,
        localClass: this.localPlayer.classId,
        remoteClass: this.remotePlayer.classId
      });
    }
  }

  setMuted(bool) {
    this.sfx.setMuted(bool);
    this._emitHud();
  }

  getLocalPlayer() {
    return this.localPlayer;
  }

  getRemotePlayer() {
    return this.remotePlayer;
  }

  getDebugState() {
    const lp = this.localPlayer;
    const rp = this.remotePlayer;
    return {
      active: this.active,
      mode: this.mode,
      phase: this.phase,
      matchTime: Math.round(this.matchTime * 100) / 100,
      matchDuration: this.modeCfg.duration,
      stormRadius: Math.round(this.stormRadius * 100) / 100,
      stormActive: this.stormActive,
      local: lp
        ? {
            classId: lp.classId,
            stage: lp.stage,
            hp: Math.round(lp.hp),
            maxHp: lp.maxHp,
            xp: Math.round(lp.xp),
            stocks: lp.stocks,
            x: Math.round(lp.x * 100) / 100,
            y: Math.round(lp.y * 100) / 100,
            z: Math.round(lp.z * 100) / 100
          }
        : null,
      remote: rp
        ? {
            classId: rp.classId,
            stage: rp.stage,
            hp: Math.round(rp.hp),
            maxHp: rp.maxHp,
            stocks: rp.stocks,
            x: Math.round(rp.x * 100) / 100,
            y: Math.round(rp.y * 100) / 100,
            z: Math.round(rp.z * 100) / 100
          }
        : null,
      foods: this.world.foods?.length || 0,
      critters: this.world.critters?.length || 0,
      alphas: this.world.alphas?.length || 0,
      shrines: this.world.shrines?.length || 0
    };
  }

  _showBanner(text, sub = '', color = '#ffffff', duration = 2.4) {
    this.banner = { text, sub, color, timer: duration };
    this.onEvent({ type: 'banner', text, sub, color });
  }

  _rumble(intensity = 0.5, durationMs = 150) {
    if (this.input && typeof this.input.rumble === 'function') {
      this.input.rumble(intensity, durationMs);
    }
  }

  _addShake(amount) {
    this.shakeIntensity = Math.min(2.6, this.shakeIntensity + amount);
  }

  // Helper getters for defensive world entity coords
  _getEntityPos(ent) {
    const x = ent.x ?? ent.mesh?.position?.x ?? 0;
    const z = ent.z ?? ent.mesh?.position?.z ?? 0;
    const y = ent.y ?? ent.mesh?.position?.y ?? getTerrainHeight(x, z);
    return { x, y, z };
  }

  _getEntityRadius(ent, fallback = 1.0) {
    return ent.radius ?? fallback;
  }

  _removeWorldEntity(listName, idx) {
    const list = this.world[listName];
    if (!list || idx < 0 || idx >= list.length) return;
    const ent = list[idx];
    ent.alive = false;
    if ('active' in ent) ent.active = false;
    if (ent.mesh && ent.mesh.parent) {
      ent.mesh.parent.remove(ent.mesh);
    }
    if (ent.beamMesh && ent.beamMesh.parent) {
      ent.beamMesh.parent.remove(ent.beamMesh);
    }
    list.splice(idx, 1);
  }

  _update(rawDt) {
    // Slow-motion easing for KOs and Victory
    if (this.slowMoTimer > 0) {
      this.slowMoTimer -= rawDt;
      if (this.slowMoTimer <= 0) {
        this.timeScale = 1;
      } else {
        this.timeScale = this.matchEnded ? 0.22 : 0.28;
      }
    } else {
      this.timeScale = 1;
    }

    const dt = rawDt * this.timeScale;
    this.elapsed += dt;

    // Banner decay uses real rawDt
    if (this.banner) {
      this.banner.timer -= rawDt;
      if (this.banner.timer <= 0) this.banner = null;
    }

    if (this.shakeIntensity > 0) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity - rawDt * 4.5);
    }

    if (!this.active) {
      // Scenic rotating aerial lobby camera
      this.lobbyAngle += rawDt * 0.11;
      const orbitR = 96 + Math.sin(this.lobbyAngle * 1.6) * 14;
      const orbitY = 44 + Math.sin(this.lobbyAngle * 0.9) * 8;
      this.camera.position.set(
        Math.cos(this.lobbyAngle) * orbitR,
        orbitY,
        Math.sin(this.lobbyAngle) * orbitR
      );
      this.camera.lookAt(0, 4.5, 0);
      this.world.update(rawDt, this.elapsed, 1, this.modeCfg, [], false);
      return;
    }

    if (!this.matchEnded) {
      this.matchTime += dt;
      this._updatePhaseAndStorm(dt);
    }

    const lp = this.localPlayer;
    const rp = this.remotePlayer;

    // Poll input for local player
    const inputState = this.input ? this.input.poll(rawDt) : {
      moveX: 0, moveZ: 0, camYawDelta: 0,
      jump: false, jumpHeld: false,
      ability1: false, ability2: false, ability3: false,
      ability1Held: false, ability2Held: false, ability3Held: false,
      gamepadConnected: false, gamepadName: ''
    };
    this._lastGamepadConnected = Boolean(inputState.gamepadConnected);
    this._lastGamepadName = inputState.gamepadName || '';

    // Camera rotation from Right Stick / Mouse drag / Arrow keys
    if (inputState.camYawDelta) {
      this.camYaw -= inputState.camYawDelta;
    }

    // Update players
    if (lp) {
      this._updatePlayerCommonTimers(lp, dt);
      if (!this.matchEnded) {
        if (lp.alive) {
          this._updateLocalControl(lp, inputState, dt);
          this._updatePlayerPhysics(lp, dt);
          this._updateActiveStates(lp, rp, dt);
          this._updatePickups(lp, dt);
        } else {
          this._updateRespawn(lp, dt);
        }
      }
      this._updatePlayerVisuals(lp, dt);
    }

    if (rp) {
      this._updatePlayerCommonTimers(rp, dt);
      if (!this.matchEnded) {
        if (this.mode === 'solo') {
          if (rp.alive) {
            this._updateBotAI(rp, lp, dt);
            this._updatePlayerPhysics(rp, dt);
            this._updateActiveStates(rp, lp, dt);
            this._updatePickups(rp, dt);
          } else {
            this._updateRespawn(rp, dt);
          }
        } else {
          // Online remote player smoothing
          this._updateRemoteInterpolation(rp, dt);
          if (rp.alive) {
            this._updateActiveStates(rp, lp, dt, true);
          }
        }
      }
      this._updatePlayerVisuals(rp, dt);
    }

    // Player-to-player soft collision separation
    if (lp && rp && lp.alive && rp.alive && lp.burrowTimer <= 0 && rp.burrowTimer <= 0) {
      const minDist = (this._getPlayerRadius(lp) + this._getPlayerRadius(rp)) * 0.85;
      const dx = lp.x - rp.x;
      const dz = lp.z - rp.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.001 && d < minDist && Math.abs(lp.y - rp.y) < 3.5 * Math.max(lp.visualScale, rp.visualScale)) {
        const push = (minDist - d) * 0.5;
        const nx = dx / d;
        const nz = dz / d;
        lp.x += nx * push;
        lp.z += nz * push;
        if (this.mode === 'solo') {
          rp.x -= nx * push;
          rp.z -= nz * push;
        }
      }
    }

    // Update projectiles (boulders)
    this._updateProjectiles(dt);
    this._updateAfterimages(dt);

    // Update world simulation
    const playersSummary = [];
    if (lp) playersSummary.push({ id: lp.id, x: lp.x, y: lp.y, z: lp.z, alive: lp.alive, cloaked: lp.cloakTimer > 0 });
    if (rp) playersSummary.push({ id: rp.id, x: rp.x, y: rp.y, z: rp.z, alive: rp.alive, cloaked: rp.cloakTimer > 0 });
    this.world.update(dt, this.elapsed, this.phase, this.modeCfg, playersSummary, this.isHost);

    // Process toxic clouds & Alpha Prey attacks (host authoritative)
    if (!this.matchEnded) {
      this._updateHazards(dt);
      if (this.isHost) {
        this._updateAlphaCombat(dt);
      }
    }

    // Update third-person camera
    this._updateCamera(rawDt);

    // Networking sync ticks
    if (this.mode === 'online' && this.net?.isConnected) {
      this._netStateTimer += rawDt;
      if (this._netStateTimer >= 0.05) { // 20 Hz
        this._netStateTimer = 0;
        this._sendLocalState();
      }
      if (this.isHost) {
        this._netWorldTimer += rawDt;
        if (this._netWorldTimer >= 0.125) { // ~8 Hz
          this._netWorldTimer = 0;
          this._sendWorldSnapshot();
        }
      }
    }

    // Throttled HUD updates (~18 Hz)
    this._hudTimer += rawDt;
    if (this._hudTimer >= 0.055) {
      this._hudTimer = 0;
      this._emitHud();
    }
  }

  _updatePhaseAndStorm(dt) {
    const cfg = this.modeCfg;
    const prevPhase = this.phase;

    if (this.matchTime >= cfg.phase2End) {
      this.phase = 3;
    } else if (this.matchTime >= cfg.phase1End) {
      this.phase = 2;
    } else {
      this.phase = 1;
    }

    if (this.phase !== prevPhase) {
      this._onPhaseTransition(this.phase);
    }

    // Phase 3 shrinking storm toward central Volcanic Colosseum
    if (this.phase === 3) {
      this.stormActive = true;
      const p3Duration = Math.max(1, cfg.duration - cfg.phase2End);
      const p3Progress = clamp((this.matchTime - cfg.phase2End) / p3Duration, 0, 1);
      const targetMin = COLOSSEUM_RADIUS * 0.65; // ~18.2m
      this.stormRadius = lerp(ISLAND_RADIUS * 0.96, targetMin, Math.pow(p3Progress, 0.72));
      if (this.world.setStorm) {
        this.world.setStorm(this.stormRadius, true);
      }

      // Apply storm damage & ambient Kaiju XP surge
      const actors = this.mode === 'solo' ? [this.localPlayer, this.remotePlayer] : [this.localPlayer];
      for (const p of actors) {
        if (!p || !p.alive) continue;
        const r = Math.hypot(p.x, p.z);
        if (r > this.stormRadius) {
          const overshoot = r - this.stormRadius;
          const dps = 8 + p3Progress * 20 + Math.min(24, overshoot * 0.75);
          p.hp -= dps * dt;
          p.stormSfxTimer -= dt;
          if (p.stormSfxTimer <= 0) {
            p.stormSfxTimer = 0.55;
            this.world.spawnBurst(p.x, p.y + 1.5 * p.visualScale, p.z, 0xff4757, 6, 8, 0.45);
            if (p.isLocal) {
              this.sfx.playHit(false);
              this._addShake(0.25);
              this._rumble(0.22, 90);
            }
          }
          if (p.hp <= 0) {
            this._handlePlayerKO(p, null);
          }
        } else if (p.stage < 3) {
          // Gentle XP surge inside Colosseum so Phase 3 reaches epic Kaiju clashes quickly
          this._grantXp(p, 16 * dt, false);
        }
      }

      // End on timeout in Phase 3
      if (this.matchTime >= cfg.duration) {
        this._resolveTimeoutVictory();
      }
    }
  }

  _onPhaseTransition(newPhase) {
    const info = PHASE_INFO[newPhase];
    this.sfx.playPhaseChange();
    this._addShake(0.45);

    if (newPhase === 2) {
      this._showBanner(info.short, 'Alpha Prey & Mutation Shrines spawned!', info.color, 3.2);
    } else if (newPhase === 3) {
      this._showBanner(info.short, '3-Stock Duel in the Volcanic Colosseum!', info.color, 3.6);
      this.stormActive = true;
      this.stormRadius = ISLAND_RADIUS * 0.96;
      if (this.world.setStorm) {
        this.world.setStorm(this.stormRadius, true);
      }

      // Reset both players cleanly for Showdown duel
      const players = [this.localPlayer, this.remotePlayer];
      players.forEach((p, idx) => {
        if (!p) return;
        p.alive = true;
        p.respawnTimer = 0;
        p.stocks = SHOWDOWN_STOCKS;
        p.cooldowns = [0, 0, 0];
        p.invulnTimer = 2.0;
        p.stunTimer = 0;
        p.armorShredTimer = 0;
        p.cloakTimer = 0;
        p.shieldTimer = 0;
        p.rollTimer = 0;
        p.burrowTimer = 0;

        // If still tiny Stage 1 entering Showdown, surge them to Stage 2 so the duel feels epic
        if (p.stage < 2) {
          this._grantXp(p, STAGE_THRESHOLDS[2] - p.xp, true);
        }
        p.hp = p.maxHp;

        // Place on opposite sides of the Colosseum arena
        const angle = (p.id === 'p1' ? 0 : Math.PI) + (idx * 0);
        const arenaR = COLOSSEUM_RADIUS * 0.62;
        p.x = Math.cos(angle) * arenaR;
        p.z = Math.sin(angle) * arenaR;
        p.y = getTerrainHeight(p.x, p.z);
        p.vx = 0;
        p.vy = 0;
        p.vz = 0;
        p.yaw = Math.atan2(-p.x, -p.z);
        this.world.spawnEvolutionFlash(p.x, p.y + 1.5, p.z, CLASSES[p.classId].accent);
      });

      if (this.localPlayer) {
        this.camYaw = this.localPlayer.yaw + Math.PI;
      }
    }
  }

  _resolveTimeoutVictory() {
    if (this.matchEnded) return;
    const lp = this.localPlayer;
    const rp = this.remotePlayer;
    if (!lp || !rp) return;

    let localWon = true;
    if (lp.stocks !== rp.stocks) {
      localWon = lp.stocks > rp.stocks;
    } else if (Math.abs(lp.hp / lp.maxHp - rp.hp / rp.maxHp) > 0.01) {
      localWon = lp.hp / lp.maxHp > rp.hp / rp.maxHp;
    } else {
      localWon = lp.xp >= rp.xp;
    }
    this._triggerMatchEnd(localWon ? lp : rp, localWon ? rp : lp);
  }

  _getPlayerRadius(p) {
    const base = CLASSES[p.classId]?.baseStats?.radius || 1.2;
    return base * p.visualScale;
  }

  _getPlayerSpeed(p) {
    const base = CLASSES[p.classId]?.baseStats?.speed || 14;
    const stMult = STAGE_CONFIG[p.stage]?.speedMult || 1;
    const buffMult = p.buffTimer > 0 ? 1.25 : 1.0;
    const rollMult = p.rollTimer > 0 ? 1.85 : 1.0;
    const burrowMult = p.burrowTimer > 0 ? 1.55 : 1.0;
    const shieldMult = p.shieldTimer > 0 ? 0.35 : 1.0;
    return base * stMult * buffMult * rollMult * burrowMult * shieldMult;
  }

  _getPlayerDamage(p, baseAbilityDmg) {
    const stMult = STAGE_CONFIG[p.stage]?.dmgMult || 1;
    const buffMult = p.buffTimer > 0 ? 1.25 : 1.0;
    // Primate berserker bonus at lower HP
    let berserk = 1.0;
    if (p.classId === 'primate') {
      const missing = clamp(1 - p.hp / Math.max(1, p.maxHp), 0, 1);
      berserk = 1.0 + missing * 0.35;
    }
    return baseAbilityDmg * stMult * buffMult * berserk;
  }

  _grantXp(p, amount, showVfx = true) {
    if (!p || amount <= 0) return;
    const mult = this.phase === 3 ? 1.0 : this.modeCfg.xpMult;
    p.xp += amount * mult;
    const newStage = getStageFromXp(p.xp);
    if (newStage > p.stage) {
      this._evolvePlayer(p, newStage, showVfx);
    }
  }

  _evolvePlayer(p, newStage, showVfx = true) {
    const oldMaxHp = p.maxHp;
    p.stage = newStage;
    const cls = CLASSES[p.classId];
    const stCfg = STAGE_CONFIG[newStage];
    p.maxHp = Math.round(cls.baseStats.hp * stCfg.hpMult);
    const hpGain = Math.max(0, p.maxHp - oldMaxHp);
    p.hp = Math.min(p.maxHp, p.hp + hpGain + p.maxHp * 0.18);

    // Rebuild 3D procedural creature mesh
    if (p.mesh && p.mesh.parent) {
      p.mesh.parent.remove(p.mesh);
    }
    p.mesh = createCreatureMesh(p.classId, newStage);
    p.root.add(p.mesh);

    if (showVfx) {
      const accent = cls.accent || '#ffd166';
      this.world.spawnEvolutionFlash(p.x, p.y + 1.5 * stCfg.scale, p.z, accent);
      this.world.spawnShockwave(p.x, p.y + 0.3, p.z, accent, 8 * stCfg.scale, 0.7);
      this.world.spawnBurst(p.x, p.y + 2 * stCfg.scale, p.z, accent, 28, 18, 0.65);

      const stageName = cls.stageNames[newStage - 1] || stCfg.label;
      if (p.isLocal) {
        this.sfx.playEvolve(newStage);
        this._rumble(newStage >= 3 ? 0.9 : 0.65, 380);
        this._addShake(newStage >= 3 ? 1.1 : 0.65);
        this._showBanner(`EVOLVED TO ${stageName.toUpperCase()}!`, `Stage ${newStage} ${stCfg.label} Kaiju`, accent, 2.8);
      } else {
        this._showBanner(`RIVAL EVOLVED!`, `${stageName} (Stage ${newStage})`, '#ff7a59', 2.2);
      }
    }
  }

  _updatePlayerCommonTimers(p, dt) {
    for (let i = 0; i < 3; i++) {
      if (p.cooldowns[i] > 0) p.cooldowns[i] = Math.max(0, p.cooldowns[i] - dt);
    }
    if (p.attackTimer > 0) p.attackTimer = Math.max(0, p.attackTimer - dt);
    if (p.hurtTimer > 0) p.hurtTimer = Math.max(0, p.hurtTimer - dt);
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - dt);
    if (p.armorShredTimer > 0) p.armorShredTimer = Math.max(0, p.armorShredTimer - dt);
    if (p.buffTimer > 0) p.buffTimer = Math.max(0, p.buffTimer - dt);
    if (p.cloakTimer > 0) p.cloakTimer = Math.max(0, p.cloakTimer - dt);
    if (p.shieldTimer > 0) p.shieldTimer = Math.max(0, p.shieldTimer - dt);
    if (p.dashTimer > 0) p.dashTimer = Math.max(0, p.dashTimer - dt);
    if (p.rollTimer > 0) p.rollTimer = Math.max(0, p.rollTimer - dt);
    if (p.burrowTimer > 0) {
      p.burrowTimer = Math.max(0, p.burrowTimer - dt);
      if (p.burrowTimer === 0 && p.alive) {
        this._triggerBurrowErupt(p);
      }
    }
  }

  _updateLocalControl(p, inp, dt) {
    if (p.stunTimer > 0) return;

    // Camera-relative movement direction
    const forwardX = -Math.sin(this.camYaw);
    const forwardZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);

    let desiredX = forwardX * -inp.moveZ + rightX * inp.moveX;
    let desiredZ = forwardZ * -inp.moveZ + rightZ * inp.moveX;
    const mag = Math.hypot(desiredX, desiredZ);
    if (mag > 1) {
      desiredX /= mag;
      desiredZ /= mag;
    }

    const speed = this._getPlayerSpeed(p);
    if (p.rollTimer > 0) {
      // Steering while rolling
      if (mag > 0.1) {
        const targetYaw = Math.atan2(desiredX, desiredZ);
        p.yaw = lerpAngle(p.yaw, targetYaw, Math.min(1, dt * 6.5));
      }
      p.vx = Math.sin(p.yaw) * speed;
      p.vz = Math.cos(p.yaw) * speed;
    } else if (p.dashTimer > 0) {
      p.vx = p.dashVx;
      p.vz = p.dashVz;
    } else {
      const accel = p.grounded ? 14 : 6;
      p.vx = lerp(p.vx, desiredX * speed, Math.min(1, dt * accel));
      p.vz = lerp(p.vz, desiredZ * speed, Math.min(1, dt * accel));
      if (mag > 0.12) {
        const targetYaw = Math.atan2(desiredX, desiredZ);
        p.yaw = lerpAngle(p.yaw, targetYaw, Math.min(1, dt * 12));
      }
    }

    // Jump / Eat-Dash
    if (inp.jump && p.grounded && p.burrowTimer <= 0 && p.rollTimer <= 0) {
      const cls = CLASSES[p.classId];
      const jumpVel = (cls.baseStats.jumpVel || 15) * (1 + (p.stage - 1) * 0.12);
      p.vy = jumpVel;
      p.grounded = false;
      // Snappy little lunge forward for eating/chasing
      if (mag > 0.1) {
        p.vx += desiredX * 7.5;
        p.vz += desiredZ * 7.5;
      } else {
        p.vx += Math.sin(p.yaw) * 4.5;
        p.vz += Math.cos(p.yaw) * 4.5;
      }
      if (p.stage === 1) {
        this.sfx.playSqueak();
      }
      this.sfx.playJump();
      this.world.spawnBurst(p.x, p.y + 0.3, p.z, 0xe8e0d0, 6, 5, 0.35);
    }

    // Trigger abilities
    if (inp.ability1) this._tryUseAbility(p, 0);
    if (inp.ability2) this._tryUseAbility(p, 1);
    if (inp.ability3) this._tryUseAbility(p, 2);
  }

  _updateBotAI(bot, target, dt) {
    if (bot.stunTimer > 0) return;

    const ai = bot.bot;
    ai.thinkTimer -= dt;
    ai.strafeTimer -= dt;
    ai.jumpTimer -= dt;
    if (ai.strafeTimer <= 0) {
      ai.strafeDir = -ai.strafeDir;
      ai.strafeTimer = 1.6 + Math.random() * 2.2;
    }

    let goalX = 0;
    let goalZ = 0;
    let wantFight = false;
    let distToTarget = Infinity;
    const canSeeTarget = target && target.alive && target.cloakTimer <= 0;

    if (canSeeTarget) {
      distToTarget = distXZ(bot.x, bot.z, target.x, target.z);
    }

    // 1. Storm safety highest priority in Phase 3
    const distFromCenter = Math.hypot(bot.x, bot.z);
    if (this.stormActive && distFromCenter > this.stormRadius - 7) {
      goalX = 0;
      goalZ = 0;
    } else if (this.phase === 3 && canSeeTarget) {
      goalX = target.x;
      goalZ = target.z;
      wantFight = true;
    } else {
      // Check if standing in enemy toxic cloud
      const hazards = this.world.getHazards ? this.world.getHazards() : [];
      let fleeHazard = null;
      for (const h of hazards) {
        if (h.ownerId !== bot.id && distXZ(bot.x, bot.z, h.x, h.z) < h.radius + 2.5) {
          fleeHazard = h;
          break;
        }
      }

      if (fleeHazard) {
        const dx = bot.x - fleeHazard.x;
        const dz = bot.z - fleeHazard.z;
        const d = Math.max(0.1, Math.hypot(dx, dz));
        goalX = bot.x + (dx / d) * 18;
        goalZ = bot.z + (dz / d) * 18;
      } else if (this.phase >= 2 && canSeeTarget && distToTarget < 28 && bot.hp > bot.maxHp * 0.35) {
        goalX = target.x;
        goalZ = target.z;
        wantFight = true;
      } else {
        // Pick best food/shrine/alpha/critter
        let bestScore = Infinity;
        let found = false;

        // Shrines in Phase 2+
        if (this.phase >= 2 && this.world.shrines) {
          for (const s of this.world.shrines) {
            if (s.used) continue;
            const pos = this._getEntityPos(s);
            const d = distXZ(bot.x, bot.z, pos.x, pos.z);
            const score = d * 0.55; // high priority
            if (score < bestScore) {
              bestScore = score;
              goalX = pos.x;
              goalZ = pos.z;
              found = true;
            }
          }
        }

        // Alpha Prey in Phase 2+ if strong enough
        if (this.phase >= 2 && bot.stage >= 2 && this.world.alphas) {
          for (const a of this.world.alphas) {
            const pos = this._getEntityPos(a);
            const d = distXZ(bot.x, bot.z, pos.x, pos.z);
            const score = d * 0.72;
            if (score < bestScore) {
              bestScore = score;
              goalX = pos.x;
              goalZ = pos.z;
              found = true;
              if (d < 12 * bot.visualScale) {
                if (bot.cooldowns[0] <= 0) this._tryUseAbility(bot, 0, pos.x, pos.z);
                else if (bot.cooldowns[1] <= 0 && d < 24) this._tryUseAbility(bot, 1, pos.x, pos.z);
              }
            }
          }
        }

        // Food berries/crystals
        if (this.world.foods) {
          for (const f of this.world.foods) {
            const pos = this._getEntityPos(f);
            const d = distXZ(bot.x, bot.z, pos.x, pos.z);
            const weight = f.type === 'crystal' ? 0.72 : 1.0;
            const score = d * weight;
            if (score < bestScore) {
              bestScore = score;
              goalX = pos.x;
              goalZ = pos.z;
              found = true;
            }
          }
        }

        // Critters
        if (this.world.critters) {
          for (const c of this.world.critters) {
            const pos = this._getEntityPos(c);
            const d = distXZ(bot.x, bot.z, pos.x, pos.z);
            const score = d * 0.85;
            if (score < bestScore) {
              bestScore = score;
              goalX = pos.x;
              goalZ = pos.z;
              found = true;
              if (d < 6 * bot.visualScale && bot.cooldowns[0] <= 0) {
                this._tryUseAbility(bot, 0, pos.x, pos.z);
              }
            }
          }
        }

        if (!found && canSeeTarget) {
          goalX = target.x;
          goalZ = target.z;
          wantFight = true;
        }
      }
    }

    const dx = goalX - bot.x;
    const dz = goalZ - bot.z;
    const dist = Math.hypot(dx, dz);
    const speed = this._getPlayerSpeed(bot) * 0.92;

    if (dist > 0.5) {
      let dirX = dx / dist;
      let dirZ = dz / dist;

      // Subtle strafe when fighting close
      if (wantFight && dist < 12 * bot.visualScale) {
        const sx = -dirZ * ai.strafeDir;
        const sz = dirX * ai.strafeDir;
        dirX = dirX * 0.55 + sx * 0.45;
        dirZ = dirZ * 0.55 + sz * 0.45;
        const nm = Math.hypot(dirX, dirZ) || 1;
        dirX /= nm;
        dirZ /= nm;
      }

      if (bot.rollTimer > 0) {
        const targetYaw = Math.atan2(dirX, dirZ);
        bot.yaw = lerpAngle(bot.yaw, targetYaw, Math.min(1, dt * 6));
        bot.vx = Math.sin(bot.yaw) * speed;
        bot.vz = Math.cos(bot.yaw) * speed;
      } else if (bot.dashTimer > 0) {
        bot.vx = bot.dashVx;
        bot.vz = bot.dashVz;
      } else {
        bot.vx = lerp(bot.vx, dirX * speed, Math.min(1, dt * 9));
        bot.vz = lerp(bot.vz, dirZ * speed, Math.min(1, dt * 9));
        const faceX = wantFight && canSeeTarget ? target.x - bot.x : dirX;
        const faceZ = wantFight && canSeeTarget ? target.z - bot.z : dirZ;
        bot.yaw = lerpAngle(bot.yaw, Math.atan2(faceX, faceZ), Math.min(1, dt * 10));
      }
    }

    // Playful bot hops
    if (ai.jumpTimer <= 0 && bot.grounded && bot.burrowTimer <= 0 && bot.rollTimer <= 0) {
      ai.jumpTimer = 2.5 + Math.random() * 3.0;
      if (Math.random() < 0.45) {
        bot.vy = (CLASSES[bot.classId].baseStats.jumpVel || 15) * 0.9;
        bot.grounded = false;
      }
    }

    // Bot combat abilities
    if (wantFight && canSeeTarget) {
      const s = bot.visualScale;
      // Defensive shield reaction if projectile incoming
      if (bot.classId === 'pangolin' && bot.cooldowns[1] <= 0) {
        const incoming = this.projectiles.some(
          (pr) => pr.ownerId !== bot.id && distXZ(pr.x, pr.z, bot.x, bot.z) < 16
        );
        if (incoming || distToTarget < 7 * s) {
          this._tryUseAbility(bot, 1, target.x, target.z);
        }
      }

      if (distToTarget < 8.5 * s && bot.cooldowns[0] <= 0) {
        this._tryUseAbility(bot, 0, target.x, target.z);
      } else if (distToTarget > 8 && distToTarget < 29 && bot.cooldowns[1] <= 0 && Math.random() < dt * 2.5) {
        this._tryUseAbility(bot, 1, target.x, target.z);
      } else if (distToTarget < 18 * s && bot.cooldowns[2] <= 0 && Math.random() < dt * 1.8) {
        this._tryUseAbility(bot, 2, target.x, target.z);
      }
    }
  }

  _updatePlayerPhysics(p, dt) {
    // Gravity
    const gravity = p.leapSlam ? 52 : 38;
    p.vy -= gravity * dt;

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;

    // Island boundary clamp
    const maxR = ISLAND_RADIUS - 7;
    const r = Math.hypot(p.x, p.z);
    if (r > maxR) {
      const nx = p.x / r;
      const nz = p.z / r;
      p.x = nx * maxR;
      p.z = nz * maxR;
      const dot = p.vx * nx + p.vz * nz;
      if (dot > 0) {
        p.vx -= dot * nx * 1.2;
        p.vz -= dot * nz * 1.2;
      }
    }

    // Terrain floor collision
    const groundY = getTerrainHeight(p.x, p.z);
    const minY = Math.max(-1.8, groundY);
    if (p.y <= minY) {
      p.y = minY;
      if (!p.grounded && p.leapSlam) {
        this._triggerLeapSlamImpact(p);
      }
      p.vy = 0;
      p.grounded = true;
    } else {
      p.grounded = false;
    }
  }

  _updateRemoteInterpolation(rp, dt) {
    if (!rp.netTarget) return;
    const t = rp.netTarget;
    const factor = Math.min(1, dt * 12);
    rp.x = lerp(rp.x, t.x, factor);
    rp.y = lerp(rp.y, t.y, factor);
    rp.z = lerp(rp.z, t.z, factor);
    rp.yaw = lerpAngle(rp.yaw, t.yaw, factor);
    rp.vx = t.vx ?? 0;
    rp.vy = t.vy ?? 0;
    rp.vz = t.vz ?? 0;
    rp.grounded = Boolean(t.grounded);
    rp.xp = t.xp ?? rp.xp;
    rp.hp = t.hp ?? rp.hp;
    rp.maxHp = t.maxHp ?? rp.maxHp;
    rp.stocks = t.stocks ?? rp.stocks;
    rp.alive = t.alive !== undefined ? Boolean(t.alive) : rp.alive;
    rp.cloakTimer = t.cloaked ? 0.5 : 0;
    rp.shieldTimer = t.shielding ? 0.5 : 0;
    rp.rollTimer = t.rolling ? 0.5 : 0;
    rp.burrowTimer = t.burrowed ? 0.5 : 0;
    rp.buffTimer = t.buffTimer ?? 0;
    rp.hurtTimer = Math.max(rp.hurtTimer, t.hurtTimer ?? 0);
    if (t.stage && t.stage > rp.stage) {
      this._evolvePlayer(rp, t.stage, true);
    }
  }

  _updateActiveStates(p, opponent, dt, visualOnly = false) {
    // Primate multi-hit flurry combo
    if (p.flurry && !visualOnly) {
      p.flurry.timer -= dt;
      if (p.flurry.timer <= 0) {
        this._executeFlurryHit(p, opponent, p.flurry.hitIndex);
        p.flurry.hitIndex++;
        if (p.flurry.hitIndex >= 3) {
          p.flurry = null;
        } else {
          const hpRatio = clamp(p.hp / Math.max(1, p.maxHp), 0.15, 1);
          p.flurry.timer = 0.08 + 0.08 * hpRatio;
        }
      }
    }

    // Pangolin Wrecking-Ball Roll continuous bowling
    if (p.rollTimer > 0) {
      p.rollTickTimer -= dt;
      if (p.rollTickTimer <= 0) {
        p.rollTickTimer = 0.08;
        this.world.spawnBurst(p.x, p.y + 0.5, p.z, 0x7dd3fc, 3, 5, 0.35);
      }
      if (!visualOnly) {
        const hitR = this._getPlayerRadius(p) + 1.6 * p.visualScale;
        const dmg = this._getPlayerDamage(p, CLASSES.pangolin.abilities[0].damage || 22);
        if (opponent && opponent.alive && opponent.burrowTimer <= 0 && !p.hitSet.has(opponent.id)) {
          if (distXZ(p.x, p.z, opponent.x, opponent.z) < hitR + this._getPlayerRadius(opponent)) {
            p.hitSet.add(opponent.id);
            setTimeout(() => p.hitSet.delete(opponent.id), 420);
            const nx = Math.sin(p.yaw);
            const nz = Math.cos(p.yaw);
            this._applyDamage(opponent, dmg, p, { kbX: nx * 24, kbY: 11, kbZ: nz * 24, stun: 0.3 });
            this.world.spawnShockwave(opponent.x, opponent.y + 0.8, opponent.z, 0x38bdf8, 6, 0.3);
          }
        }
        this._damageNearbyPvE(p, p.x, p.z, hitR, dmg * 0.9, 'roll');
      }
    }

    // Pangolin burrow dust trail
    if (p.burrowTimer > 0) {
      p.rollTickTimer -= dt;
      if (p.rollTickTimer <= 0) {
        p.rollTickTimer = 0.07;
        this.world.spawnBurst(p.x, p.y + 0.25, p.z, 0x9c8266, 4, 5, 0.45);
      }
    }
  }

  _updatePlayerVisuals(p, dt) {
    // Smooth scale toward stage scale + continuous subtle growth from XP progress!
    const stCfg = STAGE_CONFIG[p.stage];
    const prog = getStageProgress(p.xp);
    const pct01 = clamp((prog.pct || 0) / 100, 0, 1);
    let extraGrowth = 0;
    if (p.stage === 1) extraGrowth = pct01 * 0.20;
    else if (p.stage === 2) extraGrowth = pct01 * 0.36;
    else extraGrowth = Math.min(0.45, Math.max(0, (p.xp - STAGE_THRESHOLDS[3]) / 600));

    const targetScale = stCfg.scale + extraGrowth;
    p.visualScale = lerp(p.visualScale, targetScale, Math.min(1, dt * 6));

    p.root.visible = p.alive;
    p.root.position.set(p.x, p.y, p.z);
    p.root.rotation.y = p.yaw;
    p.root.scale.setScalar(p.visualScale);

    // Floating 3D nameplate (dirty-checked redraw, raised smoothly with stage scale, hidden on cloaked opponent)
    if (p.nameplate) {
      const hiddenByCloak = !p.isLocal && p.cloakTimer > 0;
      const showPlate = p.alive && p.burrowTimer <= 0 && !hiddenByCloak;
      p.nameplate.visible = showPlate;
      if (showPlate) {
        const yOffset = 2.35 * p.visualScale + 1.15;
        p.nameplate.position.set(p.x, p.y + yOffset, p.z);
        const plateScale = p.stage >= 3 ? 1.5 : p.stage === 2 ? 1.24 : 1.0;
        p.nameplate.scale.set(
          p.nameplate.userData.baseWidth * plateScale,
          p.nameplate.userData.baseHeight * plateScale,
          1
        );
        updateNameplate(p.nameplate, {
          nickname: p.nickname || CLASSES[p.classId]?.name || 'Kaiju',
          stage: p.stage,
          hp: p.hp,
          maxHp: p.maxHp,
          isLocal: p.isLocal
        });
      }
    }

    // Shield dome & buff aura visuals
    if (p.shieldMesh) {
      p.shieldMesh.visible = p.alive && p.shieldTimer > 0;
      if (p.shieldMesh.visible) {
        p.shieldMesh.rotation.y += dt * 2.4;
        const pulse = 1 + Math.sin(this.elapsed * 10) * 0.04;
        p.shieldMesh.scale.setScalar(pulse);
      }
    }
    if (p.buffRing) {
      p.buffRing.visible = p.alive && p.buffTimer > 0;
      if (p.buffRing.visible) {
        p.buffRing.rotation.z += dt * 3.0;
        const pulse = 1.24 + Math.sin(this.elapsed * 7) * 0.09;
        p.buffRing.scale.setScalar(pulse);
      }
    }

    // Invulnerability blink visibility subtle pulse
    if (p.invulnTimer > 0 && p.alive && p.cloakTimer <= 0) {
      p.baseRing.material.opacity = 0.25 + Math.abs(Math.sin(this.elapsed * 18)) * 0.65;
    } else {
      p.baseRing.material.opacity = p.isLocal ? 0.52 : 0.45;
    }

    // Animate procedural 3D creature rig
    const speedMag = Math.hypot(p.vx, p.vz);
    const maxSpd = Math.max(1, this._getPlayerSpeed(p));
    updateCreatureAnimation(
      p.mesh,
      {
        speed: clamp(speedMag / maxSpd, 0, 1.5),
        moving: speedMag > 0.8,
        grounded: p.grounded,
        attackTimer: p.attackTimer,
        attackType: p.attackType,
        hurtTimer: p.hurtTimer,
        dead: !p.alive,
        cloaked: p.cloakTimer > 0,
        shielding: p.shieldTimer > 0,
        rolling: p.rollTimer > 0,
        burrowed: p.burrowTimer > 0,
        time: this.elapsed,
        hpPct: clamp(p.hp / Math.max(1, p.maxHp), 0, 1)
      },
      dt
    );
  }

  _tryUseAbility(p, abilityIdx, aimX = null, aimZ = null) {
    if (!p.alive || p.stunTimer > 0 || p.burrowTimer > 0) return false;
    const cls = CLASSES[p.classId];
    const ab = cls?.abilities?.[abilityIdx];
    if (!ab || p.cooldowns[abilityIdx] > 0) return false;

    p.cooldowns[abilityIdx] = ab.cooldown;
    p.attackTimer = 0.42;
    p.attackType = abilityIdx + 1;

    // Direction toward aim point or current facing
    let dirX = Math.sin(p.yaw);
    let dirZ = Math.cos(p.yaw);
    if (aimX !== null && aimZ !== null) {
      const dx = aimX - p.x;
      const dz = aimZ - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.1) {
        dirX = dx / d;
        dirZ = dz / d;
        p.yaw = Math.atan2(dirX, dirZ);
      }
    }

    this._executeAbility(p, abilityIdx, dirX, dirZ, true);

    if (p.isLocal && this.mode === 'online' && this.net?.isConnected) {
      this.net.send(NET_PACKETS.ACTION, {
        classId: p.classId,
        abilityIdx,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        dirX,
        dirZ
      });
    }
    return true;
  }

  _executeAbility(p, abilityIdx, dirX, dirZ, applyGameplay) {
    const cls = CLASSES[p.classId];
    const ab = cls.abilities[abilityIdx];
    const opp = p.isLocal ? this.remotePlayer : this.localPlayer;
    const s = p.visualScale;

    if (p.classId === 'dragon') {
      if (abilityIdx === 0) {
        // 1. Armor-Shred Crunch
        p.dashTimer = 0.2;
        p.dashVx = dirX * 26;
        p.dashVz = dirZ * 26;
        this.sfx.playChomp();
        if (p.isLocal) this._rumble(0.45, 130);
        const cx = p.x + dirX * 2.6 * s;
        const cz = p.z + dirZ * 2.6 * s;
        this.world.spawnBurst(cx, p.y + 1.3 * s, cz, 0xff7a2f, 14, 10, 0.45);

        if (applyGameplay) {
          const hitR = 3.2 * s;
          if (opp && opp.alive && opp.burrowTimer <= 0 && distXZ(cx, cz, opp.x, opp.z) < hitR + this._getPlayerRadius(opp)) {
            const base = this._getPlayerDamage(p, ab.damage || 28);
            const shredBonus = Math.min(85, opp.maxHp * 0.10);
            this._applyDamage(opp, base + shredBonus, p, {
              kbX: dirX * 14,
              kbY: 6,
              kbZ: dirZ * 14,
              armorShred: 5.0
            });
          }
          this._damageNearbyPvE(p, cx, cz, hitR + 1.2, this._getPlayerDamage(p, (ab.damage || 28) * 1.1), 'crunch');
        }
      } else if (abilityIdx === 1) {
        // 2. Molten Throat-Beam (pierces shields!)
        const range = (ab.range || 32) * (0.85 + s * 0.16);
        const start = new THREE.Vector3(p.x + dirX * 1.3 * s, p.y + 1.55 * s, p.z + dirZ * 1.3 * s);
        const end = new THREE.Vector3(p.x + dirX * range, p.y + 1.45 * s, p.z + dirZ * range);
        this.world.spawnBeamVfx(start, end, 0xff6b1a, 0.52 * s, 0.42);
        this.world.spawnBurst(end.x, end.y, end.z, 0xffc857, 14, 11, 0.55);
        this.sfx.playBeam();
        if (p.isLocal) {
          this._addShake(0.45);
          this._rumble(0.55, 220);
        }

        if (applyGameplay) {
          const beamHalfWidth = 1.65 * s;
          const dmg = this._getPlayerDamage(p, ab.damage || 38);
          if (opp && opp.alive && opp.burrowTimer <= 0) {
            const { dist } = pointToSegmentDistXZ(opp.x, opp.z, start.x, start.z, end.x, end.z);
            if (dist < beamHalfWidth + this._getPlayerRadius(opp)) {
              this._applyDamage(opp, dmg, p, {
                kbX: dirX * 18,
                kbY: 6,
                kbZ: dirZ * 18,
                ignoreShield: true,
                armorShred: 2.5
              });
            }
          }
          // Pierce critters & alphas along the beam
          this._damageLinePvE(p, start.x, start.z, end.x, end.z, beamHalfWidth + 1.2, dmg);
        }
      } else if (abilityIdx === 2) {
        // 3. Spiky Pancake Slam
        p.vy = 26;
        p.vx = dirX * 14;
        p.vz = dirZ * 14;
        p.grounded = false;
        p.leapSlam = {
          type: 'slam',
          dmg: this._getPlayerDamage(p, ab.damage || 34),
          radius: Math.min(16, (ab.range || 9.0) * (0.65 + s * 0.16)),
          color: 0xff5a1f,
          applyGameplay
        };
        this.sfx.playJump();
        this.world.spawnBurst(p.x, p.y + 0.5, p.z, 0xff9f43, 12, 9, 0.5);
      }
    } else if (p.classId === 'frog') {
      if (abilityIdx === 0) {
        // 1. Shadow-Blink
        const blinkDist = (ab.range || 15) * (0.8 + s * 0.15);
        const startX = p.x;
        const startY = p.y;
        const startZ = p.z;

        // Spawn start & mid cyan afterimages
        this._spawnAfterimage(p, 0x22d3ee, 0.4);
        const targetR = Math.hypot(p.x + dirX * blinkDist, p.z + dirZ * blinkDist);
        const clampedDist = targetR > ISLAND_RADIUS - 8 ? Math.max(0, blinkDist - (targetR - (ISLAND_RADIUS - 8))) : blinkDist;
        p.x += dirX * clampedDist;
        p.z += dirZ * clampedDist;
        p.y = Math.max(getTerrainHeight(p.x, p.z), p.y);
        p.invulnTimer = Math.max(p.invulnTimer, 0.48);

        this.world.spawnBurst(startX, startY + 1.1 * s, startZ, 0x22d3ee, 14, 10, 0.42);
        this.world.spawnBurst(p.x, p.y + 1.1 * s, p.z, 0x67e8f9, 16, 12, 0.45);
        this.sfx.playBlink();
        if (p.isLocal) this._rumble(0.32, 100);
      } else if (abilityIdx === 1) {
        // 2. Spectral Tongue-Snatch
        const range = (ab.range || 26) * (0.82 + s * 0.16);
        const start = new THREE.Vector3(p.x, p.y + 1.15 * s, p.z);
        const end = new THREE.Vector3(p.x + dirX * range, p.y + 1.15 * s, p.z + dirZ * range);
        let hitSomething = false;
        this.sfx.playTongue();

        if (applyGameplay) {
          // Pull nearby foods right to frog!
          if (this.world.foods) {
            for (let i = this.world.foods.length - 1; i >= 0; i--) {
              const f = this.world.foods[i];
              const pos = this._getEntityPos(f);
              const { dist } = pointToSegmentDistXZ(pos.x, pos.z, start.x, start.z, end.x, end.z);
              if (dist < 2.8) {
                end.set(pos.x, pos.y + 0.5, pos.z);
                this._consumeFood(p, i);
                hitSomething = true;
              }
            }
          }

          // Check opponent siphon + pull
          if (opp && opp.alive && opp.burrowTimer <= 0) {
            const { dist } = pointToSegmentDistXZ(opp.x, opp.z, start.x, start.z, end.x, end.z);
            if (dist < 2.2 * s + this._getPlayerRadius(opp)) {
              end.set(opp.x, opp.y + 1.2 * opp.visualScale, opp.z);
              const dmg = this._getPlayerDamage(p, ab.damage || 30);
              this._applyDamage(opp, dmg, p, {
                kbX: -dirX * 14,
                kbY: 5,
                kbZ: -dirZ * 14
              });
              p.hp = Math.min(p.maxHp, p.hp + dmg * 0.5);
              this.world.spawnBurst(p.x, p.y + 1.2 * s, p.z, 0x58e37b, 10, 8, 0.4);
              hitSomething = true;
            }
          }

          // Pull/damage critters & alphas
          this._damageLinePvE(p, start.x, start.z, end.x, end.z, 2.8, this._getPlayerDamage(p, ab.damage || 30), true);
        }

        this.world.spawnBeamVfx(start, end, hitSomething ? 0x38f9d7 : 0x22d3ee, 0.28 * s, 0.28);
        if (p.isLocal) this._rumble(hitSomething ? 0.45 : 0.2, 110);
      } else if (abilityIdx === 2) {
        // 3. Venom Mist Cloak
        p.cloakTimer = ab.duration || 4.2;
        this.world.spawnToxicCloud(p.x, p.y + 0.3, p.z, (ab.range || 7.5) * (0.85 + s * 0.14), 4.8, p.id);
        this.world.spawnBurst(p.x, p.y + 1.0 * s, p.z, 0x4ade80, 18, 9, 0.6);
        this.sfx.playCloak();
        if (p.isLocal) this._rumble(0.28, 130);
      }
    } else if (p.classId === 'primate') {
      if (abilityIdx === 0) {
        // 1. Thunder-Fist Combo (3-hit flurry speeding up as HP drops)
        const hpRatio = clamp(p.hp / Math.max(1, p.maxHp), 0.15, 1);
        p.flurry = {
          hitIndex: 0,
          timer: 0.01,
          dirX,
          dirZ,
          applyGameplay,
          interval: 0.075 + 0.075 * hpRatio
        };
        if (applyGameplay) {
          this._executeFlurryHit(p, opp, 0);
          p.flurry.hitIndex = 1;
          p.flurry.timer = p.flurry.interval;
        }
      } else if (abilityIdx === 1) {
        // 2. Boulder Hurl
        const dmg = this._getPlayerDamage(p, ab.damage || 36);
        this._spawnBoulder(p, dirX, dirZ, dmg, applyGameplay);
        this.sfx.playBoulder();
        if (p.isLocal) {
          this._addShake(0.25);
          this._rumble(0.4, 130);
        }
      } else if (abilityIdx === 2) {
        // 3. Seismic Leap-Slam
        p.vy = 29;
        p.vx = dirX * 18;
        p.vz = dirZ * 18;
        p.grounded = false;
        p.leapSlam = {
          type: 'seismic',
          dmg: this._getPlayerDamage(p, ab.damage || 40),
          radius: Math.min(18, (ab.range || 10.5) * (0.68 + s * 0.17)),
          color: 0xffd166,
          applyGameplay
        };
        this.sfx.playJump();
        this.world.spawnBurst(p.x, p.y + 0.4, p.z, 0xf5b942, 14, 10, 0.5);
      }
    } else if (p.classId === 'pangolin') {
      if (abilityIdx === 0) {
        // 1. Wrecking-Ball Roll
        p.rollTimer = ab.duration || 2.0;
        p.rollTickTimer = 0;
        p.hitSet.clear();
        this.sfx.playRoll();
        if (p.isLocal) this._rumble(0.4, 180);
        this.world.spawnBurst(p.x, p.y + 1.0 * s, p.z, 0x7dd3fc, 14, 10, 0.45);
      } else if (abilityIdx === 1) {
        // 2. Scale-Shield Deflect
        p.shieldTimer = ab.duration || 2.6;
        this.sfx.playShield();
        if (p.isLocal) this._rumble(0.28, 120);
        this.world.spawnShockwave(p.x, p.y + 1.0 * s, p.z, 0x38bdf8, 4.5 * s, 0.35);
      } else if (abilityIdx === 2) {
        // 3. Burrow Ambush
        p.burrowTimer = ab.duration || 1.6;
        p.invulnTimer = Math.max(p.invulnTimer, 0.6);
        p.rollTickTimer = 0;
        this.sfx.playBurrow();
        if (p.isLocal) this._rumble(0.42, 180);
        this.world.spawnBurst(p.x, p.y + 0.3, p.z, 0x9c8266, 20, 12, 0.55);
      }
    }
  }

  _executeFlurryHit(p, opp, hitIndex) {
    const s = p.visualScale;
    const dirX = p.flurry ? p.flurry.dirX : Math.sin(p.yaw);
    const dirZ = p.flurry ? p.flurry.dirZ : Math.cos(p.yaw);
    p.vx += dirX * 9;
    p.vz += dirZ * 9;
    p.attackTimer = 0.25;
    p.attackType = 1;

    const fx = p.x + dirX * 2.5 * s;
    const fz = p.z + dirZ * 2.5 * s;
    this.world.spawnBurst(fx, p.y + 1.4 * s, fz, hitIndex === 2 ? 0xffd166 : 0xfbbf24, hitIndex === 2 ? 16 : 9, 11, 0.42);
    this.sfx.playHit(hitIndex === 2);
    if (p.isLocal) this._rumble(hitIndex === 2 ? 0.55 : 0.28, hitIndex === 2 ? 140 : 75);

    const baseDmg = (CLASSES.primate.abilities[0].damage || 32) / 3;
    const dmg = this._getPlayerDamage(p, hitIndex === 2 ? baseDmg * 1.35 : baseDmg);
    const hitR = 3.1 * s;

    if (opp && opp.alive && opp.burrowTimer <= 0 && distXZ(fx, fz, opp.x, opp.z) < hitR + this._getPlayerRadius(opp)) {
      this._applyDamage(opp, dmg, p, {
        kbX: dirX * (hitIndex === 2 ? 22 : 7),
        kbY: hitIndex === 2 ? 9 : 2,
        kbZ: dirZ * (hitIndex === 2 ? 22 : 7),
        stun: hitIndex === 2 ? 0.35 : 0
      });
    }
    this._damageNearbyPvE(p, fx, fz, hitR + 1.0, dmg, 'flurry');
  }

  _triggerLeapSlamImpact(p) {
    const info = p.leapSlam;
    p.leapSlam = null;
    if (!info) return;

    this.sfx.playSlam();
    this.world.spawnShockwave(p.x, p.y + 0.35, p.z, info.color, info.radius, 0.55);
    this.world.spawnBurst(p.x, p.y + 0.6, p.z, info.color, 26, 16, 0.6);
    this._addShake(p.isLocal ? 0.95 : 0.45);
    if (p.isLocal) this._rumble(0.85, 280);

    if (!info.applyGameplay) return;
    const opp = p.isLocal ? this.remotePlayer : this.localPlayer;
    if (opp && opp.alive && opp.burrowTimer <= 0) {
      const d = distXZ(p.x, p.z, opp.x, opp.z);
      if (d <= info.radius + this._getPlayerRadius(opp)) {
        const dx = opp.x - p.x;
        const dz = opp.z - p.z;
        const nm = Math.max(0.1, Math.hypot(dx, dz));
        const upVel = info.type === 'seismic' ? 20 : 11;
        this._applyDamage(opp, info.dmg, p, {
          kbX: (dx / nm) * 24,
          kbY: upVel,
          kbZ: (dz / nm) * 24,
          stun: info.type === 'seismic' ? 0.65 : 0.55
        });
      }
    }
    this._damageNearbyPvE(p, p.x, p.z, info.radius, info.dmg, info.type);
  }

  _triggerBurrowErupt(p) {
    const s = p.visualScale;
    const radius = Math.min(15, 7.5 * (0.72 + s * 0.2));
    const dmg = this._getPlayerDamage(p, CLASSES.pangolin.abilities[2].damage || 36);
    p.vy = 14;
    p.grounded = false;

    this.sfx.playSlam();
    this.world.spawnShockwave(p.x, p.y + 0.3, p.z, 0x38bdf8, radius, 0.5);
    this.world.spawnBurst(p.x, p.y + 0.8, p.z, 0x9c8266, 22, 15, 0.65);
    this.world.spawnBurst(p.x, p.y + 1.2, p.z, 0x7dd3fc, 16, 13, 0.5);
    this._addShake(p.isLocal ? 0.75 : 0.4);
    if (p.isLocal) this._rumble(0.7, 220);

    if (this.mode === 'solo' || p.isLocal) {
      const opp = p.isLocal ? this.remotePlayer : this.localPlayer;
      if (opp && opp.alive && distXZ(p.x, p.z, opp.x, opp.z) <= radius + this._getPlayerRadius(opp)) {
        const dx = opp.x - p.x;
        const dz = opp.z - p.z;
        const nm = Math.max(0.1, Math.hypot(dx, dz));
        this._applyDamage(opp, dmg, p, {
          kbX: (dx / nm) * 18,
          kbY: 22,
          kbZ: (dz / nm) * 18,
          stun: 0.6
        });
      }
      this._damageNearbyPvE(p, p.x, p.z, radius, dmg, 'burrow');
    }
  }

  _spawnBoulder(owner, dirX, dirZ, damage, applyGameplay) {
    const s = owner.visualScale;
    const mesh = new THREE.Mesh(this.sharedBoulderGeo, this.sharedBoulderMat.clone());
    const radius = 0.95 * s;
    mesh.scale.setScalar(radius);
    mesh.castShadow = true;

    const x = owner.x + dirX * 1.9 * s;
    const y = owner.y + 2.0 * s;
    const z = owner.z + dirZ * 1.9 * s;
    mesh.position.set(x, y, z);
    this.fxGroup.add(mesh);

    this.projectiles.push({
      mesh,
      ownerId: owner.id,
      x,
      y,
      z,
      vx: dirX * 38,
      vy: 11.5,
      vz: dirZ * 38,
      radius,
      damage,
      life: 2.8,
      reflected: false,
      applyGameplay
    });
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      pr.vy -= 26 * dt;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.z += pr.vz * dt;
      pr.mesh.position.set(pr.x, pr.y, pr.z);
      pr.mesh.rotation.x += dt * 7;
      pr.mesh.rotation.z += dt * 5;

      let explode = pr.life <= 0;
      const groundY = getTerrainHeight(pr.x, pr.z);
      if (pr.y <= groundY + pr.radius * 0.6) {
        pr.y = groundY + pr.radius * 0.6;
        explode = true;
      }

      // Check player collisions & Pangolin shield reflection!
      const targets = [this.localPlayer, this.remotePlayer];
      for (const t of targets) {
        if (!t || !t.alive || t.id === pr.ownerId || t.burrowTimer > 0) continue;
        const d = distXZ(pr.x, pr.z, t.x, t.z);
        if (d < pr.radius + this._getPlayerRadius(t) + 0.5 && Math.abs(pr.y - (t.y + 1.2 * t.visualScale)) < 2.6 * t.visualScale) {
          if (t.shieldTimer > 0 && !pr.reflected) {
            // REFLECT BACK AT ATTACKER!
            pr.reflected = true;
            pr.ownerId = t.id;
            const attacker = targets.find((o) => o && o.id !== t.id);
            if (attacker) {
              const dx = attacker.x - pr.x;
              const dz = attacker.z - pr.z;
              const nm = Math.max(0.1, Math.hypot(dx, dz));
              pr.vx = (dx / nm) * 48;
              pr.vz = (dz / nm) * 48;
            } else {
              pr.vx = -pr.vx * 1.25;
              pr.vz = -pr.vz * 1.25;
            }
            pr.vy = 9.5;
            pr.damage *= 1.35;
            pr.life = 2.6;
            pr.mesh.material.color.setHex(0x38bdf8);
            pr.mesh.material.emissive?.setHex(0x0ea5e9);
            this.sfx.playDeflect();
            this.world.spawnShockwave(pr.x, pr.y, pr.z, 0x38bdf8, 5.5, 0.35);
            this.world.spawnBurst(pr.x, pr.y, pr.z, 0x7dd3fc, 14, 12, 0.45);
            if (t.isLocal) {
              this._showBanner('DEFLECTED!', 'Boulder reflected!', '#38bdf8', 1.4);
              this._rumble(0.55, 160);
            }
          } else {
            if (pr.applyGameplay) {
              const nm = Math.max(0.1, Math.hypot(pr.vx, pr.vz));
              const owner = targets.find((o) => o && o.id === pr.ownerId);
              this._applyDamage(t, pr.damage, owner, {
                kbX: (pr.vx / nm) * 20,
                kbY: 12,
                kbZ: (pr.vz / nm) * 20,
                stun: 0.55
              });
            }
            explode = true;
          }
          break;
        }
      }

      if (explode) {
        this.world.spawnBurst(pr.x, pr.y, pr.z, pr.reflected ? 0x38bdf8 : 0xb59b7c, 16, 13, 0.55);
        this.world.spawnShockwave(pr.x, groundY + 0.3, pr.z, pr.reflected ? 0x38bdf8 : 0xf5b942, 6.5, 0.35);
        this.sfx.playSlam();
        if (pr.applyGameplay) {
          const owner = pr.ownerId === this.localPlayer?.id ? this.localPlayer : this.remotePlayer;
          if (owner) this._damageNearbyPvE(owner, pr.x, pr.z, 6.5, pr.damage, 'boulder');
        }
        this.fxGroup.remove(pr.mesh);
        if (pr.mesh.material) pr.mesh.material.dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }

  _spawnAfterimage(p, colorHex, duration = 0.35) {
    const geo = new THREE.SphereGeometry(1.1 * p.visualScale, 10, 8);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(p.x, p.y + 1.1 * p.visualScale, p.z);
    this.fxGroup.add(m);
    this.afterimages.push({ mesh: m, life: duration, maxLife: duration });
  }

  _updateAfterimages(dt) {
    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      const af = this.afterimages[i];
      af.life -= dt;
      if (af.life <= 0) {
        this.fxGroup.remove(af.mesh);
        af.mesh.geometry.dispose();
        af.mesh.material.dispose();
        this.afterimages.splice(i, 1);
      } else {
        const ratio = af.life / af.maxLife;
        af.mesh.material.opacity = ratio * 0.55;
        af.mesh.scale.multiplyScalar(1 + dt * 0.8);
      }
    }
  }

  _updatePickups(p, dt) {
    const eatR = this._getPlayerRadius(p) + 1.55;

    // 1. Food berries & crystals
    if (this.world.foods) {
      for (let i = this.world.foods.length - 1; i >= 0; i--) {
        const f = this.world.foods[i];
        const pos = this._getEntityPos(f);
        const fR = this._getEntityRadius(f, 0.9);
        if (distSqXZ(p.x, p.z, pos.x, pos.z) < (eatR + fR) * (eatR + fR)) {
          this._consumeFood(p, i);
        }
      }
    }

    // 2. Auto-chomp small critters when walking/jumping right onto them
    if (this.world.critters) {
      for (let i = this.world.critters.length - 1; i >= 0; i--) {
        const c = this.world.critters[i];
        const pos = this._getEntityPos(c);
        const cR = this._getEntityRadius(c, 1.1);
        if (distSqXZ(p.x, p.z, pos.x, pos.z) < (eatR + cR * 0.85) * (eatR + cR * 0.85)) {
          // Chomp damage! Stage 2+ devours critters instantly
          const chompDmg = p.stage >= 2 ? 999 : 22 * dt * 5;
          c.hp = (c.hp ?? CRITTER_TYPES[c.type]?.hp ?? 30) - chompDmg;
          if (c.hp <= 0) {
            this._killCritter(p, i);
          }
        }
      }
    }

    // 3. Mutation Shrines
    if (this.world.shrines) {
      for (let i = this.world.shrines.length - 1; i >= 0; i--) {
        const sh = this.world.shrines[i];
        if (sh.used) continue;
        const pos = this._getEntityPos(sh);
        if (distXZ(p.x, p.z, pos.x, pos.z) < eatR + 2.4) {
          this._claimShrine(p, i);
        }
      }
    }
  }

  _consumeFood(p, idx) {
    const f = this.world.foods[idx];
    if (!f) return;
    const fCfg = FOOD_TYPES[f.type] || FOOD_TYPES.berry;
    const pos = this._getEntityPos(f);
    const isCrystal = f.type === 'crystal';

    this._grantXp(p, fCfg.xp, true);
    p.hp = Math.min(p.maxHp, p.hp + fCfg.heal * (1 + (p.stage - 1) * 0.25));
    this.world.spawnBurst(pos.x, pos.y + 0.6, pos.z, fCfg.color, isCrystal ? 12 : 8, 8, 0.35);

    if (p.isLocal) {
      this.sfx.playEat(isCrystal);
      this._rumble(0.14, 55);
    }

    if (this.mode === 'online' && !this.isHost && this.net?.isConnected) {
      this.net.send(NET_PACKETS.PICKUP, { kind: 'food', id: f.id });
    }
    this._removeWorldEntity('foods', idx);
  }

  _killCritter(p, idx) {
    const c = this.world.critters[idx];
    if (!c) return;
    const cCfg = CRITTER_TYPES[c.type] || CRITTER_TYPES.beetle;
    const pos = this._getEntityPos(c);

    this._grantXp(p, c.xp ?? cCfg.xp, true);
    p.hp = Math.min(p.maxHp, p.hp + 14);
    this.world.spawnBurst(pos.x, pos.y + 0.8, pos.z, 0xffe066, 12, 9, 0.4);
    if (p.isLocal) {
      this.sfx.playChomp();
      this._rumble(0.24, 80);
    }
    if (this.mode === 'online' && !this.isHost && this.net?.isConnected) {
      this.net.send(NET_PACKETS.PICKUP, { kind: 'critter', id: c.id });
    }
    this._removeWorldEntity('critters', idx);
  }

  _killAlpha(p, idx) {
    const a = this.world.alphas[idx];
    if (!a) return;
    const pos = this._getEntityPos(a);

    this._grantXp(p, a.xp ?? ALPHA_PREY_STATS.xp, true);
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.25);
    this.world.spawnEvolutionFlash(pos.x, pos.y + 2.0, pos.z, 0xffd166);
    this.world.spawnShockwave(pos.x, pos.y + 0.4, pos.z, 0xf5b942, 12, 0.65);

    if (p.isLocal) {
      this.sfx.playShrine();
      this._addShake(0.6);
      this._rumble(0.65, 220);
      this._showBanner('ALPHA PREY SLAIN!', `+${ALPHA_PREY_STATS.xp} XP & Heal`, '#f5b942', 2.4);
    }
    if (this.mode === 'online' && !this.isHost && this.net?.isConnected) {
      this.net.send(NET_PACKETS.PICKUP, { kind: 'alpha', id: a.id });
    }
    this._removeWorldEntity('alphas', idx);
  }

  _claimShrine(p, idx) {
    const sh = this.world.shrines[idx];
    if (!sh) return;
    const pos = this._getEntityPos(sh);

    this._grantXp(p, SHRINE_XP, true);
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * SHRINE_HEAL_PCT);
    p.buffTimer = SHRINE_BUFF_DURATION;
    this.world.spawnEvolutionFlash(pos.x, pos.y + 2.0, pos.z, 0x38f9d7);
    this.world.spawnShockwave(pos.x, pos.y + 0.3, pos.z, 0x38f9d7, 10, 0.55);

    if (p.isLocal) {
      this.sfx.playShrine();
      this._rumble(0.5, 180);
      this._showBanner('MUTATION SHRINE!', '+25% Power & Speed for 15s', '#38f9d7', 2.6);
    }
    if (this.mode === 'online' && !this.isHost && this.net?.isConnected) {
      this.net.send(NET_PACKETS.PICKUP, { kind: 'shrine', id: sh.id });
    }
    this._removeWorldEntity('shrines', idx);
  }

  _damageNearbyPvE(owner, x, z, radius, dmg, kind) {
    if (this.world.critters) {
      for (let i = this.world.critters.length - 1; i >= 0; i--) {
        const c = this.world.critters[i];
        const pos = this._getEntityPos(c);
        if (distXZ(x, z, pos.x, pos.z) <= radius + this._getEntityRadius(c, 1.1)) {
          c.hp = (c.hp ?? CRITTER_TYPES[c.type]?.hp ?? 30) - dmg;
          this.world.spawnBurst(pos.x, pos.y + 0.7, pos.z, 0xffffff, 5, 6, 0.3);
          if (c.hp <= 0) this._killCritter(owner, i);
        }
      }
    }
    if (this.world.alphas) {
      for (let i = this.world.alphas.length - 1; i >= 0; i--) {
        const a = this.world.alphas[i];
        const pos = this._getEntityPos(a);
        if (distXZ(x, z, pos.x, pos.z) <= radius + this._getEntityRadius(a, ALPHA_PREY_STATS.radius)) {
          a.hp = (a.hp ?? ALPHA_PREY_STATS.hp) - dmg;
          this.world.spawnBurst(pos.x, pos.y + 2.0, pos.z, 0xf5b942, 8, 9, 0.45);
          if (a.hp <= 0) this._killAlpha(owner, i);
        }
      }
    }
  }

  _damageLinePvE(owner, ax, az, bx, bz, halfWidth, dmg, pullSmall = false) {
    if (this.world.critters) {
      for (let i = this.world.critters.length - 1; i >= 0; i--) {
        const c = this.world.critters[i];
        const pos = this._getEntityPos(c);
        const { dist } = pointToSegmentDistXZ(pos.x, pos.z, ax, az, bx, bz);
        if (dist <= halfWidth + this._getEntityRadius(c, 1.1)) {
          if (pullSmall) {
            this._killCritter(owner, i);
          } else {
            c.hp = (c.hp ?? CRITTER_TYPES[c.type]?.hp ?? 30) - dmg;
            if (c.hp <= 0) this._killCritter(owner, i);
          }
        }
      }
    }
    if (this.world.alphas) {
      for (let i = this.world.alphas.length - 1; i >= 0; i--) {
        const a = this.world.alphas[i];
        const pos = this._getEntityPos(a);
        const { dist } = pointToSegmentDistXZ(pos.x, pos.z, ax, az, bx, bz);
        if (dist <= halfWidth + this._getEntityRadius(a, ALPHA_PREY_STATS.radius)) {
          a.hp = (a.hp ?? ALPHA_PREY_STATS.hp) - dmg;
          this.world.spawnBurst(pos.x, pos.y + 2.0, pos.z, 0xf5b942, 8, 9, 0.45);
          if (a.hp <= 0) this._killAlpha(owner, i);
        }
      }
    }
  }

  _updateHazards(dt) {
    const hazards = this.world.getHazards ? this.world.getHazards() : [];
    if (!hazards.length) return;
    const actors = [this.localPlayer, this.remotePlayer];

    for (const h of hazards) {
      h.tickTimer = (h.tickTimer ?? 0) - dt;
      if (h.tickTimer <= 0) {
        h.tickTimer = 0.45;
        for (const p of actors) {
          if (!p || !p.alive || p.id === h.ownerId || p.burrowTimer > 0) continue;
          if (this.mode === 'online' && !p.isLocal) continue;
          if (distXZ(p.x, p.z, h.x, h.z) <= h.radius + this._getPlayerRadius(p) * 0.4) {
            const owner = actors.find((a) => a && a.id === h.ownerId);
            const dps = 12 * (STAGE_CONFIG[owner?.stage || 1]?.dmgMult || 1);
            this._applyDamage(p, dps, owner, { ignoreShield: true });
          }
        }
      }
    }
  }

  _updateAlphaCombat(dt) {
    if (!this.world.alphas?.length) return;
    const actors = [this.localPlayer, this.remotePlayer];
    for (const a of this.world.alphas) {
      a._atkCd = Math.max(0, (a._atkCd || 0) - dt);
      if (a._atkCd > 0) continue;
      const pos = this._getEntityPos(a);
      const aR = this._getEntityRadius(a, ALPHA_PREY_STATS.radius);
      for (const p of actors) {
        if (!p || !p.alive || p.cloakTimer > 0 || p.burrowTimer > 0) continue;
        if (distXZ(pos.x, pos.z, p.x, p.z) < aR + this._getPlayerRadius(p) + 1.8) {
          a._atkCd = 1.65;
          const dx = p.x - pos.x;
          const dz = p.z - pos.z;
          const nm = Math.max(0.1, Math.hypot(dx, dz));
          this._applyDamage(p, ALPHA_PREY_STATS.damage || 22, null, {
            kbX: (dx / nm) * 14,
            kbY: 8,
            kbZ: (dz / nm) * 14
          });
          this.world.spawnShockwave(pos.x, pos.y + 0.4, pos.z, 0xf59e0b, 6.5, 0.35);
          break;
        }
      }
    }
  }

  _applyDamage(target, amount, attacker = null, opts = {}) {
    if (!target || !target.alive || target.invulnTimer > 0 || amount <= 0) return;

    // Online forwarding when remote target takes damage from local player
    if (this.mode === 'online' && !target.isLocal && !opts._fromNet) {
      this.net.send(NET_PACKETS.DAMAGE, {
        targetId: target.id,
        sourceId: attacker?.id || null,
        amount,
        kbX: opts.kbX || 0,
        kbY: opts.kbY || 0,
        kbZ: opts.kbZ || 0,
        stun: opts.stun || 0,
        armorShred: opts.armorShred || 0,
        ignoreShield: Boolean(opts.ignoreShield)
      });
      // Give snappy visual feedback locally immediately
      target.hurtTimer = 0.22;
      this.world.spawnBurst(target.x, target.y + 1.4 * target.visualScale, target.z, 0xff5a5f, 8, 9, 0.4);
      if (attacker?.isLocal) {
        this.sfx.playHit(amount >= 28);
        this._rumble(amount >= 28 ? 0.45 : 0.24, 100);
      }
      return;
    }

    let finalDmg = amount;

    // Armor-shred debuff amplifies incoming damage
    if (target.armorShredTimer > 0) {
      finalDmg *= 1.22;
    }

    // Pangolin Scale-Shield reduces non-piercing damage by 75%!
    if (target.shieldTimer > 0 && !opts.ignoreShield) {
      finalDmg *= 0.25;
      this.sfx.playDeflect();
      this.world.spawnBurst(target.x, target.y + 1.3 * target.visualScale, target.z, 0x38bdf8, 8, 10, 0.4);
    } else if (target.rollTimer > 0 && !opts.ignoreShield) {
      finalDmg *= 0.7;
    }

    // Drop cloak if hit
    if (target.cloakTimer > 0 && finalDmg > 5) {
      target.cloakTimer = 0;
    }

    target.hp -= finalDmg;
    target.hurtTimer = 0.26;
    if (opts.armorShred) target.armorShredTimer = Math.max(target.armorShredTimer, opts.armorShred);
    if (opts.stun) target.stunTimer = Math.max(target.stunTimer, opts.stun);

    // Apply knockback
    if (opts.kbX || opts.kbZ || opts.kbY) {
      const kbResist = target.shieldTimer > 0 ? 0.35 : 1.0 / (0.85 + target.stage * 0.15);
      target.vx += (opts.kbX || 0) * kbResist;
      target.vz += (opts.kbZ || 0) * kbResist;
      if (opts.kbY) {
        target.vy = Math.max(target.vy, opts.kbY * kbResist);
        target.grounded = false;
      }
    }

    this.world.spawnBurst(target.x, target.y + 1.4 * target.visualScale, target.z, 0xff4757, 10, 10, 0.42);

    if (target.isLocal) {
      if (target.stage === 1) this.sfx.playSqueak();
      this.sfx.playHit(finalDmg >= 28);
      this._addShake(finalDmg >= 28 ? 0.55 : 0.25);
      this._rumble(finalDmg >= 28 ? 0.65 : 0.32, 140);
    } else if (attacker?.isLocal) {
      this.sfx.playHit(finalDmg >= 28);
      this._rumble(finalDmg >= 28 ? 0.4 : 0.2, 90);
    }

    // Hit XP steal in Phase 2 (ambush rewards!)
    if (this.phase === 2 && attacker && attacker.id !== target.id && attacker.alive) {
      this._grantXp(attacker, Math.min(8, finalDmg * 0.14), false);
    }

    if (target.hp <= 0) {
      this._handlePlayerKO(target, attacker);
    }
  }

  _handlePlayerKO(victim, killer) {
    if (!victim.alive || this.matchEnded) return;
    victim.alive = false;
    victim.hp = 0;

    // Dramatic explosion VFX & audio
    this.world.spawnEvolutionFlash(victim.x, victim.y + 1.8 * victim.visualScale, victim.z, 0xff4757);
    this.world.spawnShockwave(victim.x, victim.y + 0.4, victim.z, 0xff4757, 14, 0.75);
    this.world.spawnBurst(victim.x, victim.y + 2.0 * victim.visualScale, victim.z, 0xffd166, 28, 18, 0.7);
    this.sfx.playKO();
    this._addShake(1.4);
    this._rumble(1.0, 420);

    if (this.phase === 3) {
      // 3-Stock Kaiju Showdown KO!
      victim.stocks = Math.max(0, victim.stocks - 1);
      this.slowMoTimer = 1.35;

      if (victim.stocks <= 0) {
        const winner = victim.isLocal ? this.remotePlayer : this.localPlayer;
        this._triggerMatchEnd(winner, victim);
      } else {
        victim.respawnTimer = 1.9;
        const msg = victim.isLocal ? 'K.O.!' : 'ENEMY K.O.!';
        this._showBanner(msg, `${victim.stocks} stock${victim.stocks === 1 ? '' : 's'} remaining!`, '#ff4757', 2.1);
      }
    } else {
      // Phase 1/2 KO steals XP and respawns quickly
      victim.respawnTimer = 2.6;
      if (killer && killer.id !== victim.id) {
        const stolenXp = Math.max(45, Math.round(victim.xp * 0.22));
        this._grantXp(killer, stolenXp, true);
        if (killer.isLocal) {
          this._showBanner('RIVAL KO!', `Stole +${stolenXp} XP!`, '#f5b942', 2.2);
        } else {
          this._showBanner('KNOCKED OUT!', 'Respawning in a moment...', '#ff4757', 2.2);
        }
      } else {
        this._showBanner('KNOCKED OUT!', 'Respawning...', '#ff4757', 2.0);
      }
    }
  }

  _updateRespawn(p, dt) {
    p.respawnTimer -= dt;
    if (p.respawnTimer > 0) return;

    p.alive = true;
    p.hp = p.maxHp;
    p.invulnTimer = 2.5;
    p.stunTimer = 0;
    p.armorShredTimer = 0;
    p.cooldowns = [0, 0, 0];

    const safeR = this.phase === 3 ? Math.max(6, Math.min(COLOSSEUM_RADIUS * 0.55, this.stormRadius - 4)) : 45;
    const angle = Math.random() * Math.PI * 2;
    p.x = Math.cos(angle) * safeR;
    p.z = Math.sin(angle) * safeR;
    p.y = getTerrainHeight(p.x, p.z) + 4;
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;

    this.world.spawnEvolutionFlash(p.x, p.y, p.z, CLASSES[p.classId].accent);
  }

  _triggerMatchEnd(winner, loser) {
    if (this.matchEnded) return;
    this.matchEnded = true;
    this.slowMoTimer = 1.6;
    this.timeScale = 0.22;

    const localWon = winner?.isLocal;
    if (localWon) {
      this.sfx.playVictory();
      this._showBanner('VICTORY!', 'Apex Kaiju Champion!', '#58e37b', 4.0);
    } else {
      this.sfx.playDefeat();
      this._showBanner('DEFEAT', 'Defeated in the Colosseum', '#ff4757', 4.0);
    }

    if (this.input) {
      this.input.setActive?.(false);
    }

    const result = {
      localWon: Boolean(localWon),
      matchSpeed: this.matchSpeed,
      matchTime: Math.round(this.matchTime),
      winner: winner ? { id: winner.id, classId: winner.classId, name: CLASSES[winner.classId].name, stage: winner.stage, stocks: winner.stocks } : null,
      local: this.localPlayer
        ? {
            classId: this.localPlayer.classId,
            name: CLASSES[this.localPlayer.classId].name,
            stage: this.localPlayer.stage,
            xp: Math.round(this.localPlayer.xp),
            stocks: this.localPlayer.stocks,
            hp: Math.round(this.localPlayer.hp),
            maxHp: this.localPlayer.maxHp
          }
        : null,
      remote: this.remotePlayer
        ? {
            classId: this.remotePlayer.classId,
            name: CLASSES[this.remotePlayer.classId].name,
            stage: this.remotePlayer.stage,
            xp: Math.round(this.remotePlayer.xp),
            stocks: this.remotePlayer.stocks,
            hp: Math.round(this.remotePlayer.hp),
            maxHp: this.remotePlayer.maxHp
          }
        : null
    };

    // Let slow-mo savor the moment before showing the overlay slightly after
    setTimeout(() => {
      if (this.matchEnded && !this._disposed) {
        this.onMatchEnd(result);
      }
    }, 950);
  }

  _updateCamera(rawDt) {
    const lp = this.localPlayer;
    if (!lp) return;

    const s = lp.visualScale;
    // Automatically zoom out dramatically as creature evolves Stage 1 -> 2 -> 3!
    const dist = 9.5 + s * 6.5; // S1 ~16, S2 ~21, S3 ~29
    const height = 4.8 + s * 3.8; // S1 ~8.6, S2 ~11.6, S3 ~16.2
    const lookY = lp.y + 1.15 * s;

    const desiredX = lp.x + Math.sin(this.camYaw) * dist;
    const desiredZ = lp.z + Math.cos(this.camYaw) * dist;
    const terrainAtCam = getTerrainHeight(desiredX, desiredZ);
    const desiredY = Math.max(terrainAtCam + 2.4, lp.y + height);

    const smooth = Math.min(1, rawDt * 8.5);
    this.camPos.x = lerp(this.camPos.x, desiredX, smooth);
    this.camPos.y = lerp(this.camPos.y, desiredY, smooth);
    this.camPos.z = lerp(this.camPos.z, desiredZ, smooth);

    this.camLook.x = lerp(this.camLook.x, lp.x, Math.min(1, rawDt * 12));
    this.camLook.y = lerp(this.camLook.y, lookY, Math.min(1, rawDt * 12));
    this.camLook.z = lerp(this.camLook.z, lp.z, Math.min(1, rawDt * 12));

    let sx = 0;
    let sy = 0;
    if (this.shakeIntensity > 0.01) {
      sx = (Math.random() * 2 - 1) * this.shakeIntensity;
      sy = (Math.random() * 2 - 1) * this.shakeIntensity;
    }
    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLook);
  }

  _sendLocalState() {
    const lp = this.localPlayer;
    if (!lp || !this.net?.isConnected) return;
    this.net.send(NET_PACKETS.STATE, {
      x: Math.round(lp.x * 100) / 100,
      y: Math.round(lp.y * 100) / 100,
      z: Math.round(lp.z * 100) / 100,
      vx: Math.round(lp.vx * 10) / 10,
      vy: Math.round(lp.vy * 10) / 10,
      vz: Math.round(lp.vz * 10) / 10,
      yaw: Math.round(lp.yaw * 100) / 100,
      stage: lp.stage,
      xp: Math.round(lp.xp),
      hp: Math.round(lp.hp),
      maxHp: lp.maxHp,
      stocks: lp.stocks,
      alive: lp.alive,
      cloaked: lp.cloakTimer > 0,
      shielding: lp.shieldTimer > 0,
      rolling: lp.rollTimer > 0,
      burrowed: lp.burrowTimer > 0,
      buffTimer: Math.round(lp.buffTimer * 10) / 10,
      grounded: lp.grounded,
      hurtTimer: lp.hurtTimer
    });
  }

  _sendWorldSnapshot() {
    if (!this.isHost || !this.net?.isConnected || !this.world.getWorldSnapshot) return;
    const snap = this.world.getWorldSnapshot();
    snap.phase = this.phase;
    snap.matchTime = this.matchTime;
    snap.stormRadius = this.stormRadius;
    snap.stormActive = this.stormActive;
    this.net.send(NET_PACKETS.WORLD, snap);
  }

  _handleNetPacket(type, payload) {
    if (!this.active || !payload) return;

    if (type === NET_PACKETS.STATE && this.remotePlayer) {
      this.remotePlayer.netTarget = payload;
    } else if (type === NET_PACKETS.ACTION && this.remotePlayer) {
      const rp = this.remotePlayer;
      rp.x = payload.x ?? rp.x;
      rp.y = payload.y ?? rp.y;
      rp.z = payload.z ?? rp.z;
      rp.yaw = payload.yaw ?? rp.yaw;
      rp.attackTimer = 0.42;
      rp.attackType = (payload.abilityIdx || 0) + 1;
      this._executeAbility(rp, payload.abilityIdx || 0, payload.dirX || Math.sin(rp.yaw), payload.dirZ || Math.cos(rp.yaw), false);
    } else if (type === NET_PACKETS.WORLD && !this.isHost) {
      if (this.world.applyWorldSnapshot) {
        this.world.applyWorldSnapshot(payload);
      }
      if (payload.phase && payload.phase !== this.phase) {
        this.phase = payload.phase;
        this._onPhaseTransition(this.phase);
      }
      if (typeof payload.matchTime === 'number') this.matchTime = payload.matchTime;
      if (typeof payload.stormRadius === 'number') {
        this.stormRadius = payload.stormRadius;
        this.stormActive = Boolean(payload.stormActive);
        if (this.world.setStorm) {
          this.world.setStorm(this.stormRadius, this.stormActive);
        }
      }
    } else if (type === NET_PACKETS.DAMAGE && this.localPlayer) {
      if (payload.targetId === this.localPlayer.id) {
        this._applyDamage(this.localPlayer, payload.amount || 0, this.remotePlayer, {
          kbX: payload.kbX || 0,
          kbY: payload.kbY || 0,
          kbZ: payload.kbZ || 0,
          stun: payload.stun || 0,
          armorShred: payload.armorShred || 0,
          ignoreShield: Boolean(payload.ignoreShield),
          _fromNet: true
        });
      }
    } else if (type === NET_PACKETS.PICKUP && this.isHost) {
      const map = { food: 'foods', critter: 'critters', alpha: 'alphas', shrine: 'shrines' };
      const listName = map[payload.kind];
      if (listName && this.world[listName]) {
        const idx = this.world[listName].findIndex((e) => e.id === payload.id);
        if (idx >= 0) this._removeWorldEntity(listName, idx);
      }
    } else if (type === NET_PACKETS.REMATCH) {
      this._showBanner('REMATCH!', 'Starting new battle...', '#58e37b', 1.8);
      setTimeout(() => {
        if (this.localPlayer && this.remotePlayer && !this._disposed) {
          this.startMatch({
            mode: 'online',
            isHost: this.isHost,
            matchSpeed: payload.matchSpeed || this.matchSpeed,
            localClass: this.localPlayer.classId,
            remoteClass: payload.classId || this.remotePlayer.classId,
            localNickname: this.localPlayer.nickname,
            remoteNickname: this.remotePlayer.nickname
          });
        }
      }, 350);
    }
  }

  _handleNetDisconnect() {
    if (!this.active || this.mode !== 'online') return;
    this._showBanner('OPPONENT DISCONNECTED', 'Returning to lobby...', '#ff4757', 2.8);
    this.onEvent({ type: 'disconnected' });
  }

  _renderMinimap() {
    const canvas = this.minimapCanvas;
    const ctx = this._minimapCtx;
    if (!canvas || !ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.5 - 3;
    const worldScale = (r - 6) / ISLAND_RADIUS;

    ctx.clearRect(0, 0, w, h);

    // Circular radar clip
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    // Ocean backdrop
    ctx.fillStyle = 'rgba(11, 24, 44, 0.9)';
    ctx.fillRect(0, 0, w, h);

    // Island circle with subtle biome quadrant tinting matching getBiomeAt(x, z):
    // +X = Meadow, -X +Z = Swamp, -X -Z = Crags, center r < COLOSSEUM_RADIUS + 4 = Volcano
    const islandPx = ISLAND_RADIUS * worldScale;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, islandPx, 0, Math.PI * 2);
    ctx.clip();

    // East half: Sunlit Meadow (x >= 0)
    ctx.fillStyle = 'rgba(84, 194, 102, 0.56)';
    ctx.fillRect(cx, cy - islandPx, islandPx, islandPx * 2);

    // South-West quadrant: Gloom Swamp (x < 0, z >= 0)
    ctx.fillStyle = 'rgba(48, 128, 114, 0.62)';
    ctx.fillRect(cx - islandPx, cy, islandPx, islandPx);

    // North-West quadrant: Thunder Crags (x < 0, z < 0)
    ctx.fillStyle = 'rgba(122, 112, 152, 0.60)';
    ctx.fillRect(cx - islandPx, cy - islandPx, islandPx, islandPx);

    // Subtle quadrant divider crosshairs
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy - islandPx);
    ctx.lineTo(cx, cy + islandPx);
    ctx.moveTo(cx - islandPx, cy);
    ctx.lineTo(cx, cy);
    ctx.stroke();

    // Central Volcanic Colosseum
    const colPx = (COLOSSEUM_RADIUS + 4) * worldScale;
    ctx.beginPath();
    ctx.arc(cx, cy, colPx, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(120, 48, 42, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 130, 56, 0.78)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore();

    // Crisp island shoreline border
    ctx.beginPath();
    ctx.arc(cx, cy, islandPx, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(210, 240, 255, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Live shrinking red Storm Ring
    if (this.stormActive || this.stormRadius < ISLAND_RADIUS * 0.99) {
      const stormPx = Math.max(2, this.stormRadius * worldScale);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.arc(cx, cy, stormPx, 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(255, 42, 68, 0.28)';
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(cx, cy, stormPx, 0, Math.PI * 2);
      ctx.strokeStyle = '#ff3b52';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = '#ff3b52';
      ctx.shadowBlur = 8;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // Mutation Shrines (purple diamonds)
    const shrines = this.world?.shrines || [];
    for (let i = 0; i < shrines.length; i++) {
      const sh = shrines[i];
      if (!sh || sh.active === false || sh.used) continue;
      const sx = cx + sh.x * worldScale;
      const sy = cy + sh.z * worldScale;
      const d = 5.2;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.beginPath();
      ctx.moveTo(0, -d);
      ctx.lineTo(d, 0);
      ctx.lineTo(0, d);
      ctx.lineTo(-d, 0);
      ctx.closePath();
      ctx.fillStyle = '#c56eff';
      ctx.shadowColor = '#c56eff';
      ctx.shadowBlur = 8;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#f8e6ff';
      ctx.stroke();
      ctx.restore();
    }

    // Alpha Prey (gold pulsing dots)
    const alphas = this.world?.alphas || [];
    const pulse = 0.8 + Math.sin(this.elapsed * 6.5) * 0.28;
    for (let i = 0; i < alphas.length; i++) {
      const a = alphas[i];
      if (!a || a.active === false) continue;
      const ax = cx + a.x * worldScale;
      const ay = cy + a.z * worldScale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(ax, ay, 4.4 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd147';
      ctx.shadowColor = '#ffbb00';
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#fff6cc';
      ctx.stroke();
      ctx.restore();
    }

    // Opponent / Bot marker (red dot — hidden when Frog activates Venom Mist Cloak!)
    const rp = this.remotePlayer;
    if (rp && rp.alive && rp.cloakTimer <= 0) {
      const rx = cx + rp.x * worldScale;
      const ry = cy + rp.z * worldScale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(rx, ry, 4.8, 0, Math.PI * 2);
      ctx.fillStyle = '#ff4757';
      ctx.shadowColor = '#ff4757';
      ctx.shadowBlur = 8;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.restore();
    }

    // Local player (bright cyan directional arrow matching facing yaw)
    const lp = this.localPlayer;
    if (lp && lp.alive) {
      const lx = cx + lp.x * worldScale;
      const ly = cy + lp.z * worldScale;
      // Three.js facing (+Z at yaw=0 -> canvas +Y; +X at yaw=PI/2 -> canvas +X)
      const angle = Math.atan2(Math.cos(lp.yaw), Math.sin(lp.yaw));
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-5.5, -5.2);
      ctx.lineTo(-2.8, 0);
      ctx.lineTo(-5.5, 5.2);
      ctx.closePath();
      ctx.fillStyle = '#29f0ff';
      ctx.shadowColor = '#29f0ff';
      ctx.shadowBlur = 8;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#082032';
      ctx.stroke();
      ctx.restore();
    }

    // Subtle concentric radar range ring
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  _emitHud() {
    const lp = this.localPlayer;
    const rp = this.remotePlayer;
    const phaseInfo = PHASE_INFO[this.phase] || PHASE_INFO[1];

    const lpCls = lp ? CLASSES[lp.classId] : null;
    const rpCls = rp ? CLASSES[rp.classId] : null;
    const prog = lp ? getStageProgress(lp.xp) : { stage: 1, pct: 0, current: 0, next: 100 };

    const hud = {
      phase: this.phase,
      phaseName: phaseInfo.name,
      phaseColor: phaseInfo.color,
      matchTime: this.matchTime,
      matchDuration: this.modeCfg.duration,
      remainingTime: Math.max(0, this.modeCfg.duration - this.matchTime),
      stormActive: this.stormActive,
      stormRadius: this.stormRadius,
      local: lp
        ? {
            classId: lp.classId,
            name: lp.nickname || lpCls.name,
            stage: lp.stage,
            stageName: lpCls.stageNames[lp.stage - 1] || STAGE_CONFIG[lp.stage].label,
            hp: Math.max(0, Math.round(lp.hp)),
            maxHp: lp.maxHp,
            xp: Math.round(lp.xp),
            xpPct: prog.pct,
            xpNext: prog.next,
            stocks: lp.stocks,
            alive: lp.alive,
            buffTimer: Math.max(0, lp.buffTimer),
            cooldowns: lp.cooldowns.slice(),
            maxCooldowns: lpCls.abilities.map((a) => a.cooldown),
            abilities: lpCls.abilities
          }
        : null,
      remote: rp
        ? {
            classId: rp.classId,
            name: rp.nickname || rpCls.name,
            stage: rp.stage,
            stageName: rpCls.stageNames[rp.stage - 1] || STAGE_CONFIG[rp.stage].label,
            hp: Math.max(0, Math.round(rp.hp)),
            maxHp: rp.maxHp,
            stocks: rp.stocks,
            alive: rp.alive
          }
        : null,
      banner: this.banner ? { text: this.banner.text, sub: this.banner.sub, color: this.banner.color } : null,
      slowMo: this.slowMoTimer > 0,
      pingMs: this.net?.getPingMs ? this.net.getPingMs() : 0,
      fps: this._fps,
      gamepadConnected: this._lastGamepadConnected,
      gamepadName: this._lastGamepadName,
      isMuted: this.sfx.isMuted()
    };

    this.onHudUpdate(hud);
  }

  dispose() {
    this._disposed = true;
    if (this._rafId != null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    window.removeEventListener('pointerdown', this._onFirstGesture);
    window.removeEventListener('keydown', this._onFirstGesture);
    window.removeEventListener('resize', this._onResize);
    for (const unsub of this._netUnsubs) {
      if (typeof unsub === 'function') unsub();
    }
    this._netUnsubs.length = 0;

    this._clearMatchEntities();
    this.sharedBoulderGeo.dispose();
    this.sharedBoulderMat.dispose();
    this.sharedShieldGeo.dispose();
    this.sharedRingGeo.dispose();
    if (this.world?.dispose) this.world.dispose();
    this.renderer.dispose();
  }
}
