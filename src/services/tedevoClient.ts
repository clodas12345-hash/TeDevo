import { IS_OFFLINE_PREVIEW, buildOnlineApiUrl } from './appRuntime';
import { offlinePreviewDb, AppSnapshot } from './offlinePreviewDb';
import { User, Debt, PhoneChangeRequest } from '../types';

export type AuthError = Error & { requiresReauth?: boolean; isNetworkError?: boolean };

async function onlineFetchJson<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const netErr: AuthError = new Error(
      'Sem conexão com a internet. O aplicativo APK requer conexão 100% online.'
    );
    netErr.isNetworkError = true;
    throw netErr;
  }

  const { token, headers, ...rest } = options;
  const mergedHeaders: Record<string, string> = {
    'X-Requested-With': 'TeDevo',
    'Cache-Control': 'no-cache',
    ...((headers as Record<string, string>) || {})
  };
  if (token) {
    mergedHeaders['Authorization'] = `Bearer ${token}`;
  }
  if (rest.body && !mergedHeaders['Content-Type']) {
    mergedHeaders['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(buildOnlineApiUrl(path), {
      ...rest,
      cache: 'no-store',
      headers: mergedHeaders
    });
  } catch (err: any) {
    if (IS_OFFLINE_PREVIEW) {
      // Fallback gracefully to offline preview local DB if online backend is offline
      return handleOfflinePreviewFallback<T>(path, rest.method || 'GET', rest.body);
    }
    const netErr: AuthError = new Error(
      'Não foi possível conectar ao servidor online do TeDevo. Verifique sua internet.'
    );
    netErr.isNetworkError = true;
    throw netErr;
  }

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (IS_OFFLINE_PREVIEW || text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
      return handleOfflinePreviewFallback<T>(path, rest.method || 'GET', rest.body);
    }
  }

  if (!res.ok) {
    const err: AuthError = new Error(data?.error || 'Erro ao comunicar com o servidor online.');
    err.requiresReauth = Boolean(data?.requiresReauth);
    throw err;
  }
  return data as T;
}

function handleOfflinePreviewFallback<T>(path: string, method: string, body?: BodyInit | null): T {
  const parsedBody = body && typeof body === 'string' ? JSON.parse(body) : {};
  const urlObj = new URL(path, 'https://tedevo.local');
  const pathname = urlObj.pathname;
  const query = urlObj.searchParams;

  if (pathname === '/api/data' && method === 'GET') {
    return offlinePreviewDb.getData() as unknown as T;
  }
  if (pathname === '/api/auth/check-phone') {
    const phone = query.get('phone') || '';
    return offlinePreviewDb.checkPhone(phone) as unknown as T;
  }
  if (pathname === '/api/auth/login' && method === 'POST') {
    return offlinePreviewDb.login(parsedBody) as unknown as T;
  }
  if (pathname === '/api/auth/session') {
    return { authenticated: true } as unknown as T;
  }
  if (pathname === '/api/debts' && method === 'POST') {
    return offlinePreviewDb.addDebt(parsedBody) as unknown as T;
  }
  if (pathname.startsWith('/api/debts/') && pathname.endsWith('/status')) {
    const debtId = pathname.split('/')[3];
    return offlinePreviewDb.confirmDebt(debtId, parsedBody.status, parsedBody.userPhone) as unknown as T;
  }
  if (pathname === '/api/payments' && method === 'POST') {
    return offlinePreviewDb.addPayment(parsedBody) as unknown as T;
  }
  if (pathname.startsWith('/api/notifications/') && pathname.endsWith('/read')) {
    const notifId = pathname.split('/')[3];
    return offlinePreviewDb.markNotificationRead(notifId) as unknown as T;
  }
  if (pathname === '/api/recurring' && method === 'POST') {
    return offlinePreviewDb.addRecurring(parsedBody) as unknown as T;
  }
  if (pathname === '/api/users' && method === 'POST') {
    return offlinePreviewDb.addUser(parsedBody) as unknown as T;
  }
  if (pathname.startsWith('/api/users/') && pathname.endsWith('/delete')) {
    const phone = decodeURIComponent(pathname.split('/')[3]);
    return offlinePreviewDb.deleteUser(phone, parsedBody.deleteDebts, parsedBody.userId) as unknown as T;
  }
  if (pathname.startsWith('/api/users/')) {
    const phone = decodeURIComponent(pathname.split('/')[3]);
    if (method === 'DELETE') {
      const deleteDebts = query.get('deleteDebts') === 'true';
      const userId = query.get('userId') || undefined;
      return offlinePreviewDb.deleteUser(phone, deleteDebts, userId) as unknown as T;
    }
    if (method === 'PUT') {
      return offlinePreviewDb.updateUser(phone, parsedBody, parsedBody.actorPhone || phone) as unknown as T;
    }
  }
  if (pathname === '/api/profile-updates' && method === 'POST') {
    return offlinePreviewDb.sendProfileUpdate(parsedBody) as unknown as T;
  }
  if (pathname.startsWith('/api/profile-updates/') && pathname.endsWith('/respond')) {
    const id = pathname.split('/')[3];
    return offlinePreviewDb.respondProfileUpdate(id, parsedBody.action, parsedBody.actorPhone || '') as unknown as T;
  }
  if (pathname === '/api/phone-changes' && method === 'POST') {
    return offlinePreviewDb.requestPhoneChange(parsedBody.newPhone, parsedBody.actorPhone || '') as unknown as T;
  }
  if (pathname.startsWith('/api/phone-changes/') && pathname.endsWith('/respond')) {
    const id = pathname.split('/')[3];
    return offlinePreviewDb.respondPhoneChange(id, parsedBody.action, parsedBody.actorPhone || '') as unknown as T;
  }
  if (pathname === '/api/debts/auto-reminders') {
    if (method === 'PUT') {
      return offlinePreviewDb.saveAutoReminder(parsedBody) as unknown as T;
    }
    const phone = query.get('phone') || '';
    return { creditorPhone: phone, enabled: false, frequencyHours: 24, includeUnconfirmed: true, onlyNearOrOverdue: false } as unknown as T;
  }
  if (pathname === '/api/debts/send-reminders' && method === 'POST') {
    return offlinePreviewDb.dispatchLocalReminders(parsedBody) as unknown as T;
  }
  if (pathname === '/api/push/vapid-public-key') {
    return { publicKey: null } as unknown as T;
  }
  if (pathname === '/api/push/subscribe') {
    return { success: true } as unknown as T;
  }

  return offlinePreviewDb.getData() as unknown as T;
}

