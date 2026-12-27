import { shortenAddress } from '../lib/solana';
import type { AppView } from '../types';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  walletAddress: string;
  userDisplayName: string;
  onOpenWallet: () => void;
}

export function Header({ activeView, onNavigate, walletAddress, userDisplayName, onOpenWallet }: HeaderProps) {
  const navItems: { id: AppView; label: string }[] = [
    { id: 'board', label: 'Board' },
    { id: 'news', label: 'Launch' },
    { id: 'portfolio', label: 'Portfolio' },
  ];

  const actionLabel = walletAddress
    ? shortenAddress(walletAddress, 4)
    : userDisplayName
      ? userDisplayName.split(' ')[0].slice(0, 12)
      : 'Connect';

  return (
    <header className="sticky top-0 z-30 border-b-2 border-[#1c1917] bg-[#f6f1e6]/95 backdrop-blur-xs">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:h-16 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onNavigate('board')}
          className="font-display text-xl font-extrabold tracking-tight text-[#1c1917] whitespace-nowrap shrink-0 cursor-pointer sm:text-2xl"
        >
          The Minty
        </button>

        <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
          {navItems.map((item) => {
            const isActive = activeView === item.id || (item.id === 'board' && activeView === 'token');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`border-b-2 py-1 text-sm font-medium tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'border-[#1c1917] text-[#1c1917] font-semibold'
                    : 'border-transparent text-[#57534e] hover:border-[#a8a29e] hover:text-[#1c1917]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenWallet}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.07em] transition-colors whitespace-nowrap shrink-0 cursor-pointer border sm:min-h-[40px] sm:px-4 ${
              walletAddress || userDisplayName
                ? 'border-[#1c1917] bg-[#fbf9f4] text-[#1c1917] hover:bg-[#ece6d8] font-mono normal-case tracking-normal text-xs'
                : 'border-[#1c1917] bg-[#1c1917] text-[#fbf9f4] hover:bg-[#292524]'
            }`}
          >
            {actionLabel}
          </button>
        </div>
      </div>
    </header>
  );
}
