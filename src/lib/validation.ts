import { z } from 'zod';

export const authCredentialsSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  displayName: z.string().trim().min(1).max(100).optional(),
});

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required').max(120),
  description: z.string().trim().max(2000).optional().nullable(),
  width: z.number().int().min(320).max(3840).default(1280),
  height: z.number().int().min(240).max(2160).default(720),
  frameRate: z.number().min(1).max(120).default(30),
  aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:3', '21:9', 'custom']).default('16:9'),
});

export const clipTransformSchema = z.object({
  x: z.number().min(-4000).max(4000),
  y: z.number().min(-4000).max(4000),
  scaleX: z.number().min(0.05).max(10),
  scaleY: z.number().min(0.05).max(10),
  rotation: z.number().min(-360).max(360),
  opacity: z.number().min(0).max(1),
});

export const colorWheelValueSchema = z.object({
  r: z.number().min(-1).max(1),
  g: z.number().min(-1).max(1),
  b: z.number().min(-1).max(1),
  y: z.number().min(-1).max(1),
});

export const colorCurvePointSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

export const colorCurvesSchema = z.object({
  master: z.array(colorCurvePointSchema).min(2).max(16),
  r: z.array(colorCurvePointSchema).min(2).max(16),
  g: z.array(colorCurvePointSchema).min(2).max(16),
  b: z.array(colorCurvePointSchema).min(2).max(16),
});

export const clipColorGradeSchema = z.object({
  brightness: z.number().min(-0.5).max(0.5),
  contrast: z.number().min(0.5).max(2),
  saturation: z.number().min(0).max(2),
  temperature: z.number().min(-100).max(100).optional(),
  tint: z.number().min(-100).max(100).optional(),
  lift: colorWheelValueSchema.optional(),
  gamma: colorWheelValueSchema.optional(),
  gain: colorWheelValueSchema.optional(),
  curves: colorCurvesSchema.optional(),
  lutId: z.string().max(64).nullable().optional(),
  lutIntensity: z.number().min(0).max(1).optional(),
});

export const chromaKeySchema = z.object({
  enabled: z.boolean(),
  colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  similarity: z.number().min(0.01).max(0.5),
  blend: z.number().min(0).max(0.5),
});

export const clipKeyframeSchema = z.object({
  id: z.string().min(1).max(100),
  frame: z.number().int().min(0).max(2160000),
  property: z.enum(['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity']),
  value: z.number().min(-4000).max(4000),
});

export const clipTransitionSchema = z.object({
  type: z.enum(['cut', 'crossfade', 'dissolve', 'wipeleft', 'wiperight', 'slideup', 'zoomin']),
  durationFrames: z.number().int().min(0).max(120),
});

export const timelineClipSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(120),
  kind: z.enum(['media', 'title', 'vfx_preset']),
  assetId: z.string().nullable(),
  startFrame: z.number().int().min(0).max(2160000),
  sourceInFrame: z.number().int().min(0).max(2160000),
  sourceOutFrame: z.number().int().min(0).max(2160000),
  speed: z.number().min(0.25).max(4),
  volume: z.number().min(0).max(2),
  fadeInFrames: z.number().int().min(0).max(600),
  fadeOutFrames: z.number().int().min(0).max(600),
  blurAmount: z.number().min(0).max(20),
  transitionIn: clipTransitionSchema.optional(),
  transform: clipTransformSchema,
  colorGrade: clipColorGradeSchema,
  chromaKey: chromaKeySchema,
  title: z
    .object({
      text: z.string().min(1).max(240),
      fontSize: z.number().min(12).max(200),
      colorHex: z.string().regex(/^#[0-9A-Fa-f]{6,8}$/),
      backgroundHex: z.string().regex(/^#[0-9A-Fa-f]{6,8}$/),
      stylePreset: z.enum(['cinematic-clean', 'lower-third', 'bold-center']),
    })
    .optional(),
  vfxPresetId: z.string().max(64).optional(),
  keyframes: z.array(clipKeyframeSchema).default([]),
}).refine((c) => c.sourceOutFrame >= c.sourceInFrame, {
  message: 'sourceOutFrame must be >= sourceInFrame',
});

export const timelineMarkerSchema = z.object({
  id: z.string().min(1).max(100),
  frame: z.number().int().min(0),
  label: z.string().min(1).max(300),
  author: z.string().max(100).optional(),
  colorHex: z.string().max(16).optional(),
});

