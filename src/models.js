import * as THREE from 'three';
import { CLASSES } from './config.js';

// --- Shared Geometry Cache (lightweight reusable primitives) ---
const GEO = {
  sphere8: new THREE.SphereGeometry(1, 10, 8),
  sphere12: new THREE.SphereGeometry(1, 14, 12),
  sphere16: new THREE.SphereGeometry(1, 18, 14),
  cone6: new THREE.ConeGeometry(1, 1, 6),
  cone8: new THREE.ConeGeometry(1, 1, 8),
  cyl6: new THREE.CylinderGeometry(1, 1, 1, 6),
  cyl8: new THREE.CylinderGeometry(1, 1, 1, 8),
  cylTaper: new THREE.CylinderGeometry(0.65, 1, 1, 8),
  box: new THREE.BoxGeometry(1, 1, 1),
  octa: new THREE.OctahedronGeometry(1, 0),
  dodeca: new THREE.DodecahedronGeometry(1, 0),
  torusThin: new THREE.TorusGeometry(1, 0.08, 6, 20),
  torusMid: new THREE.TorusGeometry(1, 0.13, 8, 22),
  disc: new THREE.CircleGeometry(1, 12),
};

// --- Shared Procedural 4-Band Toon Gradient Map (zero external textures) ---
let _toonGradientMap = null;

export function createToonGradientMap() {
  if (_toonGradientMap) return _toonGradientMap;
  const bands = new Uint8Array([
    82, 82, 82, 255,
    144, 144, 144, 255,
    206, 206, 206, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(bands, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  _toonGradientMap = tex;
  return tex;
}

// Shared toon outline materials (lightweight BackSide silhouette)
const _outlineMatCache = new Map();
function getOutlineMaterial(color = 0x161224, opacity = 1) {
  const key = `${color}|${opacity}`;
  let mat = _outlineMatCache.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.BackSide,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
    });
    mat.userData = { isOutline: true };
    _outlineMatCache.set(key, mat);
  }
  return mat;
}

// Shared material helper (cel-shaded MeshToonMaterial)
function makeMat(color, opts = {}) {
  const {
    emissive = 0x000000,
    emissiveIntensity = 0,
    transparent = false,
    opacity = 1,
    side = THREE.FrontSide,
  } = opts;
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: createToonGradientMap(),
    emissive,
    emissiveIntensity,
    transparent,
    opacity,
    side,
  });
}

function makeGlowMat(color, intensity = 1.4, opts = {}) {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: createToonGradientMap(),
    emissive: color,
    emissiveIntensity: intensity,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
  });
}

function mkMesh(geometry, material, castShadow = true, receiveShadow = true) {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  return m;
}

function trackGlow(glowMeshes, mesh, baseIntensity) {
  const mat = mesh.material;
  const base = baseIntensity !== undefined ? baseIntensity : (mat.emissiveIntensity || 1.0);
  glowMeshes.push({ mesh, mat, base });
  return mesh;
}

// Create adorable Stage 1 glossy eye with dual white sparkles
function createCuteEye(radius = 0.16, irisColor = 0x161626, blush = true) {
  const g = new THREE.Group();
  const sclera = mkMesh(GEO.sphere12, makeMat(0xffffff, { roughness: 0.12, metalness: 0.02 }), false, false);
  sclera.scale.set(radius, radius * 1.08, radius * 0.72);
  g.add(sclera);

  const pupil = mkMesh(GEO.sphere12, makeMat(irisColor, { roughness: 0.08, metalness: 0.1 }), false, false);
  pupil.scale.set(radius * 0.76, radius * 0.84, radius * 0.56);
  pupil.position.set(0, -radius * 0.03, radius * 0.34);
  g.add(pupil);

  const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const hi1 = new THREE.Mesh(GEO.sphere8, highlightMat);
  hi1.scale.setScalar(radius * 0.28);
  hi1.position.set(radius * 0.24, radius * 0.3, radius * 0.74);
  g.add(hi1);

  const hi2 = new THREE.Mesh(GEO.sphere8, highlightMat);
  hi2.scale.setScalar(radius * 0.14);
  hi2.position.set(-radius * 0.2, -radius * 0.2, radius * 0.72);
  g.add(hi2);

  if (blush) {
    const blushMat = new THREE.MeshBasicMaterial({
      color: 0xff7da8,
      transparent: true,
      opacity: 0.58,
    });
    const cheek = new THREE.Mesh(GEO.disc, blushMat);
    cheek.scale.set(radius * 0.72, radius * 0.44, 1);
    cheek.position.set(0, -radius * 1.05, radius * 0.48);
    g.add(cheek);
  }
  return g;
}

// Create fierce Stage 2/3 glowing eye with optional slit pupil and brow ridge
function createFierceEye(radius, glowColor, glowMeshes, opts = {}) {
  const { slit = false, browColor = 0x1c1c24, browTilt = 0.35 } = opts;
  const g = new THREE.Group();
  const eyeMat = makeGlowMat(glowColor, 2.0, { roughness: 0.15 });
  const orb = mkMesh(GEO.sphere8, eyeMat, false, false);
  orb.scale.set(radius * 1.1, radius * 0.82, radius * 0.7);
  g.add(orb);
  trackGlow(glowMeshes, orb, 2.0);

  if (slit) {
    const pMat = new THREE.MeshBasicMaterial({ color: 0x050a14 });
    const pupil = new THREE.Mesh(GEO.sphere8, pMat);
    pupil.scale.set(radius * 0.24, radius * 0.72, radius * 0.45);
    pupil.position.set(0, 0, radius * 0.46);
    g.add(pupil);
  }

  if (browColor !== null) {
    const brow = mkMesh(GEO.box, makeMat(browColor, { roughness: 0.65, flatShading: true }));
    brow.scale.set(radius * 2.5, radius * 0.45, radius * 1.1);
    brow.position.set(0, radius * 0.72, radius * 0.25);
    brow.rotation.z = browTilt;
    g.add(brow);
  }
  return g;
}

// Build a crisp circular sawblade geometry once and reuse it
let _sawbladeGeo = null;
function getSawbladeGeo() {
  if (_sawbladeGeo) return _sawbladeGeo;
  const shape = new THREE.Shape();
  const teeth = 14;
  const innerR = 0.72;
  const outerR = 1.0;
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const a1 = a0 + (0.28 / teeth) * Math.PI * 2;
    const a2 = a0 + (0.62 / teeth) * Math.PI * 2;
    const p0x = Math.cos(a0) * innerR;
    const p0y = Math.sin(a0) * innerR;
    const p1x = Math.cos(a1) * outerR;
    const p1y = Math.sin(a1) * outerR;
    const p2x = Math.cos(a2) * innerR;
    const p2y = Math.sin(a2) * innerR;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);
    shape.lineTo(p1x, p1y);
    shape.lineTo(p2x, p2y);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.26, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  _sawbladeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 1,
    curveSegments: 8,
  });
  _sawbladeGeo.center();
  // Rotate so blade rolls in YZ plane (facing +Z forward, flat sides left/right)
  _sawbladeGeo.rotateY(Math.PI / 2);
  return _sawbladeGeo;
}

function createSawblade(radius, bladeMat, hubMat, glowMat, glowMeshes) {
  const g = new THREE.Group();
  const blade = mkMesh(getSawbladeGeo(), bladeMat);
  blade.scale.set(1, radius, radius);
  g.add(blade);

  const hub = mkMesh(GEO.cyl8, hubMat);
  hub.rotation.z = Math.PI / 2;
  hub.scale.set(radius * 0.34, 0.24, radius * 0.34);
  g.add(hub);

  const ring = mkMesh(GEO.torusThin, glowMat, false, false);
  ring.rotation.y = Math.PI / 2;
  ring.scale.setScalar(radius * 0.48);
  g.add(ring);
  trackGlow(glowMeshes, ring, 1.8);
  return g;
}

function createPartsContainer() {
  return {
    body: new THREE.Group(),
    head: new THREE.Group(),
    jaw: null,
    leftArm: new THREE.Group(),
    rightArm: new THREE.Group(),
    leftLeg: new THREE.Group(),
    rightLeg: new THREE.Group(),
    tail: new THREE.Group(),
    dorsal: new THREE.Group(),
    glowMeshes: [],
    sawblades: [],
    wisps: [],
    ballGroup: null,
    originalParts: [],
  };
}

function finalizeCreature(group, classId, stage, parts, addBaseShadow = false) {
  // Attach standard animated sub-groups to root (avoid duplicating if already attached)
  const coreGroups = [
    parts.body,
    parts.head,
    parts.leftArm,
    parts.rightArm,
    parts.leftLeg,
    parts.rightLeg,
    parts.tail,
    parts.dorsal,
  ];
  for (const cg of coreGroups) {
    if (cg && cg.parent !== group) {
      group.add(cg);
    }
  }

  parts.originalParts = coreGroups.filter(Boolean);
  if (parts.ballGroup) {
    parts.ballGroup.visible = false;
    if (parts.ballGroup.parent !== group) group.add(parts.ballGroup);
  }

  // Save base transforms for smooth procedural animation offsets
  const saveBase = (obj) => {
    if (!obj) return;
    obj.userData.basePos = obj.position.clone();
    obj.userData.baseRot = obj.rotation.clone();
    obj.userData.baseScale = obj.scale.clone();
  };
  for (const obj of [...coreGroups, parts.jaw, parts.ballGroup]) {
    saveBase(obj);
  }
  for (const w of parts.wisps) {
    saveBase(w);
  }

  // Add subtle dark cartoon outlines to primary body/head/limb meshes
  const outlineTargets = [
    parts.body,
    parts.head,
    parts.leftArm,
    parts.rightArm,
    parts.leftLeg,
    parts.rightLeg,
    parts.tail,
  ].filter(Boolean);
  const isSpectralFrog = classId === 'frog' && stage === 3;
  const outlineMat = getOutlineMaterial(
    isSpectralFrog ? 0x062f42 : 0x161224,
    isSpectralFrog ? 0.55 : 1
  ).clone();
  outlineMat.userData = { isOutline: true };

  const skipGeos = new Set([GEO.disc, GEO.torusThin]);
  const toOutline = [];
  for (const grp of outlineTargets) {
    for (const child of grp.children) {
      if (!child.isMesh || !child.geometry || child.userData?.isOutline) continue;
      if (skipGeos.has(child.geometry)) continue;
      // Keep outlines clean on primary forms (skip tiny sparkles/eyes/spikes)
      const maxDim = Math.max(child.scale.x, child.scale.y, child.scale.z);
      if (maxDim < 0.24) continue;
      const mat = child.material;
      if (mat && (mat.isMeshBasicMaterial || mat.side === THREE.DoubleSide)) continue;
      toOutline.push(child);
    }
  }
  for (const src of toOutline) {
    const outline = new THREE.Mesh(src.geometry, outlineMat);
    outline.scale.setScalar(1.045);
    outline.castShadow = false;
    outline.receiveShadow = false;
    outline.userData = { isOutline: true };
    src.add(outline);
  }

  // Cache transparent/opacity materials for frog cloaking or fade effects
  const matCache = [];
  group.traverse((child) => {
    if (child.isMesh && child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (!matCache.some((e) => e.mat === m)) {
          matCache.push({
            mat: m,
            baseOpacity: m.opacity ?? 1,
            baseTransparent: m.transparent ?? false,
            baseColor: m.color ? m.color.clone() : null,
            baseEmissive: m.emissive ? m.emissive.clone() : null,
          });
        }
      }
    }
  });

  if (addBaseShadow) {
    // reserved if needed
  }

  group.userData = {
    classId,
    stage,
    parts,
    matCache,
    prevCloaked: false,
    wasHurt: false,
  };
  return group;
}

