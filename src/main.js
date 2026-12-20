import * as THREE from 'three';
import {
  CLASS_ORDER,
  CLASSES,
  MATCH_MODES,
  STAGE_CONFIG,
  STAGE_THRESHOLDS,
  NET_PACKETS,
  generateRoomCode,
} from './config.js';
import {
  createCreatureMesh,
  updateCreatureAnimation,
  createToonGradientMap,
} from './models.js';
import { InputManager } from './input.js';
import { NetManager } from './net.js';
import { GameEngine } from './engine.js';

const NICKNAME_STORAGE_KEY = 'c2k_nickname';

const CLASS_EMOJIS = {
  dragon: '🐉',
  frog: '🐸',
  primate: '🦍',
  pangolin: '🦔',
};

const CD_RING_CIRCUMFERENCE = 2 * Math.PI * 28; // r = 28 in 64x64 SVG

const el = {
  gameContainer: document.getElementById('game-canvas-container'),
  lobbyOverlay: document.getElementById('lobby-overlay'),
  hudOverlay: document.getElementById('hud-overlay'),
  touchControls: document.getElementById('touch-controls'),
  victoryOverlay: document.getElementById('victory-overlay'),

  // Lobby header
  gamepadBadge: document.getElementById('gamepad-badge'),
  gamepadBadgeText: document.getElementById('gamepad-badge-text'),
  lobbyMuteBtn: document.getElementById('lobby-mute-btn'),

  // Preview
  previewCanvas: document.getElementById('preview-canvas'),
  previewName: document.getElementById('preview-creature-name'),
  previewStageName: document.getElementById('preview-stage-name'),
  previewRoleBadge: document.getElementById('preview-role-badge'),
  previewTagline: document.getElementById('preview-tagline'),
  previewAbilities: document.getElementById('preview-abilities'),
  stagePills: Array.from(document.querySelectorAll('.stage-pill')),

  // Config
  nicknameInput: document.getElementById('nickname-input'),
  speedBtns: Array.from(document.querySelectorAll('.speed-btn')),
  classGrid: document.getElementById('class-grid'),
  btnSolo: document.getElementById('btn-solo'),
  btnHost: document.getElementById('btn-host'),
  btnJoinToggle: document.getElementById('btn-join-toggle'),

  // Multiplayer panel
  mpPanel: document.getElementById('mp-panel'),
  hostPanel: document.getElementById('host-panel'),
  joinPanel: document.getElementById('join-panel'),
  hostRoomCode: document.getElementById('host-room-code'),
  btnCopyLink: document.getElementById('btn-copy-link'),
  hostPeerInfo: document.getElementById('host-peer-info'),
  btnHostStart: document.getElementById('btn-host-start'),
  joinCodeInput: document.getElementById('join-code-input'),
  btnJoinConnect: document.getElementById('btn-join-connect'),
  btnMpCancel: document.getElementById('btn-mp-cancel'),
  lobbyStatus: document.getElementById('lobby-status'),

  // HUD
  hudLocalName: document.getElementById('hud-local-name'),
  hudLocalStage: document.getElementById('hud-local-stage'),
  hudLocalHpFill: document.getElementById('hud-local-hp-fill'),
  hudLocalHpText: document.getElementById('hud-local-hp-text'),
  hudLocalStocks: document.getElementById('hud-local-stocks'),
  hudLocalBuff: document.getElementById('hud-local-buff'),

  hudRemoteName: document.getElementById('hud-remote-name'),
  hudRemoteTag: document.getElementById('hud-remote-tag'),
  hudRemoteStage: document.getElementById('hud-remote-stage'),
  hudRemoteHpFill: document.getElementById('hud-remote-hp-fill'),
  hudRemoteHpText: document.getElementById('hud-remote-hp-text'),
  hudRemoteStocks: document.getElementById('hud-remote-stocks'),

  hudPhase: document.getElementById('hud-phase'),
  hudTimer: document.getElementById('hud-timer'),
  hudStorm: document.getElementById('hud-storm'),
  hudStormText: document.getElementById('hud-storm-text'),
  hudStatusPill: document.getElementById('hud-status-pill'),
  hudMuteBtn: document.getElementById('hud-mute-btn'),
  hudLeaveBtn: document.getElementById('hud-leave-btn'),
  minimap: document.getElementById('minimap'),

  eventBanner: document.getElementById('event-banner'),
  eventBannerText: document.getElementById('event-banner-text'),
  eventBannerSub: document.getElementById('event-banner-sub'),

  xpFill: document.getElementById('xp-fill'),
  xpStageLabel: document.getElementById('xp-stage-label'),
  xpValueLabel: document.getElementById('xp-value-label'),

  abSlots: [1, 2, 3].map((i) => ({
    root: document.getElementById(`ab-slot-${i}`),
    overlay: document.querySelector(`#ab-slot-${i} .ab-cooldown-overlay`),
    icon: document.getElementById(`ab-icon-${i}`),
    name: document.getElementById(`ab-name-${i}`),
    keys: document.getElementById(`ab-keys-${i}`),
    cdText: document.getElementById(`ab-cd-${i}`),
    touchIcon: document.getElementById(`touch-icon-ab${i}`),
    touchRing: document.getElementById(`cd-ring-ab${i}`),
  })),

  // Touch Controls
  joystickBase: document.getElementById('joystick-base'),
  joystickThumb: document.getElementById('joystick-thumb'),
  touchLookZone: document.getElementById('touch-look-zone'),
  btnJump: document.getElementById('btn-jump'),
  btnAb1: document.getElementById('btn-ab1'),
  btnAb2: document.getElementById('btn-ab2'),
  btnAb3: document.getElementById('btn-ab3'),

  // Victory
  victoryKicker: document.getElementById('victory-kicker'),
  victoryTitle: document.getElementById('victory-title'),
  victorySubtitle: document.getElementById('victory-subtitle'),
  victoryStats: document.getElementById('victory-stats'),
  btnRematch: document.getElementById('btn-rematch'),
  btnBackLobby: document.getElementById('btn-back-lobby'),
  victoryStatus: document.getElementById('victory-status'),
};

