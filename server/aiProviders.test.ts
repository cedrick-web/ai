import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommercialBriefContext,
  buildPreservationDirectives,
  clearModelOutage,
  formatHonestModelLimitation,
  isModelInCooldown,
  listProviderModels,
  markModelOutage,
  MODEL_CATALOG,
  PROFESSIONAL_VIDEO_DIRECTOR_SYSTEM_PROMPT,
} from './aiProviders.ts';

test('PROFESSIONAL_VIDEO_DIRECTOR_SYSTEM_PROMPT preserves required 13 scene dimensions and truthfulness clauses', () => {
  assert.ok(PROFESSIONAL_VIDEO_DIRECTOR_SYSTEM_PROMPT.includes('elite commercial film director'));
  assert.ok(PROFESSIONAL_VIDEO_DIRECTOR_SYSTEM_PROMPT.includes('1. Scene objective.'));
  assert.ok(PROFESSIONAL_VIDEO_DIRECTOR_SYSTEM_PROMPT.includes('13. Transition into the next scene.'));
  assert.ok(PROFESSIONAL_VIDEO_DIRECTOR_SYSTEM_PROMPT.includes('Never claim that an operation succeeded when it failed.'));
});

test('listProviderModels keeps Online Cloud engines available even without manual server keys', () => {
  clearModelOutage('gemini-4-hydrogen');
  const unconfigured = listProviderModels({ geminiConfigured: false, openrouterConfigured: false });
  const hydrogenCloud = unconfigured.find((m) => m.id === 'gemini-4-hydrogen');
  const webglAlwaysOn = unconfigured.find((m) => m.id === 'threejs-webgl-pbr');
  assert.equal(hydrogenCloud?.available, true);
  assert.ok(hydrogenCloud?.availabilityReason.includes('Online Cloud'));
  assert.equal(webglAlwaysOn?.available, true);
  assert.equal(webglAlwaysOn?.tier, 'browser-gpu');

  markModelOutage('gemini-4-hydrogen', '503 upstream busy', 15_000);
  const cooled = isModelInCooldown('gemini-4-hydrogen');
  assert.equal(cooled.cooling, true);

  const configuredWithCool = listProviderModels({ geminiConfigured: true, openrouterConfigured: true });
  const hydrogenAutoRoute = configuredWithCool.find((m) => m.id === 'gemini-4-hydrogen');
  const orEntry = configuredWithCool.find((m) => m.id === 'openrouter/auto-video');
  assert.equal(hydrogenAutoRoute?.available, true);
  assert.ok(hydrogenAutoRoute?.availabilityReason.includes('Auto-routing'));
  assert.ok(orEntry && orEntry.available);

  clearModelOutage('gemini-4-hydrogen');
  assert.ok(MODEL_CATALOG.some((m) => m.id === 'gemini-3.8-flash-lite-tts' && m.tier === 'free-ready'));
  assert.ok(MODEL_CATALOG.some((m) => m.id === 'gemini-omni-1.2-flash' && m.tier === 'cloud-ready'));
});

test('buildPreservationDirectives encodes facial identity, wardrobe lock, and reference strength weights', () => {
  const withRefs = buildPreservationDirectives(
    {
      identityPreservation: 95,
      referenceImageStrength: 88,
      referenceVideoInfluence: 72,
      clothingConsistency: true,
      backgroundConsistency: true,
      sceneContinuity: true,
      cameraMovement: 'slow-push-in',
      poseMovementGuidance: 'natural',
      visualStyle: 'photorealistic-cinema',
      expressionEmotion: 'Warm authentic smile',
    },
    true,
  );
  assert.ok(withRefs.includes('Identity Preservation Weight: 95%'));
  assert.ok(withRefs.includes('Reference-Image Influence: 88%'));
  assert.ok(withRefs.includes('LOCKED to reference wardrobe'));

  const withoutRefs = buildPreservationDirectives({}, false);
  assert.ok(!withoutRefs.includes('REFERENCE PRESERVATION ACTIVE'));
  assert.ok(withoutRefs.includes('Natural skin pores and texture'));
});

test('buildCommercialBriefContext includes brand lock when enabled and omits when disabled', () => {
  assert.equal(buildCommercialBriefContext({ enabled: false }), '');
  const active = buildCommercialBriefContext({
    enabled: true,
    campaignCategory: 'automotive',
    brandName: 'Solara Motors',
    productName: 'Solara GT',
    targetAudience: 'Urban performance drivers',
    callToAction: 'Book a test drive',
    preserveProductLogo: true,
    keySellingPoints: '0-60 in 2.4s',
  });
  assert.ok(active.includes('Solara Motors'));
  assert.ok(active.includes('STRICT PRODUCT & LOGO LOCK'));
});

test('formatHonestModelLimitation discloses non-100% identity guarantee and zero-key online cloud availability', () => {
  const notice = formatHonestModelLimitation(true, 'video_generation');
  assert.ok(notice.includes('no generative AI model can guarantee 100%'));
  assert.ok(notice.includes('zero manual API keys required'));
});