// =========================================================================
// DRAGON — Bearded Dragon (Spire-Back)
// =========================================================================
function buildDragon(stage) {
  const group = new THREE.Group();
  const p = createPartsContainer();
  const gm = p.glowMeshes;

  if (stage === 1) {
    // Cute chubby pancake beardie
    const mainMat = makeMat(0xf0b265, { roughness: 0.58 });
    const spotMat = makeMat(0xd48543, { roughness: 0.65 });
    const bellyMat = makeMat(0xfff1cf, { roughness: 0.7 });
    const frillMat = makeMat(0xe59b4c, { roughness: 0.62 });

    // Wide flat chubby pancake torso
    p.body.position.set(0, 0.44, 0);
    const torso = mkMesh(GEO.sphere16, mainMat);
    torso.scale.set(0.76, 0.36, 0.88);
    p.body.add(torso);

    const belly = mkMesh(GEO.sphere12, bellyMat);
    belly.scale.set(0.62, 0.24, 0.72);
    belly.position.set(0, -0.1, 0.04);
    p.body.add(belly);

    // Cute side pancake ruffles
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const nub = mkMesh(GEO.cone6, frillMat);
        nub.scale.set(0.08, 0.16, 0.08);
        nub.position.set(s * (0.68 - Math.abs(i - 1.5) * 0.08), -0.02, -0.4 + i * 0.26);
        nub.rotation.z = -s * Math.PI * 0.48;
        p.body.add(nub);
      }
      // Subtle tiger-stripe bands across pancake back
      const band = mkMesh(GEO.sphere8, spotMat);
      band.scale.set(0.32, 0.08, 0.15);
      band.position.set(s * 0.28, 0.31, -0.05);
      band.rotation.y = s * 0.25;
      p.body.add(band);
    }

    // Little rounded dorsal dots
    p.dorsal.position.set(0, 0.76, 0);
    for (let i = 0; i < 4; i++) {
      const dot = mkMesh(GEO.cone6, frillMat);
      dot.scale.set(0.08, 0.13 - i * 0.012, 0.09);
      dot.position.set(0, 0.03, 0.28 - i * 0.24);
      dot.rotation.x = -0.25;
      p.dorsal.add(dot);
    }

    // Adorable oversized beardie head
    p.head.position.set(0, 0.62, 0.74);
    const skull = mkMesh(GEO.sphere16, mainMat);
    skull.scale.set(0.46, 0.34, 0.48);
    p.head.add(skull);

    const snout = mkMesh(GEO.sphere12, mainMat);
    snout.scale.set(0.28, 0.2, 0.28);
    snout.position.set(0, -0.06, 0.32);
    p.head.add(snout);

    // Cute tiny happy beard frill
    for (let i = -2; i <= 2; i++) {
      const f = mkMesh(GEO.cone6, i === 0 ? bellyMat : frillMat);
      f.scale.set(0.085, 0.18 - Math.abs(i) * 0.02, 0.08);
      f.position.set(i * 0.14, -0.18, 0.18 - Math.abs(i) * 0.05);
      f.rotation.x = Math.PI * 0.78;
      f.rotation.z = i * 0.22;
      p.head.add(f);
    }

    // Tiny head crest spikes
    for (const s of [-1, 1]) {
      const eye = createCuteEye(0.145, 0x241712, true);
      eye.position.set(s * 0.29, 0.09, 0.26);
      eye.rotation.y = s * 0.48;
      p.head.add(eye);

      const cheekSpike = mkMesh(GEO.cone6, frillMat);
      cheekSpike.scale.set(0.075, 0.16, 0.075);
      cheekSpike.position.set(s * 0.42, -0.02, -0.08);
      cheekSpike.rotation.z = -s * 1.15;
      cheekSpike.rotation.x = -0.35;
      p.head.add(cheekSpike);

      const nostril = mkMesh(GEO.sphere8, makeMat(0x5a351c), false, false);
      nostril.scale.setScalar(0.032);
      nostril.position.set(s * 0.08, 0.02, 0.56);
      p.head.add(nostril);
    }

    // Stubby cute splayed legs reaching y=0
    const buildStubLeg = (x, z, side) => {
      const lg = new THREE.Group();
      lg.position.set(x, 0.34, z);
      const upper = mkMesh(GEO.cyl8, mainMat);
      upper.scale.set(0.14, 0.34, 0.14);
      upper.position.set(side * 0.08, -0.15, 0);
      upper.rotation.z = side * 0.35;
      lg.add(upper);

      const foot = mkMesh(GEO.sphere8, frillMat);
      foot.scale.set(0.17, 0.09, 0.2);
      foot.position.set(side * 0.15, -0.28, 0.06);
      lg.add(foot);
      return lg;
    };
    p.leftArm = buildStubLeg(-0.56, 0.36, -1);
    p.rightArm = buildStubLeg(0.56, 0.36, 1);
    p.leftLeg = buildStubLeg(-0.54, -0.34, -1);
    p.rightLeg = buildStubLeg(0.54, -0.34, 1);

    // Plump tapering tail
    p.tail.position.set(0, 0.34, -0.76);
    for (let i = 0; i < 4; i++) {
      const seg = mkMesh(GEO.sphere12, i % 2 === 0 ? mainMat : spotMat);
      const r = 0.26 - i * 0.052;
      seg.scale.set(r, r * 0.68, r * 1.15);
      seg.position.set(0, -i * 0.035, -i * 0.22);
      p.tail.add(seg);
    }
    return finalizeCreature(group, 'dragon', stage, p);
  }

  if (stage === 2) {
    // Spiked desert drake
    const hideMat = makeMat(0xc8642d, { roughness: 0.52, flatShading: true });
    const armorMat = makeMat(0x523020, { roughness: 0.45, metalness: 0.2, flatShading: true });
    const bellyMat = makeMat(0xecc28a, { roughness: 0.6 });
    const emberMat = makeGlowMat(0xff7b1a, 1.5);

    p.body.position.set(0, 0.66, 0);
    const torso = mkMesh(GEO.dodeca, hideMat);
    torso.scale.set(0.72, 0.52, 0.94);
    p.body.add(torso);

    const chest = mkMesh(GEO.sphere12, bellyMat);
    chest.scale.set(0.56, 0.34, 0.72);
    chest.position.set(0, -0.14, 0.16);
    p.body.add(chest);

    // Glowing amber ember cracks along flanks
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const crack = mkMesh(GEO.box, emberMat, false, false);
        crack.scale.set(0.06, 0.22, 0.09);
        crack.position.set(s * 0.64, 0.05 + (i % 2) * 0.1, -0.25 + i * 0.26);
        crack.rotation.z = s * 0.4;
        crack.rotation.x = 0.2;
        p.body.add(crack);
        trackGlow(gm, crack, 1.5);
      }
      // Flank armor plates
      const plate = mkMesh(GEO.box, armorMat);
      plate.scale.set(0.18, 0.22, 0.95);
      plate.position.set(s * 0.58, 0.26, 0);
      plate.rotation.z = s * 0.5;
      p.body.add(plate);
    }

    // Dorsal spine rows
    p.dorsal.position.set(0, 1.08, 0);
    for (let i = 0; i < 6; i++) {
      const h = 0.38 + (i === 1 || i === 2 ? 0.18 : 0) - i * 0.03;
      const spine = mkMesh(GEO.cone6, i % 2 === 0 ? armorMat : emberMat);
      spine.scale.set(0.11, h, 0.14);
      spine.position.set(0, h * 0.35, 0.52 - i * 0.24);
      spine.rotation.x = -0.35;
      p.dorsal.add(spine);
      if (i % 2 !== 0) trackGlow(gm, spine, 1.35);

      for (const s of [-1, 1]) {
        const sideSpine = mkMesh(GEO.cone6, armorMat);
        sideSpine.scale.set(0.075, h * 0.62, 0.09);
        sideSpine.position.set(s * 0.28, h * 0.18, 0.42 - i * 0.22);
        sideSpine.rotation.z = -s * 0.55;
        sideSpine.rotation.x = -0.3;
        p.dorsal.add(sideSpine);
      }
    }

    // Fierce head + flared spiked beard
    p.head.position.set(0, 0.94, 0.88);
    const skull = mkMesh(GEO.dodeca, hideMat);
    skull.scale.set(0.42, 0.3, 0.48);
    p.head.add(skull);

    const snout = mkMesh(GEO.box, hideMat);
    snout.scale.set(0.38, 0.22, 0.44);
    snout.position.set(0, 0.02, 0.38);
    p.head.add(snout);

    // Flared jaw + glowing throat beard
    p.jaw = new THREE.Group();
    p.jaw.position.set(0, -0.1, 0.12);
    const jawMesh = mkMesh(GEO.box, armorMat);
    jawMesh.scale.set(0.34, 0.13, 0.48);
    jawMesh.position.set(0, -0.02, 0.22);
    p.jaw.add(jawMesh);

    const beardGlow = mkMesh(GEO.sphere8, emberMat, false, false);
    beardGlow.scale.set(0.28, 0.16, 0.22);
    beardGlow.position.set(0, -0.1, 0.06);
    p.jaw.add(beardGlow);
    trackGlow(gm, beardGlow, 1.3);

    for (let i = -3; i <= 3; i++) {
      const spike = mkMesh(GEO.cone6, armorMat);
      spike.scale.set(0.08, 0.26 - Math.abs(i) * 0.02, 0.08);
      spike.position.set(i * 0.11, -0.14, 0.02 - Math.abs(i) * 0.04);
      spike.rotation.x = Math.PI * 0.82;
      spike.rotation.z = i * 0.24;
      p.jaw.add(spike);
    }
    p.head.add(p.jaw);

    for (const s of [-1, 1]) {
      const eye = createFierceEye(0.1, 0xffaa22, gm, { browColor: 0x3b1f14, browTilt: s * -0.35 });
      eye.position.set(s * 0.26, 0.1, 0.28);
      eye.rotation.y = s * 0.35;
      p.head.add(eye);

      const horn = mkMesh(GEO.cone6, armorMat);
      horn.scale.set(0.11, 0.48, 0.11);
      horn.position.set(s * 0.24, 0.28, -0.2);
      horn.rotation.x = -0.95;
      horn.rotation.z = -s * 0.3;
      p.head.add(horn);
    }

    // Muscular clawed limbs reaching y=0
    const buildDrakeLeg = (x, z, side, isFront) => {
      const lg = new THREE.Group();
      lg.position.set(x, 0.56, z);
      const thigh = mkMesh(GEO.cylTaper, hideMat);
      thigh.scale.set(isFront ? 0.18 : 0.21, 0.46, isFront ? 0.18 : 0.22);
      thigh.position.set(side * 0.08, -0.2, 0);
      thigh.rotation.z = side * 0.25;
      lg.add(thigh);

      const foot = mkMesh(GEO.box, armorMat);
      foot.scale.set(0.28, 0.14, 0.34);
      foot.position.set(side * 0.14, -0.49, 0.08);
      lg.add(foot);

      for (let c = -1; c <= 1; c++) {
        const claw = mkMesh(GEO.cone6, bellyMat);
        claw.scale.set(0.05, 0.16, 0.05);
        claw.position.set(side * 0.14 + c * 0.09, -0.51, 0.28);
        claw.rotation.x = Math.PI * 0.5;
        lg.add(claw);
      }
      return lg;
    };
    p.leftArm = buildDrakeLeg(-0.6, 0.42, -1, true);
    p.rightArm = buildDrakeLeg(0.6, 0.42, 1, true);
    p.leftLeg = buildDrakeLeg(-0.62, -0.38, -1, false);
    p.rightLeg = buildDrakeLeg(0.62, -0.38, 1, false);

    // Armored spiked tail
    p.tail.position.set(0, 0.56, -0.86);
    for (let i = 0; i < 5; i++) {
      const r = 0.28 - i * 0.042;
      const seg = mkMesh(GEO.dodeca, i % 2 === 0 ? hideMat : armorMat);
      seg.scale.set(r, r * 0.72, r * 1.25);
      seg.position.set(0, -i * 0.045, -i * 0.27);
      p.tail.add(seg);

      const tsp = mkMesh(GEO.cone6, i === 4 ? emberMat : armorMat);
      tsp.scale.set(0.08, 0.26 - i * 0.02, 0.1);
      tsp.position.set(0, r * 0.85 - i * 0.045, -i * 0.27);
      tsp.rotation.x = -0.4;
      p.tail.add(tsp);
      if (i === 4) trackGlow(gm, tsp, 1.5);
    }
    return finalizeCreature(group, 'dragon', stage, p);
  }

  // Stage 3 — Towering Obsidian-Scaled Magma Behemoth
  const obsMat = makeMat(0x1b1922, { roughness: 0.34, metalness: 0.45, flatShading: true });
  const plateMat = makeMat(0x282330, { roughness: 0.42, metalness: 0.38, flatShading: true });
  const lavaMat = makeGlowMat(0xff4e00, 2.2, { roughness: 0.22 });
  const coreMat = makeGlowMat(0xffb703, 2.4, { roughness: 0.18 });

  // Towering bipedal-hunched Kaiju silhouette (normalized ~1.2m footprint)
  p.body.position.set(0, 1.05, -0.05);
  const torso = mkMesh(GEO.dodeca, obsMat);
  torso.scale.set(0.84, 0.86, 0.76);
  torso.rotation.x = 0.2;
  p.body.add(torso);

  // Glowing molten core cracking through obsidian chest
  const lavaCore = mkMesh(GEO.octa, coreMat, false, false);
  lavaCore.scale.set(0.42, 0.46, 0.28);
  lavaCore.position.set(0, 0.12, 0.56);
  p.body.add(lavaCore);
  trackGlow(gm, lavaCore, 2.3);

  // Chest armor ribs framing molten core
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const rib = mkMesh(GEO.box, plateMat);
      rib.scale.set(0.36, 0.14, 0.34);
      rib.position.set(s * 0.46, 0.34 - i * 0.26, 0.5);
      rib.rotation.y = s * -0.4;
      rib.rotation.z = s * 0.25;
      p.body.add(rib);

      const vein = mkMesh(GEO.box, lavaMat, false, false);
      vein.scale.set(0.06, 0.52, 0.14);
      vein.position.set(s * 0.68, 0.05, 0.18 - i * 0.24);
      vein.rotation.z = s * 0.28;
      p.body.add(vein);
      trackGlow(gm, vein, 2.0);
    }
  }

  // Towering Magma Dorsal Crystal-Spines
  p.dorsal.position.set(0, 1.48, -0.35);
  for (let i = 0; i < 5; i++) {
    const h = 0.78 - Math.abs(i - 1.5) * 0.14;
    const zOff = 0.36 - i * 0.28;
    const crystal = mkMesh(GEO.octa, i % 2 === 0 ? lavaMat : coreMat, true, false);
    crystal.scale.set(0.16, h, 0.22);
    crystal.position.set(0, h * 0.45 - i * 0.16, zOff);
    crystal.rotation.x = -0.35 - i * 0.08;
    p.dorsal.add(crystal);
    trackGlow(gm, crystal, i % 2 === 0 ? 2.1 : 2.5);

    const baseCasing = mkMesh(GEO.cone6, obsMat);
    baseCasing.scale.set(0.22, h * 0.48, 0.24);
    baseCasing.position.set(0, h * 0.12 - i * 0.16, zOff);
    baseCasing.rotation.x = -0.35 - i * 0.08;
    p.dorsal.add(baseCasing);

    for (const s of [-1, 1]) {
      const sideCry = mkMesh(GEO.cone6, lavaMat, false, false);
      sideCry.scale.set(0.1, h * 0.56, 0.12);
      sideCry.position.set(s * 0.38, h * 0.25 - i * 0.16, zOff);
      sideCry.rotation.z = -s * 0.55;
      sideCry.rotation.x = -0.4;
      p.dorsal.add(sideCry);
      trackGlow(gm, sideCry, 1.9);
    }
  }

  // Huge obsidian head + glowing molten throat-beard pouch
  p.head.position.set(0, 1.78, 0.62);
  const skull = mkMesh(GEO.dodeca, obsMat);
  skull.scale.set(0.46, 0.34, 0.52);
  p.head.add(skull);

  const upperSnout = mkMesh(GEO.box, plateMat);
  upperSnout.scale.set(0.44, 0.24, 0.52);
  upperSnout.position.set(0, 0.04, 0.42);
  p.head.add(upperSnout);

  // Massive fiery throat-beard pouch & hinged jaw
  p.jaw = new THREE.Group();
  p.jaw.position.set(0, -0.1, 0.1);
  const lowerJaw = mkMesh(GEO.box, obsMat);
  lowerJaw.scale.set(0.42, 0.16, 0.58);
  lowerJaw.position.set(0, -0.04, 0.28);
  p.jaw.add(lowerJaw);

  const beardPouch = mkMesh(GEO.sphere12, lavaMat, false, false);
  beardPouch.scale.set(0.44, 0.32, 0.34);
  beardPouch.position.set(0, -0.24, 0.12);
  p.jaw.add(beardPouch);
  trackGlow(gm, beardPouch, 2.5);

  for (let i = -3; i <= 3; i++) {
    const spike = mkMesh(GEO.cone6, obsMat);
    spike.scale.set(0.085, 0.38 - Math.abs(i) * 0.03, 0.09);
    spike.position.set(i * 0.13, -0.26, 0.22 - Math.abs(i) * 0.06);
    spike.rotation.x = Math.PI * 0.72;
    spike.rotation.z = i * 0.26;
    p.jaw.add(spike);
  }
  // Glowing teeth
  for (let i = -2; i <= 2; i++) {
    const tooth = mkMesh(GEO.cone6, coreMat, false, false);
    tooth.scale.set(0.045, 0.12, 0.045);
    tooth.position.set(i * 0.08, 0.08, 0.48);
    p.jaw.add(tooth);
  }
  p.head.add(p.jaw);

  for (const s of [-1, 1]) {
    const eye = createFierceEye(0.11, 0xffd166, gm, { browColor: 0x120f17, browTilt: s * -0.4 });
    eye.position.set(s * 0.28, 0.12, 0.34);
    eye.rotation.y = s * 0.3;
    p.head.add(eye);

    // Swept magma-tipped crown horns
    const horn1 = mkMesh(GEO.cone6, obsMat);
    horn1.scale.set(0.14, 0.56, 0.14);
    horn1.position.set(s * 0.28, 0.34, -0.14);
    horn1.rotation.x = -0.85;
    horn1.rotation.z = -s * 0.32;
    p.head.add(horn1);

    const hornTip = mkMesh(GEO.cone6, lavaMat, false, false);
    hornTip.scale.set(0.09, 0.34, 0.09);
    hornTip.position.set(s * 0.38, 0.56, -0.42);
    hornTip.rotation.x = -0.7;
    hornTip.rotation.z = -s * 0.35;
    p.head.add(hornTip);
    trackGlow(gm, hornTip, 2.2);
  }

  // Massive clawed Kaiju arms
  const buildBehemothArm = (side) => {
    const ag = new THREE.Group();
    ag.position.set(side * 0.88, 1.38, 0.18);
    const pauldron = mkMesh(GEO.dodeca, obsMat);
    pauldron.scale.set(0.34, 0.32, 0.36);
    ag.add(pauldron);

    const arm = mkMesh(GEO.cylTaper, plateMat);
    arm.scale.set(0.22, 0.72, 0.22);
    arm.position.set(side * 0.12, -0.46, 0.16);
    arm.rotation.x = -0.35;
    arm.rotation.z = side * 0.12;
    ag.add(arm);

    const fist = mkMesh(GEO.dodeca, obsMat);
    fist.scale.set(0.28, 0.24, 0.3);
    fist.position.set(side * 0.16, -0.84, 0.3);
    ag.add(fist);

    const knuckle = mkMesh(GEO.box, lavaMat, false, false);
    knuckle.scale.set(0.32, 0.1, 0.14);
    knuckle.position.set(side * 0.16, -0.82, 0.44);
    ag.add(knuckle);
    trackGlow(gm, knuckle, 2.3);

    for (let c = -1; c <= 1; c++) {
      const claw = mkMesh(GEO.cone6, coreMat, false, false);
      claw.scale.set(0.055, 0.26, 0.055);
      claw.position.set(side * 0.16 + c * 0.11, -0.94, 0.46);
      claw.rotation.x = Math.PI * 0.68;
      ag.add(claw);
    }
    return ag;
  };
  p.leftArm = buildBehemothArm(-1);
  p.rightArm = buildBehemothArm(1);

  // Pillar legs firmly grounded at y=0
  const buildBehemothLeg = (side) => {
    const lg = new THREE.Group();
    lg.position.set(side * 0.54, 0.76, -0.05);
    const thigh = mkMesh(GEO.cylTaper, obsMat);
    thigh.scale.set(0.26, 0.68, 0.28);
    thigh.position.set(0, -0.32, 0);
    lg.add(thigh);

    const foot = mkMesh(GEO.box, plateMat);
    foot.scale.set(0.38, 0.18, 0.52);
    foot.position.set(0, -0.67, 0.12);
    lg.add(foot);

    for (let c = -1; c <= 1; c++) {
      const claw = mkMesh(GEO.cone6, lavaMat, false, false);
      claw.scale.set(0.06, 0.2, 0.06);
      claw.position.set(c * 0.13, -0.69, 0.42);
      claw.rotation.x = Math.PI * 0.52;
      lg.add(claw);
    }
    return lg;
  };
  p.leftLeg = buildBehemothLeg(-1);
  p.rightLeg = buildBehemothLeg(1);

  // Massive clawed obsidian tail with magma blade tip
  p.tail.position.set(0, 0.72, -0.68);
  for (let i = 0; i < 6; i++) {
    const r = 0.34 - i * 0.04;
    const seg = mkMesh(GEO.dodeca, i % 2 === 0 ? obsMat : plateMat);
    seg.scale.set(r, r * 0.78, r * 1.25);
    seg.position.set(0, -i * 0.055, -i * 0.3);
    p.tail.add(seg);

    const tsp = mkMesh(GEO.cone6, lavaMat, false, false);
    tsp.scale.set(0.09, 0.32 - i * 0.025, 0.11);
    tsp.position.set(0, r * 0.85 - i * 0.055, -i * 0.3);
    tsp.rotation.x = -0.45;
    p.tail.add(tsp);
    trackGlow(gm, tsp, 2.0);
  }
  const tailBlade = mkMesh(GEO.octa, coreMat, false, false);
  tailBlade.scale.set(0.18, 0.28, 0.44);
  tailBlade.position.set(0, -0.32, -1.85);
  p.tail.add(tailBlade);
  trackGlow(gm, tailBlade, 2.6);

  // Orbiting volcanic ember wisps
  for (let i = 0; i < 3; i++) {
    const wisp = mkMesh(GEO.octa, coreMat, false, false);
    wisp.scale.setScalar(0.11);
    const a = (i / 3) * Math.PI * 2;
    wisp.position.set(Math.cos(a) * 1.05, 1.5 + i * 0.22, Math.sin(a) * 0.85);
    group.add(wisp);
    p.wisps.push(wisp);
    trackGlow(gm, wisp, 2.4);
  }

  return finalizeCreature(group, 'dragon', stage, p);
}

