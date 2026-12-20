/**
 * NetManager — PeerJS 1.5.5 WebRTC P2P wrapper for "Cuddle to Kaiju 3D".
 * Gracefully handles offline mode, missing PeerJS CDN script, room conflicts,
 * connection timeouts, and RTT ping/pong latency estimation.
 */

import { NET_PACKETS, ROOM_CODE_PREFIX, generateRoomCode } from './config.js';

const PEER_CONFIG = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  },
};

const HOST_TIMEOUT_MS = 15000;
const JOIN_TIMEOUT_MS = 12000;
const PING_INTERVAL_MS = 2000;

function sanitizeRoomCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}

function getPeerConstructor() {
  if (typeof window !== 'undefined' && typeof window.Peer === 'function') {
    return window.Peer;
  }
  return null;
}

function formatPeerError(err, role, code) {
  const type = err && err.type ? String(err.type) : '';
  const msg = err && err.message ? String(err.message) : '';

  switch (type) {
    case 'unavailable-id':
      return `Room code ${code} is already in use. Try another code.`;
    case 'peer-unavailable':
      return `Room ${code} was not found. Check the code and make sure the host is waiting.`;
    case 'network':
    case 'socket-error':
    case 'socket-closed':
      return 'Could not reach the signaling server. Check your internet connection or play Solo.';
    case 'server-error':
      return 'PeerJS signaling server returned an error. Try again shortly or play Solo.';
    case 'browser-incompatible':
      return 'Your browser does not support WebRTC multiplayer.';
    case 'webrtc':
      return 'WebRTC connection failed. Strict NAT or firewall may be blocking peer-to-peer traffic.';
    case 'invalid-id':
      return `Invalid room code (${code}). Use 4 letters (A–Z).`;
    default:
      if (msg) return msg;
      return role === 'host'
        ? 'Failed to host multiplayer room.'
        : 'Failed to join multiplayer room.';
  }
}

export class NetManager {
  constructor() {
    this.isHost = false;
    this.isConnected = false;
    this.roomCode = '';
    this.peerId = '';
    this.mode = 'solo'; // 'solo' | 'host' | 'client'
    this.localNickname = '';
    this.remoteNickname = '';

    this._peer = null;
    this._conn = null;
    this._pingTimer = null;
    this._connectTimer = null;
    this._pingMs = 0;
    this._sessionId = 0;

    this._listeners = {
      connected: new Set(),
      disconnected: new Set(),
      error: new Set(),
      packet: new Set(),
      'peer-joined': new Set(),
      status: new Set(),
    };
  }

  setNickname(name) {
    this.localNickname = typeof name === 'string' ? name.trim().slice(0, 16) : '';
  }

  getLocalNickname(fallback = '') {
    return this.localNickname || fallback;
  }

  getRemoteNickname(fallback = '') {
    return this.remoteNickname || fallback;
  }

  on(event, cb) {
    if (typeof cb !== 'function') return () => {};
    if (!this._listeners[event]) {
      this._listeners[event] = new Set();
    }
    this._listeners[event].add(cb);
    return () => {
      this._listeners[event].delete(cb);
    };
  }

  _emit(event, ...args) {
    const set = this._listeners[event];
    if (!set || set.size === 0) return;
    for (const cb of set) {
      try {
        cb(...args);
      } catch {
        // Keep networking resilient against listener errors
      }
    }
  }

