import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CINEMATIC_LUT_PRESETS,
  CURVE_SHAPE_PRESETS,
  DEFAULT_COLOR_GRADE,
  applyLiftGammaGain,
  autoBalanceColorGrade,
  blendColorGrades,
  buildFfmpegColorFilters,
  buildSvgCurveTables,
  computeChannelTransferTable,
  computeHistogramFromImageData,
  evaluateColorCurve,
  hasAdvancedColorGrade,
  normalizeColorGrade,
  polarToRgbWheel,
  rgbWheelToPolar,
} from './colorGrading.ts';
import { clipColorGradeSchema } from './validation.ts';

test('normalizeColorGrade preserves legacy {brightness, contrast, saturation} grades cleanly', () => {
  const legacy = { brightness: 0.08, contrast: 1.18, saturation: 0.9 };
  const parsed = clipColorGradeSchema.parse(legacy);
  const norm = normalizeColorGrade(parsed);

  assert.equal(norm.brightness, 0.08);
  assert.equal(norm.contrast, 1.18);
  assert.equal(norm.saturation, 0.9);
  assert.equal(norm.temperature, 0);
  assert.deepEqual(norm.lift, { r: 0, g: 0, b: 0, y: 0 });
  assert.equal(norm.curves.master.length, 2);
  assert.equal(hasAdvancedColorGrade(norm), false);
});

test('evaluateColorCurve yields monotonic clamped S-curve values and preserves endpoints', () => {
  const punch = CURVE_SHAPE_PRESETS.find((c) => c.id === 's-curve-punch');
  assert.ok(punch);

  assert.equal(evaluateColorCurve(punch.points, 0), 0);
  assert.equal(evaluateColorCurve(punch.points, 1), 1);
  // Shadow toe compressed (< 0.22), highlight shoulder boosted (> 0.78)
  assert.ok(evaluateColorCurve(punch.points, 0.22) < 0.2);
  assert.ok(evaluateColorCurve(punch.points, 0.78) > 0.8);

  // Check monotonicity across 21 samples
  let prev = -1;
  for (let i = 0; i <= 20; i++) {
    const val = evaluateColorCurve(punch.points, i / 20);
    assert.ok(val >= 0 && val <= 1);
    assert.ok(val >= prev, `Curve should stay monotonic at step ${i}`);
    prev = val;
  }
});

test('applyLiftGammaGain adjusts black floor (Lift), midtones (Gamma), and highlights (Gain) accurately', () => {
  // Neutral identity
  assert.ok(Math.abs(applyLiftGammaGain(0.5, 0, 0, 0) - 0.5) < 1e-6);
  // Positive lift raises shadow floor (0.0 -> > 0.1) while keeping white anchored near 1.0
  assert.ok(applyLiftGammaGain(0, 0.5, 0, 0) > 0.1);
  assert.ok(Math.abs(applyLiftGammaGain(1, 0.5, 0, 0) - 1) < 1e-6);
  // Positive gamma brightens midtones without clipping black/white
  assert.ok(applyLiftGammaGain(0.5, 0, 0.6, 0) > 0.55);
  // Positive gain scales highlights up
  assert.ok(applyLiftGammaGain(0.6, 0, 0, 0.6) > 0.7);
});

test('polarToRgbWheel and rgbWheelToPolar round-trip smoothly inside unit circle', () => {
  const redWheel = polarToRgbWheel(0, -0.8); // 12 o'clock = red
  assert.ok(redWheel.r > 0.3);
  assert.ok(redWheel.g < 0);
  assert.ok(redWheel.b < 0);

  const back = rgbWheelToPolar(redWheel);
  assert.ok(Math.abs(back.x) < 0.02);
  assert.ok(Math.abs(back.y - -0.8) < 0.05);
});

