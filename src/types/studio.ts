export type AspectRatioPreset = '16:9' | '9:16' | '1:1' | '4:3' | '21:9' | 'custom';
export type ProjectStatus = 'active' | 'archived' | 'deleted';

export type TrackType = 'video' | 'overlay' | 'audio';

export type AssetType =
  | 'source_video'
  | 'source_audio'
  | 'image'
  | 'generated_video'
  | 'vfx_overlay'
  | 'proxy'
  | 'render'
  | 'project_asset'
  | 'thumbnail';

export type JobType =
  | 'probe_media'
  | 'create_thumbnail'
  | 'create_proxy'
  | 'ffmpeg_export'
  | 'opencv_track'
  | 'blender_render'
  | 'composite_layers'
  | 'ai_video_generation'
  | 'ai_image_generation'
  | 'ai_voiceover_generation'
  | 'ai_music_generation'
  | 'ai_transcription'
  | 'ai_actor_motion_transfer';

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface ClipTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
}

export interface ColorWheelValue {
  r: number; // -1 to +1
  g: number; // -1 to +1
  b: number; // -1 to +1
  y: number; // -1 to +1 master luma
}

export interface ColorCurvePoint {
  x: number; // 0 to 1
  y: number; // 0 to 1
}

export type ColorCurveChannel = 'master' | 'r' | 'g' | 'b';

export interface ColorCurvesConfig {
  master: ColorCurvePoint[];
  r: ColorCurvePoint[];
  g: ColorCurvePoint[];
  b: ColorCurvePoint[];
}

export interface ClipColorGrade {
  brightness: number; // -0.5 to 0.5
  contrast: number;   // 0.5 to 2.0
  saturation: number; // 0 to 2.0
  temperature?: number; // -100 to +100
  tint?: number;        // -100 to +100
  lift?: ColorWheelValue;
  gamma?: ColorWheelValue;
  gain?: ColorWheelValue;
  curves?: ColorCurvesConfig;
  lutId?: string | null;
  lutIntensity?: number; // 0 to 1
}

export interface ChromaKeyConfig {
  enabled: boolean;
  colorHex: string;
  similarity: number; // 0.01 to 0.5
  blend: number;      // 0.0 to 0.5
}

export interface TitleStyle {
  text: string;
  fontSize: number;
  colorHex: string;
  backgroundHex: string;
  stylePreset: 'cinematic-clean' | 'lower-third' | 'bold-center';
}

export type KeyframeProperty = 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'opacity';

export interface ClipKeyframe {
  id: string;
  frame: number; // local frame relative to clip startFrame (0 .. durationFrames - 1)
  property: KeyframeProperty;
  value: number;
}

export type MotionPresetId =
  | 'ken-burns-in'
  | 'ken-burns-out'
  | 'pan-left'
  | 'slide-up-fade'
  | 'spin-reveal'
  | 'whip-zoom'
  | 'float-breathe'
  | 'glitch-shake';

export type ClipTransitionType =
  | 'cut'
  | 'crossfade'
  | 'dissolve'
  | 'wipeleft'
  | 'wiperight'
  | 'slideup'
  | 'zoomin';

export interface ClipTransitionConfig {
  type: ClipTransitionType;
  durationFrames: number;
}

export interface TimelineClip {
  id: string;
  name: string;
  kind: 'media' | 'title' | 'vfx_preset';
  assetId: string | null;
  startFrame: number;
  sourceInFrame: number;
  sourceOutFrame: number;
  speed: number;
  volume: number;
  fadeInFrames: number;
  fadeOutFrames: number;
  blurAmount: number;
  transitionIn?: ClipTransitionConfig;
  transform: ClipTransform;
  colorGrade: ClipColorGrade;
  chromaKey: ChromaKeyConfig;
  title?: TitleStyle;
  vfxPresetId?: string;
  keyframes: ClipKeyframe[];
}

export interface TimelineTrack {
  id: string;
  name: string;
  type: TrackType;
  order: number;
  muted: boolean;
  locked: boolean;
  visible: boolean;
  clips: TimelineClip[];
}

export interface TimelineMarker {
  id: string;
  frame: number;
  label: string;
  author?: string;
  colorHex?: string;
}