const state = {
  selectedClass: 'dragon',
  previewStage: 1,
  matchSpeed: 'standard',
  remoteClass: 'primate',
  localNickname: '',
  remoteNickname: '',
  activeMode: 'solo', // 'solo' | 'host' | 'client'
  inMatch: false,
  muted: false,
  lastBannerKey: '',
  bannerHideTimer: 0,
  isTouchDevice:
    (typeof window !== 'undefined' &&
      (('ontouchstart' in window) ||
        (navigator.maxTouchPoints > 0) ||
        window.matchMedia?.('(pointer: coarse)').matches)) ||
    false,
  peerConnected: false,
  mpMode: null, // null | 'host' | 'join'
};

function getEffectiveLocalNickname(classId = state.selectedClass) {
  const custom = (state.localNickname || '').trim();
  return custom || (CLASSES[classId]?.name ?? 'Kaiju');
}

function getEffectiveRemoteNickname(classId = state.remoteClass) {
  const custom = (state.remoteNickname || '').trim();
  return custom || (CLASSES[classId]?.name ?? 'Rival');
}

// ===== Core Systems =====
const input = new InputManager(el.gameContainer);
const net = new NetManager();

// Restore saved nickname from localStorage
try {
  const saved = localStorage.getItem(NICKNAME_STORAGE_KEY);
  if (saved) {
    state.localNickname = saved.trim().slice(0, 16);
    if (el.nicknameInput) el.nicknameInput.value = state.localNickname;
  }
} catch {
  // Ignore storage restrictions
}
net.setNickname?.(state.localNickname);

if (el.nicknameInput) {
  el.nicknameInput.placeholder = CLASSES[state.selectedClass]?.name || 'Class name';
  el.nicknameInput.addEventListener('input', () => {
    const clean = el.nicknameInput.value.slice(0, 16);
    state.localNickname = clean.trim();
    net.setNickname?.(state.localNickname);
    try {
      localStorage.setItem(NICKNAME_STORAGE_KEY, state.localNickname);
    } catch {
      // Ignore storage restrictions
    }
    if (net.isConnected) {
      net.send(NET_PACKETS.HELLO, {
        classId: state.selectedClass,
        matchSpeed: state.matchSpeed,
        nickname: getEffectiveLocalNickname(),
        isHost: net.isHost,
      });
    }
  });
}

if (typeof input.bindTouchControls === 'function') {
  input.bindTouchControls({
    joystickBase: el.joystickBase,
    joystickThumb: el.joystickThumb,
    btnJump: el.btnJump,
    btnAb1: el.btnAb1,
    btnAb2: el.btnAb2,
    btnAb3: el.btnAb3,
    touchLookZone: el.touchLookZone,
  });
}

let engine = null;

function playClick() {
  try {
    engine?.sfx?.unlock?.();
    engine?.sfx?.playClick?.();
  } catch {
    // Ignore audio errors prior to unlock
  }
}

function setLobbyStatus(text, tone = '') {
  el.lobbyStatus.textContent = text;
  el.lobbyStatus.classList.remove('error', 'ok');
  if (tone) el.lobbyStatus.classList.add(tone);
}

