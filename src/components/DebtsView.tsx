import { useEffect, useState } from 'react';
import { User, Debt, AutoReminderConfig } from '../types';
import { phonesMatch, normalizePhone } from '../utils/phone';
import { getLocalTodayIso, diffDaysIso, formatDateBr } from '../utils/date';
import { formatBrl } from '../utils/currency';
import { getPushPermissionStatus } from '../services/nativeNotifications';
import {
  Plus,
  CheckCircle,
  XCircle,
  DollarSign,
  Filter,
  Search,
  BellRing,
  Send,
  Settings2,
  Check,
  Smartphone,
  ChevronDown,
  ChevronUp
} from 'lucide-react';

interface ReminderResult {
  sentCount: number;
  pushDeliveredCount: number;
}

interface DebtsViewProps {
  currentUser: User;
  users: User[];
  debts: Debt[];
  autoReminderConfig?: AutoReminderConfig;
  onOpenAddDebt: () => void;
  onOpenPaymentForDebt: (debt: Debt) => void;
  onConfirmDebt: (debtId: string, status: 'confirmed' | 'rejected') => void;
  onSaveAutoReminder: (config: {
    enabled: boolean;
    frequencyHours: number;
    includeUnconfirmed: boolean;
    onlyNearOrOverdue: boolean;
    runImmediately?: boolean;
  }) => Promise<ReminderResult>;
  onSendReminders: (debtId?: string) => Promise<ReminderResult>;
  onRequestPushPermission: () => Promise<NotificationPermission | 'unsupported'>;
}

