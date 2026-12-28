const THAI_SHORT_MONTHS = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

const THAI_FULL_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

export function formatTHB(amount: number, opts?: { showSign?: boolean; compact?: boolean }): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : opts?.showSign && amount > 0 ? '+' : '';
  if (opts?.compact && abs >= 1000) {
    const val = abs >= 1_000_000 ? `${(abs / 1_000_000).toFixed(1)}M` : `${(abs / 1000).toFixed(1)}k`;
    return `${sign}฿${val}`;
  }
  const formatted = abs.toLocaleString('th-TH', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${sign}฿${formatted}`;
}

export function formatTHBExact(amount: number): string {
  return `฿${Math.abs(amount).toLocaleString('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getTodayBangkokISO(): string {
  const now = new Date();
  const bkk = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return bkk.toISOString().slice(0, 10);
}

export function getNowBangkokTime(): string {
  const now = new Date();
  const bkk = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return bkk.toISOString().slice(11, 16);
}

export function getCurrentBangkokMonth(): string {
  return getTodayBangkokISO().slice(0, 7);
}

export function shiftMonth(yyyyMm: string, delta: number): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatThaiMonthYear(yyyyMm: string): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  return `${THAI_FULL_MONTHS[m - 1]} ${y + 543}`;
}

export function formatThaiShortMonthYear(yyyyMm: string): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  return `${THAI_SHORT_MONTHS[m - 1]} ${String((y + 543) % 100).padStart(2, '0')}`;
}

export function formatThaiDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${d} ${THAI_SHORT_MONTHS[m - 1]} ${String((y + 543) % 100).padStart(2, '0')}`;
}

export function formatThaiDateGroup(isoDate: string): string {
  const today = getTodayBangkokISO();
  if (isoDate === today) return `วันนี้ · ${formatThaiDate(isoDate)}`;

  const yestDate = new Date(`${today}T00:00:00Z`);
  yestDate.setUTCDate(yestDate.getUTCDate() - 1);
  const yesterday = yestDate.toISOString().slice(0, 10);
  if (isoDate === yesterday) return `เมื่อวาน · ${formatThaiDate(isoDate)}`;

  return formatThaiDate(isoDate);
}
