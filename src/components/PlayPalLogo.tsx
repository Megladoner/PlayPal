interface PlayPalLogoProps {
  size?: 'md' | 'lg';
}

export function PlayPalLogo({ size = 'md' }: PlayPalLogoProps) {
  const iconClass =
    size === 'lg'
      ? 'w-14 h-14 sm:w-16 sm:h-16'
      : 'w-11 h-11 sm:w-12 sm:h-12';
  const textClass =
    size === 'lg'
      ? 'text-5xl sm:text-6xl'
      : 'text-4xl sm:text-5xl';

  return (
    <div className="inline-flex items-center justify-center gap-3.5 select-none">
      <svg
        viewBox="0 0 48 48"
        className={`${iconClass} shrink-0 drop-shadow-[0_4px_12px_rgba(0,0,0,0.4)]`}
        aria-hidden="true"
      >
        <rect x="3" y="3" width="42" height="42" rx="11" fill="#0b4ea2" stroke="#f4c430" strokeWidth="3" />
        <rect x="11" y="11" width="26" height="26" rx="6" fill="#ffffff" />
        <circle cx="18" cy="18" r="2.7" fill="#26a6f5" />
        <circle cx="30" cy="18" r="2.7" fill="#e61c24" />
        <circle cx="24" cy="24" r="2.9" fill="#dc2626" />
        <circle cx="18" cy="30" r="2.7" fill="#f5d216" />
        <circle cx="30" cy="30" r="2.7" fill="#12994a" />
      </svg>
      <h1
        className={`font-display ${textClass} font-bold tracking-tight text-white leading-none [text-shadow:0_3px_12px_rgba(0,0,0,0.38)]`}
      >
        PlayPal
      </h1>
    </div>
  );
}
