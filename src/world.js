import * as THREE from 'three';
import {
  ISLAND_RADIUS,
  COLOSSEUM_RADIUS,
  BIOMES,
  FOOD_TYPES,
  CRITTER_TYPES,
  ALPHA_PREY_STATS,
  SHRINE_XP,
  getTerrainHeight,
  getBiomeAt,
} from './config.js';
import {
  createFoodMesh,
  createCritterMesh,
  createAlphaPreyMesh,
  createShrineMesh,
  createToonGradientMap,
} from './models.js';

// Deterministic seeded PRNG so host & guests share identical landmarks
function createRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Lightweight procedural CanvasTexture for swirling lava moat
function createLavaTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#330800';
  ctx.fillRect(0, 0, 256, 256);
  const rng = createRng(4242);
  for (let i = 0; i < 42; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const r = 18 + rng() * 38;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, '#ffe066');
    grad.addColorStop(0.45, '#ff5500');
    grad.addColorStop(1, 'rgba(120, 12, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  return tex;
}

// Lightweight procedural CanvasTexture for the glowing red Energy Storm Ring
function createStormTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  // Vertical gradient: intense bottom & top, semi-clear middle
  const vGrad = ctx.createLinearGradient(0, 0, 0, 256);
  vGrad.addColorStop(0, 'rgba(255, 65, 85, 0.95)');
  vGrad.addColorStop(0.18, 'rgba(255, 35, 65, 0.42)');
  vGrad.addColorStop(0.5, 'rgba(210, 18, 52, 0.24)');
  vGrad.addColorStop(0.82, 'rgba(255, 35, 65, 0.48)');
  vGrad.addColorStop(1, 'rgba(255, 85, 70, 0.95)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 256, 256);

  // Glowing horizontal energy bands
  ctx.strokeStyle = 'rgba(255, 160, 160, 0.6)';
  ctx.lineWidth = 3;
  for (let y = 16; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // Diagonal warning hex/stripes
  ctx.strokeStyle = 'rgba(255, 90, 110, 0.35)';
  ctx.lineWidth = 4;
  for (let i = -256; i < 512; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 256);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 1);
  return tex;
}

// Create tall additive vertical sky beam (for Alpha Prey & Shrines)
function createSkyBeam(color, height = 58, radius = 1.1) {
  const geo = new THREE.CylinderGeometry(radius * 0.65, radius * 1.1, height, 10, 1, true);
  geo.translate(0, height / 2, 0);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  return mesh;
}

// Shared lightweight VFX geometries
const VFX_GEO = {
  particle: new THREE.OctahedronGeometry(1, 0),
  ring: new THREE.TorusGeometry(1, 0.08, 6, 32),
  beamCyl: new THREE.CylinderGeometry(1, 1, 1, 8, 1, true),
  puff: new THREE.IcosahedronGeometry(1, 1),
  pillar: new THREE.CylinderGeometry(1, 1.35, 1, 12, 1, true),
};

export class WorldManager {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.envGroup = new THREE.Group();
    this.landmarksGroup = new THREE.Group();
    this.entityGroup = new THREE.Group();
    this.vfxGroup = new THREE.Group();
    this.root.add(this.envGroup, this.landmarksGroup, this.entityGroup, this.vfxGroup);

    // Public state properties
    this.foods = [];
    this.critters = [];
    this.alphas = [];
    this.shrines = [];
    this.stormRadius = ISLAND_RADIUS;
    this.stormActive = false;

    // Internal animation & VFX lists
    this._particles = [];
    this._shockwaves = [];
    this._beams = [];
    this._hazards = [];
    this._flames = [];
    this._mistPools = [];
    this._crystals = [];

    this._oceanMesh = null;
    this._oceanBaseY = null;
    this._lavaTex = null;
    this._stormTex = null;
    this._stormGroup = null;
    this._stormCylinder = null;
    this._stormTopRim = null;
    this._stormBotRim = null;
    this._volcanoLight = null;
    this._foamRing = null;

