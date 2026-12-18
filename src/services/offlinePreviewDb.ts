import {
  User,
  Debt,
  Payment,
  NotificationItem,
  RecurringItem,
  ProfileUpdateRequest,
  PhoneChangeRequest,
  AutoReminderConfig,
  ApkUpdateInfo
} from '../types';
import { normalizePhone, isApkUpdateAdmin, ADMIN_APK_UPDATE_PHONE } from '../utils/phone';

const PREVIEW_DB_KEY = 'tedevo_preview_offline_db_v1';
const PREVIEW_SESSION_KEY = 'tedevo_preview_offline_session_v1';

interface StoredUser extends User {
  pin: string;
}

export interface AppSnapshot {
  users: User[];
  debts: Debt[];
  payments: Payment[];
  notifications: NotificationItem[];
  recurring: RecurringItem[];
  profileUpdates: ProfileUpdateRequest[];
  phoneChangeRequests: PhoneChangeRequest[];
  autoReminderConfigs: AutoReminderConfig[];
  apkUpdate?: ApkUpdateInfo;
}

interface OfflineDbState {
  users: StoredUser[];
  debts: Debt[];
  payments: Payment[];
  notifications: NotificationItem[];
  recurring: RecurringItem[];
  profileUpdates: ProfileUpdateRequest[];
  phoneChangeRequests: PhoneChangeRequest[];
  autoReminderConfigs: AutoReminderConfig[];
  reminderHistory: Record<string, string>;
  apkUpdate?: ApkUpdateInfo;
}

function createInitialOfflineDb(): OfflineDbState {
  return {
    users: [],
    debts: [],
    payments: [],
    notifications: [],
    recurring: [],
    profileUpdates: [],
    phoneChangeRequests: [],
    autoReminderConfigs: [],
    reminderHistory: {},
    apkUpdate: undefined
  };
}

function sanitizeUser(u: StoredUser): User {
  const { pin: _pin, ...safe } = u;
  return safe;
}