export const timelineDocumentSchema = z.object({
  schemaVersion: z.number().int().min(1),
  sequence: z.object({
    width: z.number().int().min(320).max(3840),
    height: z.number().int().min(240).max(2160),
    frameRate: z.number().min(1).max(120),
    background: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    duckMusicUnderVoice: z.boolean().optional(),
  }),
  tracks: z.array(
    z.object({
      id: z.string().min(1).max(100),
      name: z.string().min(1).max(100),
      type: z.enum(['video', 'overlay', 'audio']),
      order: z.number().int().min(0),
      muted: z.boolean(),
      locked: z.boolean(),
      visible: z.boolean(),
      clips: z.array(timelineClipSchema),
    }),
  ),
  markers: z.array(timelineMarkerSchema).optional(),
  playheadFrame: z.number().int().min(0),
});

export const motionPresetSchema = z.enum([
  'ken-burns-in',
  'ken-burns-out',
  'pan-left',
  'slide-up-fade',
  'spin-reveal',
  'whip-zoom',
  'float-breathe',
  'glitch-shake',
]);

export const aiEditPlanSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  summary: z.string().min(1).max(600),
  operations: z.array(
    z.discriminatedUnion('type', [
      z.object({
        type: z.literal('add_title'),
        text: z.string().min(1).max(120),
        startFrame: z.number().int().min(0).max(216000),
        durationFrames: z.number().int().min(1).max(3600),
        stylePreset: z.enum(['cinematic-clean', 'lower-third', 'bold-center']),
      }),
      z.object({
        type: z.literal('set_clip_transform'),
        clipId: z.string().min(1).max(100),
        transform: clipTransformSchema.partial(),
      }),
      z.object({
        type: z.literal('set_clip_color'),
        clipId: z.string().min(1).max(100),
        colorGrade: clipColorGradeSchema.partial(),
      }),
      z.object({
        type: z.literal('set_clip_fades'),
        clipId: z.string().min(1).max(100),
        fadeInFrames: z.number().int().min(0).max(600),
        fadeOutFrames: z.number().int().min(0).max(600),
      }),
      z.object({
        type: z.literal('apply_motion_preset'),
        clipId: z.string().min(1).max(100),
        presetId: motionPresetSchema,
      }),
      z.object({
        type: z.literal('trim_clip'),
        clipId: z.string().min(1).max(100),
        sourceInFrame: z.number().int().min(0),
        sourceOutFrame: z.number().int().min(0),
      }),
      z.object({
        type: z.literal('split_clip'),
        clipId: z.string().min(1).max(100),
        frame: z.number().int().min(0),
      }),
    ]),
  ).max(30),
  warnings: z.array(z.string().max(300)).default([]),
});

export const aiStoryboardRawSchema = z.object({
  conceptTitle: z.string().min(1).max(120),
  logline: z.string().min(1).max(400),
  scenes: z.array(
    z.object({
      sceneNumber: z.number().int().min(1).max(12),
      title: z.string().min(1).max(100),
      durationSeconds: z.number().min(1).max(30),
      visualDirection: z.string().min(1).max(300),
      lowerThirdText: z.string().min(1).max(100),
      colorMood: z.string().min(1).max(100),
      motionPreset: motionPresetSchema.default('ken-burns-in'),
    }),
  ).min(1).max(8),
});

export const aiCaptionsRawSchema = z.object({
  summary: z.string().min(1).max(300),
  segments: z.array(
    z.object({
      startSeconds: z.number().min(0).max(3600),
      durationSeconds: z.number().min(0.5).max(30),
      text: z.string().min(1).max(120),
    }),
  ).min(1).max(30),
});

export const ai3DObjectRequestSchema = z.object({
  prompt: z.string().trim().min(2).max(500),
  accentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#38BDF8'),
  mode: z.enum(['object', 'scene']).default('object'),
});

