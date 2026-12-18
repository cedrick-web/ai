import { useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Flag,
  Keyboard,
  Lock,
  Magnet,
  Plus,
  Scissors,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { framesToTimecode, getClipDurationFrames, getSequenceDurationFrames } from '../lib/timeline';
import type { MediaAssetRecord, TimelineDocument, TrackType } from '../types/studio';

interface TimelinePanelProps {
  timeline: TimelineDocument;
  assets?: MediaAssetRecord[];
  playheadFrame: number;
  selectedClipId: string | null;
  zoomPxPerFrame: number;
  snapEnabled: boolean;
  onSeekFrame: (frame: number) => void;
  onSelectClip: (clipId: string | null) => void;
  onMoveClip: (clipId: string, trackId: string, startFrame: number) => void;
  onDropAssetOnTrack?: (assetId: string, trackId: string, startFrame: number) => void;
  onTrimClip: (clipId: string, edge: 'left' | 'right', deltaFrames: number) => void;
  onSplitAtPlayhead: () => void;
  onDuplicateClip: () => void;
  onDeleteClip: (clipId: string) => void;
  onRippleDeleteClip?: (clipId: string) => void;
  onAddTrack: (type: TrackType) => void;
  onToggleTrackFlag: (trackId: string, flag: 'muted' | 'locked' | 'visible') => void;
  onToggleSnap: () => void;
  onAutoAlign: () => void;
  onZoomChange: (px: number) => void;
  onOpenShortcuts?: () => void;
}

export function TimelinePanel({
  timeline,
  assets = [],
  playheadFrame,
  selectedClipId,
  zoomPxPerFrame,
  snapEnabled,
  onSeekFrame,
  onSelectClip,
  onMoveClip,
  onDropAssetOnTrack,
  onTrimClip,
  onSplitAtPlayhead,
  onDuplicateClip,
  onDeleteClip,
  onRippleDeleteClip,
  onAddTrack,
  onToggleTrackFlag,
  onToggleSnap,
  onAutoAlign,
  onZoomChange,
  onOpenShortcuts,
}: TimelinePanelProps) {
  const fps = timeline.sequence.frameRate || 30;
  const totalFrames = Math.max(fps * 15, getSequenceDurationFrames(timeline) + fps * 5);
  const trackWidthPx = Math.max(900, Math.round(totalFrames * zoomPxPerFrame));
  const lanesRef = useRef<HTMLDivElement | null>(null);
  const assetsById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const hasClipAtPlayhead = useMemo(
    () =>
      timeline.tracks.some(
        (t) =>
          !t.locked &&
          t.clips.some(
            (c) => playheadFrame > c.startFrame && playheadFrame < c.startFrame + getClipDurationFrames(c),
          ),
      ),
    [timeline.tracks, playheadFrame],
  );

  const [isScrubbingRuler, setIsScrubbingRuler] = useState(false);

  const seekFromPointer = (clientX: number, rect: DOMRect) => {
    const offsetX = Math.max(0, clientX - rect.left);
    onSeekFrame(Math.round(offsetX / zoomPxPerFrame));
  };

  const handleRulerPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScrubbingRuler(true);
    seekFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
  };

  const handleRulerPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!isScrubbingRuler) return;
    seekFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
  };

  const handleRulerPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (isScrubbingRuler) {
      setIsScrubbingRuler(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const tickStepFrames = fps >= 30 ? fps : 30;
  const ticks: number[] = [];
  for (let f = 0; f <= totalFrames; f += tickStepFrames) {
    ticks.push(f);
  }

  return (
    <section
      aria-label="Multitrack Timeline"
      className="bg-[#0D111A] border-t border-white/10 flex flex-col h-72 select-none"
    >
      {/* Timeline Toolbar */}
      <div className="h-10 px-3 bg-[#111622] border-b border-white/10 flex items-center justify-between gap-3 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-pressed={snapEnabled}
            onClick={onToggleSnap}
            title="Toggle magnetic playhead & clip-edge snapping"
            className={`px-2 py-1 rounded text-xs font-medium flex items-center gap-1 border whitespace-nowrap ${
              snapEnabled
                ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>Snap</span>
          </button>

          <button
            type="button"
            disabled={!selectedClipId && !hasClipAtPlayhead}
            onClick={onSplitAtPlayhead}
            title="Split clip at playhead (S)"
            className="px-2.5 py-1 rounded text-xs font-medium bg-white/5 hover:bg-white/10 disabled:opacity-40 text-slate-200 flex items-center gap-1.5 border border-white/10 whitespace-nowrap"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Split</span>
          </button>

          <button
            type="button"
            disabled={!selectedClipId}
            onClick={onDuplicateClip}
            title="Duplicate selected clip (Ctrl+D)"
            className="px-2.5 py-1 rounded text-xs font-medium bg-white/5 hover:bg-white/10 disabled:opacity-40 text-slate-200 flex items-center gap-1.5 border border-white/10 whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Duplicate</span>
          </button>

          <button
            type="button"
            onClick={onAutoAlign}
            title="Collapse gaps and resolve overlaps across all tracks"
            className="px-2.5 py-1 rounded text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 flex items-center gap-1.5 border border-emerald-400/40 whitespace-nowrap"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Auto-Align</span>
          </button>

          {selectedClipId && (
            <>
              <button
                type="button"
                onClick={() => onTrimClip(selectedClipId, 'left', -10)}
                className="px-2 py-1 rounded text-xs bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 whitespace-nowrap"
                title="Extend start backward by 10 frames"
              >
                In -10f
              </button>
              <button
                type="button"
                onClick={() => onTrimClip(selectedClipId, 'left', 10)}
                className="px-2 py-1 rounded text-xs bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 whitespace-nowrap"
                title="Trim start forward by 10 frames"
              >
                In +10f
              </button>
              <button
                type="button"
                onClick={() => onTrimClip(selectedClipId, 'right', -10)}
                className="px-2 py-1 rounded text-xs bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 whitespace-nowrap"
                title="Trim end back by 10 frames"
              >
                Out -10f
              </button>
              <button
                type="button"
                onClick={() => onTrimClip(selectedClipId, 'right', 10)}
                className="px-2 py-1 rounded text-xs bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 whitespace-nowrap"
                title="Extend end forward by 10 frames"
              >
                Out +10f
              </button>
              <button
                type="button"
                onClick={() => onDeleteClip(selectedClipId)}
                aria-label="Delete selected clip"
                title="Delete selected clip (Delete)"
                className="px-2 py-1 rounded text-xs bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 flex items-center gap-1 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
              {onRippleDeleteClip && (
                <button
                  type="button"
                  onClick={() => onRippleDeleteClip(selectedClipId)}
                  aria-label="Ripple delete selected clip"
                  title="Ripple delete selected clip and close gap (Shift+Delete)"
                  className="px-2 py-1 rounded text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-400/35 flex items-center gap-1 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Ripple Del</span>
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onAddTrack('video')}
            className="px-2 py-1 rounded text-xs text-slate-300 hover:bg-white/10 border border-white/10 flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3 h-3" /> Video
          </button>
          <button
            type="button"
            onClick={() => onAddTrack('overlay')}
            className="px-2 py-1 rounded text-xs text-slate-300 hover:bg-white/10 border border-white/10 flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3 h-3" /> Overlay
          </button>
          <button
            type="button"
            onClick={() => onAddTrack('audio')}
            className="px-2 py-1 rounded text-xs text-slate-300 hover:bg-white/10 border border-white/10 flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3 h-3" /> Audio
          </button>

          <div className="flex items-center gap-1 ml-1 pl-2 border-l border-white/10">
            <button
              type="button"
              aria-label="Zoom out timeline"
              title="Zoom out timeline (-)"
              onClick={() => onZoomChange(zoomPxPerFrame - 0.5)}
              className="p-1 rounded hover:bg-white/10 text-slate-300"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Zoom in timeline"
              title="Zoom in timeline (+)"
              onClick={() => onZoomChange(zoomPxPerFrame + 0.5)}
              className="p-1 rounded hover:bg-white/10 text-slate-300"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            {onOpenShortcuts && (
              <button
                type="button"
                aria-label="Open keyboard shortcuts"
                title="Keyboard Shortcuts (?)"
                onClick={onOpenShortcuts}
                className="ml-1 px-2 py-1 rounded text-[11px] font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 flex items-center gap-1 whitespace-nowrap"
              >
                <Keyboard className="w-3 h-3 text-sky-400" />
                <span className="font-mono">?</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tracks + Scrollable Lanes */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Track Headers */}
        <div className="w-36 sm:w-44 shrink-0 bg-[#101521] border-r border-white/10 overflow-y-auto">
          <div className="h-7 border-b border-white/10 px-3 flex items-center justify-between text-[11px] font-mono text-slate-500">
            <span>TRACKS</span>
            <span className="tabular-nums">{timeline.tracks.length}</span>
          </div>
          {timeline.tracks.map((track) => (
            <div
              key={track.id}
              className="h-14 px-3 border-b border-white/5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-200 truncate">{track.name}</p>
                <p className="text-[11px] text-slate-500 capitalize">{track.type}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label={`${track.muted ? 'Unmute' : 'Mute'} ${track.name}`}
                  onClick={() => onToggleTrackFlag(track.id, 'muted')}
                  className={`p-1 rounded ${track.muted ? 'text-amber-400 bg-amber-400/10' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  {track.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
                {track.type !== 'audio' && (
                  <button
                    type="button"
                    aria-label={`${track.visible ? 'Hide' : 'Show'} ${track.name}`}
                    onClick={() => onToggleTrackFlag(track.id, 'visible')}
                    className={`p-1 rounded ${!track.visible ? 'text-slate-600' : 'text-slate-400 hover:text-slate-200'}`}
                  >
                    {track.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`${track.locked ? 'Unlock' : 'Lock'} ${track.name}`}
                  onClick={() => onToggleTrackFlag(track.id, 'locked')}
                  className={`p-1 rounded ${track.locked ? 'text-rose-400 bg-rose-400/10' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  {track.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Scrollable Lanes */}
        <div ref={lanesRef} className="flex-1 overflow-auto relative bg-[#090C12]">
          <div style={{ width: `${trackWidthPx}px` }} className="relative min-h-full">
            {/* Ruler with Drag Scrubbing + Review Markers */}
            <div
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              onPointerUp={handleRulerPointerUp}
              onPointerCancel={handleRulerPointerUp}
              className="h-7 border-b border-white/10 bg-[#0E131F] relative cursor-ew-resize"
            >
              {ticks.map((f) => (
                <div
                  key={f}
                  style={{ left: `${f * zoomPxPerFrame}px` }}
                  className="absolute top-0 bottom-0 border-l border-white/10 pl-1 text-[10px] font-mono text-slate-500 tabular-nums pointer-events-none"
                >
                  {framesToTimecode(f, fps).slice(3, 8)}
                </div>
              ))}
              {(timeline.markers ?? []).map((marker) => (
                <button
                  key={marker.id}
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeekFrame(marker.frame);
                  }}
                  title={`${marker.author ? `${marker.author}: ` : ''}${marker.label} (@${framesToTimecode(marker.frame, fps)})`}
                  style={{ left: `${marker.frame * zoomPxPerFrame}px` }}
                  className="absolute top-0.5 -ml-2 px-1 py-0.5 rounded bg-amber-400/20 border border-amber-400/60 text-amber-300 hover:bg-amber-400/35 z-10 flex items-center gap-0.5"
                >
                  <Flag className="w-2.5 h-2.5" />
                </button>
              ))}
            </div>

            {/* Track Rows */}
            {timeline.tracks.map((track) => (
              <div
                key={track.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const clipId = e.dataTransfer.getData('text/clip-id');
                  if (clipId) {
                    const offsetPx = Number(e.dataTransfer.getData('text/grab-offset-px') || '0');
                    const x = Math.max(0, e.clientX - rect.left - offsetPx);
                    onMoveClip(clipId, track.id, Math.round(x / zoomPxPerFrame));
                    return;
                  }
                  const assetId = e.dataTransfer.getData('text/asset-id');
                  if (assetId && onDropAssetOnTrack) {
                    const x = Math.max(0, e.clientX - rect.left);
                    onDropAssetOnTrack(assetId, track.id, Math.round(x / zoomPxPerFrame));
                  }
                }}
                className="h-14 border-b border-white/5 relative"
              >
                {track.clips.map((clip) => {
                  const durFrames = getClipDurationFrames(clip);
                  const leftPx = clip.startFrame * zoomPxPerFrame;
                  const widthPx = Math.max(40, durFrames * zoomPxPerFrame);
                  const selected = clip.id === selectedClipId;
                  const palette =
                    track.type === 'audio'
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100'
                      : track.type === 'overlay' || clip.kind === 'title'
                        ? 'bg-indigo-500/25 border-indigo-400/60 text-indigo-100'
                        : 'bg-sky-500/25 border-sky-400/60 text-sky-100';

                  const uniqueKfFrames = Array.from(new Set((clip.keyframes || []).map((k) => k.frame)));
                  const asset = clip.assetId ? assetsById.get(clip.assetId) : null;
                  const peaks = Array.isArray(asset?.metadata?.waveformPeaks)
                    ? (asset!.metadata.waveformPeaks as number[])
                    : null;
                  const thumbSrc =
                    asset?.thumbnailUrl ||
                    (asset?.mimeType.startsWith('image/') ? asset.mediaUrl : null);

                  return (
                    <button
                      key={clip.id}
                      type="button"
                      draggable={!track.locked}
                      onDragStart={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        e.dataTransfer.setData('text/clip-id', clip.id);
                        e.dataTransfer.setData('text/grab-offset-px', String(e.clientX - rect.left));
                      }}
                      onClick={() => onSelectClip(clip.id)}
                      style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                      className={`absolute top-1.5 bottom-1.5 rounded-md border px-2 text-left overflow-hidden flex flex-col justify-center transition-shadow ${palette} ${
                        selected ? 'ring-2 ring-white/85 z-10' : 'hover:brightness-110'
                      }`}
                    >
                      {thumbSrc && track.type !== 'audio' && (
                        <img
                          src={thumbSrc}
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
                        />
                      )}

                      {track.type === 'audio' &&
                        (peaks && peaks.length > 0 ? (
                          <div
                            aria-hidden="true"
                            className="absolute inset-x-1 bottom-0.5 h-4 flex items-end gap-px opacity-50 pointer-events-none"
                          >
                            {peaks.slice(0, Math.max(8, Math.min(peaks.length, Math.floor(widthPx / 3)))).map((p, idx) => (
                              <span
                                key={idx}
                                className="flex-1 bg-emerald-300/80 rounded-t-[1px]"
                                style={{ height: `${Math.max(12, Math.round(p * 100))}%` }}
                              />
                            ))}
                          </div>
                        ) : (
                          <div
                            aria-hidden="true"
                            className="absolute inset-x-1 bottom-1 h-2 opacity-40"
                            style={{
                              backgroundImage:
                                'repeating-linear-gradient(90deg, rgba(16,185,129,0.75) 0 2px, transparent 2px 5px)',
                            }}
                          />
                        ))}

                      <span className="text-[11px] font-medium truncate relative">{clip.name}</span>
                      <span className="text-[10px] opacity-75 font-mono tabular-nums truncate relative">
                        {durFrames}f · @{clip.startFrame}f
                        {clip.fadeInFrames > 0 || clip.fadeOutFrames > 0
                          ? ` · F${clip.fadeInFrames}/${clip.fadeOutFrames}`
                          : ''}
                      </span>

                      {uniqueKfFrames.map((kfFrame) => (
                        <span
                          key={kfFrame}
                          title={`Keyframe at +${kfFrame}f`}
                          style={{ left: `${Math.min(widthPx - 8, Math.max(4, kfFrame * zoomPxPerFrame))}px` }}
                          className="absolute bottom-1 w-1.5 h-1.5 bg-amber-300 rotate-45 pointer-events-none"
                        />
                      ))}
                    </button>
                  );
                })}
              </div>
            ))}

            {/* Playhead Line */}
            <div
              style={{ left: `${playheadFrame * zoomPxPerFrame}px` }}
              className="absolute top-0 bottom-0 w-px bg-sky-400 pointer-events-none z-20"
            >
              <div className="w-2.5 h-2.5 -ml-[4.5px] bg-sky-400 rotate-45 -mt-1" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
