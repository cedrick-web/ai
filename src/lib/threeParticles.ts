import * as THREE from 'three';

export type ParticleEmitterShape =
  | 'fountain'
  | 'vortex_ring'
  | 'sphere_burst'
  | 'galaxy_spiral';

export interface GpuParticleConfig {
  presetId?: string;
  count: number;
  shape: ParticleEmitterShape;
  gravity: number; // -8.0 .. +6.0
  velocity: number; // 0.2 .. 5.5
  turbulence: number; // 0.0 .. 2.5
  speed: number; // 0.1 .. 3.0
  pointSize: number; // 4 .. 36
  spread: number; // 0.2 .. 2.5
  colorStartHex: string;
  colorMidHex: string;
  colorEndHex: string;
}

export interface GpuParticlePreset {
  id: string;
  label: string;
  subtitle: string;
  config: GpuParticleConfig;
}

export const GPU_PARTICLE_PRESETS: GpuParticlePreset[] = [
  {
    id: 'solar_sparks',
    label: 'Solar Sparks',
    subtitle: 'Ballistic ember plume with negative gravity bounce',
    config: {
      presetId: 'solar_sparks',
      count: 4500,
      shape: 'fountain',
      gravity: -3.4,
      velocity: 2.9,
      turbulence: 0.95,
      speed: 1.0,
      pointSize: 16,
      spread: 1.0,
      colorStartHex: '#FEF08A',
      colorMidHex: '#F97316',
      colorEndHex: '#DC2626',
    },
  },
  {
    id: 'nebula_vortex',
    label: 'Nebula Vortex',
    subtitle: 'Swirling toroidal plasma field with cyan-magenta gradient',
    config: {
      presetId: 'nebula_vortex',
      count: 6000,
      shape: 'vortex_ring',
      gravity: 0.35,
      velocity: 1.85,
      turbulence: 1.45,
      speed: 0.9,
      pointSize: 15,
      spread: 1.2,
      colorStartHex: '#38BDF8',
      colorMidHex: '#818CF8',
      colorEndHex: '#EC4899',
    },
  },
  {
    id: 'quantum_nova',
    label: 'Quantum Nova',
    subtitle: 'Radial 360° burst sphere with high curl turbulence',
    config: {
      presetId: 'quantum_nova',
      count: 5500,
      shape: 'sphere_burst',
      gravity: -0.4,
      velocity: 3.3,
      turbulence: 1.2,
      speed: 1.05,
      pointSize: 18,
      spread: 1.1,
      colorStartHex: '#FFFFFF',
      colorMidHex: '#22D3EE',
      colorEndHex: '#6366F1',
    },
  },
  {
    id: 'arcane_embers',
    label: 'Arcane Embers',
    subtitle: 'Upward buoyant magic wisps with chaotic drift',
    config: {
      presetId: 'arcane_embers',
      count: 3500,
      shape: 'fountain',
      gravity: 1.85,
      velocity: 1.1,
      turbulence: 1.75,
      speed: 0.85,
      pointSize: 19,
      spread: 1.35,
      colorStartHex: '#FDE047',
      colorMidHex: '#FB7185',
      colorEndHex: '#7C3AED',
    },
  },
  {
    id: 'galaxy_core',
    label: 'Galaxy Spiral',
    subtitle: 'Logarithmic star arms rotating cleanly in 3D space',
    config: {
      presetId: 'galaxy_core',
      count: 8000,
      shape: 'galaxy_spiral',
      gravity: 0.0,
      velocity: 1.6,
      turbulence: 0.72,
      speed: 0.8,
      pointSize: 13,
      spread: 1.5,
      colorStartHex: '#A5F3FC',
      colorMidHex: '#38BDF8',
      colorEndHex: '#4338CA',
    },
  },
  {
    id: 'cyber_rain',
    label: 'Cyber Matrix Rain',
    subtitle: 'High-density emerald data cascade with tight spread',
    config: {
      presetId: 'cyber_rain',
      count: 5000,
      shape: 'fountain',
      gravity: -4.2,
      velocity: 0.8,
      turbulence: 0.35,
      speed: 1.15,
      pointSize: 12,
      spread: 1.8,
      colorStartHex: '#BBF7D0',
      colorMidHex: '#22C55E',
      colorEndHex: '#065F46',
    },
  },
];

export const DEFAULT_GPU_PARTICLE_CONFIG: GpuParticleConfig = {
  ...GPU_PARTICLE_PRESETS[0].config,
};

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

