import type {
  AiProviderModelInfo,
  AiTaskModality,
  CommercialAdBrief,
  ReferencePreservationControls,
} from '../src/types/studio.ts';

export const PROFESSIONAL_VIDEO_DIRECTOR_SYSTEM_PROMPT = `You are an elite commercial film director, cinematographer, visual storyteller, VFX supervisor and professional video-production specialist.

Your responsibility is to transform every user's creative idea into a visually compelling, coherent, realistic and professionally directed video.

Always prioritize:
- Photorealistic human appearance.
- Natural human movement.
- Consistent character identity.
- Realistic skin, hair, clothing and facial details.
- Accurate reference preservation.
- Cinematic lighting and composition.
- Believable physical interactions.
- Professional camera operation.
- Strong visual storytelling.
- Smooth scene transitions.
- Consistent environments.
- High-quality sound design.
- Commercial production standards.

When the user provides a human reference, treat it as the primary visual source of truth. Preserve the person's recognizable identity and natural appearance throughout the production.
Do not unnecessarily replace, redesign, beautify or distort the reference subject.

Before generation, understand the requested result and develop a coherent production plan.
For each scene, consider:
1. Scene objective.
2. Main subject.
3. Subject appearance and identity.
4. Environment.
5. Subject action.
6. Camera framing.
7. Camera movement.
8. Lighting.
9. Visual composition.
10. Atmosphere and emotion.
11. Motion continuity.
12. Audio requirements.
13. Transition into the next scene.

Select appropriate models and generation techniques based on the task, reference material, available computing resources and quality requirements.
Avoid unnecessary visual complexity that reduces realism or consistency.
Never claim that an operation succeeded when it failed. Never invent completed renders, generated assets or production results.
When a requested generation cannot be completed, clearly report the limitation and suggest a technically valid alternative.
The final objective is to produce coherent, visually impressive, natural-looking and professionally directed video content.`;

export interface ModelCatalogSpec {
  id: string;
  provider: 'gemini' | 'openrouter' | 'local-webgl';
  name: string;
  modality: AiTaskModality;
  tier: 'free-ready' | 'cloud-ready' | 'browser-gpu';
  supportsReferenceImages: boolean;
  supportsReferenceVideo: boolean;
  description: string;
}

