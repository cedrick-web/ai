import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, Eye, EyeOff, Palette, RotateCcw, Sliders, Sparkles, Upload } from 'lucide-react';
import {
  CINEMATIC_LUT_PRESETS,
  DEFAULT_COLOR_GRADE,
  autoBalanceColorGrade,
  blendColorGrades,
  normalizeColorGrade,
  type ColorLutPreset,
} from '../lib/colorGrading';
import { exportColorGradeToCubeLut, parseCubeLut } from '../lib/cubeLut';
import type { ClipColorGrade } from '../types/studio';
import { ColorCurveEditor } from './ColorCurveEditor';
import { ColorWheelControl } from './ColorWheelControl';

interface ColorGradingPanelProps {
  colorGrade: ClipColorGrade;
  blurAmount?: number;
  histogramOverlay?: number[] | null;
  compact?: boolean;
  bypassed?: boolean;
  onToggleBypass?: () => void;
  onAutoGrade?: () => void;
  onChange: (patch: { colorGrade: ClipColorGrade; blurAmount?: number }) => void;
}

const LUT_CATEGORIES: Array<'All' | ColorLutPreset['category']> = [
  'All',
  'Cinema',
  'Commercial',
  'Editorial',
  'Stylized',
];

export function ColorGradingPanel({
  colorGrade,
  blurAmount = 0,
  histogramOverlay,
  compact = false,
  bypassed = false,
  onToggleBypass,
  onAutoGrade,
  onChange,
}: ColorGradingPanelProps) {
  const grade = useMemo(() => normalizeColorGrade(colorGrade), [colorGrade]);

  const [compactSection, setCompactSection] = useState<'wheels' | 'curves' | 'luts'>('wheels');
  const [activeWheel, setActiveWheel] = useState<'lift' | 'gamma' | 'gain'>('lift');
  const [lutCategory, setLutCategory] = useState<'All' | ColorLutPreset['category']>('All');
  const [cubeStatus, setCubeStatus] = useState<string | null>(null);
  const cubeInputRef = useRef<HTMLInputElement | null>(null);

  const handleCubeFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseCubeLut(text, file.name.replace(/\.cube$/i, ''));
      onChange({ colorGrade: parsed.colorGrade });
      setCubeStatus(`Loaded "${parsed.title}" (${parsed.dimension.toUpperCase()} · ${parsed.size}pt)`);
    } catch (err) {
      setCubeStatus(err instanceof Error ? err.message : 'Invalid .cube LUT file.');
    }
  };

  const handleDownloadCubeLut = () => {
    const title = activeLut?.name || grade.lutId || 'Studio Grade';
    const cubeText = exportColorGradeToCubeLut(grade, title, 17);
    const blob = new Blob([cubeText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.cube`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setCubeStatus(`Exported 17×17×17 .cube LUT (${title})`);
  };

  const updateGrade = (partial: Partial<ClipColorGrade>) => {
    onChange({
      colorGrade: normalizeColorGrade({
        ...grade,
        ...partial,
      }),
    });
  };

  const applyLutPreset = (lut: ColorLutPreset, intensity = 1) => {
    const blended = blendColorGrades(DEFAULT_COLOR_GRADE, lut.colorGrade, intensity);
    onChange({
      colorGrade: blended,
      blurAmount: Number(((lut.blurAmount ?? 0) * intensity).toFixed(2)),
    });
  };

  const activeLut = useMemo(
    () => CINEMATIC_LUT_PRESETS.find((l) => l.id === grade.lutId) ?? null,
    [grade.lutId],
  );

  const filteredLuts = useMemo(
    () =>
      lutCategory === 'All'
        ? CINEMATIC_LUT_PRESETS
        : CINEMATIC_LUT_PRESETS.filter((l) => l.category === lutCategory),
    [lutCategory],
  );

  const resetAll = () => {
    onChange({
      colorGrade: { ...DEFAULT_COLOR_GRADE },
      blurAmount: 0,
    });
  };

  const wheelsContent = compact ? (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0A0D14] border border-white/10">
        {(
          [
            { id: 'lift', label: 'Lift' },
            { id: 'gamma', label: 'Gamma' },
            { id: 'gain', label: 'Gain' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveWheel(item.id)}
            className={`py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
              activeWheel === item.id
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {activeWheel === 'lift' && (
        <ColorWheelControl
          label="Lift"
          toneHint="Shadows & Black Point"
          value={grade.lift}
          size={172}
          onChange={(lift) => updateGrade({ lift })}
        />
      )}
      {activeWheel === 'gamma' && (
        <ColorWheelControl
          label="Gamma"
          toneHint="Midtones & Skin"
          value={grade.gamma}
          size={172}
          onChange={(gamma) => updateGrade({ gamma })}
        />
      )}
      {activeWheel === 'gain' && (
        <ColorWheelControl
          label="Gain"
          toneHint="Highlights & Speculars"
          value={grade.gain}
          size={172}
          onChange={(gain) => updateGrade({ gain })}
        />
      )}
    </div>
  ) : (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <ColorWheelControl
        label="Lift"
        toneHint="Shadows & Blacks"
        value={grade.lift}
        size={152}
        onChange={(lift) => updateGrade({ lift })}
      />
      <ColorWheelControl
        label="Gamma"
        toneHint="Midtones & Skin"
        value={grade.gamma}
        size={152}
        onChange={(gamma) => updateGrade({ gamma })}
      />
      <ColorWheelControl
        label="Gain"
        toneHint="Highlights & Whites"
        value={grade.gain}
        size={152}
        onChange={(gain) => updateGrade({ gain })}
      />
    </div>
  );

  const balanceSliders = (
    <div className="p-3 rounded-xl bg-[#0A0D14] border border-white/10 space-y-2.5">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-sky-400" />
          <span>Primary Balance &amp; White Temp</span>
        </h4>
      </div>

      <div className={compact ? 'space-y-2.5' : 'grid sm:grid-cols-2 gap-x-4 gap-y-2.5'}>
        <label className="block">
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>Temperature</span>
            <span className="font-mono tabular-nums text-slate-200">
              {grade.temperature > 0 ? `+${grade.temperature}` : grade.temperature}
            </span>
          </div>
          <input
            type="range"
            aria-label="Color temperature"
            min={-100}
            max={100}
            step={1}
            value={grade.temperature}
            onChange={(e) => updateGrade({ temperature: Number(e.target.value) })}
            className="w-full accent-amber-400 mt-1"
          />
        </label>

        <label className="block">
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>Tint (Green / Magenta)</span>
            <span className="font-mono tabular-nums text-slate-200">
              {grade.tint > 0 ? `+${grade.tint}` : grade.tint}
            </span>
          </div>
          <input
            type="range"
            aria-label="Color tint"
            min={-100}
            max={100}
            step={1}
            value={grade.tint}
            onChange={(e) => updateGrade({ tint: Number(e.target.value) })}
            className="w-full accent-fuchsia-400 mt-1"
          />
        </label>

        <label className="block">
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>Exposure / Lift</span>
            <span className="font-mono tabular-nums text-slate-200">{grade.brightness.toFixed(2)}</span>
          </div>
          <input
            type="range"
            aria-label="Brightness exposure"
            min={-0.4}
            max={0.4}
            step={0.01}
            value={grade.brightness}
            onChange={(e) => updateGrade({ brightness: Number(e.target.value) })}
            className="w-full accent-sky-400 mt-1"
          />
        </label>

        <label className="block">
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>Contrast</span>
            <span className="font-mono tabular-nums text-slate-200">{grade.contrast.toFixed(2)}</span>
          </div>
          <input
            type="range"
            aria-label="Contrast"
            min={0.5}
            max={1.8}
            step={0.01}
            value={grade.contrast}
            onChange={(e) => updateGrade({ contrast: Number(e.target.value) })}
            className="w-full accent-sky-400 mt-1"
          />
        </label>

        <label className="block">
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>Saturation</span>
            <span className="font-mono tabular-nums text-slate-200">{grade.saturation.toFixed(2)}</span>
          </div>
          <input
            type="range"
            aria-label="Saturation"
            min={0}
            max={2}
            step={0.02}
            value={grade.saturation}
            onChange={(e) => updateGrade({ saturation: Number(e.target.value) })}
            className="w-full accent-sky-400 mt-1"
          />
        </label>

        <label className="block">
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>Optical Halation Blur</span>
            <span className="font-mono tabular-nums text-slate-200">{blurAmount.toFixed(1)}px</span>
          </div>
          <input
            type="range"
            aria-label="Gaussian blur"
            min={0}
            max={12}
            step={0.2}
            value={blurAmount}
            onChange={(e) =>
              onChange({
                colorGrade: grade,
                blurAmount: Number(e.target.value),
              })
            }
            className="w-full accent-sky-400 mt-1"
          />
        </label>
      </div>
    </div>
  );

  const lutBrowser = (
    <div className="p-3 rounded-xl bg-[#0A0D14] border border-white/10 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
          <Palette className="w-3.5 h-3.5 text-amber-300" />
          <span>Cinema LUT Library ({CINEMATIC_LUT_PRESETS.length})</span>
        </h4>
        <div className="flex items-center gap-1.5">
          <input
            ref={cubeInputRef}
            type="file"
            accept=".cube"
            onChange={(e) => void handleCubeFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => cubeInputRef.current?.click()}
            className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-medium text-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Upload className="w-3 h-3 text-sky-300" />
            <span>Import .cube</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadCubeLut}
            className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-medium text-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Download className="w-3 h-3 text-emerald-300" />
            <span>Export .cube</span>
          </button>
        </div>
      </div>

      {cubeStatus && (
        <div className="px-2.5 py-1.5 rounded bg-sky-500/10 border border-sky-400/30 text-[10px] text-sky-200 flex items-center justify-between gap-2">
          <span className="truncate">{cubeStatus}</span>
          <button
            type="button"
            onClick={() => setCubeStatus(null)}
            className="text-slate-400 hover:text-white shrink-0"
          >
            Clear
          </button>
        </div>
      )}

      {/* Category Filter */}
      <div className="flex flex-wrap gap-1">
        {LUT_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setLutCategory(cat)}
            className={`px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap transition-colors ${
              lutCategory === cat
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/35'
                : 'bg-white/5 text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Intensity Blend Slider when a LUT is active */}
      {activeLut && (
        <label className="block pt-0.5">
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>LUT Strength ({activeLut.name})</span>
            <span className="font-mono tabular-nums text-sky-300">
              {Math.round(grade.lutIntensity * 100)}%
            </span>
          </div>
          <input
            type="range"
            aria-label="LUT strength intensity"
            min={0.1}
            max={1}
            step={0.05}
            value={grade.lutIntensity}
            onChange={(e) => applyLutPreset(activeLut, Number(e.target.value))}
            className="w-full accent-amber-400 mt-1"
          />
        </label>
      )}

      {/* LUT Grid */}
      <div className={compact ? 'grid grid-cols-1 gap-1.5' : 'grid sm:grid-cols-2 lg:grid-cols-5 gap-2'}>
        {filteredLuts.map((lut) => {
          const isSelected = grade.lutId === lut.id;
          return (
            <button
              key={lut.id}
              type="button"
              onClick={() => applyLutPreset(lut, 1)}
              className={`p-2 rounded-lg border text-left transition-all ${
                isSelected
                  ? 'border-sky-400/60 bg-sky-500/15 shadow-sm'
                  : 'border-white/10 bg-[#101522] hover:border-white/25 hover:bg-white/[0.04]'
              }`}
            >
              {/* Color Mood Preview Bar */}
              <div
                aria-hidden="true"
                className="h-2.5 w-full rounded mb-1.5 border border-white/10"
                style={{
                  background: `linear-gradient(90deg, ${lut.swatchColors[0]} 0%, ${lut.swatchColors[1]} 50%, ${lut.swatchColors[2]} 100%)`,
                }}
              />
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-medium text-slate-100 truncate">
                  {lut.name}
                </span>
                <span className="text-[9px] font-mono text-slate-400 shrink-0">
                  {lut.category}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-0.5 line-clamp-1">
                {lut.description}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {/* Header Controls */}
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
          <span>Color Grading Suite</span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              if (onAutoGrade) onAutoGrade();
              else onChange({ colorGrade: autoBalanceColorGrade(null), blurAmount: 0 });
            }}
            className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-[11px] font-semibold text-emerald-200 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3" />
            <span>Auto Grade</span>
          </button>
          {onToggleBypass && (
            <button
              type="button"
              aria-pressed={bypassed}
              onClick={onToggleBypass}
              className={`px-2 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 border whitespace-nowrap transition-colors ${
                bypassed
                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              {bypassed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              <span>{bypassed ? 'Bypassed (Original)' : 'Bypass Grade'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={resetAll}
            className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-slate-300 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Grade</span>
          </button>
        </div>
      </div>

      {compact ? (
        <>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0A0D14] border border-white/10">
            <button
              type="button"
              onClick={() => setCompactSection('wheels')}
              className={`py-1 rounded text-[11px] font-medium whitespace-nowrap ${
                compactSection === 'wheels'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Color Wheels
            </button>
            <button
              type="button"
              onClick={() => setCompactSection('curves')}
              className={`py-1 rounded text-[11px] font-medium whitespace-nowrap ${
                compactSection === 'curves'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              RGB Curves
            </button>
            <button
              type="button"
              onClick={() => setCompactSection('luts')}
              className={`py-1 rounded text-[11px] font-medium whitespace-nowrap ${
                compactSection === 'luts'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              LUTs &amp; Tone
            </button>
          </div>

          {compactSection === 'wheels' && (
            <>
              {wheelsContent}
              {balanceSliders}
            </>
          )}
          {compactSection === 'curves' && (
            <ColorCurveEditor
              curves={grade.curves}
              histogramOverlay={histogramOverlay}
              onChange={(curves) => updateGrade({ curves })}
            />
          )}
          {compactSection === 'luts' && (
            <>
              {lutBrowser}
              {balanceSliders}
            </>
          )}
        </>
      ) : (
        <div className="space-y-4">
          <div className="grid xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7 min-w-0 space-y-4">
              {wheelsContent}
              {balanceSliders}
            </div>
            <div className="xl:col-span-5 min-w-0">
              <ColorCurveEditor
                curves={grade.curves}
                histogramOverlay={histogramOverlay}
                height={240}
                onChange={(curves) => updateGrade({ curves })}
              />
            </div>
          </div>
          {lutBrowser}
        </div>
      )}
    </div>
  );
}