// =========================================================================
// FROG — Gloom-Hopper
// =========================================================================
function buildFrog(stage) {
  const group = new THREE.Group();
  const p = createPartsContainer();
  const gm = p.glowMeshes;

  if (stage === 1) {
    // Tiny adorable pastel tree frog
    const mintMat = makeMat(0x7be495, { roughness: 0.35 });
    const bellyMat = makeMat(0xf7f8ca, { roughness: 0.5 });
    const toeMat = makeMat(0xffd166, { roughness: 0.4 });
    const spotMat = makeMat(0x52c475, { roughness: 0.4 });

    p.body.position.set(0, 0.48, 0);
    const body = mkMesh(GEO.sphere16, mintMat);
    body.scale.set(0.72, 0.54, 0.78);
    p.body.add(body);

    const belly = mkMesh(GEO.sphere12, bellyMat);
    belly.scale.set(0.58, 0.4, 0.58);
    belly.position.set(0, -0.1, 0.2);
    p.body.add(belly);

    // Cute back spots
    for (const [sx, sz, sr] of [[-0.28, -0.22, 0.14], [0.24, -0.18, 0.12], [0, -0.4, 0.13]]) {
      const sp = mkMesh(GEO.sphere8, spotMat, false, false);
      sp.scale.set(sr, sr * 0.4, sr);
      sp.position.set(sx, 0.44, sz);
      p.body.add(sp);
    }

    // Head merges softly with huge bulging eyes
    p.head.position.set(0, 0.76, 0.36);
    const throat = mkMesh(GEO.sphere12, bellyMat);
    throat.scale.set(0.36, 0.22, 0.26);
    throat.position.set(0, -0.24, 0.28);
    p.head.add(throat);

    // Sweet wide smile curve
    const smile = mkMesh(GEO.torusThin, makeMat(0x285943), false, false);
    smile.scale.set(0.36, 0.16, 0.12);
    smile.position.set(0, -0.12, 0.42);
    smile.rotation.x = Math.PI * 0.9;
    smile.rotation.z = Math.PI;
    p.head.add(smile);

    for (const s of [-1, 1]) {
      const bulge = mkMesh(GEO.sphere12, mintMat);
      bulge.scale.setScalar(0.28);
      bulge.position.set(s * 0.36, 0.22, 0.1);
      p.head.add(bulge);

      const eye = createCuteEye(0.21, 0x16241d, true);
      eye.position.set(s * 0.39, 0.25, 0.27);
      eye.rotation.y = s * 0.32;
      p.head.add(eye);
    }

    // Cute front arms with suction-cup toes
    const buildFrontLeg = (side) => {
      const lg = new THREE.Group();
      lg.position.set(side * 0.44, 0.32, 0.42);
      const arm = mkMesh(GEO.cyl8, mintMat);
      arm.scale.set(0.11, 0.3, 0.11);
      arm.position.set(side * 0.08, -0.14, 0.06);
      arm.rotation.z = side * 0.2;
      lg.add(arm);

      for (let t = -1; t <= 1; t++) {
        const toe = mkMesh(GEO.sphere8, toeMat);
        toe.scale.set(0.085, 0.055, 0.095);
        toe.position.set(side * 0.12 + t * 0.11, -0.27, 0.18 + (t === 0 ? 0.04 : 0));
        lg.add(toe);
      }
      return lg;
    };
    p.leftArm = buildFrontLeg(-1);
    p.rightArm = buildFrontLeg(1);

    // Folded springy hind legs with big suction toes
    const buildBackLeg = (side) => {
      const lg = new THREE.Group();
      lg.position.set(side * 0.56, 0.36, -0.22);
      const thigh = mkMesh(GEO.sphere12, mintMat);
      thigh.scale.set(0.24, 0.28, 0.36);
      thigh.position.set(side * 0.12, -0.06, -0.04);
      thigh.rotation.z = -side * 0.28;
      lg.add(thigh);

      for (let t = -1; t <= 1; t++) {
        const toe = mkMesh(GEO.sphere8, toeMat);
        toe.scale.set(0.095, 0.06, 0.12);
        toe.position.set(side * 0.22 + t * 0.11, -0.31, 0.16 + (t === 0 ? 0.05 : 0));
        lg.add(toe);
      }
      return lg;
    };
    p.leftLeg = buildBackLeg(-1);
    p.rightLeg = buildBackLeg(1);

    return finalizeCreature(group, 'frog', stage, p);
  }

  if (stage === 2) {
    // Shadowy swamp stalker
    const bodyMat = makeMat(0x1b3a54, { roughness: 0.38, metalness: 0.12, flatShading: true });
    const bellyMat = makeMat(0x285b70, { roughness: 0.5 });
    const cyanMat = makeGlowMat(0x1cf5e2, 1.8);

    p.body.position.set(0, 0.62, 0);
    const torso = mkMesh(GEO.dodeca, bodyMat);
    torso.scale.set(0.76, 0.52, 0.86);
    torso.rotation.x = 0.22;
    p.body.add(torso);

    const belly = mkMesh(GEO.sphere12, bellyMat);
    belly.scale.set(0.56, 0.34, 0.64);
    belly.position.set(0, -0.14, 0.18);
    p.body.add(belly);

    // Glowing cyan toxic back spots
    for (const [sx, sy, sz, sr] of [
      [-0.34, 0.42, -0.1, 0.14],
      [0.34, 0.4, -0.16, 0.13],
      [0, 0.52, -0.36, 0.15],
      [-0.22, 0.36, -0.5, 0.11],
      [0.24, 0.34, -0.48, 0.1],
    ]) {
      const sp = mkMesh(GEO.sphere8, cyanMat, false, false);
      sp.scale.set(sr, sr * 0.45, sr);
      sp.position.set(sx, sy, sz);
      p.body.add(sp);
      trackGlow(gm, sp, 1.7);
    }

    // Shadow crest ridges along spine
    p.dorsal.position.set(0, 1.0, 0);
    for (let i = 0; i < 4; i++) {
      const fin = mkMesh(GEO.cone6, i % 2 === 0 ? bodyMat : cyanMat);
      fin.scale.set(0.08, 0.34 - i * 0.04, 0.18);
      fin.position.set(0, 0.08 - i * 0.05, 0.26 - i * 0.26);
      fin.rotation.x = -0.5;
      p.dorsal.add(fin);
      if (i % 2 !== 0) trackGlow(gm, fin, 1.5);
    }

    // Sleek predatory frog head with slit cyan eyes
    p.head.position.set(0, 0.88, 0.58);
    const skull = mkMesh(GEO.dodeca, bodyMat);
    skull.scale.set(0.56, 0.28, 0.48);
    p.head.add(skull);

    p.jaw = new THREE.Group();
    p.jaw.position.set(0, -0.1, 0.12);
    const jawMesh = mkMesh(GEO.box, bellyMat);
    jawMesh.scale.set(0.72, 0.1, 0.46);
    jawMesh.position.set(0, -0.02, 0.18);
    p.jaw.add(jawMesh);
    const sac = mkMesh(GEO.sphere8, cyanMat, false, false);
    sac.scale.set(0.32, 0.18, 0.24);
    sac.position.set(0, -0.12, 0.08);
    p.jaw.add(sac);
    trackGlow(gm, sac, 0.9);
    p.head.add(p.jaw);

    for (const s of [-1, 1]) {
      const eye = createFierceEye(0.16, 0x22fff0, gm, { slit: true, browColor: 0x0e2336, browTilt: s * -0.28 });
      eye.position.set(s * 0.36, 0.22, 0.24);
      eye.rotation.y = s * 0.35;
      p.head.add(eye);

      const crest = mkMesh(GEO.cone6, bodyMat);
      crest.scale.set(0.12, 0.38, 0.14);
      crest.position.set(s * 0.34, 0.32, -0.08);
      crest.rotation.x = -0.9;
      crest.rotation.z = -s * 0.35;
      p.head.add(crest);
    }

    const buildStalkerArm = (side) => {
      const lg = new THREE.Group();
      lg.position.set(side * 0.56, 0.48, 0.42);
      const arm = mkMesh(GEO.cylTaper, bodyMat);
      arm.scale.set(0.13, 0.44, 0.13);
      arm.position.set(side * 0.08, -0.22, 0.06);
      arm.rotation.z = side * 0.2;
      lg.add(arm);

      const web = mkMesh(GEO.cone6, cyanMat, false, false);
      web.scale.set(0.22, 0.08, 0.28);
      web.position.set(side * 0.12, -0.44, 0.18);
      lg.add(web);
      trackGlow(gm, web, 1.1);
      return lg;
    };
    p.leftArm = buildStalkerArm(-1);
    p.rightArm = buildStalkerArm(1);

    const buildStalkerLeg = (side) => {
      const lg = new THREE.Group();
      lg.position.set(side * 0.62, 0.46, -0.26);
      const thigh = mkMesh(GEO.sphere12, bodyMat);
      thigh.scale.set(0.26, 0.36, 0.44);
      thigh.position.set(side * 0.14, -0.08, -0.04);
      thigh.rotation.z = -side * 0.26;
      lg.add(thigh);

      const foot = mkMesh(GEO.box, bodyMat);
      foot.scale.set(0.32, 0.1, 0.48);
      foot.position.set(side * 0.22, -0.41, 0.16);
      lg.add(foot);
      return lg;
    };
    p.leftLeg = buildStalkerLeg(-1);
    p.rightLeg = buildStalkerLeg(1);

    // Subtle swamp whip tail fin
    p.tail.position.set(0, 0.46, -0.8);
    const tFin = mkMesh(GEO.cone6, cyanMat, false, false);
    tFin.scale.set(0.14, 0.56, 0.26);
    tFin.rotation.x = -Math.PI * 0.55;
    tFin.position.set(0, 0.02, -0.26);
    p.tail.add(tFin);
    trackGlow(gm, tFin, 1.3);

    return finalizeCreature(group, 'frog', stage, p);
  }

  // Stage 3 — Translucent Spectral Abyssal Phantom Toad
  const shellMat = new THREE.MeshToonMaterial({
    color: 0x0f2d4a,
    gradientMap: createToonGradientMap(),
    emissive: 0x00bfa5,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.62,
  });
  const spectralCyan = makeGlowMat(0x00fff0, 2.3, { transparent: true, opacity: 0.92 });
  const spectralViolet = makeGlowMat(0x7c4dff, 2.0, { transparent: true, opacity: 0.85 });
  const boneMat = makeGlowMat(0xb8fff9, 2.0, { roughness: 0.2 });

  // Outer translucent hunched Kaiju toad torso
  p.body.position.set(0, 0.98, 0);
  const outerTorso = mkMesh(GEO.dodeca, shellMat, true, false);
  outerTorso.scale.set(0.95, 0.72, 0.98);
  outerTorso.rotation.x = 0.22;
  p.body.add(outerTorso);
  trackGlow(gm, outerTorso, 0.45);

  // Glowing cyan ribcage visible INSIDE the translucent torso!
  const spineCore = mkMesh(GEO.cyl6, boneMat, false, false);
  spineCore.scale.set(0.12, 1.15, 0.12);
  spineCore.rotation.x = Math.PI * 0.42;
  spineCore.position.set(0, 0.1, -0.05);
  p.body.add(spineCore);
  trackGlow(gm, spineCore, 2.0);

  for (let i = 0; i < 4; i++) {
    const rib = mkMesh(GEO.torusThin, boneMat, false, false);
    rib.scale.set(0.56 - i * 0.06, 0.36 - i * 0.04, 0.35);
    rib.position.set(0, 0.04 - i * 0.04, 0.34 - i * 0.24);
    rib.rotation.x = 0.25;
    p.body.add(rib);
    trackGlow(gm, rib, 1.85);
  }

  // Pulsing phantom heart inside ribcage
  const phantomHeart = mkMesh(GEO.octa, spectralViolet, false, false);
  phantomHeart.scale.set(0.24, 0.28, 0.22);
  phantomHeart.position.set(0, -0.04, 0.2);
  p.body.add(phantomHeart);
  trackGlow(gm, phantomHeart, 2.4);

  // Spectral crown spines down back
  p.dorsal.position.set(0, 1.56, -0.15);
  for (let i = 0; i < 5; i++) {
    const sp = mkMesh(GEO.octa, i % 2 === 0 ? spectralCyan : spectralViolet, false, false);
    const h = 0.56 - i * 0.06;
    sp.scale.set(0.12, h, 0.18);
    sp.position.set(0, h * 0.3 - i * 0.12, 0.42 - i * 0.28);
    sp.rotation.x = -0.45;
    p.dorsal.add(sp);
    trackGlow(gm, sp, 2.1);
  }

  // Cavernous spectral jaw & head
  p.head.position.set(0, 1.28, 0.68);
  const headShell = mkMesh(GEO.dodeca, shellMat, true, false);
  headShell.scale.set(0.72, 0.34, 0.56);
  p.head.add(headShell);

  p.jaw = new THREE.Group();
  p.jaw.position.set(0, -0.14, 0.14);
  const jawShell = mkMesh(GEO.box, shellMat);
  jawShell.scale.set(0.98, 0.14, 0.58);
  jawShell.position.set(0, -0.06, 0.2);
  p.jaw.add(jawShell);

  const mawGlow = mkMesh(GEO.sphere8, spectralCyan, false, false);
  mawGlow.scale.set(0.46, 0.24, 0.32);
  mawGlow.position.set(0, -0.1, 0.16);
  p.jaw.add(mawGlow);
  trackGlow(gm, mawGlow, 2.2);

  for (let i = -3; i <= 3; i++) {
    const fang = mkMesh(GEO.cone6, boneMat, false, false);
    fang.scale.set(0.05, 0.18, 0.05);
    fang.position.set(i * 0.12, 0.08, 0.42);
    p.jaw.add(fang);
  }
  p.head.add(p.jaw);

  for (const s of [-1, 1]) {
    const eye = createFierceEye(0.18, 0x00fff7, gm, { slit: true, browColor: null });
    eye.position.set(s * 0.48, 0.24, 0.26);
    eye.rotation.y = s * 0.32;
    p.head.add(eye);

    // Floating phantom crown antlers
    const crownHorn = mkMesh(GEO.cone6, spectralCyan, false, false);
    crownHorn.scale.set(0.12, 0.54, 0.12);
    crownHorn.position.set(s * 0.42, 0.52, -0.08);
    crownHorn.rotation.z = -s * 0.45;
    crownHorn.rotation.x = -0.35;
    p.head.add(crownHorn);
    trackGlow(gm, crownHorn, 2.1);
  }

  // Grounded spectral arms & massive hind legs
  const buildPhantomArm = (side) => {
    const ag = new THREE.Group();
    ag.position.set(side * 0.84, 0.82, 0.44);
    const arm = mkMesh(GEO.cylTaper, shellMat);
    arm.scale.set(0.18, 0.72, 0.18);
    arm.position.set(side * 0.12, -0.36, 0.12);
    arm.rotation.z = side * 0.18;
    ag.add(arm);
    const clawPad = mkMesh(GEO.sphere8, spectralCyan, false, false);
    clawPad.scale.set(0.28, 0.09, 0.34);
    clawPad.position.set(side * 0.16, -0.74, 0.24);
    ag.add(clawPad);
    trackGlow(gm, clawPad, 1.8);
    return ag;
  };
  p.leftArm = buildPhantomArm(-1);
  p.rightArm = buildPhantomArm(1);

  const buildPhantomLeg = (side) => {
    const lg = new THREE.Group();
    lg.position.set(side * 0.78, 0.66, -0.32);
    const thigh = mkMesh(GEO.sphere12, shellMat);
    thigh.scale.set(0.32, 0.46, 0.52);
    thigh.position.set(side * 0.14, -0.1, -0.06);
    thigh.rotation.z = -side * 0.24;
    lg.add(thigh);
    const foot = mkMesh(GEO.box, spectralViolet, false, false);
    foot.scale.set(0.42, 0.12, 0.54);
    foot.position.set(side * 0.22, -0.6, 0.18);
    lg.add(foot);
    trackGlow(gm, foot, 1.4);
    return lg;
  };
  p.leftLeg = buildPhantomLeg(-1);
  p.rightLeg = buildPhantomLeg(1);

  // Eerie flowing phantom tail-trails
  p.tail.position.set(0, 0.72, -0.82);
  for (let t = -1; t <= 1; t++) {
    const ribbon = mkMesh(GEO.cone6, t === 0 ? spectralCyan : spectralViolet, false, false);
    ribbon.scale.set(0.14, 1.25 - Math.abs(t) * 0.24, 0.06);
    ribbon.rotation.x = -Math.PI * 0.54;
    ribbon.position.set(t * 0.32, -0.06, -0.58);
    ribbon.rotation.z = t * 0.2;
    p.tail.add(ribbon);
    trackGlow(gm, ribbon, 1.8);
  }

  // Orbiting spectral wisps around the abyssal toad
  for (let i = 0; i < 4; i++) {
    const wisp = mkMesh(GEO.octa, i % 2 === 0 ? spectralCyan : spectralViolet, false, false);
    wisp.scale.set(0.14, 0.2, 0.14);
    const a = (i / 4) * Math.PI * 2;
    wisp.position.set(Math.cos(a) * 1.25, 1.45 + (i % 2) * 0.3, Math.sin(a) * 1.0);
    group.add(wisp);
    p.wisps.push(wisp);
    trackGlow(gm, wisp, 2.4);
  }

  return finalizeCreature(group, 'frog', stage, p);
}

