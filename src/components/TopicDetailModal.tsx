import { useState } from 'react';
import { User, Debt } from '../types';
import { UserAvatar, copyToClipboard } from './UserAvatar';
import { tedevoClient } from '../services/tedevoClient';
import { phonesMatch, normalizePhone } from '../utils/phone';
import { formatBrl } from '../utils/currency';
import {
  ArrowUpRight,
  ArrowDownLeft,
  DollarSign,
  X,
  ChevronDown,
  ChevronRight,
  Plus,
  Copy,
  Check,
  CheckCircle2,
  Loader2
} from 'lucide-react';

export type KpiTopic = 'owe' | 'receive' | 'balance';

interface TopicDetailModalProps {
  topic: KpiTopic;
  onChangeTopic: (topic: KpiTopic) => void;
  currentUser: User;
  users: User[];
  debts: Debt[];
  onClose: () => void;
  onOpenPaymentForDebt: (debt: Debt) => void;
  onOpenAddDebt: () => void;
  onQuickSettled?: () => Promise<void> | void;
}

interface MemberGroup {
  phone: string;
  name: string;
  avatar: string;
  pixKey?: string;
  total: number;
  debts: Debt[];
}

interface MemberBalanceSummary {
  phone: string;
  name: string;
  avatar: string;
  pixKey?: string;
  theyOweMe: number;
  iOweThem: number;
  net: number;
  debts: Debt[];
}

