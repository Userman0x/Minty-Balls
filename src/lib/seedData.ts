import capybaraImg from '../assets/images/token_capybara_1798372148065.jpg';
import frogteaImg from '../assets/images/token_frogtea_1798372147443.jpg';
import solcatImg from '../assets/images/solcat_clean_1798378491111.jpg';
import sunshibaImg from '../assets/images/token_sunshiba_1798372147882.jpg';
import toastrocketImg from '../assets/images/token_toastrocket_1798372147931.jpg';
import { getMarketCapSol, getSpotPriceSol, VIRTUAL_SOL_INIT, VIRTUAL_TOKEN_INIT } from './bondingCurve';
import type { PricePoint, TokenRecord } from '../types';

export interface PresetAvatar {
  id: string;
  label: string;
  url: string;
  bgClass: string;
  scaleClass?: string;
}

export const PRESET_AVATARS: PresetAvatar[] = [
  {
    id: 'solcat',
    label: 'Cool Cat',
    url: solcatImg,
    bgClass: 'bg-[#f1ebe0]',
  },
  {
    id: 'frogtea',
    label: 'Matcha Frog',
    url: frogteaImg,
    bgClass: 'bg-[#d4e1d1]',
  },
  {
    id: 'sunshiba',
    label: 'Bucket Shiba',
    url: sunshibaImg,
    bgClass: 'bg-[#d4ebf6]',
  },
  {
    id: 'toastrocket',
    label: 'Flying Toast',
    url: toastrocketImg,
    bgClass: 'bg-[#dce4e9]',
  },
  {
    id: 'capybara',
    label: 'Chill Capy',
    url: capybaraImg,
    bgClass: 'bg-[#d8d4ce]',
  },
];

// Maps legacy raw /src/assets/images/* strings stored in Firestore to bundled ES-imported assets
const LEGACY_ASSET_MAP: Record<string, string> = {
  '/src/assets/images/token_solcat_1798372147988.jpg': solcatImg,
  '/src/assets/images/solcat_clean_1798378491111.jpg': solcatImg,
  '/src/assets/images/token_frogtea_1798372147443.jpg': frogteaImg,
  '/src/assets/images/token_sunshiba_1798372147882.jpg': sunshibaImg,
  '/src/assets/images/token_toastrocket_1798372147931.jpg': toastrocketImg,
  '/src/assets/images/token_capybara_1798372148065.jpg': capybaraImg,
};

export function resolveTokenImageUrl(src: string): string {
  if (!src) return '';
  return LEGACY_ASSET_MAP[src] || src;
}

function buildCurveHistory(raisedSol: number, startMs: number): PricePoint[] {
  const k = VIRTUAL_SOL_INIT * VIRTUAL_TOKEN_INIT;
  const steps = 12;
  const points: PricePoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const progress = i / steps;
    // Slight organic curve oscillation while trending along real raised SOL
    const wiggle = i === 0 || i === steps ? 1 : 0.92 + Math.sin(i * 1.9) * 0.08 + progress * 0.05;
    const sol = VIRTUAL_SOL_INIT + Math.max(0, raisedSol * progress * wiggle);
    const tokens = k / sol;
    points.push({
      t: Math.round(startMs + (Date.now() - startMs) * progress),
      priceSol: getSpotPriceSol(sol, tokens),
      marketCapSol: getMarketCapSol(sol, tokens),
    });
  }
  return points;
}

