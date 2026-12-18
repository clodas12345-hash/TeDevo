import { firebaseDbService, testConnection } from './firebase';
import { AppSnapshot } from './offlinePreviewDb';
import { User, Debt, PhoneChangeRequest, ApkUpdateInfo } from '../types';
import { normalizePhone } from '../utils/phone';

export type AuthError = Error & { requiresReauth?: boolean; isNetworkError?: boolean };

export type SyncMode = 'offline_preview' | 'cloud' | 'local_fallback';

export interface SyncStatusInfo {
  mode: SyncMode;
  lastError: string | null;
  lastSyncedAt: string | null;
  serverUrl: string;
}

const syncListeners = new Set<(info: SyncStatusInfo) => void>();

let currentSyncStatus: SyncStatusInfo = {
  mode: 'cloud',
  lastError: null,
  lastSyncedAt: null,
  serverUrl: 'Firebase Firestore (Nuvem)'
};

function notifySyncStatus(partial: Partial<SyncStatusInfo>) {
  currentSyncStatus = {
    ...currentSyncStatus,
    ...partial,
    serverUrl: 'Firebase Firestore (Nuvem)'
  };
  syncListeners.forEach(fn => {
    try {
      fn(currentSyncStatus);
    } catch {
      // Ignore listener errors
    }
  });
}

function wrapCloudError(err: any): never {
  const isOffline =
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    err?.code === 'unavailable' ||
    err?.message?.toLowerCase?.().includes('offline') ||
    err?.message?.toLowerCase?.().includes('network');

  if (isOffline) {
    const msg = 'Sem conexão com a internet para sincronizar com o Firebase.';
    notifySyncStatus({ mode: 'local_fallback', lastError: msg });
    const netErr: AuthError = new Error(msg);
    netErr.isNetworkError = true;
    throw netErr;
  }

  notifySyncStatus({
    mode: 'local_fallback',
    lastError: err?.message || 'Erro ao sincronizar com o Firebase Firestore.'
  });
  throw err;
}

