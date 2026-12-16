import { useState, useMemo } from 'react';
import { User, RecurringItem, Debt } from '../types';
import { phonesMatch } from '../utils/phone';
import {
  getLocalTodayIso,
  addDaysIso,
  diffDaysIso,
  formatDateBr,
  buildRetroactivePeriodDates
} from '../utils/date';
import {
  formatBrl,
  formatCurrencyInput,
  parseCurrencyInput
} from '../utils/currency';
import { Calendar as CalendarIcon, Plus, Clock, CreditCard, X } from 'lucide-react';

interface RecurringPayload {
  title: string;
  amount: number;
  frequencyDays: number;
  description: string;
  targetPhone: string;
  isInstallment?: boolean;
  installmentsCount?: number;
  amountMode?: 'total' | 'per_installment';
  firstDueDate?: string;
  role?: 'i_am_debtor' | 'i_am_creditor';
  generateRetroactive?: boolean;
  sendRetroactiveChargeNow?: boolean;
}

interface CalendarViewProps {
  currentUser: User;
  users: User[];
  recurring: RecurringItem[];
  debts?: Debt[];
  onAddRecurring: (item: RecurringPayload) => void;
}

export function CalendarView({ currentUser, users, recurring, debts = [], onAddRecurring }: CalendarViewProps) {
  const defaultOtherPhone = users.find(u => !phonesMatch(u.phone, currentUser.phone))?.phone || currentUser.phone;
  const todayIso = useMemo(() => getLocalTodayIso(), []);

  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [frequencyDays, setFrequencyDays] = useState('30');
  const [targetPhone, setTargetPhone] = useState(defaultOtherPhone);
  const [description, setDescription] = useState('');

  const [isInstallment, setIsInstallment] = useState(false);
  const [installmentsCount, setInstallmentsCount] = useState<string>('3');
  const [amountMode, setAmountMode] = useState<'per_installment' | 'total'>('total');
  const [role, setRole] = useState<'i_am_debtor' | 'i_am_creditor'>('i_am_debtor');
  // Data sempre inicia em branco
  const [firstDueDate, setFirstDueDate] = useState('');
  const [error, setError] = useState('');

  const getUserName = (phone: string) => {
    const u = users.find(user => phonesMatch(user.phone, phone));
    return u ? u.name : phone;
  };

  const numAmount = parseCurrencyInput(amount);
  const safeFreq = Math.max(1, Number(frequencyDays) || 30);
  const safeCount = Math.min(Math.max(2, parseInt(installmentsCount, 10) || 2), 48);
  const perInstallmentPreview =
    amountMode === 'total' ? numAmount / safeCount : numAmount;
  const totalInstallmentPreview =
    amountMode === 'total' ? numAmount : numAmount * safeCount;

  const isPastOrTodayStart = Boolean(firstDueDate) && firstDueDate <= todayIso;

  const retroRecurringPreview = useMemo(() => {
    if (isInstallment || !isPastOrTodayStart) return null;
    return buildRetroactivePeriodDates(
      firstDueDate,
      todayIso,
      safeFreq === 30 ? 'monthly' : safeFreq,
      60
    );
  }, [isInstallment, isPastOrTodayStart, firstDueDate, todayIso, safeFreq]);

  const openModal = () => {
    if (!targetPhone && defaultOtherPhone) {
      setTargetPhone(defaultOtherPhone);
    }
    setError('');
    setShowAdd(true);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Informe o título do compromisso.');
      return;
    }
    if (numAmount <= 0) {
      setError('Informe um valor válido.');
      return;
    }
    if (isInstallment && !firstDueDate) {
      setError('Informe a data do 1º vencimento.');
      return;
    }

    const effectiveFirstDueDate = firstDueDate || addDaysIso(todayIso, safeFreq);
    const shouldGenRetro = !isInstallment && isPastOrTodayStart;

    onAddRecurring({
      title: title.trim(),
      amount: numAmount,
      frequencyDays: safeFreq,
      description: description.trim(),
      targetPhone: targetPhone || defaultOtherPhone || currentUser.phone,
      isInstallment,
      installmentsCount: isInstallment ? safeCount : undefined,
      amountMode: isInstallment ? amountMode : undefined,
      firstDueDate: effectiveFirstDueDate,
      role,
      generateRetroactive: shouldGenRetro,
      sendRetroactiveChargeNow: isPastOrTodayStart && role === 'i_am_creditor'
    });
    setTitle('');
    setAmount('');
    setDescription('');
    setFirstDueDate('');
    setError('');
    setShowAdd(false);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <CalendarIcon className="w-6 h-6 text-emerald-600" />
            <span>Calendário & Compromissos Recorrentes</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Programe compromissos automáticos periódicos e acompanhe vencimentos e parcelas.
          </p>
        </div>
        <button
          type="button"
          onClick={openModal}
          className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs sm:text-sm shadow-lg shadow-emerald-600/20 flex items-center gap-2 transition-all active:scale-95"
        >
          <Plus className="w-4 h-4" />
          <span>Nova Recorrência / Lembrete</span>
        </button>
      </div>

      {/* Recurring List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {recurring.map(item => {
          const targetName = getUserName(item.targetPhone);

          return (
            <div
              key={item.id}
              className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm relative"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 rounded-xl flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        {item.title}
                      </h4>
                      {item.isInstallment && item.totalInstallments && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          Parcelado {item.totalInstallments}x
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Frequência: a cada {item.frequencyDays} dias · Participante: {targetName}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                    R$ {formatBrl(item.amount)}
                    {item.isInstallment && (
                      <span className="text-[11px] font-semibold text-slate-400"> /parcela</span>
                    )}
                  </div>
                  {item.isInstallment && item.installmentTotalAmount && (
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      Total: R$ {formatBrl(item.installmentTotalAmount)}
                    </div>
                  )}
                  <span className="inline-block mt-0.5 text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 px-2 py-0.5 rounded-full font-bold">
                    Próximo: {formatDateBr(item.nextDueDate)}
                  </span>
                </div>
              </div>

              {item.description && (
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                  {item.description}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Installment Schedule & Upcoming Due Dates */}
      <div className="space-y-4 pt-4">
        <div className="flex items-center gap-2">
          <CreditCard className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">
            Cronograma de Parcelas & Vencimentos
          </h3>
        </div>

        {debts.filter(d => (phonesMatch(d.debtorPhone, currentUser.phone) || phonesMatch(d.creditorPhone, currentUser.phone)) && d.dueDate && d.status !== 'settled' && d.status !== 'rejected').length === 0 ? (
          <div className="p-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
            Nenhuma parcela ou conta pendente com vencimento agendado.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {debts
              .filter(d => (phonesMatch(d.debtorPhone, currentUser.phone) || phonesMatch(d.creditorPhone, currentUser.phone)) && d.dueDate && d.status !== 'settled' && d.status !== 'rejected')
              .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''))
              .map(debt => {
                const isIOwe = phonesMatch(debt.debtorPhone, currentUser.phone);
                const otherPhone = isIOwe ? debt.creditorPhone : debt.debtorPhone;
                const otherName = getUserName(otherPhone);
                const overdueDays = debt.dueDate && debt.dueDate < todayIso ? diffDaysIso(debt.dueDate, todayIso) : 0;

                return (
                  <div
                    key={debt.id}
                    className={`p-4 bg-white dark:bg-slate-900 rounded-2xl border shadow-xs flex items-center justify-between gap-3 ${
                      overdueDays > 0
                        ? 'border-amber-300 dark:border-amber-800/80'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {debt.description}
                        </span>
                        {debt.installmentNumber && debt.totalInstallments && (
                          <span className="px-1.5 py-0.2 text-[9px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 rounded border border-indigo-200 dark:border-indigo-800">
                            {debt.installmentNumber}/{debt.totalInstallments}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {isIOwe ? `Pagar para ${otherName}` : `Receber de ${otherName}`}
                      </p>
                      <div className="flex items-center gap-2 flex-wrap mt-1">
                        <span className="text-[10px] text-slate-400 font-mono">
                          📅 {formatDateBr(debt.dueDate)}
                        </span>
                        {overdueDays > 0 && (
                          <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300">
                            Vencida há {overdueDays}d
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className={`text-sm font-black tabular-nums ${isIOwe ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        R$ {formatBrl(debt.amount)}
                      </div>
                      <span className={`text-[10px] font-bold ${isIOwe ? 'text-red-500' : 'text-emerald-600'}`}>
                        {isIOwe ? 'A Pagar' : 'A Receber'}
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </div>

      {/* Add Recurring Modal */}
      {showAdd && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={() => setShowAdd(false)}
        >
          <div
            className="w-full max-w-md max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-800 overflow-hidden relative"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-5 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                Nova Recorrência
              </h3>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                aria-label="Fechar"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="flex-1 overflow-y-auto p-5 space-y-4 overscroll-contain">
              {/* Modo: Recorrência Contínua vs Parcelado */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
                <button
                  type="button"
                  onClick={() => setIsInstallment(false)}
                  className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    !isInstallment
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Recorrente</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsInstallment(true)}
                  className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    isInstallment
                      ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Parcelado</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Título do Compromisso
                </label>
                <input
                  type="text"
                  placeholder="Ex: Aluguel, Academia, Serviços..."
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                />
              </div>

              {/* Participante */}
              {users.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Participante
                  </label>
                  <select
                    value={targetPhone || defaultOtherPhone}
                    onChange={e => setTargetPhone(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                  >
                    {users.map(u => (
                      <option key={u.phone} value={u.phone}>
                        {u.name} ({u.phone})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setRole('i_am_debtor')}
                  className={`py-2 px-2.5 rounded-xl text-[11px] font-semibold border transition-colors ${
                    role === 'i_am_debtor'
                      ? 'bg-white dark:bg-slate-700 border-red-300 dark:border-red-700 text-red-600 dark:text-red-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Eu vou pagar
                </button>
                <button
                  type="button"
                  onClick={() => setRole('i_am_creditor')}
                  className={`py-2 px-2.5 rounded-xl text-[11px] font-semibold border transition-colors ${
                    role === 'i_am_creditor'
                      ? 'bg-white dark:bg-slate-700 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Eu vou receber
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isInstallment
                      ? amountMode === 'total'
                        ? 'Valor Total (R$)'
                        : 'Valor da Parcela (R$)'
                      : 'Valor (R$)'}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="0,00"
                    value={amount}
                    onChange={e => setAmount(formatCurrencyInput(e.target.value))}
                    className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white tabular-nums font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Frequência (Dias)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={frequencyDays}
                    onChange={e => setFrequencyDays(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white tabular-nums"
                  />
                </div>
              </div>

              {/* Data sempre inicia em branco */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {isInstallment ? 'Data do 1º Vencimento' : 'Data de Início / Vencimento'}
                  </label>
                  {!isInstallment && isPastOrTodayStart && retroRecurringPreview && retroRecurringPreview.dates.length > 0 && (
                    <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                      {retroRecurringPreview.dates.length} cobrança(s) até hoje
                    </span>
                  )}
                </div>
                <input
                  type="date"
                  value={firstDueDate}
                  onChange={e => setFirstDueDate(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                />
              </div>

              {/* Opções de Parcelamento limpas no fluxo normal */}
              {isInstallment && (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Parcelas (2 a 48)
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={48}
                        value={installmentsCount}
                        onChange={e => setInstallmentsCount(e.target.value)}
                        onBlur={() => setInstallmentsCount(String(safeCount))}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white tabular-nums font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Regra do Valor
                      </label>
                      <select
                        value={amountMode}
                        onChange={e => setAmountMode(e.target.value as 'total' | 'per_installment')}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                      >
                        <option value="total">Dividir total em {safeCount}x</option>
                        <option value="per_installment">Valor por parcela</option>
                      </select>
                    </div>
                  </div>

                  {numAmount > 0 && (
                    <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs flex items-center justify-between text-emerald-900 dark:text-emerald-200">
                      <div>
                        <span className="block text-[11px] text-emerald-700 dark:text-emerald-400">
                          Resumo:
                        </span>
                        <strong className="text-sm font-black tabular-nums">
                          {safeCount}x de R$ {formatBrl(perInstallmentPreview)}
                        </strong>
                      </div>
                      <div className="text-right text-[11px] text-emerald-700 dark:text-emerald-400 tabular-nums">
                        <span>Total: R$ {formatBrl(totalInstallmentPreview)}</span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Descrição / Regra
                </label>
                <textarea
                  rows={2}
                  placeholder="Ex: Pagamento combinado todo mês..."
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                />
              </div>

              {error && (
                <div className="p-3 bg-rose-50 text-rose-600 text-xs rounded-xl border border-rose-200">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-md transition-colors"
                >
                  {isInstallment ? `Salvar Parcelado (${safeCount}x)` : 'Salvar Recorrência'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
