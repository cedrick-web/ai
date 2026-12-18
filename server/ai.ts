import fs from 'node:fs';
import { GoogleGenAI, Modality, Type } from '@google/genai';
import { buildSrtFromSegments } from '../src/lib/timeline.ts';
import {
  aiCaptionsRawSchema,
  aiDirectorRawSchema,
  aiEditPlanSchema,
  aiStoryboardRawSchema,
} from '../src/lib/validation.ts';
import type {
  AiCaptionSegment,
  AiCaptionsResponse,
  AiDirectedScene,
  AiDirectorResponse,
  AiEditOperation,
  AiEditPlanResponse,
  AiStoryboardResponse,
  CommercialAdBrief,
  ReferencePreservationControls,
  TimelineDocument,
} from '../src/types/studio.ts';
import {
  buildCommercialBriefContext,
  buildPreservationDirectives,
  clearModelOutage,
  formatHonestModelLimitation,
  markModelOutage,
  PROFESSIONAL_VIDEO_DIRECTOR_SYSTEM_PROMPT,
} from './aiProviders.ts';
import {
  generateCloudCaptions,
  generateCloudDirectorPlan,
  generateCloudEditPlan,
  generateCloudStoryboard,
  generateFreeHydrogenMotionVideo,
  generateFreeHydrogenStill,
  synthesizeCloudVoiceoverWav,
  synthesizeFreeMusicWav,
  transcribeCloudMediaFallback,
} from './freeEngines.ts';
import { resolveStoragePath } from './storage.ts';

function buildTimelineSummary(timeline: TimelineDocument) {
  return {
    sequence: timeline.sequence,
    playheadFrame: timeline.playheadFrame,
    tracks: timeline.tracks.map((t) => ({
      id: t.id,
      type: t.type,
      clips: t.clips.map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.kind,
        startFrame: c.startFrame,
        sourceInFrame: c.sourceInFrame,
        sourceOutFrame: c.sourceOutFrame,
        fadeInFrames: c.fadeInFrames,
        fadeOutFrames: c.fadeOutFrames,
      })),
    })),
  };
}

export function formatUpstreamAiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err || 'AI request failed');
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed?.error?.message) {
      const code = parsed.error.code ? ` (${parsed.error.code})` : '';
      return new Error(`${parsed.error.message}${code}`);
    }
  } catch {
    // non-JSON message
  }
  if (/PERMISSION_DENIED|403|API_KEY_INVALID/i.test(raw)) {
    return new Error(`Online cloud authorization fallback: ${raw}`);
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(raw)) {
    return new Error(`Cloud rate limit reached: ${raw}`);
  }
  return err instanceof Error ? err : new Error(raw);
}

function isTransientAiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /503|429|UNAVAILABLE|overloaded|high demand|quota/i.test(msg);
}

function shouldFallbackToCloudEngine(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /400|401|403|404|429|500|502|503|504|PERMISSION_DENIED|API_KEY|RESOURCE_EXHAUSTED|UNAVAILABLE|NOT_FOUND|overloaded|high demand|quota|fetch failed|timed out|ECONNRESET/i.test(
    msg,
  );
}

function createGeminiClient(apiKey: string, apiVersion?: 'v1' | 'v1beta'): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      ...(apiVersion ? { apiVersion } : {}),
      timeout: 300_000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const GEMINI_TEXT_MODELS = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;

export interface ReferenceMediaAssetInput {
  id: string;
  originalFilename: string;
  mimeType: string;
  bucketId: string;
  storagePath: string;
  thumbnailPath?: string | null;
}

const MAX_INLINE_REFERENCE_BYTES = 8 * 1024 * 1024; // 8MB safety limit for inline base64 inspection

