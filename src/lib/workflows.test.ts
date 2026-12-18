import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_WORKFLOW_TEMPLATES,
  DEFAULT_PRODUCTION_BIBLE,
  DEFAULT_SYSTEM_RULES,
  WORKFLOW_NODE_CATALOG,
  applyContinuityToPrompt,
  buildContinuityConstraintBlock,
  normalizeProductionBible,
  resolveBrandTitleStyle,
  resolveWorkflowExecutionOrder,
  type WorkflowPipeline,
} from './workflows.ts';

test('resolveWorkflowExecutionOrder sorts built-in pipelines deterministically in topological order', () => {
  for (const tpl of BUILTIN_WORKFLOW_TEMPLATES) {
    const res = resolveWorkflowExecutionOrder(tpl);
    assert.equal(res.valid, true);
    assert.equal(res.orderedNodes.length, tpl.nodes.filter((n) => n.enabled).length);
    const posById = new Map(res.orderedNodes.map((n, i) => [n.id, i]));
    for (const edge of tpl.edges) {
      const from = posById.get(edge.fromNodeId);
      const to = posById.get(edge.toNodeId);
      if (from !== undefined && to !== undefined) {
        assert.ok(from < to, `Expected edge ${edge.fromNodeId} -> ${edge.toNodeId} to preserve order`);
      }
    }
  }
});

test('resolveWorkflowExecutionOrder rejects cyclic graphs and omits disabled nodes cleanly', () => {
  const cyclic: WorkflowPipeline = {
    id: 'cyc',
    name: 'Cyclic',
    description: 'bad',
    category: 'commercial',
    updatedAt: new Date(0).toISOString(),
    nodes: [
      { id: 'a', kind: 'concept_brief', title: 'A', subtitle: '', x: 0, y: 0, enabled: true, config: {} },
      { id: 'b', kind: 'director_storyboard', title: 'B', subtitle: '', x: 10, y: 0, enabled: true, config: {} },
    ],
    edges: [
      { id: 'e1', fromNodeId: 'a', toNodeId: 'b' },
      { id: 'e2', fromNodeId: 'b', toNodeId: 'a' },
    ],
  };

  const cycRes = resolveWorkflowExecutionOrder(cyclic);
  assert.equal(cycRes.valid, false);
  assert.match(cycRes.error || '', /cycle/i);

  const linearWithSkip: WorkflowPipeline = {
    ...BUILTIN_WORKFLOW_TEMPLATES[0],
    nodes: BUILTIN_WORKFLOW_TEMPLATES[0].nodes.map((n) =>
      n.id === 'n4' ? { ...n, enabled: false } : n,
    ),
  };
  const skippedRes = resolveWorkflowExecutionOrder(linearWithSkip);
  assert.equal(skippedRes.valid, true);
  assert.equal(skippedRes.orderedNodes.some((n) => n.id === 'n4'), false);
});

test('buildContinuityConstraintBlock injects character traits, brand kit hexes, and reference asset IDs', () => {
  const customBible = {
    ...DEFAULT_PRODUCTION_BIBLE,
    characters: [
      {
        ...DEFAULT_PRODUCTION_BIBLE.characters[0],
        referenceAssetIds: ['asset-face-1', 'asset-face-2'],
      },
    ],
  };
  const block = buildContinuityConstraintBlock(customBible, customBible.characters[0].id, true);
  assert.match(block.promptSuffix, /Elena Vance/);
  assert.match(block.promptSuffix, /#38BDF8/);
  assert.deepEqual(block.referenceAssetIds, ['asset-face-1', 'asset-face-2']);
});

test('normalizeProductionBible upgrades legacy records with default systemRules and preserves active node catalog', () => {
  assert.ok(WORKFLOW_NODE_CATALOG.length >= 8);
  const legacy = {
    characters: DEFAULT_PRODUCTION_BIBLE.characters,
    brandKit: DEFAULT_PRODUCTION_BIBLE.brandKit,
    updatedAt: new Date(0).toISOString(),
  };
  const normalized = normalizeProductionBible(legacy);
  assert.equal(normalized.systemRules?.autoApplyToAi, true);
  assert.equal(normalized.systemRules?.autoApplyBrandToTitles, true);
  assert.equal(normalized.systemRules?.defaultTransitionType, DEFAULT_SYSTEM_RULES.defaultTransitionType);
});

test('applyContinuityToPrompt enforces Bible across prompts without duplicating blocks and honors toggle', () => {
  const first = applyContinuityToPrompt('A product reveal on obsidian glass', DEFAULT_PRODUCTION_BIBLE);
  assert.equal(first.applied, true);
  assert.match(first.prompt, /Obsidian Cinema Rig MK-IV/);
  assert.match(first.prompt, /AI Video Studio/);

  const second = applyContinuityToPrompt(first.prompt, DEFAULT_PRODUCTION_BIBLE);
  assert.equal(second.prompt, first.prompt);

  const disabledBible = normalizeProductionBible({
    ...DEFAULT_PRODUCTION_BIBLE,
    systemRules: {
      ...DEFAULT_SYSTEM_RULES,
      autoApplyToAi: false,
    },
  });
  const skipped = applyContinuityToPrompt('Raw unstyled prompt', disabledBible);
  assert.equal(skipped.applied, false);
  assert.equal(skipped.prompt, 'Raw unstyled prompt');
});

test('resolveBrandTitleStyle applies Brand Kit hexes when enabled and neutral white when disabled', () => {
  const brandedLower = resolveBrandTitleStyle('lower-third', DEFAULT_PRODUCTION_BIBLE);
  assert.equal(brandedLower.colorHex, DEFAULT_PRODUCTION_BIBLE.brandKit.primaryHex);

  const brandedBold = resolveBrandTitleStyle('bold-center', DEFAULT_PRODUCTION_BIBLE);
  assert.equal(brandedBold.colorHex, DEFAULT_PRODUCTION_BIBLE.brandKit.accentHex);

  const offBible = normalizeProductionBible({
    ...DEFAULT_PRODUCTION_BIBLE,
    systemRules: {
      ...DEFAULT_SYSTEM_RULES,
      autoApplyBrandToTitles: false,
    },
  });
  assert.equal(resolveBrandTitleStyle('lower-third', offBible).colorHex, '#FFFFFF');
});