export const tedevoClient = {
  async getData(): Promise<AppSnapshot> {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.getData();
    }
    return onlineFetchJson<AppSnapshot>('/api/data');
  },

  async checkPhone(phone: string) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.checkPhone(phone);
    }
    return onlineFetchJson<{
      exists: boolean;
      name?: string;
      phone?: string;
      hasPendingDebts?: boolean;
      debtsCount?: number;
      totalOwed?: number;
      totalReceivable?: number;
    }>(`/api/auth/check-phone?phone=${encodeURIComponent(phone)}`);
  },

  async login(payload: { phone: string; pin: string; name?: string }) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.login(payload);
    }
    return onlineFetchJson<User & { authToken?: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  logout() {
    if (IS_OFFLINE_PREVIEW) {
      offlinePreviewDb.logout();
    }
  },

  async checkSession(expectedPhone: string, token?: string | null): Promise<boolean> {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.checkSession(expectedPhone);
    }
    const info = await onlineFetchJson<{ authenticated: boolean; phone: string | null }>(
      '/api/auth/session',
      { token }
    );
    const cleanCurrent = expectedPhone.replace(/\D/g, '');
    return Boolean(info.authenticated && info.phone === cleanCurrent);
  },

  async addDebt(payload: {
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
  }): Promise<Debt> {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.addDebt(payload);
    }
    return onlineFetchJson<Debt>('/api/debts', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async confirmDebt(debtId: string, status: 'confirmed' | 'rejected', userPhone: string) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.confirmDebt(debtId, status, userPhone);
    }
    return onlineFetchJson<Debt>(`/api/debts/${encodeURIComponent(debtId)}/status`, {
      method: 'POST',
      body: JSON.stringify({ status, userPhone })
    });
  },

  async addPayment(payload: {
    debtId?: string;
    payerPhone: string;
    receiverPhone: string;
    amount: number;
    note?: string;
  }) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.addPayment(payload);
    }
    return onlineFetchJson('/api/payments', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async markNotificationRead(notifId: string) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.markNotificationRead(notifId);
    }
    return onlineFetchJson(`/api/notifications/${encodeURIComponent(notifId)}/read`, {
      method: 'POST'
    });
  },

  async addRecurring(payload: {
    title: string;
    amount: number;
    frequencyDays: number;
    description: string;
    targetPhone: string;
    creatorPhone: string;
    isInstallment?: boolean;
    installmentsCount?: number;
    amountMode?: 'total' | 'per_installment';
    firstDueDate?: string;
    role?: 'i_am_debtor' | 'i_am_creditor';
  }) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.addRecurring(payload);
    }
    return onlineFetchJson('/api/recurring', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async deleteUser(phone: string, deleteDebts: boolean = true, userId?: string) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.deleteUser(phone, deleteDebts, userId);
    }
    const query = new URLSearchParams({
      deleteDebts: String(deleteDebts),
      ...(userId ? { userId } : {})
    }).toString();

    try {
      return await onlineFetchJson<AppSnapshot & { success: boolean }>(
        `/api/users/${encodeURIComponent(phone)}?${query}`,
        { method: 'DELETE' }
      );
    } catch (err: any) {
      if (err?.isNetworkError) throw err;
      return onlineFetchJson<AppSnapshot & { success: boolean }>(
        `/api/users/${encodeURIComponent(phone)}/delete`,
        {
          method: 'POST',
          body: JSON.stringify({ deleteDebts, userId })
        }
      );
    }
  },

  async addUser(user: { name: string; phone: string; avatar?: string; pixKey?: string }) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.addUser(user);
    }
    return onlineFetchJson<{ success: boolean; user: User }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(user)
    });
  },

  async updateUser(
    phone: string,
    updates: { name?: string; avatar?: string; pixKey?: string },
    token?: string | null,
    actorPhone?: string
  ) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.updateUser(phone, updates, actorPhone || phone);
    }
    return onlineFetchJson<{ success: boolean; user: User }>(
      `/api/users/${encodeURIComponent(phone)}`,
      {
        method: 'PUT',
        token,
        body: JSON.stringify(updates)
      }
    );
  },

  async sendProfileUpdate(
    payload: {
      targetPhone: string;
      senderPhone: string;
      proposedName?: string;
      proposedAvatar?: string;
      proposedPixKey?: string;
      note?: string;
    },
    token?: string | null
  ) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.sendProfileUpdate(payload);
    }
    return onlineFetchJson('/api/profile-updates', {
      method: 'POST',
      token,
      body: JSON.stringify(payload)
    });
  },

  async respondProfileUpdate(
    id: string,
    action: 'accept' | 'reject',
    token?: string | null,
    actorPhone?: string
  ) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.respondProfileUpdate(id, action, actorPhone || '');
    }
    return onlineFetchJson<{ success: boolean; user: User }>(
      `/api/profile-updates/${encodeURIComponent(id)}/respond`,
      {
        method: 'POST',
        token,
        body: JSON.stringify({ action })
      }
    );
  },

  async requestPhoneChange(
    newPhone: string,
    token?: string | null,
    actorPhone?: string
  ): Promise<{
    status: 'pending' | 'completed';
    phoneChangeRequest?: PhoneChangeRequest;
    user?: User;
    authToken?: string;
  }> {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.requestPhoneChange(newPhone, actorPhone || '');
    }
    return onlineFetchJson('/api/phone-changes', {
      method: 'POST',
      token,
      body: JSON.stringify({ newPhone })
    });
  },

  async respondPhoneChange(
    id: string,
    action: 'accept' | 'reject',
    token?: string | null,
    actorPhone?: string
  ) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.respondPhoneChange(id, action, actorPhone || '');
    }
    return onlineFetchJson(`/api/phone-changes/${encodeURIComponent(id)}/respond`, {
      method: 'POST',
      token,
      body: JSON.stringify({ action })
    });
  },

  async saveAutoReminder(
    payload: {
      creditorPhone: string;
      enabled: boolean;
      frequencyHours: number;
      includeUnconfirmed: boolean;
      onlyNearOrOverdue: boolean;
      runImmediately?: boolean;
    },
    token?: string | null
  ) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.saveAutoReminder(payload);
    }
    return onlineFetchJson<{ sentCount: number; pushDeliveredCount: number }>(
      '/api/debts/auto-reminders',
      {
        method: 'PUT',
        token,
        body: JSON.stringify(payload)
      }
    );
  },

  async sendDebtReminders(
    payload: {
      creditorPhone: string;
      debtId?: string;
      includeUnconfirmed?: boolean;
    },
    token?: string | null
  ) {
    if (IS_OFFLINE_PREVIEW) {
      return offlinePreviewDb.dispatchLocalReminders({
        ...payload,
        isAutomatic: false
      });
    }
    return onlineFetchJson<{ sentCount: number; pushDeliveredCount: number }>(
      '/api/debts/send-reminders',
      {
        method: 'POST',
        token,
        body: JSON.stringify(payload)
      }
    );
  },

  async getVapidPublicKey(): Promise<string | null> {
    if (IS_OFFLINE_PREVIEW) {
      return null;
    }
    const res = await onlineFetchJson<{ publicKey?: string }>('/api/push/vapid-public-key');
    return res.publicKey || null;
  },

  async subscribePush(phone: string, subscription: unknown) {
    if (IS_OFFLINE_PREVIEW) {
      return { success: false };
    }
    return onlineFetchJson('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ phone, subscription })
    });
  }
};
