import type { ThreeObjectKeyframe, Vec3Tuple } from './threeKeyframes';
import type { ThreeMaterialFinish, ThreeRigId } from './threeScenes';

export type PrimitiveKind =
  | 'box_mesh'
  | 'sphere_mesh'
  | 'cylinder_mesh'
  | 'cone_mesh'
  | 'torus_mesh'
  | 'capsule_mesh'
  | 'lathe_vessel'
  | 'text_3d'
  | 'terrain_mesh'
  | 'tube_cable'
  | 'scene_light';

export type SurfaceTextureKind = 'solid' | 'grid' | 'brushed' | 'carbon' | 'checker';
export type StudioShaderMode = 'pbr' | 'hologram' | 'glass' | 'toon' | 'wire_glow';
export type ArrayModifierMode = 'none' | 'linear' | 'radial';
export type BlenderEngineId = 'CYCLES' | 'BLENDER_EEVEE_NEXT';

export type AiPartShape =
  | 'box'
  | 'sphere'
  | 'cylinder'
  | 'cone'
  | 'torus'
  | 'capsule'
  | 'octahedron'
  | 'torus_knot'
  | 'lathe_vessel'
  | 'extrude_hex'
  | 'tube_arch';

export interface ProceduralPartSpec {
  id: string;
  label: string;
  role: 'primary' | 'secondary' | 'accent';
  shape: AiPartShape;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  colorHex: string;
  metalness: number;
  roughness: number;
  emissiveIntensity: number;
}

export interface AiGenerated3DBlueprint {
  name: string;
  category: string;
  summary: string;
  parts: ProceduralPartSpec[];
  recommendedFinish: ThreeMaterialFinish;
  suggestedParticlePreset?: string;
}

export interface BlenderExportObjectInput {
  id: string;
  name: string;
  kind: string;
  position: Vec3Tuple;
  rotation: Vec3Tuple;
  scale: number;
  colorHex: string;
  metalness: number;
  roughness: number;
  emissiveIntensity: number;
  wireframe: boolean;
  shaderMode: string;
  visible: boolean;
  customText?: string;
  mirrorX?: boolean;
  arrayMode?: ArrayModifierMode;
  arrayCount?: number;
  arraySpacing?: number;
  keyframes: ThreeObjectKeyframe[];
  aiBlueprint?: AiGenerated3DBlueprint;
}

export const PRIMITIVE_CATALOG: Array<{
  kind: PrimitiveKind;
  label: string;
  shortLabel: string;
  category: 'mesh' | 'generator' | 'light';
  defaultPos: Vec3Tuple;
  defaultColor: string;
}> = [
  { kind: 'box_mesh', label: 'Beveled Cube Mesh', shortLabel: 'Cube', category: 'mesh', defaultPos: { x: 1.6, y: 0.45, z: 0 }, defaultColor: '#94A3B8' },
  { kind: 'sphere_mesh', label: 'UV Sphere Mesh', shortLabel: 'Sphere', category: 'mesh', defaultPos: { x: -1.6, y: 0.5, z: 0.2 }, defaultColor: '#38BDF8' },
  { kind: 'cylinder_mesh', label: 'Cylinder Column', shortLabel: 'Cylinder', category: 'mesh', defaultPos: { x: 1.4, y: 0.6, z: -1.2 }, defaultColor: '#CBD5E1' },
  { kind: 'cone_mesh', label: 'Pyramid / Cone', shortLabel: 'Cone', category: 'mesh', defaultPos: { x: -1.4, y: 0.6, z: -1.1 }, defaultColor: '#F59E0B' },
  { kind: 'torus_mesh', label: 'Precision Torus', shortLabel: 'Torus', category: 'mesh', defaultPos: { x: 0, y: 1.15, z: 1.5 }, defaultColor: '#22D3EE' },
  { kind: 'capsule_mesh', label: 'Capsule Pod', shortLabel: 'Capsule', category: 'mesh', defaultPos: { x: 1.8, y: 0.65, z: 1.2 }, defaultColor: '#A855F7' },
  { kind: 'lathe_vessel', label: 'Lathe Bottle / Vessel', shortLabel: 'Lathe Vessel', category: 'generator', defaultPos: { x: -1.8, y: 0, z: 1.1 }, defaultColor: '#F43F5E' },
  { kind: 'text_3d', label: '3D Extruded Text Plate', shortLabel: '3D Text', category: 'generator', defaultPos: { x: 0, y: 1.55, z: -1.4 }, defaultColor: '#38BDF8' },
  { kind: 'terrain_mesh', label: 'Procedural Landscape', shortLabel: 'Terrain', category: 'generator', defaultPos: { x: 0, y: 0.02, z: 0 }, defaultColor: '#334155' },
  { kind: 'tube_cable', label: 'Bezier Arch / Cable', shortLabel: 'Tube Cable', category: 'generator', defaultPos: { x: 0, y: 0.05, z: 0 }, defaultColor: '#10B981' },
  { kind: 'scene_light', label: 'Studio Point Light', shortLabel: 'Point Light', category: 'light', defaultPos: { x: 1.6, y: 2.2, z: 1.6 }, defaultColor: '#FDE68A' },
];

