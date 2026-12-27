import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Something went wrong.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f6f1e6] px-4">
          <div className="w-full max-w-md border-2 border-[#1c1917] bg-[#fbf9f4] p-6 text-center">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#991b1b]">Pressroom Errata</p>
            <h1 className="mt-2 font-display text-2xl font-bold text-[#1c1917]">Something tripped up</h1>
            <p className="mt-2 text-sm text-[#44403c]">
              Try reloading the page. Your saved tokens and balances are safe.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 border border-[#1c1917] bg-[#1c1917] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#fbf9f4] hover:bg-[#292524] cursor-pointer"
            >
              Reload The Minty
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
