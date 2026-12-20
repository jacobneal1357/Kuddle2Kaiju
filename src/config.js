export const ISLAND_RADIUS = 110;
export const COLOSSEUM_RADIUS = 28;
export const SHOWDOWN_STOCKS = 3;

export const CLASS_ORDER = ['dragon', 'frog', 'primate', 'pangolin'];

export const CLASSES = {
  dragon: {
    id: 'dragon',
    name: 'Spire-Back',
    species: 'Bearded Dragon',
    role: 'Tank Destroyer',
    stageNames: ['Pebble Beardie', 'Spine-Crest Drake', 'Pyroclast Titan'],
    tagline: 'Shreds armor and melts rivals from the volcanic rim.',
    accent: '#ff6b35',
    colors: {
      primary: '#e0642b',
      secondary: '#6b2714',
      belly: '#f5cb7f',
      glow: '#ffae42',
      eye: '#ffe66d',
    },
    baseStats: {
      hp: 130,
      speed: 14.0,
      damage: 20,
      radius: 1.25,
      jumpVel: 14.5,
    },
    abilities: [
      {
        id: 'crunch',
        key: 'Q / 1',
        padKey: 'X',
        name: 'Armor-Shred Crunch',
        icon: '🦷',
        cooldown: 2.2,
        desc: 'Heavy jaw snap that strips rival armor and deals bonus damage.',
        damage: 28,
        range: 5.5,
        duration: 0.4,
        effect: 'armor_shred',
      },
      {
        id: 'beam',
        key: 'E / 2',
        padKey: 'B',
        name: 'Molten Throat-Beam',
        icon: '🔥',
        cooldown: 6.5,
        desc: 'Superheated solar breath scorching everything in a fiery cone.',
        damage: 42,
        range: 20.0,
        duration: 0.85,
        effect: 'burn_beam',
      },
      {
        id: 'slam',
        key: 'R / 3',
        padKey: 'Y',
        name: 'Spiky Pancake Slam',
        icon: '💥',
        cooldown: 8.5,
        desc: 'Inflate wide and slam down, knocking foes back with thorny shockwaves.',
        damage: 34,
        range: 9.0,
        duration: 0.65,
        effect: 'knockback_aoe',
      },
    ],
  },
  frog: {
    id: 'frog',
    name: 'Gloom-Hopper',
    species: 'Frog',
    role: 'Wraith',
    stageNames: ['Dewdrop Tad', 'Bog Phantom', 'Abyssal Croak-Lord'],
    tagline: 'Blinks through shadows and snatches prey out of thin air.',
    accent: '#7c5cff',
    colors: {
      primary: '#4f3cc9',
      secondary: '#1d1647',
      belly: '#9fffe0',
      glow: '#a78bfa',
      eye: '#5effc7',
    },
    baseStats: {
      hp: 100,
      speed: 16.2,
      damage: 18,
      radius: 1.05,
      jumpVel: 18.0,
    },
    abilities: [
      {
        id: 'blink',
        key: 'Q / 1',
        padKey: 'X',
        name: 'Shadow-Blink',
        icon: '⚡',
        cooldown: 3.4,
        desc: 'Phase-dash forward in a spectral burst, damaging enemies passed through.',
        damage: 20,
        range: 14.0,
        duration: 0.25,
        effect: 'blink_dash',
      },
      {
        id: 'tongue',
        key: 'E / 2',
        padKey: 'B',
        name: 'Spectral Tongue-Snatch',
        icon: '👅',
        cooldown: 5.5,
        desc: 'Lash a ghostly tongue to yank prey, food, or rivals straight to you.',
        damage: 26,
        range: 18.0,
        duration: 0.45,
        effect: 'pull_snatch',
      },
      {
        id: 'cloak',
        key: 'R / 3',
        padKey: 'Y',
        name: 'Venom Mist Cloak',
        icon: '🌫️',
        cooldown: 10.0,
        desc: 'Turn translucent in toxic fog, gaining speed and poisoning nearby foes.',
        damage: 18,
        range: 7.5,
        duration: 3.2,
        effect: 'stealth_poison',
      },
    ],
  },
  primate: {
    id: 'primate',
    name: 'Rumble-Ape',
    species: 'Primate',
    role: 'Berserker Grappler',
    stageNames: ['Fuzzy Knuckles', 'Crag Crusher', 'Thunder-King Kong'],
    tagline: 'Relentless brawler with flying boulders and crater slams.',
    accent: '#ff4757',
    colors: {
      primary: '#734a39',
      secondary: '#2f1c18',
      belly: '#d6a682',
      glow: '#ff5e6c',
      eye: '#ffd166',
    },
    baseStats: {
      hp: 140,
      speed: 14.8,
      damage: 22,
      radius: 1.3,
      jumpVel: 16.0,
    },
    abilities: [
      {
        id: 'flurry',
        key: 'Q / 1',
        padKey: 'X',
        name: 'Thunder-Fist Combo',
        icon: '👊',
        cooldown: 2.0,
        desc: 'Triple-strike punch barrage that builds rage and pushes enemies back.',
        damage: 32,
        range: 5.8,
        duration: 0.55,
        effect: 'multi_hit',
      },
      {
        id: 'boulder',
        key: 'E / 2',
        padKey: 'B',
        name: 'Boulder Hurl',
        icon: '🪨',
        cooldown: 6.0,
        desc: 'Rip up a jagged stone chunk and lob it for explosive impact damage.',
        damage: 38,
        range: 28.0,
        duration: 0.5,
        effect: 'projectile_rock',
      },
      {
        id: 'seismic',
        key: 'R / 3',
        padKey: 'Y',
        name: 'Seismic Leap-Slam',
        icon: '🌋',
        cooldown: 9.0,
        desc: 'Vault skyward and crater the earth, stunning foes inside the ring.',
        damage: 40,
        range: 10.5,
        duration: 0.8,
        effect: 'leap_stun',
      },
    ],
  },
  pangolin: {
    id: 'pangolin',
    name: 'Razor-Roll',
    species: 'Pangolin',
    role: 'Kinetic Juggernaut',
    stageNames: ['Pinecone Pup', 'Blade-Armored Roller', 'Siege-Scale Colossus'],
    tagline: 'Unstoppable armored wheel built for momentum and ambush.',
    accent: '#00d2d3',
    colors: {
      primary: '#2c8c99',
      secondary: '#123c45',
      belly: '#e6d5a9',
      glow: '#38f9ff',
      eye: '#fff2a6',
    },
    baseStats: {
      hp: 150,
      speed: 14.2,
      damage: 19,
      radius: 1.25,
      jumpVel: 14.0,
    },
    abilities: [
      {
        id: 'roll',
        key: 'Q / 1',
        padKey: 'X',
        name: 'Wrecking-Ball Roll',
        icon: '🌀',
        cooldown: 4.0,
        desc: 'Curl into a saw-blade sphere and rocket forward, bowling foes aside.',
        damage: 30,
        range: 16.0,
        duration: 1.15,
        effect: 'charge_roll',
      },
      {
        id: 'shield',
        key: 'E / 2',
        padKey: 'B',
        name: 'Scale-Shield Deflect',
        icon: '🛡️',
        cooldown: 7.5,
        desc: 'Lock razor scales to block 70% damage and reflect hits back at attackers.',
        damage: 18,
        range: 5.5,
        duration: 2.5,
        effect: 'reflect_shield',
      },
      {
        id: 'burrow',
        key: 'R / 3',
        padKey: 'Y',
        name: 'Burrow Ambush',
        icon: '⛏️',
        cooldown: 9.5,
        desc: 'Tunnel beneath the ground, then erupt underneath targets to launch them.',
        damage: 36,
        range: 15.0,
        duration: 1.4,
        effect: 'burrow_launch',
      },
    ],
  },
};

