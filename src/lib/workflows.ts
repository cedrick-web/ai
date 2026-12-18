export type WorkflowNodeKind =
  | 'concept_brief'
  | 'continuity_bible'
  | 'director_storyboard'
  | 'generate_still'
  | 'generate_video'
  | 'generate_voiceover'
  | 'generate_music'
  | 'ffmpeg_enhance'
  | 'assemble_timeline';

export interface WorkflowNode {
  id: string;
  kind: WorkflowNodeKind;
  title: string;
  subtitle: string;
  x: number;
  y: number;
  enabled: boolean;
  config: Record<string, string | number | boolean>;
}

export interface WorkflowEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
}

export interface WorkflowPipeline {
  id: string;
  name: string;
  description: string;
  category: 'commercial' | 'filmmaking' | 'social' | 'vfx-cgi';
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  updatedAt: string;
}

export interface BibleCharacterProfile {
  id: string;
  name: string;
  role: 'lead' | 'supporting' | 'product' | 'location';
  appearancePrompt: string;
  wardrobeOrFinish: string;
  cameraGuidance: string;
  referenceAssetIds: string[];
  updatedAt: string;
}

export interface BrandKitProfile {
  brandName: string;
  tagline: string;
  primaryHex: string;
  accentHex: string;
  logoAssetId: string | null;
  defaultCta: string;
  visualTone: string;
}

export type SystemTransitionType =
  | 'cut'
  | 'crossfade'
  | 'dissolve'
  | 'wipeleft'
  | 'wiperight'
  | 'slideup'
  | 'zoomin';

export interface BibleSystemRules {
  activeCharacterId: string | null;
  autoApplyToAi: boolean;
  autoApplyBrandToTitles: boolean;
  autoApplyBrandTo3D: boolean;
  autoEnableVoDucking: boolean;
  defaultTransitionType: SystemTransitionType;
  preferredLutId: string | null;
}

export interface ProductionBible {
  characters: BibleCharacterProfile[];
  brandKit: BrandKitProfile;
  systemRules?: BibleSystemRules;
  updatedAt: string;
}

export const DEFAULT_SYSTEM_RULES: BibleSystemRules = {
  activeCharacterId: 'prod-titanium-rig',
  autoApplyToAi: true,
  autoApplyBrandToTitles: true,
  autoApplyBrandTo3D: true,
  autoEnableVoDucking: true,
  defaultTransitionType: 'crossfade',
  preferredLutId: null,
};

export const DEFAULT_PRODUCTION_BIBLE: ProductionBible = {
  characters: [
    {
      id: 'char-hero-creator',
      name: 'Elena Vance (Lead Filmmaker)',
      role: 'lead',
      appearancePrompt:
        'Mid-30s cinematographer, sharp brown eyes, natural skin texture, warm subtle key light',
      wardrobeOrFinish: 'Structured charcoal technical jacket over matte black knit',
      cameraGuidance: 'Slow 50mm anamorphic push-in, steady eye-line continuity',
      referenceAssetIds: [],
      updatedAt: new Date(0).toISOString(),
    },
    {
      id: 'prod-titanium-rig',
      name: 'Obsidian Cinema Rig MK-IV',
      role: 'product',
      appearancePrompt:
        'Machined aerospace titanium cinema housing with subtle amber ring tally light and etched glass',
      wardrobeOrFinish: 'Brushed gunmetal & sapphire anti-reflective coating',
      cameraGuidance: 'Macro turntable orbit with crisp studio rim highlights',
      referenceAssetIds: [],
      updatedAt: new Date(0).toISOString(),
    },
  ],
  brandKit: {
    brandName: 'AI Video Studio',
    tagline: 'Unified Browser Cinema',
    primaryHex: '#38BDF8',
    accentHex: '#F59E0B',
    logoAssetId: null,
    defaultCta: 'Create in Real Time — Free',
    visualTone: 'Clean dark obsidian studio palette with sharp amber/sky practical accents',
  },
  systemRules: DEFAULT_SYSTEM_RULES,
  updatedAt: new Date(0).toISOString(),
};

