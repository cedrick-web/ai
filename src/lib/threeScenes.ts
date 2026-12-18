import * as THREE from 'three';

export type ThreeRigId =
  | 'studio_turntable'
  | 'neon_logo_extrude'
  | 'product_pedestal'
  | 'orbital_hologram'
  | 'cyber_mech_core'
  | 'aurora_portal';

export type ThreeMaterialFinish = 'titanium' | 'gold' | 'crimson' | 'sapphire' | 'carbon';
export type ThreeLightingMood = 'studio' | 'cyber' | 'sunset' | 'noir';
export type ThreeCameraPreset = 'hero' | 'low' | 'top' | 'macro';

export interface ThreeSceneParams {
  rigId: ThreeRigId;
  titleText: string;
  accentHex: string;
  finish: ThreeMaterialFinish;
  mood: ThreeLightingMood;
  cameraPreset: ThreeCameraPreset;
  explode: number; // 0..1
  speed: number; // 0..2.5
  autoOrbit: boolean;
}

export interface ExplodablePart {
  object: THREE.Object3D;
  restPos: THREE.Vector3;
  offset: THREE.Vector3;
}

export interface ThreeRigBuildResult {
  root: THREE.Group;
  animatedParts: THREE.Object3D[];
  explodableParts: ExplodablePart[];
  instancedOrbitals?: THREE.InstancedMesh;
  disposables: Array<{ dispose: () => void }>;
}

export const THREE_RIG_PRESETS: Array<{ id: ThreeRigId; label: string; subtitle: string }> = [
  { id: 'studio_turntable', label: 'Cinema Turntable', subtitle: 'Beveled crystal monolith & softbox arc' },
  { id: 'neon_logo_extrude', label: '3D Title Monolith', subtitle: 'Extruded crest & studio title plate' },
  { id: 'product_pedestal', label: 'Chrono Pedestal', subtitle: 'Anisotropic dial & optical dome' },
  { id: 'orbital_hologram', label: 'Gyro Hologram', subtitle: '3-axis gimbals & instanced ring' },
  { id: 'cyber_mech_core', label: 'Cyber Reactor', subtitle: 'Articulated turbine blades & core' },
  { id: 'aurora_portal', label: 'Aurora Portal', subtitle: 'Twisted plasma knot & shard crown' },
];

export const THREE_FINISH_SWATCHES: Array<{
  id: ThreeMaterialFinish;
  label: string;
  hex: string;
}> = [
  { id: 'titanium', label: 'Titanium', hex: '#CBD5E1' },
  { id: 'gold', label: '24K Gold', hex: '#F59E0B' },
  { id: 'crimson', label: 'Crimson', hex: '#EF4444' },
  { id: 'sapphire', label: 'Sapphire', hex: '#38BDF8' },
  { id: 'carbon', label: 'Carbon', hex: '#1E293B' },
];

export const THREE_MOOD_PRESETS: Array<{
  id: ThreeLightingMood;
  label: string;
  bgHex: number;
  fogDensity: number;
  keyColor: number;
  keyIntensity: number;
  skyColor: number;
  groundColor: number;
  rimColor: number;
}> = [
  {
    id: 'studio',
    label: 'Studio Key',
    bgHex: 0x0b101b,
    fogDensity: 0.04,
    keyColor: 0xfff3e0,
    keyIntensity: 2.3,
    skyColor: 0x93c5fd,
    groundColor: 0x1e293b,
    rimColor: 0x38bdf8,
  },
  {
    id: 'cyber',
    label: 'Cyber Rim',
    bgHex: 0x070b14,
    fogDensity: 0.048,
    keyColor: 0xbae6fd,
    keyIntensity: 2.0,
    skyColor: 0x818cf8,
    groundColor: 0x0f172a,
    rimColor: 0x22d3ee,
  },
  {
    id: 'sunset',
    label: 'Amber Stage',
    bgHex: 0x140d0f,
    fogDensity: 0.045,
    keyColor: 0xfdba74,
    keyIntensity: 2.5,
    skyColor: 0xfde68a,
    groundColor: 0x27191c,
    rimColor: 0xf43f5e,
  },
  {
    id: 'noir',
    label: 'Noir Contrast',
    bgHex: 0x05070c,
    fogDensity: 0.055,
    keyColor: 0xf8fafc,
    keyIntensity: 2.7,
    skyColor: 0x64748b,
    groundColor: 0x090d16,
    rimColor: 0x94a3b8,
  },
];

