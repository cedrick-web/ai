import { useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  DEFAULT_WHEEL_VALUE,
  isNeutralWheel,
  polarToRgbWheel,
  rgbWheelToPolar,
} from '../lib/colorGrading';
import type { ColorWheelValue } from '../types/studio';

interface ColorWheelControlProps {
  label: string;
  toneHint: string;
  value: ColorWheelValue;
  size?: number;
  onChange: (next: ColorWheelValue) => void;
}

export function ColorWheelControl({
  label,
  toneHint,
  value,
  size = 152,
  onChange,
}: ColorWheelControlProps) {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const puck = rgbWheelToPolar(value);
  const neutral = isNeutralWheel(value);
  const radiusPx = size / 2;
  const puckLeft = radiusPx + puck.x * (radiusPx - 10);
  const puckTop = radiusPx + puck.y * (radiusPx - 10);

  const updateFromClientPos = (clientX: number, clientY: number) => {
    const el = wheelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = Math.max(1, rect.width / 2 - 8);
    let dx = (clientX - cx) / maxR;
    let dy = (clientY - cy) / maxR;
    const mag = Math.hypot(dx, dy);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
    }
    const rgb = polarToRgbWheel(dx, dy);
    onChange({ ...value, ...rgb });
  };

  return (
    <div className="p-3 rounded-xl bg-[#0A0D14] border border-white/10 flex flex-col items-center gap-2.5">
      <div className="w-full flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-100 leading-tight">{label}</div>
          <div className="text-[10px] text-slate-500 leading-tight">{toneHint}</div>
        </div>
        <button
          type="button"
          aria-label={`Reset ${label} wheel`}
          disabled={neutral}
          onClick={() => onChange({ ...DEFAULT_WHEEL_VALUE })}
          className="p-1 rounded bg-white/5 hover:bg-white/10 disabled:opacity-35 text-slate-300 border border-white/10 transition-colors"
          title={`Reset ${label}`}
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>

      {/* Interactive 2D Chromatic Wheel */}
      <div
        ref={wheelRef}
        role="slider"
        tabIndex={0}
        aria-label={`${label} chrominance color wheel`}
        aria-valuetext={`R ${value.r.toFixed(2)} G ${value.g.toFixed(2)} B ${value.b.toFixed(2)}`}
        onKeyDown={(e) => {
          const step = 0.08;
          let dx = puck.x;
          let dy = puck.y;
          if (e.key === 'ArrowLeft') dx -= step;
          else if (e.key === 'ArrowRight') dx += step;
          else if (e.key === 'ArrowUp') dy -= step;
          else if (e.key === 'ArrowDown') dy += step;
          else return;
          e.preventDefault();
          const mag = Math.hypot(dx, dy);
          if (mag > 1) {
            dx /= mag;
            dy /= mag;
          }
          onChange({ ...value, ...polarToRgbWheel(dx, dy) });
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          updateFromClientPos(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          updateFromClientPos(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (dragging) {
            e.currentTarget.releasePointerCapture(e.pointerId);
            setDragging(false);
          }
        }}
        onDoubleClick={() => onChange({ ...DEFAULT_WHEEL_VALUE })}
        style={{ width: size, height: size }}
        className="relative rounded-full cursor-crosshair select-none touch-none border border-white/20 shadow-[inset_0_0_24px_rgba(0,0,0,0.65)] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
      >
        {/* Rec.709 Conic Chrominance Wheel */}
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full opacity-90"
          style={{
            background:
              'radial-gradient(circle, rgba(24,30,44,0.92) 0%, rgba(24,30,44,0.38) 45%, rgba(0,0,0,0) 78%), conic-gradient(from 0deg, #ff3b3b 0deg, #ffd43b 60deg, #38d969 120deg, #22d3ee 180deg, #3b82f6 240deg, #d946ef 300deg, #ff3b3b 360deg)',
          }}
        />
        {/* Subtle Center Crosshair & Inner Ring */}
        <div
          aria-hidden="true"
          className="absolute inset-[22%] rounded-full border border-white/10 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-2 bottom-2 w-px bg-white/15 -translate-x-1/2 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute top-1/2 left-2 right-2 h-px bg-white/15 -translate-y-1/2 pointer-events-none"
        />
        {/* Hue Axis Markers */}
        <span
          aria-hidden="true"
          className="absolute top-1 left-1/2 -translate-x-1/2 text-[9px] font-mono font-bold text-rose-200/80 pointer-events-none"
        >
          R
        </span>
        <span
          aria-hidden="true"
          className="absolute bottom-2.5 right-3 text-[9px] font-mono font-bold text-emerald-200/80 pointer-events-none"
        >
          G
        </span>
        <span
          aria-hidden="true"
          className="absolute bottom-2.5 left-3 text-[9px] font-mono font-bold text-sky-200/80 pointer-events-none"
        >
          B
        </span>

        {/* Vector Line + Puck */}
        <svg
          aria-hidden="true"
          width={size}
          height={size}
          className="absolute inset-0 pointer-events-none"
        >
          <line
            x1={radiusPx}
            y1={radiusPx}
            x2={puckLeft}
            y2={puckTop}
            stroke="rgba(255,255,255,0.6)"
            strokeWidth={1.2}
          />
        </svg>
        <div
          aria-hidden="true"
          style={{
            left: puckLeft,
            top: puckTop,
            transform: 'translate(-50%, -50%)',
          }}
          className={`absolute w-3.5 h-3.5 rounded-full border-2 border-white shadow-md pointer-events-none ${
            dragging ? 'bg-sky-400 scale-110' : 'bg-slate-950/80'
          }`}
        />
      </div>

      {/* Master Luminance (Y) Slider */}
      <div className="w-full space-y-1">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>Master Luma (Y)</span>
          <span className="font-mono tabular-nums text-slate-200">
            {value.y >= 0 ? `+${value.y.toFixed(2)}` : value.y.toFixed(2)}
          </span>
        </div>
        <input
          type="range"
          aria-label={`${label} master luminance`}
          min={-0.5}
          max={0.5}
          step={0.01}
          value={value.y}
          onChange={(e) => onChange({ ...value, y: Number(e.target.value) })}
          className="w-full accent-sky-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
        />
      </div>

      {/* Tabular RGB Readouts */}
      <div className="w-full grid grid-cols-3 gap-1 text-center font-mono text-[10px] tabular-nums pt-0.5 border-t border-white/10">
        <div className="py-1 rounded bg-[#101522] text-rose-300">
          R {value.r >= 0 ? `+${value.r.toFixed(2)}` : value.r.toFixed(2)}
        </div>
        <div className="py-1 rounded bg-[#101522] text-emerald-300">
          G {value.g >= 0 ? `+${value.g.toFixed(2)}` : value.g.toFixed(2)}
        </div>
        <div className="py-1 rounded bg-[#101522] text-sky-300">
          B {value.b >= 0 ? `+${value.b.toFixed(2)}` : value.b.toFixed(2)}
        </div>
      </div>
    </div>
  );
}