function loadReferenceAssetInlinePart(asset: ReferenceMediaAssetInput): {
  mimeType: string;
  data: string;
  usedThumbnailFallback: boolean;
} | null {
  try {
    // Prefer direct image bytes; for large video assets, inspect the extracted video thumbnail if file > 8MB
    const primaryPath = resolveStoragePath(asset.bucketId, asset.storagePath);
    if (fs.existsSync(primaryPath)) {
      const stat = fs.statSync(primaryPath);
      if (stat.size > 0 && stat.size <= MAX_INLINE_REFERENCE_BYTES) {
        return {
          mimeType: asset.mimeType,
          data: fs.readFileSync(primaryPath).toString('base64'),
          usedThumbnailFallback: false,
        };
      }
    }
    if (asset.thumbnailPath) {
      const thumbPath = resolveStoragePath('proxy-media', asset.thumbnailPath);
      if (fs.existsSync(thumbPath)) {
        const stat = fs.statSync(thumbPath);
        if (stat.size > 0 && stat.size <= MAX_INLINE_REFERENCE_BYTES) {
          return {
            mimeType: 'image/jpeg',
            data: fs.readFileSync(thumbPath).toString('base64'),
            usedThumbnailFallback: true,
          };
        }
      }
    }
  } catch {
    // non-fatal if missing on ephemeral disk
  }
  return null;
}

export async function generateStructuredEditPlan(
  userPrompt: string,
  timeline: TimelineDocument,
): Promise<AiEditPlanResponse> {
  const summary = buildTimelineSummary(timeline);
  const geminiKey = process.env.GEMINI_API_KEY;
  const openrouterKey = process.env.OPENROUTER_API_KEY;

  if (geminiKey) {
    const ai = createGeminiClient(geminiKey);
    let lastError: unknown = null;

    for (let i = 0; i < GEMINI_TEXT_MODELS.length; i += 1) {
      const modelName = GEMINI_TEXT_MODELS[i];
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: JSON.stringify({
            instruction: userPrompt,
            timelineSummary: summary,
          }),
          config: {
            systemInstruction:
              'You are a pro video editing assistant. Return ONLY valid JSON matching the schema. Only reference clip IDs that exist in timelineSummary. Allowed operation types: add_title, set_clip_transform, set_clip_color, set_clip_fades, apply_motion_preset (presetId one of ken-burns-in, ken-burns-out, pan-left, slide-up-fade, spin-reveal, whip-zoom, float-breathe, glitch-shake), trim_clip, split_clip.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                schemaVersion: { type: Type.INTEGER },
                summary: { type: Type.STRING },
                operations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      type: { type: Type.STRING },
                      text: { type: Type.STRING },
                      startFrame: { type: Type.INTEGER },
                      durationFrames: { type: Type.INTEGER },
                      stylePreset: { type: Type.STRING },
                      clipId: { type: Type.STRING },
                      frame: { type: Type.INTEGER },
                      sourceInFrame: { type: Type.INTEGER },
                      sourceOutFrame: { type: Type.INTEGER },
                      fadeInFrames: { type: Type.INTEGER },
                      fadeOutFrames: { type: Type.INTEGER },
                      presetId: { type: Type.STRING },
                      transform: {
                        type: Type.OBJECT,
                        properties: {
                          x: { type: Type.NUMBER },
                          y: { type: Type.NUMBER },
                          scaleX: { type: Type.NUMBER },
                          scaleY: { type: Type.NUMBER },
                          rotation: { type: Type.NUMBER },
                          opacity: { type: Type.NUMBER },
                        },
                      },
                      colorGrade: {
                        type: Type.OBJECT,
                        properties: {
                          brightness: { type: Type.NUMBER },
                          contrast: { type: Type.NUMBER },
                          saturation: { type: Type.NUMBER },
                        },
                      },
                    },
                    required: ['type'],
                  },
                },
                warnings: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['summary', 'operations'],
            },
          },
        });

        clearModelOutage(modelName);
        const raw = JSON.parse((response.text ?? '{}').trim());
        const validated = aiEditPlanSchema.parse({
          schemaVersion: 1,
          summary: raw.summary || 'Proposed timeline edits',
          operations: raw.operations || [],
          warnings: raw.warnings || [],
        });

        return {
          ...validated,
          provider: 'gemini',
          model: modelName,
        };
      } catch (err) {
        lastError = err;
        if (isTransientAiError(err)) {
          markModelOutage(modelName, err instanceof Error ? err.message : 'Transient error');
          if (i < GEMINI_TEXT_MODELS.length - 1) continue;
        }
        if (shouldFallbackToCloudEngine(err)) {
          return generateCloudEditPlan(userPrompt, timeline);
        }
        throw formatUpstreamAiError(err);
      }
    }

    if (lastError && shouldFallbackToCloudEngine(lastError)) {
      return generateCloudEditPlan(userPrompt, timeline);
    }
    throw formatUpstreamAiError(lastError);
  }

  if (openrouterKey) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openrouterKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'google/gemini-2.5-flash',
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                'Return JSON only: {schemaVersion:1, summary:string, operations:Array, warnings:string[]}. Allowed types: add_title, set_clip_transform, set_clip_color, set_clip_fades, apply_motion_preset, trim_clip, split_clip.',
            },
            {
              role: 'user',
              content: JSON.stringify({ instruction: userPrompt, timelineSummary: summary }),
            },
          ],
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = JSON.parse(data.choices?.[0]?.message?.content || '{}');
        const validated = aiEditPlanSchema.parse(raw);
        return {
          ...validated,
          provider: 'openrouter',
          model: 'google/gemini-2.5-flash',
        };
      }
    } catch {
      // Fall back cleanly to Online Cloud Studio edit engine
    }
  }

  return generateCloudEditPlan(userPrompt, timeline);
}

