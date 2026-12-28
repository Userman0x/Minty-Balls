import { useId } from 'react';

interface MintLeafLogoProps {
  className?: string;
  title?: string;
}

/**
 * Minimal geometric mint-leaf mark with transparent cutout veins so it
 * sits crisply on any broadsheet surface color.
 */
export function MintLeafLogo({ className = 'h-5 w-5', title }: MintLeafLogoProps) {
  const maskId = `mint-leaf-${useId().replace(/:/g, '')}`;

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <mask id={maskId}>
          <rect width="32" height="32" fill="white" />
          <path
            d="M8.6 23.4L20.4 11.6M13.8 18.2L11.8 13.4M13.8 18.2L18.6 20.2"
            stroke="black"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </mask>
      </defs>
      <path
        d="M8.6 23.4C5.4 13.8 12.2 5.4 26.8 5.2C26.6 19.8 18.2 26.6 8.6 23.4Z"
        fill="currentColor"
        mask={`url(#${maskId})`}
      />
      <path
        d="M4.6 27.4L9.2 22.8"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