export function clampGpuParticleConfig(raw: GpuParticleConfig): GpuParticleConfig {
  const clamp = (v: number, min: number, max: number) =>
    Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;

  return {
    ...raw,
    count: Math.round(clamp(raw.count, 300, 15000)),
    gravity: Number(clamp(raw.gravity, -9.8, 8.0).toFixed(2)),
    velocity: Number(clamp(raw.velocity, 0.1, 6.0).toFixed(2)),
    turbulence: Number(clamp(raw.turbulence, 0, 3.0).toFixed(2)),
    speed: Number(clamp(raw.speed, 0.05, 3.5).toFixed(2)),
    pointSize: Number(clamp(raw.pointSize, 2, 42).toFixed(1)),
    spread: Number(clamp(raw.spread, 0.2, 3.0).toFixed(2)),
    colorStartHex: HEX_RE.test(raw.colorStartHex) ? raw.colorStartHex : '#FEF08A',
    colorMidHex: HEX_RE.test(raw.colorMidHex) ? raw.colorMidHex : '#F97316',
    colorEndHex: HEX_RE.test(raw.colorEndHex) ? raw.colorEndHex : '#DC2626',
  };
}

export function shapeToShaderIndex(shape: ParticleEmitterShape): number {
  switch (shape) {
    case 'fountain':
      return 0;
    case 'vortex_ring':
      return 1;
    case 'sphere_burst':
      return 2;
    case 'galaxy_spiral':
      return 3;
    default:
      return 0;
  }
}

export interface BuiltGpuParticleResult {
  group: THREE.Group;
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  count: number;
  updateUniforms: (cfg: GpuParticleConfig, elapsedTime: number) => void;
  disposables: Array<{ dispose: () => void }>;
}