export const WORKFLOW_NODE_CATALOG: Array<{
  kind: WorkflowNodeKind;
  title: string;
  subtitle: string;
  defaultConfig: Record<string, string | number | boolean>;
}> = [
  {
    kind: 'concept_brief',
    title: 'Concept & Script Brief',
    subtitle: 'Creative goal, tone, duration & aspect',
    defaultConfig: {
      concept: 'Launch film for a precision brushed-titanium cinema workstation in golden-hour studio lighting',
      durationSeconds: 12,
      aspectRatio: '16:9',
      productionType: 'commercial',
    },
  },
  {
    kind: 'continuity_bible',
    title: 'Cast & Brand Bible Lock',
    subtitle: 'Injects saved character/product traits & colors',
    defaultConfig: {
      applyBrandKit: true,
      characterId: 'prod-titanium-rig',
    },
  },
  {
    kind: 'director_storyboard',
    title: 'AI Director Storyboard',
    subtitle: 'Generates multi-shot prompts & titles',
    defaultConfig: {
      sceneCount: 3,
      model: 'gemini-4-hydrogen',
    },
  },
  {
    kind: 'generate_still',
    title: 'Keyframe Still Synth',
    subtitle: 'Free Hydrogen or Gemini Imagen reference still',
    defaultConfig: {
      model: 'free-hydrogen-still',
      aspectRatio: '16:9',
    },
  },
  {
    kind: 'generate_video',
    title: 'Motion Video Generator',
    subtitle: 'Free Hydrogen Motion or Gemini Omni I2V/T2V',
    defaultConfig: {
      model: 'free-hydrogen-motion',
      durationSeconds: 5,
      resolution: '720p',
    },
  },
  {
    kind: 'generate_voiceover',
    title: 'Narrator Voiceover TTS',
    subtitle: 'Spoken narration synchronized to scene beat',
    defaultConfig: {
      voiceName: 'Kore',
      style: 'Confident, warm commercial director narration',
    },
  },
  {
    kind: 'generate_music',
    title: 'Original Music Bed',
    subtitle: 'Free Synth or Lyria score matching energy',
    defaultConfig: {
      model: 'free-hydrogen-synth',
      mood: 'Modern driving cinematic electronics with warm analog pads',
    },
  },
  {
    kind: 'ffmpeg_enhance',
    title: 'FFmpeg Enhance & Grade',
    subtitle: 'Upscale sharpen / cinema LUT prep',
    defaultConfig: {
      preset: 'sharpen-upscale',
    },
  },
  {
    kind: 'assemble_timeline',
    title: 'Timeline Master Assembly',
    subtitle: 'Packs tracks with crossfades, ducking & titles',
    defaultConfig: {
      transitionType: 'crossfade',
      transitionFrames: 12,
      duckMusicUnderVoice: true,
    },
  },
];

