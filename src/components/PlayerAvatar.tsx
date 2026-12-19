import type { PlayerConfig } from '../game/types';

interface PlayerAvatarProps {
  avatarId: PlayerConfig['avatarId'];
  name: string;
  imageUrl?: string;
  className?: string;
}

export function PlayerAvatar({
  avatarId,
  name,
  imageUrl,
  className = 'w-full h-full',
}: PlayerAvatarProps) {
  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={`${name} avatar`}
        className={`${className} object-cover`}
      />
    );
  }

  switch (avatarId) {
    case 'rose':
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <rect width="80" height="80" fill="#fbf5ea" />
          <path d="M40 44 C30 56, 20 52, 16 42 C24 44, 34 45, 40 50 Z" fill="#2e7d32" />
          <path d="M40 44 C50 56, 60 52, 64 42 C56 44, 46 45, 40 50 Z" fill="#388e3c" />
          <path d="M38 48 L36 72" stroke="#2e7d32" strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="40" cy="36" rx="20" ry="17" fill="#e11d48" />
          <circle cx="28" cy="32" r="10" fill="#f43f5e" />
          <circle cx="52" cy="32" r="10" fill="#fb7185" />
          <circle cx="40" cy="24" r="11" fill="#e11d48" />
          <path
            d="M31 32 C34 25, 46 25, 49 32 C46 39, 34 39, 31 32 Z"
            fill="#fda4af"
            opacity="0.85"
          />
          <path
            d="M36 31 C38 28, 42 28, 44 31 C42 35, 38 35, 36 31 Z"
            fill="#9f1239"
          />
        </svg>
      );

    case 'explorer':
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <defs>
            <linearGradient id="bg-exp" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#93c5fd" />
              <stop offset="100%" stopColor="#dbeafe" />
            </linearGradient>
          </defs>
          <rect width="80" height="80" fill="url(#bg-exp)" />
          <path d="M18 80 C20 61, 60 61, 62 80 Z" fill="#16a34a" />
          <path d="M31 64 L40 74 L49 64" fill="#f8fafc" />
          <rect x="34" y="54" width="12" height="12" rx="4" fill="#d99a74" />
          <ellipse cx="40" cy="39" rx="16" ry="18" fill="#e4a984" />
          <path d="M22 36 C20 18, 58 14, 59 35 C54 24, 28 24, 22 36 Z" fill="#2c1d18" />
          <circle cx="34" cy="40" r="2.6" fill="#1e293b" />
          <circle cx="46" cy="40" r="2.6" fill="#1e293b" />
          <path d="M35 48 Q40 52 45 48" stroke="#7c2d12" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          <path d="M30 34 Q34 32 37 34" stroke="#2c1d18" strokeWidth="2" fill="none" strokeLinecap="round" />
          <path d="M43 34 Q46 32 50 34" stroke="#2c1d18" strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      );

    case 'portrait':
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <defs>
            <linearGradient id="bg-port" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1e3a8a" />
              <stop offset="100%" stopColor="#312e81" />
            </linearGradient>
          </defs>
          <rect width="80" height="80" fill="url(#bg-port)" />
          <path d="M16 80 C20 58, 60 58, 64 80 Z" fill="#f8fafc" />
          <path d="M33 61 L40 73 L47 61" fill="#0f172a" />
          <rect x="34" y="52" width="12" height="12" rx="4" fill="#d99a74" />
          <ellipse cx="40" cy="38" rx="15" ry="17" fill="#e5af8a" />
          <path d="M24 34 C24 19, 56 19, 56 34 C51 24, 29 24, 24 34 Z" fill="#18181b" />
          <rect x="28" y="34" width="10" height="6" rx="2" fill="#0f172a" />
          <rect x="42" y="34" width="10" height="6" rx="2" fill="#0f172a" />
          <line x1="38" y1="36.5" x2="42" y2="36.5" stroke="#0f172a" strokeWidth="2" />
          <path d="M35 47 Q40 50.5 45 47" stroke="#7c2d12" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </svg>
      );

    case 'crown':
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <defs>
            <linearGradient id="bg-crown" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#dcfce7" />
              <stop offset="100%" stopColor="#86efac" />
            </linearGradient>
          </defs>
          <rect width="80" height="80" fill="url(#bg-crown)" />
          <path d="M18 80 C22 59, 58 59, 62 80 Z" fill="#15803d" />
          <circle cx="40" cy="40" r="16" fill="#cbd5e1" stroke="#64748b" strokeWidth="2" />
          <path d="M25 32 L30 18 L40 28 L50 18 L55 32 Z" fill="#facc15" stroke="#a16207" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="34" cy="40" r="2.2" fill="#1e293b" />
          <circle cx="46" cy="40" r="2.2" fill="#1e293b" />
          <path d="M34 47 Q40 51 46 47" stroke="#334155" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </svg>
      );

    case 'robot1':
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <rect width="80" height="80" fill="#dbeafe" />
          <line x1="40" y1="10" x2="40" y2="22" stroke="#334155" strokeWidth="4" strokeLinecap="round" />
          <circle cx="40" cy="9" r="5" fill="#f59e0b" stroke="#92400e" strokeWidth="1.5" />
          <rect x="18" y="22" width="44" height="36" rx="11" fill="#64748b" stroke="#1e293b" strokeWidth="2.5" />
          <rect x="24" y="30" width="32" height="16" rx="6" fill="#0f172a" />
          <circle cx="33" cy="38" r="4" fill="#38bdf8" />
          <circle cx="47" cy="38" r="4" fill="#38bdf8" />
          <line x1="33" y1="51" x2="47" y2="51" stroke="#e2e8f0" strokeWidth="3" strokeLinecap="round" />
          <rect x="12" y="34" width="6" height="14" rx="3" fill="#475569" />
          <rect x="62" y="34" width="6" height="14" rx="3" fill="#475569" />
          <path d="M22 76 C24 62, 56 62, 58 76 Z" fill="#334155" />
        </svg>
      );

    case 'robot2':
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <rect width="80" height="80" fill="#fef3c7" />
          <line x1="30" y1="12" x2="34" y2="22" stroke="#334155" strokeWidth="3.5" strokeLinecap="round" />
          <line x1="50" y1="12" x2="46" y2="22" stroke="#334155" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="29" cy="10" r="4" fill="#ef4444" />
          <circle cx="51" cy="10" r="4" fill="#ef4444" />
          <rect x="19" y="22" width="42" height="36" rx="8" fill="#475569" stroke="#0f172a" strokeWidth="2.5" />
          <rect x="25" y="30" width="30" height="15" rx="4" fill="#1e293b" />
          <rect x="30" y="35" width="7" height="5" rx="1.5" fill="#fbbf24" />
          <rect x="43" y="35" width="7" height="5" rx="1.5" fill="#fbbf24" />
          <path d="M32 51 Q40 55 48 51" stroke="#f8fafc" strokeWidth="2.8" fill="none" strokeLinecap="round" />
          <path d="M21 76 C23 62, 57 62, 59 76 Z" fill="#1e293b" />
        </svg>
      );

    case 'robot3':
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <rect width="80" height="80" fill="#dcfce7" />
          <line x1="40" y1="9" x2="40" y2="21" stroke="#1e293b" strokeWidth="4" strokeLinecap="round" />
          <rect x="35" y="6" width="10" height="6" rx="3" fill="#22c55e" stroke="#14532d" strokeWidth="1.5" />
          <rect x="17" y="21" width="46" height="37" rx="14" fill="#52525b" stroke="#18181b" strokeWidth="2.5" />
          <rect x="23" y="30" width="34" height="15" rx="7.5" fill="#09090b" />
          <circle cx="33" cy="37.5" r="3.8" fill="#4ade80" />
          <circle cx="47" cy="37.5" r="3.8" fill="#4ade80" />
          <circle cx="34" cy="51.5" r="2" fill="#e4e4e7" />
          <circle cx="40" cy="51.5" r="2" fill="#e4e4e7" />
          <circle cx="46" cy="51.5" r="2" fill="#e4e4e7" />
          <path d="M22 76 C25 61, 55 61, 58 76 Z" fill="#27272a" />
        </svg>
      );

    case 'cat':
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <rect width="80" height="80" fill="#fce7f3" />
          <polygon points="18,36 22,12 38,26" fill="#fb923c" stroke="#9a3412" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="62,36 58,12 42,26" fill="#fb923c" stroke="#9a3412" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="22,33 25,18 35,27" fill="#fda4af" />
          <polygon points="58,33 55,18 45,27" fill="#fda4af" />
          <ellipse cx="40" cy="46" rx="23" ry="20" fill="#fb923c" stroke="#9a3412" strokeWidth="2" />
          <circle cx="31" cy="43" r="3.2" fill="#1e293b" />
          <circle cx="49" cy="43" r="3.2" fill="#1e293b" />
          <circle cx="32" cy="42" r="1" fill="#ffffff" />
          <circle cx="50" cy="42" r="1" fill="#ffffff" />
          <polygon points="40,48 36,52 44,52" fill="#e11d48" />
          <path d="M33 55 Q40 60 47 55" stroke="#7c2d12" strokeWidth="2" fill="none" strokeLinecap="round" />
          <line x1="14" y1="48" x2="26" y2="50" stroke="#7c2d12" strokeWidth="1.6" strokeLinecap="round" />
          <line x1="14" y1="54" x2="26" y2="53" stroke="#7c2d12" strokeWidth="1.6" strokeLinecap="round" />
          <line x1="66" y1="48" x2="54" y2="50" stroke="#7c2d12" strokeWidth="1.6" strokeLinecap="round" />
          <line x1="66" y1="54" x2="54" y2="53" stroke="#7c2d12" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case 'fox':
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <rect width="80" height="80" fill="#e0f2fe" />
          <polygon points="16,38 20,10 38,28" fill="#ea580c" stroke="#7c2d12" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="64,38 60,10 42,28" fill="#ea580c" stroke="#7c2d12" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="16,38 40,66 64,38 40,22" fill="#f97316" stroke="#7c2d12" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="16,38 40,66 34,44" fill="#fff7ed" />
          <polygon points="64,38 40,66 46,44" fill="#fff7ed" />
          <circle cx="31" cy="41" r="3" fill="#0f172a" />
          <circle cx="49" cy="41" r="3" fill="#0f172a" />
          <circle cx="40" cy="61" r="4.5" fill="#0f172a" />
        </svg>
      );

    case 'star':
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <rect width="80" height="80" fill="#1e3a8a" />
          <circle cx="40" cy="40" r="30" fill="#1d4ed8" opacity="0.6" />
          <polygon
            points="40,12 48,30 68,32 53,45 57,64 40,54 23,64 27,45 12,32 32,30"
            fill="#facc15"
            stroke="#a16207"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="34" cy="39" r="2.6" fill="#1e293b" />
          <circle cx="46" cy="39" r="2.6" fill="#1e293b" />
          <path d="M35 46 Q40 50 45 46" stroke="#713f12" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </svg>
      );

    case 'bolt':
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <rect width="80" height="80" fill="#0f172a" />
          <circle cx="40" cy="40" r="29" fill="#0284c7" stroke="#38bdf8" strokeWidth="3" />
          <polygon
            points="45,14 23,44 39,44 34,66 57,36 41,36"
            fill="#fde047"
            stroke="#ca8a04"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 80 80" className={className} role="img" aria-label={`${name} avatar`}>
          <rect width="80" height="80" fill="#e2e8f0" />
          <circle cx="40" cy="31" r="14" fill="#94a3b8" />
          <path d="M16 76 C18 54, 62 54, 64 76 Z" fill="#64748b" />
        </svg>
      );
  }
}
