import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEditorUrl,
  buildStudioRouteUrl,
  extractEditableClipsFromTimeline,
  findPreferredClip,
  isProjectScopedRoute,
  parseInspectorTabParam,
  parseLeftTabParam,
  resolveActiveProjectId,
} from './studioNavigation.ts';
import { createDefaultTimeline } from './timeline.ts';
import { DEFAULT_COLOR_GRADE } from './colorGrading.ts';

test('buildStudioRouteUrl encodes projectId, clipId, and tabs cleanly', () => {
  assert.equal(buildStudioRouteUrl('/color-studio'), '/color-studio');
  assert.equal(
    buildStudioRouteUrl('/color-studio', { projectId: 'proj-1', clipId: 'clip 2' }),
    '/color-studio?projectId=proj-1&clipId=clip+2',
  );
  assert.equal(
    buildStudioRouteUrl('/workflows', { projectId: 'proj-1', tab: 'bible' }),
    '/workflows?projectId=proj-1&tab=bible',
  );
});

test('buildEditorUrl constructs deep-links into EditorPage with clip and inspector selection', () => {
  assert.equal(buildEditorUrl('proj/abc'), '/editor/proj%2Fabc');
  assert.equal(
    buildEditorUrl('proj-1', { clipId: 'clip-9', inspectorTab: 'color' }),
    '/editor/proj-1?clipId=clip-9&inspectorTab=color',
  );
});

test('isProjectScopedRoute identifies project-aware sidebar routes accurately', () => {
  assert.equal(isProjectScopedRoute('/color-studio'), true);
  assert.equal(isProjectScopedRoute('/3d-studio'), true);
  assert.equal(isProjectScopedRoute('/ai-studio'), true);
  assert.equal(isProjectScopedRoute('/workflows'), true);
  assert.equal(isProjectScopedRoute('/assets'), true);
  assert.equal(isProjectScopedRoute('/renders'), true);
  assert.equal(isProjectScopedRoute('/dashboard'), false);
  assert.equal(isProjectScopedRoute('/settings'), false);
});

test('resolveActiveProjectId prioritizes valid URL request, then stored ID, then first project', () => {
  const projects = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }];
  assert.equal(resolveActiveProjectId('p3', 'p2', projects), 'p3');
  assert.equal(resolveActiveProjectId('missing', 'p2', projects), 'p2');
  assert.equal(resolveActiveProjectId('', 'missing', projects), 'p1');
  assert.equal(resolveActiveProjectId('p1', 'p2', []), '');
});

test('extractEditableClipsFromTimeline and findPreferredClip preserve clip grade & selection', () => {
  const doc = createDefaultTimeline();
  doc.tracks[0].clips.push(
    {
      id: 'c1',
      name: 'Shot A',
      kind: 'media',
      assetId: 'a1',
      startFrame: 0,
      sourceInFrame: 0,
      sourceOutFrame: 89,
      speed: 1,
      volume: 1,
      fadeInFrames: 0,
      fadeOutFrames: 0,
      blurAmount: 0,
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
      colorGrade: { ...DEFAULT_COLOR_GRADE, brightness: 0.12 },
      chromaKey: { enabled: false, colorHex: '#00FF00', similarity: 0.15, blend: 0.05 },
      keyframes: [],
    },
    {
      id: 'c2',
      name: 'Shot B',
      kind: 'media',
      assetId: 'a2',
      startFrame: 90,
      sourceInFrame: 0,
      sourceOutFrame: 149,
      speed: 1,
      volume: 1,
      fadeInFrames: 0,
      fadeOutFrames: 0,
      blurAmount: 1.5,
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
      colorGrade: { ...DEFAULT_COLOR_GRADE, contrast: 1.35, lutId: 'teal-orange' },
      chromaKey: { enabled: false, colorHex: '#00FF00', similarity: 0.15, blend: 0.05 },
      keyframes: [],
    },
  );

  const list = extractEditableClipsFromTimeline(doc);
  assert.equal(list.length, 2);
  assert.equal(list[1].displayLabel, 'Video 1: Shot B');

  const exact = findPreferredClip(doc, 'c2');
  assert.ok(exact);
  assert.equal(exact.id, 'c2');
  assert.equal(exact.blurAmount, 1.5);
  assert.equal(exact.colorGrade.lutId, 'teal-orange');

  const fallback = findPreferredClip(doc, 'nonexistent');
  assert.ok(fallback);
  assert.equal(fallback.id, 'c1');
});

test('parseInspectorTabParam and parseLeftTabParam accept valid tabs only', () => {
  assert.equal(parseInspectorTabParam('color'), 'color');
  assert.equal(parseInspectorTabParam('cgi'), 'cgi');
  assert.equal(parseInspectorTabParam('invalid'), null);
  assert.equal(parseLeftTabParam('vfx'), 'vfx');
  assert.equal(parseLeftTabParam('other'), null);
});
