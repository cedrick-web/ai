import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Grid3X3,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { buildSvgCurveTables, normalizeColorGrade } from '../lib/colorGrading';
import {
  evaluateAudioVolumeAtFrame,
  evaluateClipAtFrame,
  evaluateMusicDuckingFactor,
  framesToSeconds,
  framesToTimecode,
  getClipDurationFrames,
  getSequenceDurationFrames,
} from '../lib/timeline';
import type { MediaAssetRecord, TimelineClip, TimelineDocument } from '../types/studio';

interface PreviewPlayerProps {
  timeline: TimelineDocument;
  assets: MediaAssetRecord[];
  playheadFrame: number;
  isPlaying: boolean;
  playbackSpeed: 0.5 | 1 | 2;
  safeZones?: boolean;
  onToggleSafeZones?: () => void;
  mutedMaster?: boolean;
  onToggleMute?: () => void;
  onChangeSequenceAspect?: (width: number, height: number) => void;
  onPlayPause: () => void;
  onSeekFrame: (frame: number) => void;
  onSpeedChange: (speed: 0.5 | 1 | 2) => void;
}

const ASPECT_QUICK_MODES = [
  { label: '16:9', width: 1280, height: 720 },
  { label: '9:16', width: 1080, height: 1920 },
  { label: '1:1', width: 1080, height: 1080 },
  { label: '21:9', width: 1920, height: 820 },
] as const;

