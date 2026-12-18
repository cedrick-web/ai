import { lazy, Suspense } from 'react';
import { X } from 'lucide-react';
import type { ThreeRigId } from '../lib/threeScenes';
import type { BrandKitProfile } from '../lib/workflows';

const LazyThreeStudioWorkbench = lazy(() =>
  import('./ThreeStudioWorkbench').then((m) => ({ default: m.ThreeStudioWorkbench })),
);

interface ThreeStudioModalProps {
  open: boolean;
  onClose: () => void;
  initialTitle?: string;
  initialRig?: ThreeRigId;
  initialAccentHex?: string;
  brandKit?: BrandKitProfile;
  autoSyncBrandKit?: boolean;
  onBakeStill?: (blob: Blob, filename: string) => Promise<void>;
  onBakeVideo?: (blob: Blob, filename: string) => Promise<void>;
}

export function ThreeStudioModal({
  open,
  onClose,
  initialTitle,
  initialRig,
  initialAccentHex,
  brandKit,
  autoSyncBrandKit,
  onBakeStill,
  onBakeVideo,
}: ThreeStudioModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Real-Time 3D & CGI Studio"
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-[1320px] rounded-2xl bg-[#0C111D] border border-white/15 overflow-hidden shadow-2xl my-auto">
        <div className="h-12 px-4 border-b border-white/10 flex items-center justify-between gap-4 bg-[#090D16]">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              3D &amp; CGI Authoring Workbench
            </h2>
            <p className="text-[11px] text-slate-400 truncate">
              Interactive props, transform gizmos, GLSL hologram shaders, bloom post-FX, keyframes &amp; timeline baking
            </p>
          </div>
          <button
            type="button"
            aria-label="Close 3D studio"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-2.5 sm:p-3">
          <Suspense
            fallback={
              <div className="h-[480px] flex items-center justify-center text-xs text-slate-400">
                Initializing 3D &amp; CGI Workbench...
              </div>
            }
          >
            <LazyThreeStudioWorkbench
              compactModal
              initialTitle={initialTitle}
              initialRig={initialRig}
              initialAccentHex={initialAccentHex}
              brandKit={brandKit}
              autoSyncBrandKit={autoSyncBrandKit}
              onBakeStill={onBakeStill}
              onBakeVideo={onBakeVideo}
            />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
