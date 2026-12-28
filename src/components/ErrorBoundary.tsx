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
        <div className="flex min-h-screen items-center justify-center bg-[#d2e0d6] px-4">
          <div className="w-full max-w-md border-2 border-[#121b17] bg-[#f5faf6] p-6 text-center shadow-[0_14px_38px_rgba(28,22,14,0.16)]">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#7f1d1d]">Pressroom Errata</p>
            <h1 className="mt-2 font-display text-2xl font-bold text-[#121b17]">Something tripped up</h1>
            <p className="mt-2 text-sm italic text-[#36453e]">
              Try reloading the sheet. Your saved issues and balances remain safe.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="letterpress-btn mt-5 border border-[#121b17] bg-[#121b17] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-[0.1em] text-[#f5faf6] hover:bg-[#203029] cursor-pointer"
            >
              Reload The Gazette
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
