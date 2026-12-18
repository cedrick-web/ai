import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { CameraRigPath, ThreeObjectKeyframe, Vec3Tuple } from './threeKeyframes';
import type { ThreeLightingMood, ThreeMaterialFinish, ThreeRigId } from './threeScenes';
import { GPU_PARTICLE_PRESETS, type GpuParticleConfig } from './threeParticles';
import {
  computeArrayCloneTransforms,
  generateFullBlenderScenePython,
  type AiGenerated3DBlueprint,
  type AiPartShape,
  type ArrayModifierMode,
  type BlenderEngineId,
  type PrimitiveKind,
  type StudioShaderMode,
  type SurfaceTextureKind,
} from './threeBuilder';

export type CustomPropKind =
  | 'torus_knot'
  | 'crystal_shard'
  | 'light_cone'
  | 'holo_ring'
  | 'extruded_ribbon'
  | 'carbon_cube';

export type StudioObjectKind =
  | 'hero_rig'
  | 'gpu_particles'
  | CustomPropKind
  | PrimitiveKind
  | 'ai_composite'
  | 'imported_model';

export interface StudioSceneObjectSpec {
  id: string;
  name: string;
  kind: StudioObjectKind;
  position: Vec3Tuple;
  rotation: Vec3Tuple; // radians
  scale: number;
  colorHex: string;
  metalness: number;
  roughness: number;
  emissiveIntensity: number;
  wireframe: boolean;
  shaderMode: StudioShaderMode;
  surfaceTexture?: SurfaceTextureKind;
  flatShading?: boolean;
  mirrorX?: boolean;
  arrayMode?: ArrayModifierMode;
  arrayCount?: number;
  arraySpacing?: number;
  customText?: string;
  visible: boolean;
  keyframes: ThreeObjectKeyframe[];
  particleConfig?: GpuParticleConfig;
  aiBlueprint?: AiGenerated3DBlueprint;
  importedModelKey?: string;
}

export const CUSTOM_PROP_CATALOG: Array<{
  kind: CustomPropKind;
  label: string;
  shortLabel: string;
  defaultPos: Vec3Tuple;
  defaultColor: string;
}> = [
  { kind: 'torus_knot', label: 'Torus Knot Sculpture', shortLabel: 'Torus Knot', defaultPos: { x: 1.85, y: 1.05, z: 0.45 }, defaultColor: '#38BDF8' },
  { kind: 'crystal_shard', label: 'Faceted Crystal Shard', shortLabel: 'Crystal Shard', defaultPos: { x: -1.85, y: 0.95, z: 0.5 }, defaultColor: '#A855F7' },
  { kind: 'light_cone', label: 'Studio Light Cone', shortLabel: 'Light Cone', defaultPos: { x: 0.25, y: 0.7, z: -1.85 }, defaultColor: '#F59E0B' },
  { kind: 'holo_ring', label: 'Holo Orbital Ring', shortLabel: 'Holo Ring', defaultPos: { x: 0, y: 1.35, z: 0 }, defaultColor: '#22D3EE' },
  { kind: 'extruded_ribbon', label: 'Extruded Spline Ribbon', shortLabel: 'Spline Ribbon', defaultPos: { x: -1.35, y: 1.4, z: -1.2 }, defaultColor: '#F43F5E' },
  { kind: 'carbon_cube', label: 'Beveled Tech Cube', shortLabel: 'Carbon Cube', defaultPos: { x: 1.45, y: 0.48, z: -1.35 }, defaultColor: '#94A3B8' },
];

