import React from 'react';

interface SonkhaLogoProps {
  /**
   * 'full': Complete horizontal logo (Symbol + Wordmark + Tagline)
   * 'symbol': Framed landscape/event scene symbol alone
   * 'header': Responsive header layout (compact on mobile, full on desktop)
   */
  variant?: 'full' | 'symbol' | 'header';
  className?: string;
  eventName?: string;
  isOffline?: boolean;
}

export const SonkhaLogoSymbol: React.FC<{ className?: string }> = ({ className = 'w-9 h-9' }) => (
  <svg
    viewBox="0 0 80 80"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`${className} shrink-0 select-none`}
    aria-hidden="true"
  >
    <g transform="translate(0, 4)">
      {/* Outer Perspective Photo Frame in Deep Obsidian (#221C19) */}
      <path
        d="M 6.5 15.5 
           C 6.5 11 11.5 8.5 16.5 8 
           L 67.5 10 
           C 71.5 10.2 74.5 13 74 17 
           L 72.5 59 
           C 72 63 68.5 65.5 64.5 65 
           L 13.5 67 
           C 7.5 67.2 4.5 62 5 56 
           L 6.5 15.5 Z
           M 16.5 16 
           C 15.2 16 14.5 16.8 14.2 18 
           L 12.8 56 
           C 12.6 57.2 13.5 58 14.8 58 
           L 66.5 56.5 
           C 67.8 56.5 68.5 55.5 68.7 54.2 
           L 69.8 17.5 
           C 70 16.5 69.2 15.8 68 15.8 
           L 16.5 16 Z"
        fill="#221C19"
        fillRule="evenodd"
      />

      {/* Festoon Bunting String */}
      <path
        d="M 17 25.5 C 31 32 48 31 66 22"
        stroke="#221C19"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />

      {/* Terracotta Pennants */}
      <polygon points="21,27.8 23.2,33.2 25.4,28.7" fill="#D96A45" />
      <polygon points="31,30.4 33.3,35.8 35.6,30.8" fill="#D96A45" />
      <polygon points="41.2,30.8 43.4,36.0 45.6,30.5" fill="#D96A45" />
      <polygon points="51.5,28.8 53.7,34.0 55.9,28.0" fill="#D96A45" />

      {/* Terracotta Sunset / Sun */}
      <circle cx="56.5" cy="37.5" r="6.5" fill="#D96A45" />

      {/* Rear Mountain Peak */}
      <path
        d="M 42 56.8 L 52.5 46.5 C 55 44 58.5 44 61 46.5 L 67.5 53 L 67 56.5 Z"
        fill="#221C19"
      />

      {/* Front Mountain Peak with crisp separation border */}
      <path
        d="M 14.2 56.8 L 28.5 44 C 31.5 41.2 36 41.2 39 44 L 52.5 56.8 Z"
        fill="#221C19"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinejoin="round"
      />
    </g>
  </svg>
);

export const SonkhaLogo: React.FC<SonkhaLogoProps> = ({
  variant = 'full',
  className = '',
  eventName,
  isOffline = false,
}) => {
  if (variant === 'symbol') {
    return <SonkhaLogoSymbol className={className || 'w-9 h-9'} />;
  }

  if (variant === 'header') {
    return (
      <div className={`flex items-center gap-2 sm:gap-2.5 ${className}`}>
        {/* Symbol */}
        <SonkhaLogoSymbol className="w-8 h-8 sm:w-9 sm:h-9" />

        {/* Wordmark & Tagline / Context */}
        <div className="flex flex-col justify-center">
          <div className="flex items-center gap-1.5">
            <span className="font-serif font-bold text-base sm:text-lg tracking-tight text-[#221C19] leading-none group-hover:text-[#D96A45] transition-colors">
              Sonkha
            </span>
            {isOffline && (
              <span className="flex items-center gap-1 px-1.5 py-0.5 bg-[#F5EFE6] border border-[#E8E2D8] text-[#4A423C] text-[9px] sm:text-[10px] rounded-md font-sans-ui">
                Offline
              </span>
            )}
          </div>
          <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#D96A45] font-sans-ui leading-tight mt-0.5 truncate max-w-[140px] sm:max-w-[200px]">
            {eventName ? eventName : 'GATHER EVERY MOMENT.'}
          </span>
        </div>
      </div>
    );
  }

  // Full SVG Logo layout
  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`} role="img" aria-label="Sonkha — Gather every moment">
      <SonkhaLogoSymbol className="w-10 h-10 sm:w-12 sm:h-12" />
      <div className="flex flex-col justify-center">
        <span className="font-serif font-bold text-xl sm:text-2xl tracking-tight text-[#221C19] leading-none">
          Sonkha
        </span>
        <span className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#D96A45] font-sans-ui leading-tight mt-1">
          GATHER EVERY MOMENT.
        </span>
      </div>
    </div>
  );
};