    this._nextId = 1;
    this._foodSpawnTimer = 0;
    this._critterSpawnTimer = 0;
    this._alphaSpawnTimer = 0;
    this._shrineSpawnTimer = 0;
    this._built = false;
  }

  getHeightAt(x, z) {
    return getTerrainHeight(x, z);
  }

  getBiomeAt(x, z) {
    return getBiomeAt(x, z);
  }

  build() {
    if (this._built) return;
    this._built = true;

    this._buildLighting();
    this._buildSkyAndFog();
    this._buildOcean();
    this._buildTerrain();
    this._buildColosseum();
    this._buildBiomeLandmarks();
    this._buildStormRing();
  }

  _buildLighting() {
    // Bright sky-blue to warm ground bounce hemisphere light for crisp cartoon lighting
    const hemi = new THREE.HemisphereLight(0xc2ebff, 0x8f7454, 1.25);
    hemi.position.set(0, 90, 0);
    this.envGroup.add(hemi);

    // Crisp angled warm directional sun with soft shadows
    const sun = new THREE.DirectionalLight(0xfff6e0, 1.95);
    sun.position.set(82, 108, 56);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 15;
    sun.shadow.camera.far = 290;
    const d = 122;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    sun.shadow.radius = 2.5;
    this.envGroup.add(sun);

    // Cool sky rim fill for popping silhouettes
    const rim = new THREE.DirectionalLight(0x88b4ff, 0.55);
    rim.position.set(-76, 52, -70);
    this.envGroup.add(rim);

    // Warm pulsing volcanic glow at center Colosseum
    this._volcanoLight = new THREE.PointLight(0xff6b2b, 3.4, 64, 1.3);
    this._volcanoLight.position.set(0, 9.5, 0);
    this.envGroup.add(this._volcanoLight);
  }

  _buildSkyAndFog() {
    this.scene.fog = new THREE.FogExp2(0x8fd0f5, 0.0032);

    // Vibrant gradient sky dome shader
    const skyGeo = new THREE.SphereGeometry(360, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x1b3a78) },
        midColor: { value: new THREE.Color(0x52a8e8) },
        horizonColor: { value: new THREE.Color(0xffd7a3) },
        sunDir: { value: new THREE.Vector3(78, 96, 62).normalize() },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
          col = mix(col, topColor, smoothstep(0.24, 0.88, h));
          float sunDot = max(dot(normalize(vWorldDir), sunDir), 0.0);
          col += vec3(1.0, 0.9, 0.65) * pow(sunDot, 22.0) * 0.45;
          col += vec3(1.0, 0.98, 0.9) * pow(sunDot, 160.0) * 0.8;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    this.envGroup.add(sky);

    // Subtle floating stylized clouds high above island
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
    });
    const rng = createRng(777);
    const puffGeo = new THREE.SphereGeometry(1, 8, 6);
    for (let i = 0; i < 14; i++) {
      const cg = new THREE.Group();
      const angle = (i / 14) * Math.PI * 2 + rng() * 0.35;
      const dist = 70 + rng() * 140;
      cg.position.set(Math.cos(angle) * dist, 42 + rng() * 22, Math.sin(angle) * dist);
      const puffs = 3 + Math.floor(rng() * 3);
      for (let p = 0; p < puffs; p++) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        const s = 4.5 + rng() * 5.0;
        m.scale.set(s * 1.4, s * 0.55, s);
        m.position.set((p - 1) * 5.5, rng() * 1.6, rng() * 3);
        cg.add(m);
      }
      this.envGroup.add(cg);
    }
  }

  _buildOcean() {
    const oceanGeo = new THREE.PlaneGeometry(520, 520, 38, 38);
    oceanGeo.rotateX(-Math.PI / 2);
    const pos = oceanGeo.attributes.position;
    this._oceanBaseY = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      this._oceanBaseY[i] = pos.getY(i);
    }

    const oceanMat = new THREE.MeshToonMaterial({
      color: 0x16a2c4,
      gradientMap: createToonGradientMap(),
      emissive: 0x064861,
      emissiveIntensity: 0.25,
      transparent: true,
      opacity: 0.9,
    });
    this._oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this._oceanMesh.position.y = -1.25;
    this._oceanMesh.receiveShadow = true;
    this.envGroup.add(this._oceanMesh);

    // Gentle white surf foam ring hugging the island coast
    const foamGeo = new THREE.RingGeometry(ISLAND_RADIUS - 16, ISLAND_RADIUS - 9, 48);
    foamGeo.rotateX(-Math.PI / 2);
    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xdff8ff,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this._foamRing = new THREE.Mesh(foamGeo, foamMat);
    this._foamRing.position.y = -1.16;
    this.envGroup.add(this._foamRing);
  }

  _buildTerrain() {
    const size = 240;
    const segs = 92;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    // Palette colors blending smoothly per biome weight
    const colMeadow = new THREE.Color(BIOMES.meadow?.color || '#5cc46a');
    const colMeadowHi = new THREE.Color('#7ee068');
    const colSwamp = new THREE.Color(BIOMES.swamp?.color || '#3b6659');
    const colSwampMoss = new THREE.Color('#28574f');
    const colCrags = new THREE.Color(BIOMES.crags?.color || '#6e6a7c');
    const colCragsOchre = new THREE.Color('#9e8368');
    const colVolcano = new THREE.Color('#28222a');
    const colLavaCrack = new THREE.Color('#ff5511');
    const colSand = new THREE.Color('#e6cf98');
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);

      const r = Math.hypot(x, z);
      const westW = smoothstep(10, -14, x);
      const eastW = 1 - westW;
      const northW = smoothstep(10, -14, z);
      const southW = 1 - northW;
      const cragW = westW * northW;
      const swampW = westW * southW;
      const meadowW = eastW;

      // Subtle organic noise variation
      const n = Math.sin(x * 0.14 + z * 0.11) * 0.5 + 0.5;
      const mCol = colMeadow.clone().lerp(colMeadowHi, n * 0.55);
      const sCol = colSwamp.clone().lerp(colSwampMoss, n * 0.5);
      const rCol = colCrags.clone().lerp(colCragsOchre, smoothstep(2.5, 5.2, y) * 0.65);

      c.setRGB(
        mCol.r * meadowW + sCol.r * swampW + rCol.r * cragW,
        mCol.g * meadowW + sCol.g * swampW + rCol.g * cragW,
        mCol.b * meadowW + sCol.b * swampW + rCol.b * cragW
      );

      // Blend Volcanic Colosseum obsidian basalt + glowing magma cracks
      const volcT = 1 - smoothstep(COLOSSEUM_RADIUS - 2, COLOSSEUM_RADIUS + 14, r);
      if (volcT > 0) {
        const crackNoise = Math.abs(Math.sin(x * 0.35 + Math.sin(z * 0.28) * 1.4));
        const rimGlow = Math.exp(-Math.pow((r - (COLOSSEUM_RADIUS - 1.5)) / 1.8, 2));
        const crackAmt = (crackNoise < 0.08 && r > 8 && r < COLOSSEUM_RADIUS) ? 0.65 : 0;
        const vMix = colVolcano.clone().lerp(colLavaCrack, Math.min(1, crackAmt + rimGlow * 0.72));
        c.lerp(vMix, volcT);
      }

      // Coastal sandy beach gradient
      const sandT = smoothstep(ISLAND_RADIUS - 28, ISLAND_RADIUS - 16, r);
      if (sandT > 0 && volcT < 0.5) {
        c.lerp(colSand, sandT * 0.78);
      }

      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshToonMaterial({
      vertexColors: true,
      gradientMap: createToonGradientMap(),
    });

    const terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    this.envGroup.add(terrain);
  }

  _buildColosseum() {
    this._lavaTex = createLavaTexture();
    const colY = getTerrainHeight(0, 0);

    // Glowing magma moat ring around the colosseum edge
    const moatGeo = new THREE.RingGeometry(COLOSSEUM_RADIUS - 2.6, COLOSSEUM_RADIUS + 0.6, 48);
    moatGeo.rotateX(-Math.PI / 2);
    const moatMat = new THREE.MeshBasicMaterial({
      map: this._lavaTex,
      color: 0xffaa66,
      side: THREE.DoubleSide,
    });
    const moat = new THREE.Mesh(moatGeo, moatMat);
    moat.position.y = colY + 0.08;
    this.landmarksGroup.add(moat);

    // Carved arena center battle sigil ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff6b2b,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const innerRing = new THREE.Mesh(new THREE.RingGeometry(9.2, 10.0, 36).rotateX(-Math.PI / 2), ringMat);
    innerRing.position.y = colY + 0.06;
    this.landmarksGroup.add(innerRing);

    const midRing = new THREE.Mesh(new THREE.RingGeometry(18.5, 19.2, 40).rotateX(-Math.PI / 2), ringMat);
    midRing.position.y = colY + 0.06;
    this.landmarksGroup.add(midRing);

    // 8 imposing obsidian arena pillars with glowing fire braziers
    const toonMap = createToonGradientMap();
    const pillarMat = new THREE.MeshToonMaterial({
      color: 0x2a2335,
      gradientMap: toonMap,
    });
    const capMat = new THREE.MeshToonMaterial({
      color: 0x52404a,
      gradientMap: toonMap,
    });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa62b });
    const innerFlameMat = new THREE.MeshBasicMaterial({ color: 0xfff3a1 });
    const pillarGeo = new THREE.CylinderGeometry(1.15, 1.55, 8.8, 6);
    const capGeo = new THREE.CylinderGeometry(1.9, 1.25, 1.2, 6);
    const flameGeo = new THREE.ConeGeometry(0.95, 2.8, 6);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      // Leave clean open entrances on East/West/North/South diagonals
      const r = COLOSSEUM_RADIUS - 0.8;
      const px = Math.cos(a) * r;
      const pz = Math.sin(a) * r;
      const py = getTerrainHeight(px, pz);

      const g = new THREE.Group();
      g.position.set(px, py - 0.4, pz);

      const p = new THREE.Mesh(pillarGeo, pillarMat);
      p.position.y = 4.4;
      p.castShadow = true;
      p.receiveShadow = true;
      g.add(p);

      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.y = 9.0;
      g.add(cap);

      // Glowing magma band around pillar mid
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(1.36, 0.14, 6, 8).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xff5500 })
      );
      band.position.y = 4.5;
      g.add(band);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.y = 10.6;
      g.add(flame);
      const core = new THREE.Mesh(flameGeo, innerFlameMat);
      core.scale.set(0.55, 0.62, 0.55);
      core.position.y = 10.1;
      g.add(core);
      this._flames.push({ flame, core, phase: i * 1.3 });

      this.landmarksGroup.add(g);
    }
  }

  _buildBiomeLandmarks() {
    const rng = createRng(90210);
    const toonMap = createToonGradientMap();
    const trunkMat = new THREE.MeshToonMaterial({ color: 0x7c4e28, gradientMap: toonMap });
    const meadowLeafA = new THREE.MeshToonMaterial({ color: 0x42cf63, gradientMap: toonMap });
    const meadowLeafB = new THREE.MeshToonMaterial({ color: 0x72eb6c, gradientMap: toonMap });
    const swampTrunk = new THREE.MeshToonMaterial({ color: 0x3b353a, gradientMap: toonMap });
    const swampMoss = new THREE.MeshToonMaterial({ color: 0x327d6e, gradientMap: toonMap });
    const rockMat = new THREE.MeshToonMaterial({ color: 0x6a657b, gradientMap: toonMap });
    const rockOchre = new THREE.MeshToonMaterial({ color: 0xa08164, gradientMap: toonMap });
    const crystalMat = new THREE.MeshToonMaterial({
      color: 0xa57eff,
      gradientMap: toonMap,
      emissive: 0x7c4dff,
      emissiveIntensity: 1.15,
    });
    const shroomCapMat = new THREE.MeshToonMaterial({
      color: 0xff7ad0,
      gradientMap: toonMap,
      emissive: 0xff3ea5,
      emissiveIntensity: 0.65,
    });
    const shroomStemMat = new THREE.MeshToonMaterial({
      color: 0xfff5e4,
      gradientMap: toonMap,
    });
    const lilyPadMat = new THREE.MeshToonMaterial({
      color: 0x42bd76,
      gradientMap: toonMap,
    });
    const poolMat = new THREE.MeshBasicMaterial({
      color: 0x1ee6cf,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });

    const flowerColors = [0xff6b9d, 0xffe066, 0xff9f43, 0xa29bfe];
    const placed = [];

    const canPlace = (x, z, minGap) => {
      const r = Math.hypot(x, z);
      if (r < COLOSSEUM_RADIUS + 9 || r > ISLAND_RADIUS - 22) return false;
      for (const p of placed) {
        if (Math.hypot(x - p.x, z - p.z) < minGap) return false;
      }
      return true;
    };

    // Place ~64 scenic landmarks across the 3 outer biomes
    for (let attempt = 0; attempt < 360 && placed.length < 66; attempt++) {
      const angle = rng() * Math.PI * 2;
      const dist = COLOSSEUM_RADIUS + 10 + rng() * (ISLAND_RADIUS - COLOSSEUM_RADIUS - 33);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (!canPlace(x, z, 8.2)) continue;

      const y = getTerrainHeight(x, z);
      const biome = getBiomeAt(x, z);
      if (biome === 'volcano') continue;
      placed.push({ x, z });

      const g = new THREE.Group();
      g.position.set(x, y - 0.12, z);

      if (biome === 'meadow') {
        const pick = rng();
        if (pick < 0.58) {
          // Stylized puffy Meadow tree
          const h = 4.2 + rng() * 2.8;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.52, h, 7), trunkMat);
          trunk.position.y = h / 2;
          trunk.castShadow = true;
          g.add(trunk);
          const crown = new THREE.Mesh(
            new THREE.DodecahedronGeometry(2.1 + rng() * 0.9, 0),
            rng() < 0.5 ? meadowLeafA : meadowLeafB
          );
          crown.position.y = h + 1.0;
          crown.scale.set(1.05, 0.92, 1.05);
          crown.castShadow = true;
          g.add(crown);
        } else if (pick < 0.82) {
          // Glowing fairy mushroom cluster
          for (let m = 0; m < 3; m++) {
            const mh = 1.1 + rng() * 1.1;
            const mx = (rng() - 0.5) * 1.6;
            const mz = (rng() - 0.5) * 1.6;
            const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, mh, 6), shroomStemMat);
            stem.position.set(mx, mh / 2, mz);
            g.add(stem);
            const cap = new THREE.Mesh(new THREE.ConeGeometry(0.65 + rng() * 0.35, 0.58, 7), shroomCapMat);
            cap.position.set(mx, mh + 0.18, mz);
            g.add(cap);
          }
        } else {
          // Bright meadow flower patch
          for (let f = 0; f < 5; f++) {
            const fc = flowerColors[Math.floor(rng() * flowerColors.length)];
            const fl = new THREE.Mesh(
              new THREE.OctahedronGeometry(0.36, 0),
              new THREE.MeshBasicMaterial({ color: fc })
            );
            fl.position.set((rng() - 0.5) * 2.6, 0.45, (rng() - 0.5) * 2.6);
            g.add(fl);
          }
        }
      } else if (biome === 'swamp') {
        const pick = rng();
        if (pick < 0.55) {
          // Gnarled swamp cypress tree with hanging moss
          const h = 4.6 + rng() * 2.6;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.72, h, 6), swampTrunk);
          trunk.position.y = h / 2;
          trunk.rotation.z = (rng() - 0.5) * 0.24;
          trunk.castShadow = true;
          g.add(trunk);
          const canopy = new THREE.Mesh(new THREE.ConeGeometry(2.6, 2.2, 7), swampMoss);
          canopy.position.set(trunk.rotation.z * -2, h + 0.6, 0);
          canopy.castShadow = true;
          g.add(canopy);
          for (let m = 0; m < 3; m++) {
            const drape = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.8, 0.22), swampMoss);
            const ma = (m / 3) * Math.PI * 2;
            drape.position.set(Math.cos(ma) * 1.5, h - 0.6, Math.sin(ma) * 1.5);
            g.add(drape);
          }
        } else {
          // Glowing swamp mist pool + lily pads
          const pr = 3.2 + rng() * 2.2;
          const pool = new THREE.Mesh(new THREE.CircleGeometry(pr, 16).rotateX(-Math.PI / 2), poolMat);
          pool.position.y = 0.22;
          g.add(pool);
          this._mistPools.push({ mesh: pool, phase: rng() * Math.PI * 2 });
          for (let l = 0; l < 3; l++) {
            const pad = new THREE.Mesh(
              new THREE.CircleGeometry(0.7 + rng() * 0.3, 10).rotateX(-Math.PI / 2),
              lilyPadMat
            );
            pad.position.set((rng() - 0.5) * pr, 0.26, (rng() - 0.5) * pr);
            g.add(pad);
          }
        }
      } else if (biome === 'crags') {
        const pick = rng();
        if (pick < 0.62) {
          // Towering jagged rock spire
          const h = 4.8 + rng() * 6.2;
          const spire = new THREE.Mesh(new THREE.ConeGeometry(1.8 + rng() * 1.4, h, 5), rng() < 0.6 ? rockMat : rockOchre);
          spire.position.y = h / 2 - 0.4;
          spire.rotation.z = (rng() - 0.5) * 0.18;
          spire.castShadow = true;
          spire.receiveShadow = true;
          g.add(spire);
        } else {
          // Glowing thunder crystal cluster
          for (let c = 0; c < 3; c++) {
            const ch = 2.0 + rng() * 2.6;
            const cry = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), crystalMat);
            cry.scale.set(0.65, ch * 0.6, 0.65);
            cry.position.set((rng() - 0.5) * 1.6, ch * 0.5, (rng() - 0.5) * 1.6);
            cry.rotation.z = (rng() - 0.5) * 0.45;
            g.add(cry);
            this._crystals.push({ mesh: cry, phase: rng() * Math.PI * 2 });
          }
        }
      }

      this.landmarksGroup.add(g);
    }
  }

  _buildStormRing() {
    this._stormTex = createStormTexture();
    this._stormGroup = new THREE.Group();
    this._stormGroup.visible = false;

    const wallGeo = new THREE.CylinderGeometry(1, 1, 68, 48, 1, true);
    wallGeo.translate(0, 32, 0);
    const wallMat = new THREE.MeshBasicMaterial({
      map: this._stormTex,
      color: 0xff3b5c,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._stormCylinder = new THREE.Mesh(wallGeo, wallMat);
    this._stormGroup.add(this._stormCylinder);

    const rimMat = new THREE.MeshBasicMaterial({
      color: 0xff5252,
      transparent: true,
      opacity: 0.9,
    });
    this._stormBotRim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 8, 56).rotateX(Math.PI / 2), rimMat);
    this._stormBotRim.position.y = 4.25;
    this._stormGroup.add(this._stormBotRim);

    this._stormTopRim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.055, 8, 56).rotateX(Math.PI / 2), rimMat);
    this._stormTopRim.position.y = 32;
    this._stormGroup.add(this._stormTopRim);

    this.scene.add(this._stormGroup);
  }

  // =========================================================================
  // ENTITY LIFECYCLE
  // =========================================================================
  _clearDynamicEntities() {
    const clearList = (list) => {
      for (const item of list) {
        if (item.mesh && item.mesh.parent) item.mesh.parent.remove(item.mesh);
        if (item.beamMesh && item.beamMesh.parent) item.beamMesh.parent.remove(item.beamMesh);
      }
      list.length = 0;
    };
    clearList(this.foods);
    clearList(this.critters);
    clearList(this.alphas);
    clearList(this.shrines);

    for (const p of this._particles) this.vfxGroup.remove(p.mesh);
    this._particles.length = 0;
    for (const s of this._shockwaves) this.vfxGroup.remove(s.mesh);
    this._shockwaves.length = 0;
    for (const b of this._beams) this.vfxGroup.remove(b.group);
    this._beams.length = 0;
    for (const h of this._hazards) this.vfxGroup.remove(h.group);
    this._hazards.length = 0;
  }

  reset(modeId = 'standard') {
    if (!this._built) this.build();
    this._clearDynamicEntities();

    this.stormRadius = ISLAND_RADIUS;
    this.stormActive = false;
    this.setStorm(ISLAND_RADIUS, false);

    this._foodSpawnTimer = 0;
    this._critterSpawnTimer = 0;
    this._alphaSpawnTimer = 0;
    this._shrineSpawnTimer = 0;

    // Seed abundant Phase 1 food & critters right away
    const initialFoods = modeId === 'turbo' ? 34 : 26;
    const initialCritters = modeId === 'turbo' ? 14 : 10;
    for (let i = 0; i < initialFoods; i++) this._spawnFood();
    for (let i = 0; i < initialCritters; i++) this._spawnCritter();
  }

  setStorm(radius, active) {
    this.stormRadius = Math.max(4, radius ?? ISLAND_RADIUS);
    this.stormActive = Boolean(active);
    if (!this._stormGroup) return;
    this._stormGroup.visible = this.stormActive;
    if (this.stormActive) {
      this._stormCylinder.scale.set(this.stormRadius, 1, this.stormRadius);
      this._stormBotRim.scale.set(this.stormRadius, 1, this.stormRadius);
      this._stormTopRim.scale.set(this.stormRadius, 1, this.stormRadius);
    }
  }

  _randomIslandPoint(minR = 12, maxR = ISLAND_RADIUS - 22) {
    const a = Math.random() * Math.PI * 2;
    const r = minR + Math.random() * (maxR - minR);
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
  }

  _spawnFood(forced = null) {
    const id = forced?.id ?? `f${this._nextId++}`;
    const type = forced?.type ?? (Math.random() < 0.34 ? 'crystal' : 'berry');
    const pt = forced ? { x: forced.x, z: forced.z } : this._randomIslandPoint(14, ISLAND_RADIUS - 20);
    const y = forced?.y ?? getTerrainHeight(pt.x, pt.z);
    const spec = FOOD_TYPES[type] || FOOD_TYPES.berry;
    const mesh = createFoodMesh(type);
    mesh.position.set(pt.x, y, pt.z);
    this.entityGroup.add(mesh);

    const f = {
      id,
      type,
      x: pt.x,
      y,
      z: pt.z,
      xp: spec.xp,
      heal: spec.heal,
      radius: spec.radius,
      mesh,
      bobPhase: Math.random() * Math.PI * 2,
      alive: true,
    };
    this.foods.push(f);
    return f;
  }

  _spawnCritter(forced = null) {
    const id = forced?.id ?? `c${this._nextId++}`;
    const types = ['beetle', 'fish', 'slime'];
    const pt = forced ? { x: forced.x, z: forced.z } : this._randomIslandPoint(18, ISLAND_RADIUS - 24);
    const biome = getBiomeAt(pt.x, pt.z);
    let type = forced?.type;
    if (!type) {
      if (biome === 'swamp') type = Math.random() < 0.65 ? 'slime' : 'fish';
      else if (biome === 'crags') type = Math.random() < 0.6 ? 'beetle' : 'slime';
      else type = types[Math.floor(Math.random() * types.length)];
    }
    const y = forced?.y ?? getTerrainHeight(pt.x, pt.z);
    const spec = CRITTER_TYPES[type] || CRITTER_TYPES.beetle;
    const mesh = createCritterMesh(type);
    mesh.position.set(pt.x, y, pt.z);
    this.entityGroup.add(mesh);

    const c = {
      id,
      type,
      x: pt.x,
      y,
      z: pt.z,
      yaw: Math.random() * Math.PI * 2,
      vx: 0,
      vz: 0,
      hp: forced?.hp ?? spec.hp,
      maxHp: spec.hp,
      xp: spec.xp,
      speed: spec.speed,
      radius: spec.radius,
      mesh,
      wanderTimer: 0.5 + Math.random() * 2.5,
      hurtTimer: 0,
      alive: true,
    };
    this.critters.push(c);
    return c;
  }

  _spawnAlpha(forced = null) {
    const id = forced?.id ?? `a${this._nextId++}`;
    const pt = forced ? { x: forced.x, z: forced.z } : this._randomIslandPoint(COLOSSEUM_RADIUS + 14, ISLAND_RADIUS - 28);
    const y = forced?.y ?? getTerrainHeight(pt.x, pt.z);
    const mesh = createAlphaPreyMesh();
    mesh.position.set(pt.x, y, pt.z);
    this.entityGroup.add(mesh);

    const beamMesh = createSkyBeam(0xff3e7f, 64, 1.45);
    beamMesh.position.set(pt.x, y, pt.z);
    this.entityGroup.add(beamMesh);

    const a = {
      id,
      x: pt.x,
      y,
      z: pt.z,
      yaw: Math.random() * Math.PI * 2,
      hp: forced?.hp ?? ALPHA_PREY_STATS.hp,
      maxHp: ALPHA_PREY_STATS.hp,
      xp: ALPHA_PREY_STATS.xp,
      speed: ALPHA_PREY_STATS.speed,
      radius: ALPHA_PREY_STATS.radius,
      damage: ALPHA_PREY_STATS.damage,
      attackTimer: 0,
      attackCooldown: 0,
      hurtTimer: 0,
      mesh,
      beamMesh,
      alive: true,
    };
    this.alphas.push(a);
    return a;
  }

  _spawnShrine(forced = null) {
    const id = forced?.id ?? `s${this._nextId++}`;
    const pt = forced ? { x: forced.x, z: forced.z } : this._randomIslandPoint(COLOSSEUM_RADIUS + 12, ISLAND_RADIUS - 30);
    const y = forced?.y ?? getTerrainHeight(pt.x, pt.z);
    const mesh = createShrineMesh();
    mesh.position.set(pt.x, y, pt.z);
    this.entityGroup.add(mesh);

    const beamMesh = createSkyBeam(0x45f3ff, 62, 1.25);
    beamMesh.position.set(pt.x, y, pt.z);
    this.entityGroup.add(beamMesh);

    const s = {
      id,
      x: pt.x,
      y,
      z: pt.z,
      xp: SHRINE_XP,
      radius: 2.8,
      mesh,
      beamMesh,
      active: true,
      alive: true,
    };
    this.shrines.push(s);
    return s;
  }

  // =========================================================================
  // MAIN UPDATE LOOP
  // =========================================================================
  update(dt, elapsed, phase = 1, modeCfg = null, players = [], isHost = true) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    const t = elapsed || 0;

    // 1. Animate Ocean Waves & Foam Ring
    if (this._oceanMesh && this._oceanBaseY) {
      const pos = this._oceanMesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vz = pos.getZ(i);
        const wave = Math.sin(vx * 0.05 + t * 1.4) * Math.cos(vz * 0.05 + t * 1.1) * 0.34;
        pos.setY(i, this._oceanBaseY[i] + wave);
      }
      pos.needsUpdate = true;
    }
    if (this._foamRing) {
      const fs = 1 + Math.sin(t * 1.8) * 0.015;
      this._foamRing.scale.set(fs, 1, fs);
    }

    // 2. Animate Lava Moat, Brazier Flames & Volcanic Light
    if (this._lavaTex) {
      this._lavaTex.offset.x = (t * 0.04) % 1;
    }
    if (this._volcanoLight) {
      this._volcanoLight.intensity = 2.9 + Math.sin(t * 5.2) * 0.65;
    }
    for (const f of this._flames) {
      const flick = 0.85 + Math.sin(t * 9.5 + f.phase) * 0.22;
      f.flame.scale.set(1, flick, 1);
      f.core.scale.set(0.55, flick * 0.62, 0.55);
    }
    for (const mp of this._mistPools) {
      mp.mesh.material.opacity = 0.34 + Math.sin(t * 2.1 + mp.phase) * 0.12;
    }
    for (const cr of this._crystals) {
      cr.mesh.material.emissiveIntensity = 1.2 + Math.sin(t * 3.0 + cr.phase) * 0.35;
    }

    // 3. Animate Storm Ring scroll & pulse
    if (this.stormActive && this._stormTex && this._stormCylinder) {
      this._stormTex.offset.x = (t * 0.12) % 1;
      this._stormTex.offset.y = -(t * 0.08) % 1;
      this._stormCylinder.material.opacity = 0.48 + Math.sin(t * 4.5) * 0.14;
    }

    // 4. Host spawning & AI
    if (isHost) {
      const foodCap = modeCfg ? Math.round(28 * (modeCfg.foodRate || 1) * 0.72) : 28;
      const critterCap = modeCfg?.critterCount ?? 18;
      const alphaCap = phase >= 2 ? (modeCfg?.alphaCount ?? 2) : 0;
      const shrineCap = phase >= 2 ? (modeCfg?.shrineCount ?? 2) : 0;
      const foodInterval = phase === 3 ? 4.5 : (modeCfg?.id === 'turbo' ? 1.1 : 2.1);

      this._foodSpawnTimer += safeDt;
      if (this._foodSpawnTimer >= foodInterval && this.foods.length < Math.min(44, foodCap)) {
        this._foodSpawnTimer = 0;
        this._spawnFood();
      }

      this._critterSpawnTimer += safeDt;
      if (this._critterSpawnTimer >= 3.2 && this.critters.length < critterCap && phase < 3) {
        this._critterSpawnTimer = 0;
        this._spawnCritter();
      }

      if (phase === 2) {
        this._alphaSpawnTimer += safeDt;
        if (this.alphas.length < alphaCap && this._alphaSpawnTimer >= 1.5) {
          this._alphaSpawnTimer = 0;
          this._spawnAlpha();
        }
        this._shrineSpawnTimer += safeDt;
        if (this.shrines.length < shrineCap && this._shrineSpawnTimer >= 2.0) {
          this._shrineSpawnTimer = 0;
          this._spawnShrine();
        }
      }
    }

    // 5. Update Foods (bob & spin + prune dead)
    for (let i = this.foods.length - 1; i >= 0; i--) {
      const f = this.foods[i];
      if (!f.alive) {
        if (f.mesh?.parent) f.mesh.parent.remove(f.mesh);
        this.foods.splice(i, 1);
        continue;
      }
      f.mesh.position.set(f.x, f.y + Math.sin(t * 2.8 + f.bobPhase) * 0.16, f.z);
      f.mesh.rotation.y += safeDt * (f.type === 'crystal' ? 1.6 : 0.9);
    }

    // 6. Update Critters (host AI wander/flee + bouncy animation)
    for (let i = this.critters.length - 1; i >= 0; i--) {
      const c = this.critters[i];
      if (!c.alive) {
        if (c.mesh?.parent) c.mesh.parent.remove(c.mesh);
        this.critters.splice(i, 1);
        continue;
      }
      if (isHost) {
        c.wanderTimer -= safeDt;
        let fleeX = 0;
        let fleeZ = 0;
        let fleeing = false;
        for (const pl of players) {
          if (!pl || !pl.alive || pl.cloaked) continue;
          const dx = c.x - pl.x;
          const dz = c.z - pl.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 13 && dist > 0.01) {
            fleeX += dx / dist;
            fleeZ += dz / dist;
            fleeing = true;
          }
        }
        if (fleeing) {
          const fl = Math.hypot(fleeX, fleeZ) || 1;
          c.vx = (fleeX / fl) * c.speed * 1.15;
          c.vz = (fleeZ / fl) * c.speed * 1.15;
          c.yaw = Math.atan2(c.vx, c.vz);
        } else if (c.wanderTimer <= 0) {
          c.wanderTimer = 1.6 + Math.random() * 2.4;
          const a = Math.random() * Math.PI * 2;
          c.vx = Math.sin(a) * c.speed * 0.45;
          c.vz = Math.cos(a) * c.speed * 0.45;
          c.yaw = a;
        }
        c.x += c.vx * safeDt;
        c.z += c.vz * safeDt;
        const r = Math.hypot(c.x, c.z);
        if (r > ISLAND_RADIUS - 18) {
          const k = (ISLAND_RADIUS - 18) / r;
          c.x *= k;
          c.z *= k;
          c.vx = -c.vx;
          c.vz = -c.vz;
        }
        c.y = getTerrainHeight(c.x, c.z);
      }

      const bounce = c.type === 'slime' ? Math.abs(Math.sin(t * 5.2 + i)) * 0.35 : (c.type === 'fish' ? Math.sin(t * 4.5 + i) * 0.25 : 0);
      c.mesh.position.set(c.x, c.y + bounce, c.z);
      c.mesh.rotation.y = c.yaw;
      if (c.mesh.userData?.tail) {
        c.mesh.userData.tail.rotation.y = Math.sin(t * 10 + i) * 0.42;
      }
      if (c.hurtTimer > 0) c.hurtTimer = Math.max(0, c.hurtTimer - safeDt);
    }

    // 7. Update Alpha Prey (tall sky-beam pulse + patrol/chase AI)
    for (let i = this.alphas.length - 1; i >= 0; i--) {
      const a = this.alphas[i];
      if (!a.alive) {
        if (a.mesh?.parent) a.mesh.parent.remove(a.mesh);
        if (a.beamMesh?.parent) a.beamMesh.parent.remove(a.beamMesh);
        this.alphas.splice(i, 1);
        continue;
      }
      if (isHost) {
        let target = null;
        let bestDist = 26;
        for (const pl of players) {
          if (!pl || !pl.alive || pl.cloaked) continue;
          const d = Math.hypot(pl.x - a.x, pl.z - a.z);
          if (d < bestDist) {
            bestDist = d;
            target = pl;
          }
        }
        if (target && bestDist > 2.2) {
          const dx = (target.x - a.x) / bestDist;
          const dz = (target.z - a.z) / bestDist;
          a.x += dx * a.speed * safeDt;
          a.z += dz * a.speed * safeDt;
          a.yaw = Math.atan2(dx, dz);
        } else {
          // Regal slow patrol orbit
          a.yaw += safeDt * 0.35;
          a.x += Math.sin(a.yaw) * a.speed * 0.25 * safeDt;
          a.z += Math.cos(a.yaw) * a.speed * 0.25 * safeDt;
        }
        const rr = Math.hypot(a.x, a.z);
        if (rr > ISLAND_RADIUS - 22) {
          a.x *= (ISLAND_RADIUS - 22) / rr;
          a.z *= (ISLAND_RADIUS - 22) / rr;
        }
        a.y = getTerrainHeight(a.x, a.z);
      }

      a.mesh.position.set(a.x, a.y + Math.abs(Math.sin(t * 2.8 + i)) * 0.14, a.z);
      a.mesh.rotation.y = a.yaw;
      if (a.mesh.userData?.halo) a.mesh.userData.halo.rotation.z = t * 1.4;
      if (a.mesh.userData?.core) a.mesh.userData.core.rotation.y = t * 2.2;
      if (a.beamMesh) {
        a.beamMesh.position.set(a.x, a.y, a.z);
        a.beamMesh.material.opacity = 0.26 + Math.sin(t * 4.0 + i) * 0.09;
      }
      if (a.hurtTimer > 0) a.hurtTimer = Math.max(0, a.hurtTimer - safeDt);
    }

    // 8. Update Mutation Shrines (crystal spin + halo rings + sky beam)
    for (let i = this.shrines.length - 1; i >= 0; i--) {
      const s = this.shrines[i];
      if (!s.active || !s.alive) {
        if (s.mesh?.parent) s.mesh.parent.remove(s.mesh);
        if (s.beamMesh?.parent) s.beamMesh.parent.remove(s.beamMesh);
        this.shrines.splice(i, 1);
        continue;
      }
      if (s.mesh.userData?.crystal) {
        s.mesh.userData.crystal.rotation.y = t * 1.8;
        s.mesh.userData.crystal.position.y = 2.65 + Math.sin(t * 2.5 + i) * 0.24;
      }
      if (s.mesh.userData?.ring1) {
        s.mesh.userData.ring1.rotation.z = t * 1.3;
        s.mesh.userData.ring1.rotation.y = t * 0.7;
      }
      if (s.mesh.userData?.ring2) {
        s.mesh.userData.ring2.rotation.z = -t * 1.6;
        s.mesh.userData.ring2.rotation.x = t * 0.9;
      }
      if (s.beamMesh) {
        s.beamMesh.position.set(s.x, s.y, s.z);
        s.beamMesh.material.opacity = 0.24 + Math.sin(t * 3.6 + i) * 0.08;
      }
    }

    // 9. Update VFX Particles, Shockwaves, Beams & Toxic Clouds
    this._updateVfx(safeDt, t);
  }

  _updateVfx(dt, t) {
    // Particles
    for (let i = this._particles.length - 1; i >= 0; i--) {
      const p = this._particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.vfxGroup.remove(p.mesh);
        p.mesh.material.dispose();
        this._particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += dt * 6;
      p.mesh.rotation.y += dt * 5;
      const frac = p.life / p.maxLife;
      p.mesh.scale.setScalar(p.size * frac);
      p.mesh.material.opacity = frac;
    }

    // Shockwaves
    for (let i = this._shockwaves.length - 1; i >= 0; i--) {
      const s = this._shockwaves[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.vfxGroup.remove(s.mesh);
        s.mesh.material.dispose();
        this._shockwaves.splice(i, 1);
        continue;
      }
      const prog = 1 - s.life / s.maxLife;
      const rad = 0.8 + prog * s.maxRadius;
      s.mesh.scale.set(rad, rad, 1 + (1 - prog) * 1.4);
      s.mesh.material.opacity = (1 - prog) * 0.9;
    }

    // Beams
    for (let i = this._beams.length - 1; i >= 0; i--) {
      const b = this._beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.vfxGroup.remove(b.group);
        b.outerMat.dispose();
        b.coreMat.dispose();
        this._beams.splice(i, 1);
        continue;
      }
      const frac = b.life / b.maxLife;
      b.outerMat.opacity = frac * 0.82;
      b.coreMat.opacity = frac;
      b.group.scale.set(b.baseRadius * (0.45 + frac * 0.55), b.length, b.baseRadius * (0.45 + frac * 0.55));
    }

    // Toxic clouds
    for (let i = this._hazards.length - 1; i >= 0; i--) {
      const h = this._hazards[i];
      h.life -= dt;
      h.tickTimer += dt;
      if (h.life <= 0) {
        this.vfxGroup.remove(h.group);
        h.mat.dispose();
        this._hazards.splice(i, 1);
        continue;
      }
      const fade = Math.min(1, h.life * 1.2);
      h.mat.opacity = 0.36 * fade;
      h.group.rotation.y += dt * 0.45;
      for (let j = 0; j < h.puffs.length; j++) {
        const pf = h.puffs[j];
        pf.position.y = pf.userData.baseY + Math.sin(t * 2.5 + j * 1.4) * 0.45;
      }
    }
  }

  // =========================================================================
  // VFX PUBLIC METHODS
  // =========================================================================
  spawnBurst(x, y, z, color = 0xffd166, count = 16, speed = 12, size = 0.4) {
    const col = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(VFX_GEO.particle, mat);
      mesh.position.set(x, y, z);
      mesh.scale.setScalar(size);
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.75);
      const vy = speed * (0.35 + Math.random() * 0.7);
      this.vfxGroup.add(mesh);
      this._particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy,
        vz: Math.sin(a) * spd,
        gravity: 22,
        size,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
      });
    }
  }

  spawnShockwave(x, y, z, color = 0xffae42, maxRadius = 10, duration = 0.45) {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color),
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(VFX_GEO.ring, mat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, y + 0.35, z);
    mesh.scale.set(0.8, 0.8, 1);
    this.vfxGroup.add(mesh);
    this._shockwaves.push({ mesh, maxRadius, life: duration, maxLife: duration });
  }

  spawnEvolutionFlash(x, y, z, color = 0xffe066) {
    this.spawnBurst(x, y + 1.4, z, color, 28, 16, 0.55);
    this.spawnBurst(x, y + 1.6, z, 0xffffff, 12, 11, 0.42);
    this.spawnShockwave(x, y, z, color, 14, 0.65);
    this.spawnShockwave(x, y + 0.5, z, 0xffffff, 9.5, 0.48);
    // Ascending vertical flash pillar
    const start = new THREE.Vector3(x, y, z);
    const end = new THREE.Vector3(x, y + 28, z);
    this.spawnBeamVfx(start, end, color, 2.2, 0.55);
  }

  spawnBeamVfx(startVec, endVec, color = 0xff6b2b, radius = 0.6, duration = 0.35) {
    const s = new THREE.Vector3(startVec.x, startVec.y, startVec.z);
    const e = new THREE.Vector3(endVec.x, endVec.y, endVec.z);
    const dir = e.clone().sub(s);
    const length = Math.max(0.1, dir.length());
    const mid = s.clone().addScaledVector(dir, 0.5);

    const group = new THREE.Group();
    group.position.copy(mid);
    // Align cylinder's +Y axis along beam direction
    const up = new THREE.Vector3(0, 1, 0);
    group.quaternion.setFromUnitVectors(up, dir.normalize());

    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color),
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const outer = new THREE.Mesh(VFX_GEO.beamCyl, outerMat);
    const core = new THREE.Mesh(VFX_GEO.beamCyl, coreMat);
    core.scale.set(0.45, 1, 0.45);
    group.add(outer, core);
    group.scale.set(radius, length, radius);

    this.vfxGroup.add(group);
    this._beams.push({
      group,
      outerMat,
      coreMat,
      length,
      baseRadius: radius,
      life: duration,
      maxLife: duration,
    });
  }

  spawnToxicCloud(x, y, z, radius = 7, duration = 4.5, ownerId = null) {
    const id = `haz${this._nextId++}`;
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const mat = new THREE.MeshBasicMaterial({
      color: 0x38ef7d,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });

    const puffs = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const dist = i === 0 ? 0 : radius * (0.45 + Math.random() * 0.38);
      const pf = new THREE.Mesh(VFX_GEO.puff, mat);
      const ps = i === 0 ? radius * 0.52 : radius * (0.28 + Math.random() * 0.22);
      pf.scale.set(ps, ps * 0.62, ps);
      const by = 1.0 + Math.random() * 1.4;
      pf.position.set(Math.cos(a) * dist, by, Math.sin(a) * dist);
      pf.userData.baseY = by;
      group.add(pf);
      puffs.push(pf);
    }

    this.vfxGroup.add(group);
    const hazard = {
      id,
      x,
      y,
      z,
      radius,
      life: duration,
      maxLife: duration,
      ownerId,
      tickTimer: 0,
      group,
      mat,
      puffs,
    };
    this._hazards.push(hazard);
    return hazard;
  }

  getHazards() {
    return this._hazards;
  }

  // =========================================================================
  // MULTIPLAYER WORLD SYNC
  // =========================================================================
  getWorldSnapshot() {
    return {
      stormRadius: Math.round(this.stormRadius * 10) / 10,
      stormActive: this.stormActive,
      foods: this.foods.map((f) => [f.id, f.type, Math.round(f.x * 10) / 10, Math.round(f.z * 10) / 10]),
      critters: this.critters.map((c) => [
        c.id,
        c.type,
        Math.round(c.x * 10) / 10,
        Math.round(c.z * 10) / 10,
        Math.round(c.yaw * 100) / 100,
        Math.round(c.hp),
      ]),
      alphas: this.alphas.map((a) => [
        a.id,
        Math.round(a.x * 10) / 10,
        Math.round(a.z * 10) / 10,
        Math.round(a.yaw * 100) / 100,
        Math.round(a.hp),
      ]),
      shrines: this.shrines.map((s) => [s.id, Math.round(s.x * 10) / 10, Math.round(s.z * 10) / 10]),
    };
  }

  applyWorldSnapshot(snap) {
    if (!snap) return;
    if (snap.stormRadius !== undefined || snap.stormActive !== undefined) {
      this.setStorm(snap.stormRadius ?? this.stormRadius, snap.stormActive ?? this.stormActive);
    }

    // Reconcile foods
    if (Array.isArray(snap.foods)) {
      const seen = new Set();
      const map = new Map(this.foods.map((f) => [f.id, f]));
      for (const [id, type, x, z] of snap.foods) {
        seen.add(id);
        const existing = map.get(id);
        if (existing) {
          existing.x = x;
          existing.z = z;
          existing.y = getTerrainHeight(x, z);
        } else {
          this._spawnFood({ id, type, x, z });
        }
      }
      for (let i = this.foods.length - 1; i >= 0; i--) {
        if (!seen.has(this.foods[i].id)) {
          const dead = this.foods[i];
          if (dead.mesh?.parent) dead.mesh.parent.remove(dead.mesh);
          this.foods.splice(i, 1);
        }
      }
    }

    // Reconcile critters
    if (Array.isArray(snap.critters)) {
      const seen = new Set();
      const map = new Map(this.critters.map((c) => [c.id, c]));
      for (const [id, type, x, z, yaw, hp] of snap.critters) {
        seen.add(id);
        const existing = map.get(id);
        if (existing) {
          existing.x += (x - existing.x) * 0.45;
          existing.z += (z - existing.z) * 0.45;
          existing.y = getTerrainHeight(existing.x, existing.z);
          existing.yaw = yaw;
          existing.hp = hp;
        } else {
          this._spawnCritter({ id, type, x, z, hp });
        }
      }
      for (let i = this.critters.length - 1; i >= 0; i--) {
        if (!seen.has(this.critters[i].id)) {
          const dead = this.critters[i];
          if (dead.mesh?.parent) dead.mesh.parent.remove(dead.mesh);
          this.critters.splice(i, 1);
        }
      }
    }

    // Reconcile alphas
    if (Array.isArray(snap.alphas)) {
      const seen = new Set();
      const map = new Map(this.alphas.map((a) => [a.id, a]));
      for (const [id, x, z, yaw, hp] of snap.alphas) {
        seen.add(id);
        const existing = map.get(id);
        if (existing) {
          existing.x += (x - existing.x) * 0.45;
          existing.z += (z - existing.z) * 0.45;
          existing.y = getTerrainHeight(existing.x, existing.z);
          existing.yaw = yaw;
          existing.hp = hp;
        } else {
          this._spawnAlpha({ id, x, z, hp });
        }
      }
      for (let i = this.alphas.length - 1; i >= 0; i--) {
        if (!seen.has(this.alphas[i].id)) {
          const dead = this.alphas[i];
          if (dead.mesh?.parent) dead.mesh.parent.remove(dead.mesh);
          if (dead.beamMesh?.parent) dead.beamMesh.parent.remove(dead.beamMesh);
          this.alphas.splice(i, 1);
        }
      }
    }

    // Reconcile shrines
    if (Array.isArray(snap.shrines)) {
      const seen = new Set();
      const map = new Map(this.shrines.map((s) => [s.id, s]));
      for (const [id, x, z] of snap.shrines) {
        seen.add(id);
        if (!map.has(id)) {
          this._spawnShrine({ id, x, z });
        }
      }
      for (let i = this.shrines.length - 1; i >= 0; i--) {
        if (!seen.has(this.shrines[i].id)) {
          const dead = this.shrines[i];
          if (dead.mesh?.parent) dead.mesh.parent.remove(dead.mesh);
          if (dead.beamMesh?.parent) dead.beamMesh.parent.remove(dead.beamMesh);
          this.shrines.splice(i, 1);
        }
      }
    }
  }

  dispose() {
    this._clearDynamicEntities();
    if (this._lavaTex) this._lavaTex.dispose();
    if (this._stormTex) this._stormTex.dispose();
    if (this._stormGroup && this._stormGroup.parent) {
      this._stormGroup.parent.remove(this._stormGroup);
    }
    if (this.root && this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }
}
