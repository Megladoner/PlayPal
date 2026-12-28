import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
}

function looksLikeChunkError(error: unknown): boolean {
  if (!error) return false;
  const msg = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return /dynamically imported module|importing a module script|loading chunk|chunkloaderror|failed to fetch/i.test(
    msg,
  );
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
  };

  public static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      isChunkError: looksLikeChunkError(error),
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('PlayPal runtime error:', error, info.componentStack);
  }

  private handleReload = (): void => {
    try {
      window.sessionStorage.removeItem('playpal_chunk_reload');
    } catch {
      // ignore storage restrictions
    }
    window.location.reload();
  };

  private handleGoHome = (): void => {
    try {
      window.sessionStorage.removeItem('playpal_chunk_reload');
    } catch {
      // ignore storage restrictions
    }
    window.location.assign('/');
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh w-full ludo-arena-bg flex items-center justify-center p-4">
        <div
          role="alert"
          className="player-card-frame w-full max-w-[360px] rounded-3xl p-6 text-center flex flex-col items-center gap-3.5"
        >
          <div className="font-display text-2xl font-bold text-amber-300 leading-tight">
            {this.state.isChunkError ? 'App Updated' : 'Something Went Wrong'}
          </div>
          <p className="text-sm text-blue-100/90 leading-relaxed">
            {this.state.isChunkError
              ? 'A newer version of PlayPal is available. Reload to continue playing.'
              : 'The page hit an unexpected error. Reload to jump back in.'}
          </p>
          <div className="w-full flex flex-col gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full h-11 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 active:scale-[0.98] text-amber-950 font-display text-sm font-bold border border-amber-100/80 cursor-pointer transition-all"
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="w-full h-10 rounded-xl bg-[#052654]/90 hover:bg-[#083875] text-blue-100 text-xs font-semibold border border-white/20 cursor-pointer transition-colors"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}