export function createHologramShaderMaterial(colorHex: string, wireframe = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex || '#38BDF8') },
      uOpacity: { value: 0.88 },
    },
    vertexShader: `
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      uniform float uTime;
      void main() {
        vec3 displaced = position + normal * (sin(position.y * 12.0 + uTime * 3.0) * 0.008);
        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      void main() {
        float fresnel = pow(1.0 - max(0.0, dot(normalize(vNormalWorld), normalize(vViewDir))), 2.2);
        float scan = 0.5 + 0.5 * sin(vWorldPos.y * 28.0 - uTime * 5.2);
        float pulse = 0.72 + 0.28 * sin(uTime * 2.4 + vWorldPos.x * 4.0);
        vec3 col = uColor * (0.45 + 1.35 * fresnel + 0.4 * scan) * pulse;
        float alpha = clamp(0.28 + fresnel * 0.72 + scan * 0.14, 0.22, uOpacity);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    wireframe,
  });
}

export const ChromaticVignetteShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uAberration: { value: 0.0018 },
    uVignette: { value: 0.28 },
    uGrain: { value: 0.03 },
    uScanlines: { value: 0.0 },
    uGlitch: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAberration;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uScanlines;
    uniform float uGlitch;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 uv = vUv;
      if (uGlitch > 0.001) {
        float band = floor(uv.y * 24.0 + uTime * 8.0);
        float jitter = (rand(vec2(band, floor(uTime * 12.0))) - 0.5) * uGlitch * 0.035;
        float gate = step(0.84, rand(vec2(floor(uTime * 10.0), band)));
        uv.x = clamp(uv.x + jitter * gate, 0.001, 0.999);
      }

      vec2 centered = uv - vec2(0.5);
      float dist = length(centered);
      vec2 offset = centered * (uAberration * dist * 2.2);
      float r = texture2D(tDiffuse, clamp(uv + offset, 0.001, 0.999)).r;
      float g = texture2D(tDiffuse, uv).g;
      float b = texture2D(tDiffuse, clamp(uv - offset, 0.001, 0.999)).b;
      vec3 color = vec3(r, g, b);

      if (uScanlines > 0.001) {
        float scan = 0.86 + 0.14 * sin(uv.y * 720.0 + uTime * 4.0);
        color *= mix(1.0, scan, uScanlines);
      }

      if (uGrain > 0.001) {
        float n = (rand(uv * 320.0 + vec2(uTime * 17.3, uTime * 9.1)) - 0.5) * uGrain;
        color += vec3(n);
      }

      float vig = smoothstep(0.96, 0.22, dist * (0.85 + uVignette * 0.9));
      color *= mix(1.0, vig, uVignette);
      gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
    }
  `,
};

export interface CgiVfxPostPreset {
  id: string;
  label: string;
  bloomStrength: number;
  bloomThreshold: number;
  chromaticAberration: number;
  vignette: number;
  grain: number;
  scanlines: number;
  glitch: number;
}

export const CGI_VFX_POST_PRESETS: CgiVfxPostPreset[] = [
  { id: 'clean_cinema', label: 'Clean Cinema', bloomStrength: 0.36, bloomThreshold: 0.82, chromaticAberration: 0.0012, vignette: 0.24, grain: 0.02, scanlines: 0, glitch: 0 },
  { id: 'anamorphic_scifi', label: 'Anamorphic Sci-Fi', bloomStrength: 0.82, bloomThreshold: 0.62, chromaticAberration: 0.0042, vignette: 0.38, grain: 0.04, scanlines: 0.18, glitch: 0 },
  { id: 'vhs_glitch', label: 'VHS Glitch Scan', bloomStrength: 0.65, bloomThreshold: 0.68, chromaticAberration: 0.0064, vignette: 0.45, grain: 0.09, scanlines: 0.72, glitch: 0.65 },
  { id: 'molten_halation', label: 'Molten Halation', bloomStrength: 0.95, bloomThreshold: 0.55, chromaticAberration: 0.0024, vignette: 0.35, grain: 0.05, scanlines: 0, glitch: 0 },
  { id: 'cyber_matrix', label: 'Cyber Holo', bloomStrength: 0.76, bloomThreshold: 0.6, chromaticAberration: 0.0036, vignette: 0.3, grain: 0.03, scanlines: 0.48, glitch: 0.18 },
  { id: 'noir_silver', label: 'Noir 35mm Grain', bloomStrength: 0.48, bloomThreshold: 0.72, chromaticAberration: 0.001, vignette: 0.52, grain: 0.085, scanlines: 0, glitch: 0 },
];

export interface CgiSceneTemplate {
  id: string;
  label: string;
  subtitle: string;
  rigId: ThreeRigId;
  finish: ThreeMaterialFinish;
  accentHex: string;
  mood: ThreeLightingMood;
  cameraRigPath: CameraRigPath;
  vfxPresetId: string;
  particlePresetId: string;
  props: Array<{ kind: CustomPropKind; shaderMode: 'pbr' | 'hologram'; colorHex?: string }>;
}

