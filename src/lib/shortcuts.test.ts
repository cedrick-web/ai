import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EDITOR_SHORTCUTS,
  SHORTCUT_CATEGORY_LABELS,
  filterShortcuts,
  isTextInputTarget,
} from './shortcuts.ts';

test('EDITOR_SHORTCUTS contains unique ids and valid categories', () => {
  const seen = new Set<string>();
  for (const shortcut of EDITOR_SHORTCUTS) {
    assert.ok(!seen.has(shortcut.id), `Duplicate shortcut id: ${shortcut.id}`);
    seen.add(shortcut.id);
    assert.ok(shortcut.keys.length > 0, `Shortcut ${shortcut.id} must have keys`);
    assert.ok(shortcut.label.length > 2);
    assert.ok(shortcut.description.length > 5);
    assert.ok(shortcut.category in SHORTCUT_CATEGORY_LABELS);
  }
  assert.ok(EDITOR_SHORTCUTS.length >= 20);
});

test('filterShortcuts filters by category and search query case-insensitively', () => {
  const all = filterShortcuts(EDITOR_SHORTCUTS, '', 'all');
  assert.equal(all.length, EDITOR_SHORTCUTS.length);

  const playbackOnly = filterShortcuts(EDITOR_SHORTCUTS, '', 'playback');
  assert.ok(playbackOnly.length > 0);
  assert.ok(playbackOnly.every((s) => s.category === 'playback'));

  const splitMatches = filterShortcuts(EDITOR_SHORTCUTS, 'split', 'all');
  assert.ok(splitMatches.some((s) => s.id === 'split-clip'));

  const keyMatches = filterShortcuts(EDITOR_SHORTCUTS, 'shift', 'navigation');
  assert.ok(keyMatches.some((s) => s.id === 'back-1s'));
});

test('isTextInputTarget accurately guards editable form elements', () => {
  assert.equal(isTextInputTarget({ tagName: 'INPUT' }), true);
  assert.equal(isTextInputTarget({ tagName: 'textarea' }), true);
  assert.equal(isTextInputTarget({ tagName: 'SELECT' }), true);
  assert.equal(isTextInputTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTextInputTarget({ tagName: 'BUTTON', isContentEditable: false }), false);
  assert.equal(isTextInputTarget(null), false);
});
