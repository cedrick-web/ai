import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aiDirectorRequestSchema,
  aiEditPlanSchema,
  aiGenerateImageSchema,
  aiGenerateMusicSchema,
  aiGenerateVoiceoverSchema,
  aiOmniVideoSchema,
  aiTranscribeAssetSchema,
  authCredentialsSchema,
  blenderSceneRequestSchema,
  commercialAdBriefSchema,
  createProjectSchema,
  referencePreservationSchema,
  timelineDocumentSchema,
  validateWorkerEndpointUrl,
  workerConfigUpdateSchema,
} from './validation';
import { createDefaultTimeline } from './timeline';

test('authCredentialsSchema enforces valid email and minimum password length', () => {
  const valid = authCredentialsSchema.safeParse({
    email: 'editor@studio.dev',
    password: 'StrongPassword123',
  });
  assert.equal(valid.success, true);

  const weak = authCredentialsSchema.safeParse({
    email: 'not-an-email',
    password: 'short',
  });
  assert.equal(weak.success, false);
});

test('createProjectSchema rejects invalid dimensions and empty names', () => {
  const ok = createProjectSchema.safeParse({
    name: 'Trailer Cut',
    width: 1280,
    height: 720,
    frameRate: 30,
    aspectRatio: '16:9',
  });
  assert.equal(ok.success, true);

  const bad = createProjectSchema.safeParse({
    name: '',
    width: 100,
    height: 720,
    frameRate: 30,
    aspectRatio: '16:9',
  });
  assert.equal(bad.success, false);
});

test('timelineDocumentSchema validates canonical timeline document', () => {
  const doc = createDefaultTimeline(1280, 720, 30);
  const res = timelineDocumentSchema.safeParse(doc);
  assert.equal(res.success, true);
});

test('aiEditPlanSchema rejects unknown operations or out-of-range values', () => {
  const valid = aiEditPlanSchema.safeParse({
    schemaVersion: 1,
    summary: 'Add title and warm grade',
    operations: [
      {
        type: 'add_title',
        text: 'Episode 1',
        startFrame: 0,
        durationFrames: 90,
        stylePreset: 'cinematic-clean',
      },
    ],
    warnings: [],
  });
  assert.equal(valid.success, true);

  const shellInjection = aiEditPlanSchema.safeParse({
    schemaVersion: 1,
    summary: 'Malicious',
    operations: [{ type: 'exec_shell', cmd: 'rm -rf /' }],
    warnings: [],
  });
  assert.equal(shellInjection.success, false);
});

test('blenderSceneRequestSchema validates safe CGI parameters', () => {
  const valid = blenderSceneRequestSchema.safeParse({
    projectId: 'proj-1',
    templateId: 'studio_turntable',
    titleText: 'NEBULA',
    width: 1280,
    height: 720,
    frameCount: 60,
    samples: 16,
    primaryColorHex: '#38BDF8',
    cameraOrbitDegrees: 90,
  });
  assert.equal(valid.success, true);

  const badColor = blenderSceneRequestSchema.safeParse({
    projectId: 'proj-1',
    templateId: 'studio_turntable',
    primaryColorHex: 'not-a-hex',
  });
  assert.equal(badColor.success, false);
});

test('validateWorkerEndpointUrl enforces Windows localhost and Cloud Linux HTTPS-only SSRF rules', () => {
  // Disabled clears any URL cleanly
  assert.deepEqual(validateWorkerEndpointUrl('disabled', 'http://127.0.0.1:8090/'), {
    valid: true,
    normalized: null,
  });

  // Local Windows allows localhost and 127.0.0.1, rejects arbitrary external/private hosts
  const winOk = validateWorkerEndpointUrl('local-windows', 'http://127.0.0.1:8090/');
  assert.equal(winOk.valid, true);
  assert.equal(winOk.normalized, 'http://127.0.0.1:8090');

  assert.equal(validateWorkerEndpointUrl('local-windows', 'http://localhost:8090').valid, true);
  assert.equal(validateWorkerEndpointUrl('local-windows', 'http://192.168.1.50:8090').valid, false);

  // Cloud Linux requires HTTPS and rejects metadata / loopback / RFC1918 hosts
  const cloudOk = validateWorkerEndpointUrl('cloud-linux', 'https://worker.aistudio.example.com/');
  assert.equal(cloudOk.valid, true);
  assert.equal(cloudOk.normalized, 'https://worker.aistudio.example.com');

  assert.equal(validateWorkerEndpointUrl('cloud-linux', 'http://worker.aistudio.example.com').valid, false);
  assert.equal(validateWorkerEndpointUrl('cloud-linux', 'https://169.254.169.254/latest').valid, false);
  assert.equal(validateWorkerEndpointUrl('cloud-linux', 'https://127.0.0.1:8090').valid, false);
  assert.equal(validateWorkerEndpointUrl('cloud-linux', 'https://10.0.0.12').valid, false);
});