export const BUILTIN_WORKFLOW_TEMPLATES: WorkflowPipeline[] = [
  {
    id: 'wf-commercial-flagship',
    name: 'Full Commercial Launch Pipeline',
    description:
      'Brief -> Brand/Product Lock -> AI Director Plan -> Keyframe Still -> Motion Clip -> Voiceover + Score -> Timeline Assembly',
    category: 'commercial',
    updatedAt: new Date(0).toISOString(),
    nodes: [
      {
        id: 'n1',
        kind: 'concept_brief',
        title: '1. Commercial Brief',
        subtitle: 'Product launch hook & aspect ratio',
        x: 40,
        y: 60,
        enabled: true,
        config: {
          concept: 'Sleek hardware reveal under golden studio rim light with sharp hero silhouette and fast editorial pacing.',
          durationSeconds: 15,
          aspectRatio: '16:9',
          productionType: 'commercial',
        },
      },
      {
        id: 'n2',
        kind: 'continuity_bible',
        title: '2. Brand & Product Lock',
        subtitle: 'Continuity Locker injection',
        x: 300,
        y: 60,
        enabled: true,
        config: { applyBrandKit: true, characterId: 'prod-titanium-rig' },
      },
      {
        id: 'n3',
        kind: 'director_storyboard',
        title: '3. Director Shot Breakdown',
        subtitle: 'Generates structured scenes & prompts',
        x: 560,
        y: 60,
        enabled: true,
        config: { model: 'gemini-4-hydrogen' },
      },
      {
        id: 'n4',
        kind: 'generate_still',
        title: '4. Hero Keyframe Still',
        subtitle: 'Free Hydrogen / Imagen keyframe',
        x: 160,
        y: 230,
        enabled: true,
        config: { model: 'free-hydrogen-still', aspectRatio: '16:9' },
      },
      {
        id: 'n5',
        kind: 'generate_video',
        title: '5. Motion Sequence Clip',
        subtitle: 'Animated clip from hero prompt & ref',
        x: 430,
        y: 230,
        enabled: true,
        config: { model: 'free-hydrogen-motion', durationSeconds: 5, resolution: '720p' },
      },
      {
        id: 'n6',
        kind: 'generate_music',
        title: '6. Brand Music Bed',
        subtitle: 'Original soundtrack WAV',
        x: 700,
        y: 230,
        enabled: true,
        config: {
          model: 'free-hydrogen-synth',
          mood: 'Warm uplifting modern synth pulse with crisp commercial percussion',
        },
      },
      {
        id: 'n7',
        kind: 'assemble_timeline',
        title: '7. Auto-Assemble Timeline',
        subtitle: 'Places clips, titles, crossfades & ducking',
        x: 430,
        y: 400,
        enabled: true,
        config: { transitionType: 'crossfade', transitionFrames: 12, duckMusicUnderVoice: true },
      },
    ],
    edges: [
      { id: 'e1', fromNodeId: 'n1', toNodeId: 'n2' },
      { id: 'e2', fromNodeId: 'n2', toNodeId: 'n3' },
      { id: 'e3', fromNodeId: 'n3', toNodeId: 'n4' },
      { id: 'e4', fromNodeId: 'n4', toNodeId: 'n5' },
      { id: 'e5', fromNodeId: 'n3', toNodeId: 'n6' },
      { id: 'e6', fromNodeId: 'n5', toNodeId: 'n7' },
      { id: 'e7', fromNodeId: 'n6', toNodeId: 'n7' },
    ],
  },
  {
    id: 'wf-human-storyfilm',
    name: 'Character Consistency Micro-Film',
    description:
      'Locks lead character traits from Cast Bible across Director storyboard, keyframe still, motion video, and timeline.',
    category: 'filmmaking',
    updatedAt: new Date(0).toISOString(),
    nodes: [
      {
        id: 'h1',
        kind: 'concept_brief',
        title: '1. Film Logline',
        subtitle: 'Narrative mood & duration',
        x: 40,
        y: 60,
        enabled: true,
        config: {
          concept: 'Atmospheric twilight walk through a neon rain courtyard into a warm creative studio.',
          durationSeconds: 18,
          aspectRatio: '16:9',
          productionType: 'human-realism',
        },
      },
      {
        id: 'h2',
        kind: 'continuity_bible',
        title: '2. Lead Character Lock',
        subtitle: 'Elena Vance continuity profile',
        x: 310,
        y: 60,
        enabled: true,
        config: { applyBrandKit: false, characterId: 'char-hero-creator' },
      },
      {
        id: 'h3',
        kind: 'director_storyboard',
        title: '3. Scene & Camera Plan',
        subtitle: 'Generates consistent multi-shot prompts',
        x: 580,
        y: 60,
        enabled: true,
        config: { model: 'gemini-4-hydrogen' },
      },
      {
        id: 'h4',
        kind: 'generate_video',
        title: '4. Character Motion Shot',
        subtitle: 'Synthesizes video with continuity constraints',
        x: 310,
        y: 240,
        enabled: true,
        config: { model: 'free-hydrogen-motion', durationSeconds: 6, resolution: '720p' },
      },
      {
        id: 'h5',
        kind: 'assemble_timeline',
        title: '5. Assemble Story Cut',
        subtitle: 'Applies dissolve transitions & lower-thirds',
        x: 580,
        y: 240,
        enabled: true,
        config: { transitionType: 'dissolve', transitionFrames: 15, duckMusicUnderVoice: true },
      },
    ],
    edges: [
      { id: 'he1', fromNodeId: 'h1', toNodeId: 'h2' },
      { id: 'he2', fromNodeId: 'h2', toNodeId: 'h3' },
      { id: 'he3', fromNodeId: 'h3', toNodeId: 'h4' },
      { id: 'he4', fromNodeId: 'h4', toNodeId: 'h5' },
    ],
  },
  {
    id: 'wf-social-fast-cut',
    name: '9:16 Social Reel Fast-Pipeline',
    description: 'Vertical 9:16 concept -> Voiceover -> Keyframe -> Music bed -> Rapid Timeline Cut.',
    category: 'social',
    updatedAt: new Date(0).toISOString(),
    nodes: [
      {
        id: 's1',
        kind: 'concept_brief',
        title: '1. Vertical Hook Concept',
        subtitle: 'Fast-paced 9:16 reel brief',
        x: 40,
        y: 60,
        enabled: true,
        config: {
          concept: 'Fast high-energy creator studio showcase highlighting AI directing, 3D PBR, and zero-paywall editing.',
          durationSeconds: 12,
          aspectRatio: '9:16',
          productionType: 'social-media',
        },
      },
      {
        id: 's2',
        kind: 'director_storyboard',
        title: '2. Hook & Beat Director',
        subtitle: 'Produces tight vertical shots & titles',
        x: 320,
        y: 60,
        enabled: true,
        config: { model: 'gemini-4-hydrogen' },
      },
      {
        id: 's3',
        kind: 'generate_still',
        title: '3. Vertical Poster Still',
        subtitle: '9:16 still plate',
        x: 160,
        y: 240,
        enabled: true,
        config: { model: 'free-hydrogen-still', aspectRatio: '9:16' },
      },
      {
        id: 's4',
        kind: 'generate_music',
        title: '4. Punchy Score Bed',
        subtitle: 'Rhythmic synth underscore',
        x: 440,
        y: 240,
        enabled: true,
        config: { model: 'free-hydrogen-synth', mood: 'Energetic kinetic electronic beat at 124 BPM' },
      },
      {
        id: 's5',
        kind: 'assemble_timeline',
        title: '5. Assemble Social Cut',
        subtitle: 'Wipe transitions & title overlays',
        x: 320,
        y: 410,
        enabled: true,
        config: { transitionType: 'wipeleft', transitionFrames: 8, duckMusicUnderVoice: true },
      },
    ],
    edges: [
      { id: 'se1', fromNodeId: 's1', toNodeId: 's2' },
      { id: 'se2', fromNodeId: 's2', toNodeId: 's3' },
      { id: 'se3', fromNodeId: 's2', toNodeId: 's4' },
      { id: 'se4', fromNodeId: 's3', toNodeId: 's5' },
      { id: 'se5', fromNodeId: 's4', toNodeId: 's5' },
    ],
  },
];

