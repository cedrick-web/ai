import { useMemo, useRef, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import {
  CURVE_SHAPE_PRESETS,
  DEFAULT_CURVE_POINTS,
  evaluateColorCurve,
  getChannelColorHex,
  isIdentityCurve,
  normalizeCurvePoints,
} from '../lib/colorGrading';
import type { ColorCurveChannel, ColorCurvePoint, ColorCurvesConfig } from '../types/studio';

interface ColorCurveEditorProps {
  curves: ColorCurvesConfig;
  histogramOverlay?: number[] | null;
  height?: number;
  onChange: (next: ColorCurvesConfig) => void;
}

const CHANNELS: Array<{ id: ColorCurveChannel; label: string; shortLabel: string }> = [
  { id: 'master', label: 'Master', shortLabel: 'Y' },
  { id: 'r', label: 'Red', shortLabel: 'R' },
  { id: 'g', label: 'Green', shortLabel: 'G' },
  { id: 'b', label: 'Blue', shortLabel: 'B' },
];

export function ColorCurveEditor({
  curves,
  histogramOverlay,
  height = 196,
  onChange,
}: ColorCurveEditorProps) {
  const [channel, setChannel] = useState<ColorCurveChannel>('master');
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const width = 260;
  const pad = 12;
  const plotW = width - pad * 2;
  const plotH = height - pad * 2;

  const activePoints = useMemo(
    () => normalizeCurvePoints(curves[channel]),
    [curves, channel],
  );

  const channelColor = getChannelColorHex(channel);

  const toSvgX = (x: number) => pad + x * plotW;
  const toSvgY = (y: number) => pad + (1 - y) * plotH;

  const clientToNorm = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0.5, y: 0.5 };
    const rect = svg.getBoundingClientRect();
    const scaleX = width / Math.max(1, rect.width);
    const scaleY = height / Math.max(1, rect.height);
    const localX = (clientX - rect.left) * scaleX - pad;
    const localY = (clientY - rect.top) * scaleY - pad;
    return {
      x: Math.max(0, Math.min(1, localX / plotW)),
      y: Math.max(0, Math.min(1, 1 - localY / plotH)),
    };
  };

  const splinePathD = useMemo(() => {
    const steps = 64;
    const parts: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const x = i / steps;
      const y = evaluateColorCurve(activePoints, x);
      const sx = toSvgX(x).toFixed(1);
      const sy = toSvgY(y).toFixed(1);
      parts.push(i === 0 ? `M ${sx} ${sy}` : `L ${sx} ${sy}`);
    }
    return parts.join(' ');
  }, [activePoints, plotH, plotW]);

  const histogramPathD = useMemo(() => {
    if (!histogramOverlay || histogramOverlay.length < 4) return '';
    const n = histogramOverlay.length;
    const pts: string[] = [`M ${toSvgX(0).toFixed(1)} ${toSvgY(0).toFixed(1)}`];
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1);
      const y = Math.min(0.95, Math.max(0, histogramOverlay[i] * 0.85));
      pts.push(`L ${toSvgX(x).toFixed(1)} ${toSvgY(y).toFixed(1)}`);
    }
    pts.push(`L ${toSvgX(1).toFixed(1)} ${toSvgY(0).toFixed(1)} Z`);
    return pts.join(' ');
  }, [histogramOverlay, plotH, plotW]);

  const updateActiveChannel = (nextPts: ColorCurvePoint[]) => {
    onChange({
      ...curves,
      [channel]: normalizeCurvePoints(nextPts),
    });
  };

  const handleBackgroundPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const { x, y } = clientToNorm(e.clientX, e.clientY);
    // Check if near an existing point first
    const hitIdx = activePoints.findIndex(
      (pt) => Math.hypot((pt.x - x) * plotW, (pt.y - y) * plotH) < 14,
    );
    if (hitIdx >= 0) {
      setSelectedIdx(hitIdx);
      setDraggingIdx(hitIdx);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (activePoints.length >= 10) return;
    const nextPts = [...activePoints, { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) }].sort(
      (a, b) => a.x - b.x,
    );
    const insertedIdx = nextPts.findIndex(
      (pt) => Math.abs(pt.x - Number(x.toFixed(3))) < 0.002,
    );
    updateActiveChannel(nextPts);
    const idx = insertedIdx >= 0 ? insertedIdx : nextPts.length - 1;
    setSelectedIdx(idx);
    setDraggingIdx(idx);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingIdx === null) return;
    const { x, y } = clientToNorm(e.clientX, e.clientY);
    const copy = [...activePoints];
    if (!copy[draggingIdx]) return;

    if (draggingIdx === 0) {
      copy[0] = { x: 0, y: Number(y.toFixed(3)) };
    } else if (draggingIdx === copy.length - 1) {
      copy[copy.length - 1] = { x: 1, y: Number(y.toFixed(3)) };
    } else {
      const minX = copy[draggingIdx - 1].x + 0.02;
      const maxX = copy[draggingIdx + 1].x - 0.02;
      const clampedX = Math.max(minX, Math.min(maxX, x));
      copy[draggingIdx] = {
        x: Number(clampedX.toFixed(3)),
        y: Number(y.toFixed(3)),
      };
    }

    onChange({
      ...curves,
      [channel]: copy,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingIdx !== null) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
      setDraggingIdx(null);
    }
  };

  const canDeleteSelected =
    selectedIdx !== null && selectedIdx > 0 && selectedIdx < activePoints.length - 1;

  const deleteSelectedPoint = () => {
    if (!canDeleteSelected || selectedIdx === null) return;
    const next = activePoints.filter((_, idx) => idx !== selectedIdx);
    updateActiveChannel(next);
    setSelectedIdx(null);
  };

  return (
    <div className="p-3 rounded-xl bg-[#0A0D14] border border-white/10 space-y-2.5">
      {/* Channel Tabs & Actions */}
      <div className="flex items-center justify-between gap-2">
        <div className="grid grid-cols-4 gap-1 bg-[#101522] p-0.5 rounded-lg border border-white/10 flex-1">
          {CHANNELS.map((ch) => {
            const modified = !isIdentityCurve(curves[ch.id]);
            const active = channel === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  setChannel(ch.id);
                  setSelectedIdx(null);
                }}
                className={`py-1 px-1.5 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white/10 text-slate-50 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: getChannelColorHex(ch.id),
                    opacity: active || modified ? 1 : 0.4,
                  }}
                />
                <span>{ch.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-label={`Reset ${channel} curve`}
          onClick={() => {
            updateActiveChannel([...DEFAULT_CURVE_POINTS]);
            setSelectedIdx(null);
          }}
          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 shrink-0"
          title="Reset active channel curve"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* SVG Spline Graph */}
      <div className="relative rounded-lg bg-[#06090F] border border-white/10 overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`${channel} color curve editor`}
          onPointerDown={handleBackgroundPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="w-full h-auto block cursor-crosshair select-none touch-none"
        >
          {/* 4x4 Gridlines */}
          {[0.25, 0.5, 0.75].map((g) => (
            <g key={g}>
              <line
                x1={toSvgX(g)}
                y1={pad}
                x2={toSvgX(g)}
                y2={height - pad}
                stroke="rgba(148,163,184,0.14)"
                strokeWidth={1}
              />
              <line
                x1={pad}
                y1={toSvgY(g)}
                x2={width - pad}
                y2={toSvgY(g)}
                stroke="rgba(148,163,184,0.14)"
                strokeWidth={1}
              />
            </g>
          ))}
          <rect
            x={pad}
            y={pad}
            width={plotW}
            height={plotH}
            fill="none"
            stroke="rgba(148,163,184,0.22)"
            strokeWidth={1}
          />

          {/* Reference Diagonal */}
          <line
            x1={toSvgX(0)}
            y1={toSvgY(0)}
            x2={toSvgX(1)}
            y2={toSvgY(1)}
            stroke="rgba(148,163,184,0.28)"
            strokeDasharray="3 3"
            strokeWidth={1}
          />

          {/* Live Luma Histogram Silhouette */}
          {histogramPathD && (
            <path d={histogramPathD} fill="rgba(148,163,184,0.14)" />
          )}

          {/* Monotonic Spline Curve */}
          <path
            d={splinePathD}
            fill="none"
            stroke={channelColor}
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Control Points */}
          {activePoints.map((pt, idx) => {
            const isSelected = selectedIdx === idx;
            return (
              <g
                key={`${idx}-${pt.x.toFixed(3)}`}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (idx > 0 && idx < activePoints.length - 1) {
                    updateActiveChannel(activePoints.filter((_, i) => i !== idx));
                    setSelectedIdx(null);
                  }
                }}
              >
                <circle
                  cx={toSvgX(pt.x)}
                  cy={toSvgY(pt.y)}
                  r={isSelected ? 5.5 : 4.2}
                  fill={isSelected ? '#FFFFFF' : '#0A0D14'}
                  stroke={channelColor}
                  strokeWidth={2}
                />
              </g>
            );
          })}
        </svg>

        <div className="px-2.5 py-1.5 border-t border-white/10 bg-[#0B0F18] flex items-center justify-between gap-2 text-[10px] text-slate-400">
          <span className="font-mono tabular-nums">
            {selectedIdx !== null && activePoints[selectedIdx]
              ? `In ${(activePoints[selectedIdx].x * 255).toFixed(0)} · Out ${(activePoints[selectedIdx].y * 255).toFixed(0)}`
              : 'Click curve to add point · Drag to sculpt'}
          </span>
          {canDeleteSelected && (
            <button
              type="button"
              onClick={deleteSelectedPoint}
              className="px-1.5 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 inline-flex items-center gap-1"
            >
              <Trash2 className="w-2.5 h-2.5" />
              <span>Remove</span>
            </button>
          )}
        </div>
      </div>

      {/* Curve Shape Presets */}
      <div className="flex flex-wrap gap-1.5">
        {CURVE_SHAPE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => {
              updateActiveChannel(preset.points);
              setSelectedIdx(null);
            }}
            className="px-2 py-1 rounded bg-[#101522] hover:bg-white/10 border border-white/10 text-[10px] text-slate-300 whitespace-nowrap transition-colors"
          >
            {preset.name}
          </button>
        ))}
      </div>
    </div>
  );
}