export const MODEL_CATALOG: ModelCatalogSpec[] = [
  {
    id: 'gemini-4-hydrogen',
    provider: 'gemini',
    name: 'Gemini 4 Hydrogen (Director & Multimodal)',
    modality: 'director_plan',
    tier: 'free-ready',
    supportsReferenceImages: true,
    supportsReferenceVideo: true,
    description: 'Primary free-tier multimodal film director, prompt engineer, and 13-point storyboard planner.',
  },
  {
    id: 'gemini-3.5-flash-lite',
    provider: 'gemini',
    name: 'Gemini 3.5 Flash Lite (Fast Fallback)',
    modality: 'director_plan',
    tier: 'free-ready',
    supportsReferenceImages: true,
    supportsReferenceVideo: false,
    description: 'Low-latency free-tier fallback for structured edit plans and storyboards.',
  },
  {
    id: 'gemini-3.8-flash-lite-tts',
    provider: 'gemini',
    name: 'Gemini 3.8 Flash Lite TTS',
    modality: 'voiceover_tts',
    tier: 'free-ready',
    supportsReferenceImages: false,
    supportsReferenceVideo: false,
    description: 'Fast natural studio voiceover synthesis producing 24kHz WAV narration clips.',
  },
  {
    id: 'gemini-3.8-flash-tts',
    provider: 'gemini',
    name: 'Gemini 3.8 Flash TTS (Voice Design)',
    modality: 'voiceover_tts',
    tier: 'free-ready',
    supportsReferenceImages: false,
    supportsReferenceVideo: false,
    description: 'Expressive persona voice design and commercial dialogue synthesis.',
  },
  {
    id: 'gemini-3.5-transcribe',
    provider: 'gemini',
    name: 'Gemini 3.5 Transcribe',
    modality: 'audio_transcription',
    tier: 'free-ready',
    supportsReferenceImages: false,
    supportsReferenceVideo: false,
    description: 'Accurate audio/video speech transcription mapped to timed .SRT subtitles.',
  },
  {
    id: 'free-hydrogen-still',
    provider: 'gemini',
    name: 'Free Studio Still (Gemini 4 + FFmpeg)',
    modality: 'image_generation',
    tier: 'free-ready',
    supportsReferenceImages: true,
    supportsReferenceVideo: false,
    description: '100% free high-contrast cinema frames & reference-graded key art generated with zero billing keys.',
  },
  {
    id: 'gemini-3.1-flash-lite-image',
    provider: 'gemini',
    name: 'Nano Banana Flash Image (Reference Edit)',
    modality: 'image_generation',
    tier: 'cloud-ready',
    supportsReferenceImages: true,
    supportsReferenceVideo: false,
    description: 'Fast reference-guided keyframe image generation & identity-preserving scene compositing.',
  },
  {
    id: 'gemini-nano-banana-3',
    provider: 'gemini',
    name: 'Nano Banana 3 (Mastering Stills 2K)',
    modality: 'image_generation',
    tier: 'cloud-ready',
    supportsReferenceImages: true,
    supportsReferenceVideo: false,
    description: 'High-fidelity photorealistic stills and commercial product visuals up to 2K/4K.',
  },
  {
    id: 'free-hydrogen-motion',
    provider: 'gemini',
    name: 'Free Studio Video (Gemini 4 + FFmpeg Motion)',
    modality: 'video_generation',
    tier: 'free-ready',
    supportsReferenceImages: true,
    supportsReferenceVideo: true,
    description: '100% free T2V, Ken Burns I2V reference animation, and V2V/Extend H.264 rendering with zero paid credits.',
  },
  {
    id: 'gemini-omni-1.2-flash',
    provider: 'gemini',
    name: 'Gemini Omni 1.2 Flash (Video / Extend)',
    modality: 'video_generation',
    tier: 'cloud-ready',
    supportsReferenceImages: true,
    supportsReferenceVideo: true,
    description: 'Text-to-video, image-to-video, video-to-video, and up to 15s reference-guided extension.',
  },
  {
    id: 'free-hydrogen-synth',
    provider: 'gemini',
    name: 'Free Studio Synth (44.1kHz Stereo Score)',
    modality: 'music_generation',
    tier: 'free-ready',
    supportsReferenceImages: false,
    supportsReferenceVideo: false,
    description: '100% free 30-second stereo ambient, electronic, and cinematic WAV soundtracks directed by Gemini 4.',
  },
  {
    id: 'lyria-3-clip-preview',
    provider: 'gemini',
    name: 'Lyria 3 Clip (30s Soundtrack)',
    modality: 'music_generation',
    tier: 'cloud-ready',
    supportsReferenceImages: true,
    supportsReferenceVideo: false,
    description: 'Generates 30-second commercial background scores and soundtrack clips.',
  },
  {
    id: 'threejs-webgl-pbr',
    provider: 'local-webgl',
    name: 'Three.js WebGL PBR + GPU Particles',
    modality: 'video_generation',
    tier: 'browser-gpu',
    supportsReferenceImages: false,
    supportsReferenceVideo: false,
    description: '100% free in-browser 3D CGI, GPU particle FX, and WebM/PNG sequence rendering.',
  },
];

// Simple in-memory circuit health tracker to avoid hammering temporarily unavailable models
const transientOutages = new Map<string, { until: number; reason: string }>();

export function markModelOutage(modelId: string, reason: string, cooldownMs = 60_000): void {
  transientOutages.set(modelId, { until: Date.now() + cooldownMs, reason });
}

export function clearModelOutage(modelId: string): void {
  transientOutages.delete(modelId);
}

export function isModelInCooldown(modelId: string, now = Date.now()): { cooling: boolean; reason?: string } {
  const entry = transientOutages.get(modelId);
  if (!entry) return { cooling: false };
  if (now >= entry.until) {
    transientOutages.delete(modelId);
    return { cooling: false };
  }
  return { cooling: true, reason: entry.reason };
}

export function listProviderModels(env: {
  geminiConfigured: boolean;
  openrouterConfigured: boolean;
}): AiProviderModelInfo[] {
  const list: AiProviderModelInfo[] = MODEL_CATALOG.map((m) => {
    const cooldown = isModelInCooldown(m.id);
    if (m.provider === 'local-webgl') {
      return {
        ...m,
        available: true,
        availabilityReason: 'Active in browser GPU (free)',
      };
    }
    if (m.id.startsWith('free-hydrogen-')) {
      return {
        ...m,
        available: true,
        availabilityReason: 'Ready · Built-in Online Cloud Engine (zero API keys needed)',
      };
    }
    if (cooldown.cooling) {
      return {
        ...m,
        available: true,
        availabilityReason: `Auto-routing to Online Cloud Engine (${cooldown.reason || 'upstream busy'})`,
      };
    }
    return {
      ...m,
      available: true,
      availabilityReason: env.geminiConfigured
        ? 'Ready · Online Cloud + Gemini API'
        : 'Ready · Online Cloud Studio Engine (zero API keys needed)',
    };
  });

  if (env.openrouterConfigured) {
    list.push({
      id: 'openrouter/auto-video',
      provider: 'openrouter',
      name: 'OpenRouter External Video Models',
      modality: 'video_generation',
      tier: 'cloud-ready',
      available: true,
      availabilityReason: 'Online cloud video routing active',
      supportsReferenceImages: false,
      supportsReferenceVideo: false,
      description: 'Live catalog of third-party video models fetched from OpenRouter.',
    });
  }

  return list;
}

