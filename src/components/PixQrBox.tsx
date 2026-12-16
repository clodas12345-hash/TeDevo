import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, Copy, Check } from 'lucide-react';
import { buildPixBrCode, formatPixKeyForBrCode } from '../utils/pix';
import { formatBrl } from '../utils/currency';
import { copyToClipboard } from './UserAvatar';

interface PixQrBoxProps {
  recipientName: string;
  pixKey?: string;
  recipientPhone: string;
  amount?: number;
  txid?: string;
  compact?: boolean;
}

export function PixQrBox({
  recipientName,
  pixKey,
  recipientPhone,
  amount,
  txid = 'TEDEVO',
  compact = false
}: PixQrBoxProps) {
  const isPhoneFallback = !pixKey || !pixKey.trim();
  const rawKey = (pixKey && pixKey.trim()) || recipientPhone || '';
  const displayKey = isPhoneFallback ? recipientPhone : rawKey;
  const normalizedKey = formatPixKeyForBrCode(rawKey, isPhoneFallback);
  const brCode = buildPixBrCode({
    pixKey: rawKey,
    recipientName,
    amount,
    txid,
    isPhoneFallback
  });

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);

  useEffect(() => {
    let active = true;
    if (!brCode) {
      setQrDataUrl('');
      return;
    }

    QRCode.toDataURL(brCode, {
      width: compact ? 180 : 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff'
      }
    })
      .then(url => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [brCode, compact]);

  if (!rawKey || !brCode) {
    return null;
  }

  const handleCopyCode = async () => {
    const ok = await copyToClipboard(brCode);
    if (ok) {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2200);
    }
  };

  const handleCopyKey = async () => {
    const ok = await copyToClipboard(displayKey);
    if (ok) {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2200);
    }
  };

  return (
    <div className="rounded-2xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/70 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-teal-800 dark:text-teal-300">
          <QrCode className="w-4 h-4 shrink-0" />
          <span>QR Code Pix</span>
        </div>
        <span className="text-[11px] font-bold text-teal-700 dark:text-teal-300 tabular-nums">
          {amount && amount > 0 ? `R$ ${formatBrl(amount)}` : 'Valor livre no banco'}
        </span>
      </div>

      <div className="flex flex-col items-center justify-center">
        <div className="bg-white p-2.5 rounded-2xl border border-slate-200 shadow-sm">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR Code Pix de ${recipientName}`}
              className={compact ? 'w-36 h-36 object-contain' : 'w-48 h-48 object-contain'}
            />
          ) : (
            <div className={`${compact ? 'w-36 h-36' : 'w-48 h-48'} flex items-center justify-center text-xs text-slate-400`}>
              Gerando QR...
            </div>
          )}
        </div>
        <p className="text-[11px] text-slate-600 dark:text-slate-300 text-center mt-2">
          Aponte a câmera do app do seu banco ou use o Copia e Cola.
        </p>
      </div>

      <div className="bg-white/90 dark:bg-slate-900/70 rounded-xl p-2.5 border border-teal-100 dark:border-slate-700/80 space-y-1">
        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
          <span>{isPhoneFallback ? 'Chave sugerida (Telefone)' : 'Chave Pix cadastrada'}</span>
          <span className="font-mono truncate max-w-[160px] text-slate-700 dark:text-slate-200 font-semibold">
            {normalizedKey || displayKey}
          </span>
        </div>
        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate select-all">
          {brCode}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleCopyCode}
          className={`min-h-[38px] px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
            copiedCode
              ? 'bg-emerald-600 text-white'
              : 'bg-teal-600 hover:bg-teal-700 text-white shadow-sm'
          }`}
        >
          {copiedCode ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
          <span className="truncate">{copiedCode ? 'Copia e Cola OK!' : 'Copia e Cola'}</span>
        </button>

        <button
          type="button"
          onClick={handleCopyKey}
          className={`min-h-[38px] px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-all ${
            copiedKey
              ? 'bg-emerald-600 text-white border-emerald-600'
              : 'bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700'
          }`}
        >
          {copiedKey ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
          <span className="truncate">{copiedKey ? 'Chave Copiada!' : 'Copiar Chave'}</span>
        </button>
      </div>
    </div>
  );
}
