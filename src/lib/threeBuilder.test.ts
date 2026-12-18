import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeArrayCloneTransforms,
  generateFullBlenderScenePython,
  normalizeAiBlueprint,
  PRIMITIVE_CATALOG,
  snapObjectToGroundY,
  synthesizeProcedural3DBlueprint,
} from './threeBuilder';

test('synthesizeProcedural3DBlueprint generates composite 3-12 part assemblies for diverse prompts', () => {
  const hover = synthesizeProcedural3DBlueprint('Futuristic racing hovercraft', '#22D3EE');
  assert.ok(hover.parts.length >= 5 && hover.parts.length <= 12);
  assert.equal(hover.category, 'vehicle-cgi');
  assert.ok(hover.parts.every((p) => p.position[1] >= 0));

  const temple = synthesizeProcedural3DBlueprint('Ancient glass pavilion monument', '#F59E0B');
  assert.ok(temple.parts.length >= 5);
  assert.equal(temple.category, 'architecture-cgi');

  const bottle = synthesizeProcedural3DBlueprint('Luxury perfume bottle', '#F43F5E');
  assert.ok(bottle.parts.some((p) => p.shape === 'lathe_vessel'));

  const drone = synthesizeProcedural3DBlueprint('Autonomous cyber mech drone', '#38BDF8');
  assert.equal(drone.category, 'robotics-cgi');
});

test('normalizeAiBlueprint clamps out-of-range coordinates and falls back on invalid specs', () => {
  const fallback = normalizeAiBlueprint({ parts: [] }, 'Sci-fi portal', '#A855F7');
  assert.ok(fallback.parts.length >= 5);

  const normalized = normalizeAiBlueprint(
    {
      name: 'Custom Drone',
      parts: [
        { id: '1', label: 'A', role: 'primary', shape: 'box', position: [99, -5, 0], rotation: [0, 0, 0], scale: [10, 0, 1], colorHex: 'bad', metalness: 4, roughness: 0, emissiveIntensity: 9 },
        { id: '2', label: 'B', role: 'secondary', shape: 'sphere', position: [0, 1, 0], rotation: [0, 0, 0], scale: [1, 1, 1], colorHex: '#112233', metalness: 0.5, roughness: 0.5, emissiveIntensity: 0 },
        { id: '3', label: 'C', role: 'accent', shape: 'torus', position: [0, 2, 0], rotation: [0, 0, 0], scale: [1, 1, 1], colorHex: '#38BDF8', metalness: 0.8, roughness: 0.2, emissiveIntensity: 1 },
      ],
    },
    'Drone',
    '#38BDF8',
  );

  assert.equal(normalized.parts.length, 3);
  assert.equal(normalized.parts[0].position[0], 4);
  assert.equal(normalized.parts[0].position[1], 0.02);
  assert.equal(normalized.parts[0].metalness, 1);
  assert.equal(normalized.parts[0].roughness, 0.05);
  assert.equal(normalized.parts[0].colorHex, '#CBD5E1');
});

test('computeArrayCloneTransforms and snapObjectToGroundY compute linear and radial layouts accurately', () => {
  const linear = computeArrayCloneTransforms('linear', 4, 1.5);
  assert.equal(linear.length, 4);
  assert.equal(linear[0].position.x, 0);
  assert.equal(linear[3].position.x, 4.5);

  const radial = computeArrayCloneTransforms('radial', 4, 2.0);
  assert.equal(radial.length, 4);
  assert.ok(Math.abs(radial[0].position.x - 2.0) < 0.01);
  assert.ok(Math.abs(radial[1].position.z - 2.0) < 0.01);

  assert.equal(snapObjectToGroundY('hero_rig', 1), 0);
  assert.equal(snapObjectToGroundY('capsule_mesh', 2), 1);
  assert.ok(PRIMITIVE_CATALOG.length >= 10);
});

test('generateFullBlenderScenePython exports complete scene objects, AI parts, lights, and Cycles/EEVEE engine', () => {
  const blueprint = synthesizeProcedural3DBlueprint('Hovercraft', '#38BDF8');
  const script = generateFullBlenderScenePython({
    templateId: 'studio_turntable',
    titleText: 'MY BRAND',
    width: 1920,
    height: 1080,
    frameCount: 120,
    samples: 32,
    primaryColorHex: '#38BDF8',
    cameraOrbitDegrees: 90,
    finish: 'titanium',
    bloomStrength: 0.6,
    renderEngine: 'BLENDER_EEVEE_NEXT',
    transparentFilm: false,
    objects: [
      {
        id: 'hero_rig',
        name: 'Hero Procedural Rig',
        kind: 'hero_rig',
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: 1,
        colorHex: '#38BDF8',
        metalness: 0.9,
        roughness: 0.2,
        emissiveIntensity: 0.8,
        wireframe: false,
        shaderMode: 'pbr',
        visible: true,
        keyframes: [],
      },
      {
        id: 'ai-1',
        name: 'AI Hovercraft',
        kind: 'ai_composite',
        position: { x: 1, y: 0, z: 0.5 },
        rotation: { x: 0, y: 0.3, z: 0 },
        scale: 1,
        colorHex: '#38BDF8',
        metalness: 0.8,
        roughness: 0.2,
        emissiveIntensity: 0.5,
        wireframe: false,
        shaderMode: 'pbr',
        visible: true,
        arrayMode: 'linear',
        arrayCount: 2,
        arraySpacing: 1.5,
        keyframes: [],
        aiBlueprint: blueprint,
      },
      {
        id: 'text-1',
        name: '3D Title',
        kind: 'text_3d',
        customText: 'HELLO 3D',
        position: { x: 0, y: 2, z: -1 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: 1,
        colorHex: '#F59E0B',
        metalness: 0.8,
        roughness: 0.2,
        emissiveIntensity: 0.4,
        wireframe: false,
        shaderMode: 'pbr',
        visible: true,
        keyframes: [],
      },
      {
        id: 'pt-light',
        name: 'Point Light',
        kind: 'scene_light',
        position: { x: 2, y: 3, z: 1 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: 1,
        colorHex: '#FDE68A',
        metalness: 0,
        roughness: 1,
        emissiveIntensity: 1.5,
        wireframe: false,
        shaderMode: 'pbr',
        visible: true,
        keyframes: [],
      },
    ],
  });

  assert.match(script, /scene\.render\.engine = 'BLENDER_EEVEE_NEXT'/);
  assert.match(script, /scene\.render\.film_transparent = False/);
  assert.match(script, /AI Hovercraft/);
  assert.match(script, /HELLO 3D/);
  assert.match(script, /type='POINT'/);
});
