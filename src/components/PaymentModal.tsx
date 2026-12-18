import { useState } from 'react';
import { User, Debt } from '../types';
import { copyToClipboard } from './UserAvatar';
import { PixQrBox } from './PixQrBox';
import { tedevoClient } from '../services/tedevoClient';
import { phonesMatch } from '../utils/phone';
import {
  formatBrl,
  formatCurrencyInput,
  numberToCurrencyInput,
  parseCurrencyInput
} from '../utils/currency';
import { X, DollarSign, FileText, CheckCircle2, Copy, Check, QrCode } from 'lucide-react';

interface PaymentModalProps {
  currentUser: User;
  users: User[];
  selectedDebt: Debt | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function PaymentModal({ currentUser, users, selectedDebt, onClose, onSuccess }: PaymentModalProps) {
  const isCreditor = Boolean(selectedDebt && phonesMatch(selectedDebt.creditorPhone, currentUser.phone));
  const otherUsers = users.filter(u => !phonesMatch(u.phone, currentUser.phone));
  const [debtId] = useState(selectedDebt ? selectedDebt.id : '');
  const [selectedReceiverPhone, setSelectedReceiverPhone] = useState(otherUsers[0]?.phone || '');
  const [amount, setAmount] = useState(() => numberToCurrencyInput(selectedDebt?.amount));
  const [note, setNote] = useState(
    selectedDebt
      ? isCreditor
        ? `Recebimento referente a: ${selectedDebt.description}`
        : `Pagamento referente a: ${selectedDebt.description}`
      : 'Pagamento parcial/total'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedPix, setCopiedPix] = useState(false);
  const [showQrCode, setShowQrCode] = useState(false);

  const getUser = (phone: string) => users.find(user => phonesMatch(user.phone, phone));
  const getUserName = (phone: string) => {
    const u = getUser(phone);
    return u ? u.name : phone;
  };

  const targetPhone = selectedDebt
    ? (phonesMatch(selectedDebt.creditorPhone, currentUser.phone)
        ? selectedDebt.debtorPhone
        : selectedDebt.creditorPhone)
    : selectedReceiverPhone;
  const creditorUser = selectedDebt
    ? getUser(selectedDebt.creditorPhone)
    : selectedReceiverPhone
      ? getUser(selectedReceiverPhone)
      : undefined;
  const pixTargetUser = selectedDebt ? getUser(selectedDebt.creditorPhone) : getUser(selectedReceiverPhone);
  const pixTargetPhone = selectedDebt ? selectedDebt.creditorPhone : targetPhone;
  const pixTargetName = pixTargetUser?.name || getUserName(pixTargetPhone);
  const pixToCopy = creditorUser?.pixKey || (selectedDebt ? selectedDebt.creditorPhone : selectedReceiverPhone);
  const parsedAmount = parseCurrencyInput(amount);
  const canShowPixQr = Boolean(
    pixToCopy && (!selectedDebt || phonesMatch(selectedDebt.debtorPhone, currentUser.phone))
  );

  const handleCopyPix = async () => {
    if (!pixToCopy) return;
    const ok = await copyToClipboard(pixToCopy);
    if (ok) {
      setCopiedPix(true);
      setTimeout(() => setCopiedPix(false), 2000);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = parseCurrencyInput(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setError('Informe um valor de pagamento válido.');
      return;
    }

    let payerPhone = currentUser.phone;
    let receiverPhone = '';
    let recordedByPhone: string | undefined = undefined;
    if (selectedDebt) {
      if (isCreditor) {
        payerPhone = selectedDebt.debtorPhone;
        receiverPhone = selectedDebt.creditorPhone;
        recordedByPhone = currentUser.phone;
      } else {
        payerPhone = currentUser.phone;
        receiverPhone = selectedDebt.creditorPhone;
      }
    } else {
      receiverPhone = selectedReceiverPhone || otherUsers[0]?.phone || '';
    }
    if (!receiverPhone || !payerPhone) {
      setError('Selecione a pessoa que vai receber este pagamento.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await tedevoClient.addPayment({
        debtId: debtId || undefined,
        payerPhone,
        receiverPhone,
        amount: numAmount,
        note,
        recordedByPhone
      });

      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Erro ao registrar pagamento.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm">
      <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-800 p-5 sm:p-8 relative">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 mb-6">
          <div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-teal-600" />
              <span>{isCreditor ? 'Registrar Recebimento' : 'Registrar Pagamento'}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isCreditor
                ? 'Dar baixa parcial ou total no valor recebido.'
                : 'Abatimento parcial ou quitação de débito.'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {selectedDebt && (
          <div className={`mb-4 p-3.5 rounded-2xl border-2 text-xs ${
            phonesMatch(selectedDebt.debtorPhone, currentUser.phone)
              ? 'border-red-500 bg-red-50/30 dark:bg-red-950/20'
              : 'border-emerald-500 bg-emerald-50/30 dark:bg-emerald-950/20'
          }`}>
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900 dark:text-white">
                {selectedDebt.description}
              </span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                phonesMatch(selectedDebt.debtorPhone, currentUser.phone)
                  ? 'bg-red-500 text-white'
                  : 'bg-emerald-600 text-white'
              }`}>
                {phonesMatch(selectedDebt.debtorPhone, currentUser.phone) ? '🔴 Você deve' : '🟢 A receber'}
              </span>
            </div>
            <div className="text-slate-600 dark:text-slate-300 mt-1.5">
              Saldo pendente atual: <strong className={phonesMatch(selectedDebt.debtorPhone, currentUser.phone) ? 'text-red-600 dark:text-red-400 font-bold' : 'text-emerald-600 dark:text-emerald-400 font-bold'}>R$ {formatBrl(selectedDebt.amount)}</strong>
            </div>
            <div className="text-slate-500 mt-0.5 text-[11px]">
              {isCreditor ? 'Devedor:' : 'Credor:'}{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                {getUserName(isCreditor ? selectedDebt.debtorPhone : selectedDebt.creditorPhone)}
              </strong>
            </div>

            {phonesMatch(selectedDebt.debtorPhone, currentUser.phone) && pixToCopy && (
              <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-700/70 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <QrCode className="w-3 h-3 text-teal-600" />
                      <span>{creditorUser?.pixKey ? 'Chave Pix para pagamento' : 'Pix sugerido (Telefone)'}</span>
                    </span>
                    <div className="text-xs font-mono font-bold text-slate-900 dark:text-white truncate mt-0.5">
                      {pixToCopy}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowQrCode(prev => !prev)}
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all ${
                        showQrCode
                          ? 'bg-teal-600 text-white'
                          : 'bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800'
                      }`}
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>{showQrCode ? 'Ocultar QR' : 'QR Code'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyPix}
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all ${
                        copiedPix
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white'
                      }`}
                    >
                      {copiedPix ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Copiado!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {showQrCode && (
                  <PixQrBox
                    recipientName={pixTargetName}
                    pixKey={creditorUser?.pixKey}
                    recipientPhone={pixTargetPhone}
                    amount={parsedAmount > 0 ? parsedAmount : selectedDebt.amount}
                    txid={selectedDebt.id}
                    compact
                  />
                )}
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!selectedDebt && (
            <div className="space-y-2.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Quem vai receber o pagamento?
                  </label>
                  {canShowPixQr && (
                    <button
                      type="button"
                      onClick={() => setShowQrCode(prev => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>{showQrCode ? 'Ocultar QR Pix' : 'Mostrar QR Code Pix'}</span>
                    </button>
                  )}
                </div>
                <select
                  value={selectedReceiverPhone}
                  onChange={e => setSelectedReceiverPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                >
                  {otherUsers.length === 0 ? (
                    <option value="">Cadastre uma pessoa em Pessoas primeiro</option>
                  ) : (
                    otherUsers.map(u => (
                      <option key={u.phone} value={u.phone}>
                        {u.name} ({u.phone})
                      </option>
                    ))
                  )}
                </select>
              </div>

              {showQrCode && canShowPixQr && (
                <PixQrBox
                  recipientName={pixTargetName}
                  pixKey={creditorUser?.pixKey}
                  recipientPhone={pixTargetPhone}
                  amount={parsedAmount > 0 ? parsedAmount : undefined}
                  txid="TEDEVO"
                  compact
                />
              )}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isCreditor ? 'Valor Recebido (R$)' : 'Valor Pago (R$)'}{' '}
              {selectedDebt && `(Máx: R$ ${formatBrl(selectedDebt.amount)})`}
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                <DollarSign className="w-4 h-4" />
              </span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="0,00"
                value={amount}
                onChange={e => setAmount(formatCurrencyInput(e.target.value))}
                className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 tabular-nums font-bold"
              />
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              Se for pagamento parcial, o restante continuará pendente automaticamente.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Observação / Descrição do Pagamento
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                <FileText className="w-4 h-4" />
              </span>
              <input
                type="text"
                placeholder="Ex: Pagamento via Pix"
                value={note}
                onChange={e => setNote(e.target.value)}
                className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 bg-rose-50 text-rose-600 text-xs rounded-xl border border-rose-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-6 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-lg shadow-teal-600/20 active:scale-95 transition-all"
            >
              {loading
                ? 'Salvando...'
                : isCreditor
                  ? 'Confirmar Recebimento'
                  : 'Confirmar Pagamento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