export const STAGE_THRESHOLDS = {
  1: 0,
  2: 200,
  3: 560,
};

export const STAGE_CONFIG = {
  1: { scale: 1.0, hpMult: 1.0, dmgMult: 1.0, speedMult: 1.05, label: 'Cute' },
  2: { scale: 1.8, hpMult: 2.0, dmgMult: 1.75, speedMult: 1.0, label: 'Juvenile' },
  3: { scale: 3.0, hpMult: 3.6, dmgMult: 2.8, speedMult: 0.95, label: 'Kaiju' },
};

export const MATCH_MODES = {
  standard: {
    id: 'standard',
    label: 'Standard (18 min)',
    duration: 1080,
    phase1End: 378,
    phase2End: 756,
    xpMult: 1.0,
    foodRate: 1.0,
    critterCount: 18,
    alphaCount: 2,
    shrineCount: 2,
  },
  turbo: {
    id: 'turbo',
    label: 'Turbo (5 min)',
    duration: 300,
    phase1End: 105,
    phase2End: 210,
    xpMult: 1.8,
    foodRate: 2.0,
    critterCount: 22,
    alphaCount: 3,
    shrineCount: 3,
  },
};

export const PHASE_INFO = {
  1: { name: 'Feeding Frenzy', short: 'PHASE 1: FEEDING FRENZY', color: '#58e37b' },
  2: { name: 'Apex Hunt', short: 'PHASE 2: APEX HUNT', color: '#f5b942' },
  3: { name: 'Kaiju Showdown', short: 'PHASE 3: KAIJU SHOWDOWN', color: '#ff4757' },
};

