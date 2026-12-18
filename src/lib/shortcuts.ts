export type ShortcutCategory = 'playback' | 'editing' | 'navigation' | 'tools';

export interface EditorShortcut {
  id: string;
  keys: string[];
  label: string;
  description: string;
  category: ShortcutCategory;
}

export const SHORTCUT_CATEGORY_LABELS: Record<'all' | ShortcutCategory, string> = {
  all: 'All Shortcuts',
  playback: 'Playback',
  editing: 'Editing',
  navigation: 'Navigation',
  tools: 'Tools & File',
};

export const EDITOR_SHORTCUTS: EditorShortcut[] = [
  // Playback
  {
    id: 'play-pause',
    keys: ['Space'],
    label: 'Play / Pause',
    description: 'Toggle timeline playback at the current speed.',
    category: 'playback',
  },
  {
    id: 'shuttle-back',
    keys: ['J'],
    label: 'Step Back 10 Frames',
    description: 'Pause and scrub backward by 10 frames.',
    category: 'playback',
  },
  {
    id: 'shuttle-stop',
    keys: ['K'],
    label: 'Pause Shuttle',
    description: 'Stop playback immediately at the playhead.',
    category: 'playback',
  },
  {
    id: 'shuttle-forward',
    keys: ['L'],
    label: 'Shuttle Forward 2x',
    description: 'Play forward at 2x shuttle speed.',
    category: 'playback',
  },
  {
    id: 'mute-preview',
    keys: ['M'],
    label: 'Mute / Unmute Preview',
    description: 'Toggle master preview audio mute.',
    category: 'playback',
  },
  {
    id: 'safe-zones',
    keys: ['G'],
    label: 'Safe Zones & Grid',
    description: 'Toggle action/title safe zones and rule-of-thirds overlay.',
    category: 'playback',
  },

  // Navigation
  {
    id: 'prev-frame',
    keys: ['←'],
    label: 'Previous Frame',
    description: 'Step playhead backward by 1 frame.',
    category: 'navigation',
  },
  {
    id: 'next-frame',
    keys: ['→'],
    label: 'Next Frame',
    description: 'Step playhead forward by 1 frame.',
    category: 'navigation',
  },
  {
    id: 'back-1s',
    keys: ['Shift', '←'],
    label: 'Jump Back 1 Second',
    description: 'Scrub backward by one sequence second.',
    category: 'navigation',
  },
  {
    id: 'forward-1s',
    keys: ['Shift', '→'],
    label: 'Jump Forward 1 Second',
    description: 'Scrub forward by one sequence second.',
    category: 'navigation',
  },
  {
    id: 'jump-start',
    keys: ['Home'],
    label: 'Jump to Start',
    description: 'Move playhead to frame 0.',
    category: 'navigation',
  },
  {
    id: 'jump-end',
    keys: ['End'],
    label: 'Jump to Sequence End',
    description: 'Move playhead to the end of the timeline.',
    category: 'navigation',
  },
  {
    id: 'cycle-clips',
    keys: ['↑', '↓'],
    label: 'Select Previous / Next Clip',
    description: 'Cycle selection across clips in track and time order.',
    category: 'navigation',
  },

  // Editing
  {
    id: 'split-clip',
    keys: ['S'],
    label: 'Split at Playhead',
    description: 'Split selected clip (or unlocked clip under playhead).',
    category: 'editing',
  },
  {
    id: 'duplicate-clip',
    keys: ['Ctrl/Cmd', 'D'],
    label: 'Duplicate Clip',
    description: 'Duplicate selected clip immediately after its out-point.',
    category: 'editing',
  },
  {
    id: 'delete-clip',
    keys: ['Delete'],
    label: 'Delete Clip',
    description: 'Remove selected clip from its track (or Backspace).',
    category: 'editing',
  },
  {
    id: 'ripple-delete-clip',
    keys: ['Shift', 'Delete'],
    label: 'Ripple Delete Clip',
    description: 'Delete selected clip and close the gap by shifting later clips left.',
    category: 'editing',
  },
  {
    id: 'nudge-1f',
    keys: [',', '.'],
    label: 'Nudge Clip ±1 Frame',
    description: 'Slide selected clip left or right by 1 frame.',
    category: 'editing',
  },
  {
    id: 'nudge-10f',
    keys: ['Shift', ',', '.'],
    label: 'Nudge Clip ±10 Frames',
    description: 'Slide selected clip left or right by 10 frames.',
    category: 'editing',
  },
  {
    id: 'trim-in-out',
    keys: ['[', ']'],
    label: 'Trim In / Out to Playhead',
    description: 'Ripple-trim selected clip start ([) or end (]) to playhead.',
    category: 'editing',
  },
  {
    id: 'toggle-snap',
    keys: ['N'],
    label: 'Toggle Magnetic Snap',
    description: 'Snap clip drags to playhead and adjacent clip boundaries.',
    category: 'editing',
  },
  {
    id: 'auto-align',
    keys: ['A'],
    label: 'Auto-Align All Tracks',
    description: 'Pack gaps and resolve overlapping clips across unlocked tracks.',
    category: 'editing',
  },
  {
    id: 'escape',
    keys: ['Esc'],
    label: 'Deselect / Close Modal',
    description: 'Clear active clip selection or close open dialogs.',
    category: 'editing',
  },

  // Tools & File
  {
    id: 'undo',
    keys: ['Ctrl/Cmd', 'Z'],
    label: 'Undo',
    description: 'Revert the previous timeline edit.',
    category: 'tools',
  },
  {
    id: 'redo',
    keys: ['Ctrl/Cmd', 'Shift', 'Z'],
    label: 'Redo',
    description: 'Reapply an undone timeline edit (also Ctrl/Cmd+Y).',
    category: 'tools',
  },
  {
    id: 'save-project',
    keys: ['Ctrl/Cmd', 'S'],
    label: 'Save Project',
    description: 'Flush pending timeline changes to the project database.',
    category: 'tools',
  },
  {
    id: 'export-video',
    keys: ['Ctrl/Cmd', 'E'],
    label: 'Export Sequence',
    description: 'Open cloud FFmpeg export settings (if worker is enabled).',
    category: 'tools',
  },
  {
    id: 'timeline-zoom',
    keys: ['+', '-', '0'],
    label: 'Zoom In / Out / Reset',
    description: 'Adjust timeline horizontal magnification or reset to 2.5px/frame.',
    category: 'tools',
  },
  {
    id: 'open-shortcuts',
    keys: ['?'],
    label: 'Keyboard Shortcuts Helper',
    description: 'Toggle this shortcuts reference modal.',
    category: 'tools',
  },
];

export function filterShortcuts(
  shortcuts: EditorShortcut[],
  query: string,
  category: 'all' | ShortcutCategory,
): EditorShortcut[] {
  const normalizedQuery = query.trim().toLowerCase();
  return shortcuts.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    if (!normalizedQuery) return true;
    const haystack = `${item.label} ${item.description} ${item.keys.join(' ')} ${item.category}`.toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

export function isTextInputTarget(
  target: EventTarget | { tagName?: string; isContentEditable?: boolean } | null,
): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(el.isContentEditable);
}