// =========================================================================
// PRIMATE — Rumble-Ape
// =========================================================================
function buildPrimate(stage) {
  const group = new THREE.Group();
  const p = createPartsContainer();
  const gm = p.glowMeshes;

  if (stage === 1) {
    // Fluffy big-eared baby monkey
    const furMat = makeMat(0x8e5636, { roughness: 0.72 });
    const skinMat = makeMat(0xf4cfa8, { roughness: 0.55 });
    const tuftMat = makeMat(0xa86b44, { roughness: 0.7 });

    p.body.position.set(0, 0.62, 0);
    const torso = mkMesh(GEO.sphere16, furMat);
    torso.scale.set(0.56, 0.58, 0.5);
    p.body.add(torso);

    const belly = mkMesh(GEO.sphere12, skinMat);
    belly.scale.set(0.4, 0.42, 0.32);
    belly.position.set(0, -0.05, 0.28);
    p.body.add(belly);

    // Adorable big head with huge ears
    p.head.position.set(0, 1.22, 0.08);
    const skull = mkMesh(GEO.sphere16, furMat);
    skull.scale.set(0.5, 0.48, 0.48);
    p.head.add(skull);

    const face = mkMesh(GEO.sphere12, skinMat);
    face.scale.set(0.38, 0.34, 0.24);
    face.position.set(0, -0.06, 0.32);
    p.head.add(face);

    // Cute hair tuft on crown
    const tuft = mkMesh(GEO.cone6, tuftMat);
    tuft.scale.set(0.14, 0.26, 0.14);
    tuft.position.set(0, 0.48, 0.08);
    tuft.rotation.x = 0.28;
    p.head.add(tuft);

    // Tiny cute nose & smile
    const nose = mkMesh(GEO.sphere8, makeMat(0x5c3624), false, false);
    nose.scale.set(0.065, 0.045, 0.05);
    nose.position.set(0, -0.08, 0.54);
    p.head.add(nose);

    for (const s of [-1, 1]) {
      // Huge adorable round ears
      const ear = mkMesh(GEO.sphere12, furMat);
      ear.scale.set(0.28, 0.28, 0.1);
      ear.position.set(s * 0.52, 0.06, -0.04);
      p.head.add(ear);

      const innerEar = mkMesh(GEO.sphere8, skinMat, false, false);
      innerEar.scale.set(0.19, 0.19, 0.08);
      innerEar.position.set(s * 0.52, 0.06, 0.02);
      p.head.add(innerEar);

      const eye = createCuteEye(0.145, 0x26150c, true);
      eye.position.set(s * 0.17, 0.08, 0.48);
      p.head.add(eye);
    }

    // Playful arms
    const buildArm = (side) => {
      const ag = new THREE.Group();
      ag.position.set(side * 0.52, 0.88, 0.04);
      const arm = mkMesh(GEO.cyl8, furMat);
      arm.scale.set(0.12, 0.46, 0.12);
      arm.position.set(side * 0.08, -0.22, 0.04);
      arm.rotation.z = side * 0.22;
      ag.add(arm);
      const hand = mkMesh(GEO.sphere8, skinMat);
      hand.scale.setScalar(0.14);
      hand.position.set(side * 0.13, -0.46, 0.06);
      ag.add(hand);
      return ag;
    };
    p.leftArm = buildArm(-1);
    p.rightArm = buildArm(1);

    // Cute stub legs at y=0
    const buildLeg = (side) => {
      const lg = new THREE.Group();
      lg.position.set(side * 0.26, 0.34, 0.02);
      const leg = mkMesh(GEO.cyl8, furMat);
      leg.scale.set(0.14, 0.26, 0.14);
      leg.position.set(0, -0.14, 0);
      lg.add(leg);
      const foot = mkMesh(GEO.sphere8, skinMat);
      foot.scale.set(0.16, 0.09, 0.22);
      foot.position.set(0, -0.26, 0.08);
      lg.add(foot);
      return lg;
    };
    p.leftLeg = buildLeg(-1);
    p.rightLeg = buildLeg(1);

    // Adorable curled monkey tail
    p.tail.position.set(0, 0.46, -0.44);
    const tailRing = mkMesh(GEO.torusMid, furMat);
    tailRing.scale.set(0.32, 0.32, 0.32);
    tailRing.rotation.y = Math.PI / 2;
    tailRing.position.set(0, 0.26, -0.34);
    p.tail.add(tailRing);

    return finalizeCreature(group, 'primate', stage, p);
  }

  if (stage === 2) {
    // Muscular silverback brawler
    const darkFur = makeMat(0x3a2f2a, { roughness: 0.72, flatShading: true });
    const silverFur = makeMat(0xc4cdd8, { roughness: 0.58, flatShading: true });
    const skinMat = makeMat(0x6b564a, { roughness: 0.55 });
    const glowGold = makeGlowMat(0xffbe0b, 1.8);

    p.body.position.set(0, 0.94, 0);
    const torso = mkMesh(GEO.dodeca, darkFur);
    torso.scale.set(0.84, 0.68, 0.64);
    torso.rotation.x = 0.26;
    p.body.add(torso);

    // Silverback mantle draping over shoulders & back
    const mantle = mkMesh(GEO.sphere12, silverFur);
    mantle.scale.set(0.88, 0.44, 0.58);
    mantle.position.set(0, 0.24, -0.18);
    mantle.rotation.x = 0.3;
    p.body.add(mantle);

    const chest = mkMesh(GEO.box, skinMat);
    chest.scale.set(0.76, 0.44, 0.32);
    chest.position.set(0, 0.1, 0.42);
    p.body.add(chest);

    // Head with battle brow
    p.head.position.set(0, 1.54, 0.34);
    const skull = mkMesh(GEO.dodeca, darkFur);
    skull.scale.set(0.42, 0.4, 0.42);
    p.head.add(skull);

    const muzzle = mkMesh(GEO.box, skinMat);
    muzzle.scale.set(0.38, 0.24, 0.32);
    muzzle.position.set(0, -0.1, 0.32);
    p.head.add(muzzle);

    p.jaw = new THREE.Group();
    p.jaw.position.set(0, -0.2, 0.18);
    const jawMesh = mkMesh(GEO.box, darkFur);
    jawMesh.scale.set(0.36, 0.12, 0.32);
    jawMesh.position.set(0, -0.02, 0.14);
    p.jaw.add(jawMesh);
    p.head.add(p.jaw);

    for (const s of [-1, 1]) {
      const ear = mkMesh(GEO.sphere8, skinMat);
      ear.scale.set(0.11, 0.13, 0.08);
      ear.position.set(s * 0.4, 0.04, 0);
      p.head.add(ear);

      const eye = createFierceEye(0.085, 0xffd166, gm, { browColor: 0x241d19, browTilt: s * -0.25 });
      eye.position.set(s * 0.16, 0.08, 0.36);
      p.head.add(eye);
    }

    // Heavy brawling forearms with glowing knuckle veins
    const buildBrawlerArm = (side) => {
      const ag = new THREE.Group();
      ag.position.set(side * 0.88, 1.24, 0.12);
      const shoulder = mkMesh(GEO.sphere12, silverFur);
      shoulder.scale.setScalar(0.32);
      ag.add(shoulder);

      const forearm = mkMesh(GEO.cylTaper, darkFur);
      forearm.scale.set(0.24, 0.86, 0.24);
      forearm.position.set(side * 0.1, -0.5, 0.1);
      forearm.rotation.z = side * 0.12;
      forearm.rotation.x = -0.18;
      ag.add(forearm);

      const fist = mkMesh(GEO.dodeca, darkFur);
      fist.scale.set(0.3, 0.28, 0.32);
      fist.position.set(side * 0.14, -0.96, 0.2);
      ag.add(fist);

      const vein = mkMesh(GEO.box, glowGold, false, false);
      vein.scale.set(0.34, 0.09, 0.14);
      vein.position.set(side * 0.14, -0.94, 0.36);
      ag.add(vein);
      trackGlow(gm, vein, 1.8);
      return ag;
    };
    p.leftArm = buildBrawlerArm(-1);
    p.rightArm = buildBrawlerArm(1);

    const buildBrawlerLeg = (side) => {
      const lg = new THREE.Group();
      lg.position.set(side * 0.44, 0.56, -0.06);
      const leg = mkMesh(GEO.cylTaper, darkFur);
      leg.scale.set(0.22, 0.5, 0.24);
      leg.position.set(0, -0.24, 0);
      lg.add(leg);
      const foot = mkMesh(GEO.box, skinMat);
      foot.scale.set(0.28, 0.14, 0.42);
      foot.position.set(0, -0.49, 0.1);
      lg.add(foot);
      return lg;
    };
    p.leftLeg = buildBrawlerLeg(-1);
    p.rightLeg = buildBrawlerLeg(1);

    return finalizeCreature(group, 'primate', stage, p);
  }

  // Stage 3 — Colossal Primal Titan
  const titanFur = makeMat(0x231e24, { roughness: 0.55, metalness: 0.18, flatShading: true });
  const armorSilver = makeMat(0x9eaab8, { roughness: 0.34, metalness: 0.55, flatShading: true });
  const goldMat = makeGlowMat(0xffb703, 2.3, { roughness: 0.2 });
  const whiteGold = makeGlowMat(0xfff1a8, 2.6, { roughness: 0.15 });

  p.body.position.set(0, 1.24, 0);
  const torso = mkMesh(GEO.dodeca, titanFur);
  torso.scale.set(1.06, 0.86, 0.78);
  torso.rotation.x = 0.2;
  p.body.add(torso);

  // Glowing golden primal chest emblem
  const core = mkMesh(GEO.octa, goldMat, false, false);
  core.scale.set(0.38, 0.42, 0.22);
  core.position.set(0, 0.14, 0.64);
  p.body.add(core);
  trackGlow(gm, core, 2.3);

  // Armored shoulder ridge & primal mane
  p.dorsal.position.set(0, 1.88, -0.14);
  const ridge = mkMesh(GEO.dodeca, armorSilver);
  ridge.scale.set(1.12, 0.36, 0.52);
  p.dorsal.add(ridge);

  for (let i = -2; i <= 2; i++) {
    const spike = mkMesh(GEO.cone6, i === 0 ? goldMat : armorSilver);
    spike.scale.set(0.14, 0.46 - Math.abs(i) * 0.06, 0.16);
    spike.position.set(i * 0.34, 0.34, -0.08);
    spike.rotation.x = -0.35;
    spike.rotation.z = -i * 0.16;
    p.dorsal.add(spike);
    if (i === 0) trackGlow(gm, spike, 2.1);
  }

  // Roaring Titan head with glowing eyes & tusks
  p.head.position.set(0, 1.98, 0.38);
  const skull = mkMesh(GEO.dodeca, titanFur);
  skull.scale.set(0.46, 0.44, 0.46);
  p.head.add(skull);

  const browArmor = mkMesh(GEO.box, armorSilver);
  browArmor.scale.set(0.62, 0.14, 0.36);
  browArmor.position.set(0, 0.22, 0.26);
  p.head.add(browArmor);

  p.jaw = new THREE.Group();
  p.jaw.position.set(0, -0.16, 0.16);
  const lowerJaw = mkMesh(GEO.box, titanFur);
  lowerJaw.scale.set(0.44, 0.18, 0.4);
  lowerJaw.position.set(0, -0.06, 0.18);
  p.jaw.add(lowerJaw);

  for (const s of [-1, 1]) {
    const tusk = mkMesh(GEO.cone6, whiteGold, false, false);
    tusk.scale.set(0.065, 0.24, 0.065);
    tusk.position.set(s * 0.18, 0.08, 0.34);
    tusk.rotation.x = 0.25;
    p.jaw.add(tusk);
  }
  p.head.add(p.jaw);

  for (const s of [-1, 1]) {
    const eye = createFierceEye(0.11, 0xffe066, gm, { browColor: 0x151118, browTilt: s * -0.35 });
    eye.position.set(s * 0.19, 0.08, 0.4);
    p.head.add(eye);
  }

  // Enormous golden-amber glowing THUNDER-FISTS with orbiting energy rings!
  const buildThunderArm = (side) => {
    const ag = new THREE.Group();
    ag.position.set(side * 1.12, 1.62, 0.12);

    const pauldron = mkMesh(GEO.dodeca, armorSilver);
    pauldron.scale.set(0.42, 0.38, 0.42);
    ag.add(pauldron);

    const bicep = mkMesh(GEO.cylTaper, titanFur);
    bicep.scale.set(0.28, 0.62, 0.28);
    bicep.position.set(side * 0.08, -0.38, 0.06);
    ag.add(bicep);

    // Massive oversized glowing thunder-fist
    const fist = mkMesh(GEO.dodeca, goldMat, true, false);
    fist.scale.set(0.44, 0.42, 0.46);
    fist.position.set(side * 0.12, -1.04, 0.18);
    ag.add(fist);
    trackGlow(gm, fist, 2.1);

    const band = mkMesh(GEO.box, armorSilver);
    band.scale.set(0.56, 0.18, 0.56);
    band.position.set(side * 0.12, -0.78, 0.14);
    ag.add(band);

    // Orbiting energy ring around each thunder-fist
    const ring = mkMesh(GEO.torusThin, whiteGold, false, false);
    ring.scale.setScalar(0.56);
    ring.position.set(side * 0.12, -1.02, 0.18);
    ring.rotation.x = Math.PI * 0.42;
    ring.rotation.y = side * 0.3;
    ag.add(ring);
    p.wisps.push(ring);
    trackGlow(gm, ring, 2.6);

    return ag;
  };
  p.leftArm = buildThunderArm(-1);
  p.rightArm = buildThunderArm(1);

  // Thick column legs grounded cleanly at y=0
  const buildTitanLeg = (side) => {
    const lg = new THREE.Group();
    lg.position.set(side * 0.54, 0.72, -0.06);
    const leg = mkMesh(GEO.cylTaper, titanFur);
    leg.scale.set(0.28, 0.64, 0.3);
    leg.position.set(0, -0.32, 0);
    lg.add(leg);
    const shin = mkMesh(GEO.box, armorSilver);
    shin.scale.set(0.32, 0.24, 0.34);
    shin.position.set(0, -0.44, 0.08);
    lg.add(shin);
    const foot = mkMesh(GEO.box, titanFur);
    foot.scale.set(0.36, 0.16, 0.5);
    foot.position.set(0, -0.64, 0.12);
    lg.add(foot);
    return lg;
  };
  p.leftLeg = buildTitanLeg(-1);
  p.rightLeg = buildTitanLeg(1);

  return finalizeCreature(group, 'primate', stage, p);
}

