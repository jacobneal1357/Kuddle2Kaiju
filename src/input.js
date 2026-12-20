/**
 * InputManager — Unified Keyboard, Mouse-Drag, Multi-Touch & HTML5 Gamepad input.
 * Standalone ES module with zero external dependencies.
 *
 * Direction convention:
 *   moveX: -1 (left) .. +1 (right)
 *   moveZ: -1 (forward / W / stick up) .. +1 (backward / S / stick down)
 *   camYawDelta: radians rotated this frame (+ right / - left)
 */

const GAMEPAD_DEADZONE = 0.15;
const TOUCH_JOYSTICK_DEADZONE = 0.08;
const TRIGGER_THRESHOLD = 0.4;
const KEY_YAW_SPEED = 2.4; // rad/s for ArrowLeft / ArrowRight
const STICK_YAW_SPEED = 2.6; // rad/s for right stick full deflection
const MOUSE_YAW_SENS = 0.006; // rad/px
const TOUCH_LOOK_SENS = 0.0075; // rad/px

const BLOCKED_ACTIVE_CODES = new Set([
  'Space',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
]);

const UI_INTERACTIVE_SELECTOR =
  'button, input, textarea, select, a, label, [role="button"], [contenteditable="true"]';

function applyRadialDeadzone(rawX, rawY, deadzone) {
  const x = Number.isFinite(rawX) ? rawX : 0;
  const y = Number.isFinite(rawY) ? rawY : 0;
  const mag = Math.hypot(x, y);
  if (mag <= deadzone) {
    return { x: 0, y: 0 };
  }
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  return {
    x: (x / mag) * scaled,
    y: (y / mag) * scaled,
  };
}

function isEditableElement(el) {
  if (!el || typeof el !== 'object') return false;
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}

function isUiClickTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  if (target.closest(UI_INTERACTIVE_SELECTOR)) return true;
  if (target.closest('#lobby-overlay, #victory-overlay, #touch-controls, #hud-overlay')) {
    return true;
  }
  return false;
}

function readPadButton(pad, index, analogThreshold = 0.5) {
  if (!pad || !pad.buttons || index >= pad.buttons.length) return false;
  const btn = pad.buttons[index];
  if (btn == null) return false;
  if (typeof btn === 'number') return btn > analogThreshold;
  if (typeof btn.value === 'number' && btn.value > analogThreshold) return true;
  return Boolean(btn.pressed);
}

function readPadTrigger(pad, index, threshold = TRIGGER_THRESHOLD) {
  if (!pad || !pad.buttons || index >= pad.buttons.length) return false;
  const btn = pad.buttons[index];
  if (btn == null) return false;
  if (typeof btn === 'number') return btn > threshold;
  if (typeof btn.value === 'number') return btn.value > threshold;
  return Boolean(btn.pressed);
}

export class InputManager {
  constructor(containerEl = null) {
    this.containerEl = containerEl || null;
    this.active = false;

    this.gamepadConnected = false;
    this.gamepadName = '';
    this._activePadIndex = null;
    this._notifiedPadConnected = false;
    this._notifiedPadName = '';
    this._gamepadListeners = new Set();

    this._lastSource = 'keyboard';
    this._destroyed = false;

    // Keyboard state
    this._keysHeld = new Set();
    this._kbPending = {
      jump: false,
      ability1: false,
      ability2: false,
      ability3: false,
    };

    // Mouse-drag orbit state
    this._mouseDragging = false;
    this._mouseLastX = 0;
    this._mouseYawDelta = 0;
    this._lastTouchTime = 0;

    // Touch controls state
    this._touchEls = null;
    this._touchCleanup = [];
    this._joyPointerId = null;
    this._joyOriginX = 0;
    this._joyOriginY = 0;
    this._joyMaxRadius = 42;
    this._joyX = 0;
    this._joyZ = 0;

    this._lookPointerId = null;
    this._lookLastX = 0;
    this._touchYawDelta = 0;

    this._touchBtnPointers = {
      jump: new Set(),
      ability1: new Set(),
      ability2: new Set(),
      ability3: new Set(),
    };
    this._touchPending = {
      jump: false,
      ability1: false,
      ability2: false,
      ability3: false,
    };

    // Gamepad edge-detection state
    this._prevPadBtns = {
      jump: false,
      ability1: false,
      ability2: false,
      ability3: false,
    };

    // Bound global listeners for clean destroy()
    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onMouseDown = this._handleMouseDown.bind(this);
    this._onMouseMove = this._handleMouseMove.bind(this);
    this._onMouseUp = this._handleMouseUp.bind(this);
    this._onWindowBlur = this._handleWindowBlur.bind(this);
    this._onTouchTimestamp = () => {
      this._lastTouchTime = Date.now();
    };
    this._onGamepadConnected = this._handleGamepadConnected.bind(this);
    this._onGamepadDisconnected = this._handleGamepadDisconnected.bind(this);

    this._attachCoreListeners();
    // Perform an initial safe poll for any already-connected gamepad
    this._refreshGamepadInfo();
  }

