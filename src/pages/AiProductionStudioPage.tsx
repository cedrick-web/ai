import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  AudioLines,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Copy,
  Download,
  FileAudio,
  Film,
  GitBranch,
  Image as ImageIcon,
  Layers,
  Mic,
  Music,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Upload,
  UserCheck,
  Video,
  Wand2,
} from 'lucide-react';
import { StudioShell } from '../components/StudioShell';
import { api } from '../lib/api';
import { buildStudioRouteUrl, resolveActiveProjectId } from '../lib/studioNavigation';
import {
  appendAssetClipToTimeline,
  applyAiEditOperations,
  assembleShotPlanToTimeline,
} from '../lib/timeline';
import {
  DEFAULT_PRODUCTION_BIBLE,
  buildContinuityConstraintBlock,
  normalizeProductionBible,
  type ProductionBible,
} from '../lib/workflows';
import { useStudioContextStore } from '../stores/studioContextStore';
import type {
  AdCampaignCategory,
  AiCaptionsResponse,
  AiDirectorResponse,
  AiProviderModelInfo,
  CameraMovementStyle,
  CommercialAdBrief,
  MediaAssetRecord,
  PoseMovementGuidance,
  ProjectRecord,
  ReferencePreservationControls,
  RenderJobRecord,
  VisualStylePreset,
} from '../types/studio';

type StudioTab = 'director' | 'lab';
type LabSubTab = 'voiceover' | 'transcribe' | 'image' | 'video' | 'music';

const DEFAULT_PRESERVATION: ReferencePreservationControls = {
  identityPreservation: 92,
  referenceImageStrength: 88,
  referenceVideoInfluence: 70,
  poseMovementGuidance: 'natural',
  cameraMovement: 'slow-push-in',
  clothingConsistency: true,
  backgroundConsistency: true,
  expressionEmotion: 'Natural, confident, expressive eye contact',
  sceneContinuity: true,
  visualStyle: 'photorealistic-cinema',
  rightsConfirmed: false,
  referenceAssetIds: [],
};

const DEFAULT_AD_BRIEF: CommercialAdBrief = {
  enabled: false,
  campaignCategory: 'product',
  brandName: '',
  productName: '',
  targetAudience: '',
  callToAction: '',
  preserveProductLogo: true,
  keySellingPoints: '',
};

const DIRECTOR_QUICK_PRESETS: Array<{
  id: string;
  label: string;
  productionType: 'commercial' | 'human-realism' | 'cgi-vfx';
  aspectRatio: '16:9' | '9:16' | '1:1';
  durationSeconds: number;
  concept: string;
  adBrief: CommercialAdBrief;
}> = [
  {
    id: 'product-ad',
    label: 'Commercial Product Ad',
    productionType: 'commercial',
    aspectRatio: '16:9',
    durationSeconds: 15,
    concept:
      'Sleek luxury hardware reveal in warm golden-hour rim lighting: slow macro push-in over brushed titanium edges, crisp specular reflections, dynamic studio sweep, and clean headline call-to-action.',
    adBrief: {
      enabled: true,
      campaignCategory: 'technology',
      brandName: 'Atelier Sol',
      productName: 'Titanium Studio Pro',
      targetAudience: 'Creators & filmmakers',
      callToAction: 'Pre-order the Studio Edition',
      preserveProductLogo: true,
      keySellingPoints: 'Machined aerospace alloy, whisper-quiet drive, 4K HDR capture',
    },
  },
  {
    id: 'human-cinema',
    label: 'Human Cinema Film',
    productionType: 'human-realism',
    aspectRatio: '16:9',
    durationSeconds: 20,
    concept:
      'Intimate photorealistic dramatic portrait of a lead artist walking through a rain-slicked twilight courtyard into a warm lamp-lit atelier, preserving natural skin texture, wardrobe continuity, and steady eye contact.',
    adBrief: DEFAULT_AD_BRIEF,
  },
  {
    id: 'vfx-launch',
    label: '3D & VFX Launch',
    productionType: 'cgi-vfx',
    aspectRatio: '16:9',
    durationSeconds: 15,
    concept:
      'High-impact sci-fi broadcast ident with volumetric cyan and amber rim light, orbital camera reveal around a metallic kinetic core, holographic HUD telemetry overlays, and thunderous cinematic riser.',
    adBrief: {
      enabled: true,
      campaignCategory: 'brand',
      brandName: 'Nova Core',
      productName: 'Spatial Engine 4',
      targetAudience: 'Digital studios & VFX supervisors',
      callToAction: 'Start creating for free',
      preserveProductLogo: true,
      keySellingPoints: 'GPU particles, real-time ray-styled PBR, instant MP4 mastering',
    },
  },
];

