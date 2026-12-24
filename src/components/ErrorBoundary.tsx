import { Component, type ErrorInfo, type ReactNode } from 'react';
import { clearAllStoreData } from '../lib/storage';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
}

/**
 * Pure monochrome obsidian root ErrorBoundary.
 * Prevents blank white/black screens by surfacing the exact runtime error and stack trace
 * along with safe one-click recovery options.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    error: null,
    componentStack: null,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      error,
      componentStack: null,
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[LockIn 27 ErrorBoundary]', error, info.componentStack);
    this.setState({
      error,
      componentStack: info.componentStack ?? null,
    });
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleResetAndReload = (): void => {
    clearAllStoreData();
    window.location.reload();
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const message = this.state.error?.message || 'An unexpected runtime error occurred.';
    const stack = this.state.error?.stack || '';
    const componentStack = this.state.componentStack || '';

    return (
      <div
        role="alert"
        data-testid="error-boundary-fallback"
        className="flex min-h-dvh w-full items-center justify-center bg-[#0A0A0C] p-6 text-white antialiased"
      >
        <div className="w-full max-w-2xl rounded-[24px] border border-white/14 bg-[#121215] p-6 sm:p-8 shadow-2xl">
          <p className="text-xs font-medium tracking-[0.18em] text-[#A1A1AA] uppercase">
            LockIn 27 · Runtime Recovery
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white">
            Something went wrong while rendering
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">
            The error details below are captured so you can diagnose or reset corrupted local data
            without a blank screen.
          </p>

          <div className="mt-5 rounded-2xl border border-white/10 bg-[#0A0A0C] p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
              Error Message
            </p>
            <p className="mt-1.5 font-mono text-sm text-white break-words">{message}</p>

            {(stack || componentStack) && (
              <>
                <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
                  Stack Trace
                </p>
                <pre className="mt-1.5 max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-[#A1A1AA]">
                  {stack}
                  {componentStack ? `\n\nComponent Stack:${componentStack}` : ''}
                </pre>
              </>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex h-11 items-center justify-center rounded-full bg-white px-5 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
            >
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="inline-flex h-11 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] px-5 text-xs font-semibold text-white transition-colors duration-[180ms] hover:bg-white/12"
            >
              Reset Local Data &amp; Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