function formatTime(sec) {
  const s = Math.max(0, Math.ceil(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function pickRandomRivalClass(localClassId) {
  const choices = CLASS_ORDER.filter((id) => id !== localClassId);
  return choices[Math.floor(Math.random() * choices.length)] || 'primate';
}

function updateTouchVisibility() {
  const showTouch = state.inMatch && state.isTouchDevice;
  el.touchControls.classList.toggle('hidden', !showTouch);
  el.touchControls.setAttribute('aria-hidden', String(!showTouch));
  document.body.classList.toggle('touch-hidden', !showTouch);
}

window.addEventListener(
  'touchstart',
  () => {
    if (!state.isTouchDevice) {
      state.isTouchDevice = true;
      updateTouchVisibility();
    }
  },
  { passive: true, once: true }
);

function updateAccentTheme(classId) {
  const cls = CLASSES[classId] || CLASSES.dragon;
  document.documentElement.style.setProperty('--accent', cls.accent);
  document.documentElement.style.setProperty('--accent-glow', `${cls.accent}73`);
}

function syncMuteUi() {
  const icon = state.muted ? '🔇' : '🔊';
  el.lobbyMuteBtn.textContent = icon;
  el.hudMuteBtn.textContent = icon;
}

function toggleMute() {
  state.muted = !state.muted;
  syncMuteUi();
  engine?.setMuted?.(state.muted);
  playClick();
}

function updateGamepadBadge(connected, name = '') {
  el.gamepadBadge.classList.toggle('pad-on', Boolean(connected));
  el.gamepadBadge.classList.toggle('pad-off', !connected);
  if (connected) {
    const shortName = String(name || 'Gamepad')
      .replace(/\(.*?\)/g, '')
      .trim()
      .slice(0, 18);
    el.gamepadBadgeText.textContent = shortName || 'Pad Connected';
  } else {
    el.gamepadBadgeText.textContent = 'No Pad';
  }
}

if (typeof input.onGamepadChange === 'function') {
  input.onGamepadChange((connected, name) => {
    updateGamepadBadge(connected, name);
  });
}

// ===== Rotating 3D Preview Canvas =====
const preview = {
  renderer: null,
  scene: null,
  camera: null,
  mesh: null,
  accentLight: null,
  rafId: 0,
  running: false,
  lastTime: 0,
  elapsed: 0,
  rotationY: 0.45,
};

function initPreviewScene() {
  if (!el.previewCanvas) return;
  try {
    preview.renderer = new THREE.WebGLRenderer({
      canvas: el.previewCanvas,
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
    });
  } catch (err) {
    console.warn('Preview WebGL init failed:', err);
    return;
  }

  preview.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  preview.renderer.outputColorSpace = THREE.SRGBColorSpace;
  preview.scene = new THREE.Scene();

  preview.camera = new THREE.PerspectiveCamera(40, 1.4, 0.1, 50);
  preview.camera.position.set(0, 2.0, 4.9);
  preview.camera.lookAt(0, 1.0, 0);

  const hemi = new THREE.HemisphereLight(0xd2f0ff, 0x624d78, 1.35);
  preview.scene.add(hemi);

  const key = new THREE.DirectionalLight(0xfff6e0, 2.0);
  key.position.set(3.5, 6, 4.5);
  preview.scene.add(key);

  const rim = new THREE.DirectionalLight(0x88b8ff, 0.85);
  rim.position.set(-4, 3, -3.5);
  preview.scene.add(rim);

  preview.accentLight = new THREE.PointLight(0xff6b35, 2.2, 10);
  preview.accentLight.position.set(0, 0.9, 2.2);
  preview.scene.add(preview.accentLight);

  // Subtle floating cel-shaded pedestal disc
  const pedGeo = new THREE.CylinderGeometry(1.55, 1.75, 0.18, 28);
  const pedMat = new THREE.MeshToonMaterial({
    color: 0x241d4a,
    gradientMap: createToonGradientMap(),
    emissive: 0x201540,
    emissiveIntensity: 0.45,
  });
  const ped = new THREE.Mesh(pedGeo, pedMat);
  ped.position.y = -0.09;
  preview.scene.add(ped);

  resizePreview();
  rebuildPreviewMesh();
  startPreviewLoop();
}

function resizePreview() {
  if (!preview.renderer || !el.previewCanvas) return;
  const rect = el.previewCanvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  preview.renderer.setSize(w, h, false);
  preview.camera.aspect = w / h;
  preview.camera.updateProjectionMatrix();
}

function rebuildPreviewMesh() {
  if (!preview.scene) return;
  if (preview.mesh) {
    preview.scene.remove(preview.mesh);
    preview.mesh = null;
  }

  const cls = CLASSES[state.selectedClass] || CLASSES.dragon;
  if (preview.accentLight) {
    preview.accentLight.color.set(cls.accent);
  }

  try {
    const mesh = createCreatureMesh(state.selectedClass, state.previewStage);
    if (mesh) {
      // Frame the creature cleanly regardless of stage silhouette height
      const box = new THREE.Box3().setFromObject(mesh);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(size.x, size.y, size.z, 1.5);
      const targetScale = state.previewStage === 1 ? 1.0 : state.previewStage === 2 ? 1.08 : 1.15;
      mesh.scale.setScalar(targetScale);

      const scaledY = center.y * targetScale;
      const dist = Math.max(3.6, maxDim * targetScale * 1.95);
      preview.camera.position.set(0, Math.max(1.4, scaledY * 1.05 + 0.7), dist);
      preview.camera.lookAt(0, Math.max(0.6, scaledY * 0.88), 0);

      mesh.rotation.y = preview.rotationY;
      preview.scene.add(mesh);
      preview.mesh = mesh;
    }
  } catch (err) {
    console.warn('Could not build preview creature mesh:', err);
  }
}

function previewTick(now) {
  if (!preview.running) return;
  preview.rafId = requestAnimationFrame(previewTick);
  const dt = preview.lastTime ? Math.min((now - preview.lastTime) / 1000, 0.05) : 0.016;
  preview.lastTime = now;
  preview.elapsed += dt;
  preview.rotationY += dt * 0.65;

  if (preview.mesh) {
    preview.mesh.rotation.y = preview.rotationY;
    try {
      updateCreatureAnimation(
        preview.mesh,
        {
          speed: 0,
          moving: false,
          grounded: true,
          attackTimer: 0,
          attackType: 0,
          hurtTimer: 0,
          dead: false,
          cloaked: false,
          shielding: false,
          rolling: false,
          burrowed: false,
          time: preview.elapsed,
          hpPct: 1,
        },
        dt
      );
    } catch {
      // Safe fallback if model animation expects extra fields
    }
  }

  preview.renderer?.render(preview.scene, preview.camera);
}

function startPreviewLoop() {
  if (preview.running || !preview.renderer || state.inMatch) return;
  preview.running = true;
  preview.lastTime = 0;
  resizePreview();
  preview.rafId = requestAnimationFrame(previewTick);
}

function stopPreviewLoop() {
  preview.running = false;
  if (preview.rafId) {
    cancelAnimationFrame(preview.rafId);
    preview.rafId = 0;
  }
}

// ===== Lobby UI Rendering =====
function renderClassCards() {
  el.classGrid.innerHTML = '';
  for (const classId of CLASS_ORDER) {
    const cls = CLASSES[classId];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `class-card${classId === state.selectedClass ? ' selected' : ''}`;
    btn.dataset.classId = classId;
    btn.style.setProperty('--card-accent', cls.accent);
    btn.innerHTML = `
      <div class="class-card-top">
        <span class="class-card-emoji">${CLASS_EMOJIS[classId] || '✨'}</span>
        <span class="class-card-species">${cls.species}</span>
      </div>
      <div class="class-card-name">${cls.name}</div>
      <div class="class-card-role">${cls.role}</div>
    `;
    btn.addEventListener('click', () => selectClass(classId));
    el.classGrid.appendChild(btn);
  }
}

function updatePreviewInfo() {
  const cls = CLASSES[state.selectedClass] || CLASSES.dragon;
  const stageCfg = STAGE_CONFIG[state.previewStage] || STAGE_CONFIG[1];
  const stageName = cls.stageNames?.[state.previewStage - 1] || cls.name;

  el.previewName.textContent = cls.name;
  el.previewStageName.textContent = `Stage ${state.previewStage} · ${stageCfg.label} — ${stageName}`;
  el.previewRoleBadge.textContent = cls.role;
  el.previewTagline.textContent = cls.tagline;

  el.previewAbilities.innerHTML = cls.abilities
    .map(
      (ab) => `
      <div class="mini-ab" title="${ab.desc}">
        <div class="mini-ab-top">
          <span>${ab.icon}</span>
          <span class="mini-ab-key">${ab.padKey}</span>
        </div>
        <div class="mini-ab-name">${ab.name}</div>
      </div>`
    )
    .join('');

  // Sync HUD & touch ability icons immediately for chosen class
  cls.abilities.forEach((ab, idx) => {
    const slot = el.abSlots[idx];
    if (!slot) return;
    slot.icon.textContent = ab.icon;
    slot.name.textContent = ab.name;
    slot.keys.textContent = `${ab.key} · ${ab.padKey}`;
    slot.touchIcon.textContent = ab.icon;
  });
}

function selectClass(classId) {
  if (!CLASSES[classId]) return;
  playClick();
  state.selectedClass = classId;
  updateAccentTheme(classId);

  for (const card of el.classGrid.querySelectorAll('.class-card')) {
    card.classList.toggle('selected', card.dataset.classId === classId);
  }

  updatePreviewInfo();
  rebuildPreviewMesh();
  if (el.nicknameInput) {
    el.nicknameInput.placeholder = CLASSES[classId]?.name || 'Class name';
  }

  if (net.isConnected) {
    net.send(NET_PACKETS.HELLO, {
      classId: state.selectedClass,
      matchSpeed: state.matchSpeed,
      nickname: getEffectiveLocalNickname(),
      isHost: net.isHost,
    });
  }
}

function selectPreviewStage(stage) {
  playClick();
  state.previewStage = stage;
  for (const pill of el.stagePills) {
    pill.classList.toggle('active', Number(pill.dataset.stage) === stage);
  }
  updatePreviewInfo();
  rebuildPreviewMesh();
}

function selectMatchSpeed(speedId) {
  if (!MATCH_MODES[speedId]) return;
  playClick();
  state.matchSpeed = speedId;
  for (const btn of el.speedBtns) {
    btn.classList.toggle('active', btn.dataset.speed === speedId);
  }
  if (net.isConnected && net.isHost) {
    net.send(NET_PACKETS.HELLO, {
      classId: state.selectedClass,
      matchSpeed: state.matchSpeed,
      nickname: getEffectiveLocalNickname(),
      isHost: true,
    });
  }
}

function showMpDrawer(mode) {
  state.mpMode = mode;
  if (!mode) {
    el.mpPanel.classList.add('hidden');
    el.hostPanel.classList.add('hidden');
    el.joinPanel.classList.add('hidden');
    return;
  }
  el.mpPanel.classList.remove('hidden');
  el.hostPanel.classList.toggle('hidden', mode !== 'host');
  el.joinPanel.classList.toggle('hidden', mode !== 'join');
}

function copyShareUrl(url) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    return navigator.clipboard.writeText(url);
  }
  return new Promise((resolve, reject) => {
    try {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      resolve();
    } catch (err) {
      reject(err);
    }
  });
}

// ===== Match Lifecycle =====
function beginMatch({ mode, isHost, matchSpeed, localClass, remoteClass }) {
  state.activeMode = mode;
  state.matchSpeed = MATCH_MODES[matchSpeed] ? matchSpeed : state.matchSpeed;
  state.selectedClass = CLASSES[localClass] ? localClass : state.selectedClass;
  state.remoteClass = CLASSES[remoteClass] ? remoteClass : pickRandomRivalClass(state.selectedClass);
  state.inMatch = true;
  state.lastBannerKey = '';

  updateAccentTheme(state.selectedClass);
  updatePreviewInfo();

  stopPreviewLoop();
  el.lobbyOverlay.classList.add('hidden');
  el.lobbyOverlay.setAttribute('aria-hidden', 'true');
  el.victoryOverlay.classList.add('hidden');
  el.victoryOverlay.setAttribute('aria-hidden', 'true');
  el.hudOverlay.classList.remove('hidden');
  el.hudOverlay.setAttribute('aria-hidden', 'false');
  el.hudRemoteTag.textContent = mode === 'solo' ? 'BOT' : 'RIVAL';
  el.eventBanner.classList.add('hidden');
  updateTouchVisibility();

  try {
    engine?.sfx?.unlock?.();
  } catch {
    // ignore
  }

  engine?.startMatch({
    mode,
    isHost,
    matchSpeed: state.matchSpeed,
    localClass: state.selectedClass,
    remoteClass: state.remoteClass,
    localNickname: getEffectiveLocalNickname(state.selectedClass),
    remoteNickname:
      mode === 'solo'
        ? CLASSES[state.remoteClass]?.name || 'Bot'
        : getEffectiveRemoteNickname(state.remoteClass),
  });
}

function returnToLobby({ disconnectNet = false } = {}) {
  playClick();
  state.inMatch = false;
  if (disconnectNet) {
    net.disconnect();
    state.peerConnected = false;
    showMpDrawer(null);
    setLobbyStatus('Pick a creature and dive into the island!');
  }

  engine?.returnToLobby?.();
  el.hudOverlay.classList.add('hidden');
  el.hudOverlay.setAttribute('aria-hidden', 'true');
  el.victoryOverlay.classList.add('hidden');
  el.victoryOverlay.setAttribute('aria-hidden', 'true');
  el.eventBanner.classList.add('hidden');
  el.lobbyOverlay.classList.remove('hidden');
  el.lobbyOverlay.setAttribute('aria-hidden', 'false');
  updateTouchVisibility();

  startPreviewLoop();
}

// ===== HUD & Victory Handlers =====
function renderStocks(container, count) {
  const pips = container.querySelectorAll('.stock-pip');
  pips.forEach((pip, idx) => {
    pip.classList.toggle('active', idx < count);
  });
}

function showEventBanner(text, sub = '', color = '#fff') {
  el.eventBannerText.textContent = text;
  el.eventBannerText.style.color = color;
  el.eventBannerSub.textContent = sub || '';
  el.eventBannerSub.classList.toggle('hidden', !sub);
  el.eventBanner.classList.remove('hidden');
  // Re-trigger pop animation
  el.eventBanner.style.animation = 'none';
  void el.eventBanner.offsetWidth;
  el.eventBanner.style.animation = '';
}

function handleHudUpdate(hud) {
  if (!hud || !state.inMatch) return;

  // Local card
  if (hud.local) {
    const loc = hud.local;
    const hpPct = loc.maxHp > 0 ? Math.max(0, Math.min(100, (loc.hp / loc.maxHp) * 100)) : 0;
    const sLabel = STAGE_CONFIG[loc.stage]?.label || `S${loc.stage}`;
    el.hudLocalName.textContent = loc.name || CLASSES[loc.classId]?.name || 'You';
    el.hudLocalStage.textContent = `S${loc.stage} · ${sLabel}`;
    el.hudLocalHpFill.style.width = `${hpPct}%`;
    el.hudLocalHpFill.classList.toggle('low', hpPct < 30);
    el.hudLocalHpText.textContent = `${Math.ceil(Math.max(0, loc.hp))} / ${Math.ceil(loc.maxHp)}`;
    renderStocks(el.hudLocalStocks, loc.stocks ?? 3);

    const hasBuff = Number(loc.buffTimer) > 0;
    el.hudLocalBuff.classList.toggle('hidden', !hasBuff);
    if (hasBuff) {
      el.hudLocalBuff.textContent = `⚡ ${Math.ceil(loc.buffTimer)}s`;
    }

    // XP Bar scaled smoothly across full 0..STAGE_THRESHOLDS[3]
    const totalNeeded = STAGE_THRESHOLDS[3] || 280;
    const overallPct = Math.max(0, Math.min(100, ((loc.xp || 0) / totalNeeded) * 100));
    el.xpFill.style.width = `${overallPct}%`;
    el.xpStageLabel.textContent = `Stage ${loc.stage} · ${loc.stageName || sLabel}`;
    el.xpValueLabel.textContent =
      loc.stage >= 3 ? `MAX KAIJU (${Math.floor(loc.xp || 0)} XP)` : `${Math.floor(loc.xp || 0)} / ${loc.xpNext || totalNeeded} XP`;

    // Abilities & SVG radial cooldown rings
    const cds = loc.cooldowns || [0, 0, 0];
    const maxCds = loc.maxCooldowns || [1, 1, 1];
    const abs = loc.abilities || CLASSES[loc.classId]?.abilities || [];

    for (let i = 0; i < 3; i++) {
      const slot = el.abSlots[i];
      if (!slot) continue;
      const ab = abs[i];
      if (ab) {
        if (slot.icon.textContent !== ab.icon) slot.icon.textContent = ab.icon;
        if (slot.name.textContent !== ab.name) slot.name.textContent = ab.name;
        if (slot.touchIcon.textContent !== ab.icon) slot.touchIcon.textContent = ab.icon;
      }
      const cd = Math.max(0, Number(cds[i]) || 0);
      const maxCd = Math.max(0.01, Number(maxCds[i]) || 1);
      const ratio = Math.min(1, cd / maxCd);
      const ready = cd <= 0.05;

      slot.root.classList.toggle('ready', ready);
      slot.root.classList.toggle('on-cd', !ready);
      slot.overlay.style.height = ready ? '0%' : `${(ratio * 100).toFixed(1)}%`;
      slot.cdText.textContent = ready ? '' : cd.toFixed(1);

      if (slot.touchRing) {
        slot.touchRing.style.strokeDashoffset = (ratio * CD_RING_CIRCUMFERENCE).toFixed(2);
      }
    }
  }

  // Remote card
  if (hud.remote) {
    const rem = hud.remote;
    const hpPct = rem.maxHp > 0 ? Math.max(0, Math.min(100, (rem.hp / rem.maxHp) * 100)) : 0;
    const sLabel = STAGE_CONFIG[rem.stage]?.label || `S${rem.stage}`;
    el.hudRemoteName.textContent = rem.name || CLASSES[rem.classId]?.name || 'Rival';
    el.hudRemoteStage.textContent = `S${rem.stage} · ${sLabel}`;
    el.hudRemoteHpFill.style.width = `${hpPct}%`;
    el.hudRemoteHpText.textContent = `${Math.ceil(Math.max(0, rem.hp))} / ${Math.ceil(rem.maxHp)}`;
    renderStocks(el.hudRemoteStocks, rem.stocks ?? 3);
  }

  // Center timer / phase / storm
  el.hudPhase.textContent = hud.phaseName || `PHASE ${hud.phase || 1}`;
  el.hudPhase.style.color = hud.phaseColor || '#58e37b';
  el.hudTimer.textContent = formatTime(hud.remainingTime ?? 0);

  const stormActive = Boolean(hud.stormActive);
  el.hudStorm.classList.toggle('hidden', !stormActive);
  if (stormActive) {
    el.hudStormText.textContent = `STORM · ${Math.round(hud.stormRadius || 0)}m`;
  }

  // Center Event Banner
  if (hud.banner && hud.banner.text) {
    const key = `${hud.banner.text}|${hud.banner.sub || ''}`;
    if (key !== state.lastBannerKey) {
      state.lastBannerKey = key;
      showEventBanner(hud.banner.text, hud.banner.sub || '', hud.banner.color || '#ffffff');
    }
  } else {
    state.lastBannerKey = '';
    el.eventBanner.classList.add('hidden');
  }

  // Status pill
  const parts = [`${Math.round(hud.fps || 0)} FPS`];
  if (state.activeMode !== 'solo') {
    parts.push(`${Math.round(hud.pingMs ?? net.getPingMs() ?? 0)}ms`);
  }
  if (hud.gamepadConnected) {
    parts.push('PAD');
  }
  el.hudStatusPill.textContent = parts.join(' · ');

  if (typeof hud.isMuted === 'boolean' && hud.isMuted !== state.muted) {
    state.muted = hud.isMuted;
    syncMuteUi();
  }
}

function handleMatchEnd(result = {}) {
  state.inMatch = false;
  updateTouchVisibility();

  const won = Boolean(result.won ?? result.localWon ?? result.winner === 'local');
  const loc = engine?.getLocalPlayer?.() || result.local || {};
  const rem = engine?.getRemotePlayer?.() || result.remote || {};
  const locCls = CLASSES[loc.classId || state.selectedClass] || CLASSES.dragon;
  const remCls = CLASSES[rem.classId || state.remoteClass] || CLASSES.primate;
  const modeLabel = MATCH_MODES[state.matchSpeed]?.label || state.matchSpeed;

  el.victoryKicker.textContent = result.reason || 'KAIJU SHOWDOWN COMPLETE';
  el.victoryTitle.textContent = won ? 'VICTORY!' : 'DEFEAT';
  el.victoryTitle.classList.toggle('defeat', !won);
  el.victorySubtitle.textContent = won
    ? `${locCls.name} conquered the Volcanic Colosseum!`
    : `${remCls.name} claimed the Colosseum crown.`;

  const stageNum = loc.stage || 1;
  const stageCfg = STAGE_CONFIG[stageNum]?.label || 'Cute';
  const remStageNum = rem.stage || 1;
  el.victoryStats.innerHTML = `
    <div class="stat-box">
      <div class="stat-label">Your Stage</div>
      <div class="stat-value">S${stageNum} · ${stageCfg}</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Total XP</div>
      <div class="stat-value">${Math.floor(loc.xp || 0)} XP</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Stocks Left</div>
      <div class="stat-value">${loc.stocks ?? (won ? 1 : 0)} / 3</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Rival / Mode</div>
      <div class="stat-value">S${remStageNum} · ${modeLabel.split(' ')[0]}</div>
    </div>
  `;

  el.victoryStatus.textContent = '';
  el.hudOverlay.classList.add('hidden');
  el.victoryOverlay.classList.remove('hidden');
  el.victoryOverlay.setAttribute('aria-hidden', 'false');
}

// ===== Initialize Game Engine =====
engine = new GameEngine({
  container: el.gameContainer,
  minimapCanvas: el.minimap,
  input,
  net,
  onHudUpdate: handleHudUpdate,
  onEvent: (evt) => {
    if (evt && evt.text) {
      showEventBanner(evt.text, evt.sub || '', evt.color || '#ffffff');
    }
  },
  onMatchEnd: handleMatchEnd,
});

// ===== Wire NetManager Events =====
net.on('status', (msg) => {
  if (!state.inMatch && msg) setLobbyStatus(msg);
});

net.on('error', (err) => {
  const msg = typeof err === 'string' ? err : err?.message || 'Connection error';
  if (!state.inMatch) {
    setLobbyStatus(msg, 'error');
    el.btnHost.disabled = false;
    el.btnJoinConnect.disabled = false;
  } else {
    showEventBanner('CONNECTION ISSUE', msg, '#ff4757');
  }
});

net.on('peer-joined', () => {
  state.peerConnected = true;
  el.hostPeerInfo.textContent = 'Rival connected! Ready to launch.';
  el.btnHostStart.classList.remove('hidden');
  setLobbyStatus('Rival connected! Host can start the match.', 'ok');
  net.send(NET_PACKETS.HELLO, {
    classId: state.selectedClass,
    matchSpeed: state.matchSpeed,
    nickname: getEffectiveLocalNickname(),
    isHost: true,
  });
});

net.on('connected', () => {
  state.peerConnected = true;
  if (net.isHost) {
    el.hostPeerInfo.textContent = 'Rival connected! Ready to launch.';
    el.btnHostStart.classList.remove('hidden');
    setLobbyStatus('Rival connected! Choose your creature & press Start Match.', 'ok');
  } else {
    setLobbyStatus('Connected! Waiting for host to start the match…', 'ok');
    el.btnJoinConnect.disabled = false;
  }
  net.send(NET_PACKETS.HELLO, {
    classId: state.selectedClass,
    matchSpeed: state.matchSpeed,
    nickname: getEffectiveLocalNickname(),
    isHost: net.isHost,
  });
});

net.on('disconnected', () => {
  state.peerConnected = false;
  state.remoteNickname = '';
  el.btnHostStart.classList.add('hidden');
  el.hostPeerInfo.textContent = 'Waiting for rival to connect…';
  if (state.inMatch && state.activeMode !== 'solo') {
    showEventBanner('RIVAL DISCONNECTED', 'Return to lobby or rematch solo', '#ff4757');
  } else {
    setLobbyStatus('Peer disconnected.', 'error');
  }
});

net.on('packet', (type, payload) => {
  if (!payload) return;
  if (type === NET_PACKETS.HELLO) {
    if (typeof payload.nickname === 'string') {
      state.remoteNickname = payload.nickname.trim().slice(0, 16);
    }
    if (payload.classId && CLASSES[payload.classId]) {
      state.remoteClass = payload.classId;
      const clsName = CLASSES[payload.classId].name;
      const displayLabel = state.remoteNickname ? `${state.remoteNickname} (${clsName})` : clsName;
      if (net.isHost) {
        el.hostPeerInfo.textContent = `Rival locked in: ${displayLabel}!`;
      } else {
        setLobbyStatus(`Connected to host (${displayLabel}). Waiting to start…`, 'ok');
      }
    }
    if (!net.isHost && payload.matchSpeed && MATCH_MODES[payload.matchSpeed]) {
      state.matchSpeed = payload.matchSpeed;
      for (const btn of el.speedBtns) {
        btn.classList.toggle('active', btn.dataset.speed === state.matchSpeed);
      }
    }
  } else if (type === NET_PACKETS.START && !net.isHost) {
    const speed = payload.matchSpeed || state.matchSpeed;
    const hostClass = payload.hostClass || state.remoteClass;
    const guestClass = payload.guestClass || state.selectedClass;
    if (typeof payload.hostNickname === 'string') {
      state.remoteNickname = payload.hostNickname.trim().slice(0, 16);
    }
    beginMatch({
      mode: 'online',
      isHost: false,
      matchSpeed: speed,
      localClass: guestClass,
      remoteClass: hostClass,
    });
  } else if (type === NET_PACKETS.REMATCH && !state.inMatch && state.activeMode === 'online') {
    el.victoryStatus.textContent = 'Rematch starting…';
    setTimeout(() => {
      if (!state.inMatch && state.activeMode === 'online') {
        state.inMatch = true;
        state.lastBannerKey = '';
        el.victoryOverlay.classList.add('hidden');
        el.victoryOverlay.setAttribute('aria-hidden', 'true');
        el.lobbyOverlay.classList.add('hidden');
        el.hudOverlay.classList.remove('hidden');
        el.hudOverlay.setAttribute('aria-hidden', 'false');
        updateTouchVisibility();
      }
    }, 360);
  }
});

// ===== Wire Lobby / HUD / Victory Buttons =====
for (const pill of el.stagePills) {
  pill.addEventListener('click', () => selectPreviewStage(Number(pill.dataset.stage) || 1));
}

for (const btn of el.speedBtns) {
  btn.addEventListener('click', () => selectMatchSpeed(btn.dataset.speed));
}

el.lobbyMuteBtn.addEventListener('click', toggleMute);
el.hudMuteBtn.addEventListener('click', toggleMute);
el.hudLeaveBtn.addEventListener('click', () => returnToLobby({ disconnectNet: state.activeMode !== 'solo' }));

el.btnSolo.addEventListener('click', () => {
  playClick();
  const botClass = pickRandomRivalClass(state.selectedClass);
  beginMatch({
    mode: 'solo',
    isHost: true,
    matchSpeed: state.matchSpeed,
    localClass: state.selectedClass,
    remoteClass: botClass,
  });
});

el.btnHost.addEventListener('click', async () => {
  playClick();
  showMpDrawer('host');
  el.btnHost.disabled = true;
  el.btnHostStart.classList.add('hidden');
  el.hostRoomCode.textContent = '----';
  el.hostPeerInfo.textContent = 'Creating room…';
  setLobbyStatus('Opening PeerJS host room…');

  try {
    const { roomCode } = await net.host(generateRoomCode());
    el.hostRoomCode.textContent = roomCode;
    el.hostPeerInfo.textContent = 'Share this code or link and wait for your rival…';
    setLobbyStatus(`Room ${roomCode} is live! Waiting for player 2.`, 'ok');
  } catch (err) {
    const msg = err?.message || 'Could not host room (PeerJS may be blocked/offline).';
    el.hostPeerInfo.textContent = msg;
    setLobbyStatus(msg, 'error');
  } finally {
    el.btnHost.disabled = false;
  }
});

el.btnCopyLink.addEventListener('click', async () => {
  playClick();
  const url = net.getShareUrl();
  try {
    await copyShareUrl(url);
    const orig = el.btnCopyLink.textContent;
    el.btnCopyLink.textContent = 'Copied!';
    setLobbyStatus('Share link copied to clipboard!', 'ok');
    setTimeout(() => {
      el.btnCopyLink.textContent = orig;
    }, 1600);
  } catch {
    setLobbyStatus(`Share URL: ${url}`);
  }
});

el.btnHostStart.addEventListener('click', () => {
  if (!net.isConnected) {
    setLobbyStatus('Wait for a rival to join before starting.', 'error');
    return;
  }
  playClick();
  const payload = {
    matchSpeed: state.matchSpeed,
    hostClass: state.selectedClass,
    guestClass: state.remoteClass,
    hostNickname: getEffectiveLocalNickname(state.selectedClass),
    guestNickname: getEffectiveRemoteNickname(state.remoteClass),
  };
  net.send(NET_PACKETS.START, payload);
  beginMatch({
    mode: 'online',
    isHost: true,
    matchSpeed: state.matchSpeed,
    localClass: state.selectedClass,
    remoteClass: state.remoteClass,
  });
});

el.btnJoinToggle.addEventListener('click', () => {
  playClick();
  showMpDrawer('join');
  el.joinCodeInput.focus();
  setLobbyStatus('Enter your friend’s 4-letter room code.');
});

el.joinCodeInput.addEventListener('input', () => {
  el.joinCodeInput.value = el.joinCodeInput.value
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4);
});