// =========================================================================
// PANGOLIN — Razor-Roll
// =========================================================================
function buildPangolinBall(stage) {
  const ball = new THREE.Group();
  const isS3 = stage === 3;
  const isS2 = stage === 2;
  const baseColor = isS3 ? 0x2f3640 : (isS2 ? 0x5c6878 : 0xc99652);
  const accentColor = isS3 ? 0x00e5ff : (isS2 ? 0x38bdf8 : 0xe3b470);
  const baseMat = makeMat(baseColor, {
    roughness: isS3 ? 0.32 : 0.5,
    metalness: isS3 ? 0.72 : (isS2 ? 0.38 : 0.12),
    flatShading: true,
  });
  const glowMat = makeGlowMat(accentColor, isS3 ? 2.2 : 1.0);

  const core = mkMesh(GEO.dodeca, baseMat);
  core.scale.setScalar(0.88);
  ball.add(core);

  if (isS3) {
    // Center sawblade cutting edge around rolling sphere!
    const sb = mkMesh(getSawbladeGeo(), makeMat(0xd6e2f0, { roughness: 0.22, metalness: 0.85 }));
    sb.scale.set(1.2, 1.24, 1.24);
    ball.add(sb);
    const ring = mkMesh(GEO.torusThin, glowMat, false, false);
    ring.rotation.y = Math.PI / 2;
    ring.scale.setScalar(0.95);
    ball.add(ring);
  } else {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const spike = mkMesh(GEO.cone6, i % 2 === 0 ? baseMat : glowMat);
      spike.scale.set(0.24, 0.42, 0.2);
      spike.position.set(0, Math.sin(a) * 0.86, Math.cos(a) * 0.86);
      spike.rotation.x = a + Math.PI / 2;
      ball.add(spike);
    }
  }
  ball.position.set(0, 0.96, 0);
  return ball;
}

