import { api } from './api';
import {
  COLOR_LUT_PRESETS,
  applyAiEditOperations,
  assembleShotPlanToTimeline,
  createId,
} from './timeline';
import {
  buildContinuityConstraintBlock,
  normalizeProductionBible,
  resolveBrandTitleStyle,
  resolveWorkflowExecutionOrder,
  type ProductionBible,
  type WorkflowPipeline,
} from './workflows';
import type {
  AiDirectorResponse,
  ClipTransitionType,
  MediaAssetRecord,
  ProjectRecord,
} from '../types/studio';

export interface RunWorkflowOptions {
  pipeline: WorkflowPipeline;
  bible: ProductionBible;
  targetProjectId?: string | null;
  onLog?: (message: string) => void;
  onNodeState?: (nodeId: string, state: 'idle' | 'running' | 'done' | 'error') => void;
  onAssetCreated?: (asset: MediaAssetRecord) => void;
  onDirectorPlan?: (plan: AiDirectorResponse) => void;
  onProjectCreated?: (project: ProjectRecord) => void;
}

export interface RunWorkflowResult {
  projectId: string;
  project: ProjectRecord;
  directorPlan: AiDirectorResponse | null;
  producedAssets: MediaAssetRecord[];
}

export async function runWorkflowPipelineEndToEnd(
  options: RunWorkflowOptions,
): Promise<RunWorkflowResult> {
  const { pipeline, onLog, onNodeState, onAssetCreated, onDirectorPlan, onProjectCreated } = options;
  const bible = normalizeProductionBible(options.bible);
  const validation = resolveWorkflowExecutionOrder(pipeline);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid workflow graph');
  }

  const briefNode = validation.orderedNodes.find((n) => n.kind === 'concept_brief');
  const concept =
    String(briefNode?.config.concept || '').trim() ||
    `${bible.brandKit.brandName || 'Studio'} flagship sequence in real time`;
  const aspectRatio = String(briefNode?.config.aspectRatio || '16:9') as '16:9' | '9:16' | '1:1';
  const durationSeconds = Number(briefNode?.config.durationSeconds || 12);
  const productionType = String(briefNode?.config.productionType || 'commercial') as
    | 'commercial'
    | 'human-realism'
    | 'social-media';

  let projectId = (options.targetProjectId || '').trim();
  let currentProject: ProjectRecord | null = null;

  if (!projectId) {
    const dims =
      aspectRatio === '9:16'
        ? { w: 720, h: 1280 }
        : aspectRatio === '1:1'
          ? { w: 1080, h: 1080 }
          : { w: 1280, h: 720 };
    const created = await api.createProject({
      name: `${pipeline.name.slice(0, 44)} · ${bible.brandKit.brandName || 'Cut'}`.slice(0, 100),
      description: concept.slice(0, 300),
      width: dims.w,
      height: dims.h,
      frameRate: 30,
      aspectRatio,
    });
    projectId = created.project.id;
    currentProject = created.project;
    onProjectCreated?.(created.project);
    onLog?.(`Created project "${created.project.name}".`);
  }

  let continuitySuffix = '';
  let continuityRefIds: string[] = [];
  let directorOutput: AiDirectorResponse | null = null;
  const producedAssets: MediaAssetRecord[] = [];
  let latestVideoAssetId: string | null = null;

  const activeSubjectDefault = bible.systemRules?.activeCharacterId || null;

  for (const node of validation.orderedNodes) {
    onNodeState?.(node.id, 'running');
    try {
      if (node.kind === 'concept_brief') {
        onLog?.(`Concept brief staged: ${durationSeconds}s ${aspectRatio} (${productionType}).`);
      } else if (node.kind === 'continuity_bible') {
        const charId = String(node.config.characterId || activeSubjectDefault || '');
        const applyBrand = node.config.applyBrandKit !== false;
        const injected = buildContinuityConstraintBlock(bible, charId || null, applyBrand);
        continuitySuffix = injected.promptSuffix;
        continuityRefIds = injected.referenceAssetIds;
        onLog?.(
          `Continuity Bible locked${charId ? ` (${charId})` : ''}${applyBrand ? ` · Brand: ${bible.brandKit.brandName}` : ''}.`,
        );
      } else if (node.kind === 'director_storyboard') {
        if (!continuitySuffix && bible.systemRules?.autoApplyToAi) {
          const autoBlock = buildContinuityConstraintBlock(bible, activeSubjectDefault, true);
          continuitySuffix = autoBlock.promptSuffix;
          continuityRefIds = autoBlock.referenceAssetIds;
        }
        const fullConcept = `${concept} ${continuitySuffix}`.trim();
        const res = await api.generateAiDirectorPlan({
          projectId,
          concept: fullConcept,
          productionType,
          durationSeconds,
          aspectRatio,
          modelOverride: String(node.config.model || 'gemini-4-hydrogen'),
          preservation: {
            identityPreservation: 92,
            referenceImageStrength: 88,
            referenceVideoInfluence: 70,
            poseMovementGuidance: 'natural',
            cameraMovement: 'slow-push-in',
            clothingConsistency: true,
            backgroundConsistency: true,
            expressionEmotion: 'Natural expressive cinema clarity',
            sceneContinuity: true,
            visualStyle: 'photorealistic-cinema',
            rightsConfirmed: true,
            referenceAssetIds: continuityRefIds,
          },
          adBrief: {
            enabled: productionType === 'commercial',
            campaignCategory: 'product',
            brandName: bible.brandKit.brandName,
            productName: pipeline.name,
            targetAudience: 'Creators & filmmakers',
            callToAction: bible.brandKit.defaultCta,
            preserveProductLogo: true,
            keySellingPoints: bible.brandKit.tagline,
          },
        });
        directorOutput = res.directorPlan;
        onDirectorPlan?.(res.directorPlan);
        onLog?.(`AI Director planned ${res.directorPlan.scenes.length} shots (${res.directorPlan.conceptTitle}).`);
      } else if (node.kind === 'generate_still') {
        const prompt =
          directorOutput?.scenes[0]?.generationPrompt || `${concept} ${continuitySuffix}`.trim();
        const model = String(node.config.model || 'free-hydrogen-still') as
          | 'free-hydrogen-still'
          | 'gemini-3.1-flash-lite-image'
          | 'gemini-nano-banana-3';
        const imgRes = await api.generateAiImage({
          projectId,
          prompt,
          model,
          aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9',
          imageSize: '1K',
        });
        producedAssets.push(imgRes.asset);
        onAssetCreated?.(imgRes.asset);
        onLog?.(`Generated Keyframe Still "${imgRes.asset.originalFilename}".`);
      } else if (node.kind === 'generate_video') {
        const prompt =
          directorOutput?.improvedPrompt ||
          directorOutput?.scenes[0]?.generationPrompt ||
          `${concept} ${continuitySuffix}`.trim();
        const vRes = await api.generateOmniVideo({
          projectId,
          model: 'free-hydrogen-motion',
          mode: 'text-to-video',
          prompt,
          aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9',
          durationSeconds: Math.min(10, Math.max(3, Number(node.config.durationSeconds || 5))),
          resolution: String(node.config.resolution || '720p') as '360p' | '720p' | '1080p',
        });
        onLog?.(`Video job ${vRes.job.id.slice(0, 8)} queued; rendering motion sequence...`);
        let settledJob = vRes.job;
        for (let attempt = 0; attempt < 25; attempt++) {
          await new Promise((r) => setTimeout(r, 900));
          const poll = await api.listJobs({ limit: 25 });
          const found = poll.jobs.find((j) => j.id === vRes.job.id);
          if (found) {
            settledJob = found;
            if (found.status === 'succeeded' || found.status === 'failed') break;
          }
        }
        if (settledJob.status === 'succeeded' && settledJob.outputAssetId) {
          const refreshed = await api.listAssets(projectId, { limit: 30 });
          const vidAsset = refreshed.assets.find((a) => a.id === settledJob.outputAssetId);
          if (vidAsset) {
            producedAssets.push(vidAsset);
            latestVideoAssetId = vidAsset.id;
            onAssetCreated?.(vidAsset);
          }
          onLog?.(`Video motion render complete (${settledJob.model || 'motion'}).`);
        } else {
          onLog?.(`Video step finished with status ${settledJob.status}.`);
        }
      } else if (node.kind === 'generate_voiceover') {
        const script =
          directorOutput?.logline || `${bible.brandKit.brandName}: ${concept}`.slice(0, 320);
        const voRes = await api.generateAiVoiceover({
          projectId,
          script,
          model: 'gemini-3.8-flash-lite-tts',
          voiceName: String(node.config.voiceName || 'Kore') as
            | 'Kore'
            | 'Puck'
            | 'Charon'
            | 'Fenrir'
            | 'Zephyr',
          style: String(node.config.style || 'Confident studio narrator'),
        });
        producedAssets.push(voRes.asset);
        onAssetCreated?.(voRes.asset);
        onLog?.(`Voiceover WAV synthesized (${voRes.asset.originalFilename}).`);
      } else if (node.kind === 'generate_music') {
        const mood =
          String(node.config.mood || '').trim() ||
          directorOutput?.scenes[0]?.audioRequirements ||
          'Uplifting modern cinema synthesizer bed';
        const musRes = await api.generateAiMusic({
          projectId,
          prompt: mood,
          model: 'free-hydrogen-synth',
        });
        producedAssets.push(musRes.asset);
        onAssetCreated?.(musRes.asset);
        onLog?.(`Music score WAV synthesized (${musRes.asset.originalFilename}).`);
      } else if (node.kind === 'ffmpeg_enhance') {
        if (latestVideoAssetId) {
          const enhRes = await api.enhanceAsset(latestVideoAssetId, 'upscale-sharpen');
          producedAssets.push(enhRes.asset);
          latestVideoAssetId = enhRes.asset.id;
          onAssetCreated?.(enhRes.asset);
          onLog?.(`FFmpeg upscale/sharpen complete (${enhRes.asset.originalFilename}).`);
        } else {
          onLog?.('FFmpeg Enhance skipped (no upstream video clip produced).');
        }
      } else if (node.kind === 'assemble_timeline') {
        const projRes = await api.getProject(projectId);
        let timeline = projRes.project.timelineJson;
        const visualAssets = producedAssets.filter(
          (a) => a.mimeType.startsWith('video/') || a.mimeType.startsWith('image/'),
        );
        const audioAssets = producedAssets.filter((a) => a.mimeType.startsWith('audio/'));

        const transitionType = (String(
          node.config.transitionType || bible.systemRules?.defaultTransitionType || 'crossfade',
        ) as ClipTransitionType);
        const transitionFrames = Number(node.config.transitionFrames || 12);
        const duckMusic =
          node.config.duckMusicUnderVoice !== undefined
            ? node.config.duckMusicUnderVoice !== false
            : Boolean(bible.systemRules?.autoEnableVoDucking ?? true);

        const shotInputs =
          directorOutput && visualAssets.length > 0
            ? directorOutput.scenes.map((sc, idx) => ({
                title: sc.title,
                durationSeconds: sc.durationSeconds,
                assetId: visualAssets[idx % visualAssets.length]?.id ?? null,
                motionPreset: sc.motionPreset,
                lowerThirdText: sc.lowerThirdText,
                transitionType,
                transitionFrames,
              }))
            : visualAssets.map((a) => ({
                title: a.originalFilename,
                durationSeconds: a.durationSeconds ?? 4,
                assetId: a.id,
                transitionType,
                transitionFrames,
              }));

        timeline = assembleShotPlanToTimeline(timeline, shotInputs, {
          duckMusicUnderVoice: duckMusic,
        });

        // Apply Brand Kit Title Styling + Preferred Global LUT automatically if enabled
        const lowerStyle = resolveBrandTitleStyle('lower-third', bible);
        const preferredLut = bible.systemRules?.preferredLutId
          ? COLOR_LUT_PRESETS.find((l) => l.id === bible.systemRules?.preferredLutId)
          : null;

        timeline = {
          ...timeline,
          tracks: timeline.tracks.map((tr) => ({
            ...tr,
            clips: tr.clips.map((c) => {
              if (c.kind === 'title' && c.title && bible.systemRules?.autoApplyBrandToTitles) {
                return {
                  ...c,
                  title: {
                    ...c.title,
                    colorHex: lowerStyle.colorHex,
                    backgroundHex: lowerStyle.backgroundHex,
                  },
                };
              }
              if (c.kind === 'media' && tr.type !== 'audio' && preferredLut) {
                return {
                  ...c,
                  colorGrade: preferredLut.colorGrade,
                  blurAmount: preferredLut.blurAmount ?? c.blurAmount,
                };
              }
              return c;
            }),
          })),
        };

        if (audioAssets.length > 0) {
          const fps = timeline.sequence.frameRate || 30;
          const unlockedAudioTracks = timeline.tracks.filter((t) => t.type === 'audio' && !t.locked);
          const voiceTrack = unlockedAudioTracks[0];
          let musicTrack = unlockedAudioTracks[1];

          const buildAudioClip = (a: MediaAssetRecord, startFrame: number, isVoice: boolean) => {
            const durF = Math.max(45, Math.round((a.durationSeconds || 8) * fps));
            return {
              clip: {
                id: createId('clip'),
                name: a.originalFilename,
                kind: 'media' as const,
                assetId: a.id,
                startFrame,
                sourceInFrame: 0,
                sourceOutFrame: durF - 1,
                speed: 1,
                volume: isVoice ? 1 : 0.72,
                fadeInFrames: 8,
                fadeOutFrames: 12,
                blurAmount: 0,
                transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
                colorGrade: { brightness: 0, contrast: 1, saturation: 1 },
                chromaKey: { enabled: false, colorHex: '#00FF00', similarity: 0.15, blend: 0.05 },
                keyframes: [],
              },
              durF,
            };
          };

          const voiceAssets = audioAssets.filter((a) =>
            /voice|voiceover|dialogue|narration|speech|tts/i.test(a.originalFilename),
          );
          const musicAssets = audioAssets.filter(
            (a) => !/voice|voiceover|dialogue|narration|speech|tts/i.test(a.originalFilename),
          );

          if (musicAssets.length > 0 && !musicTrack) {
            musicTrack = {
              id: createId('track'),
              name: 'Audio 2 · Music Bed',
              type: 'audio',
              order: timeline.tracks.length,
              muted: false,
              locked: false,
              visible: true,
              clips: [],
            };
            timeline = {
              ...timeline,
              tracks: [...timeline.tracks, musicTrack],
            };
          }

          if (voiceTrack && voiceAssets.length > 0) {
            let vCursor = voiceTrack.clips.reduce(
              (max, c) => Math.max(max, c.startFrame + (c.sourceOutFrame - c.sourceInFrame + 1)),
              0,
            );
            const voiceClipsToAdd = voiceAssets.map((a) => {
              const built = buildAudioClip(a, vCursor, true);
              vCursor += built.durF;
              return built.clip;
            });
            timeline = {
              ...timeline,
              tracks: timeline.tracks.map((t) =>
                t.id === voiceTrack.id ? { ...t, clips: [...t.clips, ...voiceClipsToAdd] } : t,
              ),
            };
          }

          const targetMusicTrack = musicTrack ?? voiceTrack;
          if (targetMusicTrack && musicAssets.length > 0) {
            let mCursor = targetMusicTrack.clips.reduce(
              (max, c) => Math.max(max, c.startFrame + (c.sourceOutFrame - c.sourceInFrame + 1)),
              0,
            );
            const musicClipsToAdd = musicAssets.map((a) => {
              const built = buildAudioClip(a, mCursor, false);
              mCursor += built.durF;
              return built.clip;
            });
            timeline = {
              ...timeline,
              tracks: timeline.tracks.map((t) =>
                t.id === targetMusicTrack.id ? { ...t, clips: [...t.clips, ...musicClipsToAdd] } : t,
              ),
            };
          }
        }

        if (directorOutput?.operations && directorOutput.operations.length > 0 && visualAssets.length === 0) {
          timeline = applyAiEditOperations(timeline, directorOutput.operations);
        }

        const savedProj = await api.updateProject(projectId, { timelineJson: timeline });
        currentProject = savedProj.project;
        onLog?.(
          `Assembled master timeline in "${savedProj.project.name}" (${transitionType}${preferredLut ? ` · Look: ${preferredLut.name}` : ''}).`,
        );
      }

      onNodeState?.(node.id, 'done');
    } catch (stepErr) {
      onNodeState?.(node.id, 'error');
      throw stepErr;
    }
  }

  if (!currentProject) {
    currentProject = (await api.getProject(projectId)).project;
  }

  return {
    projectId,
    project: currentProject,
    directorPlan: directorOutput,
    producedAssets,
  };
}
