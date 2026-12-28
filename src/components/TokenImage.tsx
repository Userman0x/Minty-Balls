import { Coins } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PRESET_AVATARS, resolveTokenImageUrl } from '../lib/seedData';

interface TokenImageProps {
  src: string;
  alt: string;
  ticker?: string;
  className?: string;
  fit?: 'cover' | 'contain';
}

export function TokenImage({ src, alt, ticker, className = '', fit = 'cover' }: TokenImageProps) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = resolveTokenImageUrl(src);
  const matchedPreset = PRESET_AVATARS.find((p) => p.url === resolvedSrc);
  const scaleClass = matchedPreset?.scaleClass || '';
  const bgClass = matchedPreset?.bgClass || 'bg-[#e2ece5]';

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#dfeae2] text-[#16211c] ${className}`}
        aria-label={alt}
      >
        <div className="flex flex-col items-center gap-1 px-2 text-center">
          <Coins className="h-5 w-5 text-[#16211c]" aria-hidden="true" />
          {ticker ? <span className="font-mono text-[11px] font-semibold text-[#16211c]">${ticker.slice(0, 6)}</span> : null}
        </div>
      </div>
    );
  }

  const isRemotePhoto = /^https?:\/\//i.test(resolvedSrc);
  const fitClass = isRemotePhoto ? 'object-cover object-center' : fit === 'contain' ? 'object-contain' : 'object-cover object-center';

  return (
    <div className={`relative overflow-hidden ${bgClass} ${className}`}>
      <img
        src={resolvedSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        decoding="async"
        onError={() => setFailed(true)}
        className={`h-full w-full ${fitClass} contrast-[1.03] saturate-[0.95] ${scaleClass}`}
      />
    </div>
  );
}
