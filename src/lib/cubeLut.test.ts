import assert from 'node:assert/strict';
import test from 'node:test';
import { CINEMATIC_LUT_PRESETS } from './colorGrading.ts';
import { exportColorGradeToCubeLut, parseCubeLut } from './cubeLut.ts';

test('exportColorGradeToCubeLut generates valid 3D .cube lattice and parseCubeLut round-trips it cleanly', () => {
  const tealOrange = CINEMATIC_LUT_PRESETS.find((p) => p.id === 'teal-orange')!;
  const cubeText = exportColorGradeToCubeLut(tealOrange.colorGrade, 'Studio Teal Orange', 9);

  assert.ok(cubeText.includes('TITLE "Studio Teal Orange"'));
  assert.ok(cubeText.includes('LUT_3D_SIZE 9'));

  const dataLines = cubeText
    .split('\n')
    .filter((l) => /^\d+\.\d+\s+\d+\.\d+\s+\d+\.\d+$/.test(l.trim()));
  assert.equal(dataLines.length, 9 * 9 * 9);

  const parsed = parseCubeLut(cubeText);
  assert.equal(parsed.title, 'Studio Teal Orange');
  assert.equal(parsed.dimension, '3d');
  assert.equal(parsed.size, 9);
  assert.ok(parsed.colorGrade.curves.r.length >= 5);
  assert.ok(parsed.colorGrade.curves.b.length >= 5);
  // Warm highlights + cool shadows preserved: shadow blue >= red, highlight red >= blue
  const shadowR = parsed.colorGrade.curves.r[0].y;
  const shadowB = parsed.colorGrade.curves.b[0].y;
  const hiR = parsed.colorGrade.curves.r[parsed.colorGrade.curves.r.length - 1].y;
  const hiB = parsed.colorGrade.curves.b[parsed.colorGrade.curves.b.length - 1].y;
  assert.ok(shadowB >= shadowR, 'Teal shadow push preserved in parsed LUT');
  assert.ok(hiR >= hiB, 'Orange highlight push preserved in parsed LUT');
});

test('parseCubeLut supports 1D LUT files and rejects malformed files cleanly', () => {
  const oneD = [
    'TITLE "Soft Fade 1D"',
    'LUT_1D_SIZE 4',
    '0.05 0.05 0.06',
    '0.35 0.35 0.36',
    '0.70 0.70 0.69',
    '0.95 0.94 0.92',
  ].join('\n');

  const parsed = parseCubeLut(oneD);
  assert.equal(parsed.dimension, '1d');
  assert.equal(parsed.size, 4);
  assert.equal(parsed.title, 'Soft Fade 1D');
  assert.ok(parsed.colorGrade.curves.r[0].y > 0);

  assert.throws(() => parseCubeLut('TITLE "Broken"\n0.1 0.2 0.3'), /Invalid \.cube LUT/i);
});