function buildPangolin(stage) {
  const group = new THREE.Group();
  const p = createPartsContainer();
  const gm = p.glowMeshes;
  p.ballGroup = buildPangolinBall(stage);

  if (stage === 1) {
    // Shy round pinecone-scaled baby pangolin
    const scaleMat = makeMat(0xc8924d, { roughness: 0.55, flatShading: true });
    const scaleAlt = makeMat(0xdea963, { roughness: 0.5, flatShading: true });
    const bellyMat = makeMat(0xf5e2c1, { roughness: 0.68 });

    p.body.position.set(0, 0.52, 0);
    const torso = mkMesh(GEO.sphere12, bellyMat);
    torso.scale.set(0.64, 0.52, 0.82);
    p.body.add(torso);

    // Layered pinecone scales wrapping the rounded back
    for (let row = 0; row < 4; row++) {
      const zPos = 0.36 - row * 0.26;
      const cols = row === 1 || row === 2 ? 4 : 3;
      for (let c = 0; c < cols; c++) {
        const frac = cols === 1 ? 0 : (c / (cols - 1) - 0.5) * 2;
        const sc = mkMesh(GEO.cone6, (row + c) % 2 === 0 ? scaleMat : scaleAlt);
        sc.scale.set(0.24, 0.34, 0.08);
        sc.position.set(frac * 0.38, 0.44 - Math.abs(frac) * 0.16, zPos);
        sc.rotation.x = -1.12;
        sc.rotation.z = frac * -0.45;
        p.body.add(sc);
      }
    }

    // Sweet head with long cute snout
    p.head.position.set(0, 0.62, 0.72);
    const skull = mkMesh(GEO.sphere12, scaleAlt);
    skull.scale.set(0.32, 0.28, 0.34);
    p.head.add(skull);

    const snout = mkMesh(GEO.cone8, bellyMat);
    snout.scale.set(0.18, 0.48, 0.16);
    snout.rotation.x = Math.PI * 0.56;
    snout.position.set(0, -0.06, 0.34);
    p.head.add(snout);

    const nose = mkMesh(GEO.sphere8, makeMat(0x3a261a), false, false);
    nose.scale.setScalar(0.06);
    nose.position.set(0, -0.1, 0.58);
    p.head.add(nose);

    for (const s of [-1, 1]) {
      const eye = createCuteEye(0.105, 0x261a0e, true);
      eye.position.set(s * 0.2, 0.08, 0.2);
      eye.rotation.y = s * 0.5;
      p.head.add(eye);
    }

    // Cute digging paws reaching y=0
    const buildPaw = (x, z, side) => {
      const lg = new THREE.Group();
      lg.position.set(x, 0.32, z);
      const leg = mkMesh(GEO.cyl8, bellyMat);
      leg.scale.set(0.13, 0.28, 0.13);
      leg.position.set(0, -0.15, 0);
      lg.add(leg);
      const paw = mkMesh(GEO.sphere8, scaleMat);
      paw.scale.set(0.15, 0.08, 0.19);
      paw.position.set(0, -0.27, 0.06);
      lg.add(paw);
      return lg;
    };
    p.leftArm = buildPaw(-0.42, 0.36, -1);
    p.rightArm = buildPaw(0.42, 0.36, 1);
    p.leftLeg = buildPaw(-0.42, -0.32, -1);
    p.rightLeg = buildPaw(0.42, -0.32, 1);

    // Curling scaled tail
    p.tail.position.set(0, 0.44, -0.74);
    for (let i = 0; i < 4; i++) {
      const r = 0.28 - i * 0.045;
      const seg = mkMesh(GEO.cone6, i % 2 === 0 ? scaleMat : scaleAlt);
      seg.scale.set(r, 0.36, r * 0.72);
      seg.position.set(0, -i * 0.06 + (i === 3 ? 0.06 : 0), -i * 0.22);
      seg.rotation.x = -Math.PI * 0.56;
      p.tail.add(seg);
    }

    return finalizeCreature(group, 'pangolin', stage, p);
  }

  if (stage === 2) {
    // Armored plate-runner
    const plateMat = makeMat(0x525d6d, { roughness: 0.4, metalness: 0.45, flatShading: true });
    const bronzeMat = makeMat(0x9e7d52, { roughness: 0.42, metalness: 0.38, flatShading: true });
    const blueGlow = makeGlowMat(0x38bdf8, 1.8);

    p.body.position.set(0, 0.72, 0);
    const torso = mkMesh(GEO.dodeca, plateMat);
    torso.scale.set(0.72, 0.54, 0.9);
    torso.rotation.x = 0.14;
    p.body.add(torso);

    // Raised armored dorsal keel plates with steel-blue seams
    p.dorsal.position.set(0, 1.12, 0);
    for (let i = 0; i < 5; i++) {
      const keel = mkMesh(GEO.box, i % 2 === 0 ? bronzeMat : plateMat);
      keel.scale.set(0.14, 0.32, 0.36);
      keel.position.set(0, 0.14 - Math.abs(i - 2) * 0.05, 0.46 - i * 0.26);
      keel.rotation.x = -0.35;
      p.dorsal.add(keel);

      const seam = mkMesh(GEO.box, blueGlow, false, false);
      seam.scale.set(0.56, 0.045, 0.08);
      seam.position.set(0, -0.04, 0.42 - i * 0.24);
      p.dorsal.add(seam);
      trackGlow(gm, seam, 1.6);
    }

    // Armored head & tapered snout
    p.head.position.set(0, 0.86, 0.82);
    const helm = mkMesh(GEO.dodeca, plateMat);
    helm.scale.set(0.36, 0.3, 0.42);
    p.head.add(helm);

    const snout = mkMesh(GEO.cone6, bronzeMat);
    snout.scale.set(0.22, 0.58, 0.2);
    snout.rotation.x = Math.PI * 0.54;
    snout.position.set(0, -0.04, 0.42);
    p.head.add(snout);

    for (const s of [-1, 1]) {
      const eye = createFierceEye(0.085, 0x38bdf8, gm, { browColor: 0x2c333d, browTilt: s * -0.32 });
      eye.position.set(s * 0.24, 0.1, 0.22);
      eye.rotation.y = s * 0.4;
      p.head.add(eye);
    }

    // Clawed gauntlets reaching y=0
    const buildArm = (side) => {
      const ag = new THREE.Group();
      ag.position.set(side * 0.62, 0.58, 0.42);
      const upper = mkMesh(GEO.cylTaper, plateMat);
      upper.scale.set(0.16, 0.44, 0.16);
      upper.position.set(side * 0.06, -0.22, 0.04);
      ag.add(upper);

      const gauntlet = mkMesh(GEO.box, bronzeMat);
      gauntlet.scale.set(0.26, 0.16, 0.3);
      gauntlet.position.set(side * 0.1, -0.5, 0.1);
      ag.add(gauntlet);

      for (let c = -1; c <= 1; c++) {
        const claw = mkMesh(GEO.cone6, blueGlow, false, false);
        claw.scale.set(0.045, 0.22, 0.045);
        claw.position.set(side * 0.1 + c * 0.085, -0.5, 0.32);
        claw.rotation.x = Math.PI * 0.52;
        ag.add(claw);
        trackGlow(gm, claw, 1.5);
      }
      return ag;
    };
    p.leftArm = buildArm(-1);
    p.rightArm = buildArm(1);

    const buildLeg = (side) => {
      const lg = new THREE.Group();
      lg.position.set(side * 0.56, 0.5, -0.34);
      const leg = mkMesh(GEO.cylTaper, plateMat);
      leg.scale.set(0.18, 0.42, 0.2);
      leg.position.set(0, -0.2, 0);
      lg.add(leg);
      const foot = mkMesh(GEO.box, bronzeMat);
      foot.scale.set(0.26, 0.12, 0.34);
      foot.position.set(0, -0.44, 0.08);
      lg.add(foot);
      return lg;
    };
    p.leftLeg = buildLeg(-1);
    p.rightLeg = buildLeg(1);

    // Bladed armored tail
    p.tail.position.set(0, 0.62, -0.82);
    for (let i = 0; i < 4; i++) {
      const r = 0.26 - i * 0.04;
      const seg = mkMesh(GEO.box, i % 2 === 0 ? plateMat : bronzeMat);
      seg.scale.set(r * 1.4, r * 0.9, 0.34);
      seg.position.set(0, -i * 0.04, -i * 0.28);
      p.tail.add(seg);
    }

    return finalizeCreature(group, 'pangolin', stage, p);
  }

  // Stage 3 — Massive Metallic Sawblade Colossus
  const gunmetal = makeMat(0x2d343e, { roughness: 0.3, metalness: 0.72, flatShading: true });
  const chrome = makeMat(0xcfd9e6, { roughness: 0.18, metalness: 0.88, flatShading: true });
  const electricBlue = makeGlowMat(0x00e5ff, 2.4, { roughness: 0.18 });
  const deepBlue = makeGlowMat(0x0077ff, 2.0, { roughness: 0.22 });

  p.body.position.set(0, 1.06, 0);
  const hull = mkMesh(GEO.dodeca, gunmetal);
  hull.scale.set(0.92, 0.78, 1.02);
  hull.rotation.x = 0.12;
  p.body.add(hull);

  // Chrome side armor flanges + electric-blue kinetic vents
  for (const s of [-1, 1]) {
    const flank = mkMesh(GEO.box, chrome);
    flank.scale.set(0.24, 0.38, 1.12);
    flank.position.set(s * 0.84, 0.14, 0);
    flank.rotation.z = s * 0.35;
    p.body.add(flank);

    for (let v = 0; v < 3; v++) {
      const vent = mkMesh(GEO.box, electricBlue, false, false);
      vent.scale.set(0.1, 0.28, 0.14);
      vent.position.set(s * 0.92, -0.02, 0.32 - v * 0.32);
      vent.rotation.z = s * 0.2;
      p.body.add(vent);
      trackGlow(gm, vent, 2.4);
    }
  }

  // GIANT SPINNING CIRCULAR SAWBLADE CREST down its spine!
  p.dorsal.position.set(0, 1.72, 0);
  const mainSaw = createSawblade(0.76, chrome, gunmetal, electricBlue, gm);
  mainSaw.position.set(0, 0.22, 0.04);
  p.dorsal.add(mainSaw);
  p.sawblades.push(mainSaw);

  const frontSaw = createSawblade(0.48, chrome, gunmetal, deepBlue, gm);
  frontSaw.position.set(0, -0.02, 0.74);
  p.dorsal.add(frontSaw);
  p.sawblades.push(frontSaw);

  const rearSaw = createSawblade(0.56, chrome, gunmetal, electricBlue, gm);
  rearSaw.position.set(0, 0.02, -0.74);
  p.dorsal.add(rearSaw);
  p.sawblades.push(rearSaw);

  // Armored mech-pangolin head & electric visor
  p.head.position.set(0, 1.18, 0.96);
  const helm = mkMesh(GEO.dodeca, gunmetal);
  helm.scale.set(0.46, 0.34, 0.48);
  p.head.add(helm);

  const visor = mkMesh(GEO.box, electricBlue, false, false);
  visor.scale.set(0.56, 0.09, 0.18);
  visor.position.set(0, 0.08, 0.38);
  p.head.add(visor);
  trackGlow(gm, visor, 2.6);

  const beak = mkMesh(GEO.cone6, chrome);
  beak.scale.set(0.26, 0.56, 0.22);
  beak.rotation.x = Math.PI * 0.55;
  beak.position.set(0, -0.08, 0.44);
  p.head.add(beak);

  // Huge armored gauntlets reaching y=0
  const buildColossusArm = (side) => {
    const ag = new THREE.Group();
    ag.position.set(side * 0.92, 0.88, 0.42);
    const pauldron = mkMesh(GEO.dodeca, chrome);
    pauldron.scale.set(0.32, 0.28, 0.34);
    ag.add(pauldron);

    const arm = mkMesh(GEO.cylTaper, gunmetal);
    arm.scale.set(0.22, 0.62, 0.22);
    arm.position.set(side * 0.1, -0.36, 0.08);
    ag.add(arm);

    const gauntlet = mkMesh(GEO.box, chrome);
    gauntlet.scale.set(0.34, 0.24, 0.42);
    gauntlet.position.set(side * 0.12, -0.74, 0.18);
    ag.add(gauntlet);

    for (let c = -1; c <= 1; c++) {
      const blade = mkMesh(GEO.cone6, electricBlue, false, false);
      blade.scale.set(0.055, 0.32, 0.055);
      blade.position.set(side * 0.12 + c * 0.11, -0.74, 0.46);
      blade.rotation.x = Math.PI * 0.52;
      ag.add(blade);
      trackGlow(gm, blade, 2.2);
    }
    return ag;
  };
  p.leftArm = buildColossusArm(-1);
  p.rightArm = buildColossusArm(1);

  const buildColossusLeg = (side) => {
    const lg = new THREE.Group();
    lg.position.set(side * 0.66, 0.72, -0.36);
    const leg = mkMesh(GEO.cylTaper, gunmetal);
    leg.scale.set(0.26, 0.6, 0.28);
    leg.position.set(0, -0.3, 0);
    lg.add(leg);
    const foot = mkMesh(GEO.box, chrome);
    foot.scale.set(0.36, 0.16, 0.48);
    foot.position.set(0, -0.64, 0.12);
    lg.add(foot);
    return lg;
  };
  p.leftLeg = buildColossusLeg(-1);
  p.rightLeg = buildColossusLeg(1);

  // Heavy armored tail-mace
  p.tail.position.set(0, 0.86, -0.92);
  for (let i = 0; i < 4; i++) {
    const seg = mkMesh(GEO.box, i % 2 === 0 ? gunmetal : chrome);
    seg.scale.set(0.32 - i * 0.03, 0.24 - i * 0.02, 0.36);
    seg.position.set(0, -i * 0.05, -i * 0.3);
    p.tail.add(seg);
  }
  const maceHead = mkMesh(GEO.dodeca, gunmetal);
  maceHead.scale.setScalar(0.38);
  maceHead.position.set(0, -0.18, -1.32);
  p.tail.add(maceHead);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const sp = mkMesh(GEO.cone6, electricBlue, false, false);
    sp.scale.set(0.08, 0.32, 0.08);
    sp.position.set(Math.cos(a) * 0.38, -0.18 + Math.sin(a) * 0.38, -1.32);
    sp.rotation.z = a - Math.PI / 2;
    p.tail.add(sp);
    trackGlow(gm, sp, 2.3);
  }

  return finalizeCreature(group, 'pangolin', stage, p);
}

// =========================================================================
// PUBLIC API: createCreatureMesh
// =========================================================================
export function createCreatureMesh(classId = 'dragon', stage = 1) {
  const s = Math.max(1, Math.min(3, Math.round(stage || 1)));
  switch (classId) {
    case 'frog':
      return buildFrog(s);
    case 'primate':
      return buildPrimate(s);
    case 'pangolin':
      return buildPangolin(s);
    case 'dragon':
    default:
      return buildDragon(s);
  }
}