async function attemptJoin() {
  const code = el.joinCodeInput.value
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4);
  if (code.length !== 4) {
    setLobbyStatus('Please enter a 4-letter room code.', 'error');
    el.joinCodeInput.focus();
    return;
  }

  playClick();
  el.btnJoinConnect.disabled = true;
  setLobbyStatus(`Joining room ${code}…`);

  try {
    await net.join(code);
  } catch (err) {
    setLobbyStatus(err?.message || 'Failed to join room.', 'error');
    el.btnJoinConnect.disabled = false;
  }
}

el.btnJoinConnect.addEventListener('click', attemptJoin);
el.joinCodeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    attemptJoin();
  }
});

el.btnMpCancel.addEventListener('click', () => {
  playClick();
  net.disconnect();
  state.peerConnected = false;
  showMpDrawer(null);
  setLobbyStatus('Pick a creature and dive into the island!');
});

el.btnRematch.addEventListener('click', () => {
  playClick();
  if (state.activeMode === 'solo') {
    const botClass = pickRandomRivalClass(state.selectedClass);
    beginMatch({
      mode: 'solo',
      isHost: true,
      matchSpeed: state.matchSpeed,
      localClass: state.selectedClass,
      remoteClass: botClass,
    });
  } else if (net.isConnected) {
    el.victoryStatus.textContent = 'Rematch requested…';
    if (typeof engine?.requestRematch === 'function') {
      engine.requestRematch();
    } else {
      net.send(NET_PACKETS.REMATCH, { classId: state.selectedClass });
    }
    el.victoryOverlay.classList.add('hidden');
    el.hudOverlay.classList.remove('hidden');
    state.inMatch = true;
    updateTouchVisibility();
  } else {
    returnToLobby({ disconnectNet: true });
  }
});

