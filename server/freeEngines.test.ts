import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deriveFreeVisualDirection,
  deriveMusicPlanFromPrompt,
  generateFreeHydrogenStill,
  getStillDimensions,
  renderFallbackProceduralPng,
  synthesizeStereoWavFromPlan,
} from './freeEngines.ts';

test('deriveMusicPlanFromPrompt extracts mood, scale, and explicit BPM', () => {
  const upbeat = deriveMusicPlanFromPrompt('Upbeat summer fashion promo 128 bpm');
  assert.equal(upbeat.moodStyle, 'upbeat');
  assert.equal(upbeat.scaleMode, 'major');
  assert.equal(upbeat.bpm, 128);

  const cyber = deriveMusicPlanFromPrompt('Cyberpunk neon electronic chase');
  assert.equal(cyber.moodStyle, 'electronic');
  assert.equal(cyber.scaleMode, 'minor');
});

test('synthesizeStereoWavFromPlan produces valid 44.1kHz stereo 16-bit PCM WAV buffer', () => {
  const plan = deriveMusicPlanFromPrompt('Warm cinematic product commercial');
  const buf = synthesizeStereoWavFromPlan(plan, 2);

  assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WAVE');
  assert.equal(buf.readUInt16LE(20), 1); // PCM
  assert.equal(buf.readUInt16LE(22), 2); // Stereo
  assert.equal(buf.readUInt32LE(24), 44100); // Sample rate
  assert.equal(buf.readUInt16LE(34), 16); // Bits per sample
  assert.equal(buf.length, 44 + 44100 * 2 * 2 * 2);

  // Confirm non-silent stereo energy exists around 1s
  let nonZeroCount = 0;
  for (let i = 44 + 44100 * 2; i < buf.length; i += 4) {
    if (buf.readInt16LE(i) !== 0) nonZeroCount++;
  }
  assert.ok(nonZeroCount > 1000, 'Expected audible waveform samples');
});

test('deriveFreeVisualDirection chooses mood-appropriate colors and clean headline', () => {
  const neon = deriveFreeVisualDirection('Futuristic neon synth city skyline at midnight');
  assert.equal(neon.gradeMood, 'neon');
  assert.match(neon.accentHex, /^#[0-9A-F]{6}$/);
  assert.ok(neon.headline.length > 0);
});

test('getStillDimensions returns matching resolutions for 1K and 2K presets', () => {
  assert.deepEqual(getStillDimensions('16:9', '1K'), { width: 1280, height: 720 });
  assert.deepEqual(getStillDimensions('16:9', '2K'), { width: 1920, height: 1080 });
  assert.deepEqual(getStillDimensions('9:16', '2K'), { width: 1080, height: 1920 });
  assert.deepEqual(getStillDimensions('1:1', '1K'), { width: 1024, height: 1024 });
});

import {
  generateCloudCaptions,
  generateCloudDirectorPlan,
  generateCloudEditPlan,
  generateCloudStoryboard,
  synthesizeCloudVoiceoverWav,
} from './freeEngines.ts';
import { createDefaultTimeline } from '../src/lib/timeline.ts';

test('cloud edit plan, storyboard, and captions generate valid operations without external keys', () => {
  const tl = createDefaultTimeline(1920, 1080, 30);
  const editPlan = generateCloudEditPlan('Warm golden cinema commercial title', tl);
  assert.equal(editPlan.provider, 'cloud-studio');
  assert.ok(editPlan.operations.some((op) => op.type === 'add_title'));

  const storyboard = generateCloudStoryboard('Luxury titanium watch reveal', 16, tl);
  assert.equal(storyboard.scenes.length, 4);
  assert.ok(storyboard.operations.length >= 4);

  const captions = generateCloudCaptions('Crafted for creators who demand precision in every frame.', tl);
  assert.ok(captions.segments.length >= 1);
  assert.ok(captions.srtContent.includes('00:00:00,000 -->'));
});

test('generateCloudDirectorPlan preserves 13-dimension commercial scenes and honest disclosures', () => {
  const tl = createDefaultTimeline(1920, 1080, 30);
  const plan = generateCloudDirectorPlan({
    concept: 'Photorealistic smartwatch reveal in sunlit studio',
    productionType: 'commercial',
    durationSeconds: 16,
    aspectRatio: '16:9',
    preservation: {
      identityPreservation: 92,
      referenceImageStrength: 88,
      referenceVideoInfluence: 70,
      poseMovementGuidance: 'natural',
      cameraMovement: 'slow-push-in',
      clothingConsistency: true,
      backgroundConsistency: true,
      expressionEmotion: 'Confident calm',
      sceneContinuity: true,
      visualStyle: 'photorealistic-cinema',
      rightsConfirmed: true,
      referenceAssetIds: [],
    },
    adBrief: {
      enabled: true,
      campaignCategory: 'technology',
      brandName: 'Solara',
      productName: 'Chronos Watch',
      targetAudience: 'Designers',
      callToAction: 'Pre-order now',
      preserveProductLogo: true,
      keySellingPoints: 'Sapphire crystal',
    },
    referenceAssets: [],
    timeline: tl,
  });

  assert.equal(plan.scenes.length, 4);
  assert.ok(plan.conceptTitle.includes('Solara'));
  assert.ok(plan.scenes.every((s) => s.sceneObjective && s.transitionToNext && s.generationPrompt));
  assert.ok(plan.modelLimitationsNotice.includes('zero manual API keys required'));
});

test('synthesizeCloudVoiceoverWav produces valid 24kHz mono 16-bit PCM WAV buffer', () => {
  const { wavBuffer, model } = synthesizeCloudVoiceoverWav({
    script: 'Welcome to the future of cinematic video creation.',
    voiceName: 'Kore',
    model: 'gemini-3.8-flash-lite-tts',
  });
  assert.equal(wavBuffer.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wavBuffer.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wavBuffer.readUInt16LE(22), 1);
  assert.equal(wavBuffer.readUInt32LE(24), 24000);
  assert.ok(wavBuffer.length > 48000);
  assert.ok(model.includes('cloud'));
});

test('renderFallbackProceduralPng encodes valid RGB PNG and generateFreeHydrogenStill renders cleanly', async () => {
  const art = deriveFreeVisualDirection('Futuristic neon cyber skyline');
  const png = renderFallbackProceduralPng(160, 90, art);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 160);
  assert.equal(png.readUInt32BE(20), 90);

  const still = await generateFreeHydrogenStill({
    prompt: 'Luxury sapphire studio frame',
    aspectRatio: '16:9',
    imageSize: '1K',
    referenceAssets: [],
  });
  assert.equal(still.mimeType, 'image/png');
  assert.equal(still.imageBuffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});


