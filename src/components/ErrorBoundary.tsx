import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Studio UI ErrorBoundary caught error:', error, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0A0D14] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-xl bg-[#101522] border border-rose-500/30 p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-rose-300">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-base font-semibold">Workspace Recovery</h1>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              The studio hit a client-side exception. Your saved projects and assets in Cloud SQL remain safe.
            </p>
            <p className="p-2.5 rounded-lg bg-[#0A0D14] border border-white/10 font-mono text-[11px] text-rose-200 break-words">
              {this.state.message}
            </p>
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={this.handleReset}
                className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Recover View</span>
              </button>
              <a
                href="/dashboard"
                className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200"
              >
                Return to Projects
              </a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