function makeStarterToken(params: {
  id: string;
  name: string;
  ticker: string;
  description: string;
  imageUrl: string;
  raisedSol: number;
  volumeSol: number;
  tradeCount: number;
  hoursAgo: number;
  creatorId: string;
  creatorName: string;
  walletLabel: string;
  network: 'sandbox' | 'devnet';
}): TokenRecord {
  const k = VIRTUAL_SOL_INIT * VIRTUAL_TOKEN_INIT;
  const virtualSolReserve = VIRTUAL_SOL_INIT + params.raisedSol;
  const virtualTokenReserve = k / virtualSolReserve;
  const createdAtMs = Date.now() - params.hoursAgo * 60 * 60 * 1000;
  return {
    id: params.id,
    name: params.name,
    ticker: params.ticker,
    description: params.description,
    imageUrl: params.imageUrl,
    network: params.network,
    mintAddress: params.network === 'devnet' ? `Dev${params.ticker}9pK7mQ2nX4vR8sT1wY6zL3aB5cD` : `SBX${params.ticker}11111111111111111111111111`,
    txSignature: '',
    mintAuthorityRevoked: true,
    creatorId: params.creatorId,
    creatorName: params.creatorName,
    creatorWallet: params.walletLabel,
    websiteUrl: '',
    twitterUrl: '',
    virtualSolReserve,
    virtualTokenReserve,
    realSolRaised: params.raisedSol,
    totalVolumeSol: params.volumeSol,
    currentPriceSol: getSpotPriceSol(virtualSolReserve, virtualTokenReserve),
    marketCapSol: getMarketCapSol(virtualSolReserve, virtualTokenReserve),
    tradeCount: params.tradeCount,
    commentCount: 0,
    status: params.raisedSol >= 85 ? 'graduated' : 'bonding',
    visibility: 'public',
    priceHistory: buildCurveHistory(params.raisedSol, createdAtMs),
    createdAtMs,
  };
}

export function buildStarterTokens(creatorId: string, creatorName: string): TokenRecord[] {
  return [
    makeStarterToken({
      id: 'starter-cool-cat',
      name: 'Cool Cat',
      ticker: 'CCAT',
      description: 'Shades on, stress off. Just a calm calico chilling on the Solana curve.',
      imageUrl: PRESET_AVATARS[0].url,
      raisedSol: 64.2,
      volumeSol: 142.8,
      tradeCount: 84,
      hoursAgo: 2,
      creatorId,
      creatorName,
      walletLabel: '7xKp…9mQw',
      network: 'sandbox',
    }),
    makeStarterToken({
      id: 'starter-matcha-frog',
      name: 'Matcha Frog',
      ticker: 'MATCHA',
      description: 'Iced green tea vibes for builders who refuse to rush their launches.',
      imageUrl: PRESET_AVATARS[1].url,
      raisedSol: 86.4,
      volumeSol: 298.5,
      tradeCount: 156,
      hoursAgo: 9,
      creatorId,
      creatorName,
      walletLabel: '4nRv…2pLz',
      network: 'sandbox',
    }),
    makeStarterToken({
      id: 'starter-bucket-shiba',
      name: 'Bucket Shiba',
      ticker: 'BSHIB',
      description: 'A happy dog in a tiny navy bucket hat looking for sunny days.',
      imageUrl: PRESET_AVATARS[2].url,
      raisedSol: 31.5,
      volumeSol: 58.1,
      tradeCount: 39,
      hoursAgo: 4,
      creatorId,
      creatorName,
      walletLabel: '9cTz…5kJh',
      network: 'sandbox',
    }),
    makeStarterToken({
      id: 'starter-flying-toast',
      name: 'Flying Toast',
      ticker: 'TOAST',
      description: 'Buttered side up. Goggles down. Simple meme coin launched in 30 seconds.',
      imageUrl: PRESET_AVATARS[3].url,
      raisedSol: 14.8,
      volumeSol: 24.6,
      tradeCount: 19,
      hoursAgo: 1,
      creatorId,
      creatorName,
      walletLabel: '2mPq…8vXn',
      network: 'sandbox',
    }),
    makeStarterToken({
      id: 'starter-chill-capy',
      name: 'Chill Capy',
      ticker: 'CAPY',
      description: 'Balancing one tangerine at a time across the Solana ecosystem.',
      imageUrl: PRESET_AVATARS[4].url,
      raisedSol: 47.9,
      volumeSol: 91.4,
      tradeCount: 62,
      hoursAgo: 6,
      creatorId,
      creatorName,
      walletLabel: '5bWf…3dKr',
      network: 'sandbox',
    }),
  ];
}