export function PreviewPlayer({
  timeline,
  assets,
  playheadFrame,
  isPlaying,
  playbackSpeed,
  safeZones: safeZonesProp,
  onToggleSafeZones,
  mutedMaster: mutedMasterProp,
  onToggleMute,
  onChangeSequenceAspect,
  onPlayPause,
  onSeekFrame,
  onSpeedChange,
}: PreviewPlayerProps) {
  const fps = timeline.sequence.frameRate || 30;
  const seqWidth = Math.max(1, timeline.sequence.width || 1280);
  const seqHeight = Math.max(1, timeline.sequence.height || 720);
  const totalFrames = Math.max(fps * 3, getSequenceDurationFrames(timeline));
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const playheadRef = useRef(playheadFrame);
  playheadRef.current = playheadFrame;
  const assetsById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const [localSafeZones, setLocalSafeZones] = useState(false);
  const [localMutedMaster, setLocalMutedMaster] = useState(false);
  const [showScope, setShowScope] = useState(false);
  const safeZones = safeZonesProp ?? localSafeZones;
  const mutedMaster = mutedMasterProp ?? localMutedMaster;
  const handleToggleSafeZones = () => {
    if (onToggleSafeZones) onToggleSafeZones();
    else setLocalSafeZones((s) => !s);
  };
  const handleToggleMute = () => {
    if (onToggleMute) onToggleMute();
    else setLocalMutedMaster((m) => !m);
  };

  // Playback loop advancing integer playhead frame without resetting RAF every frame
  useEffect(() => {
    if (!isPlaying) return;
    let last = performance.now();
    let accumMs = 0;
    let rafId = 0;
    const frameMs = 1000 / (fps * playbackSpeed);

    const tick = (now: number) => {
      accumMs += Math.min(100, now - last);
      last = now;
      if (accumMs >= frameMs) {
        const step = Math.floor(accumMs / frameMs);
        accumMs -= step * frameMs;
        const nextFrame = playheadRef.current + step;
        if (nextFrame >= totalFrames) {
          playheadRef.current = 0;
          onSeekFrame(0);
          onPlayPause();
          return;
        }
        playheadRef.current = nextFrame;
        onSeekFrame(nextFrame);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, fps, playbackSpeed, totalFrames, onSeekFrame, onPlayPause]);

  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());

  // Active visual clips ordered bottom-to-top (video tracks first, then overlay tracks)
  const activeClips = useMemo(() => {
    const result: Array<{
      clip: TimelineClip;
      trackType: 'video' | 'overlay';
      trackOrder: number;
      trackMuted: boolean;
    }> = [];
    for (const track of timeline.tracks) {
      if (!track.visible || track.type === 'audio') continue;
      for (const clip of track.clips) {
        const dur = getClipDurationFrames(clip);
        if (playheadFrame >= clip.startFrame && playheadFrame < clip.startFrame + dur) {
          result.push({ clip, trackType: track.type, trackOrder: track.order, trackMuted: track.muted });
        }
      }
    }
    return result.sort((a, b) => {
      if (a.trackType !== b.trackType) return a.trackType === 'video' ? -1 : 1;
      return a.trackOrder - b.trackOrder;
    });
  }, [timeline.tracks, playheadFrame]);

  // Active dedicated audio track clips (voiceover, music score, SFX)
  const activeAudioEntries = useMemo(() => {
    const entries: Array<{ clip: TimelineClip; trackMuted: boolean; mediaUrl: string }> = [];
    for (const track of timeline.tracks) {
      if (track.type !== 'audio') continue;
      for (const clip of track.clips) {
        if (clip.kind !== 'media' || !clip.assetId) continue;
        const asset = assetsById.get(clip.assetId);
        if (!asset?.mediaUrl) continue;
        const dur = getClipDurationFrames(clip);
        if (playheadFrame >= clip.startFrame && playheadFrame < clip.startFrame + dur) {
          entries.push({ clip, trackMuted: track.muted, mediaUrl: asset.mediaUrl });
        }
      }
    }
    return entries;
  }, [timeline.tracks, assetsById, playheadFrame]);

  const mediaLayers = activeClips.filter((c) => c.clip.kind === 'media' && c.clip.assetId);
  const primaryVideoEntry = mediaLayers.find((c) => {
    const asset = c.clip.assetId ? assetsById.get(c.clip.assetId) : null;
    return asset?.mimeType.startsWith('video/');
  });
  const primaryVideoAsset = primaryVideoEntry?.clip.assetId ? assetsById.get(primaryVideoEntry.clip.assetId) : null;
  const titleOverlays = activeClips.filter((c) => c.clip.kind === 'title' && c.clip.title);

  // Sync primary HTMLVideoElement position when seeking or scrubbing without micro-seek stutter
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !primaryVideoEntry || !primaryVideoAsset?.mimeType.startsWith('video/')) return;
    const clip = primaryVideoEntry.clip;
    const localTimelineFrames = playheadFrame - clip.startFrame;
    const sourceFrame = clip.sourceInFrame + localTimelineFrames * (clip.speed || 1);
    const targetSec = framesToSeconds(sourceFrame, fps);
    const driftTolerance = isPlaying ? 0.45 : 0.05;
    if (Math.abs(vid.currentTime - targetSec) > driftTolerance) {
      vid.currentTime = targetSec;
    }
    const targetRate = Math.max(0.25, Math.min(4, (clip.speed || 1) * playbackSpeed));
    if (Math.abs(vid.playbackRate - targetRate) > 0.01) {
      vid.playbackRate = targetRate;
    }
    const duck = evaluateMusicDuckingFactor(timeline, playheadFrame, clip.id);
    const effectiveVol = Number(
      (
        evaluateAudioVolumeAtFrame(clip, playheadFrame, primaryVideoEntry.trackMuted || mutedMaster) *
        duck
      ).toFixed(3),
    );
    if (Math.abs(vid.volume - effectiveVol) > 0.01) {
      vid.volume = effectiveVol;
    }
    vid.muted = effectiveVol <= 0;
    if (isPlaying && vid.paused) {
      void vid.play().catch(() => {});
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
  }, [playheadFrame, isPlaying, playbackSpeed, mutedMaster, primaryVideoEntry, primaryVideoAsset, fps, timeline]);

  // Sync multi-track audio clips (voiceovers, music scores, SFX) with Fairlight VO auto-ducking
  const isDuckingActive = useMemo(
    () =>
      activeAudioEntries.some(
        ({ clip }) => evaluateMusicDuckingFactor(timeline, playheadFrame, clip.id) < 0.99,
      ),
    [activeAudioEntries, timeline, playheadFrame],
  );

  useEffect(() => {
    const driftTolerance = isPlaying ? 0.45 : 0.05;
    for (const { clip, trackMuted } of activeAudioEntries) {
      const audioEl = audioRefs.current.get(clip.id);
      if (!audioEl) continue;
      const localFrames = playheadFrame - clip.startFrame;
      const sourceFrame = clip.sourceInFrame + localFrames * (clip.speed || 1);
      const targetSec = framesToSeconds(sourceFrame, fps);
      if (Math.abs(audioEl.currentTime - targetSec) > driftTolerance) {
        audioEl.currentTime = targetSec;
      }
      const targetRate = Math.max(0.25, Math.min(4, (clip.speed || 1) * playbackSpeed));
      if (Math.abs(audioEl.playbackRate - targetRate) > 0.01) {
        audioEl.playbackRate = targetRate;
      }
      const duck = evaluateMusicDuckingFactor(timeline, playheadFrame, clip.id);
      const effectiveVol = Number(
        (evaluateAudioVolumeAtFrame(clip, playheadFrame, trackMuted || mutedMaster) * duck).toFixed(3),
      );
      if (Math.abs(audioEl.volume - effectiveVol) > 0.01) {
        audioEl.volume = effectiveVol;
      }
      audioEl.muted = effectiveVol <= 0;
      if (isPlaying && audioEl.paused && !trackMuted && !mutedMaster) {
        void audioEl.play().catch(() => {});
      } else if ((!isPlaying || trackMuted || mutedMaster) && !audioEl.paused) {
        audioEl.pause();
      }
    }
  }, [activeAudioEntries, playheadFrame, isPlaying, playbackSpeed, mutedMaster, fps, timeline]);

  // Live RGB/Luma Histogram HUD sampler when toggled on
  useEffect(() => {
    if (!showScope) return;
    const canvas = scopeCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(6, 9, 15, 0.88)';
    ctx.fillRect(0, 0, w, h);

    // Subtle IRE graticule lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75]) {
      const y = Math.round(h * frac) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const sampleEl = videoRef.current;
    const binsR = new Float32Array(w);
    const binsG = new Float32Array(w);
    const binsB = new Float32Array(w);

    let sampled = false;
    if (sampleEl && sampleEl.readyState >= 2 && sampleEl.videoWidth > 0) {
      try {
        const off = document.createElement('canvas');
        off.width = 64;
        off.height = 36;
        const octx = off.getContext('2d');
        if (octx) {
          octx.drawImage(sampleEl, 0, 0, off.width, off.height);
          const { data } = octx.getImageData(0, 0, off.width, off.height);
          for (let i = 0; i < data.length; i += 4) {
            const bxR = Math.min(w - 1, Math.floor((data[i] / 255) * (w - 1)));
            const bxG = Math.min(w - 1, Math.floor((data[i + 1] / 255) * (w - 1)));
            const bxB = Math.min(w - 1, Math.floor((data[i + 2] / 255) * (w - 1)));
            binsR[bxR] += 1;
            binsG[bxG] += 1;
            binsB[bxB] += 1;
          }
          sampled = true;
        }
      } catch {
        sampled = false;
      }
    }

    if (!sampled) {
      const firstMedia = mediaLayers[0]?.clip;
      const g = firstMedia ? normalizeColorGrade(firstMedia.colorGrade) : null;
      const contrast = g?.contrast ?? 1;
      const sat = g?.saturation ?? 1;
      const bright = g?.brightness ?? 0;
      for (let x = 0; x < w; x++) {
        const t = x / (w - 1);
        const center = Math.max(0.08, Math.min(0.92, 0.5 + bright * 0.4));
        binsR[x] = Math.exp(-Math.pow((t - Math.min(0.95, center + (g?.gain.r ?? 0) * 0.15)) * (2.6 * contrast), 2));
        binsG[x] = Math.exp(-Math.pow((t - center) * (2.5 * contrast), 2));
        binsB[x] = Math.exp(-Math.pow((t - Math.max(0.05, center + (g?.lift.b ?? 0) * 0.15)) * (2.4 * contrast * (0.7 + sat * 0.3)), 2));
      }
    }

    const maxBin = Math.max(1, ...binsR, ...binsG, ...binsB);
    const drawChannel = (bins: Float32Array, stroke: string) => {
      ctx.beginPath();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.4;
      for (let x = 0; x < w; x++) {
        const y = h - 4 - (bins[x] / maxBin) * (h - 8);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    drawChannel(binsR, 'rgba(248, 113, 113, 0.85)');
    drawChannel(binsG, 'rgba(52, 211, 153, 0.85)');
    drawChannel(binsB, 'rgba(56, 189, 248, 0.85)');
  }, [showScope, playheadFrame, mediaLayers]);

  const aspect = seqWidth / seqHeight;

  return (
    <div className="flex flex-col h-full bg-[#080B12] border-x border-white/10">
      {/* Canvas Header Controls */}
      <div className="h-9 px-3 border-b border-white/10 bg-[#0B0F19] flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            {timeline.sequence.width}×{timeline.sequence.height} · {fps} fps
          </span>
          {onChangeSequenceAspect && (
            <div className="hidden md:flex items-center rounded bg-[#070A10] border border-white/10 p-0.5">
              {ASPECT_QUICK_MODES.map((mode) => {
                const active =
                  timeline.sequence.width === mode.width &&
                  timeline.sequence.height === mode.height;
                return (
                  <button
                    key={mode.label}
                    type="button"
                    title={`Reframe sequence to ${mode.label} (${mode.width}×${mode.height})`}
                    onClick={() => onChangeSequenceAspect(mode.width, mode.height)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                      active
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          )}
          {isDuckingActive && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-mono text-emerald-300">
              VO Duck -8dB
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-pressed={showScope}
            title="Toggle Live RGB Scope Overlay"
            onClick={() => setShowScope((s) => !s)}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 border transition-colors ${
              showScope
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="w-3 h-3" />
            <span className="hidden sm:inline">Scopes</span>
          </button>
          <button
            type="button"
            aria-pressed={safeZones}
            title="Toggle Safe Zones & Grid (G)"
            onClick={handleToggleSafeZones}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 border transition-colors ${
              safeZones
                ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Grid3X3 className="w-3 h-3" />
            <span className="hidden sm:inline">Safe Zones</span>
          </button>
          <button
            type="button"
            title="Mute / Unmute Preview Audio (M)"
            aria-label={mutedMaster ? 'Unmute preview audio' : 'Mute preview audio'}
            onClick={handleToggleMute}
            className={`p-1 rounded border transition-colors ${
              mutedMaster
                ? 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
            }`}
          >
            {mutedMaster ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 relative overflow-hidden">
        <div
          data-testid="preview-stage"
          className="relative max-h-full max-w-full bg-black rounded-lg border border-white/15 overflow-hidden shadow-2xl flex items-center justify-center"
          style={{
            backgroundColor: timeline.sequence.background,
            aspectRatio: `${aspect}`,
            width: aspect >= 1 ? 'min(100%, 760px)' : 'auto',
            height: aspect < 1 ? '100%' : 'auto',
          }}
        >
          {mediaLayers.length === 0 && titleOverlays.length === 0 ? (
            <div className="text-center px-6">
              <p className="text-sm font-medium text-slate-400">
                No clip at playhead. Add media from the left panel to begin.
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                {timeline.sequence.width}×{timeline.sequence.height} · {fps} fps
              </p>
            </div>
          ) : (
            <>
              {/* SVG Color Transfer Filters (Lift/Gamma/Gain, White Balance & RGB/Master Curves) */}
              <svg
                aria-hidden="true"
                className="absolute w-0 h-0 overflow-hidden pointer-events-none"
              >
                <defs>
                  {mediaLayers.map(({ clip }) => {
                    const tables = buildSvgCurveTables(clip.colorGrade, 65);
                    if (!tables.hasCustomTransfer) return null;
                    return (
                      <filter
                        key={`filter-${clip.id}`}
                        id={`clip-grade-${clip.id}`}
                        colorInterpolationFilters="sRGB"
                      >
                        <feComponentTransfer>
                          <feFuncR type="table" tableValues={tables.rStr} />
                          <feFuncG type="table" tableValues={tables.gStr} />
                          <feFuncB type="table" tableValues={tables.bStr} />
                        </feComponentTransfer>
                      </filter>
                    );
                  })}
                </defs>
              </svg>

              {mediaLayers.map(({ clip }) => {
                const asset = clip.assetId ? assetsById.get(clip.assetId) : null;
                if (!asset?.mediaUrl) return null;
                const evaluated = evaluateClipAtFrame(clip, playheadFrame);
                const grade = normalizeColorGrade(clip.colorGrade);
                const tables = buildSvgCurveTables(grade, 65);
                const isPrimaryVideo = primaryVideoEntry?.clip.id === clip.id && asset.mimeType.startsWith('video/');
                const svgUrlFilter = tables.hasCustomTransfer ? ` url(#clip-grade-${clip.id})` : '';
                let clipPath: string | undefined;
                let transOpacity = 1;
                let transScale = 1;
                let transBlur = 0;
                if (clip.transitionIn && clip.transitionIn.durationFrames > 0) {
                  const localFrame = playheadFrame - clip.startFrame;
                  if (localFrame >= 0 && localFrame < clip.transitionIn.durationFrames) {
                    const prog = Math.min(1, Math.max(0, (localFrame + 1) / clip.transitionIn.durationFrames));
                    const eased = prog * (2 - prog);
                    const remainPct = ((1 - eased) * 100).toFixed(1);
                    if (clip.transitionIn.type === 'wipeleft') {
                      clipPath = `inset(0 0 0 ${remainPct}%)`;
                    } else if (clip.transitionIn.type === 'wiperight') {
                      clipPath = `inset(0 ${remainPct}% 0 0)`;
                    } else if (clip.transitionIn.type === 'slideup') {
                      clipPath = `inset(${remainPct}% 0 0 0)`;
                    } else if (clip.transitionIn.type === 'crossfade') {
                      transOpacity = eased;
                    } else if (clip.transitionIn.type === 'dissolve') {
                      transOpacity = eased;
                      transBlur = (1 - eased) * 4;
                    } else if (clip.transitionIn.type === 'zoomin') {
                      transScale = 1 + (1 - eased) * 0.16;
                      transOpacity = Math.min(1, eased * 1.25);
                    }
                  }
                }

                const pctX = Number(((evaluated.x / seqWidth) * 100).toFixed(3));
                const pctY = Number(((evaluated.y / seqHeight) * 100).toFixed(3));
                const totalBlur = Number((clip.blurAmount + transBlur).toFixed(2));
                const commonStyle = {
                  transform: `translate(${pctX}%, ${pctY}%) scale(${(evaluated.scaleX * transScale).toFixed(4)}, ${(evaluated.scaleY * transScale).toFixed(4)}) rotate(${evaluated.rotation}deg)`,
                  opacity: Number((evaluated.opacity * transOpacity).toFixed(3)),
                  clipPath,
                  filter: `brightness(${1 + grade.brightness}) contrast(${grade.contrast}) saturate(${grade.saturation})${svgUrlFilter}${totalBlur > 0 ? ` blur(${totalBlur}px)` : ''}`,
                };

                return (
                  <div key={clip.id} className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    {asset.mimeType.startsWith('image/') ? (
                      <img
                        src={asset.mediaUrl}
                        alt={asset.originalFilename}
                        referrerPolicy="no-referrer"
                        className="max-w-full max-h-full object-contain"
                        style={commonStyle}
                      />
                    ) : isPrimaryVideo ? (
                      <video
                        ref={videoRef}
                        src={asset.proxyUrl || asset.mediaUrl}
                        playsInline
                        muted={mutedMaster}
                        className="max-w-full max-h-full object-contain"
                        style={commonStyle}
                      />
                    ) : asset.thumbnailUrl ? (
                      <img
                        src={asset.thumbnailUrl}
                        alt={asset.originalFilename}
                        referrerPolicy="no-referrer"
                        className="max-w-full max-h-full object-contain"
                        style={commonStyle}
                      />
                    ) : null}
                  </div>
                );
              })}
              {/* Hidden synchronized multi-track audio elements */}
              {activeAudioEntries.map(({ clip, mediaUrl }) => (
                <audio
                  key={`aud-${clip.id}`}
                  ref={(el) => {
                    if (el) audioRefs.current.set(clip.id, el);
                    else audioRefs.current.delete(clip.id);
                  }}
                  src={mediaUrl}
                  preload="auto"
                />
              ))}
            </>
          )}

          {/* Title & Caption Overlays */}
          {titleOverlays.map(({ clip }) => {
            const evaluated = evaluateClipAtFrame(clip, playheadFrame);
            const pctX = Number(((evaluated.x / seqWidth) * 100).toFixed(3));
            const pctY = Number(((evaluated.y / seqHeight) * 100).toFixed(3));
            return (
              <div
                key={clip.id}
                className={`absolute inset-x-0 px-6 pointer-events-none flex justify-center ${
                  clip.title?.stylePreset === 'lower-third' ? 'bottom-8' : 'inset-y-0 items-center'
                }`}
                style={{ opacity: evaluated.opacity }}
              >
                <div
                  className="px-4 py-2 rounded font-semibold tracking-tight text-center"
                  style={{
                    color: clip.title?.colorHex || '#FFFFFF',
                    backgroundColor: clip.title?.backgroundHex || 'transparent',
                    fontSize: `${Math.max(14, Math.round((clip.title?.fontSize || 42) * 0.55))}px`,
                    transform: `translate(${pctX}%, ${pctY}%) scale(${evaluated.scaleX}, ${evaluated.scaleY}) rotate(${evaluated.rotation}deg)`,
                  }}
                >
                  {clip.title?.text}
                </div>
              </div>
            );
          })}

          {/* Safe Zones & Rule-of-Thirds Overlay */}
          {safeZones && (
            <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
              <div className="absolute inset-[5%] border border-dashed border-sky-400/50" />
              <div className="absolute inset-[10%] border border-dotted border-amber-300/45" />
              <div className="absolute inset-y-0 left-1/3 w-px bg-white/15" />
              <div className="absolute inset-y-0 left-2/3 w-px bg-white/15" />
              <div className="absolute inset-x-0 top-1/3 h-px bg-white/15" />
              <div className="absolute inset-x-0 top-2/3 h-px bg-white/15" />
            </div>
          )}

          {/* Live RGB & Luma Histogram Scope HUD */}
          {showScope && (
            <div className="absolute bottom-2.5 right-2.5 w-40 rounded-lg overflow-hidden border border-white/20 bg-[#06090F]/90 shadow-xl pointer-events-none">
              <div className="px-2 py-0.5 border-b border-white/10 flex items-center justify-between text-[9px] font-mono text-slate-300">
                <span>RGB PARADE</span>
                <span className="text-sky-300">Rec.709</span>
              </div>
              <canvas
                ref={scopeCanvasRef}
                width={160}
                height={52}
                aria-label="Preview RGB waveform scope"
                className="w-full h-[52px] block"
              />
            </div>
          )}
        </div>
      </div>

      {/* Transport & Scrubber */}
      <div className="px-4 py-2.5 bg-[#0E131F] border-t border-white/10 space-y-2 shrink-0">
        <input
          type="range"
          aria-label="Timeline playhead position"
          min={0}
          max={totalFrames}
          value={Math.min(playheadFrame, totalFrames)}
          onChange={(e) => onSeekFrame(Number(e.target.value))}
          className="w-full accent-sky-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
        />
        <div className="flex items-center justify-between gap-4">
          <div className="font-mono text-xs text-sky-300 tabular-nums">
            {framesToTimecode(playheadFrame, fps)}
            <span className="text-slate-500 ml-2">/ {framesToTimecode(totalFrames, fps)}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Jump to start"
              onClick={() => onSeekFrame(0)}
              className="p-1.5 rounded hover:bg-white/10 text-slate-300"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Previous frame"
              onClick={() => onSeekFrame(Math.max(0, playheadFrame - 1))}
              className="p-1.5 rounded hover:bg-white/10 text-slate-300"
            >
              <StepBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label={isPlaying ? 'Pause playback' : 'Play sequence'}
              onClick={onPlayPause}
              className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-medium text-xs flex items-center gap-1.5 transition-colors"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              aria-label="Next frame"
              onClick={() => onSeekFrame(Math.min(totalFrames, playheadFrame + 1))}
              className="p-1.5 rounded hover:bg-white/10 text-slate-300"
            >
              <StepForward className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Jump to end"
              onClick={() => onSeekFrame(totalFrames)}
              className="p-1.5 rounded hover:bg-white/10 text-slate-300"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded border border-white/10 bg-[#090C12] p-0.5">
              {([0.5, 1, 2] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onSpeedChange(spd)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                    playbackSpeed === spd ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-400 font-mono tabular-nums hidden sm:inline">
              F{playheadFrame}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
