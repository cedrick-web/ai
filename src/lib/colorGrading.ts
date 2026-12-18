import type {
  ClipColorGrade,
  ColorCurveChannel,
  ColorCurvePoint,
  ColorCurvesConfig,
  ColorWheelValue,
} from '../types/studio.ts';

export const DEFAULT_WHEEL_VALUE: ColorWheelValue = {
  r: 0,
  g: 0,
  b: 0,
  y: 0,
};

export const DEFAULT_CURVE_POINTS: ColorCurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

export const DEFAULT_CURVES_CONFIG: ColorCurvesConfig = {
  master: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
};

export interface NormalizedColorGrade {
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
  lift: ColorWheelValue;
  gamma: ColorWheelValue;
  gain: ColorWheelValue;
  curves: ColorCurvesConfig;
  lutId: string | null;
  lutIntensity: number;
}

export const DEFAULT_COLOR_GRADE: NormalizedColorGrade = {
  brightness: 0,
  contrast: 1,
  saturation: 1,
  temperature: 0,
  tint: 0,
  lift: { ...DEFAULT_WHEEL_VALUE },
  gamma: { ...DEFAULT_WHEEL_VALUE },
  gain: { ...DEFAULT_WHEEL_VALUE },
  curves: {
    master: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  },
  lutId: null,
  lutIntensity: 1,
};

export function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function normalizeWheelValue(wheel?: Partial<ColorWheelValue> | null): ColorWheelValue {
  return {
    r: clamp(wheel?.r ?? 0, -1, 1),
    g: clamp(wheel?.g ?? 0, -1, 1),
    b: clamp(wheel?.b ?? 0, -1, 1),
    y: clamp(wheel?.y ?? 0, -1, 1),
  };
}