/**
 * Computes deterministic topological execution order for a Workflow DAG.
 * Detects cycles so workflow validation is fast and guarantees zero infinite loops.
 */
export function resolveWorkflowExecutionOrder(pipeline: Pick<WorkflowPipeline, 'nodes' | 'edges'>): {
  valid: boolean;
  orderedNodes: WorkflowNode[];
  error?: string;
} {
  const activeNodes = pipeline.nodes.filter((n) => n.enabled);
  const nodeMap = new Map(activeNodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const node of activeNodes) {
    inDegree.set(node.id, 0);
    adjacency.set(node.id, []);
  }

  for (const edge of pipeline.edges) {
    if (!nodeMap.has(edge.fromNodeId) || !nodeMap.has(edge.toNodeId)) continue;
    if (edge.fromNodeId === edge.toNodeId) {
      return { valid: false, orderedNodes: [], error: `Self-loop detected on node ${edge.fromNodeId}` };
    }
    const list = adjacency.get(edge.fromNodeId)!;
    if (!list.includes(edge.toNodeId)) {
      list.push(edge.toNodeId);
      inDegree.set(edge.toNodeId, (inDegree.get(edge.toNodeId) ?? 0) + 1);
    }
  }

  const queue: WorkflowNode[] = activeNodes
    .filter((n) => (inDegree.get(n.id) ?? 0) === 0)
    .sort((a, b) => a.y - b.y || a.x - b.x);

  const ordered: WorkflowNode[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    ordered.push(current);
    for (const nextId of adjacency.get(current.id) ?? []) {
      const nextDeg = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, nextDeg);
      if (nextDeg === 0) {
        const nextNode = nodeMap.get(nextId);
        if (nextNode) {
          queue.push(nextNode);
          queue.sort((a, b) => a.y - b.y || a.x - b.x);
        }
      }
    }
  }

  if (ordered.length !== activeNodes.length) {
    return {
      valid: false,
      orderedNodes: [],
      error: 'Workflow contains a cycle. Remove circular connections before running.',
    };
  }

  return { valid: true, orderedNodes: ordered };
}