export function DebtsView({
  currentUser,
  users,
  debts,
  autoReminderConfig,
  onOpenAddDebt,
  onOpenPaymentForDebt,
  onConfirmDebt,
  onSaveAutoReminder,
  onSendReminders,
  onRequestPushPermission
}: DebtsViewProps) {
  const [filterStatus, setFilterStatus] = useState<'all' | 'overdue' | 'pending' | 'confirmed' | 'settled'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const todayIso = getLocalTodayIso();

  // Push reminder state
  const [showAutoConfig, setShowAutoConfig] = useState<boolean>(Boolean(autoReminderConfig?.enabled));
  const [autoEnabled, setAutoEnabled] = useState<boolean>(Boolean(autoReminderConfig?.enabled));
  const [frequencyHours, setFrequencyHours] = useState<number>(autoReminderConfig?.frequencyHours || 24);
  const [includeUnconfirmed, setIncludeUnconfirmed] = useState<boolean>(
    autoReminderConfig?.includeUnconfirmed ?? true
  );
  const [onlyNearOrOverdue, setOnlyNearOrOverdue] = useState<boolean>(
    Boolean(autoReminderConfig?.onlyNearOrOverdue)
  );
  const [savingAuto, setSavingAuto] = useState(false);
  const [sendingBatch, setSendingBatch] = useState(false);
  const [sendingDebtId, setSendingDebtId] = useState<string | null>(null);
  const [sentDebtIds, setSentDebtIds] = useState<Record<string, boolean>>({});
  const [reminderFeedback, setReminderFeedback] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);
  const [pushPerm, setPushPerm] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );

  useEffect(() => {
    getPushPermissionStatus().then(setPushPerm).catch(() => {});
  }, []);

  useEffect(() => {
    if (autoReminderConfig) {
      setAutoEnabled(Boolean(autoReminderConfig.enabled));
      setFrequencyHours(autoReminderConfig.frequencyHours || 24);
      setIncludeUnconfirmed(autoReminderConfig.includeUnconfirmed ?? true);
      setOnlyNearOrOverdue(Boolean(autoReminderConfig.onlyNearOrOverdue));
    }
  }, [
    autoReminderConfig?.enabled,
    autoReminderConfig?.frequencyHours,
    autoReminderConfig?.includeUnconfirmed,
    autoReminderConfig?.onlyNearOrOverdue
  ]);

  const getUserName = (phone: string) => {
    const u = users.find(user => phonesMatch(user.phone, phone));
    return u ? `${u.name} (${phone})` : phone;
  };

  // Pending receivables owned by currentUser
  const receivablePendingDebts = debts.filter(
    d =>
      phonesMatch(d.creditorPhone, currentUser.phone) &&
      !phonesMatch(d.debtorPhone, currentUser.phone) &&
      d.amount > 0 &&
      d.status !== 'settled' &&
      d.status !== 'rejected'
  );
  const uniqueDebtorCount = new Set(
    receivablePendingDebts.map(d => normalizePhone(d.debtorPhone) || d.debtorPhone)
  ).size;
  const totalReceivablePending = receivablePendingDebts.reduce((acc, d) => acc + d.amount, 0);

  const handleEnablePushHere = async () => {
    const perm = await onRequestPushPermission();
    setPushPerm(perm);
    if (perm === 'granted') {
      setReminderFeedback({
        type: 'success',
        text: 'Notificações push ativadas neste dispositivo!'
      });
    } else if (perm === 'denied') {
      setReminderFeedback({
        type: 'error',
        text: 'Permissão bloqueada no navegador. Libere as notificações nas configurações do site.'
      });
    } else if (perm === 'unsupported') {
      setReminderFeedback({
        type: 'info',
        text: 'Push nativo indisponível neste navegador, mas os lembretes serão entregues no app.'
      });
    }
  };

  const handleSendAllNow = async () => {
    setSendingBatch(true);
    setReminderFeedback(null);
    try {
      const res = await onSendReminders();
      if (res.sentCount > 0) {
        setReminderFeedback({
          type: 'success',
          text: `Lembrete de cobrança enviado para ${res.sentCount} devedor(es)${
            res.pushDeliveredCount > 0 ? ` (${res.pushDeliveredCount} push entregue(s))` : ''
          }!`
        });
      } else {
        setReminderFeedback({
          type: 'info',
          text: 'Não há dívidas pendentes para cobrar no momento.'
        });
      }
    } catch (err: any) {
      setReminderFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível enviar os lembretes.'
      });
    } finally {
      setSendingBatch(false);
    }
  };

  const handleSendOneDebt = async (debtId: string) => {
    setSendingDebtId(debtId);
    setReminderFeedback(null);
    try {
      const res = await onSendReminders(debtId);
      setSentDebtIds(prev => ({ ...prev, [debtId]: true }));
      setTimeout(() => {
        setSentDebtIds(prev => ({ ...prev, [debtId]: false }));
      }, 4000);

      if (res.sentCount > 0) {
        setReminderFeedback({
          type: 'success',
          text: `Lembrete push enviado ao devedor${
            res.pushDeliveredCount > 0 ? ' (push entregue no dispositivo)' : ''
          }.`
        });
      } else {
        setReminderFeedback({
          type: 'info',
          text: 'Esta dívida já foi quitada ou não está elegível para cobrança.'
        });
      }
    } catch (err: any) {
      setReminderFeedback({
        type: 'error',
        text: err?.message || 'Erro ao enviar lembrete.'
      });
    } finally {
      setSendingDebtId(null);
    }
  };

  const handleSaveConfig = async (nextEnabled?: boolean) => {
    const enabledValue = typeof nextEnabled === 'boolean' ? nextEnabled : autoEnabled;
    setAutoEnabled(enabledValue);
    setSavingAuto(true);
    setReminderFeedback(null);
    try {
      const res = await onSaveAutoReminder({
        enabled: enabledValue,
        frequencyHours,
        includeUnconfirmed,
        onlyNearOrOverdue,
        runImmediately: enabledValue
      });
      if (enabledValue) {
        setReminderFeedback({
          type: 'success',
          text:
            res.sentCount > 0
              ? `Envio automático ativado! ${res.sentCount} lembrete(s) inicial(is) enviado(s).`
              : 'Envio automático ativado! O sistema cobrará automaticamente no intervalo definido.'
        });
      } else {
        setReminderFeedback({
          type: 'info',
          text: 'Envio automático pausado. Você ainda pode enviar cobranças manuais.'
        });
      }
    } catch (err: any) {
      setReminderFeedback({
        type: 'error',
        text: err?.message || 'Falha ao salvar configuração automática.'
      });
    } finally {
      setSavingAuto(false);
    }
  };

  const isDebtOverdue = (d: Debt) =>
    d.status !== 'settled' &&
    d.status !== 'rejected' &&
    d.amount > 0 &&
    ((Boolean(d.dueDate) && (d.dueDate || '') < todayIso) || d.category === 'Cobrança Retroativa');

  const overdueCount = debts.filter(
    d =>
      (phonesMatch(d.debtorPhone, currentUser.phone) ||
        phonesMatch(d.creditorPhone, currentUser.phone) ||
        phonesMatch(d.creatorPhone, currentUser.phone)) &&
      isDebtOverdue(d)
  ).length;

  const filteredDebts = debts
    .filter(d => {
      const involvesMe =
        phonesMatch(d.debtorPhone, currentUser.phone) ||
        phonesMatch(d.creditorPhone, currentUser.phone) ||
        phonesMatch(d.creatorPhone, currentUser.phone);
      if (!involvesMe) return false;

      if (filterStatus === 'overdue' && !isDebtOverdue(d)) return false;
      if (filterStatus === 'pending' && d.status !== 'pending_confirmation') return false;
      if (filterStatus === 'confirmed' && d.status !== 'confirmed') return false;
      if (filterStatus === 'settled' && d.status !== 'settled') return false;

      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const descMatch = d.description.toLowerCase().includes(q);
        const debtorName = getUserName(d.debtorPhone).toLowerCase();
        const creditorName = getUserName(d.creditorPhone).toLowerCase();
        if (!descMatch && !debtorName.includes(q) && !creditorName.includes(q)) return false;
      }

      return true;
    })
    .slice()
    .reverse();

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Gerenciamento de Dívidas
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Veja quem deve a quem, confirme solicitações pendentes e realize abatimentos parciais.
          </p>
        </div>
        <button
          onClick={onOpenAddDebt}
          className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs sm:text-sm shadow-lg shadow-emerald-600/25 flex items-center gap-2 transition-all active:scale-95"
        >
          <Plus className="w-4 h-4" />
          <span>Nova Dívida / Conta Compartilhada</span>
        </button>
      </div>

      {/* Automatic & Manual Push Billing Reminders Panel */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 bg-gradient-to-r from-emerald-50/70 via-white to-teal-50/50 dark:from-emerald-950/30 dark:via-slate-900 dark:to-teal-950/20">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-600/20">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  Lembretes Push de Cobrança
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    autoEnabled
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {autoEnabled ? 'Automático Ativo' : 'Automático Pausado'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                {receivablePendingDebts.length > 0 ? (
                  <>
                    Você tem{' '}
                    <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {uniqueDebtorCount} {uniqueDebtorCount === 1 ? 'pessoa' : 'pessoas'}
                    </strong>{' '}
                    com {receivablePendingDebts.length}{' '}
                    {receivablePendingDebts.length === 1 ? 'dívida pendente' : 'dívidas pendentes'} (
                    <strong className="tabular-nums">R$ {formatBrl(totalReceivablePending)}</strong>).
                  </>
                ) : (
                  'Configure alertas automáticos ou dispare lembretes push para cobranças pendentes.'
                )}
              </p>
              {autoReminderConfig?.lastRunAt && (
                <p className="text-[11px] text-slate-400 mt-1">
                  Último envio: {new Date(autoReminderConfig.lastRunAt).toLocaleString('pt-BR')}
                  {typeof autoReminderConfig.lastSentCount === 'number'
                    ? ` (${autoReminderConfig.lastSentCount} devedor(es))`
                    : ''}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-start lg:justify-end">
            {pushPerm !== 'granted' && pushPerm !== 'unsupported' && (
              <button
                type="button"
                onClick={handleEnablePushHere}
                className="min-h-[38px] px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                <span>Ativar Push Aqui</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAutoConfig(prev => !prev)}
              className="min-h-[38px] px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Settings2 className="w-3.5 h-3.5 text-slate-500" />
              <span>Automático</span>
              {showAutoConfig ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              disabled={sendingBatch || receivablePendingDebts.length === 0}
              onClick={handleSendAllNow}
              className="min-h-[38px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm shadow-emerald-600/20 transition-all active:scale-95"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingBatch ? 'Enviando...' : 'Enviar Push Pendentes'}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Auto-Reminder Settings */}
        {showAutoConfig && (
          <div className="p-4 sm:p-5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Notificação Automática
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Lembrar devedores periodicamente
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoEnabled}
                  disabled={savingAuto}
                  onClick={() => handleSaveConfig(!autoEnabled)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                    autoEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                      autoEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Frequência do Lembrete
                </label>
                <select
                  value={frequencyHours}
                  onChange={e => setFrequencyHours(Number(e.target.value))}
                  className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value={24}>A cada 24 horas (Diário)</option>
                  <option value={72}>A cada 3 dias</option>
                  <option value={168}>A cada 7 dias (Semanal)</option>
                </select>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingAuto}
                  onClick={() => handleSaveConfig(autoEnabled)}
                  className="w-full md:w-auto min-h-[40px] px-4 py-2 bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{savingAuto ? 'Salvando...' : 'Salvar Regra Automática'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyNearOrOverdue}
                  onChange={e => setOnlyNearOrOverdue(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Apenas dívidas vencidas ou a vencer em até 3 dias</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeUnconfirmed}
                  onChange={e => setIncludeUnconfirmed(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Incluir dívidas aguardando confirmação</span>
              </label>
            </div>
          </div>
        )}

        {reminderFeedback && (
          <div
            className={`px-4 py-2.5 text-xs font-medium border-t ${
              reminderFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : reminderFeedback.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            {reminderFeedback.text}
          </div>
        )}
      </div>

      {/* Filter Tabs & Search Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2 md:pb-0">
          <button
            onClick={() => setFilterStatus('all')}
            className={`px-3 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
              filterStatus === 'all'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            Todas (
            {
              debts.filter(
                d =>
                  phonesMatch(d.debtorPhone, currentUser.phone) ||
                  phonesMatch(d.creditorPhone, currentUser.phone) ||
                  phonesMatch(d.creatorPhone, currentUser.phone)
              ).length
            }
            )
          </button>
          <button
            onClick={() => setFilterStatus('overdue')}
            className={`px-3 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
              filterStatus === 'overdue'
                ? 'bg-rose-600 text-white font-semibold'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            Vencidas / Antigas ({overdueCount})
          </button>
          <button
            onClick={() => setFilterStatus('pending')}
            className={`px-3 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
              filterStatus === 'pending'
                ? 'bg-amber-600 text-white font-semibold'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            Pendentes de Confirmação
          </button>
          <button
            onClick={() => setFilterStatus('confirmed')}
            className={`px-3 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
              filterStatus === 'confirmed'
                ? 'bg-emerald-600 text-white font-semibold'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            Confirmadas / Ativas
          </button>
          <button
            onClick={() => setFilterStatus('settled')}
            className={`px-3 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
              filterStatus === 'settled'
                ? 'bg-teal-600 text-white font-semibold'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            Quitadas
          </button>
        </div>

        <div className="relative min-w-[240px]">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
            <Search className="w-4 h-4" />
          </span>
          <input
            type="text"
            placeholder="Buscar por descrição ou pessoa..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
      </div>

      {/* Debts Table / Cards */}
      <div className="space-y-4">
        {filteredDebts.map(debt => {
          const isDebtor = phonesMatch(debt.debtorPhone, currentUser.phone);
          const isCreditor = phonesMatch(debt.creditorPhone, currentUser.phone);
          const isPending = debt.status === 'pending_confirmation';
          const isSettled = debt.status === 'settled';
          const overdueDays =
            !isSettled &&
            debt.status !== 'rejected' &&
            debt.dueDate &&
            debt.dueDate < todayIso
              ? diffDaysIso(debt.dueDate, todayIso)
              : 0;
          const canSendReminder =
            isCreditor &&
            !isDebtor &&
            !isSettled &&
            debt.status !== 'rejected' &&
            debt.amount > 0;
          const debtorName = getUserName(debt.debtorPhone);
          const creditorName = getUserName(debt.creditorPhone);

          let cardStyle = '';
          if (isSettled) {
            cardStyle = 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 opacity-70';
          } else if (isDebtor) {
            cardStyle = 'border-2 border-red-500 shadow-md shadow-red-500/10 bg-red-50/25 dark:bg-red-950/20';
          } else if (isCreditor) {
            cardStyle = 'border-2 border-emerald-500 shadow-md shadow-emerald-500/10 bg-emerald-50/25 dark:bg-emerald-950/20';
          } else {
            cardStyle = 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm';
          }

          return (
            <div key={debt.id} className={`p-5 rounded-2xl transition-all ${cardStyle}`}>
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex items-start gap-4">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center text-xl shrink-0 ${
                      isSettled
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                        : isDebtor
                          ? 'bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400 ring-2 ring-red-400/30'
                          : 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 ring-2 ring-emerald-400/30'
                    }`}
                  >
                    {debt.category === 'Serviços'
                      ? '🛠️'
                      : debt.category === 'Alimentação'
                        ? '🍽️'
                        : debt.category === 'Transporte'
                          ? '🚗'
                          : debt.category === 'Cobrança Retroativa'
                            ? '⏰'
                            : '💳'}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-base font-bold text-slate-900 dark:text-white">
                        {debt.description}
                      </h4>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {debt.category}
                      </span>
                      {debt.installmentNumber && debt.totalInstallments && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          💳 {debt.category === 'Cobrança Retroativa' ? 'Retroativa' : 'Parcela'} {debt.installmentNumber}/{debt.totalInstallments}
                        </span>
                      )}
                      {overdueDays > 0 && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                          ⏰ Vencida há {overdueDays} {overdueDays === 1 ? 'dia' : 'dias'}
                        </span>
                      )}
                      {!isSettled && isDebtor && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-red-500 text-white shadow-xs">
                          🔴 Você deve
                        </span>
                      )}
                      {!isSettled && isCreditor && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-600 text-white shadow-xs">
                          🟢 Você tem para receber
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5">
                      Devedor:{' '}
                      <strong
                        className={
                          isDebtor
                            ? 'text-red-600 dark:text-red-400 font-bold'
                            : 'text-slate-700 dark:text-slate-200'
                        }
                      >
                        {debtorName}
                      </strong>{' '}
                      → Credor:{' '}
                      <strong
                        className={
                          isCreditor
                            ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                            : 'text-slate-700 dark:text-slate-200'
                        }
                      >
                        {creditorName}
                      </strong>
                    </p>

                    <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px] text-slate-400">
                      <span>Conta de: {formatDateBr(debt.date)}</span>
                      {debt.dueDate && <span>Vencimento: {formatDateBr(debt.dueDate)}</span>}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col md:items-end justify-between gap-3 w-full md:w-auto">
                  <div className="text-left md:text-right">
                    <div
                      className={`text-xl font-black tabular-nums ${
                        isSettled
                          ? 'text-slate-500'
                          : isDebtor
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      R$ {formatBrl(debt.amount)}
                      {debt.originalAmount !== debt.amount && (
                        <span className="text-xs font-normal text-slate-400 line-through ml-2">
                          R$ {formatBrl(debt.originalAmount)}
                        </span>
                      )}
                    </div>
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold mt-1 ${
                        debt.status === 'confirmed'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : debt.status === 'pending_confirmation'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : debt.status === 'settled'
                              ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {debt.status === 'confirmed'
                        ? 'Confirmada'
                        : debt.status === 'pending_confirmation'
                          ? 'Pendente de Confirmação'
                          : debt.status === 'settled'
                            ? 'Quitada'
                            : 'Recusada'}
                    </span>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    {/* If pending and I am the debtor, show Confirm / Reject */}
                    {isPending && isDebtor && (
                      <>
                        <button
                          onClick={() => onConfirmDebt(debt.id, 'confirmed')}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1 shadow-sm"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>Confirmar Dívida</span>
                        </button>
                        <button
                          onClick={() => onConfirmDebt(debt.id, 'rejected')}
                          className="px-3 py-1.5 bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 rounded-xl text-xs font-semibold flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Recusar</span>
                        </button>
                      </>
                    )}

                    {/* If confirmed and I am debtor, can pay (partial or full) */}
                    {debt.status === 'confirmed' && isDebtor && (
                      <button
                        onClick={() => onOpenPaymentForDebt(debt)}
                        className="px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm active:scale-95"
                      >
                        <DollarSign className="w-3.5 h-3.5" />
                        <span>Pagar (Parcial / Total)</span>
                      </button>
                    )}

                    {/* If I am creditor and debt is pending/confirmed, allow sending push reminder or WhatsApp billing */}
                    {canSendReminder && (
                      <>
                        <button
                          type="button"
                          disabled={sendingDebtId === debt.id}
                          onClick={() => handleSendOneDebt(debt.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 ${
                            sentDebtIds[debt.id]
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-amber-50 hover:bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:hover:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                          }`}
                        >
                          {sentDebtIds[debt.id] ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Enviado!</span>
                            </>
                          ) : (
                            <>
                              <BellRing className="w-3.5 h-3.5" />
                              <span>{sendingDebtId === debt.id ? 'Enviando...' : 'Lembrar Push'}</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const cleanPhone = normalizePhone(debt.debtorPhone);
                            const msg = encodeURIComponent(
                              `Olá, ${users.find(u => phonesMatch(u.phone, debt.debtorPhone))?.name || 'tudo bem'}! Passando para lembrar da conta "${debt.description}" (de ${formatDateBr(debt.date)}) no valor de R$ ${formatBrl(debt.amount)}${debt.dueDate ? ` com vencimento em ${formatDateBr(debt.dueDate)}${overdueDays > 0 ? ` — vencida há ${overdueDays} ${overdueDays === 1 ? 'dia' : 'dias'}` : ''}` : ''} registrada no aplicativo TeDevo. Quando puder realizar o acerto, me avise!`
                            );
                            const waUrl = `https://wa.me/55${cleanPhone}?text=${msg}`;
                            window.open(waUrl, '_blank');
                          }}
                          className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all active:scale-95"
                          title="Enviar lembrete de cobrança via WhatsApp"
                        >
                          <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                            <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
                          </svg>
                          <span>Cobrar no WhatsApp</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {filteredDebts.length === 0 && (
          <div className="text-center py-16 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
            <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <Filter className="w-8 h-8" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Nenhuma dívida encontrada
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
              Não há registros correspondentes a este filtro ou termo de busca.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