export const BIOMES = {
  meadow: { name: 'Sunlit Meadow', color: '#5cc46a', tint: '#8cf58f' },
  swamp: { name: 'Gloom Swamp', color: '#3b6659', tint: '#6fd9b8' },
  crags: { name: 'Thunder Crags', color: '#6e6a7c', tint: '#b8a8d8' },
  volcano: { name: 'Volcanic Colosseum', color: '#4a2c2f', tint: '#ff7043' },
};

export const FOOD_TYPES = {
  berry: { xp: 18, heal: 12, color: '#ff52d9', radius: 0.9 },
  crystal: { xp: 30, heal: 6, color: '#45e6ff', radius: 1.0 },
};

export const CRITTER_TYPES = {
  beetle: { xp: 38, hp: 30, speed: 6, radius: 1.1 },
  fish: { xp: 34, hp: 25, speed: 7, radius: 1.0 },
  slime: { xp: 42, hp: 35, speed: 4.5, radius: 1.15 },
};

export const ALPHA_PREY_STATS = {
  xp: 130,
  hp: 220,
  speed: 7.5,
  radius: 2.8,
  damage: 22,
};

export const SHRINE_XP = 95;
export const SHRINE_HEAL_PCT = 0.45;
export const SHRINE_BUFF_DURATION = 15;

export const NET_PACKETS = {
  HELLO: 'hello',
  READY: 'ready',
  START: 'start',
  STATE: 'state',
  ACTION: 'action',
  WORLD: 'world',
  DAMAGE: 'damage',
  PICKUP: 'pickup',
  REMATCH: 'rematch',
  PING: 'ping',
  PONG: 'pong',
};

export const ROOM_CODE_PREFIX = 'kaiju-';

export function generateRoomCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += letters[Math.floor(Math.random() * letters.length)];
  }
  return code;
}

export function getStageFromXp(xp = 0) {
  if (xp >= STAGE_THRESHOLDS[3]) return 3;
  if (xp >= STAGE_THRESHOLDS[2]) return 2;
  return 1;
}

export function getStageProgress(xp = 0) {
  const safeXp = Math.max(0, Number(xp) || 0);
  const stage = getStageFromXp(safeXp);
  if (stage === 1) {
    const start = STAGE_THRESHOLDS[1];
    const next = STAGE_THRESHOLDS[2];
    return {
      stage,
      pct: Math.min(100, Math.max(0, ((safeXp - start) / (next - start)) * 100)),
      current: safeXp,
      next,
    };
  }
  if (stage === 2) {
    const start = STAGE_THRESHOLDS[2];
    const next = STAGE_THRESHOLDS[3];
    return {
      stage,
      pct: Math.min(100, Math.max(0, ((safeXp - start) / (next - start)) * 100)),
      current: safeXp,
      next,
    };
  }
  return {
    stage: 3,
    pct: 100,
    current: safeXp,
    next: STAGE_THRESHOLDS[3],
  };
}

export function getBiomeAt(x, z) {
  const r = Math.hypot(x, z);
  if (r < COLOSSEUM_RADIUS + 4) return 'volcano';
  if (x < 0 && z < 0) return 'crags';
  if (x < 0 && z >= 0) return 'swamp';
  return 'meadow';
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function getTerrainHeight(x, z) {
  const r = Math.hypot(x, z);
  const colosseumY = 4.0;

  if (r <= COLOSSEUM_RADIUS) {
    return colosseumY;
  }

  const westWeight = smoothstep(10, -14, x);
  const eastWeight = 1 - westWeight;
  const northWeight = smoothstep(10, -14, z);
  const southWeight = 1 - northWeight;

  const cragWeight = westWeight * northWeight;
  const swampWeight = westWeight * southWeight;
  const meadowWeight = eastWeight;

  const meadowH =
    1.15 +
    Math.sin(x * 0.055) * Math.cos(z * 0.06) * 0.85 +
    Math.sin((x + z) * 0.11) * 0.3;

  const swampH =
    -0.35 +
    Math.sin(x * 0.08 + 1.2) * Math.cos(z * 0.075 - 0.5) * 0.45 +
    Math.sin(x * 0.16) * Math.sin(z * 0.14) * 0.18;

  const cragH =
    2.6 +
    Math.sin(x * 0.075 - 0.4) * Math.cos(z * 0.08 + 0.9) * 1.9 +
    Math.abs(Math.sin((x - z) * 0.065)) * 1.45 +
    Math.sin(x * 0.19 + z * 0.13) * 0.45;

  const biomeY = meadowH * meadowWeight + swampH * swampWeight + cragH * cragWeight;

  const rampT = smoothstep(COLOSSEUM_RADIUS, 44, r);
  let y = colosseumY * (1 - rampT) + biomeY * rampT;

  const coastStart = ISLAND_RADIUS - 34; // 76
  const coastEnd = ISLAND_RADIUS - 6;    // 104
  if (r > coastStart) {
    const seaT = smoothstep(coastStart, coastEnd, r);
    y = y * (1 - seaT) + -2.8 * seaT;
  }

  return y;
}