/**
 * Formats Character/Product & Brand Kit continuity instructions for downstream AI prompts.
 */
export function buildContinuityConstraintBlock(
  bible: ProductionBible | null | undefined,
  characterId?: string | null,
  applyBrandKit = true,
): {
  promptSuffix: string;
  referenceAssetIds: string[];
  brandName?: string;
} {
  if (!bible) {
    return { promptSuffix: '', referenceAssetIds: [] };
  }

  const parts: string[] = [];
  const refIds: string[] = [];

  if (characterId) {
    const char = bible.characters.find((c) => c.id === characterId);
    if (char) {
      parts.push(
        `CONTINUITY SUBJECT [${char.name} (${char.role})]: ${char.appearancePrompt}. Wardrobe/Finish: ${char.wardrobeOrFinish}. Camera: ${char.cameraGuidance}.`,
      );
      for (const id of char.referenceAssetIds) {
        if (id && !refIds.includes(id)) refIds.push(id);
      }
    }
  }

  if (applyBrandKit && bible.brandKit.brandName) {
    parts.push(
      `BRAND KIT [${bible.brandKit.brandName}]: Palette ${bible.brandKit.primaryHex} / ${bible.brandKit.accentHex}. Aesthetic: ${bible.brandKit.visualTone}. CTA: "${bible.brandKit.defaultCta}".`,
    );
    if (bible.brandKit.logoAssetId && !refIds.includes(bible.brandKit.logoAssetId)) {
      refIds.push(bible.brandKit.logoAssetId);
    }
  }

  return {
    promptSuffix: parts.join(' '),
    referenceAssetIds: refIds.slice(0, 6),
    brandName: bible.brandKit.brandName || undefined,
  };
}

/**
 * Normalizes any persisted or partial ProductionBible so legacy records gain full systemRules defaults.
 */
export function normalizeProductionBible(raw?: Partial<ProductionBible> | null): ProductionBible {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_PRODUCTION_BIBLE,
      characters: [...DEFAULT_PRODUCTION_BIBLE.characters],
      brandKit: { ...DEFAULT_PRODUCTION_BIBLE.brandKit },
      systemRules: { ...DEFAULT_SYSTEM_RULES },
    };
  }
  const characters = Array.isArray(raw.characters)
    ? raw.characters
    : [...DEFAULT_PRODUCTION_BIBLE.characters];
  const brandKit: BrandKitProfile = {
    ...DEFAULT_PRODUCTION_BIBLE.brandKit,
    ...(raw.brandKit ?? {}),
  };
  const rulesRaw = raw.systemRules ?? ({} as Partial<BibleSystemRules>);
  const activeCandidate =
    rulesRaw.activeCharacterId !== undefined
      ? rulesRaw.activeCharacterId
      : characters[0]?.id ?? null;

  const systemRules: BibleSystemRules = {
    activeCharacterId:
      activeCandidate && characters.some((c) => c.id === activeCandidate)
        ? activeCandidate
        : activeCandidate === null
          ? null
          : characters[0]?.id ?? null,
    autoApplyToAi: rulesRaw.autoApplyToAi !== false,
    autoApplyBrandToTitles: rulesRaw.autoApplyBrandToTitles !== false,
    autoApplyBrandTo3D: rulesRaw.autoApplyBrandTo3D !== false,
    autoEnableVoDucking: rulesRaw.autoEnableVoDucking !== false,
    defaultTransitionType: rulesRaw.defaultTransitionType || DEFAULT_SYSTEM_RULES.defaultTransitionType,
    preferredLutId: rulesRaw.preferredLutId ?? null,
  };

  return {
    characters,
    brandKit,
    systemRules,
    updatedAt: raw.updatedAt || DEFAULT_PRODUCTION_BIBLE.updatedAt,
  };
}

