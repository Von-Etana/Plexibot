import type { SVGProps } from 'react';

type LogoProps = SVGProps<SVGSVGElement> & { size?: number };

export function PhantomLogo({ size = 18, ...props }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <rect width="32" height="32" rx="8" fill="#AB9FF2" />
      <path
        d="M23.8 14.7C23.8 10.6 20.5 7.5 16.3 7.5C11.4 7.5 7.5 11.7 7.5 17C7.5 21.6 10.8 24.5 14.7 24.5C16.2 24.5 17.5 23.7 18.4 22.8C18.9 23.8 20 24.3 21.1 24.1C22.9 23.8 24.5 21.6 24.5 18.9C24.5 17.3 23.8 15.9 23.8 14.7Z"
        fill="#FFFFFF"
      />
      <circle cx="14.5" cy="14.5" r="1.4" fill="#3B2E7E" />
      <circle cx="18.8" cy="14.5" r="1.4" fill="#3B2E7E" />
    </svg>
  );
}

export function TrustWalletLogo({ size = 18, ...props }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <rect width="32" height="32" rx="8" fill="#0500FF" />
      <path
        d="M16 6.5L8.5 9.8V16.2C8.5 21 11.7 24.9 16 26.2C20.3 24.9 23.5 21 23.5 16.2V9.8L16 6.5Z"
        stroke="#48FF91"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CoinbaseWalletLogo({ size = 18, ...props }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <rect width="32" height="32" rx="8" fill="#0052FF" />
      <circle cx="16" cy="16" r="8.5" fill="#FFFFFF" />
      <rect x="13" y="13" width="6" height="6" rx="1.2" fill="#0052FF" />
    </svg>
  );
}

export function SolanaLogo({ size = 18, ...props }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <defs>
        <linearGradient id="sol-grad" x1="6" y1="26" x2="26" y2="6" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9945FF" />
          <stop offset="0.5" stopColor="#43B4CA" />
          <stop offset="1" stopColor="#14F195" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="#0B0C0F" />
      <path d="M9.5 19.8H21.2L23.2 22.3H11.5L9.5 19.8Z" fill="url(#sol-grad)" />
      <path d="M9.5 9.7H21.2L23.2 12.2H11.5L9.5 9.7Z" fill="url(#sol-grad)" />
      <path d="M23.2 14.7H11.5L9.5 17.2H21.2L23.2 14.7Z" fill="url(#sol-grad)" />
    </svg>
  );
}

export function JupiterLogo({ size = 18, ...props }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <defs>
        <linearGradient id="jup-grad" x1="6" y1="6" x2="26" y2="26" gradientUnits="userSpaceOnUse">
          <stop stopColor="#C7F284" />
          <stop offset="1" stopColor="#00BEF0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="#13181D" />
      <circle cx="16" cy="16" r="8.5" stroke="url(#jup-grad)" strokeWidth="2.6" />
      <path d="M9 17.5C13.5 14 18.5 14 23 17.5" stroke="url(#jup-grad)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function BybitLogo({ size = 18, ...props }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <rect width="32" height="32" rx="8" fill="#17181C" />
      <path d="M8 9.5H12.5V22.5H8V9.5Z" fill="#FFFFFF" />
      <path d="M14.5 9.5H18.5V16.5H14.5V9.5Z" fill="#F7A600" />
      <path d="M20.5 9.5H24.5V22.5H20.5V9.5Z" fill="#FFFFFF" />
    </svg>
  );
}

export function OkxLogo({ size = 18, ...props }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <rect width="32" height="32" rx="8" fill="#0B0C0F" />
      <rect x="7" y="7" width="5.2" height="5.2" rx="1" fill="#FFFFFF" />
      <rect x="19.8" y="7" width="5.2" height="5.2" rx="1" fill="#FFFFFF" />
      <rect x="13.4" y="13.4" width="5.2" height="5.2" rx="1" fill="#FFFFFF" />
      <rect x="7" y="19.8" width="5.2" height="5.2" rx="1" fill="#FFFFFF" />
      <rect x="19.8" y="19.8" width="5.2" height="5.2" rx="1" fill="#FFFFFF" />
    </svg>
  );
}

export function StripeLogo({ size = 16, ...props }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <rect width="32" height="32" rx="8" fill="#635BFF" />
      <path
        d="M15.1 13.4C15.1 12.5 15.8 12.1 17 12.1C18.6 12.1 20.6 12.6 22.2 13.5V8.7C20.5 8 18.8 7.7 17 7.7C12.7 7.7 9.8 10 9.8 13.7C9.8 19.6 17.8 18.6 17.8 21.1C17.8 22.2 16.9 22.6 15.6 22.6C13.7 22.6 11.4 21.8 9.6 20.8V25.7C11.6 26.6 13.6 27 15.6 27C20 27 23.1 24.8 23.1 21C23 14.6 15.1 15.8 15.1 13.4Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export function PaystackLogo({ size = 16, ...props }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <rect width="32" height="32" rx="8" fill="#011B33" />
      <rect x="7" y="8" width="18" height="2.8" rx="1.4" fill="#00C3F7" />
      <rect x="7" y="13" width="14" height="2.8" rx="1.4" fill="#00C3F7" />
      <rect x="7" y="18" width="18" height="2.8" rx="1.4" fill="#00C3F7" />
      <rect x="7" y="23" width="10" height="2.8" rx="1.4" fill="#00C3F7" />
    </svg>
  );
}