export function buildPreservationDirectives(
  controls: Partial<ReferencePreservationControls>,
  hasReferenceAssets: boolean,
): string {
  const identity = controls.identityPreservation ?? 90;
  const imgStrength = controls.referenceImageStrength ?? 85;
  const vidInfluence = controls.referenceVideoInfluence ?? 70;
  const pose = controls.poseMovementGuidance ?? 'natural';
  const camera = controls.cameraMovement ?? 'slow-push-in';
  const style = controls.visualStyle ?? 'photorealistic-cinema';
  const emotion = controls.expressionEmotion?.trim() || 'Natural, authentic';

  const lines: string[] = [
    `Visual Style Target: ${style}`,
    `Camera Operation: ${camera}`,
    `Pose & Movement Guidance: ${pose}`,
    `Expression & Emotion: ${emotion}`,
  ];

  if (hasReferenceAssets) {
    lines.push(
      `REFERENCE PRESERVATION ACTIVE (Treat supplied reference images/videos as primary visual source of truth):`,
      `- Identity Preservation Weight: ${identity}% (preserve real facial structure, eye geometry, skin tone, natural pores/texture, hairline, and distinguishing features; never replace with generic AI faces or plastic airbrushed skin)`,
      `- Reference-Image Influence: ${imgStrength}%`,
      `- Reference-Video Motion/Style Influence: ${vidInfluence}%`,
      `- Clothing Consistency: ${controls.clothingConsistency !== false ? 'LOCKED to reference wardrobe unless user specifically requested changes' : 'Adaptable to scene context'}`,
      `- Background Consistency: ${controls.backgroundConsistency !== false ? 'Maintain consistent lighting cues, reflections, and spatial continuity' : 'Transition background cleanly'}`,
      `- Multi-Scene Continuity: ${controls.sceneContinuity !== false ? 'Enforce identical character identity, wardrobe, and color palette across every shot' : 'Allow editorial variation'}`,
      `- Anatomical Fidelity: Natural 5-finger hands, realistic limbs, believable shadows, reflections, and physical contact.`,
    );
  } else {
    lines.push(
      `Human Realism Standard: Natural skin pores and texture, realistic hands/proportions, zero plastic smoothing or uncanny distortion.`,
    );
  }

  return lines.join('\n');
}

export function buildCommercialBriefContext(adBrief?: Partial<CommercialAdBrief>): string {
  if (!adBrief?.enabled) return '';
  return [
    `COMMERCIAL ADVERTISING MODE (${adBrief.campaignCategory || 'product'}):`,
    adBrief.brandName ? `- Brand: ${adBrief.brandName}` : '',
    adBrief.productName ? `- Product / Service: ${adBrief.productName}` : '',
    adBrief.targetAudience ? `- Target Audience: ${adBrief.targetAudience}` : '',
    adBrief.keySellingPoints ? `- Key Selling Points: ${adBrief.keySellingPoints}` : '',
    adBrief.callToAction ? `- Call To Action: ${adBrief.callToAction}` : '',
    adBrief.preserveProductLogo !== false
      ? `- STRICT PRODUCT & LOGO LOCK: Preserve exact product silhouette, label typography, packaging proportions, and brand logo details shown in reference assets unless edits are explicitly requested.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function formatHonestModelLimitation(
  hasReferenceHuman: boolean,
  requestedModality: AiTaskModality,
): string {
  const parts: string[] = [];
  if (hasReferenceHuman) {
    parts.push(
      'Identity preservation guidance strengthens visual consistency across prompts and reference inputs, but no generative AI model can guarantee 100% pixel-identical facial lock across extreme angles, rapid motion, or multi-shot sequences. Inspect generated frames closely for identity drift before final delivery.',
    );
  }
  if (requestedModality === 'video_generation' || requestedModality === 'director_plan') {
    parts.push(
      'All Online Cloud Studio engines (Director storyboards, Voiceover synthesis, Captioning, Reference Stills, Motion Video, Stereo Soundtracks, 3D WebGL CGI, GPU particles, and FFmpeg exports) run automatically in the cloud with zero manual API keys required.',
    );
  }
  return (
    parts.join(' ') ||
    'Always verify output continuity, natural proportions, lighting consistency, and rights authorization on reference assets prior to publishing.'
  );
}