export function AiProductionStudioPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const urlProjectId = searchParams.get('projectId') || '';
  const {
    activeProjectId: storedProjectId,
    setActiveProjectId,
    syncProjects,
  } = useStudioContextStore();

  const [tab, setTab] = useState<StudioTab>('director');
  const [labTab, setLabTab] = useState<LabSubTab>('voiceover');

  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(urlProjectId || storedProjectId);
  const [assets, setAssets] = useState<MediaAssetRecord[]>([]);
  const [providers, setProviders] = useState<AiProviderModelInfo[]>([]);
  const [showProviders, setShowProviders] = useState(false);

  // Director Form State
  const [concept, setConcept] = useState('');
  const [productionType, setProductionType] = useState<
    | 'commercial'
    | 'human-realism'
    | 'music-video'
    | 'short-film'
    | 'cgi-vfx'
    | 'anime'
    | 'social-media'
    | 'documentary'
    | 'corporate'
  >('commercial');
  const [durationSeconds, setDurationSeconds] = useState(15);
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16' | '1:1' | '4:3' | '21:9'>('16:9');
  const [directorModel, setDirectorModel] = useState<'gemini-4-hydrogen' | 'gemini-3.5-flash-lite'>(
    'gemini-4-hydrogen',
  );
  const [preservation, setPreservation] = useState<ReferencePreservationControls>(DEFAULT_PRESERVATION);
  const [adBrief, setAdBrief] = useState<CommercialAdBrief>(DEFAULT_AD_BRIEF);

  // Director Results
  const [bible, setBible] = useState<ProductionBible>(DEFAULT_PRODUCTION_BIBLE);
  const [selectedBibleCharId, setSelectedBibleCharId] = useState<string>('');
  const [directorLoading, setDirectorLoading] = useState(false);
  const [directorError, setDirectorError] = useState<string | null>(null);
  const [directorPlan, setDirectorPlan] = useState<AiDirectorResponse | null>(null);
  const [expandedScenes, setExpandedScenes] = useState<Record<number, boolean>>({ 1: true });
  const [shotBusy, setShotBusy] = useState<Record<number, string>>({});
  const [shotGeneratedAssets, setShotGeneratedAssets] = useState<Record<number, MediaAssetRecord>>({});
  const [applySuccess, setApplySuccess] = useState<string | null>(null);
  const [copiedPromptIdx, setCopiedPromptIdx] = useState<number | null>(null);

  // Upload Reference Inline
  const refUploadInput = useRef<HTMLInputElement | null>(null);
  const [uploadingRef, setUploadingRef] = useState(false);

  // Lab: Voiceover TTS
  const [voScript, setVoScript] = useState('');
  const [voModel, setVoModel] = useState<'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts'>(
    'gemini-3.8-flash-lite-tts',
  );
  const [voVoice, setVoVoice] = useState<'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'>('Kore');
  const [voStyle, setVoStyle] = useState('Confident, warm, natural studio narrator');
  const [voLoading, setVoLoading] = useState(false);
  const [voResult, setVoResult] = useState<MediaAssetRecord | null>(null);

  // Lab: Transcribe Audio/Video
  const [transcribeAssetId, setTranscribeAssetId] = useState('');
  const [transcribeLoading, setTranscribeLoading] = useState(false);
  const [transcribeResult, setTranscribeResult] = useState<
    (AiCaptionsResponse & { transcript: string }) | null
  >(null);

  // Lab: Reference Image
  const [imgPrompt, setImgPrompt] = useState('');
  const [imgModel, setImgModel] = useState<
    'free-hydrogen-still' | 'gemini-3.1-flash-lite-image' | 'gemini-nano-banana-3'
  >('free-hydrogen-still');
  const [imgAspect, setImgAspect] = useState<'16:9' | '9:16' | '1:1' | '4:3' | '3:4'>('16:9');
  const [imgSize, setImgSize] = useState<'1K' | '2K'>('1K');
  const [imgLoading, setImgLoading] = useState(false);
  const [imgResult, setImgResult] = useState<MediaAssetRecord | null>(null);

  // Lab: Omni Video
  const [vidMode, setVidMode] = useState<'text-to-video' | 'image-to-video' | 'video-to-video' | 'video-extension'>(
    'text-to-video',
  );
  const [vidModel, setVidModel] = useState<'free-hydrogen-motion' | 'gemini-omni-1.2-flash'>(
    'free-hydrogen-motion',
  );
  const [vidPrompt, setVidPrompt] = useState('');
  const [vidAspect, setVidAspect] = useState<'16:9' | '9:16'>('16:9');
  const [vidDuration, setVidDuration] = useState(8);
  const [vidResolution, setVidResolution] = useState<'360p' | '720p' | '1080p'>('720p');
  const [vidSourceAssetId, setVidSourceAssetId] = useState('');
  const [vidLoading, setVidLoading] = useState(false);
  const [vidJob, setVidJob] = useState<RenderJobRecord | null>(null);

  // Lab: Music Score
  const [musicPrompt, setMusicPrompt] = useState('');
  const [musicModel, setMusicModel] = useState<
    'free-hydrogen-synth' | 'lyria-3-clip-preview' | 'lyria-3-pro-preview'
  >('free-hydrogen-synth');
  const [musicRefId, setMusicRefId] = useState('');
  const [musicLoading, setMusicLoading] = useState(false);
  const [musicResult, setMusicResult] = useState<{ asset: MediaAssetRecord; lyrics: string } | null>(null);

  const [autoProduceLoading, setAutoProduceLoading] = useState(false);
  const [labError, setLabError] = useState<string | null>(null);
  const [labNotice, setLabNotice] = useState<string | null>(null);

  const loadWorkspaceData = async () => {
    try {
      const [projRes, assetRes, provRes, bibleRes] = await Promise.all([
        api.listProjects('active'),
        api.listAssets(undefined, { limit: 60 }),
        api.getAiProviders(),
        api.getBible().catch(() => ({ bible: DEFAULT_PRODUCTION_BIBLE })),
      ]);
      setProjects(projRes.projects);
      const resolved = syncProjects(projRes.projects, urlProjectId || storedProjectId);
      if (resolved) {
        setSelectedProjectId(resolved);
      }
      setAssets(assetRes.assets);
      setProviders(provRes.models);
      const normBible = normalizeProductionBible(bibleRes.bible);
      setBible(normBible);
      const preferredCharId =
        normBible.systemRules?.activeCharacterId ?? normBible.characters[0]?.id ?? '';
      if (!selectedBibleCharId && preferredCharId) {
        setSelectedBibleCharId(preferredCharId);
      }
      if (normBible.systemRules?.autoApplyToAi && normBible.brandKit.brandName) {
        setAdBrief((prev) =>
          prev.brandName
            ? prev
            : {
                ...prev,
                brandName: normBible.brandKit.brandName,
                callToAction: prev.callToAction || normBible.brandKit.defaultCta,
                keySellingPoints: prev.keySellingPoints || normBible.brandKit.tagline,
              },
        );
      }
    } catch {
      // handled per action
    }
  };

  const handleToggleAutoBibleLock = async (enabled: boolean) => {
    const next = normalizeProductionBible({
      ...bible,
      systemRules: {
        ...(bible.systemRules ?? {}),
        autoApplyToAi: enabled,
      } as ProductionBible['systemRules'],
    });
    setBible(next);
    try {
      const saved = await api.saveBible(next);
      setBible(normalizeProductionBible(saved.bible));
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    void loadWorkspaceData();
  }, []);

  useEffect(() => {
    if (!urlProjectId || projects.length === 0) return;
    const valid = resolveActiveProjectId(urlProjectId, selectedProjectId, projects);
    if (valid && valid !== selectedProjectId) {
      setSelectedProjectId(valid);
    }
  }, [urlProjectId, projects]);

  const handleSelectProject = (nextId: string) => {
    setSelectedProjectId(nextId);
    setActiveProjectId(nextId);
    const nextParams = new URLSearchParams(searchParams);
    if (nextId) nextParams.set('projectId', nextId);
    else nextParams.delete('projectId');
    setSearchParams(nextParams, { replace: true });
  };

  // Poll Omni video job if active
  useEffect(() => {
    if (!vidJob || (vidJob.status !== 'queued' && vidJob.status !== 'running')) return;
    const id = setInterval(() => {
      void api
        .listJobs({ limit: 20 })
        .then((res) => {
          const match = res.jobs.find((j) => j.id === vidJob.id);
          if (match) {
            setVidJob(match);
            if (match.status === 'succeeded') {
              void loadWorkspaceData();
            }
          }
        })
        .catch(() => {});
    }, 2000);
    return () => clearInterval(id);
  }, [vidJob]);

  const referenceCandidateAssets = useMemo(
    () =>
      assets.filter(
        (a) => a.mimeType.startsWith('image/') || a.mimeType.startsWith('video/'),
      ),
    [assets],
  );

  const audioVideoAssets = useMemo(
    () =>
      assets.filter(
        (a) => a.mimeType.startsWith('audio/') || a.mimeType.startsWith('video/'),
      ),
    [assets],
  );

  const videoAssets = useMemo(
    () => assets.filter((a) => a.mimeType.startsWith('video/')),
    [assets],
  );

  const toggleReferenceAsset = (assetId: string) => {
    setPreservation((prev) => {
      const exists = prev.referenceAssetIds.includes(assetId);
      const next = exists
        ? prev.referenceAssetIds.filter((id) => id !== assetId)
        : prev.referenceAssetIds.length >= 6
          ? prev.referenceAssetIds
          : [...prev.referenceAssetIds, assetId];
      return { ...prev, referenceAssetIds: next };
    });
  };

  const handleUploadReference = async (file: File | undefined) => {
    if (!file) return;
    setUploadingRef(true);
    setDirectorError(null);
    setLabError(null);
    try {
      const res = await api.uploadAsset(file, selectedProjectId || null);
      setAssets((prev) => [res.asset, ...prev]);
      setPreservation((prev) => ({
        ...prev,
        referenceAssetIds: prev.referenceAssetIds.slice(0, 5).concat(res.asset.id),
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reference upload failed';
      setDirectorError(msg);
      setLabError(msg);
    } finally {
      setUploadingRef(false);
    }
  };

  const handleRunDirector = async () => {
    if (!concept.trim()) return;
    setDirectorError(null);
    setApplySuccess(null);

    if (preservation.referenceAssetIds.length > 0 && !preservation.rightsConfirmed) {
      setDirectorError(
        'Please confirm you have rights and authorization before generating with uploaded reference images or videos.',
      );
      return;
    }

    setDirectorLoading(true);
    try {
      const targetProj = projects.find((p) => p.id === selectedProjectId);
      const res = await api.generateAiDirectorPlan({
        projectId: selectedProjectId || null,
        concept: concept.trim(),
        productionType,
        durationSeconds,
        aspectRatio,
        modelOverride: directorModel,
        preservation,
        adBrief,
        timelineJson: targetProj?.timelineJson,
      });
      setDirectorPlan(res.directorPlan);
      setExpandedScenes({ 1: true });
    } catch (err) {
      setDirectorError(err instanceof Error ? err.message : 'Director plan failed');
    } finally {
      setDirectorLoading(false);
    }
  };

  const handleApplyDirectorToProject = async () => {
    if (!directorPlan || !selectedProjectId) return;
    setDirectorError(null);
    setApplySuccess(null);
    try {
      const { project } = await api.getProject(selectedProjectId);
      const hasGeneratedVisuals = directorPlan.scenes.some(
        (sc) => Boolean(shotGeneratedAssets[sc.sceneNumber]),
      );
      const updatedTimeline = hasGeneratedVisuals
        ? assembleShotPlanToTimeline(
            project.timelineJson,
            directorPlan.scenes.map((sc) => ({
              title: sc.title,
              durationSeconds: sc.durationSeconds,
              assetId: shotGeneratedAssets[sc.sceneNumber]?.id ?? null,
              motionPreset: sc.motionPreset,
              lowerThirdText: sc.lowerThirdText,
              transitionType: 'crossfade',
              transitionFrames: 12,
            })),
            { duckMusicUnderVoice: true },
          )
        : applyAiEditOperations(project.timelineJson, directorPlan.operations);

      await api.updateProject(selectedProjectId, { timelineJson: updatedTimeline });
      setApplySuccess(
        hasGeneratedVisuals
          ? `Assembled ${Object.keys(shotGeneratedAssets).length} shot clips with Crossfade transitions & lower-thirds into "${project.name}".`
          : `Applied ${directorPlan.operations.length} scene titles & motion markers to "${project.name}".`,
      );
    } catch (err) {
      setDirectorError(err instanceof Error ? err.message : 'Failed to apply director plan to project');
    }
  };

  const handleInjectContinuityBible = () => {
    const block = buildContinuityConstraintBlock(bible, selectedBibleCharId || null, true);
    setConcept((prev) =>
      prev.includes(block.promptSuffix.trim())
        ? prev
        : `${prev.trim()}${prev.trim() ? '\n\n' : ''}${block.promptSuffix}`.trim(),
    );
    if (bible.brandKit.brandName) {
      setAdBrief((prev) => ({
        ...prev,
        enabled: true,
        brandName: prev.brandName || bible.brandKit.brandName,
        callToAction: prev.callToAction || bible.brandKit.defaultCta,
        keySellingPoints: prev.keySellingPoints || bible.brandKit.tagline,
      }));
    }
    if (block.referenceAssetIds.length > 0) {
      setPreservation((prev) => ({
        ...prev,
        referenceAssetIds: Array.from(
          new Set([...prev.referenceAssetIds, ...block.referenceAssetIds]),
        ).slice(0, 6),
      }));
    }
  };

  const handleGenerateShotStill = async (sceneNumber: number, prompt: string) => {
    setShotBusy((p) => ({ ...p, [sceneNumber]: 'still' }));
    setDirectorError(null);
    try {
      const res = await api.generateAiImage({
        projectId: selectedProjectId || null,
        prompt,
        model: 'free-hydrogen-still',
        aspectRatio: aspectRatio === '9:16' ? '9:16' : aspectRatio === '1:1' ? '1:1' : '16:9',
        imageSize: '1K',
        preservation,
      });
      setAssets((prev) => [res.asset, ...prev]);
      setShotGeneratedAssets((prev) => ({ ...prev, [sceneNumber]: res.asset }));
    } catch (err) {
      setDirectorError(err instanceof Error ? err.message : 'Failed to generate scene still');
    } finally {
      setShotBusy((p) => {
        const next = { ...p };
        delete next[sceneNumber];
        return next;
      });
    }
  };

  const handleGenerateShotVideo = async (
    sceneNumber: number,
    prompt: string,
    durationSec: number,
  ) => {
    setShotBusy((p) => ({ ...p, [sceneNumber]: 'video' }));
    setDirectorError(null);
    try {
      const res = await api.generateOmniVideo({
        projectId: selectedProjectId || null,
        mode: preservation.referenceAssetIds.length > 0 ? 'image-to-video' : 'text-to-video',
        model: 'free-hydrogen-motion',
        prompt,
        aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9',
        durationSeconds: Math.min(10, Math.max(3, Math.round(durationSec || 5))),
        resolution: '720p',
        preservation,
      });
      let job = res.job;
      for (let i = 0; i < 20 && job.status !== 'succeeded' && job.status !== 'failed'; i++) {
        await new Promise((r) => setTimeout(r, 850));
        const poll = await api.listJobs({ limit: 20 });
        const found = poll.jobs.find((j) => j.id === res.job.id);
        if (found) job = found;
      }
      if (job.outputAssetId) {
        const refreshed = await api.listAssets(undefined, { limit: 40 });
        setAssets(refreshed.assets);
        const match = refreshed.assets.find((a) => a.id === job.outputAssetId);
        if (match) {
          setShotGeneratedAssets((prev) => ({ ...prev, [sceneNumber]: match }));
        }
      }
    } catch (err) {
      setDirectorError(err instanceof Error ? err.message : 'Failed to render scene video');
    } finally {
      setShotBusy((p) => {
        const next = { ...p };
        delete next[sceneNumber];
        return next;
      });
    }
  };

  const handleApplyCaptionsToProject = async (operations: AiCaptionsResponse['operations']) => {
    if (!selectedProjectId) {
      setLabError('Select a target project at the top before pushing subtitles to a timeline.');
      return;
    }
    try {
      const { project } = await api.getProject(selectedProjectId);
      const updatedTimeline = applyAiEditOperations(project.timelineJson, operations);
      await api.updateProject(selectedProjectId, { timelineJson: updatedTimeline });
      setLabNotice(`Added ${operations.length} timed subtitle overlays to "${project.name}".`);
    } catch (err) {
      setLabError(err instanceof Error ? err.message : 'Failed to apply subtitles to project');
    }
  };

  const handleApplyDirectorPreset = (preset: (typeof DIRECTOR_QUICK_PRESETS)[number]) => {
    setConcept(preset.concept);
    setProductionType(preset.productionType);
    setAspectRatio(preset.aspectRatio);
    setDurationSeconds(preset.durationSeconds);
    setAdBrief(preset.adBrief);
    setDirectorError(null);
  };

  const handleAutoProducePackage = async () => {
    const activeConcept =
      concept.trim().length >= 3
        ? concept.trim()
        : DIRECTOR_QUICK_PRESETS[0].concept;
    if (!concept.trim()) {
      setConcept(activeConcept);
    }
    setDirectorError(null);
    setApplySuccess(null);

    if (preservation.referenceAssetIds.length > 0 && !preservation.rightsConfirmed) {
      setDirectorError(
        'Please confirm you have rights and authorization before generating with uploaded reference images or videos.',
      );
      return;
    }

    setAutoProduceLoading(true);
    try {
      // 1. Resolve or create target project
      let targetProjectId = selectedProjectId;
      let targetProject: ProjectRecord | null = projects.find((p) => p.id === targetProjectId) ?? null;
      if (!targetProject) {
        const resDims =
          aspectRatio === '9:16'
            ? { width: 1080, height: 1920 }
            : aspectRatio === '1:1'
              ? { width: 1080, height: 1080 }
              : { width: 1920, height: 1080 };
        const created = await api.createProject({
          name: `AI Studio Spot · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          width: resDims.width,
          height: resDims.height,
          frameRate: 30,
          aspectRatio,
        });
        targetProject = created.project;
        targetProjectId = created.project.id;
        setProjects((prev) => [created.project, ...prev]);
        setSelectedProjectId(created.project.id);
      }

      // 2. Run Director Plan
      const planRes = await api.generateAiDirectorPlan({
        projectId: targetProjectId,
        concept: activeConcept,
        productionType,
        durationSeconds,
        aspectRatio,
        modelOverride: directorModel,
        preservation,
        adBrief,
        timelineJson: targetProject.timelineJson,
      });
      setDirectorPlan(planRes.directorPlan);
      setExpandedScenes({ 1: true });

      const firstScene = planRes.directorPlan.scenes[0];
      const voLine =
        `${planRes.directorPlan.conceptTitle}. ${planRes.directorPlan.logline}`.slice(0, 320);
      const scorePrompt =
        firstScene?.audioRequirements ||
        `${productionType} cinematic score matching ${planRes.directorPlan.conceptTitle}`;
      const videoPrompt =
        firstScene?.generationPrompt || planRes.directorPlan.improvedPrompt || activeConcept;

      // 3. Generate free-ready Voiceover + Free Music Synth + Free Motion Video in parallel
      const [voOutcome, musicOutcome, vidOutcome] = await Promise.allSettled([
        api.generateAiVoiceover({
          projectId: targetProjectId,
          script: voLine,
          model: voModel,
          voiceName: voVoice,
          style: voStyle.trim() || 'Confident studio commercial narrator',
        }),
        api.generateAiMusic({
          projectId: targetProjectId,
          prompt: scorePrompt,
          model: 'free-hydrogen-synth',
        }),
        api.generateOmniVideo({
          projectId: targetProjectId,
          mode: preservation.referenceAssetIds.length > 0 ? 'image-to-video' : 'text-to-video',
          model: 'free-hydrogen-motion',
          prompt: videoPrompt,
          aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9',
          durationSeconds: Math.min(12, Math.max(4, firstScene?.durationSeconds ?? 6)),
          resolution: '720p',
          preservation,
        }),
      ]);

      // 4. Assemble Director titles + generated tracks onto the project timeline
      const { project: freshProj } = await api.getProject(targetProjectId);
      let timeline = applyAiEditOperations(freshProj.timelineJson, planRes.directorPlan.operations);
      const addedAssets: MediaAssetRecord[] = [];
      let queuedJob: RenderJobRecord | null = null;

      if (vidOutcome.status === 'fulfilled') {
        queuedJob = vidOutcome.value.job;
        setVidJob(queuedJob);
        if (queuedJob.outputAssetId) {
          const refreshedAssets = await api.listAssets(undefined, { limit: 60 });
          setAssets(refreshedAssets.assets);
          const vidAsset = refreshedAssets.assets.find((a) => a.id === queuedJob?.outputAssetId);
          if (vidAsset) {
            timeline = appendAssetClipToTimeline(timeline, vidAsset, 'video').timeline;
          }
        }
      }

      if (voOutcome.status === 'fulfilled') {
        addedAssets.push(voOutcome.value.asset);
        setVoResult(voOutcome.value.asset);
        timeline = appendAssetClipToTimeline(timeline, voOutcome.value.asset, 'audio').timeline;
      }

      if (musicOutcome.status === 'fulfilled') {
        addedAssets.push(musicOutcome.value.asset);
        setMusicResult({ asset: musicOutcome.value.asset, lyrics: musicOutcome.value.lyrics });
        timeline = appendAssetClipToTimeline(timeline, musicOutcome.value.asset, 'audio').timeline;
      }

      if (addedAssets.length > 0) {
        setAssets((prev) => [...addedAssets, ...prev]);
      }

      await api.updateProject(targetProjectId, { timelineJson: timeline });
      setApplySuccess(
        `Auto-produced "${planRes.directorPlan.conceptTitle}": applied ${planRes.directorPlan.operations.length} titles/cues, synthesized ${addedAssets.length} free audio tracks, and ${queuedJob ? `rendered free AI video (${queuedJob.status})` : 'updated timeline'} in "${freshProj.name}".`,
      );
    } catch (err) {
      setDirectorError(err instanceof Error ? err.message : 'Auto-production pipeline failed');
    } finally {
      setAutoProduceLoading(false);
    }
  };

  const handleGenerateVoiceover = async (autoAppend = false) => {
    const scriptText =
      voScript.trim() ||
      (autoAppend
        ? `${concept.trim() || 'Introducing our flagship studio creation — engineered for effortless brilliance.'}`.slice(
            0,
            320,
          )
        : '');
    if (!scriptText) return;
    if (!voScript.trim()) setVoScript(scriptText);
    setVoLoading(true);
    setLabError(null);
    setLabNotice(null);
    setVoResult(null);
    try {
      const res = await api.generateAiVoiceover({
        projectId: selectedProjectId || null,
        script: scriptText,
        model: voModel,
        voiceName: voVoice,
        style: voStyle.trim() || 'Natural studio voiceover',
      });
      setVoResult(res.asset);
      setAssets((prev) => [res.asset, ...prev]);
      if (autoAppend && selectedProjectId) {
        const { project } = await api.getProject(selectedProjectId);
        const appended = appendAssetClipToTimeline(project.timelineJson, res.asset, 'audio');
        await api.updateProject(selectedProjectId, { timelineJson: appended.timeline });
        setLabNotice(
          `Synthesized voiceover WAV "${res.asset.originalFilename}" and added directly onto "${project.name}" timeline.`,
        );
      } else {
        setLabNotice(`Saved voiceover WAV "${res.asset.originalFilename}" to your Media Library.`);
      }
    } catch (err) {
      setLabError(err instanceof Error ? err.message : 'Voiceover synthesis failed');
    } finally {
      setVoLoading(false);
    }
  };

  const handleTranscribeAsset = async (autoSelectAndPush = false) => {
    let targetId = transcribeAssetId;
    if (!targetId && autoSelectAndPush && audioVideoAssets[0]) {
      targetId = audioVideoAssets[0].id;
      setTranscribeAssetId(targetId);
    }
    if (!targetId) {
      setLabError('Upload or select an audio/video asset first to transcribe.');
      return;
    }
    setTranscribeLoading(true);
    setLabError(null);
    setLabNotice(null);
    setTranscribeResult(null);
    try {
      const targetProj = projects.find((p) => p.id === selectedProjectId);
      const res = await api.transcribeMediaAsset({
        assetId: targetId,
        timelineJson: targetProj?.timelineJson,
      });
      setTranscribeResult(res.captions);
      if (autoSelectAndPush && selectedProjectId && res.captions.operations.length > 0) {
        const { project } = await api.getProject(selectedProjectId);
        const updatedTimeline = applyAiEditOperations(project.timelineJson, res.captions.operations);
        await api.updateProject(selectedProjectId, { timelineJson: updatedTimeline });
        setLabNotice(
          `Transcribed ${res.captions.segments.length} segments and pushed timed subtitles straight onto "${project.name}".`,
        );
      } else {
        setLabNotice(`Transcribed ${res.captions.segments.length} caption segments.`);
      }
    } catch (err) {
      setLabError(err instanceof Error ? err.message : 'Audio transcription failed');
    } finally {
      setTranscribeLoading(false);
    }
  };

  const handleGenerateImage = async (
    overrideModel?: 'free-hydrogen-still' | 'gemini-3.1-flash-lite-image' | 'gemini-nano-banana-3',
    overridePrompt?: string,
  ) => {
    const promptText =
      overridePrompt?.trim() ||
      imgPrompt.trim() ||
      (overrideModel === 'free-hydrogen-still'
        ? concept.trim() || 'Cinematic commercial studio product lighting in warm golden-hour rim light'
        : '');
    if (!promptText) return;
    if (!imgPrompt.trim()) setImgPrompt(promptText);
    const activeModel = overrideModel ?? imgModel;
    if (overrideModel) setImgModel(overrideModel);
    setLabError(null);
    setLabNotice(null);
    if (preservation.referenceAssetIds.length > 0 && !preservation.rightsConfirmed) {
      setLabError('Confirm rights & consent below before using uploaded reference assets.');
      return;
    }
    setImgLoading(true);
    setImgResult(null);
    try {
      const res = await api.generateAiImage({
        projectId: selectedProjectId || null,
        prompt: promptText,
        model: activeModel,
        aspectRatio: imgAspect,
        imageSize: imgSize,
        preservation,
      });
      setImgResult(res.asset);
      setAssets((prev) => [res.asset, ...prev]);
      setLabNotice(
        `Generated ${activeModel === 'free-hydrogen-still' ? 'free studio ' : ''}still "${res.asset.originalFilename}" saved to Media Library.`,
      );
    } catch (err) {
      setLabError(err instanceof Error ? err.message : 'Image generation failed');
    } finally {
      setImgLoading(false);
    }
  };

  const handleGenerateOmniVideo = async (
    overrideModel?: 'free-hydrogen-motion' | 'gemini-omni-1.2-flash',
    overridePrompt?: string,
  ) => {
    const promptText =
      overridePrompt?.trim() ||
      vidPrompt.trim() ||
      (overrideModel === 'free-hydrogen-motion'
        ? concept.trim() || 'Smooth cinematic camera push-in with warm golden rim light and atmospheric motion'
        : '');
    if (!promptText) return;
    if (!vidPrompt.trim()) setVidPrompt(promptText);
    const activeModel = overrideModel ?? vidModel;
    if (overrideModel) setVidModel(overrideModel);
    setLabError(null);
    setLabNotice(null);
    if ((preservation.referenceAssetIds.length > 0 || vidSourceAssetId) && !preservation.rightsConfirmed) {
      setLabError('Confirm authorization & rights below before generating video from reference media.');
      return;
    }
    setVidLoading(true);
    setVidJob(null);
    try {
      const res = await api.generateOmniVideo({
        projectId: selectedProjectId || null,
        mode: vidMode,
        model: activeModel,
        prompt: promptText,
        aspectRatio: vidAspect,
        durationSeconds: vidDuration,
        resolution: vidResolution,
        preservation,
        sourceVideoAssetId: vidSourceAssetId || null,
      });
      setVidJob(res.job);
      if (res.job.status === 'succeeded') {
        void loadWorkspaceData();
        setLabNotice(`Free Studio Video rendered (${res.job.id.slice(0, 8)}). Ready to preview or add to timeline.`);
      } else {
        setLabNotice(`Queued ${activeModel} video job (${res.job.id.slice(0, 8)}). Polling status...`);
      }
    } catch (err) {
      setLabError(err instanceof Error ? err.message : 'Failed to queue AI video job');
    } finally {
      setVidLoading(false);
    }
  };

  const handleGenerateMusic = async (
    overrideModel?: 'free-hydrogen-synth' | 'lyria-3-clip-preview' | 'lyria-3-pro-preview',
    autoAppend = false,
  ) => {
    const promptText =
      musicPrompt.trim() ||
      (autoAppend
        ? 'Warm cinematic electronic and acoustic underscore, 110 BPM, uplifting atmosphere'
        : '');
    if (!promptText) return;
    if (!musicPrompt.trim()) setMusicPrompt(promptText);
    const activeModel = overrideModel ?? musicModel;
    if (overrideModel) setMusicModel(overrideModel);
    setMusicLoading(true);
    setLabError(null);
    setLabNotice(null);
    setMusicResult(null);
    try {
      const res = await api.generateAiMusic({
        projectId: selectedProjectId || null,
        prompt: promptText,
        model: activeModel,
        referenceAssetId: musicRefId || null,
      });
      setMusicResult({ asset: res.asset, lyrics: res.lyrics });
      setAssets((prev) => [res.asset, ...prev]);
      if (autoAppend && selectedProjectId) {
        const { project } = await api.getProject(selectedProjectId);
        const appended = appendAssetClipToTimeline(project.timelineJson, res.asset, 'audio');
        await api.updateProject(selectedProjectId, { timelineJson: appended.timeline });
        setLabNotice(
          `Composed soundtrack "${res.asset.originalFilename}" and added onto "${project.name}" timeline.`,
        );
      } else {
        setLabNotice(`Generated soundtrack "${res.asset.originalFilename}" saved to Media Library.`);
      }
    } catch (err) {
      setLabError(err instanceof Error ? err.message : 'Music score generation failed');
    } finally {
      setMusicLoading(false);
    }
  };

  const [pushingAssetId, setPushingAssetId] = useState<string | null>(null);

  const handleAppendAssetToProject = async (
    asset: Pick<MediaAssetRecord, 'id' | 'originalFilename' | 'mimeType' | 'durationSeconds'>,
    preferredTrack?: 'video' | 'overlay' | 'audio',
  ) => {
    if (!selectedProjectId) {
      setLabError('Select a target project in the workspace header before pushing to a timeline.');
      return;
    }
    setLabError(null);
    setPushingAssetId(asset.id);
    try {
      const { project } = await api.getProject(selectedProjectId);
      const appended = appendAssetClipToTimeline(project.timelineJson, asset, preferredTrack);
      await api.updateProject(selectedProjectId, { timelineJson: appended.timeline });
      setLabNotice(`Added "${asset.originalFilename}" straight onto "${project.name}" timeline.`);
    } catch (err) {
      setLabError(err instanceof Error ? err.message : 'Failed to append clip to project timeline');
    } finally {
      setPushingAssetId(null);
    }
  };

  const handleAppendJobAssetToProject = async (outputAssetId: string) => {
    const known = assets.find((a) => a.id === outputAssetId);
    if (known) {
      await handleAppendAssetToProject(known, 'video');
      return;
    }
    if (!selectedProjectId) {
      setLabError('Select a target project first.');
      return;
    }
    setPushingAssetId(outputAssetId);
    try {
      const latest = await api.listAssets(undefined, { limit: 60 });
      setAssets(latest.assets);
      const found = latest.assets.find((a) => a.id === outputAssetId);
      if (!found) {
        setLabError('Rendered video asset not found in library yet. Refresh assets and try again.');
        return;
      }
      await handleAppendAssetToProject(found, 'video');
    } finally {
      setPushingAssetId(null);
    }
  };

  const renderReferencePanel = () => (
    <section className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-sky-400" />
            <span>Human Realism &amp; Reference Preservation</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Select reference portraits, product photos, logos, or motion clips as primary visual truth.
          </p>
        </div>
        <div>
          <button
            type="button"
            disabled={uploadingRef}
            onClick={() => refUploadInput.current?.click()}
            className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5 text-sky-400" />
            <span>{uploadingRef ? 'Uploading...' : 'Upload Reference'}</span>
          </button>
          <input
            ref={refUploadInput}
            type="file"
            accept="image/*,video/*"
            className="hidden"
            onChange={(e) => void handleUploadReference(e.target.files?.[0])}
          />
        </div>
      </div>

      {/* Reference Asset Picker */}
      {referenceCandidateAssets.length === 0 ? (
        <div className="p-4 rounded-lg bg-[#0A0D14] border border-white/10 text-xs text-slate-400">
          No reference images or videos uploaded yet. Upload a portrait, product photo, logo, or motion reference above to lock identity and appearance.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-52 overflow-y-auto pr-1">
          {referenceCandidateAssets.map((asset) => {
            const selected = preservation.referenceAssetIds.includes(asset.id);
            return (
              <button
                key={asset.id}
                type="button"
                onClick={() => toggleReferenceAsset(asset.id)}
                className={`p-2 rounded-lg border text-left transition-colors ${
                  selected
                    ? 'bg-sky-500/15 border-sky-400/60 text-slate-100'
                    : 'bg-[#0A0D14] border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <div className="aspect-video rounded bg-black/50 mb-1.5 overflow-hidden flex items-center justify-center">
                  {asset.thumbnailUrl || (asset.mimeType.startsWith('image/') && asset.mediaUrl) ? (
                    <img
                      src={asset.thumbnailUrl || asset.mediaUrl || ''}
                      alt={asset.originalFilename}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Video className="w-5 h-5 text-sky-400" />
                  )}
                </div>
                <p className="text-[11px] font-medium truncate">{asset.originalFilename}</p>
                <p className="text-[10px] font-mono text-slate-500">
                  {asset.mimeType.startsWith('video/') ? 'Video Ref' : 'Image Ref'}
                  {selected ? ' · Active' : ''}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {/* 10 Reference Controls */}
      <div className="grid sm:grid-cols-3 gap-4 pt-2 border-t border-white/10">
        <label className="block">
          <div className="flex justify-between text-xs text-slate-300">
            <span>Identity Preservation</span>
            <span className="font-mono text-sky-300">{preservation.identityPreservation}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={preservation.identityPreservation}
            onChange={(e) =>
              setPreservation((p) => ({ ...p, identityPreservation: Number(e.target.value) }))
            }
            className="w-full accent-sky-400 mt-1"
          />
        </label>

        <label className="block">
          <div className="flex justify-between text-xs text-slate-300">
            <span>Reference Image Strength</span>
            <span className="font-mono text-sky-300">{preservation.referenceImageStrength}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={preservation.referenceImageStrength}
            onChange={(e) =>
              setPreservation((p) => ({ ...p, referenceImageStrength: Number(e.target.value) }))
            }
            className="w-full accent-sky-400 mt-1"
          />
        </label>

        <label className="block">
          <div className="flex justify-between text-xs text-slate-300">
            <span>Reference Video Influence</span>
            <span className="font-mono text-sky-300">{preservation.referenceVideoInfluence}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={preservation.referenceVideoInfluence}
            onChange={(e) =>
              setPreservation((p) => ({ ...p, referenceVideoInfluence: Number(e.target.value) }))
            }
            className="w-full accent-sky-400 mt-1"
          />
        </label>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="block">
          <span className="text-[11px] text-slate-400">Pose &amp; Movement</span>
          <select
            value={preservation.poseMovementGuidance}
            onChange={(e) =>
              setPreservation((p) => ({
                ...p,
                poseMovementGuidance: e.target.value as PoseMovementGuidance,
              }))
            }
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
          >
            <option value="natural">Natural Human Motion</option>
            <option value="locked-pose">Locked Pose / Portrait</option>
            <option value="subtle-talking">Subtle Talking &amp; Gestures</option>
            <option value="dynamic-action">Dynamic Action / Walking</option>
            <option value="dance-performance">Dance / Stage Performance</option>
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] text-slate-400">Camera Movement</span>
          <select
            value={preservation.cameraMovement}
            onChange={(e) =>
              setPreservation((p) => ({
                ...p,
                cameraMovement: e.target.value as CameraMovementStyle,
              }))
            }
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
          >
            <option value="slow-push-in">Slow Push-In</option>
            <option value="locked-tripod">Locked Tripod</option>
            <option value="orbit-portrait">Controlled Portrait Orbit</option>
            <option value="steadicam-follow">Steadicam Follow</option>
            <option value="handheld-doc">Natural Handheld</option>
            <option value="crane-reveal">Wide Crane Reveal</option>
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] text-slate-400">Visual Style</span>
          <select
            value={preservation.visualStyle}
            onChange={(e) =>
              setPreservation((p) => ({
                ...p,
                visualStyle: e.target.value as VisualStylePreset,
              }))
            }
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
          >
            <option value="photorealistic-cinema">Photorealistic Cinema</option>
            <option value="commercial-studio">Commercial Studio Lit</option>
            <option value="documentary-natural">Documentary Natural</option>
            <option value="editorial-film">Editorial 35mm Film</option>
            <option value="cgi-unreal">High-End 3D CGI</option>
            <option value="anime-cel">Anime / Cel Shaded</option>
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] text-slate-400">Expression &amp; Emotion</span>
          <input
            type="text"
            value={preservation.expressionEmotion}
            onChange={(e) => setPreservation((p) => ({ ...p, expressionEmotion: e.target.value }))}
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-300">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={preservation.clothingConsistency}
            onChange={(e) => setPreservation((p) => ({ ...p, clothingConsistency: e.target.checked }))}
            className="accent-sky-400"
          />
          <span>Lock Clothing &amp; Accessories</span>
        </label>
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={preservation.backgroundConsistency}
            onChange={(e) => setPreservation((p) => ({ ...p, backgroundConsistency: e.target.checked }))}
            className="accent-sky-400"
          />
          <span>Background &amp; Lighting Consistency</span>
        </label>
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={preservation.sceneContinuity}
            onChange={(e) => setPreservation((p) => ({ ...p, sceneContinuity: e.target.checked }))}
            className="accent-sky-400"
          />
          <span>Cross-Scene Identity Continuity</span>
        </label>
      </div>

      {/* Consent + Honest Model Limitations Notice */}
      <div className="p-3.5 rounded-lg bg-[#0A0D14] border border-amber-400/25 space-y-2">
        <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={preservation.rightsConfirmed}
            onChange={(e) => setPreservation((p) => ({ ...p, rightsConfirmed: e.target.checked }))}
            className="accent-sky-400 mt-0.5"
          />
          <span>
            <strong>Rights &amp; Consent Confirmation:</strong> I confirm I hold necessary permissions, likeness consent, and brand rights for any uploaded people, products, or logos.
          </span>
        </label>
        <p className="text-[11px] text-amber-200/80 leading-relaxed flex items-start gap-2">
          <ShieldAlert className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
          <span>
            Honest model transparency: reference conditioning improves facial, wardrobe, and product preservation, but generative models cannot guarantee 100% pixel-identical identity across extreme motion or multi-angle cuts. Always review outputs carefully.
          </span>
        </p>
      </div>
    </section>
  );

  return (
    <StudioShell
      title="AI Production Studio"
      subtitle="Commercial Director (Gemini 4 Hydrogen), Reference Preservation, Voiceover TTS, Transcription & Multimodal Lab"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Target Project"
            value={selectedProjectId}
            onChange={(e) => handleSelectProject(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#101522] border border-white/15 text-xs text-slate-200 max-w-48"
          >
            <option value="">No project (Library only)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                Project: {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowProviders((v) => !v)}
            className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            <span>Models ({providers.filter((m) => m.available).length})</span>
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Top Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex p-1 rounded-xl bg-[#101522] border border-white/10 gap-1">
            <button
              type="button"
              onClick={() => setTab('director')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors ${
                tab === 'director'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <Clapperboard className="w-3.5 h-3.5" />
              <span>AI Director &amp; Commercial Planner</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('lab')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors ${
                tab === 'lab'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Multimodal Generation Lab</span>
            </button>
          </div>

          {selectedProjectId && (
            <Link
              to={`/editor/${selectedProjectId}`}
              className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-sky-300 flex items-center gap-1.5"
            >
              <Film className="w-3.5 h-3.5" />
              <span>Open Timeline Editor →</span>
            </Link>
          )}
        </div>

        {/* Live Global System Continuity Enforcement Banner */}
        <div className="px-4 py-2.5 rounded-xl bg-[#101522] border border-emerald-400/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
              <UserCheck className="w-3.5 h-3.5" />
              <span>
                {bible.systemRules?.autoApplyToAi
                  ? 'System Continuity Lock Active'
                  : 'System Continuity Auto-Injection Paused'}
              </span>
            </span>
            <span className="text-slate-400 truncate">
              Brand: <strong className="text-slate-200">{bible.brandKit.brandName}</strong>
              {bible.systemRules?.activeCharacterId
                ? ` · Active Subject: ${bible.characters.find((c) => c.id === bible.systemRules?.activeCharacterId)?.name ?? 'Custom'}`
                : ' · Brand Kit Only'}
            </span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(bible.systemRules?.autoApplyToAi)}
                onChange={(e) => void handleToggleAutoBibleLock(e.target.checked)}
                className="accent-emerald-400"
              />
              <span>Auto-enforce on all AI generations</span>
            </label>
            <Link
              to={buildStudioRouteUrl('/workflows', {
                projectId: selectedProjectId || null,
                tab: 'rules',
              })}
              className="text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap"
            >
              Rules &amp; Workflows →
            </Link>
          </div>
        </div>

        {/* Collapsible Model Registry Drawer */}
        {showProviders && (
          <section className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Modular AI Provider &amp; Model Registry</h2>
              <button
                type="button"
                onClick={() => void loadWorkspaceData()}
                className="text-xs text-sky-300 hover:text-sky-200 flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Refresh Health
              </button>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {providers.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-lg bg-[#0A0D14] border border-white/10 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100 truncate">{m.name}</span>
                    <span
                      className={`text-[10px] font-mono shrink-0 px-1.5 py-0.5 rounded ${
                        m.tier === 'free-ready'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : m.tier === 'browser-gpu'
                            ? 'bg-sky-500/15 text-sky-300'
                            : 'bg-indigo-500/15 text-indigo-300'
                      }`}
                    >
                      {m.tier === 'free-ready'
                        ? 'FREE READY'
                        : m.tier === 'browser-gpu'
                          ? 'FREE GPU'
                          : 'CLOUD READY'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">{m.description}</p>
                  <p className="text-[10px] font-mono text-slate-500">{m.availabilityReason}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB 1: AI DIRECTOR & COMMERCIAL PLANNER */}
        {tab === 'director' && (
          <div className="space-y-6">
            <section className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">Creative Objective &amp; Production Parameters</h2>
                  <p className="text-xs text-slate-400">
                    Powered by the built-in Professional Video Director System Prompt · Inspects attached references before planning 13-dimension scenes.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {DIRECTOR_QUICK_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleApplyDirectorPreset(preset)}
                      className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-sky-300 flex items-center gap-1"
                    >
                      <Wand2 className="w-3 h-3" />
                      <span>{preset.label}</span>
                    </button>
                  ))}
                  <span className="text-[11px] font-mono text-emerald-300 ml-1">Free-Tier Gemini 4 Director</span>
                </div>
              </div>

              <textarea
                rows={4}
                value={concept}
                onChange={(e) => setConcept(e.target.value)}
                placeholder="Describe your film, commercial, human performance, product showcase, or CGI shot list..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />

              {/* Continuity Bible Quick-Inject Bar */}
              <div className="p-3 rounded-lg bg-[#0A0D14] border border-white/10 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-xs font-medium text-indigo-300 flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Continuity Bible:</span>
                  </span>
                  <select
                    aria-label="Select Continuity Bible Subject"
                    value={selectedBibleCharId}
                    onChange={(e) => setSelectedBibleCharId(e.target.value)}
                    className="px-2.5 py-1 rounded bg-[#101522] border border-white/15 text-xs text-slate-200"
                  >
                    <option value="">Brand Kit Only ({bible.brandKit.brandName})</option>
                    {bible.characters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name} ({ch.role})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleInjectContinuityBible}
                    className="px-2.5 py-1 rounded bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 text-xs font-medium text-indigo-200 whitespace-nowrap"
                  >
                    1-Click Lock Cast &amp; Brand
                  </button>
                </div>
                <Link
                  to="/workflows?tab=bible"
                  className="text-xs text-sky-400 hover:text-sky-300 flex items-center gap-1 whitespace-nowrap"
                >
                  <GitBranch className="w-3 h-3" />
                  <span>Edit Continuity Bible &amp; Workflows →</span>
                </Link>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="block">
                  <span className="text-[11px] text-slate-400">Production Genre</span>
                  <select
                    value={productionType}
                    onChange={(e) => setProductionType(e.target.value as typeof productionType)}
                    className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                  >
                    <option value="commercial">Commercial / Ad</option>
                    <option value="human-realism">Photorealistic Human Scene</option>
                    <option value="short-film">Short Film / Narrative</option>
                    <option value="music-video">Music Video</option>
                    <option value="cgi-vfx">3D CGI &amp; VFX Production</option>
                    <option value="social-media">Social Promo / Vertical</option>
                    <option value="documentary">Documentary / Educational</option>
                    <option value="corporate">Corporate / Presentation</option>
                    <option value="anime">Anime / Animated</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-[11px] text-slate-400">Target Runtime (sec)</span>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    value={durationSeconds}
                    onChange={(e) => setDurationSeconds(Number(e.target.value) || 15)}
                    className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs font-mono text-slate-100"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] text-slate-400">Delivery Aspect Ratio</span>
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value as typeof aspectRatio)}
                    className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                  >
                    <option value="16:9">16:9 Widescreen Cinema</option>
                    <option value="9:16">9:16 Vertical Reels / Shorts</option>
                    <option value="1:1">1:1 Square Feed</option>
                    <option value="4:3">4:3 Editorial</option>
                    <option value="21:9">21:9 Anamorphic</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-[11px] text-slate-400">Director Model</span>
                  <select
                    value={directorModel}
                    onChange={(e) => setDirectorModel(e.target.value as typeof directorModel)}
                    className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                  >
                    <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Multimodal)</option>
                    <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
                  </select>
                </label>
              </div>
            </section>

            {/* Commercial Advertising Mode */}
            <section className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-amber-300" />
                  <h2 className="text-sm font-semibold text-slate-100">Commercial Advertising Mode</h2>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adBrief.enabled}
                    onChange={(e) => setAdBrief((b) => ({ ...b, enabled: e.target.checked }))}
                    className="accent-sky-400"
                  />
                  <span>Enable Brand &amp; Product Brief</span>
                </label>
              </div>

              {adBrief.enabled && (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-white/10">
                  <label className="block">
                    <span className="text-[11px] text-slate-400">Campaign Category</span>
                    <select
                      value={adBrief.campaignCategory}
                      onChange={(e) =>
                        setAdBrief((b) => ({
                          ...b,
                          campaignCategory: e.target.value as AdCampaignCategory,
                        }))
                      }
                      className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="product">Product Commercial</option>
                      <option value="fashion">Fashion &amp; Apparel</option>
                      <option value="automotive">Automotive</option>
                      <option value="real_estate">Real Estate</option>
                      <option value="food">Food &amp; Restaurant</option>
                      <option value="technology">Technology &amp; Hardware</option>
                      <option value="service">Service &amp; SaaS</option>
                      <option value="brand">Brand Campaign</option>
                      <option value="social">Social Promotion</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-400">Brand Name</span>
                    <input
                      type="text"
                      value={adBrief.brandName}
                      onChange={(e) => setAdBrief((b) => ({ ...b, brandName: e.target.value }))}
                      placeholder="e.g. Atelier Sol"
                      className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-400">Product / Offer</span>
                    <input
                      type="text"
                      value={adBrief.productName}
                      onChange={(e) => setAdBrief((b) => ({ ...b, productName: e.target.value }))}
                      placeholder="e.g. Titanium Espresso Maker"
                      className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-400">Target Audience</span>
                    <input
                      type="text"
                      value={adBrief.targetAudience}
                      onChange={(e) => setAdBrief((b) => ({ ...b, targetAudience: e.target.value }))}
                      placeholder="e.g. Design-conscious coffee enthusiasts"
                      className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-400">Call To Action</span>
                    <input
                      type="text"
                      value={adBrief.callToAction}
                      onChange={(e) => setAdBrief((b) => ({ ...b, callToAction: e.target.value }))}
                      placeholder="e.g. Order limited edition today"
                      className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-400">Key Selling Points</span>
                    <input
                      type="text"
                      value={adBrief.keySellingPoints}
                      onChange={(e) => setAdBrief((b) => ({ ...b, keySellingPoints: e.target.value }))}
                      placeholder="Machined aluminum, 9-bar pressure, whisper quiet"
                      className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    />
                  </label>
                  <label className="sm:col-span-2 lg:col-span-3 inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={adBrief.preserveProductLogo}
                      onChange={(e) => setAdBrief((b) => ({ ...b, preserveProductLogo: e.target.checked }))}
                      className="accent-sky-400"
                    />
                    <span>Strictly preserve product silhouette, packaging label, and uploaded brand logo appearance</span>
                  </label>
                </div>
              )}
            </section>

            {renderReferencePanel()}

            {directorError && (
              <div role="alert" className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{directorError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={directorLoading || autoProduceLoading || concept.trim().length < 3}
                onClick={() => void handleRunDirector()}
                className="px-6 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-sm font-semibold flex items-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                <span>{directorLoading ? 'Inspecting References & Directing...' : 'Generate Director Production Plan'}</span>
              </button>
              <button
                type="button"
                disabled={directorLoading || autoProduceLoading}
                onClick={() => void handleAutoProducePackage()}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-sm font-semibold flex items-center gap-2"
              >
                <Wand2 className="w-4 h-4" />
                <span>
                  {autoProduceLoading
                    ? 'Auto-Producing Plan, VO, Score & Video...'
                    : 'Auto-Produce Complete Package (Free)'}
                </span>
              </button>
              <span className="text-xs text-slate-400">
                Builds 13-point scenes, generates free VO + score + hero video, and assembles onto your timeline
              </span>
            </div>

            {directorPlan && (
              <div className="space-y-5 pt-2">
                {/* Plan Header + Apply CTA */}
                <section className="rounded-xl bg-[#101522] border border-sky-400/35 p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <span className="text-[11px] font-mono text-sky-300">
                        {directorPlan.provider} · {directorPlan.model} · {directorPlan.scenes.length} Scenes
                      </span>
                      <h2 className="text-xl font-bold text-slate-50 mt-1">{directorPlan.conceptTitle}</h2>
                      <p className="text-sm text-slate-300 mt-1">{directorPlan.logline}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!selectedProjectId}
                        onClick={() => void handleApplyDirectorToProject()}
                        className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          {Object.keys(shotGeneratedAssets).length > 0
                            ? `Assemble ${Object.keys(shotGeneratedAssets).length} Generated Shots + Transitions`
                            : 'Apply Scenes & Titles to Project'}
                        </span>
                      </button>
                      {selectedProjectId && (
                        <button
                          type="button"
                          onClick={() => navigate(`/editor/${selectedProjectId}`)}
                          className="px-3.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-slate-200"
                        >
                          Open Editor
                        </button>
                      )}
                    </div>
                  </div>

                  {applySuccess && (
                    <div className="p-3 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-xs text-emerald-200 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{applySuccess}</span>
                    </div>
                  )}

                  <div className="grid md:grid-cols-2 gap-4 text-xs">
                    <div className="p-3.5 rounded-lg bg-[#0A0D14] border border-white/10 space-y-1.5">
                      <p className="font-semibold text-sky-300">Engineered Master Prompt</p>
                      <p className="text-slate-300 leading-relaxed">{directorPlan.improvedPrompt}</p>
                    </div>
                    <div className="p-3.5 rounded-lg bg-[#0A0D14] border border-white/10 space-y-1.5">
                      <p className="font-semibold text-sky-300">Reference Material Inspection</p>
                      <p className="text-slate-300 leading-relaxed">{directorPlan.referenceAnalysis}</p>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-400/25 text-xs text-amber-200">
                    <strong>Model Limitations:</strong> {directorPlan.modelLimitationsNotice}
                  </div>

                  <div className="grid md:grid-cols-3 gap-4 text-xs">
                    <div className="p-3.5 rounded-lg bg-[#0A0D14] border border-white/10 space-y-1.5">
                      <p className="font-semibold text-slate-200">Missing Assets / Capture Needed</p>
                      {directorPlan.missingAssets.length === 0 ? (
                        <p className="text-slate-400">No missing assets flagged.</p>
                      ) : (
                        <ul className="list-disc list-inside space-y-1 text-slate-300">
                          {directorPlan.missingAssets.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="p-3.5 rounded-lg bg-[#0A0D14] border border-white/10 space-y-1.5">
                      <p className="font-semibold text-slate-200">Recommended Models</p>
                      <ul className="space-y-1.5 text-slate-300">
                        {directorPlan.recommendedModels.map((rm, i) => (
                          <li key={i}>
                            <span className="font-mono text-sky-300">{rm.modelId}</span> ({rm.task}): {rm.rationale}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-3.5 rounded-lg bg-[#0A0D14] border border-white/10 space-y-1.5">
                      <p className="font-semibold text-slate-200">Post-Production &amp; Color Notes</p>
                      <ul className="list-disc list-inside space-y-1 text-slate-300">
                        {directorPlan.postProductionNotes.map((note, i) => (
                          <li key={i}>{note}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </section>

                {/* 13-Point Scene Breakdown Cards */}
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Directed Scene Breakdown (13 Production Specifications per Scene)
                  </h3>
                  {directorPlan.scenes.map((sc) => {
                    const isOpen = Boolean(expandedScenes[sc.sceneNumber]);
                    return (
                      <article
                        key={sc.sceneNumber}
                        className="rounded-xl bg-[#101522] border border-white/10 overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedScenes((prev) => ({
                              ...prev,
                              [sc.sceneNumber]: !prev[sc.sceneNumber],
                            }))
                          }
                          className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-white/[0.02]"
                        >
                          <div>
                            <p className="text-sm font-semibold text-slate-100">
                              Scene {sc.sceneNumber}: {sc.title}
                            </p>
                            <p className="text-xs text-slate-400 mt-0.5">
                              {sc.durationSeconds}s · {sc.cameraFraming} · {sc.cameraMovement} · Motion preset: {sc.motionPreset}
                            </p>
                          </div>
                          {isOpen ? (
                            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                        </button>

                        {isOpen && (
                          <div className="px-5 pb-5 pt-2 border-t border-white/10 space-y-4">
                            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                              <div><span className="text-slate-400">1. Objective:</span> <span className="text-slate-200">{sc.sceneObjective}</span></div>
                              <div><span className="text-slate-400">2. Main Subject:</span> <span className="text-slate-200">{sc.mainSubject}</span></div>
                              <div><span className="text-slate-400">3. Appearance &amp; Identity:</span> <span className="text-slate-200">{sc.subjectAppearance}</span></div>
                              <div><span className="text-slate-400">4. Environment:</span> <span className="text-slate-200">{sc.environment}</span></div>
                              <div><span className="text-slate-400">5. Subject Action:</span> <span className="text-slate-200">{sc.subjectAction}</span></div>
                              <div><span className="text-slate-400">6. Camera Framing:</span> <span className="text-slate-200">{sc.cameraFraming}</span></div>
                              <div><span className="text-slate-400">7. Camera Movement:</span> <span className="text-slate-200">{sc.cameraMovement}</span></div>
                              <div><span className="text-slate-400">8. Lighting:</span> <span className="text-slate-200">{sc.lighting}</span></div>
                              <div><span className="text-slate-400">9. Composition:</span> <span className="text-slate-200">{sc.composition}</span></div>
                              <div><span className="text-slate-400">10. Atmosphere:</span> <span className="text-slate-200">{sc.atmosphere}</span></div>
                              <div><span className="text-slate-400">11. Motion Continuity:</span> <span className="text-slate-200">{sc.motionContinuity}</span></div>
                              <div><span className="text-slate-400">12. Audio Design:</span> <span className="text-slate-200">{sc.audioRequirements}</span></div>
                              <div className="sm:col-span-2 lg:col-span-3">
                                <span className="text-slate-400">13. Transition to Next Scene:</span>{' '}
                                <span className="text-slate-200">{sc.transitionToNext}</span>
                              </div>
                            </div>

                            <div className="p-3 rounded-lg bg-[#0A0D14] border border-white/10 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-sky-300">
                                  Scene Generation Prompt (Ready for Image / Omni Video)
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void navigator.clipboard?.writeText(sc.generationPrompt);
                                      setCopiedPromptIdx(sc.sceneNumber);
                                      setTimeout(() => setCopiedPromptIdx(null), 1500);
                                    }}
                                    className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-[11px] text-slate-300 flex items-center gap-1"
                                  >
                                    <Copy className="w-3 h-3" />
                                    <span>{copiedPromptIdx === sc.sceneNumber ? 'Copied' : 'Copy'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={Boolean(shotBusy[sc.sceneNumber])}
                                    onClick={() =>
                                      void handleGenerateShotStill(sc.sceneNumber, sc.generationPrompt)
                                    }
                                    className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-50 text-[11px] text-sky-300 whitespace-nowrap"
                                  >
                                    {shotBusy[sc.sceneNumber] === 'still'
                                      ? 'Generating Still...'
                                      : 'Generate Still (Free)'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={Boolean(shotBusy[sc.sceneNumber])}
                                    onClick={() =>
                                      void handleGenerateShotVideo(
                                        sc.sceneNumber,
                                        sc.generationPrompt,
                                        sc.durationSeconds,
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-indigo-500/25 hover:bg-indigo-500/35 disabled:opacity-50 text-[11px] text-indigo-200 whitespace-nowrap"
                                  >
                                    {shotBusy[sc.sceneNumber] === 'video'
                                      ? 'Rendering Video...'
                                      : 'Generate Video (Free)'}
                                  </button>
                                </div>
                              </div>
                              <p className="text-xs text-slate-300 font-mono leading-relaxed">{sc.generationPrompt}</p>
                              {shotGeneratedAssets[sc.sceneNumber] && (
                                <p className="text-[11px] text-emerald-300 flex items-center gap-1.5 pt-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>
                                    Ready for timeline assembly: {shotGeneratedAssets[sc.sceneNumber].originalFilename}
                                  </span>
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: MULTIMODAL GENERATION LAB */}
        {tab === 'lab' && (
          <div className="space-y-6">
            <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-[#101522] border border-white/10">
              {(
                [
                  { id: 'voiceover', label: 'Voiceover TTS (Free)', icon: Mic },
                  { id: 'transcribe', label: 'Transcribe -> .SRT (Free)', icon: FileAudio },
                  { id: 'image', label: 'Reference Image (Free + Pro)', icon: ImageIcon },
                  { id: 'video', label: 'AI Video Engine (Free + Omni)', icon: Video },
                  { id: 'music', label: 'Music & Score (Free + Lyria)', icon: Music },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = labTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setLabTab(item.id);
                      setLabError(null);
                      setLabNotice(null);
                    }}
                    className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
                      active ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-400/40' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {labError && (
              <div role="alert" className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <p>{labError}</p>
                </div>
                {(labTab === 'image' || labTab === 'video' || labTab === 'music') && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (labTab === 'image') void handleGenerateImage('free-hydrogen-still');
                        else if (labTab === 'video') void handleGenerateOmniVideo('free-hydrogen-motion');
                        else if (labTab === 'music') void handleGenerateMusic('free-hydrogen-synth');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Use Free Studio Engine &amp; Generate Now</span>
                    </button>
                    <Link to="/3d-studio" className="text-sky-300 underline">
                      Open 3D &amp; CGI Studio (WebGL + GPU Particles)
                    </Link>
                  </div>
                )}
              </div>
            )}

            {labNotice && (
              <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-400/30 text-xs text-sky-200 flex flex-wrap items-center justify-between gap-2">
                <span>{labNotice}</span>
                {selectedProjectId && (
                  <Link to={`/editor/${selectedProjectId}`} className="text-sky-300 underline font-medium">
                    Open Editor →
                  </Link>
                )}
              </div>
            )}

            {/* Sub-Tab 1: Voiceover TTS */}
            {labTab === 'voiceover' && (
              <section className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">Studio Voiceover Synthesis (24kHz WAV)</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Free-ready via Gemini TTS · Saves straight into your private Cloud Media Library.
                    </p>
                  </div>
                  <AudioLines className="w-5 h-5 text-emerald-400" />
                </div>

                <textarea
                  rows={4}
                  value={voScript}
                  onChange={(e) => setVoScript(e.target.value)}
                  placeholder="Enter commercial narration, dialogue, or documentary script..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100 placeholder:text-slate-500"
                />

                <div className="grid sm:grid-cols-3 gap-3">
                  <label className="block">
                    <span className="text-[11px] text-slate-400">TTS Model</span>
                    <select
                      value={voModel}
                      onChange={(e) => setVoModel(e.target.value as typeof voModel)}
                      className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="gemini-3.8-flash-lite-tts">Gemini 3.8 Flash Lite TTS</option>
                      <option value="gemini-3.8-flash-tts">Gemini 3.8 Flash TTS</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-400">Voice Actor</span>
                    <select
                      value={voVoice}
                      onChange={(e) => setVoVoice(e.target.value as typeof voVoice)}
                      className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="Kore">Kore (Balanced Commercial)</option>
                      <option value="Puck">Puck (Energetic Promo)</option>
                      <option value="Charon">Charon (Deep Cinema)</option>
                      <option value="Fenrir">Fenrir (Dramatic Trailer)</option>
                      <option value="Zephyr">Zephyr (Warm Documentary)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-400">Performance Direction</span>
                    <input
                      type="text"
                      value={voStyle}
                      onChange={(e) => setVoStyle(e.target.value)}
                      className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={voLoading || voScript.trim().length < 2}
                    onClick={() => void handleGenerateVoiceover(false)}
                    className="px-5 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
                  >
                    {voLoading ? 'Synthesizing 24kHz WAV...' : 'Generate Studio Voiceover'}
                  </button>
                  <button
                    type="button"
                    disabled={voLoading}
                    onClick={() => void handleGenerateVoiceover(true)}
                    className="px-4 py-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-50 text-emerald-200 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Auto-Write &amp; Add VO → Timeline</span>
                  </button>
                </div>

                {voResult && voResult.mediaUrl && (
                  <div className="p-4 rounded-lg bg-[#0A0D14] border border-emerald-400/30 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-emerald-300">
                        {voResult.originalFilename} ({voResult.durationSeconds?.toFixed(1)}s)
                      </p>
                      <div className="flex items-center gap-2">
                        {selectedProjectId && (
                          <button
                            type="button"
                            disabled={pushingAssetId === voResult.id}
                            onClick={() => void handleAppendAssetToProject(voResult, 'audio')}
                            className="px-3 py-1 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
                          >
                            {pushingAssetId === voResult.id ? 'Adding...' : 'Add to Project Timeline'}
                          </button>
                        )}
                        {selectedProjectId && (
                          <Link
                            to={`/editor/${selectedProjectId}`}
                            className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs text-slate-200"
                          >
                            Open Editor
                          </Link>
                        )}
                      </div>
                    </div>
                    <audio src={voResult.mediaUrl} controls className="w-full" />
                  </div>
                )}
              </section>
            )}

            {/* Sub-Tab 2: Transcribe */}
            {labTab === 'transcribe' && (
              <section className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">Transcribe Audio / Video to Timed .SRT Subtitles</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Powered by Gemini 3.5 Transcribe · Export standard .SRT files or push timed subtitle layers straight to your project timeline.
                  </p>
                </div>

                <div className="flex flex-wrap gap-3 items-end">
                  <label className="flex-1 min-w-60 block">
                    <span className="text-[11px] text-slate-400">Select Uploaded Audio or Video Asset</span>
                    <select
                      value={transcribeAssetId}
                      onChange={(e) => setTranscribeAssetId(e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="">Choose an audio or video clip...</option>
                      {audioVideoAssets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.originalFilename} ({a.durationSeconds ? `${a.durationSeconds.toFixed(1)}s` : a.mimeType})
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    disabled={transcribeLoading || !transcribeAssetId}
                    onClick={() => void handleTranscribeAsset(false)}
                    className="px-5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
                  >
                    {transcribeLoading ? 'Transcribing Media...' : 'Transcribe & Generate .SRT'}
                  </button>
                  <button
                    type="button"
                    disabled={transcribeLoading || audioVideoAssets.length === 0}
                    onClick={() => void handleTranscribeAsset(true)}
                    className="px-4 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-50 text-emerald-200 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Auto-Transcribe Latest → Subtitles</span>
                  </button>
                </div>

                {transcribeResult && (
                  <div className="p-4 rounded-lg bg-[#0A0D14] border border-white/15 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-sky-300">
                        Transcript ({transcribeResult.segments.length} timed segments)
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const blob = new Blob([transcribeResult.srtContent], { type: 'text/plain' });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `transcript-${transcribeAssetId.slice(0, 8)}.srt`;
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                          className="px-3 py-1.5 rounded bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" /> Download .SRT
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApplyCaptionsToProject(transcribeResult.operations)}
                          className="px-3 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                        >
                          Push Subtitles to Timeline
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{transcribeResult.transcript}</p>
                    <pre className="p-3 rounded bg-black/60 text-[11px] font-mono text-slate-400 overflow-x-auto max-h-56">
                      {transcribeResult.srtContent}
                    </pre>
                  </div>
                )}
              </section>
            )}

            {/* Sub-Tab 3: Reference Image Generation */}
            {labTab === 'image' && (
              <div className="space-y-4">
                <section className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-100">
                        Reference-Conditioned Still &amp; Storyboard Generation (Free + Pro)
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        All image models run seamlessly through Online Cloud Studio with Gemini art direction &amp; FFmpeg mastering — no manual API keys required.
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-300">Online Cloud Engine Active</span>
                  </div>

                  <textarea
                    rows={3}
                    value={imgPrompt}
                    onChange={(e) => setImgPrompt(e.target.value)}
                    placeholder="Photorealistic wide portrait in sunlit studio keeping the reference person's exact features and jacket..."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100"
                  />

                  <div className="grid sm:grid-cols-3 gap-3">
                    <label className="block">
                      <span className="text-[11px] text-slate-400">Image Engine</span>
                      <select
                        value={imgModel}
                        onChange={(e) => setImgModel(e.target.value as typeof imgModel)}
                        className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                      >
                        <option value="free-hydrogen-still">Free Studio Still (Gemini 4 + FFmpeg) · FREE</option>
                        <option value="gemini-3.1-flash-lite-image">Nano Banana Flash Image (Cloud Auto)</option>
                        <option value="gemini-nano-banana-3">Nano Banana 3 Mastering (Cloud Auto)</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-400">Aspect Ratio</span>
                      <select
                        value={imgAspect}
                        onChange={(e) => setImgAspect(e.target.value as typeof imgAspect)}
                        className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                      >
                        <option value="16:9">16:9 Cinema</option>
                        <option value="9:16">9:16 Vertical</option>
                        <option value="1:1">1:1 Square</option>
                        <option value="4:3">4:3 Editorial</option>
                        <option value="3:4">3:4 Portrait</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-400">Resolution</span>
                      <select
                        value={imgSize}
                        onChange={(e) => setImgSize(e.target.value as typeof imgSize)}
                        className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                      >
                        <option value="1K">1K Standard</option>
                        <option value="2K">2K High-Res</option>
                      </select>
                    </label>
                  </div>

                  {preservation.referenceAssetIds.length > 0 && !preservation.rightsConfirmed && (
                    <label className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={preservation.rightsConfirmed}
                        onChange={(e) =>
                          setPreservation((p) => ({ ...p, rightsConfirmed: e.target.checked }))
                        }
                        className="accent-sky-400"
                      />
                      <span>Confirm you hold likeness &amp; brand rights for attached reference assets before generating.</span>
                    </label>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={imgLoading || imgPrompt.trim().length < 3}
                      onClick={() => void handleGenerateImage()}
                      className="px-5 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
                    >
                      {imgLoading ? 'Generating Image Still...' : 'Generate Reference Still'}
                    </button>
                    <button
                      type="button"
                      disabled={imgLoading}
                      onClick={() =>
                        void handleGenerateImage(
                          'free-hydrogen-still',
                          imgPrompt.trim() ||
                            concept.trim() ||
                            'Architectural sunlit commercial still, brushed titanium highlights, dramatic shallow depth of field',
                        )
                      }
                      className="px-4 py-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-50 text-emerald-200 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Auto-Prompt &amp; Generate Free Still</span>
                    </button>
                  </div>

                  {imgResult && imgResult.mediaUrl && (
                    <div className="p-3 rounded-lg bg-[#0A0D14] border border-emerald-400/30 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-emerald-300">{imgResult.originalFilename}</p>
                        <div className="flex items-center gap-2">
                          {selectedProjectId && (
                            <button
                              type="button"
                              disabled={pushingAssetId === imgResult.id}
                              onClick={() => void handleAppendAssetToProject(imgResult, 'overlay')}
                              className="px-3 py-1 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
                            >
                              {pushingAssetId === imgResult.id ? 'Adding...' : 'Add to Project Timeline'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setPreservation((prev) => ({
                                ...prev,
                                referenceAssetIds: prev.referenceAssetIds.includes(imgResult.id)
                                  ? prev.referenceAssetIds
                                  : [imgResult.id, ...prev.referenceAssetIds].slice(0, 6),
                              }));
                              setLabTab('video');
                              setVidMode('image-to-video');
                            }}
                            className="px-2.5 py-1 rounded bg-indigo-500/25 hover:bg-indigo-500/35 text-xs text-indigo-200"
                          >
                            Animate in AI Video →
                          </button>
                        </div>
                      </div>
                      <img
                        src={imgResult.mediaUrl}
                        alt={imgResult.originalFilename}
                        className="max-h-80 rounded object-contain bg-black"
                      />
                    </div>
                  )}
                </section>
                {renderReferencePanel()}
              </div>
            )}

            {/* Sub-Tab 4: AI Video Engine */}
            {labTab === 'video' && (
              <div className="space-y-4">
                <section className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-100">
                        AI Video Engine (Free Studio Motion + Gemini Omni)
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Free Studio Video renders instant MP4 H.264 clips from prompts, reference stills (Ken Burns + HUD motion), or source videos with zero billing required.
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-300">Free Video Engine Ready</span>
                  </div>

                  <textarea
                    rows={3}
                    value={vidPrompt}
                    onChange={(e) => setVidPrompt(e.target.value)}
                    placeholder="Describe motion, camera arc, subject action, lighting transitions, and audio ambience..."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100"
                  />

                  <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <label className="block">
                      <span className="text-[11px] text-slate-400">Video Engine</span>
                      <select
                        value={vidModel}
                        onChange={(e) => setVidModel(e.target.value as typeof vidModel)}
                        className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                      >
                        <option value="free-hydrogen-motion">Free Studio Video (FFmpeg + Gemini 4) · FREE</option>
                        <option value="gemini-omni-1.2-flash">Gemini Omni 1.2 Flash (Cloud Auto)</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-400">Generation Mode</span>
                      <select
                        value={vidMode}
                        onChange={(e) => setVidMode(e.target.value as typeof vidMode)}
                        className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                      >
                        <option value="text-to-video">Text to Video</option>
                        <option value="image-to-video">Image / Reference to Video</option>
                        <option value="video-to-video">Video to Video</option>
                        <option value="video-extension">Scene Continuation / Extend</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-400">Aspect Ratio</span>
                      <select
                        value={vidAspect}
                        onChange={(e) => setVidAspect(e.target.value as typeof vidAspect)}
                        className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                      >
                        <option value="16:9">16:9 Landscape</option>
                        <option value="9:16">9:16 Vertical</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-400">Duration (sec)</span>
                      <input
                        type="number"
                        min={3}
                        max={15}
                        value={vidDuration}
                        onChange={(e) => setVidDuration(Number(e.target.value) || 8)}
                        className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs font-mono text-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-400">Resolution</span>
                      <select
                        value={vidResolution}
                        onChange={(e) => setVidResolution(e.target.value as typeof vidResolution)}
                        className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                      >
                        <option value="720p">720p HD</option>
                        <option value="1080p">1080p Full HD</option>
                        <option value="360p">360p Fast Draft</option>
                      </select>
                    </label>
                  </div>

                  {(vidMode === 'video-to-video' || vidMode === 'video-extension') && (
                    <label className="block">
                      <span className="text-[11px] text-slate-400">Source Video Clip to Transform / Extend</span>
                      <select
                        value={vidSourceAssetId}
                        onChange={(e) => setVidSourceAssetId(e.target.value)}
                        className="mt-1 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                      >
                        <option value="">Choose source video...</option>
                        {videoAssets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.originalFilename}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {(preservation.referenceAssetIds.length > 0 || vidSourceAssetId) && !preservation.rightsConfirmed && (
                    <label className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={preservation.rightsConfirmed}
                        onChange={(e) =>
                          setPreservation((p) => ({ ...p, rightsConfirmed: e.target.checked }))
                        }
                        className="accent-sky-400"
                      />
                      <span>Confirm authorization &amp; rights for attached reference media before rendering.</span>
                    </label>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={vidLoading || vidPrompt.trim().length < 3}
                      onClick={() => void handleGenerateOmniVideo()}
                      className="px-5 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
                    >
                      {vidLoading ? 'Rendering AI Video...' : 'Render AI Video'}
                    </button>
                    <button
                      type="button"
                      disabled={vidLoading}
                      onClick={() =>
                        void handleGenerateOmniVideo(
                          'free-hydrogen-motion',
                          vidPrompt.trim() ||
                            concept.trim() ||
                            'Cinematic slow push-in commercial reveal with studio rim lighting and dynamic energy particles',
                        )
                      }
                      className="px-4 py-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-50 text-emerald-200 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Auto-Render Free Video</span>
                    </button>
                  </div>

                  {vidJob && (
                    <div className="p-4 rounded-lg bg-[#0A0D14] border border-white/15 space-y-2 text-xs">
                      <div className="flex justify-between">
                        <span className="font-mono text-slate-300">Job {vidJob.id.slice(0, 8)}</span>
                        <span
                          className={
                            vidJob.status === 'succeeded'
                              ? 'text-emerald-400 font-semibold'
                              : vidJob.status === 'failed'
                                ? 'text-rose-400 font-semibold'
                                : 'text-sky-300'
                          }
                        >
                          {vidJob.status} ({vidJob.progress}%)
                        </span>
                      </div>
                      {vidJob.errorMessage && <p className="text-rose-300">{vidJob.errorMessage}</p>}
                      {vidJob.status === 'succeeded' && vidJob.outputUrl && (
                        <div className="space-y-2.5">
                          <video src={vidJob.outputUrl} controls className="w-full max-h-80 rounded bg-black" />
                          <div className="flex flex-wrap items-center gap-2">
                            {selectedProjectId && vidJob.outputAssetId && (
                              <button
                                type="button"
                                disabled={pushingAssetId === vidJob.outputAssetId}
                                onClick={() => void handleAppendJobAssetToProject(vidJob.outputAssetId!)}
                                className="px-3 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
                              >
                                {pushingAssetId === vidJob.outputAssetId ? 'Adding...' : 'Add to Project Timeline'}
                              </button>
                            )}
                            {selectedProjectId && (
                              <Link
                                to={`/editor/${selectedProjectId}`}
                                className="px-3 py-1.5 rounded bg-white/5 hover:bg-white/10 text-xs text-slate-200"
                              >
                                Open Editor
                              </Link>
                            )}
                            <Link
                              to="/color-studio"
                              className="px-3 py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-xs text-amber-200"
                            >
                              Grade in Color Studio
                            </Link>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>
                {renderReferencePanel()}
              </div>
            )}

            {/* Sub-Tab 5: Music & Score Generator */}
            {labTab === 'music' && (
              <section className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">Commercial Music &amp; Score Generator (Free + Lyria)</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Free Studio Synth and Lyria modes route through Online Cloud Studio to generate 44.1kHz stereo soundtracks with zero manual API keys required.
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-emerald-300">Online Cloud Synth Active</span>
                </div>

                <textarea
                  rows={3}
                  value={musicPrompt}
                  onChange={(e) => setMusicPrompt(e.target.value)}
                  placeholder="Upbeat modern synthwave & acoustic guitar commercial score, 118 BPM, warm analog bass..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100"
                />

                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[11px] text-slate-400">Music Engine</span>
                    <select
                      value={musicModel}
                      onChange={(e) => setMusicModel(e.target.value as typeof musicModel)}
                      className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="free-hydrogen-synth">Free Studio Synth (Gemini 4 + Stereo PCM) · FREE</option>
                      <option value="lyria-3-clip-preview">Lyria 3 Clip 30s (Cloud Auto)</option>
                      <option value="lyria-3-pro-preview">Lyria 3 Pro Arrangement (Cloud Auto)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-400">Visual Mood Reference (Optional Image)</span>
                    <select
                      value={musicRefId}
                      onChange={(e) => setMusicRefId(e.target.value)}
                      className="mt-1 w-full px-2.5 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="">None</option>
                      {referenceCandidateAssets
                        .filter((a) => a.mimeType.startsWith('image/'))
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.originalFilename}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={musicLoading || musicPrompt.trim().length < 3}
                    onClick={() => void handleGenerateMusic()}
                    className="px-5 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
                  >
                    {musicLoading ? 'Composing Soundtrack...' : 'Generate Commercial Music Score'}
                  </button>
                  <button
                    type="button"
                    disabled={musicLoading}
                    onClick={() => void handleGenerateMusic('free-hydrogen-synth', true)}
                    className="px-4 py-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-50 text-emerald-200 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Auto-Compose Free Score → Timeline</span>
                  </button>
                </div>

                {musicResult && musicResult.asset.mediaUrl && (
                  <div className="p-4 rounded-lg bg-[#0A0D14] border border-emerald-400/30 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-emerald-300">{musicResult.asset.originalFilename}</p>
                      <div className="flex items-center gap-2">
                        {selectedProjectId && (
                          <button
                            type="button"
                            disabled={pushingAssetId === musicResult.asset.id}
                            onClick={() => void handleAppendAssetToProject(musicResult.asset, 'audio')}
                            className="px-3 py-1 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
                          >
                            {pushingAssetId === musicResult.asset.id ? 'Adding...' : 'Add to Project Timeline'}
                          </button>
                        )}
                        {selectedProjectId && (
                          <Link
                            to={`/editor/${selectedProjectId}`}
                            className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs text-slate-200"
                          >
                            Open Editor
                          </Link>
                        )}
                      </div>
                    </div>
                    <audio src={musicResult.asset.mediaUrl} controls className="w-full" />
                    {musicResult.lyrics && (
                      <p className="text-xs text-slate-400 whitespace-pre-wrap">{musicResult.lyrics}</p>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </StudioShell>
  );
}
