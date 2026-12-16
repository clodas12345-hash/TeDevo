import { useState, useMemo, useEffect } from 'react';
import { User } from '../types';
import { tedevoClient } from '../services/tedevoClient';
import { phonesMatch, normalizePhone } from '../utils/phone';
import { getLocalTodayIso, diffDaysIso } from '../utils/date';
import {
  formatBrl,
  formatCurrencyInput,
  numberToCurrencyInput,
  parseCurrencyInput
} from '../utils/currency';
import { UserAvatar } from './UserAvatar';
import { X, DollarSign, Calendar, Users, Phone, FileText, CheckCircle2 } from 'lucide-react';

interface AddDebtModalProps {
  currentUser: User;
  users: User[];
  onClose: () => void;
  onSuccess: () => void;
  initialValues?: { description?: string; amount?: number; category?: string; targetPhone?: string };
}

export function AddDebtModal({ currentUser, users, onClose, onSuccess, initialValues }: AddDebtModalProps) {
  const todayIso = useMemo(() => getLocalTodayIso(), []);

  const [description, setDescription] = useState(initialValues?.description || '');
  const [amount, setAmount] = useState(() => numberToCurrencyInput(initialValues?.amount));
  const [category, setCategory] = useState(initialValues?.category || 'Geral');

  // By default, I am creditor (I paid or someone owes me), or I am debtor (I owe someone).
  const [role, setRole] = useState<'i_am_creditor' | 'i_am_debtor'>('i_am_creditor');

  // Other person's phone
  const [otherPhone, setOtherPhone] = useState('');
  const [selectedContactPhone, setSelectedContactPhone] = useState(initialValues?.targetPhone || '');

  // Data sempre inicia em branco
  const [dueDate, setDueDate] = useState('');

  // Parcelas inline no fluxo normal (1 = à vista, 2..48 = parcelado)
  const [installmentsCount, setInstallmentsCount] = useState<string>('1');
  const [installmentFrequency, setInstallmentFrequency] = useState<'monthly' | 'biweekly'>('monthly');

  // Divisão multi-pessoas
  const [isSplit, setIsSplit] = useState(false);
  const [splitPhones, setSplitPhones] = useState<string[]>([normalizePhone(currentUser.phone) || currentUser.phone]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cloudFoundUser, setCloudFoundUser] = useState<User | null>(null);

  const typedCleanPhone = normalizePhone(otherPhone);

  useEffect(() => {
    if (selectedContactPhone || typedCleanPhone.length < 8) {
      setCloudFoundUser(null);
      return;
    }

    const localMatch = users.find(u => phonesMatch(u.phone, typedCleanPhone));
    if (localMatch) {
      setCloudFoundUser(localMatch);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      tedevoClient
        .lookupUserByPhone(typedCleanPhone)
        .then(user => {
          if (!cancelled) {
            setCloudFoundUser(user);
          }
        })
        .catch(() => {
          if (!cancelled) setCloudFoundUser(null);
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [typedCleanPhone, selectedContactPhone, users]);

  const targetPhone = normalizePhone(selectedContactPhone || cloudFoundUser?.phone || otherPhone);
  const numAmount = parseCurrencyInput(amount);
  const parsedInstallments = Math.min(Math.max(1, parseInt(installmentsCount, 10) || 1), 48);
  const isInstallment = parsedInstallments > 1;

  const installmentAmountPreview =
    isInstallment && numAmount > 0 ? formatBrl(numAmount / parsedInstallments) : '0,00';

  const effectiveSplitParticipants = Array.from(
    new Set(
      [
        normalizePhone(currentUser.phone),
        targetPhone,
        ...splitPhones.map(p => normalizePhone(p))
      ].filter(Boolean)
    )
  );
  const perSplitPersonPreview =
    isSplit && effectiveSplitParticipants.length > 1 && numAmount > 0
      ? formatBrl(numAmount / effectiveSplitParticipants.length)
      : '0,00';

  const isPastDate = Boolean(dueDate) && dueDate < todayIso;
  const overdueDays = isPastDate ? diffDaysIso(dueDate, todayIso) : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      setError('Informe a descrição da dívida/conta.');
      return;
    }
    if (isNaN(numAmount) || numAmount <= 0) {
      setError('Informe um valor válido.');
      return;
    }
    if (!targetPhone || targetPhone.length < 8) {
      setError('Informe o número de telefone com DDD da outra pessoa.');
      return;
    }
    if (isInstallment && !dueDate) {
      setError('Informe a data da 1ª parcela.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const myPhone = normalizePhone(currentUser.phone) || currentUser.phone;
      const creditorPhone = role === 'i_am_creditor' ? myPhone : targetPhone;
      const debtorPhone = role === 'i_am_creditor' ? targetPhone : myPhone;

      await tedevoClient.addDebt({
        creatorPhone: myPhone,
        creditorPhone,
        debtorPhone,
        amount: numAmount,
        description,
        category,
        dueDate: dueDate || undefined,
        originDate: isPastDate ? dueDate : undefined,
        sharedPhones: isSplit ? effectiveSplitParticipants : [],
        isInstallment,
        installmentsCount: parsedInstallments,
        installmentFrequency,
        isRetroactive: isPastDate,
        sendRetroactiveChargeNow: isPastDate && role === 'i_am_creditor'
      });

      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Erro ao registrar.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectContact = (phone: string) => {
    const clean = normalizePhone(phone) || phone;
    setSelectedContactPhone(clean);
    setOtherPhone('');
    if (!splitPhones.some(p => phonesMatch(p, clean))) {
      setSplitPhones(prev => [...prev, clean]);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm">
      <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto overscroll-contain bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-800 p-5 sm:p-8 relative">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 mb-6">
          <div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white">
              Nova Dívida / Conta
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Informe os dados da conta com base no número do celular.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Role selector */}
          <div className="grid grid-cols-2 gap-3 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
            <button
              type="button"
              onClick={() => setRole('i_am_creditor')}
              className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition-all ${
                role === 'i_am_creditor'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Outra pessoa me deve
            </button>
            <button
              type="button"
              onClick={() => setRole('i_am_debtor')}
              className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition-all ${
                role === 'i_am_debtor'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Eu devo para outra pessoa
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Descrição do que aconteceu (Ex: Mercado, Jantar, Aluguel...)
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                <FileText className="w-4 h-4" />
              </span>
              <input
                type="text"
                placeholder="Ex: Mercado do fim de semana"
                value={description}
                onChange={e => setDescription(e.target.value)}
                className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Valor (R$)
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
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 tabular-nums font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Categoria
              </label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="Serviços">Serviços</option>
                <option value="Alimentação">Alimentação</option>
                <option value="Transporte">Transporte</option>
                <option value="Moradia">Moradia</option>
                <option value="Geral">Outros / Geral</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {role === 'i_am_creditor' ? 'Quem deve para você?' : 'A quem você deve?'} (Selecione ou digite o telefone)
            </label>
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-2">
                {users.filter(u => !phonesMatch(u.phone, currentUser.phone)).map(u => (
                  <button
                    key={u.id || u.phone}
                    type="button"
                    onClick={() => handleSelectContact(u.phone)}
                    className={`p-2 rounded-xl border text-left text-xs font-medium flex items-center gap-1.5 transition-all ${
                      phonesMatch(selectedContactPhone, u.phone)
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span>{u.avatar || '👤'}</span>
                    <div className="truncate">
                      <div className="font-bold">{u.name}</div>
                    </div>
                  </button>
                ))}
              </div>

              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                  <Phone className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  placeholder="Ou digite o celular com DDD (Ex: 11988882222)"
                  value={otherPhone}
                  onChange={e => {
                    setOtherPhone(e.target.value);
                    setSelectedContactPhone('');
                  }}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              {otherPhone.trim().length > 0 && normalizePhone(otherPhone).length > 0 && normalizePhone(otherPhone).length < 8 && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  Inclua o DDD (ex: 11 + número) para sincronizar corretamente com o aparelho da outra pessoa.
                </p>
              )}
              {cloudFoundUser && !selectedContactPhone && (
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <UserAvatar
                      avatar={cloudFoundUser.avatar}
                      name={cloudFoundUser.name}
                      className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-700 shrink-0"
                      textClassName="text-base"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1 truncate">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="truncate">{cloudFoundUser.name} encontrada(o) na nuvem</span>
                      </div>
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-mono truncate">
                        Vinculada automaticamente pelo número {cloudFoundUser.phone}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectContact(cloudFoundUser.phone)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold shrink-0"
                  >
                    Selecionar
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Data (sempre em branco) + Parcelas inline no fluxo normal */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {isInstallment ? 'Data (1ª Parcela)' : 'Data / Vencimento'}
                </label>
                {overdueDays > 0 && (
                  <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                    Vencida há {overdueDays}d
                  </span>
                )}
              </div>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                  <Calendar className="w-4 h-4" />
                </span>
                <input
                  type="date"
                  value={dueDate}
                  onChange={e => setDueDate(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Parcelas (1 = à vista)
              </label>
              <input
                type="number"
                min={1}
                max={48}
                value={installmentsCount}
                onChange={e => setInstallmentsCount(e.target.value)}
                onBlur={() => setInstallmentsCount(String(parsedInstallments))}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 tabular-nums font-bold"
              />
            </div>
          </div>

          {isInstallment && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Intervalo das Parcelas
                </label>
                <select
                  value={installmentFrequency}
                  onChange={e => setInstallmentFrequency(e.target.value as 'monthly' | 'biweekly')}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                >
                  <option value="monthly">Mensal</option>
                  <option value="biweekly">Quinzenal (15 dias)</option>
                </select>
              </div>
              {numAmount > 0 && (
                <div className="text-left sm:text-right text-xs text-emerald-800 dark:text-emerald-300">
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Resumo:
                  </span>
                  <strong className="font-black tabular-nums">
                    {parsedInstallments}x de R$ {installmentAmountPreview}
                  </strong>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Total: R$ {formatBrl(numAmount)}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Multi-person split option */}
          <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-600" />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Dividir entre 3 ou 4 pessoas?
                </span>
              </div>
              <input
                type="checkbox"
                checked={isSplit}
                onChange={e => setIsSplit(e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
              />
            </div>
            {isSplit && (
              <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2.5">
                <p className="text-[11px] text-slate-500">
                  O valor total será dividido igualmente entre os participantes selecionados e cada devedor receberá sua parte:
                </p>
                <div className="flex flex-wrap gap-2">
                  {users.map(u => {
                    const normalized = normalizePhone(u.phone) || u.phone;
                    const checked = effectiveSplitParticipants.some(p => phonesMatch(p, u.phone));
                    const isForced =
                      phonesMatch(u.phone, currentUser.phone) ||
                      (Boolean(targetPhone) && phonesMatch(u.phone, targetPhone));
                    return (
                      <label key={u.phone} className="flex items-center gap-1.5 text-xs bg-white dark:bg-slate-800 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isForced}
                          onChange={e => {
                            if (e.target.checked) {
                              setSplitPhones([...splitPhones, normalized]);
                            } else {
                              setSplitPhones(splitPhones.filter(p => !phonesMatch(p, u.phone)));
                            }
                          }}
                          className="rounded text-emerald-600"
                        />
                        <span>{u.name}</span>
                      </label>
                    );
                  })}
                </div>
                {numAmount > 0 && effectiveSplitParticipants.length > 1 && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-800 dark:text-emerald-200 font-semibold">
                    Divisão: R$ {formatBrl(numAmount)} ÷ {effectiveSplitParticipants.length} pessoas = <strong>R$ {perSplitPersonPreview}</strong> para cada participante.
                  </div>
                )}
              </div>
            )}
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
              className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-lg shadow-emerald-600/20 active:scale-95 transition-all"
            >
              {loading ? 'Salvando...' : 'Salvar & Notificar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