export const THREE_CAMERA_PRESETS: Record<
  ThreeCameraPreset,
  { pos: [number, number, number]; target: [number, number, number]; label: string }
> = {
  hero: { pos: [3.9, 2.35, 4.4], target: [0, 0.62, 0], label: 'Hero 3/4' },
  low: { pos: [3.0, 0.72, 3.8], target: [0, 0.68, 0], label: 'Low Cinema' },
  top: { pos: [0.05, 5.4, 2.3], target: [0, 0.55, 0], label: 'Top Orbit' },
  macro: { pos: [1.95, 1.4, 2.4], target: [0, 0.72, 0], label: 'Macro' },
};

export function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createDialAndGridTexture(
  renderer: THREE.WebGLRenderer,
  accentHex: string,
  titleText: string,
  mode: 'grid' | 'dial' | 'banner',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = mode === 'banner' ? 512 : 512;
  canvas.height = mode === 'banner' ? 192 : 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (mode === 'grid') {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      for (let i = 0; i <= 512; i += 32) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, 512);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(512, i);
        ctx.stroke();
      }
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(256, 256, 210, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(256, 256, 145, 0, Math.PI * 2);
      ctx.stroke();
    } else if (mode === 'dial') {
      ctx.fillStyle = '#0B1220';
      ctx.fillRect(0, 0, 512, 512);
      ctx.translate(256, 256);
      for (let i = 0; i < 60; i++) {
        ctx.save();
        ctx.rotate((i / 60) * Math.PI * 2);
        ctx.strokeStyle = i % 5 === 0 ? accentHex : 'rgba(226, 232, 240, 0.55)';
        ctx.lineWidth = i % 5 === 0 ? 5 : 2;
        ctx.beginPath();
        ctx.moveTo(0, -210);
        ctx.lineTo(0, i % 5 === 0 ? -178 : -194);
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 152, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '600 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('CALIBRATED · 30FPS', 0, 88);
    } else {
      ctx.fillStyle = '#090E18';
      ctx.fillRect(0, 0, 512, 192);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 6;
      ctx.strokeRect(10, 10, 492, 172);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 40px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((titleText || 'AI VIDEO STUDIO').slice(0, 22), 256, 92);
      ctx.fillStyle = accentHex;
      ctx.font = '600 15px monospace';
      ctx.fillText('REAL-TIME 3D STAGE', 256, 146);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.32)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeFinishMaterial(
  finish: ThreeMaterialFinish,
  accentColor: THREE.Color,
  isSoftwareGl: boolean,
): THREE.MeshPhysicalMaterial {
  switch (finish) {
    case 'gold':
      return new THREE.MeshPhysicalMaterial({
        color: 0xf6b93b,
        metalness: 0.96,
        roughness: 0.16,
        anisotropy: 0.75,
        clearcoat: 0.65,
      });
    case 'crimson':
      return new THREE.MeshPhysicalMaterial({
        color: 0xdc2626,
        metalness: 0.55,
        roughness: 0.24,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      });
    case 'sapphire':
      return new THREE.MeshPhysicalMaterial({
        color: accentColor,
        metalness: 0.15,
        roughness: 0.08,
        transmission: isSoftwareGl ? 0 : 0.88,
        transparent: true,
        opacity: isSoftwareGl ? 0.55 : 1,
        ior: 1.77,
        thickness: 1.2,
        clearcoat: 1.0,
      });
    case 'carbon':
      return new THREE.MeshPhysicalMaterial({
        color: 0x1e293b,
        metalness: 0.35,
        roughness: 0.48,
        clearcoat: 0.45,
        clearcoatRoughness: 0.25,
      });
    case 'titanium':
    default:
      return new THREE.MeshPhysicalMaterial({
        color: 0xd1d9e6,
        metalness: 0.94,
        roughness: 0.19,
        anisotropy: 0.8,
        clearcoat: 0.5,
      });
  }
}

export function buildProceduralThreeRig(
  params: ThreeSceneParams,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): ThreeRigBuildResult {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  const animatedParts: THREE.Object3D[] = [];
  const explodableParts: ExplodablePart[] = [];
  const registerExplode = (object: THREE.Object3D, x: number, y: number, z: number) => {
    explodableParts.push({
      object,
      restPos: object.position.clone(),
      offset: new THREE.Vector3(x, y, z),
    });
  };

  const accentColor = new THREE.Color(params.accentHex || '#38BDF8');

  // Shared contrasting material palette (roughness delta >= 0.25 between adjacent parts)
  const matteBaseMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.82,
      metalness: 0.22,
    }),
  );
  const heroMat = track(makeFinishMaterial(params.finish, accentColor, isSoftwareGl));
  const rimAccentMat = track(
    new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 0.85,
      roughness: 0.25,
      metalness: 0.65,
    }),
  );
  const brushedTrimMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x94a3b8,
      metalness: 0.9,
      roughness: 0.28,
      clearcoat: 0.3,
    }),
  );

  // Plinth lathe base profile resting strictly flush at y = 0
  const baseProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(1.45, 0),
    new THREE.Vector2(1.45, 0.08),
    new THREE.Vector2(1.32, 0.16),
    new THREE.Vector2(1.18, 0.16),
    new THREE.Vector2(1.15, 0.26),
    new THREE.Vector2(0, 0.26),
  ];
  const baseGeo = track(new THREE.LatheGeometry(baseProfile, 48));
  const baseMesh = new THREE.Mesh(baseGeo, matteBaseMat);
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  root.add(baseMesh);

  // Subtle accent ring collar seated cleanly on plinth step
  const collarGeo = track(new THREE.TorusGeometry(1.17, 0.025, 16, 64));
  const collarMesh = new THREE.Mesh(collarGeo, rimAccentMat);
  collarMesh.rotation.x = Math.PI / 2;
  collarMesh.position.y = 0.265;
  root.add(collarMesh);

  let instancedOrbitals: THREE.InstancedMesh | undefined;

  if (params.rigId === 'studio_turntable') {
    const gridTex = track(createDialAndGridTexture(renderer, params.accentHex, params.titleText, 'grid'));
    const platterGeo = track(new THREE.CylinderGeometry(1.02, 1.08, 0.1, 48));
    const platterMat = track(
      new THREE.MeshStandardMaterial({
        map: gridTex,
        roughness: 0.42,
        metalness: 0.55,
      }),
    );
    const platter = new THREE.Mesh(platterGeo, platterMat);
    platter.position.y = 0.32;
    platter.castShadow = true;
    platter.receiveShadow = true;
    root.add(platter);
    registerExplode(platter, 0, 0.15, 0);

    // Beveled extruded hexagonal monolith
    const hexShape = new THREE.Shape();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const rx = Math.cos(a) * 0.48;
      const ry = Math.sin(a) * 0.48;
      if (i === 0) hexShape.moveTo(rx, ry);
      else hexShape.lineTo(rx, ry);
    }
    hexShape.closePath();
    const crystalGeo = track(
      new THREE.ExtrudeGeometry(hexShape, {
        depth: 0.95,
        bevelEnabled: true,
        bevelThickness: 0.08,
        bevelSize: 0.06,
        bevelSegments: 4,
      }),
    );
    crystalGeo.center();
    const crystal = new THREE.Mesh(crystalGeo, heroMat);
    crystal.position.y = 1.05;
    crystal.castShadow = true;
    crystal.receiveShadow = true;
    root.add(crystal);
    animatedParts.push(crystal);
    registerExplode(crystal, 0, 0.55, 0);

    // Counter-rotating gimbal rings
    const ringGeo = track(new THREE.TorusGeometry(0.82, 0.032, 16, 64));
    const ringA = new THREE.Mesh(ringGeo, brushedTrimMat);
    ringA.position.y = 1.05;
    ringA.rotation.set(0.45, 0.2, 0);
    ringA.castShadow = true;
    root.add(ringA);
    animatedParts.push(ringA);
    registerExplode(ringA, -0.5, 0.35, 0.25);

    const ringB = new THREE.Mesh(ringGeo, rimAccentMat);
    ringB.position.y = 1.05;
    ringB.rotation.set(-0.55, 0.8, 0.25);
    root.add(ringB);
    animatedParts.push(ringB);
    registerExplode(ringB, 0.5, 0.35, -0.25);

    // Overhead studio arch rig (TubeGeometry anchored to plinth edges)
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.35, 0.16, 0),
      new THREE.Vector3(-1.25, 1.45, 0),
      new THREE.Vector3(0, 2.05, 0),
      new THREE.Vector3(1.25, 1.45, 0),
      new THREE.Vector3(1.35, 0.16, 0),
    ]);
    const archGeo = track(new THREE.TubeGeometry(archCurve, 48, 0.045, 12, false));
    const archMesh = new THREE.Mesh(archGeo, brushedTrimMat);
    archMesh.castShadow = true;
    root.add(archMesh);
    registerExplode(archMesh, 0, 0.7, 0);
  } else if (params.rigId === 'neon_logo_extrude') {
    const spinner = new THREE.Group();
    spinner.position.y = 1.02;
    root.add(spinner);
    animatedParts.push(spinner);

    // Beveled custom diamond/chevron crest
    const crestShape = new THREE.Shape();
    crestShape.moveTo(0, 0.65);
    crestShape.lineTo(0.55, 0.15);
    crestShape.lineTo(0.32, -0.58);
    crestShape.lineTo(-0.32, -0.58);
    crestShape.lineTo(-0.55, 0.15);
    crestShape.closePath();
    const crestGeo = track(
      new THREE.ExtrudeGeometry(crestShape, {
        depth: 0.26,
        bevelEnabled: true,
        bevelThickness: 0.07,
        bevelSize: 0.05,
        bevelSegments: 4,
      }),
    );
    crestGeo.center();
    const crest = new THREE.Mesh(crestGeo, heroMat);
    crest.castShadow = true;
    spinner.add(crest);
    registerExplode(crest, 0, 0.35, 0.35);

    // Side wing fins
    const finShape = new THREE.Shape();
    finShape.moveTo(0, -0.35);
    finShape.lineTo(0.45, -0.15);
    finShape.lineTo(0.36, 0.42);
    finShape.lineTo(0, 0.2);
    finShape.closePath();
    const finGeo = track(
      new THREE.ExtrudeGeometry(finShape, {
        depth: 0.1,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.025,
        bevelSegments: 2,
      }),
    );
    finGeo.center();

    const leftFin = new THREE.Mesh(finGeo, brushedTrimMat);
    leftFin.position.set(-0.75, 0.05, 0);
    leftFin.rotation.y = Math.PI;
    leftFin.castShadow = true;
    spinner.add(leftFin);
    registerExplode(leftFin, -0.6, 0.15, 0);

    const rightFin = new THREE.Mesh(finGeo, brushedTrimMat);
    rightFin.position.set(0.75, 0.05, 0);
    rightFin.castShadow = true;
    spinner.add(rightFin);
    registerExplode(rightFin, 0.6, 0.15, 0);

    // Engraved 3D title chassis mounted cleanly on front podium
    const bannerTex = track(
      createDialAndGridTexture(renderer, params.accentHex, params.titleText, 'banner'),
    );
    const chassisGeo = track(new THREE.BoxGeometry(1.75, 0.56, 0.14));
    const chassis = new THREE.Mesh(chassisGeo, matteBaseMat);
    chassis.position.set(0, 0.48, 0.65);
    chassis.rotation.x = -0.25;
    chassis.castShadow = true;
    root.add(chassis);
    registerExplode(chassis, 0, 0, 0.55);

    const faceGeo = track(new THREE.PlaneGeometry(1.65, 0.48));
    const faceMat = track(
      new THREE.MeshStandardMaterial({
        map: bannerTex,
        roughness: 0.35,
        metalness: 0.2,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    faceMesh.position.z = 0.072;
    chassis.add(faceMesh);

    // Back halo ring
    const haloGeo = track(new THREE.TorusGeometry(0.95, 0.03, 16, 72));
    const halo = new THREE.Mesh(haloGeo, rimAccentMat);
    halo.position.z = -0.22;
    spinner.add(halo);
    registerExplode(halo, 0, 0.15, -0.6);
  } else if (params.rigId === 'product_pedestal') {
    const watchRig = new THREE.Group();
    watchRig.position.y = 0.96;
    watchRig.rotation.x = 0.32;
    root.add(watchRig);
    animatedParts.push(watchRig);

    // Case housing (LatheGeometry stepped luxury bezel + body)
    const caseProfile = [
      new THREE.Vector2(0, -0.22),
      new THREE.Vector2(0.72, -0.22),
      new THREE.Vector2(0.84, -0.14),
      new THREE.Vector2(0.88, 0.12),
      new THREE.Vector2(0.78, 0.2),
      new THREE.Vector2(0.72, 0.14),
      new THREE.Vector2(0, 0.14),
    ];
    const caseGeo = track(new THREE.LatheGeometry(caseProfile, 56));
    caseGeo.rotateX(Math.PI / 2);
    const caseMesh = new THREE.Mesh(caseGeo, heroMat);
    caseMesh.castShadow = true;
    watchRig.add(caseMesh);
    registerExplode(caseMesh, 0, 0, -0.35);

    // Calibrated dial plate
    const dialTex = track(
      createDialAndGridTexture(renderer, params.accentHex, params.titleText, 'dial'),
    );
    const dialGeo = track(new THREE.CircleGeometry(0.71, 48));
    const dialMat = track(
      new THREE.MeshStandardMaterial({
        map: dialTex,
        roughness: 0.45,
        metalness: 0.3,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    const dialMesh = new THREE.Mesh(dialGeo, dialMat);
    dialMesh.position.z = 0.15;
    watchRig.add(dialMesh);

    // Metallic sweep hands
    const handGeo = track(new THREE.BoxGeometry(0.036, 0.46, 0.025));
    handGeo.translate(0, 0.18, 0);
    const handMesh = new THREE.Mesh(handGeo, rimAccentMat);
    handMesh.position.z = 0.18;
    watchRig.add(handMesh);
    registerExplode(handMesh, 0, 0.1, 0.45);

    // Domed optical sapphire glass crystal
    const glassGeo = track(
      new THREE.SphereGeometry(0.76, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.34),
    );
    glassGeo.rotateX(Math.PI / 2);
    const glassMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        metalness: 0,
        roughness: 0.05,
        transmission: isSoftwareGl ? 0 : 0.94,
        transparent: true,
        opacity: isSoftwareGl ? 0.34 : 1,
        depthWrite: false,
        ior: 1.62,
        thickness: 0.6,
        clearcoat: 1.0,
      }),
    );
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.position.z = -0.22;
    glassMesh.renderOrder = 10;
    watchRig.add(glassMesh);
    registerExplode(glassMesh, 0, 0.25, 0.78);

    // Knurled crown + stem
    const crownGeo = track(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 20));
    crownGeo.rotateZ(Math.PI / 2);
    const crown = new THREE.Mesh(crownGeo, brushedTrimMat);
    crown.position.set(0.92, 0, 0);
    crown.castShadow = true;
    watchRig.add(crown);
    registerExplode(crown, 0.55, 0, 0);
  } else if (params.rigId === 'orbital_hologram') {
    // orbital_hologram: Triple gimbals + crystalline core + 48 InstancedMesh satellites
    const gimbalGroup = new THREE.Group();
    gimbalGroup.position.y = 1.15;
    root.add(gimbalGroup);

    const outerGeo = track(new THREE.TorusGeometry(0.95, 0.032, 16, 64));
    const outerGimbal = new THREE.Mesh(outerGeo, brushedTrimMat);
    outerGimbal.castShadow = true;
    gimbalGroup.add(outerGimbal);
    animatedParts.push(outerGimbal);
    registerExplode(outerGimbal, -0.45, 0.45, 0);

    const midGeo = track(new THREE.TorusGeometry(0.75, 0.028, 16, 64));
    const midGimbal = new THREE.Mesh(midGeo, heroMat);
    midGimbal.rotation.x = Math.PI / 3;
    midGimbal.castShadow = true;
    gimbalGroup.add(midGimbal);
    animatedParts.push(midGimbal);
    registerExplode(midGimbal, 0.45, 0.3, 0);

    const innerGeo = track(new THREE.TorusGeometry(0.55, 0.024, 16, 56));
    const innerGimbal = new THREE.Mesh(innerGeo, rimAccentMat);
    innerGimbal.rotation.y = Math.PI / 4;
    gimbalGroup.add(innerGimbal);
    animatedParts.push(innerGimbal);
    registerExplode(innerGimbal, 0, 0.65, 0);

    const coreGeo = track(new THREE.IcosahedronGeometry(0.36, 1));
    const core = new THREE.Mesh(coreGeo, heroMat);
    core.castShadow = true;
    gimbalGroup.add(core);
    animatedParts.push(core);

    // 48 Instanced orbital beacon satellites
    const count = 48;
    const satGeo = track(new THREE.OctahedronGeometry(0.048, 0));
    const satMat = track(
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 0.6,
        roughness: 0.2,
        metalness: 0.8,
      }),
    );
    instancedOrbitals = new THREE.InstancedMesh(satGeo, satMat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const radius = 1.24 + Math.sin(i * 3) * 0.08;
      dummy.position.set(
        Math.cos(a) * radius,
        Math.sin(i * 2) * 0.14,
        Math.sin(a) * radius,
      );
      dummy.rotation.set(a, a * 0.5, 0);
      dummy.scale.setScalar(0.85 + (i % 3) * 0.15);
      dummy.updateMatrix();
      instancedOrbitals.setMatrixAt(i, dummy.matrix);
    }
    instancedOrbitals.instanceMatrix.needsUpdate = true;
    instancedOrbitals.computeBoundingSphere();
    gimbalGroup.add(instancedOrbitals);
    animatedParts.push(instancedOrbitals);
  } else if (params.rigId === 'cyber_mech_core') {
    // cyber_mech_core: Turbine stator, rotating magnetic core, 8 articulated stabilizer vanes
    const statorGeo = track(new THREE.CylinderGeometry(0.92, 1.05, 0.24, 24, 1, true));
    const stator = new THREE.Mesh(statorGeo, brushedTrimMat);
    stator.position.y = 0.56;
    stator.castShadow = true;
    root.add(stator);
    registerExplode(stator, 0, 0.2, 0);

    const turbineGroup = new THREE.Group();
    turbineGroup.position.y = 1.12;
    root.add(turbineGroup);
    animatedParts.push(turbineGroup);

    const coreGeo = track(new THREE.OctahedronGeometry(0.42, 1));
    const coreMesh = new THREE.Mesh(coreGeo, rimAccentMat);
    coreMesh.castShadow = true;
    turbineGroup.add(coreMesh);
    registerExplode(coreMesh, 0, 0.6, 0);

    const vaneGeo = track(new THREE.BoxGeometry(0.18, 0.68, 0.07));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const vane = new THREE.Mesh(vaneGeo, i % 2 === 0 ? heroMat : brushedTrimMat);
      vane.position.set(Math.cos(a) * 0.78, 0, Math.sin(a) * 0.78);
      vane.rotation.set(0.35, -a, 0.22);
      vane.castShadow = true;
      turbineGroup.add(vane);
      registerExplode(vane, Math.cos(a) * 0.55, 0.25, Math.sin(a) * 0.55);
    }

    const crownRingGeo = track(new THREE.TorusGeometry(0.98, 0.036, 16, 64));
    const crownRing = new THREE.Mesh(crownRingGeo, heroMat);
    crownRing.rotation.x = Math.PI / 2;
    crownRing.position.y = 1.52;
    crownRing.castShadow = true;
    root.add(crownRing);
    animatedParts.push(crownRing);
    registerExplode(crownRing, 0, 0.8, 0);
  } else {
    // aurora_portal: Twisted trefoil torus knot + glowing energy ring + floating shards
    const portalGroup = new THREE.Group();
    portalGroup.position.y = 1.22;
    root.add(portalGroup);

    const knotGeo = track(new THREE.TorusKnotGeometry(0.56, 0.12, 140, 20, 2, 3));
    const knotMesh = new THREE.Mesh(knotGeo, heroMat);
    knotMesh.castShadow = true;
    portalGroup.add(knotMesh);
    animatedParts.push(knotMesh);
    registerExplode(knotMesh, 0, 0.45, 0);

    const haloGeo = track(new THREE.TorusGeometry(1.06, 0.028, 16, 80));
    const haloMesh = new THREE.Mesh(haloGeo, rimAccentMat);
    portalGroup.add(haloMesh);
    animatedParts.push(haloMesh);
    registerExplode(haloMesh, 0, 0.35, -0.4);

    const shardGeo = track(new THREE.TetrahedronGeometry(0.14, 0));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const shard = new THREE.Mesh(shardGeo, brushedTrimMat);
      shard.position.set(Math.cos(a) * 1.15, Math.sin(a) * 0.42, Math.sin(a) * 1.15);
      shard.castShadow = true;
      portalGroup.add(shard);
      registerExplode(shard, Math.cos(a) * 0.45, 0.45, Math.sin(a) * 0.45);
    }
  }

  // Contact shadow disc grounded just above floor y = 0.004 to prevent floating without Z-fighting
  const shadowTex = track(createContactShadowTexture());
  const shadowGeo = track(new THREE.PlaneGeometry(3.6, 3.6));
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    }),
  );
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.004;
  root.add(contactShadow);

  return {
    root,
    animatedParts,
    explodableParts,
    instancedOrbitals,
    disposables,
  };
}
