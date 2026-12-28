import { shortenAddress } from '../lib/solana';
import type { AppView } from '../types';
import { MintLeafLogo } from './MintLeafLogo';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  walletAddress: string;
  userDisplayName: string;
  onOpenWallet: () => void;
}

export function Header({ activeView, onNavigate, walletAddress, userDisplayName, onOpenWallet }: HeaderProps) {
  const navItems: { id: AppView; label: string }[] = [
    { id: 'board', label: 'Front Page' },
    { id: 'portfolio', label: 'Ledger' },
    { id: 'news', label: 'Mint Desk' },
  ];

  const actionLabel = walletAddress
    ? shortenAddress(walletAddress, 4)
    : userDisplayName
      ? userDisplayName.split(' ')[0].slice(0, 12)
      : 'Connect';

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[#121b17] bg-[#eaf2ec] shadow-[0_2px_10px_rgba(14,8,3,0.22)]">
      <div className="mx-auto flex h-14 w-full max-w-[1680px] items-center justify-between gap-8 px-4 sm:h-15 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onNavigate('board')}
          className={`inline-flex items-center gap-2 leading-none text-[#121b17] whitespace-nowrap shrink-0 cursor-pointer hover:opacity-80 transition-opacity ${
            activeView === 'board'
              ? 'font-mono text-xs font-semibold tracking-[0.08em] text-[#36453e]'
              : 'font-masthead text-[1.45rem] sm:text-[1.65rem]'
          }`}
        >
          <MintLeafLogo
            className={activeView === 'board' ? 'h-4 w-4 shrink-0 text-[#13503b]' : 'h-5 w-5 shrink-0 text-[#13503b]'}
          />
          <span>{activeView === 'board' ? 'minty.news' : 'Minty.News'}</span>
        </button>

        <nav className="hidden md:flex items-center gap-8" aria-label="Primary navigation">
          {navItems.map((item) => {
            const isActive = activeView === item.id || (item.id === 'board' && activeView === 'token');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-1.5 font-display text-[13px] tracking-[0.06em] uppercase transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'text-[#121b17] font-bold after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#121b17]'
                    : 'text-[#5b5145] hover:text-[#121b17]'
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
            className={`letterpress-btn min-h-[38px] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] whitespace-nowrap shrink-0 cursor-pointer border sm:min-h-[38px] sm:px-5 ${
              walletAddress || userDisplayName
                ? 'border-[#121b17] bg-[#f5faf6] text-[#121b17] hover:bg-[#dce8df] font-mono normal-case tracking-normal text-xs'
                : 'border-[#121b17] bg-[#121b17] text-[#f5faf6] hover:bg-[#203029]'
            }`}
          >
            {actionLabel}
          </button>
        </div>
      </div>
    </header>
  );
}
