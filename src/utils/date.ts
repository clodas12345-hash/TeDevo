export function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidIsoDate(value?: string): value is string {
  if (!value || typeof value !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function toUtcDate(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtcDate(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const dt = toUtcDate(isoDate);
  dt.setUTCDate(dt.getUTCDate() + days);
  return fromUtcDate(dt);
}

export function addMonthsIso(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const targetMonthIndex = m - 1 + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const maxDayInMonth = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, maxDayInMonth);
  return fromUtcDate(new Date(Date.UTC(targetYear, normalizedMonth, clampedDay)));
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso)) return 0;
  const ms = toUtcDate(toIso).getTime() - toUtcDate(fromIso).getTime();
  return Math.round(ms / 86400000);
}

export function formatDateBr(isoDate?: string): string {
  if (!isoDate) return '';
  const clean = isoDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return isoDate;
  const [y, m, d] = clean.split('-');
  return `${d}/${m}/${y}`;
}

export function formatMonthYearBr(isoDate: string): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const [y, m] = isoDate.split('-');
  return `${m}/${y}`;
}

export function buildRetroactivePeriodDates(
  startIso: string,
  endIso: string,
  frequency: 'monthly' | 'biweekly' | 'weekly' | number,
  maxCount: number = 60
): { dates: string[]; nextDateAfterEnd: string; truncated: boolean } {
  if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso) || startIso > endIso) {
    return { dates: [], nextDateAfterEnd: startIso, truncated: false };
  }

  const dates: string[] = [];
  let truncated = false;
  let step = 0;

  while (step < 500) {
    let current: string;
    if (frequency === 'monthly' || frequency === 30) {
      current = addMonthsIso(startIso, step);
    } else if (frequency === 'biweekly') {
      current = addDaysIso(startIso, step * 15);
    } else if (frequency === 'weekly') {
      current = addDaysIso(startIso, step * 7);
    } else {
      const days = Math.max(1, Number(frequency) || 30);
      current = addDaysIso(startIso, step * days);
    }

    if (current > endIso) {
      return { dates, nextDateAfterEnd: current, truncated };
    }

    if (dates.length >= maxCount) {
      truncated = true;
      return { dates, nextDateAfterEnd: current, truncated };
    }

    dates.push(current);
    step += 1;
  }

  return { dates, nextDateAfterEnd: endIso, truncated: true };
}
