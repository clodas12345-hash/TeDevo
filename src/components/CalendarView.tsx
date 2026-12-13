import { useState } from 'react';
import { User, RecurringItem, Debt } from '../types';
import { Calendar as CalendarIcon, Plus, Sparkles, Clock, CreditCard, X } from 'lucide-react';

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
}

interface CalendarViewProps {
  currentUser: User;
  users: User[];
  recurring: RecurringItem[];
  debts?: Debt[];
  onAddRecurring: (item: RecurringPayload) => void;
}

export function CalendarView({ currentUser, users, recurring, debts = [], onAddRecurring }: CalendarViewProps) {
  const defaultOtherPhone = users.find(u => u.phone !== currentUser.phone)?.phone || currentUser.phone;

  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('Faxina Quinzenal');
  const [amount, setAmount] = useState('150');
  const [frequencyDays, setFrequencyDays] = useState('15');
  const [targetPhone, setTargetPhone] = useState(defaultOtherPhone);
  const [description, setDescription] = useState('Faxina regular no apartamento, pago com até 30 dias.');

  // Parcelado state inside Nova Recorrência
  const [isInstallment, setIsInstallment] = useState(false);
  const [installmentsCount, setInstallmentsCount] = useState<number>(3);
  const [amountMode, setAmountMode] = useState<'per_installment' | 'total'>('total');
  const [role, setRole] = useState<'i_am_debtor' | 'i_am_creditor'>('i_am_debtor');
  const [firstDueDate, setFirstDueDate] = useState(() =>
    new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0]
  );

  const getUserName = (phone: string) => {
    const u = users.find(user => user.phone === phone);
    return u ? u.name : phone;
  };

  const numAmount = Math.max(0, Number(amount) || 0);
  const safeCount = Math.min(Math.max(2, Number(installmentsCount) || 2), 48);
  const perInstallmentPreview =
    amountMode === 'total' ? numAmount / safeCount : numAmount;
  const totalInstallmentPreview =
    amountMode === 'total' ? numAmount : numAmount * safeCount;

  const openModal = () => {
    if (!targetPhone && defaultOtherPhone) {
      setTargetPhone(defaultOtherPhone);
    }
    setShowAdd(true);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || numAmount <= 0) return;
    onAddRecurring({
      title: title.trim(),
      amount: numAmount,
      frequencyDays: Math.max(1, Number(frequencyDays) || 15),
      description: description.trim(),
      targetPhone: targetPhone || defaultOtherPhone || currentUser.phone,
      isInstallment,
      installmentsCount: isInstallment ? safeCount : undefined,
      amountMode: isInstallment ? amountMode : undefined,
      firstDueDate: isInstallment ? firstDueDate : undefined,
      role: isInstallment ? role : undefined
    });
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
            Programe compromissos automáticos (como a faxina da diarista a cada 15 dias) e controle vencimentos.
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

      {/* Diarista Spotlight Card */}
      <div className="bg-gradient-to-r from-teal-900 via-emerald-900 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-6 -translate-y-6 w-48 h-48 bg-teal-500/10 rounded-full blur-2xl" />
        <div className="flex items-start gap-4 relative z-10">
          <div className="w-14 h-14 bg-white/10 backdrop-blur-md rounded-2xl flex items-center justify-center text-3xl shrink-0">
            🧹
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-teal-500/20 rounded-full text-xs font-medium text-teal-300 mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Regra Especial: Diarista</span>
            </div>
            <h3 className="text-xl font-bold">Faxina do Apartamento a cada 15 dias</h3>
            <p className="text-xs text-teal-100 mt-1 max-w-2xl leading-relaxed">
              O aplicativo lembra automaticamente quando a faxina quinzenal é realizada (~R$ 150,00), com prazo estimado de pagamento em 30 dias para facilitar o fluxo de caixa da comunidade.
            </p>
          </div>
        </div>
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
                    R$ {item.amount.toFixed(2)}
                    {item.isInstallment && (
                      <span className="text-[11px] font-semibold text-slate-400"> /parcela</span>
                    )}
                  </div>
                  {item.isInstallment && item.installmentTotalAmount && (
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      Total: R$ {item.installmentTotalAmount.toFixed(2)}
                    </div>
                  )}
                  <span className="inline-block mt-0.5 text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 px-2 py-0.5 rounded-full font-bold">
                    Próximo: {item.nextDueDate}
                  </span>
                </div>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                {item.description}
              </p>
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

        {debts.filter(d => (d.debtorPhone === currentUser.phone || d.creditorPhone === currentUser.phone) && d.dueDate && d.status !== 'settled').length === 0 ? (
          <div className="p-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
            Nenhuma parcela ou conta pendente com vencimento agendado.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {debts
              .filter(d => (d.debtorPhone === currentUser.phone || d.creditorPhone === currentUser.phone) && d.dueDate && d.status !== 'settled')
              .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''))
              .map(debt => {
                const isIOwe = debt.debtorPhone === currentUser.phone;
                const otherPhone = isIOwe ? debt.creditorPhone : debt.debtorPhone;
                const otherName = getUserName(otherPhone);

                return (
                  <div
                    key={debt.id}
                    className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex items-center justify-between gap-3"
                  >
                    <div>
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
                      <span className="inline-block mt-1 text-[10px] text-slate-400 font-mono">
                        📅 Vence em: {debt.dueDate}
                      </span>
                    </div>

                    <div className="text-right shrink-0">
                      <div className={`text-sm font-black tabular-nums ${isIOwe ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        R$ {debt.amount.toFixed(2)}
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
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isInstallment
                      ? amountMode === 'total'
                        ? 'Valor Total (R$)'
                        : 'Valor da Parcela (R$)'
                      : 'Valor Médio (R$)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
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

              {/* Opções de Parcelamento */}
              {isInstallment && (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="grid grid-cols-2 gap-2">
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

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      Quantidade de Parcelas
                    </label>
                    <div className="grid grid-cols-6 gap-1.5">
                      {[2, 3, 4, 6, 10, 12].map(n => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setInstallmentsCount(n)}
                          className={`min-h-[36px] py-1.5 rounded-xl text-xs font-bold transition-all ${
                            installmentsCount === n
                              ? 'bg-emerald-600 text-white shadow-xs'
                              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          {n}x
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Nº personalizado
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={48}
                        value={installmentsCount}
                        onChange={e => setInstallmentsCount(Math.max(2, parseInt(e.target.value) || 2))}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        1º Vencimento
                      </label>
                      <input
                        type="date"
                        value={firstDueDate}
                        onChange={e => setFirstDueDate(e.target.value)}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAmountMode('total')}
                      className={`py-2 px-2.5 rounded-xl text-[11px] font-semibold border transition-colors ${
                        amountMode === 'total'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Dividir total em {safeCount}x
                    </button>
                    <button
                      type="button"
                      onClick={() => setAmountMode('per_installment')}
                      className={`py-2 px-2.5 rounded-xl text-[11px] font-semibold border transition-colors ${
                        amountMode === 'per_installment'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Valor por parcela
                    </button>
                  </div>

                  {numAmount > 0 && (
                    <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs flex items-center justify-between text-emerald-900 dark:text-emerald-200">
                      <div>
                        <span className="block text-[11px] text-emerald-700 dark:text-emerald-400">
                          Resumo do Parcelamento:
                        </span>
                        <strong className="text-sm font-black tabular-nums">
                          {safeCount}x de R$ {perInstallmentPreview.toFixed(2)}
                        </strong>
                      </div>
                      <div className="text-right text-[11px] text-emerald-700 dark:text-emerald-400 tabular-nums">
                        <span>Total: R$ {totalInstallmentPreview.toFixed(2)}</span>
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
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                />
              </div>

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