// =========================================================================
// PUBLIC API: updateCreatureAnimation
// =========================================================================
export function updateCreatureAnimation(mesh, state = {}, dt = 0.016) {
  if (!mesh || !mesh.userData || !mesh.userData.parts) return;
  const { parts, classId, stage, matCache } = mesh.userData;
  const speed = Math.max(0, Math.min(1, state.speed ?? 0));
  const moving = Boolean(state.moving || speed > 0.06);
  const grounded = state.grounded !== false;
  const attackTimer = Math.max(0, state.attackTimer ?? 0);
  const attackType = state.attackType ?? 0;
  const hurtTimer = Math.max(0, state.hurtTimer ?? 0);
  const dead = Boolean(state.dead);
  const cloaked = Boolean(state.cloaked);
  const rolling = Boolean(state.rolling);
  const burrowed = Boolean(state.burrowed);
  const shielding = Boolean(state.shielding);
  const t = state.time ?? performance.now() * 0.001;

  // Toggle normal body vs Pangolin wrecking-ball sphere
  const showBall = rolling && Boolean(parts.ballGroup);
  if (parts.ballGroup) {
    parts.ballGroup.visible = showBall;
    for (const op of parts.originalParts) op.visible = !showBall;
    if (showBall) {
      parts.ballGroup.rotation.x += dt * (11 + speed * 14);
      parts.ballGroup.position.y = (parts.ballGroup.userData.basePos?.y ?? 0.96) + Math.abs(Math.sin(t * 14)) * 0.14;
    }
  }

  // Restore base transforms gently
  const resetObj = (obj) => {
    if (!obj || !obj.userData.basePos) return;
    obj.position.copy(obj.userData.basePos);
    obj.rotation.copy(obj.userData.baseRot);
    obj.scale.copy(obj.userData.baseScale);
  };
  if (!showBall) {
    resetObj(parts.body);
    resetObj(parts.head);
    resetObj(parts.jaw);
    resetObj(parts.leftArm);
    resetObj(parts.rightArm);
    resetObj(parts.leftLeg);
    resetObj(parts.rightLeg);
    resetObj(parts.tail);
    resetObj(parts.dorsal);
  }

  // Idle breathing & subtle bounce
  const breath = Math.sin(t * (2.6 + stage * 0.25));
  const walkFreq = 7.5 + speed * 6.5;
  const walkPhase = t * walkFreq;
  const stride = moving && grounded ? Math.sin(walkPhase) * (0.28 + speed * 0.34) : 0;
  const hop = moving && grounded ? Math.abs(Math.sin(walkPhase)) * (classId === 'frog' ? 0.24 : 0.09) * speed : 0;

  if (!showBall && !dead) {
    if (parts.body) {
      parts.body.scale.y *= 1 + breath * 0.035;
      parts.body.scale.x *= 1 - breath * 0.02;
      parts.body.position.y += hop + (breath * 0.025);
      if (moving && grounded) {
        parts.body.rotation.z += Math.sin(walkPhase) * 0.055 * speed;
        parts.body.rotation.x += 0.08 * speed;
      }
    }

    if (parts.head) {
      parts.head.position.y += hop + breath * 0.035;
      parts.head.rotation.x += Math.sin(t * 2.2) * 0.04;
      if (moving) parts.head.rotation.y += Math.sin(walkPhase * 0.5) * 0.08 * speed;
    }

    if (parts.dorsal) {
      parts.dorsal.position.y += hop + breath * 0.03;
    }

    // Walk/run limb cycles
    if (grounded) {
      if (parts.leftArm) parts.leftArm.rotation.x += stride;
      if (parts.rightArm) parts.rightArm.rotation.x -= stride;
      if (parts.leftLeg) parts.leftLeg.rotation.x -= stride;
      if (parts.rightLeg) parts.rightLeg.rotation.x += stride;
    } else {
      // Airborne jump tuck
      if (parts.leftArm) parts.leftArm.rotation.x -= 0.55;
      if (parts.rightArm) parts.rightArm.rotation.x -= 0.55;
      if (parts.leftLeg) parts.leftLeg.rotation.x += 0.48;
      if (parts.rightLeg) parts.rightLeg.rotation.x += 0.48;
    }

    // Tail sway
    if (parts.tail) {
      parts.tail.rotation.y += Math.sin(t * (moving ? 8.5 : 3.2)) * (moving ? 0.28 : 0.14);
      parts.tail.position.y += hop * 0.6;
    }

    // Jaw idle gentle pant
    if (parts.jaw) {
      parts.jaw.rotation.x += 0.06 + Math.max(0, breath) * 0.07;
    }

    // Attack animations (lunge, roar/beam, slam/flurry)
    if (attackTimer > 0) {
      const punch = Math.sin(Math.min(1, attackTimer * 3.5) * Math.PI);
      if (attackType === 1) {
        if (parts.body) parts.body.rotation.x += 0.28 * punch;
        if (parts.head) {
          parts.head.position.z += 0.28 * punch;
          parts.head.rotation.x += 0.18 * punch;
        }
        if (parts.jaw) parts.jaw.rotation.x += 0.58 * punch;
        if (parts.leftArm) parts.leftArm.rotation.x -= 0.85 * punch;
        if (parts.rightArm) parts.rightArm.rotation.x -= 0.85 * punch;
      } else if (attackType === 2) {
        // Wide jaw beam / roar / throw
        if (parts.head) {
          parts.head.rotation.x -= 0.15 * punch;
          parts.head.position.z += 0.2 * punch;
        }
        if (parts.jaw) parts.jaw.rotation.x += 0.72 * punch;
        if (parts.rightArm) parts.rightArm.rotation.x -= 1.15 * punch;
      } else if (attackType === 3) {
        // Big slam / flurry / ambush
        if (parts.body) parts.body.rotation.x += 0.35 * punch;
        if (parts.leftArm) parts.leftArm.rotation.x -= 1.25 * punch;
        if (parts.rightArm) parts.rightArm.rotation.x -= 1.25 * punch;
      } else {
        if (parts.head) parts.head.position.z += 0.2 * punch;
        if (parts.jaw) parts.jaw.rotation.x += 0.4 * punch;
      }
    }

    // Shielding hunker pose
    if (shielding) {
      if (parts.body) parts.body.position.y -= 0.18;
      if (parts.head) parts.head.position.y -= 0.2;
      if (parts.leftArm) parts.leftArm.rotation.x -= 0.7;
      if (parts.rightArm) parts.rightArm.rotation.x -= 0.7;
    }

    // Hurt flinch tilt
    if (hurtTimer > 0) {
      const shake = Math.sin(t * 48) * 0.14 * Math.min(1, hurtTimer * 4);
      if (parts.body) parts.body.rotation.z += shake;
      if (parts.head) parts.head.rotation.x -= 0.22;
    }

    // Burrowed sink underground
    if (burrowed) {
      const sinkY = -0.95;
      for (const op of parts.originalParts) {
        op.position.y += sinkY;
      }
    }
  } else if (dead && !showBall) {
    // Dramatic collapse on KO
    if (parts.body) {
      parts.body.rotation.z = Math.PI * 0.48;
      parts.body.position.y = 0.32;
    }
    if (parts.head) {
      parts.head.rotation.z = Math.PI * 0.38;
      parts.head.position.y = 0.34;
    }
    if (parts.leftArm) parts.leftArm.rotation.z = 0.6;
    if (parts.rightArm) parts.rightArm.rotation.z = -0.6;
  }

  // Spin Stage 3 Pangolin sawblades continuously!
  if (parts.sawblades && parts.sawblades.length > 0) {
    const spinRate = (rolling ? 22 : (moving ? 12 : 6.5)) + (attackTimer > 0 ? 10 : 0);
    for (let i = 0; i < parts.sawblades.length; i++) {
      parts.sawblades[i].rotation.x += dt * (i % 2 === 0 ? spinRate : -spinRate * 1.15);
    }
  }

  // Animate floating wisps & thunder-fist rings
  if (parts.wisps && parts.wisps.length > 0) {
    for (let i = 0; i < parts.wisps.length; i++) {
      const w = parts.wisps[i];
      if (!w.userData.basePos) continue;
      if (classId === 'primate' && stage === 3) {
        w.rotation.z += dt * 4.5;
        w.rotation.x += dt * 2.2;
      } else {
        const bp = w.userData.basePos;
        const a = t * 1.8 + i * 2.1;
        w.position.x = bp.x + Math.cos(a) * 0.14;
        w.position.y = bp.y + Math.sin(t * 3.1 + i * 1.7) * 0.16;
        w.position.z = bp.z + Math.sin(a) * 0.14;
        w.rotation.y += dt * 2.4;
      }
    }
  }

  // Pulse emissive glow meshes smoothly
  if (parts.glowMeshes && parts.glowMeshes.length > 0) {
    const pulse = 0.85 + Math.sin(t * 4.2) * 0.22;
    const boost = attackTimer > 0 ? 1.45 : (hurtTimer > 0 ? 1.8 : 1.0);
    for (let i = 0; i < parts.glowMeshes.length; i++) {
      const g = parts.glowMeshes[i];
      if (g.mat) {
        g.mat.emissiveIntensity = g.base * pulse * boost;
      }
    }
  }

  // Handle cloaked translucency & hurt flash
  if (matCache) {
    const isHurt = hurtTimer > 0.04;
    if (cloaked !== mesh.userData.prevCloaked || isHurt !== mesh.userData.wasHurt) {
      for (const entry of matCache) {
        if (cloaked) {
          entry.mat.transparent = true;
          entry.mat.opacity = Math.min(entry.baseOpacity, 0.24);
        } else {
          entry.mat.transparent = entry.baseTransparent;
          entry.mat.opacity = entry.baseOpacity;
        }
        if (entry.baseEmissive && isHurt) {
          entry.mat.emissive.setHex(0xffffff);
        } else if (entry.baseEmissive) {
          entry.mat.emissive.copy(entry.baseEmissive);
        }
      }
      mesh.userData.prevCloaked = cloaked;
      mesh.userData.wasHurt = isHurt;
    }
  }
}

// =========================================================================
// FOOD MESHES: 'berry' | 'crystal'
// =========================================================================
export function createFoodMesh(type = 'berry') {
  const g = new THREE.Group();
  if (type === 'crystal') {
    const mat = makeGlowMat(0x45e6ff, 1.35, { roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.92 });
    const coreMat = makeGlowMat(0xd6fbff, 2.0, { roughness: 0.1 });

    const center = mkMesh(GEO.octa, mat, true, false);
    center.scale.set(0.32, 0.72, 0.32);
    center.position.y = 0.78;
    g.add(center);

    const inner = mkMesh(GEO.octa, coreMat, false, false);
    inner.scale.set(0.14, 0.36, 0.14);
    inner.position.y = 0.78;
    g.add(inner);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const side = mkMesh(GEO.octa, mat, false, false);
      side.scale.set(0.17, 0.42, 0.17);
      side.position.set(Math.cos(a) * 0.28, 0.56, Math.sin(a) * 0.28);
      side.rotation.z = Math.cos(a) * -0.45;
      side.rotation.x = Math.sin(a) * 0.45;
      g.add(side);
    }

    const halo = mkMesh(GEO.torusThin, coreMat, false, false);
    halo.rotation.x = Math.PI / 2;
    halo.scale.setScalar(0.55);
    halo.position.y = 0.55;
    g.add(halo);
  } else {
    // Juicy glowing berry cluster
    const berryMat = makeGlowMat(0xff52d9, 0.95, { roughness: 0.18, metalness: 0.08 });
    const leafMat = makeMat(0x4de074, { roughness: 0.45 });
    const offsets = [
      [0, 0.52, 0, 0.3],
      [0.24, 0.4, 0.14, 0.22],
      [-0.22, 0.42, 0.12, 0.23],
      [0.08, 0.38, -0.24, 0.22],
      [-0.14, 0.72, -0.06, 0.2],
    ];
    for (const [ox, oy, oz, r] of offsets) {
      const b = mkMesh(GEO.sphere12, berryMat, true, false);
      b.scale.setScalar(r);
      b.position.set(ox, oy, oz);
      g.add(b);
    }
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leaf = mkMesh(GEO.cone6, leafMat, false, false);
      leaf.scale.set(0.14, 0.32, 0.06);
      leaf.position.set(Math.cos(a) * 0.14, 0.88, Math.sin(a) * 0.14);
      leaf.rotation.x = Math.PI * 0.45;
      leaf.rotation.z = -a;
      g.add(leaf);
    }
  }
  g.userData = { type };
  return g;
}