export function normalizeCurvePoints(points?: ColorCurvePoint[] | null): ColorCurvePoint[] {
  if (!Array.isArray(points) || points.length < 2) {
    return [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
  }
  const sorted = points
    .map((p) => ({
      x: clamp(Number(p.x), 0, 1),
      y: clamp(Number(p.y), 0, 1),
    }))
    .sort((a, b) => a.x - b.x);

  const deduped: ColorCurvePoint[] = [];
  for (const pt of sorted) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(prev.x - pt.x) < 0.005) {
      deduped[deduped.length - 1] = pt;
    } else {
      deduped.push(pt);
    }
  }
  if (deduped.length === 0) {
    return [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
  }
  deduped[0] = { x: 0, y: deduped[0].x <= 0.02 ? deduped[0].y : 0 };
  const lastIdx = deduped.length - 1;
  deduped[lastIdx] = { x: 1, y: deduped[lastIdx].x >= 0.98 ? deduped[lastIdx].y : 1 };
  if (deduped.length < 2) {
    return [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
  }
  return deduped;
}

export function normalizeColorGrade(grade?: Partial<ClipColorGrade> | null): NormalizedColorGrade {
  return {
    brightness: clamp(grade?.brightness ?? 0, -0.5, 0.5),
    contrast: clamp(grade?.contrast ?? 1, 0.5, 2.0),
    saturation: clamp(grade?.saturation ?? 1, 0, 2.0),
    temperature: clamp(grade?.temperature ?? 0, -100, 100),
    tint: clamp(grade?.tint ?? 0, -100, 100),
    lift: normalizeWheelValue(grade?.lift),
    gamma: normalizeWheelValue(grade?.gamma),
    gain: normalizeWheelValue(grade?.gain),
    curves: {
      master: normalizeCurvePoints(grade?.curves?.master),
      r: normalizeCurvePoints(grade?.curves?.r),
      g: normalizeCurvePoints(grade?.curves?.g),
      b: normalizeCurvePoints(grade?.curves?.b),
    },
    lutId: grade?.lutId ?? null,
    lutIntensity: clamp(grade?.lutIntensity ?? 1, 0, 1),
  };
}

export function isIdentityCurve(points: ColorCurvePoint[]): boolean {
  const norm = normalizeCurvePoints(points);
  if (norm.length !== 2) return false;
  return (
    Math.abs(norm[0].x) < 0.004 &&
    Math.abs(norm[0].y) < 0.004 &&
    Math.abs(norm[1].x - 1) < 0.004 &&
    Math.abs(norm[1].y - 1) < 0.004
  );
}

/**
 * Fritsch-Carlson monotone cubic spline interpolation for smooth, overshoot-free color curves.
 */
export function evaluateColorCurve(points: ColorCurvePoint[], x: number): number {
  const pts = normalizeCurvePoints(points);
  const cx = clamp(x, 0, 1);
  if (cx <= pts[0].x) return clamp(pts[0].y, 0, 1);
  if (cx >= pts[pts.length - 1].x) return clamp(pts[pts.length - 1].y, 0, 1);
  if (pts.length === 2) {
    const dx = pts[1].x - pts[0].x;
    if (dx <= 1e-6) return pts[0].y;
    const t = (cx - pts[0].x) / dx;
    return clamp(pts[0].y + t * (pts[1].y - pts[0].y), 0, 1);
  }

  const n = pts.length;
  const dxs: number[] = [];
  const dys: number[] = [];
  const ms: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const dx = Math.max(1e-5, pts[i + 1].x - pts[i].x);
    const dy = pts[i + 1].y - pts[i].y;
    dxs.push(dx);
    dys.push(dy);
    ms.push(dy / dx);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = ms[0];
  tangents[n - 1] = ms[n - 2];

  for (let i = 1; i < n - 1; i++) {
    const m0 = ms[i - 1];
    const m1 = ms[i];
    if (m0 * m1 <= 0) {
      tangents[i] = 0;
    } else {
      const common = dxs[i - 1] + dxs[i];
      const w1 = dxs[i - 1] + common;
      const w2 = dxs[i] + common;
      tangents[i] = (3 * common) / (w1 / m0 + w2 / m1);
    }
  }

  let seg = n - 2;
  for (let i = 0; i < n - 1; i++) {
    if (cx >= pts[i].x && cx <= pts[i + 1].x) {
      seg = i;
      break;
    }
  }

  const h = dxs[seg];
  const t = (cx - pts[seg].x) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  const y = h00 * pts[seg].y + h10 * h * tangents[seg] + h01 * pts[seg + 1].y + h11 * h * tangents[seg + 1];
  return clamp(y, 0, 1);
}

/**
 * Applies ASC CDL / DaVinci-style Lift (shadows pivot around 1),
 * Gain (highlights multiplier), and Gamma (power midtones curve) to a normalized channel value.
 */
export function applyLiftGammaGain(
  value: number,
  liftOffset: number,
  gammaOffset: number,
  gainOffset: number,
): number {
  const v0 = clamp(value, 0, 1);
  // Lift moves blacks while holding white point anchored at 1.0
  const liftShift = clamp(liftOffset, -1, 1) * 0.32;
  const lifted = v0 + liftShift * (1 - v0);
  // Gain scales highlights proportionally
  const gainScale = 1 + clamp(gainOffset, -1, 1) * 0.45;
  const gained = clamp(lifted * gainScale, 0, 1);
  // Gamma bends midtones smoothly via power curve
  const gammaPower = Math.pow(2, -clamp(gammaOffset, -1, 1) * 0.65);
  return clamp(Math.pow(gained, gammaPower), 0, 1);
}

export function isNeutralWheel(w: ColorWheelValue): boolean {
  return (
    Math.abs(w.r) < 0.004 &&
    Math.abs(w.g) < 0.004 &&
    Math.abs(w.b) < 0.004 &&
    Math.abs(w.y) < 0.004
  );
}

export function hasAdvancedColorGrade(grade?: Partial<ClipColorGrade> | null): boolean {
  const g = normalizeColorGrade(grade);
  if (Math.abs(g.temperature) >= 0.5 || Math.abs(g.tint) >= 0.5) return true;
  if (!isNeutralWheel(g.lift) || !isNeutralWheel(g.gamma) || !isNeutralWheel(g.gain)) return true;
  if (
    !isIdentityCurve(g.curves.master) ||
    !isIdentityCurve(g.curves.r) ||
    !isIdentityCurve(g.curves.g) ||
    !isIdentityCurve(g.curves.b)
  ) {
    return true;
  }
  return false;
}

export function computeChannelTransferTable(
  grade: Partial<ClipColorGrade> | null | undefined,
  channel: 'r' | 'g' | 'b',
  samples = 65,
): number[] {
  const g = normalizeColorGrade(grade);
  const table: number[] = [];
  const tempNorm = g.temperature / 100; // -1..1 (+ = warm)
  const tintNorm = g.tint / 100;        // -1..1 (+ = magenta, - = green)

  const tempShift = channel === 'r' ? tempNorm * 0.14 : channel === 'b' ? -tempNorm * 0.14 : tempNorm * 0.02;
  const tintShift = channel === 'g' ? -tintNorm * 0.12 : tintNorm * 0.06;

  const liftCh = g.lift[channel] + g.lift.y + tempShift * 0.35 + tintShift * 0.35;
  const gammaCh = g.gamma[channel] + g.gamma.y + tempShift * 0.75 + tintShift * 0.75;
  const gainCh = g.gain[channel] + g.gain.y + tempShift * 0.5 + tintShift * 0.5;

  for (let i = 0; i < samples; i++) {
    const x = i / Math.max(1, samples - 1);
    const m = evaluateColorCurve(g.curves.master, x);
    const c = evaluateColorCurve(g.curves[channel], m);
    const graded = applyLiftGammaGain(c, liftCh, gammaCh, gainCh);
    table.push(Number(clamp(graded, 0, 1).toFixed(4)));
  }

  return table;
}

export function buildSvgCurveTables(
  grade?: Partial<ClipColorGrade> | null,
  samples = 65,
): {
  rStr: string;
  gStr: string;
  bStr: string;
  hasCustomTransfer: boolean;
} {
  const hasCustomTransfer = hasAdvancedColorGrade(grade);
  if (!hasCustomTransfer) {
    return { rStr: '0 1', gStr: '0 1', bStr: '0 1', hasCustomTransfer: false };
  }
  return {
    rStr: computeChannelTransferTable(grade, 'r', samples).join(' '),
    gStr: computeChannelTransferTable(grade, 'g', samples).join(' '),
    bStr: computeChannelTransferTable(grade, 'b', samples).join(' '),
    hasCustomTransfer: true,
  };
}

/**
 * Generates deterministic FFmpeg filter expressions (`eq`, `colorbalance`, `curves`)
 * matching the browser preview math cleanly for cloud MP4/WebM exports.
 */
export function buildFfmpegColorFilters(grade?: Partial<ClipColorGrade> | null): string[] {
  const g = normalizeColorGrade(grade);
  const filters: string[] = [];

  if (
    Math.abs(g.brightness) > 0.004 ||
    Math.abs(g.contrast - 1) > 0.004 ||
    Math.abs(g.saturation - 1) > 0.004
  ) {
    filters.push(
      `eq=brightness=${g.brightness.toFixed(3)}:contrast=${g.contrast.toFixed(3)}:saturation=${g.saturation.toFixed(3)}`,
    );
  }

  const tempNorm = g.temperature / 100;
  const tintNorm = g.tint / 100;

  const rs = clamp(g.lift.r + g.lift.y + tempNorm * 0.14 + tintNorm * 0.08, -1, 1);
  const gs = clamp(g.lift.g + g.lift.y - tintNorm * 0.14, -1, 1);
  const bs = clamp(g.lift.b + g.lift.y - tempNorm * 0.14 + tintNorm * 0.08, -1, 1);

  const rm = clamp(g.gamma.r + g.gamma.y + tempNorm * 0.22 + tintNorm * 0.12, -1, 1);
  const gm = clamp(g.gamma.g + g.gamma.y - tintNorm * 0.22, -1, 1);
  const bm = clamp(g.gamma.b + g.gamma.y - tempNorm * 0.22 + tintNorm * 0.12, -1, 1);

  const rh = clamp(g.gain.r + g.gain.y + tempNorm * 0.18 + tintNorm * 0.1, -1, 1);
  const gh = clamp(g.gain.g + g.gain.y - tintNorm * 0.18, -1, 1);
  const bh = clamp(g.gain.b + g.gain.y - tempNorm * 0.18 + tintNorm * 0.1, -1, 1);

  if (
    [rs, gs, bs, rm, gm, bm, rh, gh, bh].some((val) => Math.abs(val) > 0.004)
  ) {
    filters.push(
      `colorbalance=rs=${rs.toFixed(3)}:gs=${gs.toFixed(3)}:bs=${bs.toFixed(3)}:rm=${rm.toFixed(3)}:gm=${gm.toFixed(3)}:bm=${bm.toFixed(3)}:rh=${rh.toFixed(3)}:gh=${gh.toFixed(3)}:bh=${bh.toFixed(3)}`,
    );
  }

  const curveArgs: string[] = [];
  (['master', 'r', 'g', 'b'] as const).forEach((ch) => {
    const pts = normalizeCurvePoints(g.curves[ch]);
    if (!isIdentityCurve(pts)) {
      const ffmpegKey = ch === 'master' ? 'm' : ch;
      const serialized = pts.map((p) => `${p.x.toFixed(3)}/${p.y.toFixed(3)}`).join(' ');
      curveArgs.push(`${ffmpegKey}='${serialized}'`);
    }
  });

  if (curveArgs.length > 0) {
    filters.push(`curves=${curveArgs.join(':')}`);
  }

  return filters;
}

/**
 * Converts polar wheel coordinates (dx, dy in unit circle [-1..1]) into
 * Rec.709 RGB chrominance offsets matching the CSS conic-gradient wheel:
 * Red = 12 o'clock (-PI/2), Green = 4 o'clock / bottom-right (+PI/6), Blue = 8 o'clock / bottom-left (+5PI/6).
 */
export function polarToRgbWheel(dx: number, dy: number): { r: number; g: number; b: number } {
  const mag = Math.min(1, Math.hypot(dx, dy));
  if (mag < 1e-4) return { r: 0, g: 0, b: 0 };
  const angle = Math.atan2(dy, dx);
  const r = Math.cos(angle + Math.PI / 2) * mag;
  const g = Math.cos(angle - Math.PI / 6) * mag;
  const b = Math.cos(angle - (Math.PI * 5) / 6) * mag;
  return {
    r: Number(clamp(r * 0.55, -1, 1).toFixed(3)),
    g: Number(clamp(g * 0.55, -1, 1).toFixed(3)),
    b: Number(clamp(b * 0.55, -1, 1).toFixed(3)),
  };
}

/**
 * Converts RGB wheel chrominance offsets back into unit circle (dx, dy) coordinates for puck display.
 */
export function rgbWheelToPolar(w: Pick<ColorWheelValue, 'r' | 'g' | 'b'>): { x: number; y: number } {
  const scale = 1 / 0.55;
  const r = w.r * scale;
  const g = w.g * scale;
  const b = w.b * scale;
  const vx =
    r * Math.cos(-Math.PI / 2) +
    g * Math.cos(Math.PI / 6) +
    b * Math.cos((Math.PI * 5) / 6);
  const vy =
    r * Math.sin(-Math.PI / 2) +
    g * Math.sin(Math.PI / 6) +
    b * Math.sin((Math.PI * 5) / 6);
  const px = vx * (2 / 3);
  const py = vy * (2 / 3);
  const mag = Math.hypot(px, py);
  if (mag > 1) {
    return { x: px / mag, y: py / mag };
  }
  return { x: px, y: py };
}

export interface ColorLutPreset {
  id: string;
  name: string;
  category: 'Cinema' | 'Commercial' | 'Editorial' | 'Stylized';
  description: string;
  swatchColors: [string, string, string];
  colorGrade: NormalizedColorGrade;
  blurAmount?: number;
}

function makePresetGrade(partial: Partial<ClipColorGrade>, id: string): NormalizedColorGrade {
  return normalizeColorGrade({ ...partial, lutId: id, lutIntensity: 1 });
}

export const CINEMATIC_LUT_PRESETS: ColorLutPreset[] = [
  {
    id: 'teal-orange',
    name: 'Anamorphic Teal & Orange',
    category: 'Cinema',
    description: 'Blockbuster shadow cyan separation with golden skin highlights',
    swatchColors: ['#0E3A47', '#C96A32', '#FFD19B'],
    colorGrade: makePresetGrade(
      {
        brightness: -0.02,
        contrast: 1.24,
        saturation: 1.26,
        temperature: 14,
        tint: -6,
        lift: { r: -0.14, g: 0.04, b: 0.14, y: -0.04 },
        gamma: { r: 0.06, g: -0.02, b: -0.06, y: 0.02 },
        gain: { r: 0.14, g: 0.03, b: -0.12, y: 0.04 },
        curves: {
          master: [
            { x: 0, y: 0.02 },
            { x: 0.25, y: 0.19 },
            { x: 0.75, y: 0.82 },
            { x: 1, y: 0.98 },
          ],
          r: [{ x: 0, y: 0 }, { x: 0.65, y: 0.7 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          b: [{ x: 0, y: 0.05 }, { x: 0.72, y: 0.67 }, { x: 1, y: 0.94 }],
        },
      },
      'teal-orange',
    ),
  },
  {
    id: 'kodak-warm',
    name: 'Kodak 2383 Warm Gold',
    category: 'Cinema',
    description: 'Rich print-film toe, golden midtones, and rolled highlights',
    swatchColors: ['#291810', '#B87A3D', '#FCE2B6'],
    colorGrade: makePresetGrade(
      {
        brightness: 0.03,
        contrast: 1.14,
        saturation: 1.2,
        temperature: 22,
        tint: 4,
        lift: { r: 0.04, g: 0.01, b: -0.05, y: 0.02 },
        gamma: { r: 0.08, g: 0.02, b: -0.08, y: 0.03 },
        gain: { r: 0.12, g: 0.04, b: -0.1, y: 0.02 },
        curves: {
          master: [
            { x: 0, y: 0.03 },
            { x: 0.24, y: 0.2 },
            { x: 0.76, y: 0.81 },
            { x: 1, y: 0.96 },
          ],
          r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          b: [{ x: 0, y: 0 }, { x: 1, y: 0.95 }],
        },
      },
      'kodak-warm',
    ),
  },
  {
    id: 'cinema-contrast',
    name: 'Cinema Rec.709 Contrast',
    category: 'Cinema',
    description: 'Neutral punchy S-curve with deep blacks and crisp speculars',
    swatchColors: ['#0F172A', '#475569', '#F8FAFC'],
    colorGrade: makePresetGrade(
      {
        brightness: -0.02,
        contrast: 1.2,
        saturation: 1.12,
        temperature: 2,
        tint: 0,
        lift: { r: 0, g: 0, b: 0.02, y: -0.05 },
        gamma: { r: 0, g: 0, b: 0, y: 0.02 },
        gain: { r: 0.02, g: 0.02, b: 0, y: 0.06 },
        curves: {
          master: [
            { x: 0, y: 0 },
            { x: 0.22, y: 0.17 },
            { x: 0.78, y: 0.84 },
            { x: 1, y: 1 },
          ],
          r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        },
      },
      'cinema-contrast',
    ),
  },
  {
    id: 'commercial-clean',
    name: 'Commercial Crisp Luxury',
    category: 'Commercial',
    description: 'True skin fidelity, clean whites, balanced micro-contrast for ads',
    swatchColors: ['#1E293B', '#8E9BAE', '#FFFFFF'],
    colorGrade: makePresetGrade(
      {
        brightness: 0.04,
        contrast: 1.12,
        saturation: 1.08,
        temperature: 4,
        tint: 2,
        lift: { r: 0, g: 0, b: 0.01, y: 0.01 },
        gamma: { r: 0.02, g: 0.01, b: -0.01, y: 0.04 },
        gain: { r: 0.03, g: 0.03, b: 0.02, y: 0.05 },
        curves: {
          master: [
            { x: 0, y: 0.01 },
            { x: 0.28, y: 0.25 },
            { x: 0.72, y: 0.78 },
            { x: 1, y: 1 },
          ],
          r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        },
      },
      'commercial-clean',
    ),
  },
  {
    id: 'golden-hour-film',
    name: 'Golden Hour Natural',
    category: 'Commercial',
    description: 'Soft amber sunlight sheen with smooth shadow rolloff',
    swatchColors: ['#3B2618', '#D9934E', '#FFF0C2'],
    colorGrade: makePresetGrade(
      {
        brightness: 0.05,
        contrast: 1.08,
        saturation: 1.18,
        temperature: 32,
        tint: 6,
        lift: { r: 0.05, g: 0.02, b: -0.04, y: 0.04 },
        gamma: { r: 0.09, g: 0.03, b: -0.07, y: 0.05 },
        gain: { r: 0.14, g: 0.05, b: -0.1, y: 0.06 },
        curves: {
          master: [
            { x: 0, y: 0.04 },
            { x: 0.5, y: 0.55 },
            { x: 1, y: 0.99 },
          ],
          r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          b: [{ x: 0, y: 0 }, { x: 1, y: 0.93 }],
        },
      },
      'golden-hour-film',
    ),
  },
  {
    id: 'nordic-crisp',
    name: 'Nordic Slate Matte',
    category: 'Editorial',
    description: 'Cool slate shadows, lifted black floor, muted editorial saturation',
    swatchColors: ['#1C2B36', '#5F7787', '#DAE6EE'],
    colorGrade: makePresetGrade(
      {
        brightness: 0.02,
        contrast: 1.12,
        saturation: 0.74,
        temperature: -18,
        tint: -4,
        lift: { r: -0.06, g: 0.02, b: 0.09, y: 0.06 },
        gamma: { r: -0.04, g: 0, b: 0.06, y: 0.01 },
        gain: { r: -0.02, g: 0.02, b: 0.05, y: -0.02 },
        curves: {
          master: [
            { x: 0, y: 0.06 },
            { x: 0.26, y: 0.24 },
            { x: 0.78, y: 0.8 },
            { x: 1, y: 0.95 },
          ],
          r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          b: [{ x: 0, y: 0.04 }, { x: 1, y: 1 }],
        },
      },
      'nordic-crisp',
    ),
  },
  {
    id: 'bleach-bypass',
    name: 'Bleach Bypass Grit',
    category: 'Editorial',
    description: 'Silver-retention crisp contrast with desaturated steel tone',
    swatchColors: ['#12151C', '#565F6B', '#DDE2E8'],
    colorGrade: makePresetGrade(
      {
        brightness: -0.05,
        contrast: 1.44,
        saturation: 0.56,
        temperature: -8,
        tint: -2,
        lift: { r: -0.03, g: -0.01, b: 0.04, y: -0.08 },
        gamma: { r: 0, g: 0, b: 0.02, y: -0.04 },
        gain: { r: 0.04, g: 0.04, b: 0.04, y: 0.09 },
        curves: {
          master: [
            { x: 0, y: 0 },
            { x: 0.22, y: 0.13 },
            { x: 0.75, y: 0.85 },
            { x: 1, y: 1 },
          ],
          r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        },
      },
      'bleach-bypass',
    ),
  },
  {
    id: 'noir-mono',
    name: 'Noir Silver Gelatin',
    category: 'Editorial',
    description: 'Dramatic monochrome with deep inks and luminous skin whites',
    swatchColors: ['#090A0D', '#626873', '#F4F6FA'],
    colorGrade: makePresetGrade(
      {
        brightness: -0.04,
        contrast: 1.38,
        saturation: 0,
        temperature: 0,
        tint: 0,
        lift: { r: 0, g: 0, b: 0, y: -0.08 },
        gamma: { r: 0, g: 0, b: 0, y: 0.04 },
        gain: { r: 0, g: 0, b: 0, y: 0.1 },
        curves: {
          master: [
            { x: 0, y: 0 },
            { x: 0.2, y: 0.13 },
            { x: 0.72, y: 0.82 },
            { x: 1, y: 1 },
          ],
          r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        },
      },
      'noir-mono',
    ),
  },
  {
    id: 'cyber-vivid',
    name: 'Cyber Neon Split',
    category: 'Stylized',
    description: 'Electric magenta highlights over deep cyan-indigo shadows',
    swatchColors: ['#13103A', '#8B2FD9', '#38BDF8'],
    colorGrade: makePresetGrade(
      {
        brightness: -0.01,
        contrast: 1.28,
        saturation: 1.48,
        temperature: -12,
        tint: 26,
        lift: { r: -0.08, g: -0.02, b: 0.16, y: -0.04 },
        gamma: { r: 0.08, g: -0.06, b: 0.12, y: 0.02 },
        gain: { r: 0.15, g: -0.05, b: 0.14, y: 0.06 },
        curves: {
          master: [
            { x: 0, y: 0.01 },
            { x: 0.25, y: 0.19 },
            { x: 0.76, y: 0.83 },
            { x: 1, y: 1 },
          ],
          r: [{ x: 0, y: 0 }, { x: 0.65, y: 0.72 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 0.5, y: 0.45 }, { x: 1, y: 0.96 }],
          b: [{ x: 0, y: 0.06 }, { x: 1, y: 1 }],
        },
      },
      'cyber-vivid',
    ),
  },
  {
    id: 'halation-dream',
    name: 'Halation Soft Glow',
    category: 'Stylized',
    description: 'Dreamy lifted shadows with warm rose highlights & optical bloom',
    swatchColors: ['#361F2E', '#C97B8C', '#FFE6DC'],
    blurAmount: 0.8,
    colorGrade: makePresetGrade(
      {
        brightness: 0.05,
        contrast: 1.06,
        saturation: 1.2,
        temperature: 16,
        tint: 14,
        lift: { r: 0.06, g: 0, b: 0.04, y: 0.06 },
        gamma: { r: 0.08, g: 0.02, b: 0.02, y: 0.04 },
        gain: { r: 0.12, g: 0.03, b: 0.04, y: 0.04 },
        curves: {
          master: [
            { x: 0, y: 0.06 },
            { x: 0.5, y: 0.56 },
            { x: 1, y: 0.98 },
          ],
          r: [{ x: 0, y: 0.02 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          b: [{ x: 0, y: 0.02 }, { x: 1, y: 0.96 }],
        },
      },
      'halation-dream',
    ),
  },
];

export const CURVE_SHAPE_PRESETS: Array<{
  id: string;
  name: string;
  points: ColorCurvePoint[];
}> = [
  {
    id: 'linear',
    name: 'Linear Reset',
    points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  },
  {
    id: 's-curve-soft',
    name: 'Soft Cinema S-Curve',
    points: [
      { x: 0, y: 0 },
      { x: 0.25, y: 0.2 },
      { x: 0.75, y: 0.8 },
      { x: 1, y: 1 },
    ],
  },
  {
    id: 's-curve-punch',
    name: 'Punchy Commercial S',
    points: [
      { x: 0, y: 0 },
      { x: 0.22, y: 0.14 },
      { x: 0.5, y: 0.52 },
      { x: 0.78, y: 0.86 },
      { x: 1, y: 1 },
    ],
  },
  {
    id: 'lifted-matte',
    name: 'Film Matte Fade',
    points: [
      { x: 0, y: 0.07 },
      { x: 0.28, y: 0.25 },
      { x: 0.75, y: 0.79 },
      { x: 1, y: 0.94 },
    ],
  },
  {
    id: 'high-key',
    name: 'High-Key Lift',
    points: [
      { x: 0, y: 0.02 },
      { x: 0.4, y: 0.52 },
      { x: 1, y: 1 },
    ],
  },
];

export function blendColorGrades(
  neutral: NormalizedColorGrade,
  target: NormalizedColorGrade,
  intensity: number,
): NormalizedColorGrade {
  const t = clamp(intensity, 0, 1);
  const lerp = (a: number, b: number) => Number((a + (b - a) * t).toFixed(3));
  const lerpWheel = (a: ColorWheelValue, b: ColorWheelValue): ColorWheelValue => ({
    r: lerp(a.r, b.r),
    g: lerp(a.g, b.g),
    b: lerp(a.b, b.b),
    y: lerp(a.y, b.y),
  });

  // Sample curves at 5 anchor points when blending non-identity curves cleanly
  const blendCurve = (src: ColorCurvePoint[], dst: ColorCurvePoint[]): ColorCurvePoint[] => {
    if (t >= 0.99) return normalizeCurvePoints(dst);
    if (t <= 0.01) return normalizeCurvePoints(src);
    if (isIdentityCurve(dst) && isIdentityCurve(src)) return [{ x: 0, y: 0 }, { x: 1, y: 1 }];
    const anchors = [0, 0.25, 0.5, 0.75, 1];
    return anchors.map((ax) => ({
      x: ax,
      y: clamp(
        evaluateColorCurve(src, ax) * (1 - t) + evaluateColorCurve(dst, ax) * t,
        0,
        1,
      ),
    }));
  };

  return {
    brightness: lerp(neutral.brightness, target.brightness),
    contrast: lerp(neutral.contrast, target.contrast),
    saturation: lerp(neutral.saturation, target.saturation),
    temperature: Math.round(neutral.temperature + (target.temperature - neutral.temperature) * t),
    tint: Math.round(neutral.tint + (target.tint - neutral.tint) * t),
    lift: lerpWheel(neutral.lift, target.lift),
    gamma: lerpWheel(neutral.gamma, target.gamma),
    gain: lerpWheel(neutral.gain, target.gain),
    curves: {
      master: blendCurve(neutral.curves.master, target.curves.master),
      r: blendCurve(neutral.curves.r, target.curves.r),
      g: blendCurve(neutral.curves.g, target.curves.g),
      b: blendCurve(neutral.curves.b, target.curves.b),
    },
    lutId: target.lutId,
    lutIntensity: t,
  };
}

export interface ColorScopeHistogram {
  bins: number;
  master: number[];
  r: number[];
  g: number[];
  b: number[];
  shadowClipPct: number;
  highlightClipPct: number;
  avgLuma: number;
}

export function computeHistogramFromImageData(
  rgbaData: Uint8ClampedArray | number[],
  bins = 64,
): ColorScopeHistogram {
  const safeBins = Math.max(8, Math.min(256, bins));
  const rBins = new Array<number>(safeBins).fill(0);
  const gBins = new Array<number>(safeBins).fill(0);
  const bBins = new Array<number>(safeBins).fill(0);
  const mBins = new Array<number>(safeBins).fill(0);

  let pixels = 0;
  let shadowClip = 0;
  let highlightClip = 0;
  let lumaSum = 0;

  for (let i = 0; i + 3 < rgbaData.length; i += 4) {
    const r = rgbaData[i] / 255;
    const g = rgbaData[i + 1] / 255;
    const b = rgbaData[i + 2] / 255;
    const luma = clamp(0.2126 * r + 0.7152 * g + 0.0722 * b, 0, 1);

    const ri = Math.min(safeBins - 1, Math.floor(r * safeBins));
    const gi = Math.min(safeBins - 1, Math.floor(g * safeBins));
    const bi = Math.min(safeBins - 1, Math.floor(b * safeBins));
    const mi = Math.min(safeBins - 1, Math.floor(luma * safeBins));

    rBins[ri]++;
    gBins[gi]++;
    bBins[bi]++;
    mBins[mi]++;

    if (luma <= 0.015) shadowClip++;
    if (luma >= 0.985) highlightClip++;
    lumaSum += luma;
    pixels++;
  }

  if (pixels === 0) {
    return {
      bins: safeBins,
      master: mBins,
      r: rBins,
      g: gBins,
      b: bBins,
      shadowClipPct: 0,
      highlightClipPct: 0,
      avgLuma: 0,
    };
  }

  const maxPeak = Math.max(
    1,
    ...rBins,
    ...gBins,
    ...bBins,
    ...mBins,
  );

  return {
    bins: safeBins,
    master: mBins.map((v) => v / maxPeak),
    r: rBins.map((v) => v / maxPeak),
    g: gBins.map((v) => v / maxPeak),
    b: bBins.map((v) => v / maxPeak),
    shadowClipPct: Number(((shadowClip / pixels) * 100).toFixed(1)),
    highlightClipPct: Number(((highlightClip / pixels) * 100).toFixed(1)),
    avgLuma: Number(((lumaSum / pixels) * 100).toFixed(1)),
  };
}

export function getChannelColorHex(channel: ColorCurveChannel): string {
  switch (channel) {
    case 'r':
      return '#F87171';
    case 'g':
      return '#4ADE80';
    case 'b':
      return '#60A5FA';
    default:
      return '#E2E8F0';
  }
}

function weightedChannelCentroid(bins: number[]): number {
  let sum = 0;
  let weight = 0;
  for (let i = 0; i < bins.length; i++) {
    const pos = bins.length > 1 ? i / (bins.length - 1) : 0.5;
    sum += pos * bins[i];
    weight += bins[i];
  }
  return weight > 0 ? sum / weight : 0.5;
}

export function autoBalanceColorGrade(stats?: ColorScopeHistogram | null): ClipColorGrade {
  if (!stats) {
    return normalizeColorGrade({
      ...DEFAULT_COLOR_GRADE,
      brightness: 0.02,
      contrast: 1.09,
      saturation: 1.1,
      temperature: 4,
      tint: -2,
      lift: { r: -0.02, g: -0.01, b: 0.02, y: -0.01 },
      gamma: { r: 0.01, g: 0.01, b: 0.0, y: 0.02 },
      gain: { r: 0.03, g: 0.02, b: -0.02, y: 0.03 },
      curves: {
        master: [
          { x: 0, y: 0.02 },
          { x: 0.25, y: 0.22 },
          { x: 0.52, y: 0.54 },
          { x: 0.78, y: 0.81 },
          { x: 1, y: 0.98 },
        ],
        r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      },
      lutId: 'auto-balance',
      lutIntensity: 0.85,
    });
  }

  // Steer average luminance cleanly toward 46% cinema midtone target
  const exposureDelta = clamp((46 - stats.avgLuma) * 0.0038, -0.18, 0.18);
  const clipPenalty = stats.highlightClipPct > 8 || stats.shadowClipPct > 10 ? 0.04 : 0;
  const targetContrast = clamp(1.11 - clipPenalty, 0.96, 1.16);

  const rMid = weightedChannelCentroid(stats.r);
  const gMid = weightedChannelCentroid(stats.g);
  const bMid = weightedChannelCentroid(stats.b);

  // Neutralize heavy warm/cool or green/magenta bias gently
  const temperature = Math.round(clamp((bMid - rMid) * 90, -28, 28));
  const tint = Math.round(clamp((((rMid + bMid) * 0.5) - gMid) * 70, -20, 20));

  const blackFloor = stats.shadowClipPct > 6 ? 0.03 : 0.01;
  const peakCeiling = stats.highlightClipPct > 6 ? 0.96 : 0.99;

  return normalizeColorGrade({
    brightness: Number(exposureDelta.toFixed(2)),
    contrast: Number(targetContrast.toFixed(2)),
    saturation: stats.avgLuma < 28 ? 1.12 : 1.08,
    temperature,
    tint,
    lift: {
      r: Number(clamp((gMid - rMid) * 0.12, -0.08, 0.08).toFixed(2)),
      g: 0,
      b: Number(clamp((gMid - bMid) * 0.12, -0.08, 0.08).toFixed(2)),
      y: stats.shadowClipPct > 6 ? 0.04 : -0.02,
    },
    gamma: {
      r: 0,
      g: 0,
      b: 0,
      y: stats.avgLuma < 38 ? 0.05 : stats.avgLuma > 68 ? -0.04 : 0.01,
    },
    gain: {
      r: 0.02,
      g: 0.01,
      b: -0.01,
      y: stats.highlightClipPct > 6 ? -0.04 : 0.03,
    },
    curves: {
      master: [
        { x: 0, y: blackFloor },
        { x: 0.25, y: Number((0.23 + (stats.shadowClipPct > 6 ? 0.02 : 0)).toFixed(2)) },
        { x: 0.5, y: Number((0.5 + exposureDelta * 0.25).toFixed(2)) },
        { x: 0.78, y: Number((0.8 - (stats.highlightClipPct > 6 ? 0.02 : 0)).toFixed(2)) },
        { x: 1, y: peakCeiling },
      ],
      r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    },
    lutId: 'auto-balance',
    lutIntensity: 0.85,
  });
}
