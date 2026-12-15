export const ADMIN_APK_UPDATE_PHONE = '11953292570';

export function normalizePhone(raw: string | undefined | null): string {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';

  // Remove international dialing prefix 00 if present
  if (digits.length >= 14 && digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Remove international DDI +55 when present in Brazilian phone formats
  if (digits.length >= 12 && digits.startsWith('55')) {
    digits = digits.slice(2);
  }

  // Remove Brazilian carrier selection code (e.g. 015 11 999999999 or 021 11 99999999)
  if ((digits.length === 13 || digits.length === 14) && digits.startsWith('0')) {
    digits = digits.slice(3);
  }

  // Remove single trunk 0 (e.g. 011999999999)
  if (digits.length >= 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  if (digits.length >= 12 && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  return digits;
}

export function phonesMatch(a: string | undefined | null, b: string | undefined | null): boolean {
  const na = normalizePhone(a);
  const nb = normalizePhone(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  // Match Brazilian 11-digit mobile (DD + 9 + 8 digits) with legacy 10-digit format (DD + 8 digits)
  if (na.length === 11 && nb.length === 10 && na.slice(0, 2) === nb.slice(0, 2) && na[2] === '9') {
    return na.slice(3) === nb.slice(2);
  }
  if (nb.length === 11 && na.length === 10 && nb.slice(0, 2) === na.slice(0, 2) && nb[2] === '9') {
    return nb.slice(3) === na.slice(2);
  }
  return false;
}

export function isApkUpdateAdmin(phone: string | undefined | null): boolean {
  return phonesMatch(phone, ADMIN_APK_UPDATE_PHONE);
}