export const tedevoClient = {
  getSyncStatus(): SyncStatusInfo {
    return { ...currentSyncStatus };
  },

  subscribeSyncStatus(listener: (info: SyncStatusInfo) => void): () => void {
    syncListeners.add(listener);
    listener(this.getSyncStatus());
    return () => {
      syncListeners.delete(listener);
    };
  },

  setServerUrl(_rawUrl: string | null): string {
    return 'Firebase Firestore (Nuvem)';
  },

  async testCloudConnection(_customUrl?: string): Promise<{ ok: boolean; message: string; serverUrl: string }> {
    const result = await firebaseDbService.testConnection();
    if (result.ok) {
      notifySyncStatus({
        mode: 'cloud',
        lastError: null,
        lastSyncedAt: new Date().toISOString()
      });
    } else {
      notifySyncStatus({
        mode: 'local_fallback',
        lastError: result.message
      });
    }
    return {
      ok: result.ok,
      message: result.message,
      serverUrl: 'Firebase Firestore (Nuvem)'
    };
  },

  subscribeAllData(onUpdate: (data: AppSnapshot) => void, onError?: (err: any) => void): () => void {
    testConnection().catch(() => {});
    return firebaseDbService.subscribeAllData(
      data => {
        notifySyncStatus({
          mode: 'cloud',
          lastError: null,
          lastSyncedAt: new Date().toISOString()
        });
        onUpdate(data);
      },
      err => {
        notifySyncStatus({
          mode: 'local_fallback',
          lastError: err?.message || 'Erro de conexão em tempo real com o Firebase.'
        });
        onError?.(err);
      }
    );
  },

  async getData(): Promise<AppSnapshot> {
    try {
      const data = await firebaseDbService.getAllData();
      notifySyncStatus({
        mode: 'cloud',
        lastError: null,
        lastSyncedAt: new Date().toISOString()
      });
      return data;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async checkPhone(phone: string) {
    try {
      const res = await firebaseDbService.checkPhone(phone);
      notifySyncStatus({ mode: 'cloud', lastError: null });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async lookupUserByPhone(phone: string): Promise<User | null> {
    try {
      const res = await firebaseDbService.lookupUserByPhone(phone);
      notifySyncStatus({ mode: 'cloud', lastError: null });
      return res;
    } catch {
      return null;
    }
  },

  async login(payload: { phone: string; pin: string; name?: string }) {
    try {
      const res = await firebaseDbService.login(payload);
      notifySyncStatus({
        mode: 'cloud',
        lastError: null,
        lastSyncedAt: new Date().toISOString()
      });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async getPinRecoveryContext(phone: string) {
    try {
      const res = await firebaseDbService.getPinRecoveryContext(phone);
      notifySyncStatus({ mode: 'cloud', lastError: null });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async recoverPinWithVerification(payload: {
    phone: string;
    registeredName?: string;
    pixOrContactHint?: string;
    newPin: string;
  }) {
    try {
      const res = await firebaseDbService.recoverPinWithVerification(payload);
      notifySyncStatus({
        mode: 'cloud',
        lastError: null,
        lastSyncedAt: new Date().toISOString()
      });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async requestPinResetFromAdmin(payload: { phone: string; requesterName?: string }) {
    try {
      const res = await firebaseDbService.requestPinResetFromAdmin(payload);
      notifySyncStatus({ mode: 'cloud', lastError: null });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async approvePinReset(payload: {
    targetPhone: string;
    adminPhone: string;
    notificationId?: string;
  }) {
    try {
      const res = await firebaseDbService.approvePinReset(payload);
      notifySyncStatus({
        mode: 'cloud',
        lastError: null,
        lastSyncedAt: new Date().toISOString()
      });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async changeOwnPin(payload: { phone: string; currentPin: string; newPin: string }) {
    try {
      const res = await firebaseDbService.changeOwnPin(payload);
      notifySyncStatus({
        mode: 'cloud',
        lastError: null,
        lastSyncedAt: new Date().toISOString()
      });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  logout() {
    // Session handled in React state + localStorage
  },

  async checkSession(expectedPhone: string, _token?: string | null): Promise<boolean> {
    return Boolean(normalizePhone(expectedPhone));
  },

  async addDebt(payload: {
    creatorPhone: string;
    creditorPhone: string;
    debtorPhone: string;
    amount: number;
    description: string;
    category: string;
    dueDate?: string;
    originDate?: string;
    sharedPhones?: string[];
    isInstallment?: boolean;
    installmentsCount?: number;
    installmentFrequency?: 'monthly' | 'biweekly';
    isRetroactive?: boolean;
    retroactiveMode?: 'single' | 'periodic';
    retroactiveStartDate?: string;
    retroactiveEndDate?: string;
    retroactiveFrequency?: 'monthly' | 'biweekly' | 'weekly';
    retroactiveAmountMode?: 'per_period' | 'total';
    sendRetroactiveChargeNow?: boolean;
  }): Promise<Debt> {
    try {
      const res = await firebaseDbService.addDebt(payload);
      notifySyncStatus({
        mode: 'cloud',
        lastError: null,
        lastSyncedAt: new Date().toISOString()
      });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async confirmDebt(debtId: string, status: 'confirmed' | 'rejected', userPhone: string) {
    try {
      const res = await firebaseDbService.confirmDebt(debtId, status, userPhone);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async addPayment(payload: {
    debtId?: string;
    payerPhone: string;
    receiverPhone: string;
    amount: number;
    note?: string;
    recordedByPhone?: string;
  }) {
    try {
      const res = await firebaseDbService.addPayment(payload);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async markNotificationRead(notifId: string) {
    return firebaseDbService.markNotificationRead(notifId);
  },

  async deleteNotification(notifId: string) {
    return firebaseDbService.deleteNotification(notifId);
  },

  async deleteAllNotifications(userPhone: string) {
    return firebaseDbService.deleteAllNotifications(userPhone);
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
    generateRetroactive?: boolean;
    sendRetroactiveChargeNow?: boolean;
  }) {
    try {
      const res = await firebaseDbService.addRecurring(payload);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async deleteUser(phone: string, deleteDebts: boolean = true, userId?: string) {
    try {
      const res = await firebaseDbService.deleteUser(phone, deleteDebts, userId);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async addUser(user: { name: string; phone: string; avatar?: string; pixKey?: string }) {
    try {
      const res = await firebaseDbService.addUser(user);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async updateUser(
    phone: string,
    updates: { name?: string; avatar?: string; pixKey?: string },
    _token?: string | null,
    actorPhone?: string
  ) {
    try {
      const res = await firebaseDbService.updateUser(phone, updates, actorPhone);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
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
    _token?: string | null
  ) {
    try {
      const res = await firebaseDbService.sendProfileUpdate(payload);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async respondProfileUpdate(
    id: string,
    action: 'accept' | 'reject',
    _token?: string | null,
    actorPhone?: string
  ) {
    try {
      const res = await firebaseDbService.respondProfileUpdate(id, action, actorPhone || '');
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async requestPhoneChange(
    newPhone: string,
    _token?: string | null,
    actorPhone?: string
  ): Promise<{
    status: 'pending' | 'completed';
    phoneChangeRequest?: PhoneChangeRequest;
    user?: User;
    authToken?: string;
  }> {
    try {
      const res = await firebaseDbService.requestPhoneChange(newPhone, actorPhone || '');
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async respondPhoneChange(
    id: string,
    action: 'accept' | 'reject',
    _token?: string | null,
    actorPhone?: string
  ) {
    try {
      const res = await firebaseDbService.respondPhoneChange(id, action, actorPhone || '');
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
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
    _token?: string | null
  ) {
    try {
      const res = await firebaseDbService.saveAutoReminder(payload);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async sendDebtReminders(
    payload: {
      creditorPhone: string;
      debtId?: string;
      includeUnconfirmed?: boolean;
    },
    _token?: string | null
  ) {
    try {
      const res = await firebaseDbService.sendDebtReminders(payload);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async getApkUpdate(): Promise<{ apkUpdate: ApkUpdateInfo | null }> {
    return firebaseDbService.getApkUpdate();
  },

  async publishApkUpdate(
    payload: {
      version?: string;
      message?: string;
      downloadUrl: string;
      senderPhone: string;
    },
    _token?: string | null
  ): Promise<{ success: boolean; apkUpdate: ApkUpdateInfo; notifiedCount: number; pushDeliveredCount: number }> {
    try {
      const res = await firebaseDbService.publishApkUpdate(payload);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async uploadApkFile(
    file: File,
    options: {
      senderPhone: string;
      version?: string;
      onProgress?: (progressPercent: number) => void;
    }
  ): Promise<{
    downloadUrl: string;
    fileName: string;
    fileSize: number;
    storagePath: string;
    deletedOldFiles: number;
    remainingCloudFiles: number;
  }> {
    try {
      const res = await firebaseDbService.uploadApkFile(file, options);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async getApkCloudFiles(): Promise<{ count: number; files: string[]; latestUrl?: string }> {
    return firebaseDbService.getApkCloudFiles();
  },

  async downloadCloudApk(
    urlOrUploadId?: string | null,
    onProgress?: (progressPercent: number) => void
  ): Promise<{
    fileName: string;
    fileSize: number;
    chunks: Uint8Array[];
    base64Chunks?: string[];
    totalChunks: number;
  }> {
    try {
      return await firebaseDbService.downloadCloudApk(urlOrUploadId, onProgress);
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async deleteApkUpdate(
    senderPhone: string
  ): Promise<{
    success: boolean;
    deletedStorageFiles: number;
    deletedNotifications: number;
    remainingCloudFiles: number;
  }> {
    try {
      const res = await firebaseDbService.deleteApkUpdate(senderPhone);
      notifySyncStatus({ mode: 'cloud', lastError: null, lastSyncedAt: new Date().toISOString() });
      return res;
    } catch (err) {
      wrapCloudError(err);
    }
  },

  async getVapidPublicKey(): Promise<string | null> {
    return null;
  },

  async subscribePush(_phone: string, _subscription: unknown) {
    return { success: false };
  }
};
