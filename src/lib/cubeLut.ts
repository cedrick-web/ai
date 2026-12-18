import {
  DEFAULT_COLOR_GRADE,
  clamp,
  computeChannelTransferTable,
  normalizeColorGrade,
  type NormalizedColorGrade,
} from './colorGrading.ts';
import type { ClipColorGrade, ColorCurvePoint } from '../types/studio.ts';

export interface ParsedCubeLut {
  title: string;
  dimension: '1d' | '3d';
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  colorGrade: NormalizedColorGrade;
}

function sampleTripletMatrix(
  triplets: Array<[number, number, number]>,
  size: number,
  dimension: '1d' | '3d',
  rNorm: number,
  gNorm: number,
  bNorm: number,
): [number, number, number] {
  if (dimension === '1d') {
    const idx = clamp(Math.round(rNorm * (size - 1)), 0, size - 1);
    const r = triplets[idx]?.[0] ?? rNorm;
    const g = triplets[clamp(Math.round(gNorm * (size - 1)), 0, size - 1)]?.[1] ?? gNorm;
    const b = triplets[clamp(Math.round(bNorm * (size - 1)), 0, size - 1)]?.[2] ?? bNorm;
    return [r, g, b];
  }

  // Standard Adobe/Resolve .cube 3D order: R varies fastest, then G, then B
  const rScaled = clamp(rNorm, 0, 1) * (size - 1);
  const gScaled = clamp(gNorm, 0, 1) * (size - 1);
  const bScaled = clamp(bNorm, 0, 1) * (size - 1);

  const r0 = Math.floor(rScaled);
  const g0 = Math.floor(gScaled);
  const b0 = Math.floor(bScaled);
  const r1 = Math.min(size - 1, r0 + 1);
  const g1 = Math.min(size - 1, g0 + 1);
  const b1 = Math.min(size - 1, b0 + 1);

  const fr = rScaled - r0;
  const fg = gScaled - g0;
  const fb = bScaled - b0;

  const at = (ri: number, gi: number, bi: number): [number, number, number] => {
    const flat = ri + gi * size + bi * size * size;
    return triplets[flat] ?? [ri / Math.max(1, size - 1), gi / Math.max(1, size - 1), bi / Math.max(1, size - 1)];
  };

  const c000 = at(r0, g0, b0);
  const c100 = at(r1, g0, b0);
  const c010 = at(r0, g1, b0);
  const c110 = at(r1, g1, b0);
  const c001 = at(r0, g0, b1);
  const c101 = at(r1, g0, b1);
  const c011 = at(r0, g1, b1);
  const c111 = at(r1, g1, b1);

  const out: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const c00 = c000[ch] * (1 - fr) + c100[ch] * fr;
    const c10 = c010[ch] * (1 - fr) + c110[ch] * fr;
    const c01 = c001[ch] * (1 - fr) + c101[ch] * fr;
    const c11 = c011[ch] * (1 - fr) + c111[ch] * fr;
    const c0 = c00 * (1 - fg) + c10 * fg;
    const c1 = c01 * (1 - fg) + c11 * fg;
    out[ch] = clamp(c0 * (1 - fb) + c1 * fb, 0, 1);
  }
  return out;
}

