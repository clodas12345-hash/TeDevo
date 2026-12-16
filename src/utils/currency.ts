export function formatBrl(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? '-' : '';
  const fixed = Math.abs(safe).toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const withThousands = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${withThousands},${decPart}`;
}

export function formatMoneyBrl(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (safe < 0) {
    return `- R$ ${formatBrl(Math.abs(safe))}`;
  }
  return `R$ ${formatBrl(safe)}`;
}

export function formatCurrencyInput(rawValue: string): string {
  const digits = rawValue.replace(/\D/g, '');
  if (!digits) return '';
  // Cap at 12 digits (up to R$ 9.999.999.999,99) to preserve precision
  const trimmedDigits = digits.slice(0, 12);
  const cents = parseInt(trimmedDigits, 10);
  if (isNaN(cents)) return '';
  return formatBrl(cents / 100);
}

export function numberToCurrencyInput(value?: number | null): string {
  if (value === undefined || value === null || !Number.isFinite(value) || value <= 0) {
    return '';
  }
  return formatBrl(value);
}

export function parseCurrencyInput(maskedValue: string): number {
  if (!maskedValue) return 0;
  const cleaned = maskedValue.replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '');
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}