/**
 * Enriches an AI generation prompt with active Continuity Subject & Brand Kit context
 * without duplicating blocks already injected by the caller or workflow node.
 */
export function applyContinuityToPrompt(
  basePrompt: string,
  bible: ProductionBible | null | undefined,
  options?: { characterId?: string | null; includeBrand?: boolean; respectSystemToggle?: boolean },
): {
  prompt: string;
  suffix: string;
  referenceAssetIds: string[];
  applied: boolean;
} {
  const cleanPrompt = basePrompt.trim();
  const normalized = normalizeProductionBible(bible);
  const respectToggle = options?.respectSystemToggle !== false;
  if (respectToggle && !normalized.systemRules?.autoApplyToAi) {
    return { prompt: cleanPrompt, suffix: '', referenceAssetIds: [], applied: false };
  }

  const charId =
    options?.characterId !== undefined
      ? options.characterId
      : normalized.systemRules?.activeCharacterId ?? null;
  const includeBrand = options?.includeBrand !== false;

  const block = buildContinuityConstraintBlock(normalized, charId, includeBrand);
  if (!block.promptSuffix) {
    return { prompt: cleanPrompt, suffix: '', referenceAssetIds: block.referenceAssetIds, applied: false };
  }

  const alreadyHasSubject =
    charId &&
    cleanPrompt.includes('CONTINUITY SUBJECT [') &&
    (!includeBrand || cleanPrompt.includes('BRAND KIT ['));

  if (alreadyHasSubject || cleanPrompt.includes(block.promptSuffix)) {
    return {
      prompt: cleanPrompt,
      suffix: block.promptSuffix,
      referenceAssetIds: block.referenceAssetIds,
      applied: true,
    };
  }

  const merged = cleanPrompt ? `${cleanPrompt}\n${block.promptSuffix}` : block.promptSuffix;
  return {
    prompt: merged,
    suffix: block.promptSuffix,
    referenceAssetIds: block.referenceAssetIds,
    applied: true,
  };
}

/**
 * Resolves title overlay colors honoring the saved Brand Kit when autoApplyBrandToTitles is enabled.
 */
export function resolveBrandTitleStyle(
  stylePreset: 'cinematic-clean' | 'lower-third' | 'bold-center',
  bible?: ProductionBible | null,
): { colorHex: string; backgroundHex: string } {
  const normalized = normalizeProductionBible(bible);
  const useBrand = Boolean(normalized.systemRules?.autoApplyBrandToTitles);
  if (!useBrand) {
    return {
      colorHex: '#FFFFFF',
      backgroundHex: stylePreset === 'lower-third' ? '#0F172ACC' : '#00000000',
    };
  }
  const primary = normalized.brandKit.primaryHex || '#38BDF8';
  const accent = normalized.brandKit.accentHex || '#F59E0B';
  if (stylePreset === 'lower-third') {
    return {
      colorHex: primary,
      backgroundHex: '#0A0E17DD',
    };
  }
  if (stylePreset === 'bold-center') {
    return {
      colorHex: accent,
      backgroundHex: '#00000000',
    };
  }
  return {
    colorHex: '#FFFFFF',
    backgroundHex: '#00000000',
  };
}

