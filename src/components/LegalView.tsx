import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import type { LaunchpadConfig } from '../types';

interface LegalViewProps {
  config: LaunchpadConfig;
  onBack: () => void;
}

type LegalSectionId = 'all' | 'risk' | 'terms' | 'regions' | 'protocol' | 'privacy';

const SECTION_TABS: { id: LegalSectionId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'risk', label: 'Risk' },
  { id: 'terms', label: 'Terms' },
  { id: 'regions', label: 'Restrictions' },
  { id: 'protocol', label: 'Protocol & IP' },
  { id: 'privacy', label: 'Privacy' },
];

export function LegalView({ config, onBack }: LegalViewProps) {
  const [section, setSection] = useState<LegalSectionId>('all');
  const show = (id: Exclude<LegalSectionId, 'all'>) => section === 'all' || section === id;

  return (
    <div className="mx-auto max-w-4xl px-4 pb-24 pt-7 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#57534e] hover:text-[#1c1917] cursor-pointer"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back
      </button>

      <header className="mt-5 border-b-2 border-[#1c1917] pb-4">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#991b1b]">
          Global Legal Notice · Updated December 2026
        </p>
        <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-[#1c1917] sm:text-4xl">
          Disclaimer, Terms &amp; Privacy
        </h1>
      </header>

      <div className="mt-5 flex items-start gap-3 border-2 border-[#991b1b] bg-[#f9ecea] p-4 text-sm leading-relaxed text-[#7f1d1d]">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#991b1b]" aria-hidden="true" />
        <p>
          <strong className="text-[#1c1917]">High-Risk Warning:</strong> Never use funds you cannot afford to lose. Digital tokens are unregulated, highly volatile, and may fall to zero with no buyer protection or recovery mechanism. This interface is experimental software only and is not financial, legal, or tax advice.
        </p>
      </div>

      <nav aria-label="Legal sections" className="mt-5 grid grid-cols-3 gap-x-2 gap-y-2 border-b border-[#cfc7b4] pb-3 sm:flex sm:flex-wrap sm:items-center sm:gap-5 sm:pb-2.5">
        {SECTION_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id)}
            className={`border-b-2 pb-1 text-center font-mono text-[11px] font-semibold uppercase tracking-[0.06em] sm:text-left sm:tracking-[0.08em] whitespace-nowrap cursor-pointer ${
              section === tab.id
                ? 'border-[#1c1917] text-[#1c1917]'
                : 'border-transparent text-[#57534e] hover:text-[#1c1917]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div className="mt-5 space-y-4 text-sm leading-relaxed text-[#292524]">
        {show('risk') && (
          <section className="border border-[#cfc7b4] bg-[#fbf9f4] p-5 space-y-2.5">
            <h2 className="font-display text-xl font-bold text-[#1c1917]">1. Risk Warning &amp; No Advice</h2>
            <p>
              <strong>No Advice or Solicitation:</strong> Nothing on The Minty Gazette—including headlines, artwork, tickers, charts, fees, or comments—is financial, investment, legal, or tax advice, or an offer, solicitation, or recommendation to buy, sell, or launch any asset.
            </p>
            <p>
              <strong>Total Loss &amp; LP Burn Limits:</strong> Tokens can lose 100% of their value instantly. On custom Raydium LaunchLab launches, graduating pools burn 100% of migrated LP tokens permanently so pool liquidity cannot be withdrawn directly. However, burning LP tokens does <strong>not</strong> prevent price crashes, illiquidity, market manipulation, smart-contract exploits, or selling by holders and creators (tokens bought at launch are unvested).
            </p>
            <p>
              <strong>Sandbox vs. Live Networks:</strong> Sandbox credits and Devnet tokens have zero monetary value and cannot be redeemed. Mainnet transactions involve real digital assets and are irreversible.
            </p>
          </section>
        )}

        {show('terms') && (
          <section className="border border-[#cfc7b4] bg-[#fbf9f4] p-5 space-y-2.5">
            <h2 className="font-display text-xl font-bold text-[#1c1917]">2. Terms of Use &amp; Liability Waiver</h2>
            <p>
              <strong>Eligibility:</strong> You must be at least 18 years old (or the age of majority where you live), legally permitted to use blockchain software, and acting on your own behalf.
            </p>
            <p>
              <strong>Non-Custodial &amp; Final Transactions:</strong> We never hold funds, custody assets, or access private keys/seed phrases. All blockchain transactions—launches, creator buys, swaps, gas, and rent—are signed directly by your wallet and are <strong>final, irreversible, and non-refundable</strong>. Current trading fees are {config.tradeFeePercent}% ({config.creatorFeePercent}% creator reward), plus Raydium’s 0.25% protocol fee on LaunchLab pools.
            </p>
            <p>
              <strong>“As Is” Disclaimer &amp; Maximum Liability Exclusion:</strong> To the maximum extent permitted by applicable law, this site is provided “as is” and “as available” without warranties of any kind—express, implied, or statutory—including merchantability, fitness for a particular purpose, uptime, accuracy, or security. The operator and contributors shall not be liable for any direct, indirect, incidental, consequential, punitive, or special damages, including loss of funds, profits, data, wallet compromise, RPC failure, network congestion, slippage, or third-party smart-contract bugs.
            </p>
            <p>
              <strong>Indemnification &amp; Taxes:</strong> To the fullest extent permitted by law, you agree to indemnify and hold harmless the operator and affiliates from any claims, losses, liabilities, or legal expenses arising from your use of the site, violation of these terms, breach of law, or user-posted content. You are solely responsible for all taxes, reporting, and legal filings in your jurisdiction.
            </p>
            <p>
              <strong>Disputes, Severability &amp; Updates:</strong> To the extent permitted by applicable law, any claim must be brought individually (no class or representative actions) and within one year of arising. If any provision is held unenforceable, the remaining provisions stay in full effect. Failure to enforce any term is not a waiver. These terms form the entire agreement and may be updated at any time; continued use means acceptance. We reserve the right to restrict, suspend, or discontinue access at any time without notice. Nothing here waives rights that cannot legally be excluded under mandatory local law.
            </p>
          </section>
        )}

        {show('regions') && (
          <section className="border border-[#cfc7b4] bg-[#fbf9f4] p-5 space-y-2.5">
            <h2 className="font-display text-xl font-bold text-[#1c1917]">3. Restricted Jurisdictions &amp; Sanctions</h2>
            <p>
              <strong>Not Regulated Financial Services:</strong> This interface is not registered, licensed, authorised, or endorsed by any financial regulator in any jurisdiction worldwide. No deposit insurance, compensation scheme, or ombudsman protection applies.
            </p>
            <p>
              <strong>Sanctions &amp; Prohibited Locations:</strong> You may <strong>not</strong> use this interface if you are located in, resident in, or acting for any person or entity subject to sanctions by the United Nations, OFAC, EU, or any applicable governmental authority—including but not limited to Cuba, Iran, North Korea, Syria, and sanctioned regions of Ukraine—or any jurisdiction where accessing decentralised token launchpads is unlawful or restricted.
            </p>
            <p>
              <strong>Local Compliance:</strong> You are solely responsible for verifying that your access and transactions comply with all applicable local laws before connecting a wallet or transacting on Mainnet. We may block or restrict any jurisdiction or wallet address at our sole discretion.
            </p>
          </section>
        )}

        {show('protocol') && (
          <section className="border border-[#cfc7b4] bg-[#fbf9f4] p-5 space-y-2.5">
            <h2 className="font-display text-xl font-bold text-[#1c1917]">4. Third-Party Protocols, News &amp; IP</h2>
            <p>
              <strong>Independent On-Chain Protocols:</strong> Live pools execute directly on <strong>Raydium LaunchLab</strong>, <strong>Metaplex</strong>, and <strong>Solana</strong>—independent third-party software outside our control. We make no guarantees regarding their audits, security, fees, or availability.
            </p>
            <p>
              <strong>Automated News &amp; No Affiliation:</strong> Blind launches draw headlines and linked media automatically from public RSS/Atom feeds. Displayed names, tickers, stories, and images are automated commentary/parody only and imply zero endorsement, sponsorship, or affiliation with any publisher, brand, organisation, or individual. All trademarks belong to their respective owners.
            </p>
            <p>
              <strong>Takedown &amp; User Content:</strong> Rights holders may submit copyright, trademark, or defamation notices identifying the specific page so off-chain entries can be reviewed and removed (immutable blockchain records cannot be erased). Users are solely responsible for comments posted; abusive, fraudulent, phishing, or unlawful content may be removed without notice.
            </p>
          </section>
        )}

        {show('privacy') && (
          <section className="border border-[#cfc7b4] bg-[#fbf9f4] p-5 space-y-2.5">
            <h2 className="font-display text-xl font-bold text-[#1c1917]">5. Privacy Notice</h2>
            <p>
              <strong>Minimal Data:</strong> We store only basic account and ledger data required to operate the app: authentication ID, display name, simulated sandbox balance, optional public wallet address, token listings, trades, and comments. We <strong>never</strong> collect private keys, seed phrases, government IDs, or payment-card details.
            </p>
            <p>
              <strong>On-Chain Immutability &amp; Third Parties:</strong> Public wallet addresses and Solana transactions are permanently public on-chain and cannot be deleted. Authentication and storage run on Google Firebase; external wallets and RPC providers operate under their own privacy policies. Where required by applicable law, you may request access to or deletion of off-chain account data.
            </p>
          </section>
        )}

        <p className="border-t-2 border-[#1c1917] pt-3 font-mono text-[11px] leading-relaxed text-[#57534e]">
          By browsing, connecting a wallet, or signing any transaction, you agree to these terms and confirm you are 18+ and legally permitted to participate. If you disagree, exit immediately.
        </p>
      </div>
    </div>
  );
}