export const CGI_SCENE_TEMPLATES: CgiSceneTemplate[] = [
  { id: 'cyber_reactor_launch', label: 'Cyber Reactor', subtitle: 'Turbine core + Nebula Vortex + Sci-Fi FX', rigId: 'cyber_mech_core', finish: 'titanium', accentHex: '#38BDF8', mood: 'cyber', cameraRigPath: 'turntable_360', vfxPresetId: 'anamorphic_scifi', particlePresetId: 'nebula_vortex', props: [{ kind: 'holo_ring', shaderMode: 'hologram', colorHex: '#22D3EE' }] },
  { id: 'molten_forge_hero', label: 'Molten Forge', subtitle: '24K Gold monolith + Solar Sparks + Halation', rigId: 'studio_turntable', finish: 'gold', accentHex: '#F97316', mood: 'sunset', cameraRigPath: 'dolly_push', vfxPresetId: 'molten_halation', particlePresetId: 'solar_sparks', props: [{ kind: 'crystal_shard', shaderMode: 'pbr', colorHex: '#F59E0B' }] },
  { id: 'deep_space_portal', label: 'Aurora Portal', subtitle: 'Twisted knot + Galaxy Spiral + Crane reveal', rigId: 'aurora_portal', finish: 'sapphire', accentHex: '#A855F7', mood: 'noir', cameraRigPath: 'crane_reveal', vfxPresetId: 'anamorphic_scifi', particlePresetId: 'galaxy_core', props: [{ kind: 'extruded_ribbon', shaderMode: 'hologram', colorHex: '#EC4899' }] },
  { id: 'cyber_glitch_title', label: 'Glitch Title Matrix', subtitle: '3D Title Monolith + Matrix Rain + VHS Glitch', rigId: 'neon_logo_extrude', finish: 'carbon', accentHex: '#22C55E', mood: 'noir', cameraRigPath: 'dolly_push', vfxPresetId: 'vhs_glitch', particlePresetId: GPU_PARTICLE_PRESETS[5].id, props: [{ kind: 'carbon_cube', shaderMode: 'pbr', colorHex: '#22C55E' }] },
];

export interface BuiltCustomPropResult {
  group: THREE.Group;
  material: THREE.Material;
  shaderMaterials: THREE.ShaderMaterial[];
  disposables: Array<{ dispose: () => void }>;
}

function createProceduralSurfaceTextures(
  kind: SurfaceTextureKind,
  colorHex: string,
  track: <T extends { dispose: () => void }>(item: T) => T,
): { map?: THREE.CanvasTexture; bumpMap?: THREE.CanvasTexture } {
  if (kind === 'solid') return {};
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return {};

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d');

  if (kind === 'grid') {
    ctx.fillStyle = colorHex;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
    if (bCtx) {
      bCtx.fillStyle = '#808080';
      bCtx.fillRect(0, 0, 256, 256);
      bCtx.strokeStyle = '#FFFFFF';
      bCtx.lineWidth = 2;
      for (let i = 0; i <= 256; i += 32) {
        bCtx.strokeRect(i, 0, 1, 256);
        bCtx.strokeRect(0, i, 256, 1);
      }
    }
  } else if (kind === 'brushed') {
    ctx.fillStyle = colorHex;
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      const alpha = ((y * 17) % 11) * 0.015;
      ctx.fillStyle = y % 4 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
      ctx.fillRect(0, y, 256, 1);
      if (bCtx) {
        bCtx.fillStyle = y % 4 === 0 ? '#A0A0A0' : '#646464';
        bCtx.fillRect(0, y, 256, 1);
      }
    }
  } else if (kind === 'carbon') {
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      for (let x = 0; x < 256; x += 16) {
        ctx.fillStyle = (x + y) % 32 === 0 ? colorHex : '#1E293B';
        ctx.fillRect(x, y, 14, 14);
        if (bCtx) {
          bCtx.fillStyle = (x + y) % 32 === 0 ? '#B8B8B8' : '#404040';
          bCtx.fillRect(x, y, 14, 14);
        }
      }
    }
  } else {
    // checker
    for (let y = 0; y < 256; y += 32) {
      for (let x = 0; x < 256; x += 32) {
        const even = ((x + y) / 32) % 2 === 0;
        ctx.fillStyle = even ? colorHex : '#0F172A';
        ctx.fillRect(x, y, 32, 32);
      }
    }
  }

  const map = track(new THREE.CanvasTexture(canvas));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);

  let bumpMap: THREE.CanvasTexture | undefined;
  if (bCtx) {
    bumpMap = track(new THREE.CanvasTexture(bumpCanvas));
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(2, 2);
  }
  return { map, bumpMap };
}