export interface TimelineDocument {
  schemaVersion: number;
  sequence: {
    width: number;
    height: number;
    frameRate: number;
    background: string;
    duckMusicUnderVoice?: boolean;
  };
  tracks: TimelineTrack[];
  markers?: TimelineMarker[];
  playheadFrame: number;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  avatarPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  width: number;
  height: number;
  frameRate: number;
  aspectRatio: AspectRatioPreset;
  timelineSchemaVersion: number;
  timelineJson: TimelineDocument;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectVersionRecord {
  id: string;
  projectId: string;
  versionNumber: number;
  label: string;
  timelineSchemaVersion: number;
  timelineSnapshot: TimelineDocument;
  createdAt: string;
}

export interface MediaAssetRecord {
  id: string;
  ownerId: string;
  projectId: string | null;
  assetType: AssetType;
  bucketId: 'source-media' | 'project-files' | 'proxy-media' | 'renders';
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  processingStatus: 'uploaded' | 'processing' | 'ready' | 'failed';
  thumbnailUrl: string | null;
  mediaUrl: string | null;
  proxyUrl: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export type ActorMotionTransferMode = 'replace-target-actor' | 'transfer-reference-performance';

export interface ActorMotionTransferCapabilities {
  configured: boolean;
  ready: boolean;
  busy: boolean;
  reason: string | null;
  repoReady: boolean;
  checkpointReady: boolean;
  preprocessCheckpointsReady: boolean;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  pythonAvailable: boolean;
  pythonVersion: string | null;
  requiredModulesReady: boolean;
  missingPythonModules: string[];
  cudaAvailable: boolean;
  cudaDeviceName: string | null;
  cudaMemoryGb: number | null;
  maxClipDurationSeconds: number;
  supportedSizes: string[];
}

export interface RenderJobRecord {
  id: string;
  ownerId: string;
  projectId: string | null;
  inputAssetId: string | null;
  outputAssetId: string | null;
  jobType: JobType;
  status: JobStatus;
  progress: number;
  attempts: number;
  provider: string | null;
  model: string | null;
  providerJobId: string | null;
  requestConfig: Record<string, unknown>;
  resultMetadata: Record<string, unknown>;
  errorCode: string | null;
  errorMessage: string | null;
  estimatedCostUsd: number | null;
  actualCostUsd: number | null;
  outputUrl: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export type AiEditOperation =
  | {
      type: 'add_title';
      text: string;
      startFrame: number;
      durationFrames: number;
      stylePreset: 'cinematic-clean' | 'lower-third' | 'bold-center';
    }
  | {
      type: 'set_clip_transform';
      clipId: string;
      transform: Partial<ClipTransform>;
    }
  | {
      type: 'set_clip_color';
      clipId: string;
      colorGrade: Partial<ClipColorGrade>;
    }
  | {
      type: 'set_clip_fades';
      clipId: string;
      fadeInFrames: number;
      fadeOutFrames: number;
    }
  | {
      type: 'apply_motion_preset';
      clipId: string;
      presetId: MotionPresetId;
    }
  | {
      type: 'trim_clip';
      clipId: string;
      sourceInFrame: number;
      sourceOutFrame: number;
    }
  | {
      type: 'split_clip';
      clipId: string;
      frame: number;
    };

export interface AiEditPlanResponse {
  schemaVersion: 1;
  summary: string;
  operations: AiEditOperation[];
  warnings: string[];
  provider: string;
  model: string;
}

export interface AiStoryboardScene {
  sceneNumber: number;
  title: string;
  durationSeconds: number;
  visualDirection: string;
  lowerThirdText: string;
  colorMood: string;
  motionPreset: MotionPresetId;
}

export interface AiStoryboardResponse {
  conceptTitle: string;
  logline: string;
  scenes: AiStoryboardScene[];
  operations: AiEditOperation[];
  provider: string;
  model: string;
}

export interface AiCaptionSegment {
  index: number;
  startFrame: number;
  durationFrames: number;
  text: string;
}

export interface AiCaptionsResponse {
  summary: string;
  segments: AiCaptionSegment[];
  srtContent: string;
  operations: AiEditOperation[];
  provider: string;
  model: string;
}

export type RenderWorkerMode = 'disabled' | 'local-windows' | 'cloud-linux';
export type WorkerPlatform = 'none' | 'windows' | 'linux';

export interface WorkerConfigPublic {
  mode: RenderWorkerMode;
  workerUrl: string | null;
  workerName: string;
  ffmpegPathConfigured: boolean;
  ffprobePathConfigured: boolean;
}

export interface DeepMediaAnalysisSummary {
  probe: {
    durationSeconds: number | null;
    width: number | null;
    height: number | null;
    frameRate: number | null;
    hasAudio: boolean;
    hasVideo: boolean;
    formatName: string;
    videoCodec?: string | null;
    pixelFormat?: string | null;
    bitRateKbps?: number | null;
    frameCount?: number | null;
    aspectRatio?: string | null;
    colorSpace?: string | null;
    rotationDegrees?: number;
    audioCodec?: string | null;
    audioSampleRate?: number | null;
    audioChannels?: number | null;
  };
  keyframesSeconds: number[];
  sceneCutsSeconds: number[];
  waveformPeaks: number[];
  meanVolumeDb: number | null;
  peakVolumeDb: number | null;
}

export interface WorkerCapabilityReport {
  mode: RenderWorkerMode;
  platform: WorkerPlatform;
  reachable: boolean;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  videoProcessingEnabled: boolean;
  ffmpegFilters: string[];
  videoEncoders?: string[];
  blenderAvailable: boolean;
  opencvAvailable: boolean;
  workerId: string | null;
  message: string;
  checkedAt: string;
}

export interface CapabilitiesStatus {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  videoProcessingEnabled: boolean;
  ffmpegFilters: string[];
  pythonAvailable: boolean;
  opencvAvailable: boolean;
  blenderAvailable: boolean;
  geminiConfigured: boolean;
  openrouterConfigured: boolean;
  cloudSqlConfigured: boolean;
  firebaseAuthConfigured: boolean;
  maxUploadBytes: number;
  workerConfig: WorkerConfigPublic;
  workerReport: WorkerCapabilityReport;
}

export type PoseMovementGuidance =
  | 'natural'
  | 'locked-pose'
  | 'dynamic-action'
  | 'subtle-talking'
  | 'dance-performance';

export type CameraMovementStyle =
  | 'locked-tripod'
  | 'slow-push-in'
  | 'orbit-portrait'
  | 'steadicam-follow'
  | 'handheld-doc'
  | 'crane-reveal';

export type VisualStylePreset =
  | 'photorealistic-cinema'
  | 'commercial-studio'
  | 'documentary-natural'
  | 'anime-cel'
  | 'cgi-unreal'
  | 'editorial-film';

export interface ReferencePreservationControls {
  identityPreservation: number; // 0-100
  referenceImageStrength: number; // 0-100
  referenceVideoInfluence: number; // 0-100
  poseMovementGuidance: PoseMovementGuidance;
  cameraMovement: CameraMovementStyle;
  clothingConsistency: boolean;
  backgroundConsistency: boolean;
  expressionEmotion: string;
  sceneContinuity: boolean;
  visualStyle: VisualStylePreset;
  rightsConfirmed: boolean;
  referenceAssetIds: string[];
}

export type AdCampaignCategory =
  | 'product'
  | 'fashion'
  | 'automotive'
  | 'real_estate'
  | 'food'
  | 'technology'
  | 'service'
  | 'brand'
  | 'social';

export interface CommercialAdBrief {
  enabled: boolean;
  campaignCategory: AdCampaignCategory;
  brandName: string;
  productName: string;
  targetAudience: string;
  callToAction: string;
  preserveProductLogo: boolean;
  keySellingPoints: string;
}

export interface AiDirectedScene {
  sceneNumber: number;
  title: string;
  durationSeconds: number;
  sceneObjective: string;
  mainSubject: string;
  subjectAppearance: string;
  environment: string;
  subjectAction: string;
  cameraFraming: string;
  cameraMovement: string;
  lighting: string;
  composition: string;
  atmosphere: string;
  motionContinuity: string;
  audioRequirements: string;
  transitionToNext: string;
  generationPrompt: string;
  lowerThirdText: string;
  motionPreset: MotionPresetId;
}

export interface AiDirectorResponse {
  conceptTitle: string;
  logline: string;
  improvedPrompt: string;
  referenceAnalysis: string;
  modelLimitationsNotice: string;
  missingAssets: string[];
  postProductionNotes: string[];
  recommendedModels: Array<{
    task: string;
    modelId: string;
    rationale: string;
  }>;
  scenes: AiDirectedScene[];
  operations: AiEditOperation[];
  provider: string;
  model: string;
}

export type AiTaskModality =
  | 'director_plan'
  | 'image_generation'
  | 'video_generation'
  | 'voiceover_tts'
  | 'music_generation'
  | 'audio_transcription';

export interface AiProviderModelInfo {
  id: string;
  provider: 'gemini' | 'openrouter' | 'local-webgl';
  name: string;
  modality: AiTaskModality;
  tier: 'free-ready' | 'cloud-ready' | 'browser-gpu';
  available: boolean;
  availabilityReason: string;
  supportsReferenceImages: boolean;
  supportsReferenceVideo: boolean;
  description: string;
}

export interface AuditLogRecord {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  status: string;
  details: Record<string, unknown>;
  createdAt: string;
}