export const blenderSceneRequestSchema = z.object({
  projectId: z.string().min(1),
  templateId: z.enum([
    'studio_turntable',
    'neon_logo_extrude',
    'product_pedestal',
    'orbital_hologram',
    'cyber_mech_core',
    'aurora_portal',
  ]),
  titleText: z.string().trim().min(1).max(60).default('AI VIDEO STUDIO'),
  width: z.number().int().min(320).max(1920).default(1280),
  height: z.number().int().min(240).max(1080).default(720),
  frameCount: z.number().int().min(1).max(240).default(60),
  samples: z.number().int().min(4).max(64).default(16),
  primaryColorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#38BDF8'),
  cameraOrbitDegrees: z.number().min(-360).max(360).default(45),
  finish: z.enum(['titanium', 'gold', 'crimson', 'sapphire', 'carbon']).default('titanium'),
  bloomStrength: z.number().min(0).max(2).default(0.45),
  renderEngine: z.enum(['CYCLES', 'BLENDER_EEVEE_NEXT']).default('CYCLES'),
  transparentFilm: z.boolean().default(true),
  objects: z.array(z.any()).max(40).optional(),
});

export const renderWorkerModeSchema = z.enum(['disabled', 'local-windows', 'cloud-linux']);

function isPrivateOrMetadataHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
    return true;
  }
  return false;
}

export function validateWorkerEndpointUrl(
  mode: 'disabled' | 'local-windows' | 'cloud-linux',
  rawUrl: string | null | undefined,
): { valid: boolean; normalized: string | null; error?: string } {
  const trimmed = (rawUrl ?? '').trim();
  if (mode === 'disabled') {
    return { valid: true, normalized: null };
  }
  if (!trimmed) {
    return { valid: true, normalized: null };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: null, error: 'Enter a valid worker URL (e.g. http://127.0.0.1:8090 or https://worker.example.com)' };
  }

  if (mode === 'local-windows') {
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, normalized: null, error: 'Local Windows worker URL must use http:// or https://' };
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== 'localhost' && host !== '127.0.0.1') {
      return {
        valid: false,
        normalized: null,
        error: 'Local Windows worker URL must target localhost or 127.0.0.1',
      };
    }
  } else if (mode === 'cloud-linux') {
    if (parsed.protocol !== 'https:') {
      return { valid: false, normalized: null, error: 'Cloud Linux worker URL must use https://' };
    }
    if (isPrivateOrMetadataHost(parsed.hostname)) {
      return {
        valid: false,
        normalized: null,
        error: 'Cloud Linux worker URL cannot target private, loopback, or metadata IP addresses',
      };
    }
  }

  const normalized = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  return { valid: true, normalized };
}

export const workerConfigUpdateSchema = z
  .object({
    mode: renderWorkerModeSchema,
    workerUrl: z.string().trim().max(512).nullable().optional(),
    workerName: z.string().trim().min(1).max(80).default('Default Worker'),
  })
  .superRefine((val, ctx) => {
    const check = validateWorkerEndpointUrl(val.mode, val.workerUrl);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['workerUrl'],
        message: check.error || 'Invalid worker URL',
      });
    }
  });

export const referencePreservationSchema = z.object({
  identityPreservation: z.number().min(0).max(100).default(90),
  referenceImageStrength: z.number().min(0).max(100).default(85),
  referenceVideoInfluence: z.number().min(0).max(100).default(70),
  poseMovementGuidance: z
    .enum(['natural', 'locked-pose', 'dynamic-action', 'subtle-talking', 'dance-performance'])
    .default('natural'),
  cameraMovement: z
    .enum(['locked-tripod', 'slow-push-in', 'orbit-portrait', 'steadicam-follow', 'handheld-doc', 'crane-reveal'])
    .default('slow-push-in'),
  clothingConsistency: z.boolean().default(true),
  backgroundConsistency: z.boolean().default(true),
  expressionEmotion: z.string().trim().max(120).default('Natural, confident, authentic'),
  sceneContinuity: z.boolean().default(true),
  visualStyle: z
    .enum([
      'photorealistic-cinema',
      'commercial-studio',
      'documentary-natural',
      'anime-cel',
      'cgi-unreal',
      'editorial-film',
    ])
    .default('photorealistic-cinema'),
  rightsConfirmed: z.boolean().default(false),
  referenceAssetIds: z.array(z.string().min(1).max(100)).max(6).default([]),
});