// =========================================================================
// CRITTER MESHES: 'beetle' | 'fish' | 'slime'
// =========================================================================
export function createCritterMesh(type = 'beetle') {
  const g = new THREE.Group();
  if (type === 'fish') {
    const bodyMat = makeGlowMat(0xff9f43, 0.65, { roughness: 0.25, metalness: 0.2 });
    const finMat = makeMat(0xffeaa7, { roughness: 0.35, transparent: true, opacity: 0.9 });
    const body = mkMesh(GEO.sphere12, bodyMat);
    body.scale.set(0.32, 0.38, 0.62);
    body.position.y = 0.68;
    g.add(body);

    const tail = mkMesh(GEO.cone6, finMat);
    tail.scale.set(0.08, 0.48, 0.36);
    tail.rotation.x = -Math.PI / 2;
    tail.position.set(0, 0.68, -0.72);
    g.add(tail);

    const dorsal = mkMesh(GEO.cone6, finMat);
    dorsal.scale.set(0.06, 0.32, 0.28);
    dorsal.position.set(0, 1.04, -0.04);
    dorsal.rotation.x = -0.35;
    g.add(dorsal);

    for (const s of [-1, 1]) {
      const eye = createCuteEye(0.09, 0x101820, false);
      eye.position.set(s * 0.22, 0.76, 0.36);
      eye.rotation.y = s * 0.6;
      g.add(eye);
      const fin = mkMesh(GEO.box, finMat);
      fin.scale.set(0.28, 0.04, 0.18);
      fin.position.set(s * 0.36, 0.6, 0.06);
      fin.rotation.z = s * -0.4;
      g.add(fin);
    }
    g.userData = { type, tail };
    return g;
  }

  if (type === 'slime') {
    const outerMat = new THREE.MeshToonMaterial({
      color: 0x38ef7d,
      gradientMap: createToonGradientMap(),
      emissive: 0x11998e,
      emissiveIntensity: 0.5,
      transparent: true,
      opacity: 0.78,
    });
    const coreMat = makeGlowMat(0xe8ff6e, 1.8);
    const dome = mkMesh(GEO.sphere16, outerMat);
    dome.scale.set(0.62, 0.52, 0.62);
    dome.position.y = 0.44;
    g.add(dome);

    const core = mkMesh(GEO.octa, coreMat, false, false);
    core.scale.setScalar(0.22);
    core.position.set(0, 0.42, 0);
    g.add(core);

    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(GEO.sphere8, new THREE.MeshBasicMaterial({ color: 0x0b221e }));
      eye.scale.setScalar(0.075);
      eye.position.set(s * 0.19, 0.5, 0.54);
      g.add(eye);
      const shine = new THREE.Mesh(GEO.sphere8, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      shine.scale.setScalar(0.03);
      shine.position.set(s * 0.17, 0.53, 0.6);
      g.add(shine);
    }
    g.userData = { type, dome };
    return g;
  }

  // Default: 'beetle'
  const shellMat = makeMat(0x2ecc71, { roughness: 0.22, metalness: 0.55 });
  const goldMat = makeMat(0xf1c40f, { roughness: 0.3, metalness: 0.6 });
  const darkMat = makeMat(0x1f2a24, { roughness: 0.6 });

  const shell = mkMesh(GEO.sphere12, shellMat);
  shell.scale.set(0.46, 0.32, 0.58);
  shell.position.y = 0.38;
  g.add(shell);

  const head = mkMesh(GEO.sphere8, goldMat);
  head.scale.set(0.28, 0.2, 0.24);
  head.position.set(0, 0.32, 0.5);
  g.add(head);

  const horn = mkMesh(GEO.cone6, goldMat);
  horn.scale.set(0.06, 0.34, 0.06);
  horn.position.set(0, 0.48, 0.64);
  horn.rotation.x = 0.65;
  g.add(horn);

  for (const s of [-1, 1]) {
    const eye = createCuteEye(0.07, 0x0a0a0f, false);
    eye.position.set(s * 0.16, 0.38, 0.64);
    g.add(eye);
    for (let i = 0; i < 3; i++) {
      const leg = mkMesh(GEO.box, darkMat);
      leg.scale.set(0.28, 0.06, 0.06);
      leg.position.set(s * 0.48, 0.16, 0.26 - i * 0.26);
      leg.rotation.z = s * -0.45;
      g.add(leg);
    }
  }
  g.userData = { type };
  return g;
}

// =========================================================================
// ALPHA PREY MESH — Imposing giant glowing NPC beast with horn crown
// =========================================================================
export function createAlphaPreyMesh() {
  const g = new THREE.Group();
  const bodyMat = makeMat(0x2d1438, { roughness: 0.36, metalness: 0.42, flatShading: true });
  const armorMat = makeMat(0xc48b2d, { roughness: 0.32, metalness: 0.65, flatShading: true });
  const coreGlow = makeGlowMat(0xff3e7f, 2.4, { roughness: 0.18 });
  const goldGlow = makeGlowMat(0xffd166, 2.2, { roughness: 0.2 });

  const body = mkMesh(GEO.dodeca, bodyMat);
  body.scale.set(1.25, 1.05, 1.65);
  body.position.set(0, 1.95, 0);
  g.add(body);

  // Pulsing exposed core on chest & back
  const core = mkMesh(GEO.octa, coreGlow, false, false);
  core.scale.set(0.56, 0.68, 0.56);
  core.position.set(0, 2.15, 0.55);
  g.add(core);

  const halo = mkMesh(GEO.torusThin, goldGlow, false, false);
  halo.scale.setScalar(1.45);
  halo.position.set(0, 2.95, -0.3);
  g.add(halo);

  // Regal head + massive glowing antler/horn crown
  const head = new THREE.Group();
  head.position.set(0, 3.05, 1.48);
  const skull = mkMesh(GEO.dodeca, bodyMat);
  skull.scale.set(0.68, 0.56, 0.85);
  head.add(skull);

  const crest = mkMesh(GEO.box, armorMat);
  crest.scale.set(0.95, 0.24, 0.65);
  crest.position.set(0, 0.44, 0.08);
  head.add(crest);

  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(GEO.sphere8, goldGlow);
    eye.scale.set(0.18, 0.12, 0.14);
    eye.position.set(s * 0.44, 0.14, 0.54);
    head.add(eye);

    // Tall curved antler crown
    const mainAntler = mkMesh(GEO.cone6, goldGlow);
    mainAntler.scale.set(0.16, 1.85, 0.16);
    mainAntler.position.set(s * 0.66, 1.12, -0.22);
    mainAntler.rotation.z = -s * 0.48;
    mainAntler.rotation.x = -0.22;
    head.add(mainAntler);

    const tine = mkMesh(GEO.cone6, coreGlow);
    tine.scale.set(0.1, 0.92, 0.1);
    tine.position.set(s * 1.12, 1.38, 0.14);
    tine.rotation.z = -s * 0.72;
    tine.rotation.x = 0.4;
    head.add(tine);
  }
  g.add(head);

  // Four stout armored pillar legs reaching y=0
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = mkMesh(GEO.cylTaper, bodyMat);
      leg.scale.set(0.32, 1.45, 0.32);
      leg.position.set(sx * 0.88, 0.78, sz * 0.92);
      g.add(leg);
      const hoof = mkMesh(GEO.box, armorMat);
      hoof.scale.set(0.46, 0.24, 0.56);
      hoof.position.set(sx * 0.88, 0.12, sz * 0.92 + 0.08);
      g.add(hoof);
    }
  }

  // Flowing glowing tail banner
  const tail = mkMesh(GEO.cone6, coreGlow, false, false);
  tail.scale.set(0.28, 1.9, 0.18);
  tail.position.set(0, 1.9, -2.1);
  tail.rotation.x = -Math.PI * 0.58;
  g.add(tail);

  g.userData = { core, halo, head, classColors: CLASSES ? true : false };
  return g;
}

// =========================================================================
// SHRINE MESH — Ornate stone pedestal + levitating rune crystal + halo
// =========================================================================
export function createShrineMesh() {
  const g = new THREE.Group();
  const stoneMat = makeMat(0x3a404f, { roughness: 0.78, metalness: 0.12, flatShading: true });
  const trimMat = makeMat(0xc4a45a, { roughness: 0.35, metalness: 0.65 });
  const runeGlow = makeGlowMat(0x45f3ff, 2.3, { roughness: 0.15 });
  const goldGlow = makeGlowMat(0xffc947, 2.0, { roughness: 0.2 });

  // Stepped circular pedestal
  const base1 = mkMesh(GEO.cyl8, stoneMat);
  base1.scale.set(2.35, 0.45, 2.35);
  base1.position.y = 0.225;
  g.add(base1);

  const base2 = mkMesh(GEO.cyl8, stoneMat);
  base2.scale.set(1.65, 0.55, 1.65);
  base2.position.y = 0.72;
  g.add(base2);

  const trim = mkMesh(GEO.torusThin, trimMat);
  trim.rotation.x = Math.PI / 2;
  trim.scale.setScalar(1.62);
  trim.position.y = 1.0;
  g.add(trim);

  // 4 mini carved rune pillars around base
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const px = Math.cos(a) * 1.85;
    const pz = Math.sin(a) * 1.85;
    const pillar = mkMesh(GEO.box, stoneMat);
    pillar.scale.set(0.32, 1.6, 0.32);
    pillar.position.set(px, 0.85, pz);
    g.add(pillar);

    const gem = mkMesh(GEO.octa, runeGlow, false, false);
    gem.scale.set(0.16, 0.26, 0.16);
    gem.position.set(px, 1.9, pz);
    g.add(gem);
  }

  // Levitating central rune crystal
  const crystal = mkMesh(GEO.octa, runeGlow, false, false);
  crystal.scale.set(0.62, 1.25, 0.62);
  crystal.position.y = 2.65;
  g.add(crystal);

  // Orbiting dual halo rings
  const ring1 = mkMesh(GEO.torusThin, goldGlow, false, false);
  ring1.scale.setScalar(1.25);
  ring1.position.y = 2.65;
  ring1.rotation.x = Math.PI * 0.35;
  g.add(ring1);

  const ring2 = mkMesh(GEO.torusThin, runeGlow, false, false);
  ring2.scale.setScalar(0.95);
  ring2.position.y = 2.65;
  ring2.rotation.y = Math.PI * 0.35;
  ring2.rotation.x = -Math.PI * 0.28;
  g.add(ring2);

  g.userData = { crystal, ring1, ring2 };
  return g;
}

// =========================================================================
// FLOATING 3D NAMEPLATES — Cached offscreen 2D CanvasTexture Sprite
// =========================================================================
const NAMEPLATE_W = 320;
const NAMEPLATE_H = 104;

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function createNameplate({
  nickname = 'Kaiju',
  stage = 1,
  hp = 100,
  maxHp = 100,
  isLocal = false,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = NAMEPLATE_W;
  canvas.height = NAMEPLATE_H;
  const ctx = canvas.getContext('2d');

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  if ('colorSpace' in texture && THREE.SRGBColorSpace) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });

  const sprite = new THREE.Sprite(material);
  sprite.renderOrder = 10;
  sprite.userData = {
    canvas,
    ctx,
    texture,
    lastKey: '',
    baseWidth: 4.4,
    baseHeight: 1.43,
  };
  sprite.scale.set(sprite.userData.baseWidth, sprite.userData.baseHeight, 1);

  updateNameplate(sprite, { nickname, stage, hp, maxHp, isLocal });
  return sprite;
}

export function updateNameplate(
  sprite,
  { nickname = 'Kaiju', stage = 1, hp = 100, maxHp = 100, isLocal = false } = {}
) {
  if (!sprite || !sprite.userData?.ctx) return false;
  const cleanName = String(nickname || 'Kaiju').trim().slice(0, 16) || 'Kaiju';
  const st = stage >= 3 ? 3 : stage === 2 ? 2 : 1;
  const safeMax = Math.max(1, Math.round(maxHp || 1));
  const safeHp = Math.max(0, Math.min(safeMax, Math.round(hp || 0)));
  const key = `${cleanName}|${st}|${safeHp}|${safeMax}|${isLocal ? 1 : 0}`;

  if (sprite.userData.lastKey === key) return false;
  sprite.userData.lastKey = key;

  const { ctx, texture } = sprite.userData;
  ctx.clearRect(0, 0, NAMEPLATE_W, NAMEPLATE_H);

  // Evolution badge pill
  const badge =
    st === 3
      ? { label: 'KAIJU', bg: '#3b2400', stroke: '#ffd147', text: '#ffe57f', glow: true }
      : st === 2
        ? { label: 'JUVENILE', bg: '#2c1738', stroke: '#ff9f43', text: '#ffd199', glow: false }
        : { label: 'CUTE', bg: '#0f2c2a', stroke: '#58e37b', text: '#b5ffca', glow: false };

  ctx.save();
  ctx.font = '900 16px system-ui, -apple-system, sans-serif';
  const badgeTextW = ctx.measureText(badge.label).width;
  const badgeW = badgeTextW + 22;
  const badgeH = 24;
  const badgeX = (NAMEPLATE_W - badgeW) / 2;
  const badgeY = 4;

  if (badge.glow) {
    ctx.shadowColor = '#ffd147';
    ctx.shadowBlur = 12;
  }
  drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 12);
  ctx.fillStyle = badge.bg;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = badge.stroke;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.font = '900 14px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = badge.text;
  ctx.fillText(badge.label, NAMEPLATE_W / 2, badgeY + badgeH / 2 + 0.5);
  ctx.restore();

  // Bold cartoon white nickname with thick dark outline
  ctx.save();
  ctx.font = '900 28px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#0e0b1d';
  ctx.strokeText(cleanName, NAMEPLATE_W / 2, 50);
  ctx.fillStyle = isLocal ? '#f4fffb' : '#ffffff';
  ctx.fillText(cleanName, NAMEPLATE_W / 2, 50);
  ctx.restore();

  // Mini HP bar (green -> yellow -> red)
  const pct = safeHp / safeMax;
  const barW = 206;
  const barH = 18;
  const barX = (NAMEPLATE_W - barW) / 2;
  const barY = 74;

  drawRoundedRectPath(ctx, barX, barY, barW, barH, 9);
  ctx.fillStyle = 'rgba(10, 8, 22, 0.88)';
  ctx.fill();

  const innerPad = 3;
  const fillMaxW = barW - innerPad * 2;
  const fillW = Math.max(0, fillMaxW * pct);
  if (fillW > 0.5) {
    let fillColor = '#3de678';
    let highlight = '#8bffb1';
    if (pct < 0.33) {
      fillColor = '#ff4757';
      highlight = '#ff8b94';
    } else if (pct < 0.66) {
      fillColor = '#ffd147';
      highlight = '#ffe999';
    }
    ctx.save();
    drawRoundedRectPath(ctx, barX + innerPad, barY + innerPad, fillW, barH - innerPad * 2, 6);
    const grad = ctx.createLinearGradient(0, barY + innerPad, 0, barY + barH - innerPad);
    grad.addColorStop(0, highlight);
    grad.addColorStop(0.55, fillColor);
    grad.addColorStop(1, fillColor);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();
  }

  drawRoundedRectPath(ctx, barX, barY, barW, barH, 9);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = isLocal ? 'rgba(103, 245, 255, 0.9)' : 'rgba(255, 255, 255, 0.85)';
  ctx.stroke();

  texture.needsUpdate = true;
  return true;
}

export function disposeNameplate(sprite) {
  if (!sprite) return;
  if (sprite.userData?.texture) sprite.userData.texture.dispose();
  if (sprite.material) sprite.material.dispose();
}