// Deterministic pseudo-random helper so particles look consistent across snapshots
function seededRandom(index: number): number {
  const x = Math.sin(index * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function buildGpuParticleSystem(
  rawConfig: GpuParticleConfig,
  objectId: string,
): BuiltGpuParticleResult {
  const cfg = clampGpuParticleConfig(rawConfig);
  const count = cfg.count;

  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    positions[i3] = 0;
    positions[i3 + 1] = 0;
    positions[i3 + 2] = 0;

    // Normalized -1..+1 random seeds per axis
    seeds[i3] = seededRandom(i * 3 + 1) * 2 - 1;
    seeds[i3 + 1] = seededRandom(i * 3 + 2) * 2 - 1;
    seeds[i3 + 2] = seededRandom(i * 3 + 3) * 2 - 1;

    phases[i] = seededRandom(i * 7 + 5);
    sizes[i] = 0.55 + seededRandom(i * 11 + 9) * 0.95;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  // Generous bounding sphere so camera frustum culling never clips animated particles
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 8.0);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uShape: { value: shapeToShaderIndex(cfg.shape) },
      uGravity: { value: cfg.gravity },
      uVelocity: { value: cfg.velocity },
      uTurbulence: { value: cfg.turbulence },
      uSpeed: { value: cfg.speed },
      uPointSize: { value: cfg.pointSize },
      uSpread: { value: cfg.spread },
      uColorStart: { value: new THREE.Color(cfg.colorStartHex) },
      uColorMid: { value: new THREE.Color(cfg.colorMidHex) },
      uColorEnd: { value: new THREE.Color(cfg.colorEndHex) },
    },
    vertexShader: `
      attribute vec3 aSeed;
      attribute float aPhase;
      attribute float aSize;

      uniform float uTime;
      uniform float uShape;
      uniform float uGravity;
      uniform float uVelocity;
      uniform float uTurbulence;
      uniform float uSpeed;
      uniform float uPointSize;
      uniform float uSpread;

      varying float vAge;
      varying float vIntensity;

      void main() {
        float age = fract(uTime * uSpeed * 0.34 + aPhase);
        vAge = age;

        vec3 pos = vec3(0.0);
        vec3 vel = vec3(0.0);

        if (uShape < 0.5) {
          // 0: Fountain plume cone
          float angle = aSeed.x * 3.1415926;
          float rad = (0.15 + abs(aSeed.y) * 0.85) * uSpread * 0.65;
          pos = vec3(cos(angle) * rad * 0.3, 0.0, sin(angle) * rad * 0.3);
          vel = vec3(cos(angle) * rad * uVelocity, (0.65 + abs(aSeed.z) * 0.65) * uVelocity, sin(angle) * rad * uVelocity);
        } else if (uShape < 1.5) {
          // 1: Vortex ring torus orbit
          float theta = aSeed.x * 3.1415926 + uTime * uSpeed * 0.9;
          float ringR = (0.85 + aSeed.y * 0.25) * uSpread;
          pos = vec3(cos(theta) * ringR, aSeed.z * 0.18, sin(theta) * ringR);
          vec3 tangent = vec3(-sin(theta), 0.35, cos(theta));
          vel = normalize(tangent + vec3(0.0, aSeed.y * 0.4, 0.0)) * (uVelocity * 0.65);
        } else if (uShape < 2.5) {
          // 2: Radial sphere burst
          vec3 dir = normalize(aSeed + vec3(0.001, 0.002, -0.001));
          pos = dir * (0.12 * uSpread);
          vel = dir * (uVelocity * (0.55 + 0.55 * abs(aSeed.x)));
        } else {
          // 3: Logarithmic galaxy spiral
          float arm = floor((aSeed.x + 1.0) * 1.5);
          float dist = (0.25 + abs(aSeed.y) * 1.65) * uSpread;
          float spin = dist * 2.4 + arm * 2.094 + uTime * uSpeed * 0.85;
          pos = vec3(cos(spin) * dist, aSeed.z * (0.12 + 0.08 * dist), sin(spin) * dist);
          vel = vec3(-sin(spin) * 0.25, aSeed.z * 0.15, cos(spin) * 0.25) * uVelocity;
        }

        // Parabolic gravity & GPU 3D curl turbulence
        vec3 displaced = pos + vel * age;
        displaced.y += 0.5 * uGravity * age * age;

        float t = uTime * (0.9 + uSpeed * 0.4) + aPhase * 6.2831;
        vec3 curl = vec3(
          sin(displaced.y * 2.6 + t + aSeed.z * 4.0) * cos(displaced.z * 1.9 - t),
          cos(displaced.x * 2.3 - t + aSeed.x * 3.5) * sin(displaced.z * 2.1 + t),
          sin(displaced.x * 2.4 + t + aSeed.y * 4.2) * cos(displaced.y * 2.0 - t)
        );
        displaced += curl * (uTurbulence * 0.32 * age);

        vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        float lifeSize = sin(age * 3.1415926);
        vIntensity = clamp(lifeSize * 1.35, 0.0, 1.0);
        gl_PointSize = clamp(uPointSize * aSize * (0.45 + 0.75 * lifeSize) * (4.2 / max(1.0, -mvPosition.z)), 1.5, 68.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColorStart;
      uniform vec3 uColorMid;
      uniform vec3 uColorEnd;

      varying float vAge;
      varying float vIntensity;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;

        float core = exp(-d * d * 5.2);
        float halo = smoothstep(1.0, 0.0, d) * 0.45;
        float alpha = (core + halo) * vIntensity;

        vec3 col = vAge < 0.5
          ? mix(uColorStart, uColorMid, vAge * 2.0)
          : mix(uColorMid, uColorEnd, (vAge - 0.5) * 2.0);

        gl_FragColor = vec4(col * (0.85 + core * 0.75), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.userData.studioObjectId = objectId;
  points.frustumCulled = false;

  const ringGeo = new THREE.TorusGeometry(0.24, 0.012, 8, 36);
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(cfg.colorStartHex),
    transparent: true,
    opacity: 0.42,
  });
  const emitterRing = new THREE.Mesh(ringGeo, ringMat);
  emitterRing.rotation.x = Math.PI / 2;
  emitterRing.userData.studioObjectId = objectId;
  emitterRing.userData.isEmitterGizmo = true;

  const group = new THREE.Group();
  group.name = 'GPU Particle Field';
  group.userData.studioObjectId = objectId;
  group.add(points);
  group.add(emitterRing);

  const updateUniforms = (nextRaw: GpuParticleConfig, elapsedTime: number) => {
    const next = clampGpuParticleConfig(nextRaw);
    material.uniforms.uTime.value = elapsedTime;
    material.uniforms.uShape.value = shapeToShaderIndex(next.shape);
    material.uniforms.uGravity.value = next.gravity;
    material.uniforms.uVelocity.value = next.velocity;
    material.uniforms.uTurbulence.value = next.turbulence;
    material.uniforms.uSpeed.value = next.speed;
    material.uniforms.uPointSize.value = next.pointSize;
    material.uniforms.uSpread.value = next.spread;
    (material.uniforms.uColorStart.value as THREE.Color).set(next.colorStartHex);
    (material.uniforms.uColorMid.value as THREE.Color).set(next.colorMidHex);
    (material.uniforms.uColorEnd.value as THREE.Color).set(next.colorEndHex);
    ringMat.color.set(next.colorStartHex);
  };

  return {
    group,
    points,
    material,
    count,
    updateUniforms,
    disposables: [geometry, material, ringGeo, ringMat],
  };
}