export const commercialAdBriefSchema = z.object({
  enabled: z.boolean().default(false),
  campaignCategory: z
    .enum(['product', 'fashion', 'automotive', 'real_estate', 'food', 'technology', 'service', 'brand', 'social'])
    .default('product'),
  brandName: z.string().trim().max(120).default(''),
  productName: z.string().trim().max(120).default(''),
  targetAudience: z.string().trim().max(240).default(''),
  callToAction: z.string().trim().max(140).default(''),
  preserveProductLogo: z.boolean().default(true),
  keySellingPoints: z.string().trim().max(500).default(''),
});

export const aiDirectorRequestSchema = z.object({
  projectId: z.string().max(100).optional().nullable(),
  concept: z.string().trim().min(3, 'Creative brief is required').max(2500),
  productionType: z
    .enum([
      'commercial',
      'human-realism',
      'music-video',
      'short-film',
      'cgi-vfx',
      'anime',
      'social-media',
      'documentary',
      'corporate',
    ])
    .default('commercial'),
  durationSeconds: z.number().min(5).max(120).default(15),
  aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:3', '21:9']).default('16:9'),
  modelOverride: z.string().trim().max(80).optional(),
  preservation: referencePreservationSchema.default(() => referencePreservationSchema.parse({})),
  adBrief: commercialAdBriefSchema.default(() => commercialAdBriefSchema.parse({})),
  timelineJson: timelineDocumentSchema.optional(),
});

export const aiDirectorRawSchema = z.object({
  conceptTitle: z.string().min(1).max(140),
  logline: z.string().min(1).max(500),
  improvedPrompt: z.string().min(1).max(1500),
  referenceAnalysis: z.string().min(1).max(1500),
  modelLimitationsNotice: z.string().min(1).max(800),
  missingAssets: z.array(z.string().max(200)).max(12).default([]),
  postProductionNotes: z.array(z.string().max(260)).max(12).default([]),
  recommendedModels: z
    .array(
      z.object({
        task: z.string().min(1).max(80),
        modelId: z.string().min(1).max(100),
        rationale: z.string().min(1).max(240),
      }),
    )
    .max(8)
    .default([]),
  scenes: z
    .array(
      z.object({
        sceneNumber: z.number().int().min(1).max(12),
        title: z.string().min(1).max(120),
        durationSeconds: z.number().min(1).max(30),
        sceneObjective: z.string().min(1).max(300),
        mainSubject: z.string().min(1).max(200),
        subjectAppearance: z.string().min(1).max(300),
        environment: z.string().min(1).max(240),
        subjectAction: z.string().min(1).max(240),
        cameraFraming: z.string().min(1).max(140),
        cameraMovement: z.string().min(1).max(140),
        lighting: z.string().min(1).max(200),
        composition: z.string().min(1).max(200),
        atmosphere: z.string().min(1).max(180),
        motionContinuity: z.string().min(1).max(220),
        audioRequirements: z.string().min(1).max(220),
        transitionToNext: z.string().min(1).max(140),
        generationPrompt: z.string().min(1).max(600),
        lowerThirdText: z.string().min(1).max(100),
        motionPreset: motionPresetSchema.default('ken-burns-in'),
      }),
    )
    .min(1)
    .max(8),
});

export const aiGenerateImageSchema = z.object({
  projectId: z.string().max(100).optional().nullable(),
  prompt: z.string().trim().min(3, 'Image prompt is required').max(2000),
  model: z
    .enum(['free-hydrogen-still', 'gemini-3.1-flash-lite-image', 'gemini-nano-banana-3'])
    .default('free-hydrogen-still'),
  aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:3', '3:4']).default('16:9'),
  imageSize: z.enum(['1K', '2K']).default('1K'),
  preservation: referencePreservationSchema.optional(),
});

export const aiGenerateVoiceoverSchema = z.object({
  projectId: z.string().max(100).optional().nullable(),
  script: z.string().trim().min(2, 'Voiceover script is required').max(2500),
  model: z.enum(['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']).default('gemini-3.8-flash-lite-tts'),
  voiceName: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).default('Kore'),
  style: z.string().trim().max(180).default('Clear, natural commercial narrator'),
});

export const aiGenerateMusicSchema = z.object({
  projectId: z.string().max(100).optional().nullable(),
  prompt: z.string().trim().min(3, 'Music direction prompt is required').max(1000),
  model: z
    .enum(['free-hydrogen-synth', 'lyria-3-clip-preview', 'lyria-3-pro-preview'])
    .default('free-hydrogen-synth'),
  referenceAssetId: z.string().max(100).optional().nullable(),
});