test('buildSvgCurveTables skips neutral clips and generates bounded 65-sample tables when graded', () => {
  const neutral = buildSvgCurveTables(DEFAULT_COLOR_GRADE, 65);
  assert.equal(neutral.hasCustomTransfer, false);

  const tealOrange = CINEMATIC_LUT_PRESETS.find((l) => l.id === 'teal-orange');
  assert.ok(tealOrange);
  const graded = buildSvgCurveTables(tealOrange.colorGrade, 65);
  assert.equal(graded.hasCustomTransfer, true);

  const rVals = graded.rStr.split(' ').map(Number);
  assert.equal(rVals.length, 65);
  assert.ok(rVals.every((v) => Number.isFinite(v) && v >= 0 && v <= 1));

  // Verify computeChannelTransferTable honors warm gain vs cool lift
  const bVals = computeChannelTransferTable(tealOrange.colorGrade, 'b', 17);
  assert.ok(bVals[0] > 0.02, 'Teal shadow lift should raise blue shadow channel');
});

test('buildFfmpegColorFilters generates eq, colorbalance, and curves expressions for graded clips', () => {
  assert.deepEqual(buildFfmpegColorFilters(DEFAULT_COLOR_GRADE), []);

  const tealOrange = CINEMATIC_LUT_PRESETS.find((l) => l.id === 'teal-orange')!;
  const filters = buildFfmpegColorFilters(tealOrange.colorGrade);

  assert.ok(filters.some((f) => f.startsWith('eq=brightness=')));
  assert.ok(filters.some((f) => f.startsWith('colorbalance=rs=')));
  assert.ok(filters.some((f) => f.startsWith("curves=m='")));
});

test('blendColorGrades interpolates LUTs linearly from neutral (0%) to full grade (100%)', () => {
  const tealOrange = CINEMATIC_LUT_PRESETS.find((l) => l.id === 'teal-orange')!;
  const half = blendColorGrades(DEFAULT_COLOR_GRADE, tealOrange.colorGrade, 0.5);
  assert.equal(half.lutId, 'teal-orange');
  assert.equal(half.lutIntensity, 0.5);
  assert.ok(Math.abs(half.contrast - (1 + tealOrange.colorGrade.contrast) / 2) < 0.01);
});

test('computeHistogramFromImageData summarizes luminance and shadow/highlight clipping percentages', () => {
  // 2 black pixels, 2 white pixels, 4 mid-grey pixels
  const rgba = new Uint8ClampedArray([
    0, 0, 0, 255,
    0, 0, 0, 255,
    255, 255, 255, 255,
    255, 255, 255, 255,
    128, 128, 128, 255,
    128, 128, 128, 255,
    128, 128, 128, 255,
    128, 128, 128, 255,
  ]);
  const stats = computeHistogramFromImageData(rgba, 32);
  assert.equal(stats.bins, 32);
  assert.equal(stats.shadowClipPct, 25);
  assert.equal(stats.highlightClipPct, 25);
  assert.ok(stats.avgLuma > 45 && stats.avgLuma < 55);
});

test('autoBalanceColorGrade adapts exposure, shadow lift, and temperature from histogram scopes', () => {
  const defaultAuto = autoBalanceColorGrade(null);
  assert.equal(defaultAuto.lutId, 'auto-balance');
  assert.ok(defaultAuto.contrast > 1);

  // Dark cool plate -> positive exposure lift & warmer temperature
  const darkCoolPixels = new Uint8ClampedArray([
    15, 25, 65, 255,
    18, 28, 70, 255,
    12, 20, 60, 255,
    22, 32, 74, 255,
  ]);
  const darkStats = computeHistogramFromImageData(darkCoolPixels, 32);
  const corrected = autoBalanceColorGrade(darkStats);
  assert.ok(corrected.brightness > 0, 'Underexposed frame should get positive exposure compensation');
  assert.ok((corrected.temperature ?? 0) > 0, 'Cool frame should get warming compensation');
  assert.equal(clipColorGradeSchema.safeParse(corrected).success, true);
});