function createTextPlateTexture(text: string, colorHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#090E18';
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = colorHex;
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, 492, 172);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((text || 'STUDIO 3D').slice(0, 20), 256, 94);
    ctx.fillStyle = colorHex;
    ctx.font = '600 15px monospace';
    ctx.fillText('EXTRUDED 3D OBJECT', 256, 148);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildGeometryForShape(
  shape: AiPartShape | string,
  track: <T extends { dispose: () => void }>(item: T) => T,
): THREE.BufferGeometry {
  switch (shape) {
    case 'sphere':
    case 'sphere_mesh':
      return track(new THREE.SphereGeometry(0.46, 32, 24));
    case 'cylinder':
    case 'cylinder_mesh':
      return track(new THREE.CylinderGeometry(0.42, 0.42, 0.96, 32));
    case 'cone':
    case 'cone_mesh':
      return track(new THREE.ConeGeometry(0.48, 1.0, 32));
    case 'torus':
    case 'torus_mesh':
      return track(new THREE.TorusGeometry(0.45, 0.14, 18, 56));
    case 'capsule':
    case 'capsule_mesh':
      return track(new THREE.CapsuleGeometry(0.32, 0.56, 12, 24));
    case 'octahedron':
      return track(new THREE.OctahedronGeometry(0.48, 0));
    case 'torus_knot':
      return track(new THREE.TorusKnotGeometry(0.36, 0.11, 100, 16));
    case 'lathe_vessel': {
      const pts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.38, 0),
        new THREE.Vector2(0.46, 0.25),
        new THREE.Vector2(0.32, 0.65),
        new THREE.Vector2(0.18, 0.9),
        new THREE.Vector2(0.22, 1.08),
        new THREE.Vector2(0, 1.08),
      ];
      return track(new THREE.LatheGeometry(pts, 40));
    }
    case 'extrude_hex': {
      const hex = new THREE.Shape();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const rx = Math.cos(a) * 0.46;
        const ry = Math.sin(a) * 0.46;
        if (i === 0) hex.moveTo(rx, ry);
        else hex.lineTo(rx, ry);
      }
      hex.closePath();
      const geo = track(
        new THREE.ExtrudeGeometry(hex, {
          depth: 0.44,
          bevelEnabled: true,
          bevelThickness: 0.05,
          bevelSize: 0.04,
          bevelSegments: 3,
        }),
      );
      geo.center();
      return geo;
    }
    case 'tube_arch': {
      const archCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.15, 0, 0),
        new THREE.Vector3(-1.05, 1.15, 0),
        new THREE.Vector3(0, 1.65, 0),
        new THREE.Vector3(1.05, 1.15, 0),
        new THREE.Vector3(1.15, 0, 0),
      ]);
      return track(new THREE.TubeGeometry(archCurve, 40, 0.05, 12, false));
    }
    case 'terrain_mesh': {
      const geo = track(new THREE.PlaneGeometry(4.4, 4.4, 28, 28));
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const y = Math.max(0, Math.sin(x * 1.4) * Math.cos(z * 1.4) * 0.35 + 0.12);
        pos.setY(i, y);
      }
      geo.computeVertexNormals();
      return geo;
    }
    case 'box':
    case 'box_mesh':
    default: {
      const shape2d = new THREE.Shape();
      const s = 0.36;
      const r = 0.05;
      shape2d.moveTo(-s + r, -s);
      shape2d.lineTo(s - r, -s);
      shape2d.quadraticCurveTo(s, -s, s, -s + r);
      shape2d.lineTo(s, s - r);
      shape2d.quadraticCurveTo(s, s, s - r, s);
      shape2d.lineTo(-s + r, s);
      shape2d.quadraticCurveTo(-s, s, -s, s - r);
      shape2d.lineTo(-s, -s + r);
      shape2d.quadraticCurveTo(-s, -s, -s + r, -s);
      const geo = track(
        new THREE.ExtrudeGeometry(shape2d, {
          depth: 0.62,
          bevelEnabled: true,
          bevelThickness: 0.04,
          bevelSize: 0.04,
          bevelSegments: 2,
        }),
      );
      geo.center();
      return geo;
    }
  }
}