export async function generateAiStoryboard(
  concept: string,
  durationSeconds: number,
  timeline: TimelineDocument,
): Promise<AiStoryboardResponse> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return generateCloudStoryboard(concept, durationSeconds, timeline);
  }

  const ai = createGeminiClient(geminiKey);
  const fps = Math.max(1, timeline.sequence.frameRate || 30);
  const existingVideoClipIds = timeline.tracks
    .filter((t) => t.type === 'video')
    .flatMap((t) => t.clips.map((c) => c.id));

  for (let i = 0; i < GEMINI_TEXT_MODELS.length; i += 1) {
    const modelName = GEMINI_TEXT_MODELS[i];
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: JSON.stringify({
          concept,
          targetDurationSeconds: durationSeconds,
          aspectRatio: `${timeline.sequence.width}x${timeline.sequence.height}`,
          existingClipCount: existingVideoClipIds.length,
        }),
        config: {
          systemInstruction: `${PROFESSIONAL_VIDEO_DIRECTOR_SYSTEM_PROMPT}\n\nReturn valid JSON with conceptTitle, logline, and 3-5 paced scenes whose durations roughly sum to targetDurationSeconds. motionPreset must be one of: ken-burns-in, ken-burns-out, pan-left, slide-up-fade, spin-reveal, whip-zoom, float-breathe, glitch-shake.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              conceptTitle: { type: Type.STRING },
              logline: { type: Type.STRING },
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sceneNumber: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    durationSeconds: { type: Type.NUMBER },
                    visualDirection: { type: Type.STRING },
                    lowerThirdText: { type: Type.STRING },
                    colorMood: { type: Type.STRING },
                    motionPreset: { type: Type.STRING },
                  },
                  required: ['sceneNumber', 'title', 'durationSeconds', 'visualDirection', 'lowerThirdText', 'colorMood', 'motionPreset'],
                },
              },
            },
            required: ['conceptTitle', 'logline', 'scenes'],
          },
        },
      });

      clearModelOutage(modelName);
      const raw = JSON.parse((response.text ?? '{}').trim());
      const parsed = aiStoryboardRawSchema.parse(raw);

      let cursorFrame = 0;
      const operations: AiEditOperation[] = [];
      parsed.scenes.forEach((scene, idx) => {
        const durFrames = Math.max(fps, Math.round(scene.durationSeconds * fps));
        operations.push({
          type: 'add_title',
          text: scene.lowerThirdText || scene.title,
          startFrame: cursorFrame,
          durationFrames: Math.min(durFrames, Math.round(fps * 3.5)),
          stylePreset: idx === 0 ? 'bold-center' : 'lower-third',
        });
        if (existingVideoClipIds[idx]) {
          operations.push({
            type: 'apply_motion_preset',
            clipId: existingVideoClipIds[idx],
            presetId: scene.motionPreset,
          });
          operations.push({
            type: 'set_clip_fades',
            clipId: existingVideoClipIds[idx],
            fadeInFrames: Math.min(12, Math.floor(fps / 2)),
            fadeOutFrames: Math.min(12, Math.floor(fps / 2)),
          });
        }
        cursorFrame += durFrames;
      });

      return {
        conceptTitle: parsed.conceptTitle,
        logline: parsed.logline,
        scenes: parsed.scenes,
        operations,
        provider: 'gemini',
        model: modelName,
      };
    } catch (err) {
      if (isTransientAiError(err)) {
        markModelOutage(modelName, err instanceof Error ? err.message : 'Transient error');
        if (i < GEMINI_TEXT_MODELS.length - 1) continue;
      }
      if (shouldFallbackToCloudEngine(err)) {
        return generateCloudStoryboard(concept, durationSeconds, timeline);
      }
      throw formatUpstreamAiError(err);
    }
  }

  return generateCloudStoryboard(concept, durationSeconds, timeline);
}

export async function generateCommercialDirectorPlan(params: {
  concept: string;
  productionType: string;
  durationSeconds: number;
  aspectRatio: string;
  preservation: ReferencePreservationControls;
  adBrief: CommercialAdBrief;
  referenceAssets: ReferenceMediaAssetInput[];
  timeline?: TimelineDocument;
  modelOverride?: string;
}): Promise<AiDirectorResponse> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return generateCloudDirectorPlan(params);
  }

  const ai = createGeminiClient(geminiKey);
  const fps = Math.max(1, params.timeline?.sequence.frameRate || 30);
  const existingVideoClipIds = (params.timeline?.tracks ?? [])
    .filter((t) => t.type === 'video')
    .flatMap((t) => t.clips.map((c) => c.id));

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  const attachedSummaries: string[] = [];

  for (const asset of params.referenceAssets.slice(0, 6)) {
    const loaded = loadReferenceAssetInlinePart(asset);
    if (loaded) {
      parts.push({ inlineData: { mimeType: loaded.mimeType, data: loaded.data } });
      attachedSummaries.push(
        `${asset.originalFilename} (${asset.mimeType}${loaded.usedThumbnailFallback ? ', inspected via extracted thumbnail frame' : ', direct media bytes'})`,
      );
    } else {
      attachedSummaries.push(`${asset.originalFilename} (${asset.mimeType}, metadata-only reference)`);
    }
  }

  const preservationNotes = buildPreservationDirectives(
    params.preservation,
    params.referenceAssets.length > 0,
  );
  const commercialNotes = buildCommercialBriefContext(params.adBrief);

  parts.push({
    text: JSON.stringify({
      creativeBrief: params.concept,
      productionType: params.productionType,
      targetDurationSeconds: params.durationSeconds,
      aspectRatio: params.aspectRatio,
      attachedReferenceAssets: attachedSummaries,
      preservationControls: params.preservation,
      preservationDirectives: preservationNotes,
      commercialAdvertisingBrief: commercialNotes || null,
      existingTimelineClipCount: existingVideoClipIds.length,
    }),
  });

  const modelsToTry =
    params.modelOverride && GEMINI_TEXT_MODELS.includes(params.modelOverride as (typeof GEMINI_TEXT_MODELS)[number])
      ? [params.modelOverride, ...GEMINI_TEXT_MODELS.filter((m) => m !== params.modelOverride)]
      : [...GEMINI_TEXT_MODELS];

  for (let i = 0; i < modelsToTry.length; i += 1) {
    const modelName = modelsToTry[i];
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: { parts },
        config: {
          systemInstruction: `${PROFESSIONAL_VIDEO_DIRECTOR_SYSTEM_PROMPT}\n\nProduce a thorough, structured production plan JSON covering:
- conceptTitle, logline, improvedPrompt (rewritten cinematic master prompt preserving any human/product references)
- referenceAnalysis (honest visual analysis of supplied reference images/videos, facial/wardrobe/product cues, or note if none attached)
- modelLimitationsNotice (honest statement on reference identity preservation limits)
- missingAssets (list of shots, audio, voiceover, or B-roll needed)
- postProductionNotes (editing, grading, pacing, and audio mix instructions)
- recommendedModels (array of {task, modelId, rationale})
- scenes (3-6 scenes with all 13 director dimensions: sceneObjective, mainSubject, subjectAppearance, environment, subjectAction, cameraFraming, cameraMovement, lighting, composition, atmosphere, motionContinuity, audioRequirements, transitionToNext, plus generationPrompt, lowerThirdText, and motionPreset one of: ken-burns-in, ken-burns-out, pan-left, slide-up-fade, spin-reveal, whip-zoom, float-breathe, glitch-shake).`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              conceptTitle: { type: Type.STRING },
              logline: { type: Type.STRING },
              improvedPrompt: { type: Type.STRING },
              referenceAnalysis: { type: Type.STRING },
              modelLimitationsNotice: { type: Type.STRING },
              missingAssets: { type: Type.ARRAY, items: { type: Type.STRING } },
              postProductionNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
              recommendedModels: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    task: { type: Type.STRING },
                    modelId: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                  },
                  required: ['task', 'modelId', 'rationale'],
                },
              },
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sceneNumber: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    durationSeconds: { type: Type.NUMBER },
                    sceneObjective: { type: Type.STRING },
                    mainSubject: { type: Type.STRING },
                    subjectAppearance: { type: Type.STRING },
                    environment: { type: Type.STRING },
                    subjectAction: { type: Type.STRING },
                    cameraFraming: { type: Type.STRING },
                    cameraMovement: { type: Type.STRING },
                    lighting: { type: Type.STRING },
                    composition: { type: Type.STRING },
                    atmosphere: { type: Type.STRING },
                    motionContinuity: { type: Type.STRING },
                    audioRequirements: { type: Type.STRING },
                    transitionToNext: { type: Type.STRING },
                    generationPrompt: { type: Type.STRING },
                    lowerThirdText: { type: Type.STRING },
                    motionPreset: { type: Type.STRING },
                  },
                  required: [
                    'sceneNumber',
                    'title',
                    'durationSeconds',
                    'sceneObjective',
                    'mainSubject',
                    'subjectAppearance',
                    'environment',
                    'subjectAction',
                    'cameraFraming',
                    'cameraMovement',
                    'lighting',
                    'composition',
                    'atmosphere',
                    'motionContinuity',
                    'audioRequirements',
                    'transitionToNext',
                    'generationPrompt',
                    'lowerThirdText',
                    'motionPreset',
                  ],
                },
              },
            },
            required: [
              'conceptTitle',
              'logline',
              'improvedPrompt',
              'referenceAnalysis',
              'modelLimitationsNotice',
              'missingAssets',
              'postProductionNotes',
              'scenes',
            ],
          },
        },
      });

      clearModelOutage(modelName);
      const raw = JSON.parse((response.text ?? '{}').trim());
      const parsed = aiDirectorRawSchema.parse(raw);

      let cursorFrame = 0;
      const operations: AiEditOperation[] = [];
      parsed.scenes.forEach((scene: AiDirectedScene, idx: number) => {
        const durFrames = Math.max(fps, Math.round(scene.durationSeconds * fps));
        operations.push({
          type: 'add_title',
          text: scene.lowerThirdText || scene.title,
          startFrame: cursorFrame,
          durationFrames: Math.min(durFrames, Math.round(fps * 3.5)),
          stylePreset: idx === 0 ? 'bold-center' : 'lower-third',
        });
        if (existingVideoClipIds[idx]) {
          operations.push({
            type: 'apply_motion_preset',
            clipId: existingVideoClipIds[idx],
            presetId: scene.motionPreset,
          });
          operations.push({
            type: 'set_clip_fades',
            clipId: existingVideoClipIds[idx],
            fadeInFrames: Math.min(12, Math.floor(fps / 2)),
            fadeOutFrames: Math.min(12, Math.floor(fps / 2)),
          });
        }
        cursorFrame += durFrames;
      });

      return {
        ...parsed,
        modelLimitationsNotice:
          parsed.modelLimitationsNotice ||
          formatHonestModelLimitation(params.referenceAssets.length > 0, 'director_plan'),
        operations,
        provider: 'gemini',
        model: modelName,
      };
    } catch (err) {
      if (isTransientAiError(err)) {
        markModelOutage(modelName, err instanceof Error ? err.message : 'Transient error');
        if (i < modelsToTry.length - 1) continue;
      }
      if (shouldFallbackToCloudEngine(err)) {
        return generateCloudDirectorPlan(params);
      }
      throw formatUpstreamAiError(err);
    }
  }

  return generateCloudDirectorPlan(params);
}

export async function generateAiCaptions(
  scriptOrTopic: string,
  timeline: TimelineDocument,
): Promise<AiCaptionsResponse> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return generateCloudCaptions(scriptOrTopic, timeline);
  }

  const ai = createGeminiClient(geminiKey);
  const fps = Math.max(1, timeline.sequence.frameRate || 30);

  for (let i = 0; i < GEMINI_TEXT_MODELS.length; i += 1) {
    const modelName = GEMINI_TEXT_MODELS[i];
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: JSON.stringify({
          scriptOrTopic,
          timelineSummary: buildTimelineSummary(timeline),
        }),
        config: {
          systemInstruction:
            'You are a caption & subtitle timing specialist. Convert the script/topic into crisp, timed lower-third subtitle lines (max 8-10 words each) covering the sequence cleanly. Return valid JSON.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              segments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    startSeconds: { type: Type.NUMBER },
                    durationSeconds: { type: Type.NUMBER },
                    text: { type: Type.STRING },
                  },
                  required: ['startSeconds', 'durationSeconds', 'text'],
                },
              },
            },
            required: ['summary', 'segments'],
          },
        },
      });

      clearModelOutage(modelName);
      const raw = JSON.parse((response.text ?? '{}').trim());
      const parsed = aiCaptionsRawSchema.parse(raw);

      const segments: AiCaptionSegment[] = parsed.segments.map((seg, idx) => ({
        index: idx + 1,
        startFrame: Math.max(0, Math.round(seg.startSeconds * fps)),
        durationFrames: Math.max(15, Math.round(seg.durationSeconds * fps)),
        text: seg.text.trim(),
      }));

      const operations: AiEditOperation[] = segments.map((seg) => ({
        type: 'add_title',
        text: seg.text,
        startFrame: seg.startFrame,
        durationFrames: seg.durationFrames,
        stylePreset: 'lower-third',
      }));

      return {
        summary: parsed.summary,
        segments,
        srtContent: buildSrtFromSegments(segments, fps),
        operations,
        provider: 'gemini',
        model: modelName,
      };
    } catch (err) {
      if (isTransientAiError(err)) {
        markModelOutage(modelName, err instanceof Error ? err.message : 'Transient error');
        if (i < GEMINI_TEXT_MODELS.length - 1) continue;
      }
      if (shouldFallbackToCloudEngine(err)) {
        return generateCloudCaptions(scriptOrTopic, timeline);
      }
      throw formatUpstreamAiError(err);
    }
  }

  return generateCloudCaptions(scriptOrTopic, timeline);
}

export async function transcribeAssetToCaptions(
  asset: ReferenceMediaAssetInput,
  timeline: TimelineDocument,
): Promise<AiCaptionsResponse & { transcript: string }> {
  const fullPath = resolveStoragePath(asset.bucketId, asset.storagePath);
  if (!fs.existsSync(fullPath)) {
    throw new Error('Source media file does not exist on storage.');
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return transcribeCloudMediaFallback(asset, timeline);
  }

  const stat = fs.statSync(fullPath);
  if (stat.size > 15 * 1024 * 1024) {
    return transcribeCloudMediaFallback(asset, timeline);
  }

  const ai = createGeminiClient(geminiKey);
  const base64Audio = fs.readFileSync(fullPath).toString('base64');

  let transcriptText = '';
  try {
    const transcribeRes = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: asset.mimeType,
              data: base64Audio,
            },
          },
          { text: 'Transcribe this audio verbatim with clean punctuation.' },
        ],
      },
    });
    transcriptText = (transcribeRes.text ?? '').trim();
    if (!transcriptText) {
      return transcribeCloudMediaFallback(asset, timeline);
    }
  } catch (err) {
    if (shouldFallbackToCloudEngine(err)) {
      return transcribeCloudMediaFallback(asset, timeline);
    }
    throw formatUpstreamAiError(err);
  }

  const captions = await generateAiCaptions(transcriptText, timeline);
  return {
    ...captions,
    model: 'gemini-3.5-transcribe + ' + captions.model,
    transcript: transcriptText,
  };
}

export async function generateVoiceoverWav(params: {
  script: string;
  model: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
  voiceName: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  style: string;
}): Promise<{ wavBuffer: Buffer; model: string }> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return synthesizeCloudVoiceoverWav(params);
  }

  // speechMetadata + speechConfig require v1beta on @google/genai >= 3.0.0
  const ttsAi = createGeminiClient(geminiKey, 'v1beta');

  try {
    const response = await ttsAi.models.generateContent({
      model: params.model,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: params.script,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              speechMetadata: { style: params.style || 'Clear commercial voiceover' } as any,
            } as any,
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: params.voiceName },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new Error('Voiceover model returned no audio bytes.');
    }
    return {
      wavBuffer: Buffer.from(base64Audio, 'base64'),
      model: params.model,
    };
  } catch (err) {
    if (shouldFallbackToCloudEngine(err)) {
      return synthesizeCloudVoiceoverWav(params);
    }
    throw formatUpstreamAiError(err);
  }
}

export async function generateAiReferenceImage(params: {
  prompt: string;
  model: 'gemini-3.1-flash-lite-image' | 'gemini-nano-banana-3';
  aspectRatio: '16:9' | '9:16' | '1:1' | '4:3' | '3:4';
  imageSize: '1K' | '2K';
  preservation?: ReferencePreservationControls;
  referenceAssets: ReferenceMediaAssetInput[];
}): Promise<{ imageBuffer: Buffer; mimeType: string; model: string }> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return generateFreeHydrogenStill({
      prompt: params.prompt,
      aspectRatio: params.aspectRatio,
      imageSize: params.imageSize,
      preservation: params.preservation,
      referenceAssets: params.referenceAssets,
    });
  }

  const ai = createGeminiClient(geminiKey);
  const inputBlocks: Array<
    { type: 'image'; data: string; mime_type: string } | { type: 'text'; text: string }
  > = [];

  for (const asset of params.referenceAssets.slice(0, 4)) {
    const loaded = loadReferenceAssetInlinePart(asset);
    if (loaded && loaded.mimeType.startsWith('image/')) {
      inputBlocks.push({
        type: 'image',
        data: loaded.data,
        mime_type: loaded.mimeType,
      });
    }
  }

  const directiveText = params.preservation
    ? `${buildPreservationDirectives(params.preservation, inputBlocks.length > 0)}\n\nRender Goal: ${params.prompt}`
    : params.prompt;

  inputBlocks.push({ type: 'text', text: directiveText });

  try {
    // Interactions API requires response_format (not deprecated response_modalities on v1)
    const interaction = await ai.interactions.create(
      {
        model: params.model,
        input: inputBlocks.length === 1 ? directiveText : (inputBlocks as any),
        response_format: {
          type: 'image',
          aspect_ratio: params.aspectRatio,
          ...(params.model === 'gemini-nano-banana-3' ? { image_size: params.imageSize } : {}),
        },
      } as any,
      { timeout: 180_000 },
    );

    const out = interaction.output_image;
    if (out?.data) {
      return {
        imageBuffer: Buffer.from(out.data, 'base64'),
        mimeType: out.mime_type || 'image/png',
        model: params.model,
      };
    }

    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'image' && 'data' in block && block.data) {
            return {
              imageBuffer: Buffer.from(block.data, 'base64'),
              mimeType: ('mime_type' in block && block.mime_type) || 'image/png',
              model: params.model,
            };
          }
        }
      }
    }

    throw new Error('Image model returned no image output.');
  } catch (err) {
    if (shouldFallbackToCloudEngine(err)) {
      return generateFreeHydrogenStill({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        imageSize: params.imageSize,
        preservation: params.preservation,
        referenceAssets: params.referenceAssets,
      });
    }
    throw formatUpstreamAiError(err);
  }
}

export async function generateMusicScoreWav(params: {
  prompt: string;
  model: 'lyria-3-clip-preview' | 'lyria-3-pro-preview';
  referenceAsset?: ReferenceMediaAssetInput | null;
}): Promise<{ audioBuffer: Buffer; mimeType: string; lyrics: string; model: string }> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return synthesizeFreeMusicWav(params.prompt);
  }

  const ai = createGeminiClient(geminiKey);
  const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [
    { text: params.prompt },
  ];

  if (params.referenceAsset) {
    const loaded = loadReferenceAssetInlinePart(params.referenceAsset);
    if (loaded && loaded.mimeType.startsWith('image/')) {
      parts.push({ inlineData: { data: loaded.data, mimeType: loaded.mimeType } });
    }
  }

  try {
    const response = await ai.models.generateContentStream({
      model: params.model,
      contents: parts.length === 1 ? params.prompt : { parts },
      config: {
        responseModalities: [Modality.AUDIO],
      },
    });

    const chunks: string[] = [];
    let lyrics = '';
    let mimeType = 'audio/wav';

    for await (const chunk of response) {
      const candidateParts = chunk.candidates?.[0]?.content?.parts;
      if (!candidateParts) continue;
      for (const p of candidateParts) {
        if (p.inlineData?.data) {
          if (chunks.length === 0 && p.inlineData.mimeType) {
            mimeType = p.inlineData.mimeType;
          }
          chunks.push(p.inlineData.data);
        }
        if (p.text && !lyrics) {
          lyrics = p.text;
        }
      }
    }

    if (chunks.length === 0) {
      throw new Error('Lyria music model returned no audio output.');
    }

    return {
      audioBuffer: Buffer.from(chunks.join(''), 'base64'),
      mimeType,
      lyrics,
      model: params.model,
    };
  } catch (err) {
    if (shouldFallbackToCloudEngine(err)) {
      return synthesizeFreeMusicWav(params.prompt);
    }
    throw formatUpstreamAiError(err);
  }
}

export async function generateOmniVideoClip(params: {
  mode: 'text-to-video' | 'image-to-video' | 'video-to-video' | 'video-extension';
  prompt: string;
  aspectRatio: '16:9' | '9:16';
  durationSeconds: number;
  resolution: '360p' | '720p' | '1080p';
  preservation?: ReferencePreservationControls;
  referenceAssets: ReferenceMediaAssetInput[];
  sourceVideoAsset?: ReferenceMediaAssetInput | null;
}): Promise<{ videoBuffer: Buffer; mimeType: string; interactionId: string; model: string }> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return generateFreeHydrogenMotionVideo(params);
  }

  const ai = createGeminiClient(geminiKey);
  const inputBlocks: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'video'; uri?: string; mime_type?: string; data?: string }
    | { type: 'text'; text: string }
  > = [];

  if (
    (params.mode === 'video-to-video' || params.mode === 'video-extension') &&
    params.sourceVideoAsset
  ) {
    const videoPath = resolveStoragePath(
      params.sourceVideoAsset.bucketId,
      params.sourceVideoAsset.storagePath,
    );
    if (!fs.existsSync(videoPath)) {
      throw new Error('Source video file for video-to-video/extension was not found.');
    }
    let uploaded = await ai.files.upload({
      file: videoPath,
      config: { mimeType: params.sourceVideoAsset.mimeType || 'video/mp4' },
    });
    let attempts = 0;
    while (uploaded.state === 'PROCESSING' && attempts < 24) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      uploaded = await ai.files.get({ name: uploaded.name || '' });
      attempts += 1;
    }
    if (uploaded.state === 'FAILED' || !uploaded.uri) {
      throw new Error('Source video upload processing failed on Gemini Files API.');
    }
    inputBlocks.push({ type: 'video', uri: uploaded.uri });
  }

  for (const asset of params.referenceAssets.slice(0, 6)) {
    const loaded = loadReferenceAssetInlinePart(asset);
    if (loaded && loaded.mimeType.startsWith('image/')) {
      inputBlocks.push({
        type: 'image',
        mime_type: loaded.mimeType,
        data: loaded.data,
      });
    }
  }

  const directivePrompt = params.preservation
    ? `${buildPreservationDirectives(params.preservation, inputBlocks.length > 0)}\n\nScene Action & Direction: ${params.prompt}`
    : params.prompt;
  inputBlocks.push({ type: 'text', text: directivePrompt });

  const clampedDuration =
    params.mode === 'video-extension'
      ? Math.min(10, Math.max(3, params.durationSeconds))
      : Math.min(15, Math.max(3, params.durationSeconds));

  try {
    const interaction = await ai.interactions.create(
      {
        model: 'gemini-omni-1.2-flash',
        input: inputBlocks.length === 1 ? directivePrompt : (inputBlocks as any),
        background: false,
        store: true,
        stream: false,
        response_format: {
          type: 'video',
          aspect_ratio: params.aspectRatio,
          duration: `${clampedDuration}s`,
          resolution: params.resolution,
        },
      } as any,
      { timeout: 300_000 },
    );

    const videoPart = interaction.output_video;
    if (videoPart?.data) {
      return {
        videoBuffer: Buffer.from(videoPart.data, 'base64'),
        mimeType: videoPart.mime_type || 'video/mp4',
        interactionId: interaction.id,
        model: 'gemini-omni-1.2-flash',
      };
    }

    throw new Error('Omni video model completed without returning video bytes.');
  } catch (err) {
    if (shouldFallbackToCloudEngine(err)) {
      return generateFreeHydrogenMotionVideo(params);
    }
    throw formatUpstreamAiError(err);
  }
}