export function parseCubeLut(rawText: string, fallbackTitle = 'Imported Custom LUT'): ParsedCubeLut {
  const lines = rawText.split(/\r?\n/);
  let title = fallbackTitle;
  let size = 0;
  let dimension: '1d' | '3d' = '3d';
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const triplets: Array<[number, number, number]> = [];

  for (const rawLine of lines) {
    const line = rawLine.split('#')[0]?.trim() ?? '';
    if (!line) continue;

    if (line.startsWith('TITLE')) {
      const m = line.match(/^TITLE\s+"?(.+?)"?$/);
      if (m?.[1]) title = m[1].trim();
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      dimension = '3d';
      size = Math.max(2, Math.min(65, Number(line.split(/\s+/)[1]) || 0));
      continue;
    }
    if (line.startsWith('LUT_1D_SIZE')) {
      dimension = '1d';
      size = Math.max(2, Math.min(4096, Number(line.split(/\s+/)[1]) || 0));
      continue;
    }
    if (line.startsWith('DOMAIN_MIN')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length >= 3 && parts.every(Number.isFinite)) {
        domainMin = [parts[0], parts[1], parts[2]];
      }
      continue;
    }
    if (line.startsWith('DOMAIN_MAX')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length >= 3 && parts.every(Number.isFinite)) {
        domainMax = [parts[0], parts[1], parts[2]];
      }
      continue;
    }

    const nums = line.split(/\s+/).map(Number);
    if (nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite)) {
      triplets.push([
        clamp(nums[0], 0, 1),
        clamp(nums[1], 0, 1),
        clamp(nums[2], 0, 1),
      ]);
    }
  }

  if (size < 2 || triplets.length < size) {
    throw new Error('Invalid .cube LUT file: missing LUT_3D_SIZE / LUT_1D_SIZE or RGB table entries.');
  }
  if (dimension === '3d' && triplets.length < size * size * size) {
    throw new Error(
      `Incomplete 3D .cube LUT: expected ${size * size * size} RGB rows, found ${triplets.length}.`,
    );
  }

  const sampleStops = [0, 0.16, 0.33, 0.5, 0.67, 0.84, 1];
  const rPoints: ColorCurvePoint[] = [];
  const gPoints: ColorCurvePoint[] = [];
  const bPoints: ColorCurvePoint[] = [];

  for (const x of sampleStops) {
    const [outR, outG, outB] = sampleTripletMatrix(triplets, size, dimension, x, x, x);
    rPoints.push({ x, y: Number(clamp(outR, 0, 1).toFixed(4)) });
    gPoints.push({ x, y: Number(clamp(outG, 0, 1).toFixed(4)) });
    bPoints.push({ x, y: Number(clamp(outB, 0, 1).toFixed(4)) });
  }

  // Estimate saturation boost/cut from pure red/cyan midtone probes for 3D LUTs
  let estimatedSat = 1;
  if (dimension === '3d') {
    const [pr, pg, pb] = sampleTripletMatrix(triplets, size, '3d', 0.85, 0.25, 0.25);
    const inputChroma = 0.85 - 0.25;
    const outputChroma = Math.max(pr, pg, pb) - Math.min(pr, pg, pb);
    if (inputChroma > 0.01) {
      estimatedSat = Number(clamp(outputChroma / inputChroma, 0.25, 1.85).toFixed(2));
    }
  }

  const slug =
    'cube-' +
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 36);

  const colorGrade = normalizeColorGrade({
    ...DEFAULT_COLOR_GRADE,
    saturation: estimatedSat,
    curves: {
      master: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      r: rPoints,
      g: gPoints,
      b: bPoints,
    },
    lutId: slug || 'cube-custom',
    lutIntensity: 1,
  });

  return {
    title,
    dimension,
    size,
    domainMin,
    domainMax,
    colorGrade,
  };
}

export function exportColorGradeToCubeLut(
  grade: Partial<ClipColorGrade> | null | undefined,
  title = 'AI Video Studio Grade',
  size = 17,
): string {
  const safeSize = Math.max(5, Math.min(33, Math.round(size)));
  const g = normalizeColorGrade(grade);
  const samples = 256;
  const rTable = computeChannelTransferTable(g, 'r', samples);
  const gTable = computeChannelTransferTable(g, 'g', samples);
  const bTable = computeChannelTransferTable(g, 'b', samples);

  const applyScalar = (v: number, table: number[]) => {
    const afterBri = v + g.brightness;
    const afterCon = clamp((afterBri - 0.5) * g.contrast + 0.5, 0, 1);
    const idx = clamp(Math.round(afterCon * (samples - 1)), 0, samples - 1);
    return table[idx] ?? afterCon;
  };

  const lines: string[] = [
    `TITLE "${title.replace(/"/g, "'")}"`,
    `# Generated by AI Video Studio Color Suite`,
    `LUT_3D_SIZE ${safeSize}`,
    `DOMAIN_MIN 0.0 0.0 0.0`,
    `DOMAIN_MAX 1.0 1.0 1.0`,
    '',
  ];

  // Standard Adobe/Resolve order: B outer, G middle, R inner
  for (let b = 0; b < safeSize; b++) {
    const bn = b / (safeSize - 1);
    for (let gi = 0; gi < safeSize; gi++) {
      const gn = gi / (safeSize - 1);
      for (let r = 0; r < safeSize; r++) {
        const rn = r / (safeSize - 1);
        let outR = applyScalar(rn, rTable);
        let outG = applyScalar(gn, gTable);
        let outB = applyScalar(bn, bTable);

        if (Math.abs(g.saturation - 1) > 0.004) {
          const luma = 0.2126 * outR + 0.7152 * outG + 0.0722 * outB;
          outR = clamp(luma + (outR - luma) * g.saturation, 0, 1);
          outG = clamp(luma + (outG - luma) * g.saturation, 0, 1);
          outB = clamp(luma + (outB - luma) * g.saturation, 0, 1);
        }

        lines.push(`${outR.toFixed(6)} ${outG.toFixed(6)} ${outB.toFixed(6)}`);
      }
    }
  }

  return `${lines.join('\n')}\n`;
}