  _clearTimers() {
    if (this._connectTimer !== null) {
      clearTimeout(this._connectTimer);
      this._connectTimer = null;
    }
    if (this._pingTimer !== null) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  _startPingLoop() {
    if (this._pingTimer !== null) {
      clearInterval(this._pingTimer);
    }
    const sendPing = () => {
      if (this._conn && this._conn.open) {
        this.send(NET_PACKETS.PING, { ts: Date.now() });
      }
    };
    sendPing();
    this._pingTimer = setInterval(sendPing, PING_INTERVAL_MS);
  }

  _attachConnection(conn, sessionId, callbacks = {}) {
    this._conn = conn;

    conn.on('open', () => {
      if (sessionId !== this._sessionId) return;
      this._clearTimers();
      this.isConnected = true;
      this._startPingLoop();
      if (this.isHost) {
        this._emit('peer-joined', { peerId: conn.peer, roomCode: this.roomCode });
        this._emit('status', 'Opponent joined!');
      } else {
        this._emit('status', `Connected to room ${this.roomCode}!`);
      }
      this._emit('connected', {
        roomCode: this.roomCode,
        peerId: this.peerId,
        remotePeerId: conn.peer,
        isHost: this.isHost,
      });
      if (typeof callbacks.onOpen === 'function') {
        callbacks.onOpen();
      }
    });

    conn.on('data', (raw) => {
      if (sessionId !== this._sessionId) return;
      if (!raw || typeof raw !== 'object' || typeof raw.t !== 'string') return;

      const type = raw.t;
      const payload = raw.p && typeof raw.p === 'object' ? raw.p : {};

      if (type === NET_PACKETS.PING) {
        const sentTs = Number.isFinite(payload.ts) ? payload.ts : raw.ts;
        this.send(NET_PACKETS.PONG, { ts: sentTs });
        return;
      }

      if (type === NET_PACKETS.PONG) {
        const sentTs = Number.isFinite(payload.ts) ? payload.ts : NaN;
        if (Number.isFinite(sentTs)) {
          const rtt = Math.max(0, Date.now() - sentTs);
          this._pingMs = this._pingMs > 0 ? Math.round(this._pingMs * 0.65 + rtt * 0.35) : Math.round(rtt);
        }
        return;
      }

      if (type === NET_PACKETS.HELLO && typeof payload.nickname === 'string') {
        this.remoteNickname = payload.nickname.trim().slice(0, 16);
      } else if (type === NET_PACKETS.START) {
        const nick = this.isHost ? payload.guestNickname : payload.hostNickname;
        if (typeof nick === 'string') {
          this.remoteNickname = nick.trim().slice(0, 16);
        }
      }

      this._emit('packet', type, payload);
    });

    conn.on('close', () => {
      if (sessionId !== this._sessionId) return;
      if (this._conn !== conn) return;
      this._conn = null;
      if (this._pingTimer !== null) {
        clearInterval(this._pingTimer);
        this._pingTimer = null;
      }
      const wasConnected = this.isConnected;
      this.isConnected = false;
      this._pingMs = 0;
      if (wasConnected) {
        this._emit('status', 'Opponent disconnected.');
        this._emit('disconnected', { reason: 'closed' });
      }
    });

    conn.on('error', (err) => {
      if (sessionId !== this._sessionId) return;
      const readable = formatPeerError(err, this.isHost ? 'host' : 'client', this.roomCode);
      this._emit('error', readable);
      if (typeof callbacks.onError === 'function') {
        callbacks.onError(new Error(readable));
      }
    });
  }

  host(customCode = null) {
    this.disconnect();

    const PeerCtor = getPeerConstructor();
    if (!PeerCtor) {
      const msg = 'Multiplayer unavailable (PeerJS failed to load). You can still play Solo!';
      this._emit('status', msg);
      this._emit('error', msg);
      return Promise.reject(new Error(msg));
    }

    const sanitized = customCode ? sanitizeRoomCode(customCode) : '';
    const code = sanitized.length === 4 ? sanitized : sanitizeRoomCode(generateRoomCode());
    if (code.length !== 4) {
      const msg = 'Could not generate a valid 4-letter room code.';
      this._emit('error', msg);
      return Promise.reject(new Error(msg));
    }

    const sessionId = ++this._sessionId;
    this.mode = 'host';
    this.isHost = true;
    this.isConnected = false;
    this.roomCode = code;
    this.peerId = '';
    this._pingMs = 0;

    this._emit('status', `Creating room ${code}...`);

    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (message) => {
        if (settled || sessionId !== this._sessionId) return;
        settled = true;
        this._clearTimers();
        this._emit('status', message);
        this._emit('error', message);
        this.disconnect();
        reject(new Error(message));
      };

      this._connectTimer = setTimeout(() => {
        fail('Timed out creating room. Check your internet connection or try Solo.');
      }, HOST_TIMEOUT_MS);

      let peer;
      try {
        peer = new PeerCtor(ROOM_CODE_PREFIX + code, PEER_CONFIG);
      } catch (err) {
        fail(formatPeerError(err, 'host', code));
        return;
      }

      this._peer = peer;

      peer.on('open', (id) => {
        if (settled || sessionId !== this._sessionId) return;
        settled = true;
        this._clearTimers();
        this.peerId = id || ROOM_CODE_PREFIX + code;
        this._emit('status', `Room ${code} ready. Waiting for opponent...`);
        resolve({ roomCode: this.roomCode, peerId: this.peerId });
      });

      peer.on('connection', (conn) => {
        if (sessionId !== this._sessionId) {
          try {
            conn.close();
          } catch {
            // Ignore
          }
          return;
        }
        // Only allow 1 active opponent in a 1v1 duel
        if (this._conn && this._conn.open) {
          try {
            conn.close();
          } catch {
            // Ignore
          }
          return;
        }
        this._emit('status', 'Opponent connecting...');
        this._attachConnection(conn, sessionId);
      });

      peer.on('disconnected', () => {
        if (sessionId !== this._sessionId) return;
        if (!this.isConnected) {
          this._emit('status', 'Signaling connection interrupted.');
        }
      });

      peer.on('error', (err) => {
        if (sessionId !== this._sessionId) return;
        const readable = formatPeerError(err, 'host', code);
        if (!settled) {
          fail(readable);
        } else {
          this._emit('error', readable);
          this._emit('status', readable);
        }
      });
    });
  }

  join(rawCode) {
    this.disconnect();

    const PeerCtor = getPeerConstructor();
    if (!PeerCtor) {
      const msg = 'Multiplayer unavailable (PeerJS failed to load). You can still play Solo!';
      this._emit('status', msg);
      this._emit('error', msg);
      return Promise.reject(new Error(msg));
    }

    const code = sanitizeRoomCode(rawCode);
    if (code.length !== 4) {
      const msg = 'Please enter a 4-letter room code.';
      this._emit('status', msg);
      this._emit('error', msg);
      return Promise.reject(new Error(msg));
    }

    const sessionId = ++this._sessionId;
    this.mode = 'client';
    this.isHost = false;
    this.isConnected = false;
    this.roomCode = code;
    this.peerId = '';
    this._pingMs = 0;

    this._emit('status', `Joining room ${code}...`);

    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (message) => {
        if (settled || sessionId !== this._sessionId) return;
        settled = true;
        this._clearTimers();
        this._emit('status', message);
        this._emit('error', message);
        this.disconnect();
        reject(new Error(message));
      };

      this._connectTimer = setTimeout(() => {
        fail(`Timed out connecting to room ${code}. Make sure the host is ready and try again.`);
      }, JOIN_TIMEOUT_MS);

      let peer;
      try {
        peer = new PeerCtor(PEER_CONFIG);
      } catch (err) {
        fail(formatPeerError(err, 'client', code));
        return;
      }

      this._peer = peer;

      peer.on('open', (id) => {
        if (settled || sessionId !== this._sessionId) return;
        this.peerId = id || '';
        let conn;
        try {
          conn = peer.connect(ROOM_CODE_PREFIX + code, { reliable: true });
        } catch (err) {
          fail(formatPeerError(err, 'client', code));
          return;
        }
        this._attachConnection(conn, sessionId, {
          onOpen: () => {
            if (settled || sessionId !== this._sessionId) return;
            settled = true;
            resolve({ roomCode: this.roomCode, peerId: this.peerId });
          },
          onError: (e) => {
            if (!settled) {
              fail(e.message);
            }
          },
        });
      });

      peer.on('error', (err) => {
        if (sessionId !== this._sessionId) return;
        const readable = formatPeerError(err, 'client', code);
        if (!settled) {
          fail(readable);
        } else {
          this._emit('error', readable);
          this._emit('status', readable);
        }
      });
    });
  }

  send(type, payload = {}) {
    if (!this._conn || !this._conn.open) return;
    try {
      this._conn.send({ t: type, p: payload, ts: Date.now() });
    } catch {
      // Safe no-op if channel closes mid-send
    }
  }

  getPingMs() {
    return this._pingMs;
  }

  getShareUrl() {
    if (typeof location === 'undefined') return '';
    const base = `${location.origin}${location.pathname}`;
    return this.roomCode ? `${base}?room=${encodeURIComponent(this.roomCode)}` : base;
  }

  getRoomFromUrl() {
    if (typeof location === 'undefined' || typeof URLSearchParams === 'undefined') {
      return null;
    }
    try {
      const raw = new URLSearchParams(location.search).get('room');
      const code = sanitizeRoomCode(raw || '');
      return code.length === 4 ? code : null;
    } catch {
      return null;
    }
  }

  disconnect() {
    this._sessionId += 1;
    this._clearTimers();

    const wasConnected = this.isConnected;
    const conn = this._conn;
    const peer = this._peer;
    this._conn = null;
    this._peer = null;

    this.isHost = false;
    this.isConnected = false;
    this.roomCode = '';
    this.peerId = '';
    this.mode = 'solo';
    this._pingMs = 0;

    if (conn) {
      try {
        conn.close();
      } catch {
        // Ignore close errors
      }
    }
    if (peer) {
      try {
        peer.destroy();
      } catch {
        // Ignore destroy errors
      }
    }

    if (wasConnected) {
      this._emit('disconnected', { reason: 'local' });
    }
  }
}
