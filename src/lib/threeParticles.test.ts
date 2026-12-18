import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampGpuParticleConfig,
  DEFAULT_GPU_PARTICLE_CONFIG,
  GPU_PARTICLE_PRESETS,
  shapeToShaderIndex,
} from './threeParticles.ts';

test('clampGpuParticleConfig bounds particle count, physics ranges, and invalid colors safely', () => {
  const clamped = clampGpuParticleConfig({
    ...DEFAULT_GPU_PARTICLE_CONFIG,
    count: 999999,
    gravity: -50,
    velocity: 20,
    turbulence: -4,
    pointSize: 200,
    colorStartHex: 'invalid',
  });
  assert.equal(clamped.count, 15000);
  assert.equal(clamped.gravity, -9.8);
  assert.equal(clamped.velocity, 6.0);
  assert.equal(clamped.turbulence, 0);
  assert.equal(clamped.pointSize, 42);
  assert.equal(clamped.colorStartHex, '#FEF08A');
});

test('GPU_PARTICLE_PRESETS exposes valid shapes and unique ids', () => {
  assert.ok(GPU_PARTICLE_PRESETS.length >= 6);
  const ids = new Set(GPU_PARTICLE_PRESETS.map((p) => p.id));
  assert.equal(ids.size, GPU_PARTICLE_PRESETS.length);
  assert.equal(shapeToShaderIndex('fountain'), 0);
  assert.equal(shapeToShaderIndex('vortex_ring'), 1);
  assert.equal(shapeToShaderIndex('sphere_burst'), 2);
  assert.equal(shapeToShaderIndex('galaxy_spiral'), 3);
});