  _attachCoreListeners() {
    if (typeof window === 'undefined') return;

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onWindowBlur);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('touchstart', this._onTouchTimestamp, { passive: true });
    window.addEventListener('gamepadconnected', this._onGamepadConnected);
    window.addEventListener('gamepaddisconnected', this._onGamepadDisconnected);

    if (this.containerEl && typeof this.containerEl.addEventListener === 'function') {
      this.containerEl.addEventListener('mousedown', this._onMouseDown);
    }
  }

  _handleKeyDown(e) {
    if (this._destroyed) return;
    if (isEditableElement(e.target)) return;

    const code = e.code || '';
    const key = typeof e.key === 'string' ? e.key.toLowerCase() : '';

    if (this.active && (BLOCKED_ACTIVE_CODES.has(code) || key === ' ')) {
      e.preventDefault();
    }

    const wasHeld = this._keysHeld.has(code);
    if (code) this._keysHeld.add(code);

    if (!this.active || e.repeat || wasHeld) return;

    if (code === 'Space' || key === ' ') {
      this._kbPending.jump = true;
      this._lastSource = 'keyboard';
    } else if (code === 'KeyQ' || code === 'Digit1' || key === 'q' || key === '1') {
      this._kbPending.ability1 = true;
      this._lastSource = 'keyboard';
    } else if (code === 'KeyE' || code === 'Digit2' || key === 'e' || key === '2') {
      this._kbPending.ability2 = true;
      this._lastSource = 'keyboard';
    } else if (code === 'KeyR' || code === 'Digit3' || key === 'r' || key === '3') {
      this._kbPending.ability3 = true;
      this._lastSource = 'keyboard';
    } else if (
      code === 'KeyW' ||
      code === 'KeyA' ||
      code === 'KeyS' ||
      code === 'KeyD' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      this._lastSource = 'keyboard';
    }
  }

  _handleKeyUp(e) {
    if (e.code) {
      this._keysHeld.delete(e.code);
    }
  }

  _handleMouseDown(e) {
    if (this._destroyed || !this.active) return;
    // Only primary mouse button for drag orbit
    if (e.button !== 0) return;
    // Ignore synthetic mouse events right after a touch gesture
    if (Date.now() - this._lastTouchTime < 500) return;
    if (isUiClickTarget(e.target)) return;

    this._mouseDragging = true;
    this._mouseLastX = e.clientX;
  }

  _handleMouseMove(e) {
    if (!this._mouseDragging || !this.active) return;
    const dx = e.clientX - this._mouseLastX;
    this._mouseLastX = e.clientX;
    if (dx !== 0) {
      this._mouseYawDelta += dx * MOUSE_YAW_SENS;
      this._lastSource = 'keyboard';
    }
  }

  _handleMouseUp() {
    this._mouseDragging = false;
  }

  _handleWindowBlur() {
    this._keysHeld.clear();
    this._mouseDragging = false;
    this._resetTouchActiveState();
  }

  _handleGamepadConnected(e) {
    if (this._destroyed) return;
    const pad = e && e.gamepad;
    if (pad) {
      this._activePadIndex = pad.index;
      this._setGamepadStatus(true, pad.id || 'Gamepad');
      this._syncPrevPadButtons(pad);
    } else {
      this._refreshGamepadInfo();
    }
  }

  _handleGamepadDisconnected(e) {
    if (this._destroyed) return;
    const pad = e && e.gamepad;
    if (pad && pad.index === this._activePadIndex) {
      this._activePadIndex = null;
    }
    this._prevPadBtns.jump = false;
    this._prevPadBtns.ability1 = false;
    this._prevPadBtns.ability2 = false;
    this._prevPadBtns.ability3 = false;
    this._refreshGamepadInfo();
  }

  _getGamepadsSafe() {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    try {
      return navigator.getGamepads();
    } catch {
      return null;
    }
  }

  _getActiveGamepad() {
    const pads = this._getGamepadsSafe();
    if (!pads) return null;

    if (
      this._activePadIndex !== null &&
      this._activePadIndex >= 0 &&
      this._activePadIndex < pads.length
    ) {
      const current = pads[this._activePadIndex];
      if (current && current.connected) {
        return current;
      }
    }

    for (let i = 0; i < pads.length; i += 1) {
      const pad = pads[i];
      if (pad && pad.connected) {
        this._activePadIndex = i;
        return pad;
      }
    }

    this._activePadIndex = null;
    return null;
  }

  _setGamepadStatus(connected, name) {
    const normConnected = Boolean(connected);
    const normName = normConnected ? String(name || 'Gamepad') : '';
    this.gamepadConnected = normConnected;
    this.gamepadName = normName;

    if (
      normConnected !== this._notifiedPadConnected ||
      normName !== this._notifiedPadName
    ) {
      this._notifiedPadConnected = normConnected;
      this._notifiedPadName = normName;
      for (const cb of this._gamepadListeners) {
        try {
          cb(normConnected, normName);
        } catch {
          // Never let a listener break input polling
        }
      }
    }
  }

  _refreshGamepadInfo() {
    const pad = this._getActiveGamepad();
    if (pad) {
      this._setGamepadStatus(true, pad.id || 'Gamepad');
    } else {
      this._setGamepadStatus(false, '');
    }
    return pad;
  }

  _readPadButtonStates(pad) {
    if (!pad) {
      return { jump: false, ability1: false, ability2: false, ability3: false };
    }
    return {
      // A / Cross (0)
      jump: readPadButton(pad, 0),
      // X / Square (2) OR R2 (7 > 0.4)
      ability1: readPadButton(pad, 2) || readPadTrigger(pad, 7, TRIGGER_THRESHOLD),
      // B / Circle (1) OR L1 (4)
      ability2: readPadButton(pad, 1) || readPadButton(pad, 4),
      // Y / Triangle (3) OR R1 (5)
      ability3: readPadButton(pad, 3) || readPadButton(pad, 5),
    };
  }

  _syncPrevPadButtons(pad) {
    const states = this._readPadButtonStates(pad);
    this._prevPadBtns.jump = states.jump;
    this._prevPadBtns.ability1 = states.ability1;
    this._prevPadBtns.ability2 = states.ability2;
    this._prevPadBtns.ability3 = states.ability3;
  }

  onGamepadChange(cb) {
    if (typeof cb !== 'function') return () => {};
    this._gamepadListeners.add(cb);
    return () => {
      this._gamepadListeners.delete(cb);
    };
  }

  rumble(intensity = 0.5, durationMs = 150, weak = intensity * 0.5) {
    try {
      const pad = this._getActiveGamepad();
      const actuator = pad && pad.vibrationActuator;
      if (!actuator || typeof actuator.playEffect !== 'function') return;

      const strongMag = Math.max(0, Math.min(1, Number(intensity) || 0));
      const weakMag = Math.max(0, Math.min(1, Number(weak) || 0));
      const duration = Math.max(10, Math.min(2000, Math.round(Number(durationMs) || 150)));
      if (strongMag === 0 && weakMag === 0) return;

      const maybePromise = actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration,
        weakMagnitude: weakMag,
        strongMagnitude: strongMag,
      });
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {
      // Silent no-op on unsupported browsers or restricted contexts
    }
  }

  bindTouchControls(elements = {}) {
    this._unbindTouchControls();
    if (!elements || typeof elements !== 'object') return;

    const {
      joystickBase = null,
      joystickThumb = null,
      btnJump = null,
      btnAb1 = null,
      btnAb2 = null,
      btnAb3 = null,
      touchLookZone = null,
    } = elements;

    this._touchEls = {
      joystickBase,
      joystickThumb,
      btnJump,
      btnAb1,
      btnAb2,
      btnAb3,
      touchLookZone,
    };

    const add = (el, type, fn, opts) => {
      if (!el || typeof el.addEventListener !== 'function') return;
      el.addEventListener(type, fn, opts);
      this._touchCleanup.push(() => {
        el.removeEventListener(type, fn, opts);
      });
    };

    const disableBrowserGestures = (el) => {
      if (!el || !el.style) return;
      el.style.touchAction = 'none';
      el.style.userSelect = 'none';
      el.style.webkitUserSelect = 'none';
    };

    const usePointerEvents =
      typeof window !== 'undefined' && typeof window.PointerEvent !== 'undefined';

    // Virtual joystick
    if (joystickBase) {
      disableBrowserGestures(joystickBase);
      if (joystickThumb && joystickThumb.style) {
        joystickThumb.style.pointerEvents = 'none';
      }

      const updateThumbVisual = (nx, ny) => {
        if (!joystickThumb || !joystickThumb.style) return;
        const px = nx * this._joyMaxRadius;
        const py = ny * this._joyMaxRadius;
        joystickThumb.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
      };

      const startJoystick = (id, clientX, clientY, target) => {
        if (this._joyPointerId !== null) return;
        this._joyPointerId = id;
        const rect =
          typeof joystickBase.getBoundingClientRect === 'function'
            ? joystickBase.getBoundingClientRect()
            : { left: 0, top: 0, width: 110, height: 110 };
        const hasSize = rect.width > 0 && rect.height > 0;
        this._joyOriginX = hasSize ? rect.left + rect.width * 0.5 : clientX;
        this._joyOriginY = hasSize ? rect.top + rect.height * 0.5 : clientY;
        this._joyMaxRadius = hasSize ? Math.max(24, Math.min(rect.width, rect.height) * 0.4) : 42;
        if (joystickBase.classList) joystickBase.classList.add('pressed');
        if (target && usePointerEvents && typeof target.setPointerCapture === 'function') {
          try {
            target.setPointerCapture(id);
          } catch {
            // Ignore capture errors
          }
        }
        moveJoystick(id, clientX, clientY);
      };

      const moveJoystick = (id, clientX, clientY) => {
        if (id !== this._joyPointerId) return;
        const dx = (clientX - this._joyOriginX) / this._joyMaxRadius;
        const dy = (clientY - this._joyOriginY) / this._joyMaxRadius;
        const clamped = applyRadialDeadzone(dx, dy, TOUCH_JOYSTICK_DEADZONE);
        this._joyX = clamped.x;
        this._joyZ = clamped.y;

        // Visual thumb position stays clamped smoothly to the rim
        const mag = Math.hypot(dx, dy);
        const vx = mag > 1 ? dx / mag : dx;
        const vy = mag > 1 ? dy / mag : dy;
        updateThumbVisual(vx, vy);
        this._lastSource = 'touch';
      };

      const endJoystick = (id) => {
        if (id !== this._joyPointerId) return;
        this._joyPointerId = null;
        this._joyX = 0;
        this._joyZ = 0;
        if (joystickBase.classList) joystickBase.classList.remove('pressed');
        updateThumbVisual(0, 0);
      };

      if (usePointerEvents) {
        add(joystickBase, 'pointerdown', (e) => {
          if (!this.active) return;
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          startJoystick(e.pointerId, e.clientX, e.clientY, joystickBase);
        }, { passive: false });
        add(joystickBase, 'pointermove', (e) => {
          if (e.pointerId !== this._joyPointerId) return;
          e.preventDefault();
          moveJoystick(e.pointerId, e.clientX, e.clientY);
        }, { passive: false });
        add(joystickBase, 'pointerup', (e) => endJoystick(e.pointerId));
        add(joystickBase, 'pointercancel', (e) => endJoystick(e.pointerId));
        add(joystickBase, 'lostpointercapture', (e) => endJoystick(e.pointerId));
      } else {
        add(joystickBase, 'touchstart', (e) => {
          if (!this.active) return;
          e.preventDefault();
          const t = e.changedTouches && e.changedTouches[0];
          if (t) startJoystick(t.identifier, t.clientX, t.clientY, joystickBase);
        }, { passive: false });
        add(joystickBase, 'touchmove', (e) => {
          if (this._joyPointerId === null || !e.changedTouches) return;
          for (let i = 0; i < e.changedTouches.length; i += 1) {
            const t = e.changedTouches[i];
            if (t.identifier === this._joyPointerId) {
              e.preventDefault();
              moveJoystick(t.identifier, t.clientX, t.clientY);
              break;
            }
          }
        }, { passive: false });
        const onTouchEnd = (e) => {
          if (!e.changedTouches) return;
          for (let i = 0; i < e.changedTouches.length; i += 1) {
            endJoystick(e.changedTouches[i].identifier);
          }
        };
        add(joystickBase, 'touchend', onTouchEnd);
        add(joystickBase, 'touchcancel', onTouchEnd);
      }
    }

    // Swipe-to-look camera zone
    if (touchLookZone) {
      disableBrowserGestures(touchLookZone);

      const startLook = (id, clientX) => {
        if (this._lookPointerId !== null) return;
        this._lookPointerId = id;
        this._lookLastX = clientX;
        if (usePointerEvents && typeof touchLookZone.setPointerCapture === 'function') {
          try {
            touchLookZone.setPointerCapture(id);
          } catch {
            // Ignore capture errors
          }
        }
      };

      const moveLook = (id, clientX) => {
        if (id !== this._lookPointerId) return;
        const dx = clientX - this._lookLastX;
        this._lookLastX = clientX;
        if (dx !== 0) {
          this._touchYawDelta += dx * TOUCH_LOOK_SENS;
          this._lastSource = 'touch';
        }
      };

      const endLook = (id) => {
        if (id !== this._lookPointerId) return;
        this._lookPointerId = null;
      };

      if (usePointerEvents) {
        add(touchLookZone, 'pointerdown', (e) => {
          if (!this.active) return;
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          // Do not steal touch from action buttons nested inside look zone
          if (e.target !== touchLookZone && e.target.closest && e.target.closest('button')) return;
          e.preventDefault();
          startLook(e.pointerId, e.clientX);
        }, { passive: false });
        add(touchLookZone, 'pointermove', (e) => {
          if (e.pointerId !== this._lookPointerId) return;
          e.preventDefault();
          moveLook(e.pointerId, e.clientX);
        }, { passive: false });
        add(touchLookZone, 'pointerup', (e) => endLook(e.pointerId));
        add(touchLookZone, 'pointercancel', (e) => endLook(e.pointerId));
        add(touchLookZone, 'lostpointercapture', (e) => endLook(e.pointerId));
      } else {
        add(touchLookZone, 'touchstart', (e) => {
          if (!this.active) return;
          if (e.target !== touchLookZone && e.target.closest && e.target.closest('button')) return;
          const t = e.changedTouches && e.changedTouches[0];
          if (t) {
            e.preventDefault();
            startLook(t.identifier, t.clientX);
          }
        }, { passive: false });
        add(touchLookZone, 'touchmove', (e) => {
          if (this._lookPointerId === null || !e.changedTouches) return;
          for (let i = 0; i < e.changedTouches.length; i += 1) {
            const t = e.changedTouches[i];
            if (t.identifier === this._lookPointerId) {
              e.preventDefault();
              moveLook(t.identifier, t.clientX);
              break;
            }
          }
        }, { passive: false });
        const onTouchEnd = (e) => {
          if (!e.changedTouches) return;
          for (let i = 0; i < e.changedTouches.length; i += 1) {
            endLook(e.changedTouches[i].identifier);
          }
        };
        add(touchLookZone, 'touchend', onTouchEnd);
        add(touchLookZone, 'touchcancel', onTouchEnd);
      }
    }

    // Action buttons (jump, ab1, ab2, ab3)
    const bindBtn = (el, action) => {
      if (!el) return;
      disableBrowserGestures(el);

      const press = (id) => {
        const set = this._touchBtnPointers[action];
        const wasEmpty = set.size === 0;
        set.add(id);
        if (wasEmpty) {
          this._touchPending[action] = true;
          this._lastSource = 'touch';
          if (el.classList) el.classList.add('pressed');
        }
      };

      const release = (id) => {
        const set = this._touchBtnPointers[action];
        if (!set.has(id)) return;
        set.delete(id);
        if (set.size === 0 && el.classList) {
          el.classList.remove('pressed');
        }
      };

      if (usePointerEvents) {
        add(el, 'pointerdown', (e) => {
          if (!this.active) return;
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          if (typeof el.setPointerCapture === 'function') {
            try {
              el.setPointerCapture(e.pointerId);
            } catch {
              // Ignore capture errors
            }
          }
          press(e.pointerId);
        }, { passive: false });
        add(el, 'pointerup', (e) => {
          e.stopPropagation();
          release(e.pointerId);
        });
        add(el, 'pointercancel', (e) => release(e.pointerId));
        add(el, 'lostpointercapture', (e) => release(e.pointerId));
      } else {
        add(el, 'touchstart', (e) => {
          if (!this.active) return;
          e.preventDefault();
          e.stopPropagation();
          if (!e.changedTouches) return;
          for (let i = 0; i < e.changedTouches.length; i += 1) {
            press(e.changedTouches[i].identifier);
          }
        }, { passive: false });
        const onTouchEnd = (e) => {
          e.stopPropagation();
          if (!e.changedTouches) return;
          for (let i = 0; i < e.changedTouches.length; i += 1) {
            release(e.changedTouches[i].identifier);
          }
        };
        add(el, 'touchend', onTouchEnd);
        add(el, 'touchcancel', onTouchEnd);
      }
    };

    bindBtn(btnJump, 'jump');
    bindBtn(btnAb1, 'ability1');
    bindBtn(btnAb2, 'ability2');
    bindBtn(btnAb3, 'ability3');
  }

  _unbindTouchControls() {
    for (let i = 0; i < this._touchCleanup.length; i += 1) {
      try {
        this._touchCleanup[i]();
      } catch {
        // Ignore cleanup errors
      }
    }
    this._touchCleanup.length = 0;
    this._resetTouchActiveState();
    this._touchEls = null;
  }

  _resetTouchActiveState() {
    this._joyPointerId = null;
    this._joyX = 0;
    this._joyZ = 0;
    this._lookPointerId = null;
    this._touchYawDelta = 0;

    if (this._touchEls) {
      if (this._touchEls.joystickBase && this._touchEls.joystickBase.classList) {
        this._touchEls.joystickBase.classList.remove('pressed');
      }
      if (this._touchEls.joystickThumb && this._touchEls.joystickThumb.style) {
        this._touchEls.joystickThumb.style.transform = 'translate3d(0px, 0px, 0)';
      }
      const btnMap = {
        jump: this._touchEls.btnJump,
        ability1: this._touchEls.btnAb1,
        ability2: this._touchEls.btnAb2,
        ability3: this._touchEls.btnAb3,
      };
      for (const action of ['jump', 'ability1', 'ability2', 'ability3']) {
        this._touchBtnPointers[action].clear();
        this._touchPending[action] = false;
        const el = btnMap[action];
        if (el && el.classList) el.classList.remove('pressed');
      }
    } else {
      for (const action of ['jump', 'ability1', 'ability2', 'ability3']) {
        this._touchBtnPointers[action].clear();
        this._touchPending[action] = false;
      }
    }
  }

  setActive(bool) {
    const next = Boolean(bool);
    if (this.active === next) return;
    this.active = next;
    this.reset();
  }

  reset() {
    this._keysHeld.clear();
    this._kbPending.jump = false;
    this._kbPending.ability1 = false;
    this._kbPending.ability2 = false;
    this._kbPending.ability3 = false;

    this._mouseDragging = false;
    this._mouseYawDelta = 0;

    this._resetTouchActiveState();

    // Sync prev pad state so currently-held buttons don't emit phantom edges on start
    const pad = this._getActiveGamepad();
    this._syncPrevPadButtons(pad);
  }

  poll(dt = 0.016) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    const pad = this._refreshGamepadInfo();
    const padBtns = this._readPadButtonStates(pad);

    if (!this.active) {
      // Keep edge detector synced and clear latched deltas while inactive
      this._mouseYawDelta = 0;
      this._touchYawDelta = 0;
      this._kbPending.jump = false;
      this._kbPending.ability1 = false;
      this._kbPending.ability2 = false;
      this._kbPending.ability3 = false;
      this._touchPending.jump = false;
      this._touchPending.ability1 = false;
      this._touchPending.ability2 = false;
      this._touchPending.ability3 = false;
      this._prevPadBtns.jump = padBtns.jump;
      this._prevPadBtns.ability1 = padBtns.ability1;
      this._prevPadBtns.ability2 = padBtns.ability2;
      this._prevPadBtns.ability3 = padBtns.ability3;

      return {
        moveX: 0,
        moveZ: 0,
        camYawDelta: 0,
        jump: false,
        jumpHeld: false,
        ability1: false,
        ability2: false,
        ability3: false,
        ability1Held: false,
        ability2Held: false,
        ability3Held: false,
        source: this._lastSource,
        gamepadConnected: this.gamepadConnected,
        gamepadName: this.gamepadName,
      };
    }

    // 1. Keyboard axes & holds
    const kbMoveX =
      (this._keysHeld.has('KeyD') ? 1 : 0) - (this._keysHeld.has('KeyA') ? 1 : 0);
    const kbMoveZ =
      (this._keysHeld.has('KeyS') ? 1 : 0) - (this._keysHeld.has('KeyW') ? 1 : 0);
    const kbYawDir =
      (this._keysHeld.has('ArrowRight') ? 1 : 0) -
      (this._keysHeld.has('ArrowLeft') ? 1 : 0);

    const kbJumpHeld = this._keysHeld.has('Space');
    const kbAb1Held = this._keysHeld.has('KeyQ') || this._keysHeld.has('Digit1');
    const kbAb2Held = this._keysHeld.has('KeyE') || this._keysHeld.has('Digit2');
    const kbAb3Held = this._keysHeld.has('KeyR') || this._keysHeld.has('Digit3');

    // 2. Gamepad sticks & D-pad fallback
    let padMoveX = 0;
    let padMoveZ = 0;
    let padYaw = 0;
    if (pad && Array.isArray(pad.axes)) {
      const left = applyRadialDeadzone(pad.axes[0] || 0, pad.axes[1] || 0, GAMEPAD_DEADZONE);
      padMoveX = left.x;
      padMoveZ = left.y;

      // D-pad fallback when left stick is idle
      if (padMoveX === 0 && padMoveZ === 0) {
        const dUp = readPadButton(pad, 12);
        const dDown = readPadButton(pad, 13);
        const dLeft = readPadButton(pad, 14);
        const dRight = readPadButton(pad, 15);
        padMoveX = (dRight ? 1 : 0) - (dLeft ? 1 : 0);
        padMoveZ = (dDown ? 1 : 0) - (dUp ? 1 : 0);
      }

      const right = applyRadialDeadzone(pad.axes[2] || 0, pad.axes[3] || 0, GAMEPAD_DEADZONE);
      padYaw = right.x * STICK_YAW_SPEED * safeDt;
    }

    const padJumpEdge = padBtns.jump && !this._prevPadBtns.jump;
    const padAb1Edge = padBtns.ability1 && !this._prevPadBtns.ability1;
    const padAb2Edge = padBtns.ability2 && !this._prevPadBtns.ability2;
    const padAb3Edge = padBtns.ability3 && !this._prevPadBtns.ability3;

    this._prevPadBtns.jump = padBtns.jump;
    this._prevPadBtns.ability1 = padBtns.ability1;
    this._prevPadBtns.ability2 = padBtns.ability2;
    this._prevPadBtns.ability3 = padBtns.ability3;

    // 3. Touch holds
    const touchJumpHeld = this._touchBtnPointers.jump.size > 0;
    const touchAb1Held = this._touchBtnPointers.ability1.size > 0;
    const touchAb2Held = this._touchBtnPointers.ability2.size > 0;
    const touchAb3Held = this._touchBtnPointers.ability3.size > 0;

    // 4. Combine movement vector and clamp magnitude to 1
    let moveX = kbMoveX + this._joyX + padMoveX;
    let moveZ = kbMoveZ + this._joyZ + padMoveZ;
    const moveMag = Math.hypot(moveX, moveZ);
    if (moveMag > 1) {
      moveX /= moveMag;
      moveZ /= moveMag;
    }

    // 5. Combine camera yaw delta and clear accumulated drag deltas
    const camYawDelta =
      kbYawDir * KEY_YAW_SPEED * safeDt +
      padYaw +
      this._mouseYawDelta +
      this._touchYawDelta;
    this._mouseYawDelta = 0;
    this._touchYawDelta = 0;

    // 6. Edge-triggered & held actions
    const jump = this._kbPending.jump || this._touchPending.jump || padJumpEdge;
    const ability1 = this._kbPending.ability1 || this._touchPending.ability1 || padAb1Edge;
    const ability2 = this._kbPending.ability2 || this._touchPending.ability2 || padAb2Edge;
    const ability3 = this._kbPending.ability3 || this._touchPending.ability3 || padAb3Edge;

    this._kbPending.jump = false;
    this._kbPending.ability1 = false;
    this._kbPending.ability2 = false;
    this._kbPending.ability3 = false;
    this._touchPending.jump = false;
    this._touchPending.ability1 = false;
    this._touchPending.ability2 = false;
    this._touchPending.ability3 = false;

    const jumpHeld = kbJumpHeld || touchJumpHeld || padBtns.jump;
    const ability1Held = kbAb1Held || touchAb1Held || padBtns.ability1;
    const ability2Held = kbAb2Held || touchAb2Held || padBtns.ability2;
    const ability3Held = kbAb3Held || touchAb3Held || padBtns.ability3;

    // 7. Track active input source
    const padActive =
      padMoveX !== 0 ||
      padMoveZ !== 0 ||
      padYaw !== 0 ||
      padBtns.jump ||
      padBtns.ability1 ||
      padBtns.ability2 ||
      padBtns.ability3;
    const touchActive =
      this._joyX !== 0 ||
      this._joyZ !== 0 ||
      touchJumpHeld ||
      touchAb1Held ||
      touchAb2Held ||
      touchAb3Held ||
      this._lookPointerId !== null;
    const kbActive =
      kbMoveX !== 0 ||
      kbMoveZ !== 0 ||
      kbYawDir !== 0 ||
      kbJumpHeld ||
      kbAb1Held ||
      kbAb2Held ||
      kbAb3Held;

    if (padActive) {
      this._lastSource = 'gamepad';
    } else if (touchActive) {
      this._lastSource = 'touch';
    } else if (kbActive) {
      this._lastSource = 'keyboard';
    }

    return {
      moveX,
      moveZ,
      camYawDelta,
      jump,
      jumpHeld,
      ability1,
      ability2,
      ability3,
      ability1Held,
      ability2Held,
      ability3Held,
      source: this._lastSource,
      gamepadConnected: this.gamepadConnected,
      gamepadName: this.gamepadName,
    };
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.active = false;
    this._unbindTouchControls();
    this._gamepadListeners.clear();

    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onWindowBlur);
      window.removeEventListener('mousemove', this._onMouseMove);
      window.removeEventListener('mouseup', this._onMouseUp);
      window.removeEventListener('touchstart', this._onTouchTimestamp);
      window.removeEventListener('gamepadconnected', this._onGamepadConnected);
      window.removeEventListener('gamepaddisconnected', this._onGamepadDisconnected);
    }

    if (this.containerEl && typeof this.containerEl.removeEventListener === 'function') {
      this.containerEl.removeEventListener('mousedown', this._onMouseDown);
    }
  }
}