test('workerConfigUpdateSchema validates mode transitions and rejects unsafe cloud URLs', () => {
  const validDisabled = workerConfigUpdateSchema.safeParse({
    mode: 'disabled',
    workerName: 'Frontend Only',
    workerUrl: null,
  });
  assert.equal(validDisabled.success, true);

  const validWindows = workerConfigUpdateSchema.safeParse({
    mode: 'local-windows',
    workerName: 'Win Dev Workstation',
    workerUrl: 'http://127.0.0.1:8090',
  });
  assert.equal(validWindows.success, true);

  const blockedMetadata = workerConfigUpdateSchema.safeParse({
    mode: 'cloud-linux',
    workerName: 'Cloud Worker',
    workerUrl: 'https://169.254.169.254',
  });
  assert.equal(blockedMetadata.success, false);
});

test('referencePreservationSchema and commercialAdBriefSchema validate bounds and defaults', () => {
  const refOk = referencePreservationSchema.safeParse({
    identityPreservation: 95,
    referenceImageStrength: 90,
    rightsConfirmed: true,
    referenceAssetIds: ['asset-1'],
  });
  assert.equal(refOk.success, true);

  const refTooHigh = referencePreservationSchema.safeParse({
    identityPreservation: 150,
  });
  assert.equal(refTooHigh.success, false);

  const brief = commercialAdBriefSchema.safeParse({
    enabled: true,
    campaignCategory: 'technology',
    brandName: 'Nova Studio',
    productName: 'Nova Deck',
  });
  assert.equal(brief.success, true);
});

test('aiDirectorRequestSchema and multimodal generation schemas enforce limits cleanly', () => {
  const directorOk = aiDirectorRequestSchema.safeParse({
    concept: '30-second commercial showing artisan espresso brewing with warm morning light',
    productionType: 'commercial',
    durationSeconds: 30,
    aspectRatio: '16:9',
  });
  assert.equal(directorOk.success, true);

  const directorEmpty = aiDirectorRequestSchema.safeParse({
    concept: 'Hi',
  });
  assert.equal(directorEmpty.success, false);

  assert.equal(
    aiGenerateVoiceoverSchema.safeParse({
      script: 'Experience studio precision.',
      model: 'gemini-3.8-flash-lite-tts',
      voiceName: 'Kore',
    }).success,
    true,
  );

  assert.equal(
    aiGenerateImageSchema.safeParse({
      prompt: 'Luxury wristwatch on black slate pedestal',
      model: 'gemini-3.1-flash-lite-image',
      aspectRatio: '16:9',
      imageSize: '1K',
    }).success,
    true,
  );

  assert.equal(
    aiGenerateMusicSchema.safeParse({
      prompt: 'Modern electronic ambient bed 110 BPM',
      model: 'lyria-3-clip-preview',
    }).success,
    true,
  );

  assert.equal(aiTranscribeAssetSchema.safeParse({ assetId: 'asset-abc' }).success, true);

  assert.equal(
    aiOmniVideoSchema.safeParse({
      mode: 'image-to-video',
      prompt: 'Slow cinematic orbit around product',
      aspectRatio: '16:9',
      durationSeconds: 8,
      resolution: '720p',
    }).success,
    true,
  );
});