el.btnBackLobby.addEventListener('click', () => {
  returnToLobby({ disconnectNet: false });
});

window.addEventListener('resize', () => {
  if (!state.inMatch) resizePreview();
});

// ===== Debug Helper =====
const debugFn = () => ({
  ...(engine?.getDebugState?.() || {}),
  inMatch: state.inMatch,
  selectedClass: state.selectedClass,
  remoteClass: state.remoteClass,
  matchSpeed: state.matchSpeed,
  previewStage: state.previewStage,
  previewRunning: preview.running,
  isTouchDevice: state.isTouchDevice,
  netMode: net.mode,
  netConnected: net.isConnected,
  roomCode: net.roomCode,
});
debugFn.engine = engine;
debugFn.net = net;
debugFn.input = input;
debugFn.startSolo = (classId = state.selectedClass, speed = state.matchSpeed) => {
  if (CLASSES[classId]) selectClass(classId);
  if (MATCH_MODES[speed]) selectMatchSpeed(speed);
  el.btnSolo.click();
};
debugFn.returnToLobby = () => returnToLobby({ disconnectNet: false });
window.__C2K_DEBUG__ = debugFn;

// ===== Boot =====
renderClassCards();
updateAccentTheme(state.selectedClass);
updatePreviewInfo();
syncMuteUi();
initPreviewScene();

// Auto-detect ?room=CODE invite link
const urlRoom =
  typeof net.getRoomFromUrl === 'function'
    ? net.getRoomFromUrl()
    : new URLSearchParams(window.location.search).get('room')?.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4) || null;

if (urlRoom && urlRoom.length === 4) {
  showMpDrawer('join');
  el.joinCodeInput.value = urlRoom;
  setLobbyStatus(`Invite detected! Room ${urlRoom} ready — pick your creature & tap JOIN.`, 'ok');
}