export function buildCustomPropGroup(
  spec: StudioSceneObjectSpec,
  isSoftwareGl = false,
): BuiltCustomPropResult {
  const disposables: Array<{ dispose: () => void }> = [];
  const shaderMaterials: THREE.ShaderMaterial[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const group = new THREE.Group();
  group.name = spec.name;
  group.userData.studioObjectId = spec.id;

  const baseColor = new THREE.Color(spec.colorHex || '#38BDF8');
  const texKind = spec.surfaceTexture ?? 'solid';
  const texMaps = texKind !== 'solid' && spec.shaderMode === 'pbr'
    ? createProceduralSurfaceTextures(texKind, spec.colorHex || '#38BDF8', track)
    : {};

  let mainMaterial: THREE.Material;
  if (spec.shaderMode === 'hologram') {
    const holoMat = track(createHologramShaderMaterial(spec.colorHex, spec.wireframe));
    shaderMaterials.push(holoMat);
    mainMaterial = holoMat;
  } else if (spec.shaderMode === 'glass') {
    mainMaterial = track(
      new THREE.MeshPhysicalMaterial({
        color: baseColor,
        metalness: 0.05,
        roughness: 0.08,
        transmission: isSoftwareGl ? 0 : 0.9,
        transparent: true,
        opacity: isSoftwareGl ? 0.55 : 1,
        ior: 1.55,
        thickness: 0.85,
        clearcoat: 1,
        wireframe: spec.wireframe,
      }),
    );
  } else if (spec.shaderMode === 'toon') {
    mainMaterial = track(
      new THREE.MeshToonMaterial({
        color: baseColor,
        emissive: baseColor,
        emissiveIntensity: spec.emissiveIntensity * 0.2,
        wireframe: spec.wireframe,
      }),
    );
  } else if (spec.shaderMode === 'wire_glow') {
    mainMaterial = track(
      new THREE.MeshStandardMaterial({
        color: baseColor,
        emissive: baseColor,
        emissiveIntensity: Math.max(1.1, spec.emissiveIntensity),
        roughness: 0.25,
        metalness: 0.4,
        wireframe: true,
      }),
    );
  } else {
    mainMaterial = track(
      new THREE.MeshPhysicalMaterial({
        color: texMaps.map ? 0xffffff : baseColor,
        map: texMaps.map ?? null,
        bumpMap: texMaps.bumpMap ?? null,
        bumpScale: texMaps.bumpMap ? 0.025 : 0,
        metalness: spec.metalness,
        roughness: spec.roughness,
        emissive: baseColor,
        emissiveIntensity: spec.emissiveIntensity,
        clearcoat: 0.55,
        clearcoatRoughness: 0.14,
        flatShading: Boolean(spec.flatShading),
        wireframe: spec.wireframe,
      }),
    );
  }

  const trimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.75,
      roughness: 0.35,
      wireframe: spec.wireframe,
    }),
  );

  // Build single local prototype unit (which can be arrayed & mirrored cleanly)
  const buildUnitInstance = (): THREE.Group => {
    const unit = new THREE.Group();
    const attachChild = (mesh: THREE.Object3D) => {
      mesh.userData.studioObjectId = spec.id;
      if (mesh instanceof THREE.Mesh) {
        mesh.castShadow = spec.shaderMode !== 'hologram' && spec.shaderMode !== 'glass';
        mesh.receiveShadow = true;
      }
      unit.add(mesh);
    };

    if (spec.kind === 'ai_composite' && spec.aiBlueprint && spec.aiBlueprint.parts.length > 0) {
      for (const part of spec.aiBlueprint.parts) {
        const partGeo = buildGeometryForShape(part.shape, track);
        const partColor = new THREE.Color(part.colorHex || spec.colorHex || '#CBD5E1');
        const partMat =
          spec.shaderMode === 'pbr'
            ? track(
                new THREE.MeshPhysicalMaterial({
                  color: partColor,
                  metalness: part.metalness,
                  roughness: part.roughness,
                  emissive: partColor,
                  emissiveIntensity: part.emissiveIntensity + spec.emissiveIntensity * 0.2,
                  clearcoat: part.role === 'secondary' ? 0.6 : 0.2,
                  flatShading: Boolean(spec.flatShading),
                  wireframe: spec.wireframe,
                }),
              )
            : mainMaterial;
        const mesh = new THREE.Mesh(partGeo, partMat);
        mesh.position.set(part.position[0], part.position[1], part.position[2]);
        mesh.rotation.set(part.rotation[0], part.rotation[1], part.rotation[2]);
        mesh.scale.set(part.scale[0], part.scale[1], part.scale[2]);
        attachChild(mesh);
      }
      return unit;
    }

    if (spec.kind === 'scene_light') {
      const bulbGeo = track(new THREE.SphereGeometry(0.18, 20, 16));
      const bulbMat = track(
        new THREE.MeshBasicMaterial({ color: baseColor }),
      );
      attachChild(new THREE.Mesh(bulbGeo, bulbMat));
      const cageGeo = track(new THREE.OctahedronGeometry(0.28, 0));
      const cageMat = track(
        new THREE.MeshBasicMaterial({ color: baseColor, wireframe: true }),
      );
      attachChild(new THREE.Mesh(cageGeo, cageMat));
      const ptLight = new THREE.PointLight(
        baseColor,
        Math.max(1.5, spec.emissiveIntensity * 4.5),
        12,
        1.6,
      );
      unit.add(ptLight);
      return unit;
    }

    if (spec.kind === 'text_3d') {
      const textTex = track(createTextPlateTexture(spec.customText || spec.name, spec.colorHex));
      const plateGeo = track(new THREE.BoxGeometry(1.9, 0.68, 0.16));
      const plateMesh = new THREE.Mesh(plateGeo, trimMat);
      attachChild(plateMesh);
      const faceGeo = track(new THREE.PlaneGeometry(1.82, 0.6));
      const faceMat = track(
        new THREE.MeshStandardMaterial({
          map: textTex,
          roughness: 0.3,
          metalness: 0.25,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      const faceMesh = new THREE.Mesh(faceGeo, faceMat);
      faceMesh.position.z = 0.082;
      attachChild(faceMesh);
      return unit;
    }

    if (spec.kind === 'crystal_shard') {
      const geo = track(new THREE.OctahedronGeometry(0.48, 0));
      geo.scale(0.72, 1.45, 0.72);
      attachChild(new THREE.Mesh(geo, mainMaterial));
      const ringGeo = track(new THREE.TorusGeometry(0.44, 0.018, 12, 48));
      const ring = new THREE.Mesh(ringGeo, trimMat);
      ring.rotation.x = Math.PI / 2;
      attachChild(ring);
      return unit;
    }

    if (spec.kind === 'light_cone') {
      const coneGeo = track(new THREE.ConeGeometry(0.45, 1.15, 32, 1, true));
      attachChild(new THREE.Mesh(coneGeo, mainMaterial));
      const capGeo = track(new THREE.CylinderGeometry(0.16, 0.22, 0.22, 24));
      const cap = new THREE.Mesh(capGeo, trimMat);
      cap.position.y = 0.58;
      attachChild(cap);
      return unit;
    }

    if (spec.kind === 'holo_ring') {
      const outerGeo = track(new THREE.TorusGeometry(1.15, 0.025, 14, 72));
      const outer = new THREE.Mesh(outerGeo, mainMaterial);
      outer.rotation.x = Math.PI / 2;
      attachChild(outer);
      const innerGeo = track(new THREE.TorusGeometry(0.86, 0.014, 12, 64));
      const inner = new THREE.Mesh(innerGeo, mainMaterial);
      inner.rotation.x = Math.PI / 2.2;
      attachChild(inner);
      return unit;
    }

    if (spec.kind === 'extruded_ribbon' || spec.kind === 'tube_cable') {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.65, 0.05, 0.2),
        new THREE.Vector3(-0.22, 0.75, -0.25),
        new THREE.Vector3(0.28, 0.25, 0.35),
        new THREE.Vector3(0.72, 0.88, -0.15),
      ]);
      const tubeGeo = track(new THREE.TubeGeometry(curve, 56, 0.075, 16, false));
      attachChild(new THREE.Mesh(tubeGeo, mainMaterial));
      return unit;
    }

    if (spec.kind === 'carbon_cube') {
      const geo = buildGeometryForShape('box', track);
      attachChild(new THREE.Mesh(geo, mainMaterial));
      return unit;
    }

    const geo = buildGeometryForShape(spec.kind, track);
    attachChild(new THREE.Mesh(geo, mainMaterial));
    return unit;
  };

  // Array Cloner + Mirror X support
  const clones = computeArrayCloneTransforms(
    spec.arrayMode || 'none',
    spec.arrayCount || 1,
    spec.arraySpacing || 1.25,
  );
  for (const clone of clones) {
    const inst = buildUnitInstance();
    inst.position.set(clone.position.x, clone.position.y, clone.position.z);
    inst.rotation.y = clone.rotationY;
    group.add(inst);
  }

  if (spec.mirrorX) {
    const mirrorUnit = buildUnitInstance();
    mirrorUnit.position.set(-Math.max(0.9, Math.abs(spec.position.x) * 2 || 1.4), 0, 0);
    mirrorUnit.scale.x = -1;
    group.add(mirrorUnit);
  }

  group.position.set(spec.position.x, spec.position.y, spec.position.z);
  group.rotation.set(spec.rotation.x, spec.rotation.y, spec.rotation.z);
  group.scale.setScalar(spec.scale);
  group.visible = spec.visible;

  return { group, material: mainMaterial, shaderMaterials, disposables };
}

