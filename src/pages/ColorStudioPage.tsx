import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clapperboard,
  Copy,
  Download,
  Image as ImageIcon,
  Palette,
  RefreshCw,
  SplitSquareHorizontal,
  Upload,
} from 'lucide-react';
import { ColorGradingPanel } from '../components/ColorGradingPanel';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { StudioShell } from '../components/StudioShell';
import { api } from '../lib/api';
import {
  DEFAULT_COLOR_GRADE,
  autoBalanceColorGrade,
  buildFfmpegColorFilters,
  clamp,
  computeChannelTransferTable,
  computeHistogramFromImageData,
  normalizeColorGrade,
  type ColorScopeHistogram,
} from '../lib/colorGrading';
import { exportColorGradeToCubeLut } from '../lib/cubeLut';
import {
  buildEditorUrl,
  extractEditableClipsFromTimeline,
  findPreferredClip,
  resolveActiveProjectId,
} from '../lib/studioNavigation';
import {
  DEFAULT_PRODUCTION_BIBLE,
  normalizeProductionBible,
  type ProductionBible,
} from '../lib/workflows';
import { COLOR_LUT_PRESETS, updateClipProperties } from '../lib/timeline';
import { useAuthStore } from '../stores/authStore';
import { useStudioContextStore } from '../stores/studioContextStore';
import type { ClipColorGrade, MediaAssetRecord, ProjectRecord } from '../types/studio';

type ReferenceSceneId = 'portrait' | 'neon' | 'alpine' | 'product';

const REFERENCE_SCENES: Array<{ id: ReferenceSceneId; label: string }> = [
  { id: 'portrait', label: 'Portrait & Skin' },
  { id: 'neon', label: 'Cyber Neon' },
  { id: 'alpine', label: 'Alpine Daylight' },
  { id: 'product', label: 'Luxury Product' },
];

const CANVAS_W = 640;
const CANVAS_H = 360;

