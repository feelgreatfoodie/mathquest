/** Max the super pup, from the approved comic mockups. Original art. Asleep: eyes shut, no tongue. */
export function Max({ asleep = false, className }: { asleep?: boolean; className?: string }) {
  const line = { stroke: '#111', strokeWidth: 4, strokeLinejoin: 'round' } as const;
  return (
    <svg className={className} viewBox="0 0 200 230" role="img" aria-label={asleep ? 'Max the super pup, asleep' : 'Max the super pup'} data-asleep={asleep}>
      <path d="M60 120 L20 220 L180 220 L140 120 Z" fill="#2BA84A" {...line} />
      <ellipse cx="100" cy="170" rx="44" ry="50" fill="#B5793F" {...line} />
      <ellipse cx="100" cy="180" rx="24" ry="30" fill="#F1D9B5" {...line} strokeWidth="3" />
      <path d="M48 52 C30 60 26 100 44 116 C54 104 58 80 62 64 Z" fill="#7A4A22" {...line} />
      <path d="M152 52 C170 60 174 100 156 116 C146 104 142 80 138 64 Z" fill="#7A4A22" {...line} />
      <circle cx="100" cy="82" r="50" fill="#B5793F" {...line} />
      <ellipse cx="100" cy="104" rx="30" ry="22" fill="#F1D9B5" {...line} strokeWidth="3" />
      <rect x="52" y="48" width="96" height="14" rx="7" fill="#2BA84A" {...line} strokeWidth="3" />
      <circle cx="80" cy="55" r="13" fill="#BDEBFA" {...line} />
      <circle cx="120" cy="55" r="13" fill="#BDEBFA" {...line} />
      {asleep ? (
        <path d="M70 80 Q80 88 90 80 M110 80 Q120 88 130 80" fill="none" stroke="#111" strokeWidth="4" strokeLinecap="round" />
      ) : (
        <>
          <circle cx="82" cy="80" r="6" fill="#111" />
          <circle cx="118" cy="80" r="6" fill="#111" />
        </>
      )}
      <ellipse cx="100" cy="96" rx="9" ry="7" fill="#111" />
      <path d="M88 110 Q100 122 112 110" fill="none" stroke="#111" strokeWidth="3.5" strokeLinecap="round" />
      {asleep ? null : <path d="M100 116 Q100 132 108 130" fill="#E63946" stroke="#111" strokeWidth="2.5" />}
    </svg>
  );
}
