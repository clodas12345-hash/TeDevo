function tlv(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

function stripAccentsAndClean(input: string, maxLen: number, fallback: string): string {
  const normalized = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  const sliced = normalized.slice(0, maxLen).trim();
  return sliced || fallback;
}

function isValidCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits)) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(digits[i]) * (10 - i);
  }
  let rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  if (rev !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * (11 - i);
  }
  rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  return rev === Number(digits[10]);
}

/**
 * Formats a Pix key to match the Banco Central BR Code specification:
 * - Phone fallback or unrecognized 10/11-digit phone -> +55XXXXXXXXXXX
 * - Valid 11-digit CPF -> XXXXXXXXXXX
 * - 14-digit CNPJ -> XXXXXXXXXXXXXX
 * - Email -> trimmed lowercase
 * - EVP / random key -> trimmed
 */
export function formatPixKeyForBrCode(rawKey: string, isPhoneFallback = false): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return '';

  if (isPhoneFallback) {
    const digits = trimmed.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
      return `+${digits}`;
    }
    return `+55${digits}`;
  }

  // Email
  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }

  // Random EVP key (UUID v4 or 32+ char alphanumeric with dashes)
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }

  // Explicit E.164 phone starting with +
  if (trimmed.startsWith('+')) {
    return `+${trimmed.slice(1).replace(/\D/g, '')}`;
  }

  // Numeric candidates (CPF, CNPJ, or Phone)
  const digits = trimmed.replace(/\D/g, '');
  if (digits && /^[\d.\-/()\s]+$/.test(trimmed)) {
    if (digits.length === 14) {
      return digits; // CNPJ
    }
    if (digits.length === 11) {
      // If user typed dots/dash like XXX.XXX.XXX-XX or passes CPF checksum, keep CPF; otherwise BR mobile phone
      if (trimmed.includes('.') || isValidCpf(digits)) {
        return digits;
      }
      return `+55${digits}`;
    }
    if (digits.length === 10) {
      return `+55${digits}`;
    }
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
      return `+${digits}`;
    }
    return digits;
  }

  return trimmed;
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface PixBrCodeParams {
  pixKey: string;
  recipientName: string;
  amount?: number;
  city?: string;
  txid?: string;
  isPhoneFallback?: boolean;
}

/**
 * Generates an EMV-compliant Brazilian Static Pix BR Code ("Pix Copia e Cola" / QR Code payload).
 */
export function buildPixBrCode({
  pixKey,
  recipientName,
  amount,
  city = 'SAO PAULO',
  txid = 'TEDEVO',
  isPhoneFallback = false
}: PixBrCodeParams): string {
  const formattedKey = formatPixKeyForBrCode(pixKey, isPhoneFallback);
  if (!formattedKey) return '';

  // Tag 26: Merchant Account Information (Pix GUI + Key)
  // Keep combined length safe inside EMV 99-char field limit
  const safeKey = formattedKey.slice(0, 77);
  const merchantAccountInfo = tlv('00', 'br.gov.bcb.pix') + tlv('01', safeKey);

  const safeName = stripAccentsAndClean(recipientName || 'TEDEVO', 25, 'TEDEVO');
  const safeCity = stripAccentsAndClean(city, 15, 'SAO PAULO');
  const cleanTxid = (txid || 'TEDEVO')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 25);
  const safeTxid = cleanTxid || '***';

  const validAmount = typeof amount === 'number' && Number.isFinite(amount) && amount > 0
    ? amount.toFixed(2)
    : null;

  let payload = '';
  payload += tlv('00', '01'); // Payload Format Indicator
  payload += tlv('26', merchantAccountInfo); // Pix Account Info
  payload += tlv('52', '0000'); // Merchant Category Code
  payload += tlv('53', '986'); // Currency: BRL (986)
  if (validAmount) {
    payload += tlv('54', validAmount); // Transaction Amount
  }
  payload += tlv('58', 'BR'); // Country Code
  payload += tlv('59', safeName); // Merchant Name
  payload += tlv('60', safeCity); // Merchant City
  payload += tlv('62', tlv('05', safeTxid)); // Additional Data Field (txid)
  payload += '6304'; // CRC16 header

  return payload + crc16Ccitt(payload);
}
