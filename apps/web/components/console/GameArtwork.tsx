import type { CatalogId } from '@motionplay/shared';

export function GameArtwork({ gameId, className = '' }: { gameId: CatalogId; className?: string }) {
  if (gameId === 'table-tennis') return <TableArt className={className} />;
  if (gameId === 'tennis') return <TennisArt className={className} />;
  if (gameId === 'cricket') return <CricketArt className={className} />;
  if (gameId === 'squash') return <ComingSoonArt className={className} tone="#3ec6ff" label="Squash" />;
  if (gameId === 'pickleball') return <ComingSoonArt className={className} tone="#8d7bff" label="Pickleball" />;
  if (gameId === 'padel') return <ComingSoonArt className={className} tone="#5eead4" label="Padel" />;
  if (gameId === 'racquetball') return <ComingSoonArt className={className} tone="#fbbf24" label="Racquetball" />;
  return <BadmintonArt className={className} />;
}

function BadmintonArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label="Badminton court">
      <defs>
        <linearGradient id="bd-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1a2240" />
          <stop offset="55%" stopColor="#0e1428" />
          <stop offset="100%" stopColor="#070b16" />
        </linearGradient>
        <linearGradient id="bd-court" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#248a58" />
          <stop offset="100%" stopColor="#145a38" />
        </linearGradient>
        <radialGradient id="bd-glow" cx="50%" cy="40%" r="55%">
          <stop offset="0%" stopColor="#8d7bff" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#8d7bff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="640" height="400" fill="url(#bd-sky)" />
      <ellipse cx="320" cy="160" rx="220" ry="90" fill="url(#bd-glow)" />
      <ellipse cx="320" cy="360" rx="280" ry="48" fill="#05070f" opacity="0.55" />
      <polygon points="78,342 562,342 478,108 162,108" fill="url(#bd-court)" />
      <polygon points="78,342 562,342 478,108 162,108" fill="none" stroke="#f4f1ea" strokeWidth="2.5" opacity="0.9" />
      <line x1="186" y1="205" x2="454" y2="205" stroke="#f4f1ea" strokeWidth="2" />
      <line x1="148" y1="258" x2="492" y2="258" stroke="#f4f1ea" strokeWidth="1.5" opacity="0.65" />
      <line x1="210" y1="158" x2="430" y2="158" stroke="#f4f1ea" strokeWidth="1.5" opacity="0.65" />
      <line x1="320" y1="158" x2="320" y2="258" stroke="#d7deea" strokeWidth="5" />
      <line x1="300" y1="158" x2="300" y2="258" stroke="#9aa6bc" strokeWidth="1" opacity="0.5" />
      <line x1="340" y1="158" x2="340" y2="258" stroke="#9aa6bc" strokeWidth="1" opacity="0.5" />
      <ellipse cx="248" cy="304" rx="22" ry="7" fill="#000" opacity="0.28" />
      <circle cx="248" cy="278" r="15" fill="#c9a07a" />
      <rect x="236" y="292" width="24" height="36" rx="7" fill="#8d7bff" />
      <path d="M262 288c22 10 34 4 42-10" fill="none" stroke="#f4f1ea" strokeWidth="3.5" strokeLinecap="round" />
      <ellipse cx="310" cy="272" rx="11" ry="14" fill="none" stroke="#f4f1ea" strokeWidth="2.5" />
      <path d="M348 198l22-36 10 5-18 38z" fill="#eef2f8" />
      <circle cx="380" cy="156" r="5" fill="#d7c4a3" />
      <path d="M372 168c-8 14-18 28-22 40" fill="none" stroke="#f4f1ea" strokeWidth="1.5" opacity="0.35" strokeDasharray="3 4" />
    </svg>
  );
}

function TableArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label="First-person table tennis">
      <defs>
        <linearGradient id="tt-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4a8fc8" />
          <stop offset="45%" stopColor="#2f6fad" />
          <stop offset="100%" stopColor="#1f4a78" />
        </linearGradient>
        <linearGradient id="tt-table" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2a92e0" />
          <stop offset="100%" stopColor="#1568a8" />
        </linearGradient>
        <radialGradient id="tt-light" cx="50%" cy="20%" r="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="640" height="400" fill="url(#tt-sky)" />
      <ellipse cx="320" cy="80" rx="260" ry="100" fill="url(#tt-light)" />
      <rect x="0" y="248" width="640" height="152" fill="#1a3558" />
      <polygon points="48,352 592,352 476,138 164,138" fill="url(#tt-table)" />
      <polygon points="48,352 592,352 476,138 164,138" fill="none" stroke="#f7fbff" strokeWidth="3" />
      <line x1="320" y1="138" x2="320" y2="352" stroke="#f7fbff" strokeWidth="2" />
      <line x1="132" y1="228" x2="508" y2="228" stroke="#e8eef7" strokeWidth="5" />
      <ellipse cx="248" cy="118" rx="20" ry="7" fill="#000" opacity="0.2" />
      <circle cx="248" cy="102" r="16" fill="#d2a07a" />
      <rect x="226" y="116" width="44" height="48" rx="9" fill="#7a828c" />
      <path d="M270 148c26 10 40 2 46-14" fill="none" stroke="#9d1c28" strokeWidth="5" strokeLinecap="round" />
      <ellipse cx="324" cy="130" rx="10" ry="12" fill="#14171c" transform="rotate(-18 324 130)" />
      <ellipse cx="250" cy="276" rx="10" ry="10" fill="#f27a2c" />
      <ellipse cx="250" cy="288" rx="14" ry="5" fill="#000" opacity="0.25" />
      <path d="M410 318c40 12 68-6 76-38" fill="none" stroke="#d8a57c" strokeWidth="11" strokeLinecap="round" />
      <ellipse cx="500" cy="274" rx="26" ry="30" fill="#14171c" transform="rotate(-22 500 274)" />
      <ellipse cx="500" cy="274" rx="18" ry="22" fill="#9d1c28" transform="rotate(-22 500 274)" />
    </svg>
  );
}

function TennisArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label="Tennis court">
      <defs>
        <linearGradient id="tn-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#182038" />
          <stop offset="60%" stopColor="#0c1224" />
          <stop offset="100%" stopColor="#070b14" />
        </linearGradient>
        <linearGradient id="tn-court" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3a9452" />
          <stop offset="100%" stopColor="#226338" />
        </linearGradient>
        <radialGradient id="tn-glow" cx="70%" cy="30%" r="40%">
          <stop offset="0%" stopColor="#3ec6ff" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#3ec6ff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="640" height="400" fill="url(#tn-sky)" />
      <ellipse cx="420" cy="100" rx="180" ry="80" fill="url(#tn-glow)" />
      <ellipse cx="320" cy="370" rx="300" ry="50" fill="#05070f" opacity="0.5" />
      <polygon points="62,348 578,348 498,78 142,78" fill="url(#tn-court)" />
      <polygon points="62,348 578,348 498,78 142,78" fill="none" stroke="#f4f1ea" strokeWidth="2.5" />
      <line x1="172" y1="188" x2="468" y2="188" stroke="#f4f1ea" strokeWidth="2.5" />
      <line x1="120" y1="252" x2="520" y2="252" stroke="#f4f1ea" strokeWidth="1.5" opacity="0.7" />
      <line x1="190" y1="142" x2="450" y2="142" stroke="#f4f1ea" strokeWidth="1.5" opacity="0.7" />
      <line x1="320" y1="142" x2="320" y2="252" stroke="#d5deea" strokeWidth="4.5" />
      <ellipse cx="228" cy="308" rx="22" ry="7" fill="#000" opacity="0.28" />
      <circle cx="228" cy="284" r="14" fill="#c9a07a" />
      <rect x="216" y="296" width="24" height="34" rx="6" fill="#3ec6ff" />
      <path d="M246 290c24 12 38 4 46-12" fill="none" stroke="#f4f1ea" strokeWidth="3.5" strokeLinecap="round" />
      <ellipse cx="298" cy="272" rx="10" ry="13" fill="none" stroke="#f4f1ea" strokeWidth="2.5" />
      <circle cx="360" cy="210" r="8" fill="#d6f25c" />
      <circle cx="360" cy="210" r="8" fill="none" stroke="#f4f1ea" strokeWidth="1.5" />
      <path d="M348 222c-10 16-16 30-18 44" fill="none" stroke="#d6f25c" strokeWidth="1.5" opacity="0.4" strokeDasharray="3 4" />
    </svg>
  );
}

