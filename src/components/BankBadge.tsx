import { getBankVisual } from '../lib/bankMeta';

export function BankBadge({
  bank,
  size = 'sm',
  showFullLabel = false,
}: {
  bank?: string | null;
  size?: 'xs' | 'sm' | 'md';
  showFullLabel?: boolean;
}) {
  const visual = getBankVisual(bank);
  if (!visual) return null;

  if (size === 'xs') {
    return (
      <span
        className="inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-tight"
        style={{ backgroundColor: visual.bg, color: visual.textColor }}
      >
        {showFullLabel ? visual.label : visual.short}
      </span>
    );
  }

  if (size === 'md') {
    return (
      <span
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold"
        style={{ backgroundColor: visual.bg, color: visual.textColor }}
      >
        <span
          className="h-2 w-2 rounded-full"
          style={{ backgroundColor: visual.color }}
        />
        {visual.label}
      </span>
    );
  }

  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold"
      style={{ backgroundColor: visual.bg, color: visual.textColor }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: visual.color }} />
      {showFullLabel ? visual.label : visual.short}
    </span>
  );
}

/**
 * Compact overlapping Thai bank circle avatars (K+, SCB, KTB, ttb) for visual recognition.
 */
export function BankLogoStack() {
  const banks = [
    { short: 'K+', bg: '#138F2D' },
    { short: 'SCB', bg: '#4E2A84' },
    { short: 'KTB', bg: '#009ADE' },
    { short: 'ttb', bg: '#0050F0' },
  ];
  return (
    <div className="flex shrink-0 items-center gap-1">
      {banks.map((b) => (
        <span
          key={b.short}
          className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[9px] font-bold tracking-tight text-white shadow-2xs"
          style={{ backgroundColor: b.bg }}
        >
          {b.short}
        </span>
      ))}
    </div>
  );
}