export async function exportStudioSceneToGlb(objects: THREE.Object3D[]): Promise<Blob> {
  const exporter = new GLTFExporter();
  const exportGroup = new THREE.Group();
  const fallbackMaterials: THREE.Material[] = [];

  for (const obj of objects) {
    const cloned = obj.clone(true);
    const gizmosToRemove: THREE.Object3D[] = [];
    cloned.traverse((child) => {
      if (child.userData?.isEmitterGizmo) {
        gizmosToRemove.push(child);
        return;
      }
      if (child instanceof THREE.Points && child.material instanceof THREE.ShaderMaterial) {
        const uCol = child.material.uniforms?.uColorStart?.value;
        const color = uCol instanceof THREE.Color ? uCol.clone() : new THREE.Color('#38BDF8');
        const pMat = new THREE.PointsMaterial({ color, size: 0.06, sizeAttenuation: true });
        fallbackMaterials.push(pMat);
        child.material = pMat;
      } else if (child instanceof THREE.Mesh && child.material instanceof THREE.ShaderMaterial) {
        const uCol = child.material.uniforms?.uColor?.value;
        const color = uCol instanceof THREE.Color ? uCol.clone() : new THREE.Color('#38BDF8');
        const mat = new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.75,
          roughness: 0.25,
          metalness: 0.65,
          wireframe: child.material.wireframe,
        });
        fallbackMaterials.push(mat);
        child.material = mat;
      }
    });
    for (const g of gizmosToRemove) g.removeFromParent();
    exportGroup.add(cloned);
  }

  try {
    const buffer = await exporter.parseAsync(exportGroup, {
      binary: true,
      onlyVisible: true,
      trs: true,
    });
    if (!(buffer instanceof ArrayBuffer)) {
      throw new Error('GLTFExporter returned JSON instead of binary GLB');
    }
    return new Blob([buffer], { type: 'model/gltf-binary' });
  } finally {
    for (const m of fallbackMaterials) m.dispose();
  }
}

export function buildClientBlenderScript(params: {
  templateId: ThreeRigId;
  titleText: string;
  width: number;
  height: number;
  frameCount: number;
  samples: number;
  primaryColorHex: string;
  cameraOrbitDegrees: number;
  finish: ThreeMaterialFinish;
  bloomStrength: number;
  renderEngine?: BlenderEngineId;
  transparentFilm?: boolean;
  objects?: StudioSceneObjectSpec[];
}): string {
  return generateFullBlenderScenePython({
    templateId: params.templateId,
    titleText: params.titleText,
    width: params.width,
    height: params.height,
    frameCount: params.frameCount,
    samples: params.samples,
    primaryColorHex: params.primaryColorHex,
    cameraOrbitDegrees: params.cameraOrbitDegrees,
    finish: params.finish,
    bloomStrength: params.bloomStrength,
    renderEngine: params.renderEngine,
    transparentFilm: params.transparentFilm,
    objects: params.objects,
  });
}