export const aiTranscribeAssetSchema = z.object({
  assetId: z.string().min(1).max(100),
  timelineJson: timelineDocumentSchema.optional(),
});

export const aiOmniVideoSchema = z.object({
  projectId: z.string().max(100).optional().nullable(),
  model: z.enum(['free-hydrogen-motion', 'gemini-omni-1.2-flash']).default('free-hydrogen-motion'),
  mode: z.enum(['text-to-video', 'image-to-video', 'video-to-video', 'video-extension']).default('text-to-video'),
  prompt: z.string().trim().min(3, 'Video generation prompt is required').max(2000),
  aspectRatio: z.enum(['16:9', '9:16']).default('16:9'),
  durationSeconds: z.number().int().min(3).max(15).default(8),
  resolution: z.enum(['360p', '720p', '1080p']).default('720p'),
  preservation: referencePreservationSchema.optional(),
  sourceVideoAssetId: z.string().max(100).optional().nullable(),
});

export const mediaEnhancePresetSchema = z.object({
  preset: z.enum(['stabilize', 'upscale-sharpen', 'slowmo-optical', 'denoise', 'reverse']),
});

export const bibleSystemRulesSchema = z.object({
  activeCharacterId: z.string().max(100).nullable().default('prod-titanium-rig'),
  autoApplyToAi: z.boolean().default(true),
  autoApplyBrandToTitles: z.boolean().default(true),
  autoApplyBrandTo3D: z.boolean().default(true),
  autoEnableVoDucking: z.boolean().default(true),
  defaultTransitionType: z
    .enum(['cut', 'crossfade', 'dissolve', 'wipeleft', 'wiperight', 'slideup', 'zoomin'])
    .default('crossfade'),
  preferredLutId: z.string().max(64).nullable().default(null),
});

export const productionBibleSchema = z.object({
  characters: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        name: z.string().trim().min(1).max(100),
        role: z.enum(['lead', 'supporting', 'product', 'location']),
        appearancePrompt: z.string().trim().max(500),
        wardrobeOrFinish: z.string().trim().max(300),
        cameraGuidance: z.string().trim().max(250),
        referenceAssetIds: z.array(z.string().min(1).max(100)).max(6).default([]),
        updatedAt: z.string().max(80),
      }),
    )
    .max(30),
  brandKit: z.object({
    brandName: z.string().trim().max(120),
    tagline: z.string().trim().max(160),
    primaryHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    accentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    logoAssetId: z.string().max(100).nullable(),
    defaultCta: z.string().trim().max(140),
    visualTone: z.string().trim().max(300),
  }),
  systemRules: bibleSystemRulesSchema.optional(),
  updatedAt: z.string().max(80),
});

export const workflowPipelinesSchema = z.object({
  pipelines: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        name: z.string().trim().min(1).max(120),
        description: z.string().trim().max(500),
        category: z.enum(['commercial', 'filmmaking', 'social', 'vfx-cgi']),
        updatedAt: z.string().max(80),
        nodes: z
          .array(
            z.object({
              id: z.string().min(1).max(60),
              kind: z.enum([
                'concept_brief',
                'continuity_bible',
                'director_storyboard',
                'generate_still',
                'generate_video',
                'generate_voiceover',
                'generate_music',
                'ffmpeg_enhance',
                'assemble_timeline',
              ]),
              title: z.string().trim().min(1).max(120),
              subtitle: z.string().trim().max(200),
              x: z.number().min(0).max(4000),
              y: z.number().min(0).max(4000),
              enabled: z.boolean(),
              config: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
            }),
          )
          .min(1)
          .max(24),
        edges: z
          .array(
            z.object({
              id: z.string().min(1).max(60),
              fromNodeId: z.string().min(1).max(60),
              toNodeId: z.string().min(1).max(60),
            }),
          )
          .max(60),
      }),
    )
    .max(25),
});

export const reviewCommentCreateSchema = z.object({
  authorName: z.string().trim().min(1, 'Name is required').max(80),
  frame: z.number().int().min(0).max(2160000),
  timecode: z.string().trim().min(1).max(32),
  note: z.string().trim().min(1, 'Comment cannot be empty').max(600),
});

