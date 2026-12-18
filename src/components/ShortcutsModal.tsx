import { useMemo, useState } from 'react';
import { Keyboard, Search, X } from 'lucide-react';
import {
  EDITOR_SHORTCUTS,
  SHORTCUT_CATEGORY_LABELS,
  filterShortcuts,
  type ShortcutCategory,
} from '../lib/shortcuts';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const CATEGORIES: Array<'all' | ShortcutCategory> = ['all', 'playback', 'editing', 'navigation', 'tools'];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | ShortcutCategory>('all');

  const filtered = useMemo(
    () => filterShortcuts(EDITOR_SHORTCUTS, query, category),
    [query, category],
  );

  const grouped = useMemo(() => {
    const groups = new Map<ShortcutCategory, typeof EDITOR_SHORTCUTS>();
    for (const item of filtered) {
      const list = groups.get(item.category) ?? [];
      list.push(item);
      groups.set(item.category, list);
    }
    return Array.from(groups.entries());
  }, [filtered]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-dialog-title"
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] rounded-xl bg-[#111622] border border-white/15 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/10 bg-[#0D121D] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Keyboard className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h2 id="shortcuts-dialog-title" className="text-sm font-semibold text-slate-100">
                Keyboard Shortcuts
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Timeline editing · Shuttle playback · Trimming · Workspace navigation
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close keyboard shortcuts"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Category Tabs */}
        <div className="px-5 py-3 border-b border-white/10 bg-[#0F1420] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#090D15] border border-white/10">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  category === cat
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat === 'all' ? 'All' : SHORTCUT_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter shortcuts or keys..."
              aria-label="Filter keyboard shortcuts"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#090D15] border border-white/10 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>

        {/* Shortcut List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {grouped.length === 0 ? (
            <div className="py-12 text-center space-y-1">
              <p className="text-sm font-medium text-slate-300">No matching shortcuts</p>
              <p className="text-xs text-slate-500">Clear your search query or switch category tabs.</p>
            </div>
          ) : (
            grouped.map(([cat, items]) => (
              <div key={cat} className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {SHORTCUT_CATEGORY_LABELS[cat]}
                </h3>
                <div className="grid sm:grid-cols-2 gap-2">
                  {items.map((shortcut) => (
                    <div
                      key={shortcut.id}
                      className="p-2.5 rounded-lg bg-[#0A0D14] border border-white/10 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-100">{shortcut.label}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                          {shortcut.description}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 pt-0.5">
                        {shortcut.keys.map((keyLabel, idx) => (
                          <span key={`${shortcut.id}-${idx}`} className="inline-flex items-center gap-1">
                            {idx > 0 && <span className="text-[10px] text-slate-600">+</span>}
                            <kbd className="px-1.5 py-0.5 rounded bg-[#141B2B] border border-white/15 font-mono text-[10px] text-sky-300 whitespace-nowrap">
                              {keyLabel}
                            </kbd>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-2.5 border-t border-white/10 bg-[#0D121D] flex items-center justify-between text-[11px] text-slate-400 shrink-0">
          <span>
            Showing <span className="font-mono tabular-nums text-slate-200">{filtered.length}</span> of{' '}
            <span className="font-mono tabular-nums text-slate-200">{EDITOR_SHORTCUTS.length}</span> editor shortcuts
          </span>
          <span>
            Press <kbd className="px-1.5 py-0.5 rounded bg-[#141B2B] border border-white/15 font-mono text-[10px] text-sky-300">?</kbd> anytime ·{' '}
            <kbd className="px-1.5 py-0.5 rounded bg-[#141B2B] border border-white/15 font-mono text-[10px] text-slate-300">Esc</kbd> to close
          </span>
        </div>
      </div>
    </div>
  );
}
