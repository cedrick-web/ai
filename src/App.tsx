import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineBanner } from './components/PWAInstallButton';
import { AuthPage } from './pages/AuthPage';
import { LandingPage } from './pages/LandingPage';
import { useAuthStore } from './stores/authStore';

// Lazy-loaded workspace routes for instant landing/auth startup & progressive chunk caching
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const EditorPage = lazy(() => import('./pages/EditorPage').then((m) => ({ default: m.EditorPage })));
const AssetsPage = lazy(() => import('./pages/AssetsPage').then((m) => ({ default: m.AssetsPage })));
const RendersPage = lazy(() => import('./pages/RendersPage').then((m) => ({ default: m.RendersPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AiProductionStudioPage = lazy(() =>
  import('./pages/AiProductionStudioPage').then((m) => ({ default: m.AiProductionStudioPage })),
);
const ActorMotionTransferPage = lazy(() =>
  import('./pages/ActorMotionTransferPage').then((m) => ({ default: m.ActorMotionTransferPage })),
);
const ThreeStudioPage = lazy(() =>
  import('./pages/ThreeStudioPage').then((m) => ({ default: m.ThreeStudioPage })),
);
const ColorStudioPage = lazy(() =>
  import('./pages/ColorStudioPage').then((m) => ({ default: m.ColorStudioPage })),
);
const ProductionHubPage = lazy(() =>
  import('./pages/ProductionHubPage').then((m) => ({ default: m.ProductionHubPage })),
);
const ReviewRoomPage = lazy(() =>
  import('./pages/ReviewRoomPage').then((m) => ({ default: m.ReviewRoomPage })),
);

function RouteFallback() {
  return (
    <div className="min-h-screen bg-[#0A0D14] text-slate-300 flex items-center justify-center">
      <p className="text-xs font-mono text-slate-400">Loading studio workspace...</p>
    </div>
  );
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, initialized } = useAuthStore();
  if (!initialized) {
    return (
      <div className="min-h-screen bg-[#0A0D14] text-slate-300 flex items-center justify-center">
        <p className="text-sm text-slate-400">Restoring studio session...</p>
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/auth" replace />;
  }
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>;
}

function RootRoute() {
  const [searchParams] = useSearchParams();
  if (searchParams.get('autostart') === '1') {
    return <Navigate to="/auth" replace />;
  }
  return <LandingPage />;
}

export default function App() {
  const initialize = useAuthStore((s) => s.initialize);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<RootRoute />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route
            path="/3d-studio"
            element={
              <Suspense fallback={<RouteFallback />}>
                <ThreeStudioPage />
              </Suspense>
            }
          />
          <Route
            path="/color-studio"
            element={
              <Suspense fallback={<RouteFallback />}>
                <ColorStudioPage />
              </Suspense>
            }
          />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/ai-studio"
            element={
              <ProtectedRoute>
                <AiProductionStudioPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/actor-motion-transfer"
            element={
              <ProtectedRoute>
                <ActorMotionTransferPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/workflows"
            element={
              <ProtectedRoute>
                <ProductionHubPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/review/:token"
            element={
              <Suspense fallback={<RouteFallback />}>
                <ReviewRoomPage />
              </Suspense>
            }
          />
          <Route
            path="/editor/:projectId"
            element={
              <ProtectedRoute>
                <EditorPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/assets"
            element={
              <ProtectedRoute>
                <AssetsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/renders"
            element={
              <ProtectedRoute>
                <RendersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute>
                <SettingsPage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <OfflineBanner />
      </BrowserRouter>
    </ErrorBoundary>
  );
}