export function TopicDetailModal({
  topic,
  onChangeTopic,
  currentUser,
  users,
  debts,
  onClose,
  onOpenPaymentForDebt,
  onOpenAddDebt,
  onQuickSettled
}: TopicDetailModalProps) {
  const [expandedMembers, setExpandedMembers] = useState<Record<string, boolean>>({});
  const [copiedPixPhone, setCopiedPixPhone] = useState<string | null>(null);
  const [settlingDebtId, setSettlingDebtId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const toggleMember = (phone: string) => {
    setExpandedMembers(prev => ({ ...prev, [phone]: !prev[phone] }));
  };

  const handleCopyPix = async (phone: string, pixKey: string) => {
    const ok = await copyToClipboard(pixKey);
    if (ok) {
      setCopiedPixPhone(phone);
      setTimeout(() => setCopiedPixPhone(null), 2000);
    }
  };

  const handleQuickMarkPaid = async (debt: Debt) => {
    if (settlingDebtId) return;
    const isIOwe = phonesMatch(debt.debtorPhone, currentUser.phone);
    setSettlingDebtId(debt.id);
    setActionFeedback(null);
    try {
      await tedevoClient.addPayment({
        debtId: debt.id,
        payerPhone: isIOwe ? currentUser.phone : debt.debtorPhone,
        receiverPhone: isIOwe ? debt.creditorPhone : debt.creditorPhone,
        amount: debt.amount,
        note: isIOwe ? `Pago: ${debt.description}` : `Recebido/Pago: ${debt.description}`,
        recordedByPhone: isIOwe ? undefined : currentUser.phone
      });
      setActionFeedback({
        ok: true,
        text: isIOwe
          ? `Conta "${debt.description}" marcada como paga (R$ ${formatBrl(debt.amount)})!`
          : `Recebimento de "${debt.description}" confirmado (R$ ${formatBrl(debt.amount)})!`
      });
      await onQuickSettled?.();
    } catch (err: any) {
      setActionFeedback({
        ok: false,
        text: err?.message || 'Não foi possível dar baixa nesta conta.'
      });
    } finally {
      setSettlingDebtId(null);
    }
  };

  const getMemberInfo = (phone: string) => {
    const found = users.find(u => phonesMatch(u.phone, phone));
    return {
      phone: normalizePhone(phone) || phone,
      name: found ? found.name : phone,
      avatar: found?.avatar || '👤',
      pixKey: found?.pixKey
    };
  };

  const myConfirmedDebts = debts.filter(
    d => phonesMatch(d.debtorPhone, currentUser.phone) && d.status === 'confirmed' && d.amount > 0
  );
  const totalIOwe = myConfirmedDebts.reduce((acc, d) => acc + d.amount, 0);

  const othersOweMe = debts.filter(
    d =>
      phonesMatch(d.creditorPhone, currentUser.phone) &&
      d.status === 'confirmed' &&
      d.amount > 0 &&
      !phonesMatch(d.debtorPhone, currentUser.phone)
  );
  const totalOwedToMe = othersOweMe.reduce((acc, d) => acc + d.amount, 0);

  const netBalance = totalOwedToMe - totalIOwe;

  // Group "Você Deve" by creditor
  const oweGroupsMap = new Map<string, MemberGroup>();
  myConfirmedDebts.forEach(d => {
    const key = normalizePhone(d.creditorPhone) || d.creditorPhone;
    const existing = oweGroupsMap.get(key);
    if (existing) {
      existing.total += d.amount;
      existing.debts.push(d);
    } else {
      const info = getMemberInfo(key);
      oweGroupsMap.set(key, {
        ...info,
        total: d.amount,
        debts: [d]
      });
    }
  });
  const oweGroups = Array.from(oweGroupsMap.values()).sort((a, b) => b.total - a.total);

  // Group "Te Devem" by debtor
  const receiveGroupsMap = new Map<string, MemberGroup>();
  othersOweMe.forEach(d => {
    const key = normalizePhone(d.debtorPhone) || d.debtorPhone;
    const existing = receiveGroupsMap.get(key);
    if (existing) {
      existing.total += d.amount;
      existing.debts.push(d);
    } else {
      const info = getMemberInfo(key);
      receiveGroupsMap.set(key, {
        ...info,
        total: d.amount,
        debts: [d]
      });
    }
  });
  const receiveGroups = Array.from(receiveGroupsMap.values()).sort((a, b) => b.total - a.total);

  // Build "Saldo Líquido Familiar" per member
  const memberPhonesSet = new Set<string>();
  users.forEach(u => {
    if (!phonesMatch(u.phone, currentUser.phone)) {
      memberPhonesSet.add(normalizePhone(u.phone) || u.phone);
    }
  });
  myConfirmedDebts.forEach(d => {
    if (!phonesMatch(d.creditorPhone, currentUser.phone)) {
      memberPhonesSet.add(normalizePhone(d.creditorPhone) || d.creditorPhone);
    }
  });
  othersOweMe.forEach(d => {
    if (!phonesMatch(d.debtorPhone, currentUser.phone)) {
      memberPhonesSet.add(normalizePhone(d.debtorPhone) || d.debtorPhone);
    }
  });

  const memberBalances: MemberBalanceSummary[] = Array.from(memberPhonesSet)
    .map(phone => {
      const info = getMemberInfo(phone);
      const memberOweMe = othersOweMe.filter(d => phonesMatch(d.debtorPhone, phone));
      const iOweMember = myConfirmedDebts.filter(d => phonesMatch(d.creditorPhone, phone));
      const theyOweMe = memberOweMe.reduce((acc, d) => acc + d.amount, 0);
      const iOweThem = iOweMember.reduce((acc, d) => acc + d.amount, 0);
      return {
        ...info,
        theyOweMe,
        iOweThem,
        net: theyOweMe - iOweThem,
        debts: [...memberOweMe, ...iOweMember]
      };
    })
    .sort((a, b) => {
      const absDiff = Math.abs(b.net) - Math.abs(a.net);
      if (absDiff !== 0) return absDiff;
      if (b.debts.length !== a.debts.length) return b.debts.length - a.debts.length;
      return a.name.localeCompare(b.name);
    });

  const formatMoney = (value: number) => `R$ ${formatBrl(value)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl h-[90vh] sm:h-auto sm:max-h-[86vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden relative"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                  topic === 'owe'
                    ? 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400'
                    : topic === 'receive'
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                    : 'bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
                }`}
              >
                {topic === 'owe' && <ArrowUpRight className="w-5 h-5" />}
                {topic === 'receive' && <ArrowDownLeft className="w-5 h-5" />}
                {topic === 'balance' && <DollarSign className="w-5 h-5" />}
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-tight">
                  {topic === 'owe' && 'Você Deve'}
                  {topic === 'receive' && 'Te Devem'}
                  {topic === 'balance' && 'Saldo Líquido Familiar'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {topic === 'owe' &&
                    `${oweGroups.length} ${oweGroups.length === 1 ? 'membro' : 'membros'} · ${myConfirmedDebts.length} ${myConfirmedDebts.length === 1 ? 'conta ativa' : 'contas ativas'}`}
                  {topic === 'receive' &&
                    `${receiveGroups.length} ${receiveGroups.length === 1 ? 'membro' : 'membros'} · ${othersOweMe.length} ${othersOweMe.length === 1 ? 'conta a receber' : 'contas a receber'}`}
                  {topic === 'balance' &&
                    `${memberBalances.length} ${memberBalances.length === 1 ? 'membro familiar' : 'membros familiares'} · Resumo geral de valores`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Highlighted Total Figure */}
          <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
            <div
              className={`text-3xl font-black tabular-nums ${
                topic === 'owe'
                  ? 'text-red-600 dark:text-red-400'
                  : topic === 'receive'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-blue-600 dark:text-blue-400'
              }`}
            >
              {topic === 'owe' && formatMoney(totalIOwe)}
              {topic === 'receive' && formatMoney(totalOwedToMe)}
              {topic === 'balance' &&
                (netBalance >= 0
                  ? `+ ${formatMoney(netBalance)}`
                  : `- ${formatMoney(Math.abs(netBalance))}`)}
            </div>

            {topic === 'balance' && (
              <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  Te devem:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {formatMoney(totalOwedToMe)}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Você deve:{' '}
                  <strong className="text-red-600 dark:text-red-400">
                    {formatMoney(totalIOwe)}
                  </strong>
                </span>
              </div>
            )}
          </div>

          {/* Topic Switcher Tabs */}
          <div className="mt-4 grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => onChangeTopic('owe')}
              className={`min-h-[40px] px-2 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap truncate ${
                topic === 'owe'
                  ? 'bg-white dark:bg-slate-900 text-red-600 dark:text-red-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Você Deve
            </button>
            <button
              type="button"
              onClick={() => onChangeTopic('receive')}
              className={`min-h-[40px] px-2 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap truncate ${
                topic === 'receive'
                  ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Te Devem
            </button>
            <button
              type="button"
              onClick={() => onChangeTopic('balance')}
              className={`min-h-[40px] px-2 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap truncate ${
                topic === 'balance'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Saldo Familiar
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 overscroll-contain">
          {actionFeedback && (
            <div
              className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 border ${
                actionFeedback.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
              }`}
            >
              <span>{actionFeedback.text}</span>
              <button
                type="button"
                onClick={() => setActionFeedback(null)}
                className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {/* 1. VOCÊ DEVE */}
          {topic === 'owe' && (
            <>
              {oweGroups.length === 0 ? (
                <div className="text-center py-10 space-y-3">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Você não tem dívidas ativas no momento
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Todas as suas contas confirmadas estão quitadas.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAddDebt();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Registrar Nova Dívida</span>
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {oweGroups.map(group => (
                    <div key={group.phone} className="py-4 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <UserAvatar
                            avatar={group.avatar}
                            name={group.name}
                            className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200/70 dark:border-red-900/60"
                            textClassName="text-lg"
                          />
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {group.name}
                            </h4>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-mono">{group.phone}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {group.debts.length} {group.debts.length === 1 ? 'conta' : 'contas'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-base font-black text-red-600 dark:text-red-400 tabular-nums">
                            {formatMoney(group.total)}
                          </div>
                          {group.pixKey && (
                            <button
                              type="button"
                              onClick={() => handleCopyPix(group.phone, group.pixKey!)}
                              className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                            >
                              {copiedPixPhone === group.phone ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>Pix copiado!</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copiar Pix</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 pl-3 sm:pl-4 ml-2 sm:ml-4 border-l-2 border-red-100 dark:border-red-900/50 space-y-2">
                        {group.debts.map(debt => {
                          const isBusy = settlingDebtId === debt.id;
                          return (
                            <div
                              key={debt.id}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-2.5 border-t border-slate-100 dark:border-slate-800/80"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                                    {debt.description}
                                  </p>
                                  <span className="sm:hidden text-xs font-bold text-red-600 dark:text-red-400 tabular-nums shrink-0">
                                    {formatMoney(debt.amount)}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  <span>{debt.category}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{debt.dueDate ? `Vence ${debt.dueDate}` : debt.date}</span>
                                  {debt.installmentNumber && debt.totalInstallments && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>
                                        Parcela {debt.installmentNumber}/{debt.totalInstallments}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center justify-end gap-2 shrink-0">
                                <span className="hidden sm:inline text-xs font-bold text-red-600 dark:text-red-400 tabular-nums">
                                  {formatMoney(debt.amount)}
                                </span>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => onOpenPaymentForDebt(debt)}
                                  className="min-h-[34px] px-3 py-1.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1 shadow-xs active:scale-95"
                                >
                                  <DollarSign className="w-3.5 h-3.5" />
                                  <span>Pagar</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleQuickMarkPaid(debt)}
                                  className="min-h-[34px] px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1 shadow-xs active:scale-95"
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                  )}
                                  <span>{isBusy ? 'Salvando...' : 'Pago'}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* 2. TE DEVEM */}
          {topic === 'receive' && (
            <>
              {receiveGroups.length === 0 ? (
                <div className="text-center py-10 space-y-3">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Ninguém tem valores em aberto com você
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Quando você registrar uma conta a receber confirmada, ela aparecerá aqui por membro.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAddDebt();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Adicionar Conta</span>
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {receiveGroups.map(group => (
                    <div key={group.phone} className="py-4 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <UserAvatar
                            avatar={group.avatar}
                            name={group.name}
                            className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-900/60"
                            textClassName="text-lg"
                          />
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {group.name}
                            </h4>
                            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-mono">{group.phone}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {group.debts.length} {group.debts.length === 1 ? 'conta' : 'contas'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-base font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                            + {formatMoney(group.total)}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 pl-3 sm:pl-4 ml-2 sm:ml-4 border-l-2 border-emerald-100 dark:border-emerald-900/50 space-y-2">
                        {group.debts.map(debt => {
                          const isBusy = settlingDebtId === debt.id;
                          return (
                            <div
                              key={debt.id}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-2.5 border-t border-slate-100 dark:border-slate-800/80"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                                    {debt.description}
                                  </p>
                                  <span className="sm:hidden text-xs font-bold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                                    {formatMoney(debt.amount)}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  <span>{debt.category}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{debt.dueDate ? `Vence ${debt.dueDate}` : debt.date}</span>
                                  {debt.installmentNumber && debt.totalInstallments && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>
                                        Parcela {debt.installmentNumber}/{debt.totalInstallments}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center justify-end gap-2 shrink-0">
                                <span className="hidden sm:inline text-xs font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                  {formatMoney(debt.amount)}
                                </span>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => onOpenPaymentForDebt(debt)}
                                  className="min-h-[34px] px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1 shadow-xs active:scale-95"
                                >
                                  <DollarSign className="w-3.5 h-3.5" />
                                  <span>Receber</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleQuickMarkPaid(debt)}
                                  className="min-h-[34px] px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1 shadow-xs active:scale-95"
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                  )}
                                  <span>{isBusy ? 'Salvando...' : 'Pago'}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* 3. SALDO LÍQUIDO FAMILIAR */}
          {topic === 'balance' && (
            <>
              {memberBalances.length === 0 ? (
                <div className="text-center py-10 space-y-2">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Nenhum membro cadastrado além de você
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Adicione familiares ou contatos na aba Pessoas para acompanhar os saldos individuais.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {memberBalances.map(member => {
                    const hasDebts = member.debts.length > 0;
                    const isExpanded = !!expandedMembers[member.phone];

                    return (
                      <div key={member.phone} className="py-3.5 first:pt-0 last:pb-0">
                        <button
                          type="button"
                          onClick={() => hasDebts && toggleMember(member.phone)}
                          className={`w-full min-h-[48px] flex items-center justify-between gap-3 text-left rounded-xl px-2 py-1.5 -mx-2 transition-colors ${
                            hasDebts
                              ? 'hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer'
                              : 'cursor-default'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <UserAvatar
                              avatar={member.avatar}
                              name={member.name}
                              className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                              textClassName="text-lg"
                            />
                            <div className="min-w-0">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {member.name}
                              </h4>
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                <span className="font-mono">{member.phone}</span>
                                {hasDebts ? (
                                  <>
                                    {member.theyOweMe > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="text-emerald-600 dark:text-emerald-400">
                                          Te deve {formatMoney(member.theyOweMe)}
                                        </span>
                                      </>
                                    )}
                                    {member.iOweThem > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="text-red-600 dark:text-red-400">
                                          Você deve {formatMoney(member.iOweThem)}
                                        </span>
                                      </>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Sem pendências</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-sm font-black tabular-nums ${
                                member.net > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : member.net < 0
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {member.net > 0
                                ? `+ ${formatMoney(member.net)}`
                                : member.net < 0
                                ? `- ${formatMoney(Math.abs(member.net))}`
                                : 'R$ 0,00'}
                            </span>
                            {hasDebts && (
                              <span className="text-slate-400">
                                {isExpanded ? (
                                  <ChevronDown className="w-4 h-4" />
                                ) : (
                                  <ChevronRight className="w-4 h-4" />
                                )}
                              </span>
                            )}
                          </div>
                        </button>

                        {hasDebts && isExpanded && (
                          <div className="mt-2 pl-3 sm:pl-4 ml-2 sm:ml-4 border-l-2 border-slate-200 dark:border-slate-700 space-y-2">
                            {member.debts.map(debt => {
                              const iOwe = phonesMatch(debt.debtorPhone, currentUser.phone);
                              const isBusy = settlingDebtId === debt.id;
                              return (
                                <div
                                  key={debt.id}
                                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-2.5 border-t border-slate-100 dark:border-slate-800/80"
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                                        {debt.description}
                                      </p>
                                      <span
                                        className={`sm:hidden text-xs font-bold tabular-nums shrink-0 ${
                                          iOwe
                                            ? 'text-red-600 dark:text-red-400'
                                            : 'text-emerald-600 dark:text-emerald-400'
                                        }`}
                                      >
                                        {iOwe ? `- ${formatMoney(debt.amount)}` : `+ ${formatMoney(debt.amount)}`}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                      <span>{iOwe ? 'Você deve' : 'Te deve'}</span>
                                      <span aria-hidden="true">·</span>
                                      <span>{debt.dueDate ? `Vence ${debt.dueDate}` : debt.date}</span>
                                    </div>
                                  </div>
                                  <div className="flex items-center justify-end gap-2 shrink-0">
                                    <span
                                      className={`hidden sm:inline text-xs font-bold tabular-nums shrink-0 ${
                                        iOwe
                                          ? 'text-red-600 dark:text-red-400'
                                          : 'text-emerald-600 dark:text-emerald-400'
                                      }`}
                                    >
                                      {iOwe ? `- ${formatMoney(debt.amount)}` : `+ ${formatMoney(debt.amount)}`}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => onOpenPaymentForDebt(debt)}
                                      className={`min-h-[34px] px-3 py-1.5 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1 shadow-xs active:scale-95 ${
                                        iOwe
                                          ? 'bg-teal-600 hover:bg-teal-700'
                                          : 'bg-blue-600 hover:bg-blue-700'
                                      }`}
                                    >
                                      <DollarSign className="w-3.5 h-3.5" />
                                      <span>{iOwe ? 'Pagar' : 'Receber'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleQuickMarkPaid(debt)}
                                      className="min-h-[34px] px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1 shadow-xs active:scale-95"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                      )}
                                      <span>{isBusy ? 'Salvando...' : 'Pago'}</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