function sanitizeAvatar(avatar: unknown): string | undefined {
  if (typeof avatar !== 'string') return undefined;
  const trimmed = avatar.trim();
  if (!trimmed) return undefined;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  if (/^https:\/\/[^\s<>"]+$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.length <= 16 && !/[<>:]/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function loadOfflineDb(): OfflineDbState {
  try {
    const raw = localStorage.getItem(PREVIEW_DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        users: (parsed.users || []).map((u: StoredUser) => ({ ...u, phone: normalizePhone(u.phone) })),
        debts: (parsed.debts || []).map((d: Debt) => ({
          ...d,
          creatorPhone: normalizePhone(d.creatorPhone),
          creditorPhone: normalizePhone(d.creditorPhone),
          debtorPhone: normalizePhone(d.debtorPhone),
          sharedPhones: Array.isArray(d.sharedPhones) ? d.sharedPhones.map(normalizePhone).filter(Boolean) : []
        })),
        payments: (parsed.payments || []).map((p: Payment) => ({
          ...p,
          payerPhone: normalizePhone(p.payerPhone),
          receiverPhone: normalizePhone(p.receiverPhone)
        })),
        notifications: (parsed.notifications || []).map((n: NotificationItem) => ({
          ...n,
          recipientPhone: normalizePhone(n.recipientPhone),
          senderPhone: normalizePhone(n.senderPhone)
        })),
        recurring: (parsed.recurring || []).map((r: RecurringItem) => ({
          ...r,
          creatorPhone: normalizePhone(r.creatorPhone),
          targetPhone: normalizePhone(r.targetPhone)
        })),
        profileUpdates: parsed.profileUpdates || [],
        phoneChangeRequests: parsed.phoneChangeRequests || [],
        autoReminderConfigs: parsed.autoReminderConfigs || [],
        reminderHistory: parsed.reminderHistory || {},
        apkUpdate: parsed.apkUpdate || undefined
      };
    }
  } catch {
    // Fallback to initial seed
  }
  const initial = createInitialOfflineDb();
  saveOfflineDb(initial);
  return initial;
}

function saveOfflineDb(db: OfflineDbState) {
  localStorage.setItem(PREVIEW_DB_KEY, JSON.stringify(db));
}

function getPreviewAuthPhone(): string | null {
  try {
    const raw = localStorage.getItem(PREVIEW_SESSION_KEY);
    return raw ? normalizePhone(raw) : null;
  } catch {
    return null;
  }
}

function setPreviewAuthPhone(phone: string | null) {
  if (phone) {
    localStorage.setItem(PREVIEW_SESSION_KEY, normalizePhone(phone));
  } else {
    localStorage.removeItem(PREVIEW_SESSION_KEY);
  }
}

function isNearOrOverdue(dueDateStr?: string): boolean {
  if (!dueDateStr) return true;
  const dueMs = new Date(dueDateStr + 'T23:59:59').getTime();
  if (isNaN(dueMs)) return true;
  return dueMs <= Date.now() + 3 * 86400000;
}

function getInvolvedCounterparties(db: OfflineDbState, oldPhone: string): string[] {
  const cleanOld = normalizePhone(oldPhone);
  const counterparties = new Set<string>();
  const existingUsersSet = new Set(db.users.map(u => normalizePhone(u.phone)));

  db.debts.forEach(d => {
    if (d.status === 'rejected') return;
    const debtor = normalizePhone(d.debtorPhone);
    const creditor = normalizePhone(d.creditorPhone);
    const creator = normalizePhone(d.creatorPhone);
    if (debtor === cleanOld || creditor === cleanOld || creator === cleanOld) {
      [debtor, creditor, creator].forEach(p => {
        if (p && p !== cleanOld && existingUsersSet.has(p)) {
          counterparties.add(p);
        }
      });
    }
  });

  db.recurring.forEach(r => {
    const creator = normalizePhone(r.creatorPhone);
    const target = normalizePhone(r.targetPhone);
    if (creator === cleanOld && target && target !== cleanOld && existingUsersSet.has(target)) {
      counterparties.add(target);
    }
    if (target === cleanOld && creator && creator !== cleanOld && existingUsersSet.has(creator)) {
      counterparties.add(creator);
    }
  });

  return Array.from(counterparties);
}

function migrateMemberPhone(db: OfflineDbState, oldPhone: string, newPhone: string): StoredUser | null {
  const cleanOld = normalizePhone(oldPhone);
  const cleanNew = normalizePhone(newPhone);
  const targetUser = db.users.find(u => normalizePhone(u.phone) === cleanOld);
  if (!targetUser) return null;

  const placeholder = db.users.find(
    u => normalizePhone(u.phone) === cleanNew && u.id !== targetUser.id && !u.pin
  );
  if (placeholder) {
    if (!targetUser.pixKey && placeholder.pixKey) targetUser.pixKey = placeholder.pixKey;
    if ((!targetUser.avatar || targetUser.avatar === '👤') && placeholder.avatar) {
      targetUser.avatar = placeholder.avatar;
    }
    db.users = db.users.filter(u => u.id !== placeholder.id);
  }

  targetUser.phone = cleanNew;
  const swap = (val: string) => (normalizePhone(val) === cleanOld ? cleanNew : val);

  db.debts.forEach(d => {
    d.creatorPhone = swap(d.creatorPhone);
    d.creditorPhone = swap(d.creditorPhone);
    d.debtorPhone = swap(d.debtorPhone);
    if (Array.isArray(d.sharedPhones)) {
      d.sharedPhones = d.sharedPhones.map(swap);
    }
  });

  db.payments.forEach(p => {
    p.payerPhone = swap(p.payerPhone);
    p.receiverPhone = swap(p.receiverPhone);
  });

  db.recurring.forEach(r => {
    r.creatorPhone = swap(r.creatorPhone);
    r.targetPhone = swap(r.targetPhone);
  });

  db.notifications.forEach(n => {
    n.recipientPhone = swap(n.recipientPhone);
    n.senderPhone = swap(n.senderPhone);
  });

  db.profileUpdates.forEach(pu => {
    pu.targetPhone = swap(pu.targetPhone);
    pu.senderPhone = swap(pu.senderPhone);
  });

  db.autoReminderConfigs.forEach(c => {
    c.creditorPhone = swap(c.creditorPhone);
  });

  const nextHistory: Record<string, string> = {};
  Object.entries(db.reminderHistory || {}).forEach(([k, v]) => {
    const [c, d] = k.split(':');
    nextHistory[`${swap(c)}:${swap(d)}`] = v;
  });
  db.reminderHistory = nextHistory;

  return targetUser;
}

export const offlinePreviewDb = {
  getData(): AppSnapshot {
    const db = loadOfflineDb();
    return {
      users: db.users.map(sanitizeUser),
      debts: db.debts,
      payments: db.payments,
      notifications: db.notifications,
      recurring: db.recurring,
      profileUpdates: db.profileUpdates,
      phoneChangeRequests: db.phoneChangeRequests,
      autoReminderConfigs: db.autoReminderConfigs,
      apkUpdate: db.apkUpdate
    };
  },

  checkPhone(phone: string) {
    const clean = normalizePhone(phone);
    if (!clean) return { exists: false };
    const db = loadOfflineDb();
    const user = db.users.find(u => normalizePhone(u.phone) === clean);

    const debtsOwed = db.debts.filter(
      d => normalizePhone(d.debtorPhone) === clean && d.status !== 'settled'
    );
    const debtsToReceive = db.debts.filter(
      d =>
        normalizePhone(d.creditorPhone) === clean &&
        normalizePhone(d.debtorPhone) !== clean &&
        d.status !== 'settled'
    );
    const totalOwed = debtsOwed.reduce((acc, d) => acc + d.amount, 0);
    const totalReceivable = debtsToReceive.reduce((acc, d) => acc + d.amount, 0);

    if (user) {
      return {
        exists: true,
        name: user.name,
        phone: user.phone,
        totalOwed,
        totalReceivable,
        debtsCount: debtsOwed.length + debtsToReceive.length
      };
    }

    if (debtsOwed.length > 0 || debtsToReceive.length > 0) {
      return {
        exists: false,
        hasPendingDebts: true,
        totalOwed,
        totalReceivable,
        debtsCount: debtsOwed.length + debtsToReceive.length
      };
    }

    return { exists: false };
  },

  login(payload: { phone: string; pin: string; name?: string }): User & { authToken: string } {
    const db = loadOfflineDb();
    const clean = normalizePhone(payload.phone);
    if (!clean || clean.length < 8) {
      throw new Error('Número de telefone inválido.');
    }
    if (typeof payload.pin !== 'string' || payload.pin.trim().length < 4) {
      throw new Error('Informe um PIN com pelo menos 4 dígitos.');
    }

    let user = db.users.find(u => normalizePhone(u.phone) === clean);
    if (!user) {
      user = {
        id: Date.now().toString(),
        name: payload.name && payload.name.trim() ? payload.name.trim() : 'Usuário',
        phone: clean,
        pin: payload.pin.trim(),
        avatar: '👤'
      };
      db.users.push(user);
      saveOfflineDb(db);
    } else {
      if (user.pin && user.pin !== payload.pin.trim()) {
        throw new Error('Senha incorreta para este número de telefone.');
      }
      if (!user.pin && payload.pin.trim()) {
        user.pin = payload.pin.trim();
        saveOfflineDb(db);
      }
      if (
        payload.name &&
        payload.name.trim() &&
        payload.name.trim() !== 'Usuário' &&
        payload.name.trim() !== user.name
      ) {
        user.name = payload.name.trim();
        saveOfflineDb(db);
      }
    }

    setPreviewAuthPhone(user.phone);
    return {
      ...sanitizeUser(user),
      authToken: `offline_preview_${user.phone}`
    };
  },

  logout() {
    setPreviewAuthPhone(null);
  },

  checkSession(expectedPhone: string): boolean {
    const active = getPreviewAuthPhone();
    return Boolean(active && active === normalizePhone(expectedPhone));
  },

  addDebt(payload: {
    creatorPhone: string;
    creditorPhone: string;
    debtorPhone: string;
    amount: number;
    description: string;
    category: string;
    dueDate?: string;
    sharedPhones?: string[];
    isInstallment?: boolean;
    installmentsCount?: number;
    installmentFrequency?: 'monthly' | 'biweekly';
  }): Debt {
    const db = loadOfflineDb();
    const cleanCreator = normalizePhone(payload.creatorPhone);
    const cleanCreditor = normalizePhone(payload.creditorPhone);
    const cleanDebtor = normalizePhone(payload.debtorPhone);
    const cleanSharedRaw = Array.isArray(payload.sharedPhones)
      ? Array.from(new Set(payload.sharedPhones.map(normalizePhone).filter(Boolean)))
      : [];

    const splitParticipants =
      cleanSharedRaw.length > 0
        ? Array.from(new Set([cleanCreditor, cleanDebtor, ...cleanSharedRaw].filter(Boolean)))
        : [];
    const isSplitPlan = splitParticipants.length > 2 || (cleanSharedRaw.length > 1 && splitParticipants.length > 1);
    const totalAmount = Number(payload.amount);

    const debtTargets: Array<{ debtor: string; shareAmount: number }> = [];
    if (isSplitPlan) {
      const otherDebtors = splitParticipants.filter(p => p !== cleanCreditor);
      const perPerson = Number((totalAmount / splitParticipants.length).toFixed(2));
      otherDebtors.forEach(p => {
        debtTargets.push({ debtor: p, shareAmount: perPerson });
      });
    } else if (cleanDebtor) {
      debtTargets.push({ debtor: cleanDebtor, shareAmount: totalAmount });
    }

    const count =
      payload.isInstallment && Number(payload.installmentsCount) > 1
        ? Math.min(Math.max(2, Number(payload.installmentsCount)), 48)
        : 1;

    const createdAll: Debt[] = [];
    const nowIso = new Date().toISOString();
    const todayStr = nowIso.split('T')[0];
    const creditorName =
      db.users.find(u => normalizePhone(u.phone) === cleanCreditor)?.name || 'Alguém';

    for (const target of debtTargets) {
      const debtorKey = target.debtor;
      const targetAmount = target.shareAmount;
      const isAutoConfirmed = debtorKey === cleanCreator || cleanCreditor === cleanCreator;
      const splitSuffix = isSplitPlan ? ` (1/${splitParticipants.length} da divisão)` : '';

      if (count > 1) {
        const parentInstallmentId = `inst_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        const baseInstAmount = Math.floor((targetAmount / count) * 100) / 100;
        const remainder = Math.round((targetAmount - baseInstAmount * count) * 100) / 100;
        const baseDate = payload.dueDate
          ? new Date(payload.dueDate + 'T00:00:00')
          : new Date(Date.now() + 30 * 86400000);
        const targetDebts: Debt[] = [];

        for (let i = 1; i <= count; i++) {
          const instDate = new Date(baseDate);
          if (payload.installmentFrequency === 'biweekly') {
            instDate.setDate(instDate.getDate() + (i - 1) * 15);
          } else {
            instDate.setMonth(instDate.getMonth() + (i - 1));
          }
          const instDueDateStr = instDate.toISOString().split('T')[0];
          const instAmount =
            i === count ? Number((baseInstAmount + remainder).toFixed(2)) : baseInstAmount;

          const newDebtItem: Debt = {
            id: `d_${Date.now()}_${i}_${Math.floor(Math.random() * 10000)}`,
            creatorPhone: cleanCreator,
            creditorPhone: cleanCreditor,
            debtorPhone: debtorKey,
            amount: instAmount,
            originalAmount: instAmount,
            description: `${payload.description}${splitSuffix} (${i}/${count})`,
            category: payload.category || 'Geral',
            date: todayStr,
            dueDate: instDueDateStr,
            status: isAutoConfirmed ? 'confirmed' : 'pending_confirmation',
            sharedPhones: cleanSharedRaw,
            installmentNumber: i,
            totalInstallments: count,
            parentInstallmentId
          };

          db.debts.push(newDebtItem);
          targetDebts.push(newDebtItem);
          createdAll.push(newDebtItem);
        }

        if (debtorKey && debtorKey !== cleanCreator) {
          db.notifications.unshift({
            id: `n_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
            recipientPhone: debtorKey,
            senderPhone: cleanCreator,
            type: 'debt_request',
            title: 'Nova Compra Parcelada Registrada',
            message: `${creditorName} registrou uma conta parcelada em ${count}x de R$ ${(targetAmount / count).toFixed(2)} (${payload.description}${splitSuffix}) com você.`,
            relatedId: targetDebts[0].id,
            read: false,
            createdAt: nowIso
          });
        }
      } else {
        const newDebt: Debt = {
          id: `d_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
          creatorPhone: cleanCreator,
          creditorPhone: cleanCreditor,
          debtorPhone: debtorKey,
          amount: targetAmount,
          originalAmount: targetAmount,
          description: `${payload.description}${splitSuffix}`,
          category: payload.category || 'Geral',
          date: todayStr,
          dueDate:
            payload.dueDate || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
          status: isAutoConfirmed ? 'confirmed' : 'pending_confirmation',
          sharedPhones: cleanSharedRaw
        };

        db.debts.push(newDebt);
        createdAll.push(newDebt);

        if (debtorKey && debtorKey !== cleanCreator) {
          db.notifications.unshift({
            id: `n_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
            recipientPhone: debtorKey,
            senderPhone: cleanCreator,
            type: 'debt_request',
            title: isSplitPlan ? 'Conta Dividida Registrada' : 'Nova Dívida Registrada',
            message: `${creditorName} registrou que você deve R$ ${targetAmount.toFixed(2)} (${payload.description}${splitSuffix}).`,
            relatedId: newDebt.id,
            read: false,
            createdAt: nowIso
          });
        }
      }
    }

    saveOfflineDb(db);
    return createdAll[0];
  },

  confirmDebt(debtId: string, status: 'confirmed' | 'rejected', userPhone: string): Debt {
    const db = loadOfflineDb();
    const debt = db.debts.find(d => d.id === debtId);
    if (!debt) throw new Error('Dívida não encontrada.');

    const cleanUser = normalizePhone(userPhone);
    debt.status = status;
    const userName = db.users.find(u => normalizePhone(u.phone) === cleanUser)?.name || 'Alguém';
    db.notifications.push({
      id: 'n_' + Date.now(),
      recipientPhone: normalizePhone(debt.creatorPhone),
      senderPhone: cleanUser,
      type: status === 'confirmed' ? 'debt_confirmed' : 'rejected',
      title: status === 'confirmed' ? 'Dívida Confirmada! ✅' : 'Dívida Recusada ❌',
      message: `${userName} ${status === 'confirmed' ? 'confirmou' : 'recusou'} a dívida "${debt.description}" (R$ ${debt.amount.toFixed(2)}).`,
      relatedId: debt.id,
      read: false,
      createdAt: new Date().toISOString()
    });
    saveOfflineDb(db);
    return debt;
  },

  addPayment(payload: {
    debtId?: string;
    payerPhone: string;
    receiverPhone: string;
    amount: number;
    note?: string;
    recordedByPhone?: string;
  }) {
    const db = loadOfflineDb();
    const cleanPayer = normalizePhone(payload.payerPhone);
    const cleanReceiver = normalizePhone(payload.receiverPhone);
    const paymentAmount = Number(payload.amount);
    const payment: Payment = {
      id: 'p_' + Date.now(),
      debtId: payload.debtId,
      payerPhone: cleanPayer,
      receiverPhone: cleanReceiver,
      amount: paymentAmount,
      date: new Date().toISOString().split('T')[0],
      note: payload.note || 'Pagamento realizado'
    };
    db.payments.push(payment);

    if (payload.debtId) {
      const debt = db.debts.find(d => d.id === payload.debtId);
      if (debt) {
        debt.amount = Math.max(0, debt.amount - paymentAmount);
        if (debt.amount === 0) {
          debt.status = 'settled';
        }
      }
    }

    const payerName = db.users.find(u => normalizePhone(u.phone) === cleanPayer)?.name || 'Alguém';
    const receiverName = db.users.find(u => normalizePhone(u.phone) === cleanReceiver)?.name || 'Alguém';
    const isRecordedByReceiver = Boolean(
      payload.recordedByPhone && normalizePhone(payload.recordedByPhone) === cleanReceiver
    );

    db.notifications.push(
      isRecordedByReceiver
        ? {
            id: 'n_' + Date.now(),
            recipientPhone: cleanPayer,
            senderPhone: cleanReceiver,
            type: 'payment_received',
            title: 'Recebimento Confirmado! ✅',
            message: `${receiverName} deu baixa no pagamento de R$ ${paymentAmount.toFixed(2)} (${payload.note || 'Recebimento/Quitação'}).`,
            relatedId: payment.id,
            read: false,
            createdAt: new Date().toISOString()
          }
        : {
            id: 'n_' + Date.now(),
            recipientPhone: cleanReceiver,
            senderPhone: cleanPayer,
            type: 'payment_received',
            title: 'Pagamento Recebido! 💸',
            message: `${payerName} efetuou um pagamento de R$ ${paymentAmount.toFixed(2)} (${payload.note || 'Quitação/Abatimento'}).`,
            relatedId: payment.id,
            read: false,
            createdAt: new Date().toISOString()
          }
    );

    saveOfflineDb(db);
    return { payment, debts: db.debts };
  },

  markNotificationRead(notifId: string) {
    const db = loadOfflineDb();
    const notif = db.notifications.find(n => n.id === notifId);
    if (notif) {
      notif.read = true;
      saveOfflineDb(db);
    }
    return { success: true };
  },

  addRecurring(payload: {
    title: string;
    amount: number;
    creatorPhone: string;
    targetPhone: string;
    frequencyDays: number;
    description: string;
    isInstallment?: boolean;
    installmentsCount?: number;
    amountMode?: 'total' | 'per_installment';
    firstDueDate?: string;
    role?: 'i_am_debtor' | 'i_am_creditor';
  }) {
    const db = loadOfflineDb();
    const cleanCreator = normalizePhone(payload.creatorPhone);
    const cleanTarget = normalizePhone(payload.targetPhone);
    const freq = Math.max(1, Number(payload.frequencyDays) || 15);
    const numAmount = Math.max(0, Number(payload.amount) || 0);
    const baseDate = payload.firstDueDate
      ? new Date(payload.firstDueDate + 'T00:00:00')
      : new Date(Date.now() + freq * 86400000);
    const baseDateStr = baseDate.toISOString().split('T')[0];

    if (payload.isInstallment) {
      const count = Math.min(Math.max(2, Number(payload.installmentsCount) || 2), 48);
      const isTotalMode = payload.amountMode === 'total';
      const totalAmount = isTotalMode ? numAmount : Number((numAmount * count).toFixed(2));
      const baseInstAmount = isTotalMode
        ? Math.floor((totalAmount / count) * 100) / 100
        : numAmount;
      const remainder = isTotalMode
        ? Math.round((totalAmount - baseInstAmount * count) * 100) / 100
        : 0;
      const displayPerInstallment = isTotalMode
        ? Number((totalAmount / count).toFixed(2))
        : numAmount;
      const itemRole: 'i_am_debtor' | 'i_am_creditor' =
        payload.role === 'i_am_creditor' ? 'i_am_creditor' : 'i_am_debtor';

      const item: RecurringItem = {
        id: 'r_' + Date.now(),
        title: payload.title,
        amount: displayPerInstallment,
        creatorPhone: cleanCreator,
        targetPhone: cleanTarget,
        frequencyDays: freq,
        nextDueDate: baseDateStr,
        description: payload.description,
        isInstallment: true,
        totalInstallments: count,
        installmentTotalAmount: totalAmount,
        role: itemRole
      };

      db.recurring.push(item);

      const parentInstallmentId = 'rec_inst_' + Date.now();
      const creditorPhone =
        itemRole === 'i_am_creditor' ? cleanCreator : cleanTarget;
      const debtorPhone =
        itemRole === 'i_am_creditor' ? cleanTarget : cleanCreator;

      for (let i = 1; i <= count; i++) {
        const instDate = new Date(baseDate);
        if (freq === 30) {
          instDate.setMonth(instDate.getMonth() + (i - 1));
        } else {
          instDate.setDate(instDate.getDate() + (i - 1) * freq);
        }
        const instDueDateStr = instDate.toISOString().split('T')[0];
        const instAmount =
          i === count ? Number((baseInstAmount + remainder).toFixed(2)) : baseInstAmount;

        db.debts.push({
          id: `d_${Date.now()}_${i}_${Math.floor(Math.random() * 1000)}`,
          creatorPhone: cleanCreator,
          creditorPhone,
          debtorPhone,
          amount: instAmount,
          originalAmount: instAmount,
          description: `${payload.title} (${i}/${count})`,
          category: 'Recorrência Parcelada',
          date: new Date().toISOString().split('T')[0],
          dueDate: instDueDateStr,
          status: 'confirmed',
          sharedPhones: [],
          installmentNumber: i,
          totalInstallments: count,
          parentInstallmentId
        });
      }

      if (debtorPhone && debtorPhone !== cleanCreator) {
        const creditorName =
          db.users.find(u => normalizePhone(u.phone) === creditorPhone)?.name || 'Alguém';
        db.notifications.push({
          id: 'n_' + Date.now() + Math.floor(Math.random() * 1000),
          recipientPhone: debtorPhone,
          senderPhone: cleanCreator,
          type: 'debt_request',
          title: 'Novo Compromisso Parcelado Agendado',
          message: `${creditorName} agendou "${payload.title}" em ${count}x de R$ ${displayPerInstallment.toFixed(2)} (a cada ${freq} dias).`,
          relatedId: item.id,
          read: false,
          createdAt: new Date().toISOString()
        });
      }

      saveOfflineDb(db);
      return item;
    }

    const item: RecurringItem = {
      id: 'r_' + Date.now(),
      title: payload.title,
      amount: numAmount,
      creatorPhone: cleanCreator,
      targetPhone: cleanTarget,
      frequencyDays: freq,
      nextDueDate: baseDateStr,
      description: payload.description
    };
    db.recurring.push(item);
    saveOfflineDb(db);
    return item;
  },

  deleteUser(phone: string, deleteDebts: boolean = true, userId?: string) {
    const db = loadOfflineDb();
    const clean = normalizePhone(phone);
    const removedUsers = db.users.filter(
      u => (clean && normalizePhone(u.phone) === clean) || (userId && u.id === userId)
    );
    const removedPhones = new Set<string>(
      [clean, ...removedUsers.map(u => normalizePhone(u.phone))].filter(Boolean)
    );

    db.users = db.users.filter(
      u => !removedPhones.has(normalizePhone(u.phone)) && (!userId || u.id !== userId)
    );
    db.autoReminderConfigs = db.autoReminderConfigs.filter(
      c => !removedPhones.has(normalizePhone(c.creditorPhone))
    );
    db.phoneChangeRequests = db.phoneChangeRequests.filter(
      pc =>
        !removedPhones.has(normalizePhone(pc.oldPhone)) &&
        !removedPhones.has(normalizePhone(pc.newPhone))
    );

    if (deleteDebts) {
      db.debts = db.debts.filter(
        d =>
          !removedPhones.has(normalizePhone(d.debtorPhone)) &&
          !removedPhones.has(normalizePhone(d.creditorPhone))
      );
      db.payments = db.payments.filter(
        p =>
          !removedPhones.has(normalizePhone(p.payerPhone)) &&
          !removedPhones.has(normalizePhone(p.receiverPhone))
      );
      db.notifications = db.notifications.filter(
        n =>
          !removedPhones.has(normalizePhone(n.recipientPhone)) &&
          !removedPhones.has(normalizePhone(n.senderPhone))
      );
      db.recurring = db.recurring.filter(
        r =>
          !removedPhones.has(normalizePhone(r.targetPhone)) &&
          !removedPhones.has(normalizePhone(r.creatorPhone))
      );
      db.profileUpdates = db.profileUpdates.filter(
        pu =>
          !removedPhones.has(normalizePhone(pu.targetPhone)) &&
          !removedPhones.has(normalizePhone(pu.senderPhone))
      );
    }

    saveOfflineDb(db);
    return {
      success: true,
      ...this.getData()
    };
  },

  addUser(user: { name: string; phone: string; avatar?: string; pixKey?: string }) {
    if (!user.phone || !user.name) {
      throw new Error('Nome e telefone são obrigatórios.');
    }
    const clean = normalizePhone(user.phone);
    const db = loadOfflineDb();
    if (db.users.some(u => normalizePhone(u.phone) === clean)) {
      throw new Error('Já existe uma pessoa cadastrada com este telefone.');
    }
    const newUser: StoredUser = {
      id: Date.now().toString(),
      name: user.name.trim(),
      phone: clean,
      pin: '',
      avatar: sanitizeAvatar(user.avatar) || '👤',
      pixKey: user.pixKey && user.pixKey.trim() ? user.pixKey.trim() : undefined
    };
    db.users.push(newUser);
    saveOfflineDb(db);
    return { success: true, user: sanitizeUser(newUser) };
  },

  updateUser(
    phone: string,
    updates: { name?: string; avatar?: string; pixKey?: string },
    actorPhone: string
  ) {
    const clean = normalizePhone(phone);
    const cleanActor = getPreviewAuthPhone() || normalizePhone(actorPhone);
    if (cleanActor !== clean) {
      throw new Error(
        'Somente o próprio membro pode alterar seu cadastro. Envie uma solicitação de atualização para ele.'
      );
    }
    const db = loadOfflineDb();
    const user = db.users.find(u => normalizePhone(u.phone) === clean);
    if (!user) throw new Error('Pessoa não encontrada.');

    if (typeof updates.name === 'string' && updates.name.trim()) {
      user.name = updates.name.trim();
    }
    const safeAvatar = sanitizeAvatar(updates.avatar);
    if (safeAvatar) {
      user.avatar = safeAvatar;
    }
    if (typeof updates.pixKey === 'string') {
      user.pixKey = updates.pixKey.trim() || undefined;
    }
    saveOfflineDb(db);
    return { success: true, user: sanitizeUser(user) };
  },

  sendProfileUpdate(payload: {
    targetPhone: string;
    senderPhone: string;
    proposedName?: string;
    proposedAvatar?: string;
    proposedPixKey?: string;
    note?: string;
  }) {
    const cleanTarget = normalizePhone(payload.targetPhone);
    const cleanSender = getPreviewAuthPhone() || normalizePhone(payload.senderPhone);
    if (!cleanTarget || !cleanSender) {
      throw new Error('Remetente e destinatário são obrigatórios.');
    }
    if (cleanTarget === cleanSender) {
      throw new Error('Para seus próprios dados, edite diretamente seu cadastro.');
    }
    const db = loadOfflineDb();
    const targetUser = db.users.find(u => normalizePhone(u.phone) === cleanTarget);
    const senderUser = db.users.find(u => normalizePhone(u.phone) === cleanSender);
    if (!targetUser) throw new Error('Membro destinatário não encontrado.');
    if (!senderUser) throw new Error('Remetente não reconhecido.');

    const safeName = payload.proposedName?.trim() || undefined;
    const safePix = payload.proposedPixKey?.trim() || undefined;
    const safeAvatar = sanitizeAvatar(payload.proposedAvatar);
    const safeNote = payload.note?.trim() || undefined;

    if (!safeName && !safePix && !safeAvatar && !safeNote) {
      throw new Error('Informe ao menos um dado ou mensagem para enviar ao membro.');
    }

    const updateReq: ProfileUpdateRequest = {
      id: 'pu_' + Date.now(),
      targetPhone: targetUser.phone,
      senderPhone: senderUser.phone,
      proposedName: safeName,
      proposedAvatar: safeAvatar,
      proposedPixKey: safePix,
      note: safeNote,
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    db.profileUpdates.unshift(updateReq);
    db.notifications.unshift({
      id: 'n_' + Date.now() + Math.floor(Math.random() * 1000),
      recipientPhone: targetUser.phone,
      senderPhone: senderUser.phone,
      type: 'profile_update_request',
      title: 'Dados enviados para atualizar seu cadastro',
      message: `${senderUser.name} enviou uma sugestão para seu cadastro.${safeNote ? ` Obs: "${safeNote}"` : ''}`,
      relatedId: updateReq.id,
      read: false,
      createdAt: new Date().toISOString()
    });
    saveOfflineDb(db);
    return { success: true, profileUpdate: updateReq };
  },

  respondProfileUpdate(id: string, action: 'accept' | 'reject', actorPhone: string) {
    const authPhone = getPreviewAuthPhone() || normalizePhone(actorPhone);
    const db = loadOfflineDb();
    const updateReq = db.profileUpdates.find(pu => pu.id === id);
    if (!updateReq) throw new Error('Solicitação de atualização não encontrada.');
    if (normalizePhone(updateReq.targetPhone) !== authPhone) {
      throw new Error('Somente o próprio membro pode aprovar ou recusar alterações no seu cadastro.');
    }
    if (updateReq.status !== 'pending') {
      throw new Error('Esta solicitação já foi respondida.');
    }
    const targetUser = db.users.find(u => normalizePhone(u.phone) === authPhone);
    if (!targetUser) throw new Error('Usuário não encontrado.');

    if (action === 'accept') {
      if (updateReq.proposedName) targetUser.name = updateReq.proposedName;
      if (updateReq.proposedAvatar) targetUser.avatar = updateReq.proposedAvatar;
      if (updateReq.proposedPixKey) targetUser.pixKey = updateReq.proposedPixKey;
      updateReq.status = 'accepted';
    } else {
      updateReq.status = 'rejected';
    }
    updateReq.respondedAt = new Date().toISOString();

    db.notifications.forEach(n => {
      if (n.relatedId === updateReq.id && normalizePhone(n.recipientPhone) === authPhone) {
        n.read = true;
      }
    });
    db.notifications.unshift({
      id: 'n_' + Date.now() + Math.floor(Math.random() * 1000),
      recipientPhone: updateReq.senderPhone,
      senderPhone: targetUser.phone,
      type: 'profile_update_response',
      title: action === 'accept' ? 'Cadastro atualizado pelo membro' : 'Sugestão de atualização recusada',
      message:
        action === 'accept'
          ? `${targetUser.name} aceitou e aplicou os dados enviados no próprio cadastro.`
          : `${targetUser.name} recusou a sugestão de atualização cadastral.`,
      relatedId: updateReq.id,
      read: false,
      createdAt: new Date().toISOString()
    });

    saveOfflineDb(db);
    return { success: true, profileUpdate: updateReq, user: sanitizeUser(targetUser) };
  },

  requestPhoneChange(newPhone: string, actorPhone: string) {
    const authPhone = getPreviewAuthPhone() || normalizePhone(actorPhone);
    const cleanNew = normalizePhone(newPhone);
    if (!cleanNew || cleanNew.length < 8) {
      throw new Error('Informe um novo número válido (mínimo 8 dígitos).');
    }
    if (cleanNew === authPhone) {
      throw new Error('O novo número precisa ser diferente do número atual.');
    }

    const db = loadOfflineDb();
    const currentUser = db.users.find(u => normalizePhone(u.phone) === authPhone);
    if (!currentUser) throw new Error('Usuário não encontrado.');

    const conflictingUser = db.users.find(
      u => normalizePhone(u.phone) === cleanNew && u.id !== currentUser.id && Boolean(u.pin)
    );
    if (conflictingUser) {
      throw new Error(`Este número já está em uso por ${conflictingUser.name}.`);
    }

    db.phoneChangeRequests.forEach(pc => {
      if (normalizePhone(pc.oldPhone) === authPhone && pc.status === 'pending') {
        pc.status = 'rejected';
        pc.completedAt = new Date().toISOString();
      }
    });

    const counterparties = getInvolvedCounterparties(db, authPhone);
    if (counterparties.length === 0) {
      const migratedUser = migrateMemberPhone(db, authPhone, cleanNew);
      if (!migratedUser) throw new Error('Usuário não encontrado.');
      setPreviewAuthPhone(migratedUser.phone);
      saveOfflineDb(db);
      return {
        status: 'completed' as const,
        user: sanitizeUser(migratedUser),
        authToken: `offline_preview_${migratedUser.phone}`
      };
    }

    const pcReq: PhoneChangeRequest = {
      id: 'pc_' + Date.now(),
      userId: currentUser.id,
      oldPhone: currentUser.phone,
      newPhone: cleanNew,
      requesterName: currentUser.name,
      approvals: counterparties.map(phone => ({ phone, status: 'pending' })),
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    db.phoneChangeRequests.unshift(pcReq);
    for (const cpPhone of counterparties) {
      db.notifications.unshift({
        id: `n_pc_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        recipientPhone: cpPhone,
        senderPhone: currentUser.phone,
        type: 'phone_change_request',
        title: 'Solicitação de Troca de Número',
        message: `${currentUser.name} (${currentUser.phone}) quer trocar o número para ${cleanNew}. Aceite para atualizar todas as contas entre vocês.`,
        relatedId: pcReq.id,
        read: false,
        createdAt: new Date().toISOString()
      });
    }

    saveOfflineDb(db);
    return { status: 'pending' as const, phoneChangeRequest: pcReq };
  },

  respondPhoneChange(id: string, action: 'accept' | 'reject', actorPhone: string) {
    const authPhone = getPreviewAuthPhone() || normalizePhone(actorPhone);
    const db = loadOfflineDb();
    const pcReq = db.phoneChangeRequests.find(pc => pc.id === id);
    if (!pcReq) throw new Error('Solicitação de troca de número não encontrada.');
    if (pcReq.status !== 'pending') {
      throw new Error('Esta solicitação de troca de número já foi encerrada.');
    }

    const approval = pcReq.approvals.find(a => normalizePhone(a.phone) === authPhone);
    if (!approval) {
      throw new Error('Você não está entre os envolvidos desta solicitação de troca de número.');
    }
    if (approval.status !== 'pending') {
      throw new Error('Você já respondeu a esta solicitação.');
    }

    const responderName = db.users.find(u => normalizePhone(u.phone) === authPhone)?.name || authPhone;
    const nowIso = new Date().toISOString();
    approval.status = action === 'accept' ? 'accepted' : 'rejected';
    approval.respondedAt = nowIso;

    db.notifications.forEach(n => {
      if (n.relatedId === pcReq.id && normalizePhone(n.recipientPhone) === authPhone) {
        n.read = true;
      }
    });

    if (action === 'reject') {
      pcReq.status = 'rejected';
      pcReq.completedAt = nowIso;
      db.notifications.unshift({
        id: `n_pc_res_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        recipientPhone: pcReq.oldPhone,
        senderPhone: authPhone,
        type: 'phone_change_response',
        title: 'Troca de número recusada',
        message: `${responderName} recusou a troca de número de ${pcReq.oldPhone} para ${pcReq.newPhone}.`,
        relatedId: pcReq.id,
        read: false,
        createdAt: nowIso
      });
      saveOfflineDb(db);
      return { success: true, phoneChangeRequest: pcReq, migrated: false };
    }

    if (pcReq.approvals.every(a => a.status === 'accepted')) {
      const migratedUser = migrateMemberPhone(db, pcReq.oldPhone, pcReq.newPhone);
      if (!migratedUser) throw new Error('Conta solicitante não encontrada.');
      pcReq.status = 'completed';
      pcReq.completedAt = nowIso;
      db.notifications.unshift({
        id: `n_pc_done_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        recipientPhone: pcReq.newPhone,
        senderPhone: authPhone,
        type: 'phone_change_response',
        title: 'Número alterado e contas atualizadas!',
        message: `Todos os envolvidos aceitaram! O número de ${pcReq.requesterName} foi atualizado de ${pcReq.oldPhone} para ${pcReq.newPhone}.`,
        relatedId: pcReq.id,
        read: false,
        createdAt: nowIso
      });
      saveOfflineDb(db);
      return { success: true, phoneChangeRequest: pcReq, migrated: true };
    }

    const acceptedCount = pcReq.approvals.filter(a => a.status === 'accepted').length;
    db.notifications.unshift({
      id: `n_pc_part_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      recipientPhone: pcReq.oldPhone,
      senderPhone: authPhone,
      type: 'phone_change_response',
      title: 'Aceite parcial na troca de número',
      message: `${responderName} aceitou sua troca para ${pcReq.newPhone} (${acceptedCount}/${pcReq.approvals.length} confirmaram).`,
      relatedId: pcReq.id,
      read: false,
      createdAt: nowIso
    });

    saveOfflineDb(db);
    return { success: true, phoneChangeRequest: pcReq, migrated: false };
  },

  dispatchLocalReminders(options: {
    creditorPhone: string;
    debtId?: string;
    includeUnconfirmed?: boolean;
    onlyNearOrOverdue?: boolean;
    cooldownHours?: number;
    isAutomatic?: boolean;
  }) {
    const db = loadOfflineDb();
    const cleanCreditor = normalizePhone(options.creditorPhone);
    const creditorName =
      db.users.find(u => normalizePhone(u.phone) === cleanCreditor)?.name || 'Um membro';
    const includeUnconfirmed = options.includeUnconfirmed ?? true;

    const matchingDebts = db.debts.filter(d => {
      if (options.debtId && d.id !== options.debtId) return false;
      if (normalizePhone(d.creditorPhone) !== cleanCreditor) return false;
      if (normalizePhone(d.debtorPhone) === cleanCreditor) return false;
      if (d.amount <= 0) return false;
      if (d.status === 'settled' || d.status === 'rejected') return false;
      if (!includeUnconfirmed && d.status !== 'confirmed') return false;
      if (options.onlyNearOrOverdue && !isNearOrOverdue(d.dueDate)) return false;
      return true;
    });

    if (matchingDebts.length === 0) {
      return { sentCount: 0, pushDeliveredCount: 0 };
    }

    const grouped = new Map<string, Debt[]>();
    matchingDebts.forEach(d => {
      const cleanDebtor = normalizePhone(d.debtorPhone);
      const list = grouped.get(cleanDebtor) || [];
      list.push(d);
      grouped.set(cleanDebtor, list);
    });

    let sentCount = 0;
    const nowIso = new Date().toISOString();

    for (const [cleanDebtor, debtorDebts] of grouped.entries()) {
      const historyKey = `${cleanCreditor}:${cleanDebtor}`;
      if (options.cooldownHours && options.cooldownHours > 0) {
        const lastIso = db.reminderHistory[historyKey];
        if (lastIso && (Date.now() - new Date(lastIso).getTime()) / 3600000 < options.cooldownHours) {
          continue;
        }
      }

      const totalPending = debtorDebts.reduce((acc, d) => acc + d.amount, 0);
      const firstDesc = debtorDebts[0].description;
      const body =
        debtorDebts.length === 1
          ? `${creditorName} lembrou da dívida "${firstDesc}" no valor de R$ ${totalPending.toFixed(2)}.`
          : `${creditorName} enviou um lembrete: ${debtorDebts.length} dívidas pendentes somando R$ ${totalPending.toFixed(2)}.`;

      db.notifications.unshift({
        id: `n_rem_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        recipientPhone: cleanDebtor,
        senderPhone: cleanCreditor,
        type: 'payment_reminder',
        title: options.isAutomatic
          ? `Lembrete automático de cobrança (${creditorName})`
          : `Lembrete de pagamento (${creditorName})`,
        message: body,
        relatedId: debtorDebts[0].id,
        read: false,
        createdAt: nowIso
      });

      db.reminderHistory[historyKey] = nowIso;
      sentCount++;
    }

    saveOfflineDb(db);
    return { sentCount, pushDeliveredCount: 0 };
  },

  saveAutoReminder(payload: {
    creditorPhone: string;
    enabled: boolean;
    frequencyHours: number;
    includeUnconfirmed: boolean;
    onlyNearOrOverdue: boolean;
    runImmediately?: boolean;
  }) {
    const db = loadOfflineDb();
    const cleanCreditor = normalizePhone(payload.creditorPhone);
    let config = db.autoReminderConfigs.find(
      c => normalizePhone(c.creditorPhone) === cleanCreditor
    );
    if (!config) {
      config = {
        creditorPhone: cleanCreditor,
        enabled: Boolean(payload.enabled),
        frequencyHours: Math.max(1, Number(payload.frequencyHours) || 24),
        includeUnconfirmed: payload.includeUnconfirmed !== false,
        onlyNearOrOverdue: Boolean(payload.onlyNearOrOverdue)
      };
      db.autoReminderConfigs.push(config);
    } else {
      config.enabled = Boolean(payload.enabled);
      config.frequencyHours = Math.max(1, Number(payload.frequencyHours) || 24);
      config.includeUnconfirmed = payload.includeUnconfirmed !== false;
      config.onlyNearOrOverdue = Boolean(payload.onlyNearOrOverdue);
    }
    saveOfflineDb(db);

    if (config.enabled && payload.runImmediately) {
      const res = this.dispatchLocalReminders({
        creditorPhone: cleanCreditor,
        includeUnconfirmed: config.includeUnconfirmed,
        onlyNearOrOverdue: config.onlyNearOrOverdue,
        cooldownHours: config.frequencyHours,
        isAutomatic: true
      });
      if (res.sentCount > 0) {
        const updatedDb = loadOfflineDb();
        const cfg = updatedDb.autoReminderConfigs.find(
          c => normalizePhone(c.creditorPhone) === cleanCreditor
        );
        if (cfg) {
          cfg.lastRunAt = new Date().toISOString();
          cfg.lastSentCount = res.sentCount;
          saveOfflineDb(updatedDb);
        }
      }
      return res;
    }

    return { sentCount: 0, pushDeliveredCount: 0 };
  },

  getApkUpdate(): { apkUpdate: ApkUpdateInfo | null } {
    const db = loadOfflineDb();
    return { apkUpdate: db.apkUpdate || null };
  },

  publishApkUpdate(payload: {
    version: string;
    message: string;
    downloadUrl: string;
    senderPhone: string;
  }): { success: boolean; apkUpdate: ApkUpdateInfo; notifiedCount: number; pushDeliveredCount: number } {
    const cleanSender = getPreviewAuthPhone() || normalizePhone(payload.senderPhone);
    if (!isApkUpdateAdmin(cleanSender)) {
      throw new Error(
        'Somente o número autorizado (11 95329-2570) pode publicar atualizações do APK.'
      );
    }

    const version = (payload.version || '').trim();
    const message = (payload.message || '').trim();
    const downloadUrl = (payload.downloadUrl || '').trim();
    if (!version || !message || !/^https?:\/\//i.test(downloadUrl)) {
      throw new Error('Informe versão, mensagem e o link completo (https://...) do APK na nuvem.');
    }

    const db = loadOfflineDb();
    const apkUpdate: ApkUpdateInfo = {
      id: 'apk_' + Date.now(),
      version,
      message,
      downloadUrl,
      publishedBy: ADMIN_APK_UPDATE_PHONE,
      publishedAt: new Date().toISOString()
    };
    db.apkUpdate = apkUpdate;

    const uniqueRecipients = new Set<string>(
      db.users.map(u => normalizePhone(u.phone)).filter(Boolean)
    );
    const nowIso = new Date().toISOString();
    let notifiedCount = 0;

    uniqueRecipients.forEach(recipientPhone => {
      db.notifications.unshift({
        id: `n_apk_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        recipientPhone,
        senderPhone: ADMIN_APK_UPDATE_PHONE,
        type: 'apk_update',
        title: `🚀 Nova Atualização do TeDevo (v${version})`,
        message: `${message} Toque para baixar a nova versão na nuvem.`,
        relatedId: apkUpdate.id,
        actionUrl: downloadUrl,
        read: false,
        createdAt: nowIso
      });
      notifiedCount++;
    });

    saveOfflineDb(db);
    return { success: true, apkUpdate, notifiedCount, pushDeliveredCount: 0 };
  }
};