function drawReferenceScene(ctx: CanvasRenderingContext2D, sceneId: ReferenceSceneId) {
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

  if (sceneId === 'portrait') {
    const bg = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
    bg.addColorStop(0, '#0D1322');
    bg.addColorStop(0.55, '#1D283A');
    bg.addColorStop(1, '#36231C');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    const rim = ctx.createRadialGradient(430, 120, 12, 430, 120, 210);
    rim.addColorStop(0, 'rgba(255, 224, 178, 0.92)');
    rim.addColorStop(0.45, 'rgba(234, 148, 86, 0.35)');
    rim.addColorStop(1, 'rgba(13, 19, 34, 0)');
    ctx.fillStyle = rim;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    const cool = ctx.createRadialGradient(130, 220, 20, 130, 220, 240);
    cool.addColorStop(0, 'rgba(56, 189, 248, 0.25)');
    cool.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = cool;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.ellipse(315, 345, 115, 95, 0, Math.PI, 0);
    ctx.fill();

    const skinGrad = ctx.createRadialGradient(332, 142, 10, 315, 155, 76);
    skinGrad.addColorStop(0, '#F7D2B6');
    skinGrad.addColorStop(0.55, '#D69974');
    skinGrad.addColorStop(1, '#6C4232');
    ctx.fillStyle = skinGrad;
    ctx.beginPath();
    ctx.ellipse(315, 155, 58, 72, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 248, 238, 0.45)';
    ctx.beginPath();
    ctx.ellipse(336, 134, 14, 20, -0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (sceneId === 'neon') {
    const bg = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    bg.addColorStop(0, '#060814');
    bg.addColorStop(0.65, '#121034');
    bg.addColorStop(1, '#091524');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    const buildings = [
      [35, 90, 75, 210],
      [125, 55, 90, 245],
      [235, 110, 82, 190],
      [338, 42, 105, 258],
      [460, 85, 85, 215],
      [558, 120, 62, 180],
    ];
    for (const [bx, by, bw, bh] of buildings) {
      ctx.fillStyle = '#0D1322';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = 'rgba(148,163,184,0.12)';
      ctx.strokeRect(bx, by, bw, bh);
    }

    const magBloom = ctx.createRadialGradient(210, 140, 10, 210, 140, 140);
    magBloom.addColorStop(0, 'rgba(236, 72, 153, 0.92)');
    magBloom.addColorStop(0.5, 'rgba(168, 85, 247, 0.35)');
    magBloom.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = magBloom;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    const cyanBloom = ctx.createRadialGradient(435, 165, 10, 435, 165, 150);
    cyanBloom.addColorStop(0, 'rgba(34, 211, 238, 0.9)');
    cyanBloom.addColorStop(0.5, 'rgba(14, 165, 233, 0.35)');
    cyanBloom.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = cyanBloom;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.fillStyle = '#070B14';
    ctx.fillRect(0, 285, CANVAS_W, 75);
    const refCyan = ctx.createLinearGradient(0, 285, 0, 360);
    refCyan.addColorStop(0, 'rgba(34,211,238,0.45)');
    refCyan.addColorStop(1, 'rgba(6,8,20,0)');
    ctx.fillStyle = refCyan;
    ctx.fillRect(390, 288, 95, 65);
    const refMag = ctx.createLinearGradient(0, 285, 0, 360);
    refMag.addColorStop(0, 'rgba(236,72,153,0.42)');
    refMag.addColorStop(1, 'rgba(6,8,20,0)');
    ctx.fillStyle = refMag;
    ctx.fillRect(170, 288, 95, 65);
  } else if (sceneId === 'alpine') {
    const sky = ctx.createLinearGradient(0, 0, 0, 230);
    sky.addColorStop(0, '#1D4ED8');
    sky.addColorStop(0.55, '#60A5FA');
    sky.addColorStop(1, '#FDE68A');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, CANVAS_W, 240);

    const sun = ctx.createRadialGradient(485, 105, 8, 485, 105, 130);
    sun.addColorStop(0, '#FFFFFF');
    sun.addColorStop(0.25, 'rgba(254, 240, 138, 0.85)');
    sun.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(0, 240);
    ctx.lineTo(120, 145);
    ctx.lineTo(255, 220);
    ctx.lineTo(395, 128);
    ctx.lineTo(540, 205);
    ctx.lineTo(CANVAS_W, 165);
    ctx.lineTo(CANVAS_W, 300);
    ctx.lineTo(0, 300);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.moveTo(395, 128);
    ctx.lineTo(445, 162);
    ctx.lineTo(408, 175);
    ctx.lineTo(375, 158);
    ctx.closePath();
    ctx.fill();

    const ground = ctx.createLinearGradient(0, 230, 0, CANVAS_H);
    ground.addColorStop(0, '#14532D');
    ground.addColorStop(1, '#052E16');
    ctx.fillStyle = ground;
    ctx.fillRect(0, 245, CANVAS_W, 115);
  } else {
    const bg = ctx.createRadialGradient(320, 150, 20, 320, 180, 360);
    bg.addColorStop(0, '#272D3D');
    bg.addColorStop(0.6, '#111622');
    bg.addColorStop(1, '#05070B');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    const ped = ctx.createLinearGradient(190, 240, 450, 240);
    ped.addColorStop(0, '#0A0D14');
    ped.addColorStop(0.35, '#2A3346');
    ped.addColorStop(0.55, '#475569');
    ped.addColorStop(1, '#080B11');
    ctx.fillStyle = ped;
    ctx.fillRect(205, 232, 230, 95);
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.ellipse(320, 232, 115, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    const ring = ctx.createLinearGradient(255, 85, 385, 220);
    ring.addColorStop(0, '#F8FAFC');
    ring.addColorStop(0.35, '#94A3B8');
    ring.addColorStop(0.7, '#38BDF8');
    ring.addColorStop(1, '#0F172A');
    ctx.strokeStyle = ring;
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(320, 152, 58, 0, Math.PI * 2);
    ctx.stroke();

    const gold = ctx.createRadialGradient(305, 138, 4, 320, 152, 34);
    gold.addColorStop(0, '#FFFBEB');
    gold.addColorStop(0.5, '#F59E0B');
    gold.addColorStop(1, '#78350F');
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.arc(320, 152, 30, 0, Math.PI * 2);
    ctx.fill();
  }

  const swatches = ['#0A0D14', '#475569', '#E2E8F0', '#EF4444', '#22C55E', '#3B82F6', '#F59E0B'];
  const swW = 24;
  const swH = 12;
  const startX = 16;
  const startY = CANVAS_H - 22;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(startX - 4, startY - 4, swatches.length * (swW + 3) + 5, swH + 8);
  swatches.forEach((hex, idx) => {
    ctx.fillStyle = hex;
    ctx.fillRect(startX + idx * (swW + 3), startY, swW, swH);
  });
}

export function ColorStudioPage() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlProjectId = searchParams.get('projectId') || '';
  const urlClipId = searchParams.get('clipId') || '';

  const {
    activeProjectId: storedProjectId,
    activeClipId: storedClipId,
    setActiveProjectId,
    setActiveClipId,
    syncProjects,
    upsertProject,
  } = useStudioContextStore();

  const [colorGrade, setColorGrade] = useState<ClipColorGrade>({ ...DEFAULT_COLOR_GRADE });
  const [blurAmount, setBlurAmount] = useState(0);
  const [bypassed, setBypassed] = useState(false);
  const [sceneId, setSceneId] = useState<ReferenceSceneId>('portrait');
  const [customImageUrl, setCustomImageUrl] = useState<string | null>(null);
  const [splitEnabled, setSplitEnabled] = useState(true);
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [copiedFfmpeg, setCopiedFfmpeg] = useState(false);

  // Cloud SQL project, media assets & Continuity Bible sync state
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [projectAssets, setProjectAssets] = useState<MediaAssetRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState(urlProjectId || storedProjectId);
  const [selectedClipId, setSelectedClipId] = useState(urlClipId || storedClipId);
  const [bible, setBible] = useState<ProductionBible>(DEFAULT_PRODUCTION_BIBLE);
  const [savingBrandLut, setSavingBrandLut] = useState(false);
  const [applyingClip, setApplyingClip] = useState(false);
  const [applyNotice, setApplyNotice] = useState<string | null>(null);
  const lastHydratedClipKeyRef = useRef<string>('');

  const monitorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gradedPixelsRef = useRef<Uint8ClampedArray | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [scopeStats, setScopeStats] = useState<ColorScopeHistogram | null>(null);
  const [sourceVersion, setSourceVersion] = useState(0);
  const [gradeVersion, setGradeVersion] = useState(0);

  // Load Cloud SQL projects & Continuity Bible for signed-in users
  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.all([
      api.listProjects(),
      api.getBible().catch(() => ({ bible: DEFAULT_PRODUCTION_BIBLE })),
    ])
      .then(([res, bibleRes]) => {
        if (!active) return;
        setProjects(res.projects);
        setBible(normalizeProductionBible(bibleRes.bible));
        const resolved = syncProjects(res.projects, urlProjectId || storedProjectId);
        if (resolved) {
          setSelectedProjectId(resolved);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, urlProjectId]);

  // Keep URL query sync if sidebar project selector changes ?projectId=
  useEffect(() => {
    if (!urlProjectId || projects.length === 0) return;
    const valid = resolveActiveProjectId(urlProjectId, selectedProjectId, projects);
    if (valid && valid !== selectedProjectId) {
      setSelectedProjectId(valid);
    }
  }, [urlProjectId, projects]);

  // Fetch assets belonging to the selected project so clip stills can load directly into the monitor
  useEffect(() => {
    if (!user || !selectedProjectId) {
      setProjectAssets([]);
      return;
    }
    let active = true;
    api
      .listAssets(selectedProjectId, { limit: 60 })
      .then((res) => {
        if (active) setProjectAssets(res.assets);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, selectedProjectId]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  );

  const projectClips = useMemo(
    () => extractEditableClipsFromTimeline(activeProject?.timelineJson),
    [activeProject],
  );

  // Resolve preferred clip whenever project or URL clipId changes, and hydrate its live grade into the deck
  useEffect(() => {
    if (!activeProject) return;
    const preferred = findPreferredClip(
      activeProject.timelineJson,
      urlClipId || selectedClipId || storedClipId,
    );
    if (!preferred) {
      setSelectedClipId('');
      return;
    }
    if (preferred.id !== selectedClipId) {
      setSelectedClipId(preferred.id);
      setActiveClipId(preferred.id);
    }
    const hydrateKey = `${activeProject.id}:${preferred.id}`;
    if (lastHydratedClipKeyRef.current !== hydrateKey) {
      lastHydratedClipKeyRef.current = hydrateKey;
      setColorGrade(normalizeColorGrade(preferred.colorGrade));
      setBlurAmount(preferred.blurAmount);
      setBypassed(false);
      if (urlClipId === preferred.id) {
        setApplyNotice(`Loaded color grade from timeline clip "${preferred.name}".`);
      }
    }
  }, [activeProject, urlClipId, storedClipId]);

  const selectedClipSummary = useMemo(
    () => projectClips.find((c) => c.id === selectedClipId) ?? null,
    [projectClips, selectedClipId],
  );

  const selectedClipPreviewStillUrl = useMemo(() => {
    if (!selectedClipSummary?.assetId) return null;
    const asset = projectAssets.find((a) => a.id === selectedClipSummary.assetId);
    if (!asset) return null;
    if (asset.thumbnailUrl) return asset.thumbnailUrl;
    if (asset.mimeType.startsWith('image/') && asset.mediaUrl) return asset.mediaUrl;
    return null;
  }, [selectedClipSummary, projectAssets]);

  // If linked from Editor onto a specific clip that has a still/thumbnail, load it automatically
  useEffect(() => {
    if (!urlClipId || !selectedClipPreviewStillUrl) return;
    setCustomImageUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return selectedClipPreviewStillUrl;
    });
  }, [urlClipId, selectedClipPreviewStillUrl]);

  const handleLoadClipStillToMonitor = () => {
    if (!selectedClipPreviewStillUrl) return;
    setCustomImageUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return selectedClipPreviewStillUrl;
    });
    setApplyNotice(`Loaded frame still from "${selectedClipSummary?.name || 'selected clip'}".`);
  };

  const handleSelectProject = (nextId: string) => {
    lastHydratedClipKeyRef.current = '';
    setSelectedProjectId(nextId);
    setActiveProjectId(nextId);
    const nextParams = new URLSearchParams(searchParams);
    if (nextId) nextParams.set('projectId', nextId);
    else nextParams.delete('projectId');
    nextParams.delete('clipId');
    setSearchParams(nextParams, { replace: true });
  };

  const handleSelectClip = (nextClipId: string) => {
    setSelectedClipId(nextClipId);
    setActiveClipId(nextClipId);
    const match = projectClips.find((c) => c.id === nextClipId);
    if (match && activeProject) {
      lastHydratedClipKeyRef.current = `${activeProject.id}:${match.id}`;
      setColorGrade(normalizeColorGrade(match.colorGrade));
      setBlurAmount(match.blurAmount);
      setBypassed(false);
      setApplyNotice(`Loaded grade & blur settings from "${match.name}".`);
    }
    const nextParams = new URLSearchParams(searchParams);
    if (nextClipId) nextParams.set('clipId', nextClipId);
    else nextParams.delete('clipId');
    setSearchParams(nextParams, { replace: true });
  };

  const handleReloadClipGrade = () => {
    if (!selectedClipSummary) return;
    setColorGrade(normalizeColorGrade(selectedClipSummary.colorGrade));
    setBlurAmount(selectedClipSummary.blurAmount);
    setBypassed(false);
    setApplyNotice(`Synced deck back to timeline clip "${selectedClipSummary.name}".`);
  };

  // Render clean ungraded plate into offscreen source canvas whenever scene or upload changes
  useEffect(() => {
    if (!sourceCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = CANVAS_W;
      c.height = CANVAS_H;
      sourceCanvasRef.current = c;
    }
    const srcCanvas = sourceCanvasRef.current;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return;

    if (!customImageUrl) {
      drawReferenceScene(srcCtx, sceneId);
      setSourceVersion((v) => v + 1);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      srcCtx.fillStyle = '#05070B';
      srcCtx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      const scale = Math.min(CANVAS_W / img.width, CANVAS_H / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      srcCtx.drawImage(img, (CANVAS_W - dw) / 2, (CANVAS_H - dh) / 2, dw, dh);
      setSourceVersion((v) => v + 1);
    };
    img.onerror = () => {
      if (cancelled) return;
      drawReferenceScene(srcCtx, sceneId);
      setSourceVersion((v) => v + 1);
    };
    img.src = customImageUrl;
    return () => {
      cancelled = true;
    };
  }, [sceneId, customImageUrl]);

  // Stage 1: Recompute 256-step RGB LUT pixels + live histogram scopes only when grade/source changes
  useEffect(() => {
    const srcCanvas = sourceCanvasRef.current;
    if (!srcCanvas) return;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return;

    const srcImage = srcCtx.getImageData(0, 0, CANVAS_W, CANVAS_H);
    const src = srcImage.data;

    const activeGrade = bypassed ? DEFAULT_COLOR_GRADE : normalizeColorGrade(colorGrade);
    const rTable = computeChannelTransferTable(activeGrade, 'r', 256);
    const gTable = computeChannelTransferTable(activeGrade, 'g', 256);
    const bTable = computeChannelTransferTable(activeGrade, 'b', 256);

    const bri = activeGrade.brightness;
    const con = activeGrade.contrast;
    const sat = activeGrade.saturation;

    const rLut = new Uint8ClampedArray(256);
    const gLut = new Uint8ClampedArray(256);
    const bLut = new Uint8ClampedArray(256);

    for (let i = 0; i < 256; i++) {
      const applyScalar = (v: number) => {
        const afterBri = v + bri;
        const afterCon = (afterBri - 0.5) * con + 0.5;
        return clamp(afterCon, 0, 1);
      };
      rLut[i] = Math.round(rTable[Math.round(applyScalar(i / 255) * 255)] * 255);
      gLut[i] = Math.round(gTable[Math.round(applyScalar(i / 255) * 255)] * 255);
      bLut[i] = Math.round(bTable[Math.round(applyScalar(i / 255) * 255)] * 255);
    }

    const graded =
      gradedPixelsRef.current && gradedPixelsRef.current.length === src.length
        ? gradedPixelsRef.current
        : new Uint8ClampedArray(src.length);
    const applySat = Math.abs(sat - 1) > 0.004;

    for (let idx = 0; idx < src.length; idx += 4) {
      let gr = rLut[src[idx]];
      let gg = gLut[src[idx + 1]];
      let gb = bLut[src[idx + 2]];

      if (applySat) {
        const luma = 0.2126 * gr + 0.7152 * gg + 0.0722 * gb;
        gr = clamp(luma + (gr - luma) * sat, 0, 255);
        gg = clamp(luma + (gg - luma) * sat, 0, 255);
        gb = clamp(luma + (gb - luma) * sat, 0, 255);
      }

      graded[idx] = gr;
      graded[idx + 1] = gg;
      graded[idx + 2] = gb;
      graded[idx + 3] = 255;
    }

    gradedPixelsRef.current = graded;
    setGradeVersion((v) => v + 1);

    const stats = computeHistogramFromImageData(graded, 64);
    setScopeStats(stats);

    const scopeCanvas = scopeCanvasRef.current;
    if (scopeCanvas) {
      const sCtx = scopeCanvas.getContext('2d');
      if (sCtx) {
        const sw = scopeCanvas.width;
        const sh = scopeCanvas.height;
        sCtx.fillStyle = '#06090F';
        sCtx.fillRect(0, 0, sw, sh);

        sCtx.strokeStyle = 'rgba(148,163,184,0.14)';
        sCtx.lineWidth = 1;
        for (let i = 1; i < 4; i++) {
          const gx = (sw * i) / 4;
          const gy = (sh * i) / 4;
          sCtx.beginPath();
          sCtx.moveTo(gx, 0);
          sCtx.lineTo(gx, sh);
          sCtx.stroke();
          sCtx.beginPath();
          sCtx.moveTo(0, gy);
          sCtx.lineTo(sw, gy);
          sCtx.stroke();
        }

        const drawChannel = (bins: number[], stroke: string, fill: string) => {
          sCtx.beginPath();
          sCtx.moveTo(0, sh);
          for (let i = 0; i < bins.length; i++) {
            const x = (i / (bins.length - 1)) * sw;
            const y = sh - bins[i] * (sh - 6);
            sCtx.lineTo(x, y);
          }
          sCtx.lineTo(sw, sh);
          sCtx.closePath();
          sCtx.fillStyle = fill;
          sCtx.fill();
          sCtx.strokeStyle = stroke;
          sCtx.lineWidth = 1.5;
          sCtx.stroke();
        };

        sCtx.globalCompositeOperation = 'lighter';
        drawChannel(stats.r, 'rgba(248,113,113,0.9)', 'rgba(248,113,113,0.2)');
        drawChannel(stats.g, 'rgba(74,222,128,0.9)', 'rgba(74,222,128,0.2)');
        drawChannel(stats.b, 'rgba(96,165,250,0.9)', 'rgba(96,165,250,0.2)');
        sCtx.globalCompositeOperation = 'source-over';
        drawChannel(stats.master, 'rgba(248,250,252,0.75)', 'rgba(255,255,255,0.06)');
      }
    }
  }, [colorGrade, bypassed, sourceVersion]);

  // Stage 2: Composite raw/graded split wipe + optical halation at 60fps without recalculating LUT or scopes
  useEffect(() => {
    const srcCanvas = sourceCanvasRef.current;
    const dstCanvas = monitorCanvasRef.current;
    const graded = gradedPixelsRef.current;
    if (!srcCanvas || !dstCanvas || !graded) return;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    const dstCtx = dstCanvas.getContext('2d');
    if (!srcCtx || !dstCtx) return;

    const out = dstCtx.createImageData(CANVAS_W, CANVAS_H);
    const dst = out.data;

    if (!splitEnabled || splitRatio <= 0) {
      dst.set(graded);
    } else {
      const src = srcCtx.getImageData(0, 0, CANVAS_W, CANVAS_H).data;
      const splitCol = Math.min(CANVAS_W, Math.max(0, Math.round(CANVAS_W * splitRatio)));
      const splitByteCol = splitCol * 4;
      const rowBytes = CANVAS_W * 4;
      for (let y = 0; y < CANVAS_H; y++) {
        const rowOffset = y * rowBytes;
        dst.set(src.subarray(rowOffset, rowOffset + splitByteCol), rowOffset);
        dst.set(graded.subarray(rowOffset + splitByteCol, rowOffset + rowBytes), rowOffset + splitByteCol);
      }
    }

    dstCtx.putImageData(out, 0, 0);

    if (!bypassed && blurAmount > 0.15) {
      dstCtx.save();
      dstCtx.filter = `blur(${blurAmount.toFixed(1)}px)`;
      dstCtx.globalAlpha = 0.28;
      dstCtx.drawImage(dstCanvas, 0, 0);
      dstCtx.restore();
    }
  }, [gradeVersion, blurAmount, bypassed, splitEnabled, splitRatio]);

  const ffmpegFilters = useMemo(() => buildFfmpegColorFilters(colorGrade), [colorGrade]);

  const handleUploadStill = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setCustomImageUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return url;
    });
  };

  const handleDownloadGradedPng = () => {
    const canvas = monitorCanvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `graded-frame-${colorGrade.lutId || 'custom'}.png`;
    a.click();
  };

  const handleDownloadCubeLut = () => {
    const title = colorGrade.lutId || 'Studio Grade';
    const cube = exportColorGradeToCubeLut(colorGrade, title, 17);
    const blob = new Blob([cube], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.cube`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setApplyNotice(`Exported 17×17×17 .cube LUT (${title}).`);
  };

  const handleApplyToProjectClip = async (openEditorAfter = false) => {
    if (!activeProject || !selectedClipId) return;
    setApplyingClip(true);
    setApplyNotice(null);
    try {
      const nextTimeline = updateClipProperties(activeProject.timelineJson, selectedClipId, {
        colorGrade: normalizeColorGrade(colorGrade),
        blurAmount,
      });
      const res = await api.updateProject(activeProject.id, {
        timelineJson: nextTimeline,
      });
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
      upsertProject(res.project);
      setActiveClipId(selectedClipId);
      if (openEditorAfter) {
        navigate(
          buildEditorUrl(res.project.id, {
            clipId: selectedClipId,
            inspectorTab: 'color',
          }),
        );
        return;
      }
      setApplyNotice(`Saved grade directly to "${activeProject.name}" timeline clip.`);
    } catch (err) {
      setApplyNotice(err instanceof Error ? err.message : 'Failed to apply grade to clip.');
    } finally {
      setApplyingClip(false);
    }
  };

  const handleCopyFfmpeg = async () => {
    const cmd = ffmpegFilters.length > 0 ? ffmpegFilters.join(',') : 'null';
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedFfmpeg(true);
      setTimeout(() => setCopiedFfmpeg(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const preferredBrandLut = useMemo(
    () =>
      bible.systemRules?.preferredLutId
        ? COLOR_LUT_PRESETS.find((l) => l.id === bible.systemRules?.preferredLutId) ?? null
        : null,
    [bible],
  );

  const handleLoadBrandLook = () => {
    setBypassed(false);
    if (preferredBrandLut) {
      setColorGrade(normalizeColorGrade(preferredBrandLut.colorGrade));
      setBlurAmount(preferredBrandLut.blurAmount ?? 0);
      setApplyNotice(`Loaded global Brand Look "${preferredBrandLut.name}" for ${bible.brandKit.brandName}.`);
      return;
    }
    const balanced = autoBalanceColorGrade(scopeStats);
    setColorGrade(balanced);
    setApplyNotice(`No preferred LUT pinned yet — balanced live scopes for ${bible.brandKit.brandName}.`);
  };

  const handleSetAsGlobalBrandLook = async () => {
    const targetLutId = colorGrade.lutId || COLOR_LUT_PRESETS[0].id;
    const matchedPreset = COLOR_LUT_PRESETS.find((l) => l.id === targetLutId) ?? COLOR_LUT_PRESETS[0];
    setSavingBrandLut(true);
    setApplyNotice(null);
    try {
      const nextBible = normalizeProductionBible({
        ...bible,
        systemRules: {
          ...(bible.systemRules ?? {}),
          preferredLutId: matchedPreset.id,
        } as ProductionBible['systemRules'],
      });
      const res = await api.saveBible(nextBible);
      setBible(normalizeProductionBible(res.bible));
      setApplyNotice(
        `Saved "${matchedPreset.name}" as global Brand Look across Workflows & Editor Auto-Grade.`,
      );
    } catch (err) {
      setApplyNotice(err instanceof Error ? err.message : 'Sign in to save global Brand Look.');
    } finally {
      setSavingBrandLut(false);
    }
  };

  const body = (
    <div className="space-y-4">
      {applyNotice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/35 text-xs text-emerald-200 flex items-center justify-between gap-2">
          <span>{applyNotice}</span>
          <button
            type="button"
            onClick={() => setApplyNotice(null)}
            className="text-slate-300 hover:text-white text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Cinema Reference Monitor + Live RGB Scopes */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 min-w-0 p-3.5 rounded-xl bg-[#0D121D] border border-white/10 space-y-3">
          {/* Monitor Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {REFERENCE_SCENES.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    setCustomImageUrl((prev) => {
                      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
                      return null;
                    });
                    setSceneId(sc.id);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors border ${
                    !customImageUrl && sceneId === sc.id
                      ? 'bg-sky-500/20 border-sky-400/45 text-sky-200'
                      : 'bg-[#090C12] border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleUploadStill}
                className="hidden"
              />
              {selectedClipPreviewStillUrl && (
                <button
                  type="button"
                  onClick={handleLoadClipStillToMonitor}
                  className="px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 text-[11px] font-medium text-indigo-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Load Clip Still</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Load Reference Still</span>
              </button>
              <button
                type="button"
                aria-pressed={splitEnabled}
                onClick={() => setSplitEnabled((s) => !s)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                  splitEnabled
                    ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                    : 'bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                <SplitSquareHorizontal className="w-3.5 h-3.5" />
                <span>A/B Wipe</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCubeLut}
                className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200 text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .cube</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadGradedPng}
                className="px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export PNG</span>
              </button>
            </div>
          </div>

          {/* Reference Monitor Canvas with Split-Wipe Line */}
          <div className="relative rounded-lg overflow-hidden border border-white/15 bg-black aspect-video">
            <canvas
              ref={monitorCanvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              className="w-full h-full object-contain block"
            />
            {splitEnabled && (
              <>
                <div
                  aria-hidden="true"
                  style={{ left: `${splitRatio * 100}%` }}
                  className="absolute inset-y-0 w-0.5 bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.9)] pointer-events-none"
                />
                <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/70 text-[10px] font-mono text-slate-300 pointer-events-none">
                  ORIGINAL
                </span>
                <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/70 text-[10px] font-mono text-amber-300 pointer-events-none">
                  {bypassed ? 'BYPASSED' : 'GRADED'}
                </span>
              </>
            )}
          </div>

          {splitEnabled && (
            <label className="flex items-center gap-3 text-[11px] text-slate-400">
              <span className="whitespace-nowrap">Before / After Wipe</span>
              <input
                type="range"
                aria-label="Before and after split wipe position"
                min={0.05}
                max={0.95}
                step={0.01}
                value={splitRatio}
                onChange={(e) => setSplitRatio(Number(e.target.value))}
                className="flex-1 accent-amber-400"
              />
              <span className="font-mono tabular-nums text-slate-200 w-10 text-right">
                {Math.round(splitRatio * 100)}%
              </span>
            </label>
          )}
        </div>

        {/* Right Scope & Export Stack */}
        <div className="lg:col-span-4 min-w-0 space-y-4 flex flex-col">
          {/* Live RGB & Luminance Histogram Scope */}
          <div className="p-3.5 rounded-xl bg-[#0D121D] border border-white/10 space-y-2.5 flex-1">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-200">
                RGB &amp; Luma Waveform Histogram
              </h2>
              <span className="text-[10px] font-mono text-slate-400">Rec.709 sRGB</span>
            </div>
            <canvas
              ref={scopeCanvasRef}
              width={320}
              height={150}
              aria-label="Live RGB and luminance color histogram scope"
              className="w-full h-36 rounded-lg border border-white/10 bg-[#06090F]"
            />
            {scopeStats && (
              <div className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                <div className="p-2 rounded bg-[#090C12] border border-white/10">
                  <div className="text-[10px] text-slate-500">Avg Luma</div>
                  <div className="text-slate-100 font-semibold">{scopeStats.avgLuma}%</div>
                </div>
                <div className="p-2 rounded bg-[#090C12] border border-white/10">
                  <div className="text-[10px] text-slate-500">Shadow Clip</div>
                  <div className={scopeStats.shadowClipPct > 5 ? 'text-amber-300 font-semibold' : 'text-slate-100'}>
                    {scopeStats.shadowClipPct}%
                  </div>
                </div>
                <div className="p-2 rounded bg-[#090C12] border border-white/10">
                  <div className="text-[10px] text-slate-500">Peak Clip</div>
                  <div className={scopeStats.highlightClipPct > 5 ? 'text-rose-300 font-semibold' : 'text-slate-100'}>
                    {scopeStats.highlightClipPct}%
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* FFmpeg Pipeline Filter String & Timeline Sync */}
          <div className="p-3.5 rounded-xl bg-[#0D121D] border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-200">Cloud FFmpeg Parity Filter</h2>
              <button
                type="button"
                onClick={() => void handleCopyFfmpeg()}
                className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-slate-200 inline-flex items-center gap-1"
              >
                {copiedFfmpeg ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedFfmpeg ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="p-2 rounded bg-[#06090F] border border-white/10 text-[10px] font-mono text-sky-300 whitespace-pre-wrap break-all max-h-24 overflow-y-auto">
              {ffmpegFilters.length > 0 ? ffmpegFilters.join(',\n') : 'Neutral bypass (no color transform)'}
            </pre>

            {user && projects.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[10px] text-slate-400">Project</span>
                    <select
                      aria-label="Color target project"
                      value={selectedProjectId}
                      onChange={(e) => handleSelectProject(e.target.value)}
                      className="mt-0.5 w-full px-2 py-1 rounded bg-[#090C12] border border-white/15 text-[11px] text-slate-100"
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-slate-400">Timeline Clip</span>
                    <select
                      aria-label="Color target timeline clip"
                      value={selectedClipId}
                      onChange={(e) => handleSelectClip(e.target.value)}
                      disabled={projectClips.length === 0}
                      className="mt-0.5 w-full px-2 py-1 rounded bg-[#090C12] border border-white/15 text-[11px] text-slate-100 disabled:opacity-50"
                    >
                      {projectClips.length === 0 ? (
                        <option value="">No media clips yet</option>
                      ) : (
                        projectClips.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.displayLabel}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                </div>
                {projectClips.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={applyingClip || !selectedClipId}
                        onClick={() => void handleApplyToProjectClip(false)}
                        className="flex-1 py-1.5 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-50 border border-white/15 text-slate-100 text-[11px] font-semibold"
                      >
                        {applyingClip ? 'Saving...' : 'Save Grade'}
                      </button>
                      <button
                        type="button"
                        disabled={applyingClip || !selectedClipId}
                        onClick={() => void handleApplyToProjectClip(true)}
                        className="flex-1 py-1.5 px-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 text-[11px] font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <Clapperboard className="w-3.5 h-3.5" />
                        <span>Apply &amp; Open Editor</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleReloadClipGrade}
                      className="w-full py-1 px-2 rounded bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 text-[10px] text-slate-300 inline-flex items-center justify-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Reload Saved Grade From Clip</span>
                    </button>
                  </div>
                ) : (
                  <Link
                    to={selectedProjectId ? buildEditorUrl(selectedProjectId) : '/dashboard'}
                    className="w-full py-1.5 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-200 text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>Add Clips in Open Editor</span>
                  </Link>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-slate-400">Continuity Brand Look</span>
                <span className="font-mono text-emerald-300">
                  {preferredBrandLut ? preferredBrandLut.name : 'Dynamic Scope Balance'}
                </span>
              </div>
              <div className={user ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-1'}>
                <button
                  type="button"
                  onClick={handleLoadBrandLook}
                  className="py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-200"
                >
                  Load Brand Look
                </button>
                {user && (
                  <button
                    type="button"
                    disabled={savingBrandLut}
                    onClick={() => void handleSetAsGlobalBrandLook()}
                    className="py-1.5 px-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 disabled:opacity-50 text-[11px] font-semibold text-emerald-200"
                  >
                    {savingBrandLut ? 'Saving...' : 'Set Global Look'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main DaVinci-Style Color Grading Deck */}
      <div className="p-4 rounded-xl bg-[#0D121D] border border-white/10">
        <ColorGradingPanel
          colorGrade={colorGrade}
          blurAmount={blurAmount}
          histogramOverlay={scopeStats?.master ?? null}
          bypassed={bypassed}
          onToggleBypass={() => setBypassed((b) => !b)}
          onAutoGrade={() => {
            setBypassed(false);
            setColorGrade(autoBalanceColorGrade(scopeStats));
            setApplyNotice('Auto-balanced exposure, shadow contrast, and RGB neutral temperature from live scopes.');
          }}
          onChange={(patch) => {
            setColorGrade(patch.colorGrade);
            if (typeof patch.blurAmount === 'number') {
              setBlurAmount(patch.blurAmount);
            }
          }}
        />
      </div>
    </div>
  );

  if (user) {
    return (
      <StudioShell
        title="Color Grading Studio"
        subtitle="Lift, Gamma, Gain wheels, cinema LUT presets, Master & RGB spline curves, and Rec.709 waveform scopes"
        action={
          selectedProjectId ? (
            <Link
              to={buildEditorUrl(selectedProjectId, {
                clipId: selectedClipId || undefined,
                inspectorTab: 'color',
              })}
              className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Clapperboard className="w-3.5 h-3.5" />
              <span>Open Editor</span>
            </Link>
          ) : null
        }
      >
        {body}
      </StudioShell>
    );
  }

  return (
    <div className="min-h-screen bg-[#090C12] text-slate-100 flex flex-col">
      <header className="h-14 px-4 sm:px-6 border-b border-white/10 bg-[#0A0E17] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300"
            aria-label="Back to home"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-amber-400 to-rose-500 flex items-center justify-center text-slate-950 shrink-0">
              <Palette className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h1 className="text-sm font-semibold text-slate-100 truncate">
                Cinema Color Grading Studio
              </h1>
              <p className="text-[11px] text-slate-400 truncate hidden sm:block">
                Lift, Gamma &amp; Gain Wheels · LUT Presets · Master &amp; RGB Spline Curves · Live Scopes
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact />
          <Link
            to="/auth"
            className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>Sign In to Sync Clips</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{body}</main>
    </div>
  );
}