function ComingSoonArt({ className, tone, label }: { className?: string; tone: string; label: string }) {
  const id = label.toLowerCase().replace(/\s+/g, '-');
  return (
    <svg viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label={`${label} coming soon`}>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#151b2e" />
          <stop offset="100%" stopColor="#080b14" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="50%" cy="40%" r="50%">
          <stop offset="0%" stopColor={tone} stopOpacity="0.28" />
          <stop offset="100%" stopColor={tone} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="640" height="400" fill={`url(#${id}-sky)`} />
      <ellipse cx="320" cy="180" rx="220" ry="110" fill={`url(#${id}-glow)`} />
      <rect x="120" y="90" width="400" height="240" rx="18" fill="#0c1220" stroke={tone} strokeOpacity="0.35" strokeWidth="2" />
      <line x1="140" y1="210" x2="500" y2="210" stroke={tone} strokeOpacity="0.45" strokeWidth="2" />
      <circle cx="320" cy="168" r="18" fill={tone} opacity="0.85" />
      <path d="M250 280c40 24 100 24 140 0" fill="none" stroke="#f4f1ea" strokeWidth="3" strokeLinecap="round" opacity="0.5" />
    </svg>
  );
}

function CricketArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label="Cricket pitch">
      <defs>
        <linearGradient id="ck-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1e3a5f" />
          <stop offset="40%" stopColor="#16304e" />
          <stop offset="100%" stopColor="#0c1a2e" />
        </linearGradient>
        <linearGradient id="ck-outfield" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2d8a4a" />
          <stop offset="100%" stopColor="#1a5c32" />
        </linearGradient>
        <linearGradient id="ck-pitch" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c4a574" />
          <stop offset="100%" stopColor="#9a7a48" />
        </linearGradient>
        <radialGradient id="ck-sun" cx="78%" cy="18%" r="28%">
          <stop offset="0%" stopColor="#f0d090" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#f0d090" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="640" height="400" fill="url(#ck-sky)" />
      <ellipse cx="500" cy="70" rx="140" ry="70" fill="url(#ck-sun)" />
      <ellipse cx="320" cy="300" rx="340" ry="160" fill="url(#ck-outfield)" />
      <ellipse cx="320" cy="300" rx="340" ry="160" fill="none" stroke="#f4f1ea" strokeWidth="2" opacity="0.25" />
      <polygon points="250,360 390,360 370,120 270,120" fill="url(#ck-pitch)" />
      <polygon points="250,360 390,360 370,120 270,120" fill="none" stroke="#e8d9b8" strokeWidth="1.5" opacity="0.7" />
      <line x1="262" y1="320" x2="378" y2="320" stroke="#e8d9b8" strokeWidth="1.5" opacity="0.8" />
      <line x1="268" y1="160" x2="372" y2="160" stroke="#e8d9b8" strokeWidth="1.5" opacity="0.8" />
      <line x1="308" y1="328" x2="308" y2="292" stroke="#f4f1ea" strokeWidth="2.5" />
      <line x1="320" y1="330" x2="320" y2="290" stroke="#f4f1ea" strokeWidth="2.5" />
      <line x1="332" y1="328" x2="332" y2="292" stroke="#f4f1ea" strokeWidth="2.5" />
      <line x1="306" y1="292" x2="334" y2="292" stroke="#c45c2a" strokeWidth="2" />
      <ellipse cx="300" cy="318" rx="20" ry="6" fill="#000" opacity="0.25" />
      <circle cx="296" cy="292" r="13" fill="#c9a07a" />
      <rect x="284" y="304" width="24" height="32" rx="6" fill="#e8eef7" />
      <path d="M312 298c18 8 28 2 34-12" fill="none" stroke="#8b5a2b" strokeWidth="4" strokeLinecap="round" />
      <rect x="342" y="278" width="8" height="28" rx="2" fill="#d4a574" transform="rotate(25 346 292)" />
      <circle cx="318" cy="200" r="6" fill="#e8eef7" />
      <circle cx="318" cy="200" r="6" fill="none" stroke="#c45c2a" strokeWidth="1.2" />
      <path d="M318 210c2 18 4 36 2 52" fill="none" stroke="#e8eef7" strokeWidth="1.5" opacity="0.35" strokeDasharray="3 4" />
      <circle cx="330" cy="148" r="10" fill="#c9a07a" />
      <rect x="320" y="156" width="20" height="28" rx="5" fill="#1a3a5c" />
      <path d="M340 168c14 4 22-2 26-12" fill="none" stroke="#e8eef7" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