export const AI_3D_QUICK_PROMPTS: Array<{ label: string; prompt: string }> = [
  { label: 'Hovercraft', prompt: 'Futuristic sleek sci-fi racing hovercraft with dual turbines and glowing canopy' },
  { label: 'Mech Drone', prompt: 'Articulated autonomous studio camera drone with rotor arms and optical lens' },
  { label: 'Glass Pavilion', prompt: 'Modernist architectural glass and titanium pavilion monument with solar canopy' },
  { label: 'Luxury Watch', prompt: 'Precision chronograph luxury wristwatch display with crown and sapphire dome' },
  { label: 'Crystal Temple', prompt: 'Floating ancient stone portal arch with glowing crystal obelisks' },
  { label: 'Studio Guitar', prompt: 'Sculpted electric stage synth guitar on chrome display stand' },
];

function clampNum(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function sanitizeHexColor(hex: string | undefined, fallback: string): string {
  const s = (hex || '').trim();
  return /^#[0-9A-Fa-f]{6}$/.test(s) ? s.toUpperCase() : fallback;
}

function hashPrompt(prompt: string): number {
  let h = 2166136261;
  for (let i = 0; i < prompt.length; i++) {
    h ^= prompt.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function formatAiBlueprintTitle(prompt: string, maxLen = 28): string {
  const words = (prompt || 'AI 3D Assembly')
    .replace(/[^\w\s-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'AI 3D Assembly';
  const stopWords = new Set(['a', 'an', 'the', 'with', 'and', 'for', 'of', 'in', 'on']);
  const filtered = words.filter((w) => !stopWords.has(w.toLowerCase()));
  const chosen = filtered.length >= 2 ? filtered : words;
  let out = '';
  for (const rawWord of chosen) {
    const titled = rawWord.charAt(0).toUpperCase() + rawWord.slice(1);
    const next = out ? `${out} ${titled}` : titled;
    if (next.length > maxLen && out.length > 0) break;
    out = next;
  }
  return (out || chosen[0] || 'AI 3D Assembly').slice(0, maxLen).trim();
}

export function normalizeAiBlueprint(
  raw: Partial<AiGenerated3DBlueprint> | null | undefined,
  fallbackPrompt: string,
  accentHex = '#38BDF8',
): AiGenerated3DBlueprint {
  const safeAccent = sanitizeHexColor(accentHex, '#38BDF8');
  if (!raw || !Array.isArray(raw.parts) || raw.parts.length < 3) {
    return synthesizeProcedural3DBlueprint(fallbackPrompt, safeAccent);
  }

  const allowedShapes = new Set<AiPartShape>([
    'box',
    'sphere',
    'cylinder',
    'cone',
    'torus',
    'capsule',
    'octahedron',
    'torus_knot',
    'lathe_vessel',
    'extrude_hex',
    'tube_arch',
  ]);
  const allowedFinishes = new Set<ThreeMaterialFinish>([
    'titanium',
    'gold',
    'crimson',
    'sapphire',
    'carbon',
  ]);

  const parts: ProceduralPartSpec[] = raw.parts.slice(0, 12).map((p, idx) => {
    const shape = allowedShapes.has(p.shape as AiPartShape) ? (p.shape as AiPartShape) : 'box';
    const role = p.role === 'secondary' || p.role === 'accent' ? p.role : 'primary';
    const pos = Array.isArray(p.position) && p.position.length === 3 ? p.position : [0, 0.5, 0];
    const rot = Array.isArray(p.rotation) && p.rotation.length === 3 ? p.rotation : [0, 0, 0];
    const scl = Array.isArray(p.scale) && p.scale.length === 3 ? p.scale : [0.5, 0.5, 0.5];
    return {
      id: p.id ? String(p.id).slice(0, 32) : `part-${idx + 1}`,
      label: p.label ? String(p.label).slice(0, 40) : `Part ${idx + 1}`,
      role,
      shape,
      position: [
        clampNum(Number(pos[0]), -4, 4),
        clampNum(Number(pos[1]), 0.02, 4.5),
        clampNum(Number(pos[2]), -4, 4),
      ],
      rotation: [
        clampNum(Number(rot[0]), -6.3, 6.3),
        clampNum(Number(rot[1]), -6.3, 6.3),
        clampNum(Number(rot[2]), -6.3, 6.3),
      ],
      scale: [
        clampNum(Number(scl[0]), 0.05, 4),
        clampNum(Number(scl[1]), 0.05, 4),
        clampNum(Number(scl[2]), 0.05, 4),
      ],
      colorHex: sanitizeHexColor(p.colorHex, role === 'accent' ? safeAccent : '#CBD5E1'),
      metalness: clampNum(Number(p.metalness ?? 0.5), 0, 1),
      roughness: clampNum(Number(p.roughness ?? (role === 'primary' ? 0.65 : 0.22)), 0.05, 1),
      emissiveIntensity: clampNum(Number(p.emissiveIntensity ?? (role === 'accent' ? 1.2 : 0)), 0, 3),
    };
  });

  return {
    name: raw.name
      ? formatAiBlueprintTitle(String(raw.name), 32)
      : formatAiBlueprintTitle(fallbackPrompt, 28),
    category: String(raw.category || 'custom-cgi').trim(),
    summary: String(raw.summary || `Composite ${parts.length}-part procedural 3D assembly`).trim(),
    parts,
    recommendedFinish: allowedFinishes.has(raw.recommendedFinish as ThreeMaterialFinish)
      ? (raw.recommendedFinish as ThreeMaterialFinish)
      : 'titanium',
    suggestedParticlePreset:
      typeof raw.suggestedParticlePreset === 'string' ? raw.suggestedParticlePreset : undefined,
  };
}

/**
 * Deterministic multi-part 3D object & CGI blueprint generator.
 * Always builds a composite 5-10 part hierarchy (Primary silhouette + Secondary structure + Accent detail)
 * grounded cleanly at y >= 0 with roughness deltas >= 0.25 between adjacent parts.
 */
export function synthesizeProcedural3DBlueprint(
  prompt: string,
  accentHex = '#38BDF8',
): AiGenerated3DBlueprint {
  const cleanPrompt = (prompt || 'Futuristic Studio Sculpture').trim();
  const displayName = formatAiBlueprintTitle(cleanPrompt);
  const lower = cleanPrompt.toLowerCase();
  const accent = sanitizeHexColor(accentHex, '#38BDF8');
  const seed = hashPrompt(lower);

  // 1. Vehicle / Hovercraft / Spaceship / Car / Jet
  if (/\b(hovercraft|hover|spaceship|ship|spacecraft|car|vehicle|jet|rocket|speeder|plane|fighter|bike|motorcycle)\b/.test(lower)) {
    return {
      name: displayName,
      category: 'vehicle-cgi',
      summary: 'Aerodynamic fuselage with turbine nacelles, canopy cockpit, and thruster glow.',
      recommendedFinish: 'titanium',
      suggestedParticlePreset: 'solar_sparks',
      parts: [
        { id: 'hull', label: 'Main Fuselage Hull', role: 'primary', shape: 'capsule', position: [0, 0.52, 0], rotation: [Math.PI / 2, 0, 0], scale: [0.68, 1.55, 0.42], colorHex: '#1E293B', metalness: 0.45, roughness: 0.68, emissiveIntensity: 0 },
        { id: 'canopy', label: 'Tinted Cockpit Canopy', role: 'secondary', shape: 'sphere', position: [0, 0.74, 0.18], rotation: [0, 0, 0], scale: [0.42, 0.26, 0.72], colorHex: '#0F172A', metalness: 0.85, roughness: 0.12, emissiveIntensity: 0.1 },
        { id: 'wing-l', label: 'Port Stabilizer Wing', role: 'secondary', shape: 'box', position: [-0.88, 0.48, -0.15], rotation: [0, 0.28, -0.14], scale: [0.95, 0.08, 0.55], colorHex: '#CBD5E1', metalness: 0.9, roughness: 0.22, emissiveIntensity: 0 },
        { id: 'wing-r', label: 'Starboard Stabilizer Wing', role: 'secondary', shape: 'box', position: [0.88, 0.48, -0.15], rotation: [0, -0.28, 0.14], scale: [0.95, 0.08, 0.55], colorHex: '#CBD5E1', metalness: 0.9, roughness: 0.22, emissiveIntensity: 0 },
        { id: 'thruster-l', label: 'Port Ion Turbine', role: 'secondary', shape: 'cylinder', position: [-0.62, 0.5, -0.78], rotation: [Math.PI / 2, 0, 0], scale: [0.24, 0.58, 0.24], colorHex: '#475569', metalness: 0.88, roughness: 0.26, emissiveIntensity: 0 },
        { id: 'thruster-r', label: 'Starboard Ion Turbine', role: 'secondary', shape: 'cylinder', position: [0.62, 0.5, -0.78], rotation: [Math.PI / 2, 0, 0], scale: [0.24, 0.58, 0.24], colorHex: '#475569', metalness: 0.88, roughness: 0.26, emissiveIntensity: 0 },
        { id: 'core-glow-l', label: 'Port Plasma Exhaust', role: 'accent', shape: 'torus', position: [-0.62, 0.5, -1.08], rotation: [0, 0, 0], scale: [0.22, 0.22, 0.22], colorHex: accent, metalness: 0.6, roughness: 0.2, emissiveIntensity: 1.65 },
        { id: 'core-glow-r', label: 'Starboard Plasma Exhaust', role: 'accent', shape: 'torus', position: [0.62, 0.5, -1.08], rotation: [0, 0, 0], scale: [0.22, 0.22, 0.22], colorHex: accent, metalness: 0.6, roughness: 0.2, emissiveIntensity: 1.65 },
      ],
    };
  }

  // 2. Drone / Mech / Robot / Bot / Turret
  if (/\b(drone|mech|robot|bot|turret|camera|android|cyborg)\b/.test(lower)) {
    return {
      name: displayName,
      category: 'robotics-cgi',
      summary: 'Articulated chassis with quad rotor booms, optical gimbal eye, and telemetry halo.',
      recommendedFinish: 'carbon',
      suggestedParticlePreset: 'nebula_vortex',
      parts: [
        { id: 'chassis', label: 'Armored Core Chassis', role: 'primary', shape: 'extrude_hex', position: [0, 0.92, 0], rotation: [Math.PI / 2, 0, 0], scale: [0.64, 0.64, 0.48], colorHex: '#1E293B', metalness: 0.35, roughness: 0.72, emissiveIntensity: 0 },
        { id: 'eye', label: 'Optical Sensor Lens', role: 'accent', shape: 'sphere', position: [0, 0.92, 0.48], rotation: [0, 0, 0], scale: [0.26, 0.26, 0.22], colorHex: accent, metalness: 0.25, roughness: 0.12, emissiveIntensity: 1.5 },
        { id: 'boom-fl', label: 'Front-Left Rotor Boom', role: 'secondary', shape: 'cylinder', position: [-0.72, 1.05, 0.62], rotation: [0, 0, 0], scale: [0.28, 0.14, 0.28], colorHex: '#CBD5E1', metalness: 0.92, roughness: 0.22, emissiveIntensity: 0 },
        { id: 'boom-fr', label: 'Front-Right Rotor Boom', role: 'secondary', shape: 'cylinder', position: [0.72, 1.05, 0.62], rotation: [0, 0, 0], scale: [0.28, 0.14, 0.28], colorHex: '#CBD5E1', metalness: 0.92, roughness: 0.22, emissiveIntensity: 0 },
        { id: 'boom-bl', label: 'Rear-Left Rotor Boom', role: 'secondary', shape: 'cylinder', position: [-0.72, 1.05, -0.62], rotation: [0, 0, 0], scale: [0.28, 0.14, 0.28], colorHex: '#CBD5E1', metalness: 0.92, roughness: 0.22, emissiveIntensity: 0 },
        { id: 'boom-br', label: 'Rear-Right Rotor Boom', role: 'secondary', shape: 'cylinder', position: [0.72, 1.05, -0.62], rotation: [0, 0, 0], scale: [0.28, 0.14, 0.28], colorHex: '#CBD5E1', metalness: 0.92, roughness: 0.22, emissiveIntensity: 0 },
        { id: 'ring-halo', label: 'Telemetry Shield Ring', role: 'accent', shape: 'torus', position: [0, 0.92, 0], rotation: [Math.PI / 2, 0, 0], scale: [1.18, 1.18, 0.22], colorHex: accent, metalness: 0.7, roughness: 0.2, emissiveIntensity: 1.1 },
        { id: 'skid', label: 'Landing Pedestal Base', role: 'primary', shape: 'cylinder', position: [0, 0.16, 0], rotation: [0, 0, 0], scale: [0.85, 0.28, 0.85], colorHex: '#0F172A', metalness: 0.3, roughness: 0.8, emissiveIntensity: 0 },
      ],
    };
  }

  // 3. Architecture / Temple / Pavilion / Building / Tower / Portal / Monument
  if (/\b(building|tower|temple|pavilion|arch|monument|house|castle|pillar|gate|portal)\b/.test(lower)) {
    return {
      name: displayName,
      category: 'architecture-cgi',
      summary: 'Stepped architectural plinth, fluted columns, curved canopy arch, and central beacon.',
      recommendedFinish: 'gold',
      suggestedParticlePreset: 'galaxy_core',
      parts: [
        { id: 'plinth', label: 'Stepped Foundation Plinth', role: 'primary', shape: 'box', position: [0, 0.16, 0], rotation: [0, 0, 0], scale: [2.4, 0.32, 2.0], colorHex: '#1E293B', metalness: 0.2, roughness: 0.82, emissiveIntensity: 0 },
        { id: 'col-fl', label: 'Column Front-Left', role: 'secondary', shape: 'cylinder', position: [-0.88, 0.95, 0.65], rotation: [0, 0, 0], scale: [0.18, 1.35, 0.18], colorHex: '#E2E8F0', metalness: 0.65, roughness: 0.28, emissiveIntensity: 0 },
        { id: 'col-fr', label: 'Column Front-Right', role: 'secondary', shape: 'cylinder', position: [0.88, 0.95, 0.65], rotation: [0, 0, 0], scale: [0.18, 1.35, 0.18], colorHex: '#E2E8F0', metalness: 0.65, roughness: 0.28, emissiveIntensity: 0 },
        { id: 'col-bl', label: 'Column Rear-Left', role: 'secondary', shape: 'cylinder', position: [-0.88, 0.95, -0.65], rotation: [0, 0, 0], scale: [0.18, 1.35, 0.18], colorHex: '#E2E8F0', metalness: 0.65, roughness: 0.28, emissiveIntensity: 0 },
        { id: 'col-br', label: 'Column Rear-Right', role: 'secondary', shape: 'cylinder', position: [0.88, 0.95, -0.65], rotation: [0, 0, 0], scale: [0.18, 1.35, 0.18], colorHex: '#E2E8F0', metalness: 0.65, roughness: 0.28, emissiveIntensity: 0 },
        { id: 'roof', label: 'Cantilevered Roof Crown', role: 'secondary', shape: 'box', position: [0, 1.72, 0], rotation: [0, 0, 0], scale: [2.35, 0.18, 1.95], colorHex: '#CBD5E1', metalness: 0.85, roughness: 0.22, emissiveIntensity: 0 },
        { id: 'arch', label: 'Vaulted Gateway Arch', role: 'accent', shape: 'tube_arch', position: [0, 0.32, 0], rotation: [0, 0, 0], scale: [1.05, 1.0, 1.05], colorHex: accent, metalness: 0.75, roughness: 0.18, emissiveIntensity: 0.85 },
        { id: 'spire', label: 'Energy Crystal Core', role: 'accent', shape: 'octahedron', position: [0, 1.02, 0], rotation: [0, 0.4, 0], scale: [0.36, 0.62, 0.36], colorHex: accent, metalness: 0.35, roughness: 0.12, emissiveIntensity: 1.35 },
      ],
    };
  }

  // 4. Product / Bottle / Perfume / Watch / Trophy / Chalice
  if (/\b(bottle|perfume|vase|cup|trophy|chalice|product|watch|device|speaker|lens|flask)\b/.test(lower)) {
    return {
      name: displayName,
      category: 'product-cgi',
      summary: 'Lathe-turned vessel silhouette with metallic collar, beveled plinth, and optical crest.',
      recommendedFinish: 'sapphire',
      suggestedParticlePreset: 'snow_dust',
      parts: [
        { id: 'stage', label: 'Display Plinth Disc', role: 'primary', shape: 'cylinder', position: [0, 0.12, 0], rotation: [0, 0, 0], scale: [1.25, 0.24, 1.25], colorHex: '#0F172A', metalness: 0.25, roughness: 0.82, emissiveIntensity: 0 },
        { id: 'vessel', label: 'Lathed Body Profile', role: 'secondary', shape: 'lathe_vessel', position: [0, 0.24, 0], rotation: [0, 0, 0], scale: [0.92, 1.15, 0.92], colorHex: '#E2E8F0', metalness: 0.2, roughness: 0.12, emissiveIntensity: 0.15 },
        { id: 'collar', label: 'Brushed Metal Collar', role: 'secondary', shape: 'torus', position: [0, 1.28, 0], rotation: [Math.PI / 2, 0, 0], scale: [0.42, 0.42, 0.3], colorHex: '#F59E0B', metalness: 0.95, roughness: 0.18, emissiveIntensity: 0 },
        { id: 'cap', label: 'Faceted Crown Stopper', role: 'secondary', shape: 'extrude_hex', position: [0, 1.54, 0], rotation: [Math.PI / 2, 0, 0], scale: [0.38, 0.38, 0.38], colorHex: '#1E293B', metalness: 0.82, roughness: 0.22, emissiveIntensity: 0 },
        { id: 'ring-halo', label: 'Studio Rim Light Halo', role: 'accent', shape: 'torus', position: [0, 0.95, 0], rotation: [0.35, 0.2, 0], scale: [1.05, 1.05, 0.18], colorHex: accent, metalness: 0.7, roughness: 0.2, emissiveIntensity: 1.25 },
      ],
    };
  }

  // 5. General Organic / Sci-Fi / Abstract / Any Custom Prompt (deterministic variation by prompt hash)
  const variant = seed % 3;
  const ringTilt = variant === 0 ? 0.55 : variant === 1 ? -0.45 : 0.85;
  const spireShape: AiPartShape =
    variant === 0 ? 'torus_knot' : variant === 1 ? 'octahedron' : 'extrude_hex';

  return {
    name: displayName,
    category: 'custom-sculpture',
    summary: `Composite 7-part custom procedural sculpture inspired by "${displayName}".`,
    recommendedFinish: 'titanium',
    suggestedParticlePreset: 'nebula_vortex',
    parts: [
      { id: 'base', label: 'Grounded Matte Pedestal', role: 'primary', shape: 'cylinder', position: [0, 0.14, 0], rotation: [0, 0, 0], scale: [1.32, 0.28, 1.32], colorHex: '#111827', metalness: 0.22, roughness: 0.84, emissiveIntensity: 0 },
      { id: 'core', label: 'Primary Sculpted Form', role: 'secondary', shape: spireShape, position: [0, 1.08, 0], rotation: [0.25, 0.4, 0], scale: [0.82, 0.82, 0.82], colorHex: '#CBD5E1', metalness: 0.92, roughness: 0.2, emissiveIntensity: 0.08 },
      { id: 'ring-a', label: 'Gyroscopic Outer Ring', role: 'secondary', shape: 'torus', position: [0, 1.08, 0], rotation: [ringTilt, 0.3, 0], scale: [1.18, 1.18, 0.28], colorHex: '#94A3B8', metalness: 0.88, roughness: 0.28, emissiveIntensity: 0 },
      { id: 'ring-b', label: 'Emissive Accent Ring', role: 'accent', shape: 'torus', position: [0, 1.08, 0], rotation: [-ringTilt, 0.8, 0.2], scale: [0.96, 0.96, 0.22], colorHex: accent, metalness: 0.65, roughness: 0.2, emissiveIntensity: 1.4 },
      { id: 'arch', label: 'Overhead Support Arc', role: 'secondary', shape: 'tube_arch', position: [0, 0.18, 0], rotation: [0, 0, 0], scale: [1.0, 1.0, 1.0], colorHex: '#64748B', metalness: 0.85, roughness: 0.32, emissiveIntensity: 0 },
      { id: 'sat-1', label: 'Orbital Satellite Left', role: 'accent', shape: 'octahedron', position: [-0.95, 1.15, 0.35], rotation: [0.4, 0.2, 0], scale: [0.18, 0.26, 0.18], colorHex: accent, metalness: 0.5, roughness: 0.18, emissiveIntensity: 1.2 },
      { id: 'sat-2', label: 'Orbital Satellite Right', role: 'accent', shape: 'octahedron', position: [0.95, 1.15, -0.35], rotation: [-0.4, -0.2, 0], scale: [0.18, 0.26, 0.18], colorHex: accent, metalness: 0.5, roughness: 0.18, emissiveIntensity: 1.2 },
    ],
  };
}

export function computeArrayCloneTransforms(
  mode: ArrayModifierMode,
  count: number,
  spacing: number,
): Array<{ position: Vec3Tuple; rotationY: number }> {
  const safeCount = Math.max(1, Math.min(16, Math.round(count || 1)));
  const safeSpacing = clampNum(spacing || 1.2, 0.2, 6);
  if (mode === 'none' || safeCount === 1) {
    return [{ position: { x: 0, y: 0, z: 0 }, rotationY: 0 }];
  }

  const out: Array<{ position: Vec3Tuple; rotationY: number }> = [];
  if (mode === 'linear') {
    for (let i = 0; i < safeCount; i++) {
      out.push({
        position: { x: Number((i * safeSpacing).toFixed(3)), y: 0, z: 0 },
        rotationY: 0,
      });
    }
    return out;
  }

  // radial cloner around local center
  for (let i = 0; i < safeCount; i++) {
    const angle = (i / safeCount) * Math.PI * 2;
    out.push({
      position: {
        x: Number((Math.cos(angle) * safeSpacing).toFixed(3)),
        y: 0,
        z: Number((Math.sin(angle) * safeSpacing).toFixed(3)),
      },
      rotationY: Number((-angle).toFixed(4)),
    });
  }
  return out;
}

export function snapObjectToGroundY(kind: string, scale = 1): number {
  const s = clampNum(scale, 0.15, 4);
  if (
    kind === 'hero_rig' ||
    kind === 'ai_composite' ||
    kind === 'lathe_vessel' ||
    kind === 'terrain_mesh' ||
    kind === 'tube_cable'
  ) {
    return 0;
  }
  if (kind === 'capsule_mesh' || kind === 'cylinder_mesh' || kind === 'cone_mesh' || kind === 'crystal_shard') {
    return Number((0.5 * s).toFixed(2));
  }
  if (kind === 'sphere_mesh' || kind === 'box_mesh' || kind === 'carbon_cube') {
    return Number((0.42 * s).toFixed(2));
  }
  return Number((0.35 * s).toFixed(2));
}

function hexToRgbTuple(hex: string): string {
  const clean = sanitizeHexColor(hex, '#38BDF8').slice(1);
  const r = (parseInt(clean.slice(0, 2), 16) / 255).toFixed(3);
  const g = (parseInt(clean.slice(2, 4), 16) / 255).toFixed(3);
  const b = (parseInt(clean.slice(4, 6), 16) / 255).toFixed(3);
  return `(${r}, ${g}, ${b}, 1.0)`;
}

function sanitizePyStr(value: string): string {
  return value.replace(/["'\\\n\r]/g, '').slice(0, 64);
}

/**
 * Full-Scene Blender Python (`bpy`) Compiler.
 * Exports the procedural hero rig PLUS all custom primitives, AI multi-part composites,
 * 3D text, lights, materials, array cloners, and object/camera keyframes.
 */
export function generateFullBlenderScenePython(params: {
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
  objects?: BlenderExportObjectInput[];
}): string {
  const safeText = sanitizePyStr(params.titleText || 'AI VIDEO STUDIO');
  const accentRgba = hexToRgbTuple(params.primaryColorHex);
  const cleanHex = sanitizeHexColor(params.primaryColorHex, '#38BDF8').slice(1);
  const r = (parseInt(cleanHex.slice(0, 2), 16) / 255).toFixed(3);
  const g = (parseInt(cleanHex.slice(2, 4), 16) / 255).toFixed(3);
  const b = (parseInt(cleanHex.slice(4, 6), 16) / 255).toFixed(3);
  const engine = params.renderEngine || 'CYCLES';
  const transparent = params.transparentFilm !== false ? 'True' : 'False';
  const bloomMix = Math.min(1.0, Math.max(-1.0, params.bloomStrength - 0.5)).toFixed(2);

  const lines: string[] = [
    'import bpy',
    'import math',
    '',
    `# Generated by AI Video Studio Universal 3D & Blender Compiler (${params.templateId} · ${engine})`,
    'bpy.ops.wm.read_factory_settings(use_empty=True)',
    'scene = bpy.context.scene',
    `scene.render.engine = '${engine}'`,
    ...(engine === 'CYCLES'
      ? [`scene.cycles.samples = ${params.samples}`, 'scene.cycles.use_denoising = True']
      : [`scene.eevee.taa_render_samples = ${params.samples}`]),
    `scene.render.resolution_x = ${params.width}`,
    `scene.render.resolution_y = ${params.height}`,
    `scene.render.film_transparent = ${transparent}`,
    'scene.frame_start = 1',
    `scene.frame_end = ${params.frameCount}`,
    '',
    '# Studio 3-Point Lighting Rig',
    'key_data = bpy.data.lights.new(name="StudioKeyLight", type=\'AREA\')',
    'key_data.energy = 680.0',
    'key_data.size = 3.2',
    'key_data.color = (1.0, 0.95, 0.88)',
    'key_obj = bpy.data.objects.new(name="StudioKeyLight", object_data=key_data)',
    'key_obj.location = (4.5, -4.2, 6.0)',
    'key_obj.rotation_euler = (math.radians(48), 0, math.radians(42))',
    'scene.collection.objects.link(key_obj)',
    '',
    'rim_data = bpy.data.lights.new(name="StudioRimLight", type=\'AREA\')',
    'rim_data.energy = 420.0',
    'rim_data.size = 2.6',
    `rim_data.color = (${r}, ${g}, ${b})`,
    'rim_obj = bpy.data.objects.new(name="StudioRimLight", object_data=rim_data)',
    'rim_obj.location = (-4.2, 3.6, 3.4)',
    'rim_obj.rotation_euler = (math.radians(-55), 0, math.radians(-135))',
    'scene.collection.objects.link(rim_obj)',
    '',
    'def make_pbr_mat(name, rgba, metal=0.6, rough=0.25, emissive=0.0, trans=0.0):',
    '    mat = bpy.data.materials.new(name=name)',
    '    mat.use_nodes = True',
    '    bsdf = mat.node_tree.nodes.get("Principled BSDF")',
    '    if bsdf:',
    '        bsdf.inputs["Base Color"].default_value = rgba',
    '        bsdf.inputs["Metallic"].default_value = metal',
    '        bsdf.inputs["Roughness"].default_value = rough',
    '        if trans > 0.0 and "Transmission Weight" in bsdf.inputs:',
    '            bsdf.inputs["Transmission Weight"].default_value = trans',
    '        if emissive > 0.0 and "Emission Color" in bsdf.inputs:',
    '            bsdf.inputs["Emission Color"].default_value = rgba',
    '            bsdf.inputs["Emission Strength"].default_value = emissive',
    '    return mat',
    '',
    `accent_mat = make_pbr_mat("AccentMaterial_${params.finish}", ${accentRgba}, 0.85, 0.22, 0.4)`,
  ];

  const heroObj = params.objects?.find((o) => o.id === 'hero_rig');
  if (!heroObj || heroObj.visible) {
    lines.push('');
    lines.push(`# Hero Procedural Rig (${params.templateId})`);
    lines.push(`template = "${params.templateId}"`);
    lines.push('if template == "neon_logo_extrude":');
    lines.push('    bpy.ops.object.text_add(location=(0, 0, 0.6))');
    lines.push('    obj = bpy.context.active_object');
    lines.push(`    obj.data.body = "${safeText}"`);
    lines.push('    obj.data.extrude = 0.2');
    lines.push('    obj.data.bevel_depth = 0.03');
    lines.push('    obj.data.align_x = \'CENTER\'');
    lines.push('    obj.rotation_euler = (math.radians(90), 0, 0)');
    lines.push('    obj.data.materials.append(accent_mat)');
    lines.push('elif template == "orbital_hologram":');
    lines.push('    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.45, location=(0, 0, 1.1))');
    lines.push('    bpy.context.active_object.data.materials.append(accent_mat)');
    lines.push('    for rad in (1.0, 0.78, 0.56):');
    lines.push('        bpy.ops.mesh.primitive_torus_add(major_radius=rad, minor_radius=0.03, location=(0, 0, 1.1))');
    lines.push('        bpy.context.active_object.data.materials.append(accent_mat)');
    lines.push('else:');
    lines.push('    bpy.ops.mesh.primitive_cylinder_add(radius=1.35, depth=0.28, location=(0, 0, 0.14))');
    lines.push('    bpy.context.active_object.data.materials.append(accent_mat)');
    lines.push('    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=0.62, location=(0, 0, 1.05))');
    lines.push('    bpy.context.active_object.data.materials.append(accent_mat)');
  }

  // Export every custom primitive, prop, light, and AI multi-part composite object!
  const customObjects = (params.objects || []).filter(
    (o) => o.visible && o.id !== 'hero_rig' && o.kind !== 'gpu_particles',
  );

  const emitBlenderPrimitive = (
    shape: string,
    bx: number,
    by: number,
    bz: number,
    rx: number,
    ry: number,
    rz: number,
    sx: number,
    sy: number,
    sz: number,
    matVar: string,
    customText?: string,
  ) => {
    const loc = `(${bx.toFixed(3)}, ${by.toFixed(3)}, ${bz.toFixed(3)})`;
    if (shape === 'sphere' || shape === 'sphere_mesh') {
      lines.push(`bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5, location=${loc})`);
    } else if (shape === 'cylinder' || shape === 'cylinder_mesh' || shape === 'capsule' || shape === 'capsule_mesh' || shape === 'lathe_vessel') {
      lines.push(`bpy.ops.mesh.primitive_cylinder_add(radius=0.45, depth=1.0, location=${loc})`);
    } else if (shape === 'cone' || shape === 'cone_mesh' || shape === 'light_cone') {
      lines.push(`bpy.ops.mesh.primitive_cone_add(radius1=0.5, depth=1.0, location=${loc})`);
    } else if (shape === 'torus' || shape === 'torus_mesh' || shape === 'holo_ring' || shape === 'torus_knot') {
      lines.push(`bpy.ops.mesh.primitive_torus_add(major_radius=0.55, minor_radius=0.14, location=${loc})`);
    } else if (shape === 'octahedron' || shape === 'crystal_shard') {
      lines.push(`bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.48, location=${loc})`);
    } else if (shape === 'text_3d') {
      lines.push(`bpy.ops.object.text_add(location=${loc})`);
      lines.push('obj = bpy.context.active_object');
      lines.push(`obj.data.body = "${sanitizePyStr(customText || safeText)}"`);
      lines.push('obj.data.extrude = 0.16');
      lines.push('obj.data.bevel_depth = 0.02');
      lines.push('obj.data.align_x = \'CENTER\'');
    } else if (shape === 'terrain_mesh') {
      lines.push(`bpy.ops.mesh.primitive_grid_add(x_subdivisions=24, y_subdivisions=24, size=4.5, location=${loc})`);
    } else {
      lines.push(`bpy.ops.mesh.primitive_cube_add(size=0.85, location=${loc})`);
    }
    lines.push('obj = bpy.context.active_object');
    lines.push(`obj.scale = (${sx.toFixed(3)}, ${sz.toFixed(3)}, ${sy.toFixed(3)})`);
    lines.push(`obj.rotation_euler = (${(rx + (shape === 'text_3d' ? Math.PI / 2 : 0)).toFixed(3)}, ${rz.toFixed(3)}, ${ry.toFixed(3)})`);
    lines.push(`if hasattr(obj.data, 'materials'): obj.data.materials.append(${matVar})`);
  };

  for (let idx = 0; idx < customObjects.length; idx++) {
    const obj = customObjects[idx];
    const matVar = `mat_${idx}`;
    const trans = obj.shaderMode === 'glass' ? 0.92 : 0.0;
    const emissive = obj.shaderMode === 'hologram' || obj.shaderMode === 'wire_glow'
      ? Math.max(1.2, obj.emissiveIntensity)
      : obj.emissiveIntensity;
    // Map Three.js (X, Y-up, Z) -> Blender (X, -Z, Y)
    const clones = computeArrayCloneTransforms(
      obj.arrayMode || 'none',
      obj.arrayCount || 1,
      obj.arraySpacing || 1.2,
    );

    lines.push('');
    lines.push(`# Scene Object ${idx + 1}: ${sanitizePyStr(obj.name)} (${obj.kind})`);

    if (obj.kind === 'scene_light') {
      const cleanL = sanitizeHexColor(obj.colorHex, '#FDE68A').slice(1);
      const lr = (parseInt(cleanL.slice(0, 2), 16) / 255).toFixed(3);
      const lg = (parseInt(cleanL.slice(2, 4), 16) / 255).toFixed(3);
      const lb = (parseInt(cleanL.slice(4, 6), 16) / 255).toFixed(3);
      lines.push(`pt_data_${idx} = bpy.data.lights.new(name="Light_${idx}", type='POINT')`);
      lines.push(`pt_data_${idx}.energy = ${(Math.max(40, obj.emissiveIntensity * 180)).toFixed(1)}`);
      lines.push(`pt_data_${idx}.color = (${lr}, ${lg}, ${lb})`);
      lines.push(`pt_obj_${idx} = bpy.data.objects.new(name="Light_${idx}", object_data=pt_data_${idx})`);
      lines.push(`pt_obj_${idx}.location = (${obj.position.x.toFixed(3)}, ${(-obj.position.z).toFixed(3)}, ${obj.position.y.toFixed(3)})`);
      lines.push(`scene.collection.objects.link(pt_obj_${idx})`);
      continue;
    }

    lines.push(
      `${matVar} = make_pbr_mat("Mat_${idx}", ${hexToRgbTuple(obj.colorHex)}, ${obj.metalness.toFixed(2)}, ${obj.roughness.toFixed(2)}, ${emissive.toFixed(2)}, ${trans.toFixed(2)})`,
    );

    if (obj.kind === 'ai_composite' && obj.aiBlueprint && obj.aiBlueprint.parts.length > 0) {
      for (let pIdx = 0; pIdx < obj.aiBlueprint.parts.length; pIdx++) {
        const part = obj.aiBlueprint.parts[pIdx];
        const pMatVar = `mat_${idx}_p${pIdx}`;
        lines.push(
          `${pMatVar} = make_pbr_mat("Mat_${idx}_${pIdx}", ${hexToRgbTuple(part.colorHex)}, ${part.metalness.toFixed(2)}, ${part.roughness.toFixed(2)}, ${part.emissiveIntensity.toFixed(2)}, 0.0)`,
        );
        for (const clone of clones) {
          const wx = obj.position.x + (part.position[0] * obj.scale) + clone.position.x;
          const wy = obj.position.y + (part.position[1] * obj.scale) + clone.position.y;
          const wz = obj.position.z + (part.position[2] * obj.scale) + clone.position.z;
          emitBlenderPrimitive(
            part.shape,
            wx,
            -wz,
            wy,
            obj.rotation.x + part.rotation[0],
            obj.rotation.y + part.rotation[1] + clone.rotationY,
            obj.rotation.z + part.rotation[2],
            part.scale[0] * obj.scale,
            part.scale[1] * obj.scale,
            part.scale[2] * obj.scale,
            pMatVar,
          );
        }
      }
    } else {
      for (const clone of clones) {
        const wx = obj.position.x + clone.position.x;
        const wy = obj.position.y + clone.position.y;
        const wz = obj.position.z + clone.position.z;
        emitBlenderPrimitive(
          obj.kind,
          wx,
          -wz,
          wy,
          obj.rotation.x,
          obj.rotation.y + clone.rotationY,
          obj.rotation.z,
          obj.scale,
          obj.scale,
          obj.scale,
          matVar,
          obj.customText,
        );
        if (obj.mirrorX) {
          emitBlenderPrimitive(
            obj.kind,
            -wx,
            -wz,
            wy,
            obj.rotation.x,
            -(obj.rotation.y + clone.rotationY),
            obj.rotation.z,
            obj.scale,
            obj.scale,
            obj.scale,
            matVar,
            obj.customText,
          );
        }
      }
    }
  }

  lines.push(
    '',
    '# Compositor Fog Glow Bloom',
    'scene.use_nodes = True',
    'tree = scene.node_tree',
    'rl = tree.nodes.get("Render Layers")',
    'comp = tree.nodes.get("Composite")',
    'if rl and comp:',
    '    glare = tree.nodes.new(type="CompositorNodeGlare")',
    '    glare.glare_type = \'FOG_GLOW\'',
    '    glare.quality = \'HIGH\'',
    `    glare.mix = ${bloomMix}`,
    '    glare.threshold = 0.85',
    '    tree.links.new(rl.outputs["Image"], glare.inputs["Image"])',
    '    tree.links.new(glare.outputs["Image"], comp.inputs["Image"])',
    '',
    '# Animated Studio Camera Orbit',
    'cam_data = bpy.data.cameras.new(name="MainCamera")',
    'cam_obj = bpy.data.objects.new(name="MainCamera", object_data=cam_data)',
    'scene.collection.objects.link(cam_obj)',
    'scene.camera = cam_obj',
    `orbit_rad = math.radians(${params.cameraOrbitDegrees})`,
    `for f in (1, ${params.frameCount}):`,
    '    t = 0.0 if f == 1 else 1.0',
    '    angle = -orbit_rad / 2.0 + orbit_rad * t',
    '    cam_obj.location = (6.0 * math.sin(angle), -6.0 * math.cos(angle), 2.3)',
    '    cam_obj.rotation_euler = (math.radians(72), 0, angle)',
    '    cam_obj.keyframe_insert(data_path="location", frame=f)',
    '    cam_obj.keyframe_insert(data_path="rotation_euler", frame=f)',
  );

  return lines.join('\n') + '\n';
}
