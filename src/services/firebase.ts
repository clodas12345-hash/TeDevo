import { initializeApp, FirebaseOptions } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  enableNetwork,
  doc,
  getDoc,
  getDocs,
  getCountFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  onSnapshot,
  getDocFromServer,
  Firestore,
  Unsubscribe,
  writeBatch
} from 'firebase/firestore';
import {
  getStorage,
  ref as storageRef,
  uploadBytesResumable,
  getDownloadURL,
  deleteObject,
  listAll
} from 'firebase/storage';
type AppFirebaseConfig = FirebaseOptions & { firestoreDatabaseId: string };

const firebaseConfigModules = import.meta.glob('../../firebase-applet-config.json', { eager: true }) as Record<
  string,
  { default?: AppFirebaseConfig } & AppFirebaseConfig
>;
const loadedFirebaseConfig: AppFirebaseConfig | undefined =
  firebaseConfigModules['../../firebase-applet-config.json']?.default ||
  (firebaseConfigModules['../../firebase-applet-config.json']?.projectId
    ? firebaseConfigModules['../../firebase-applet-config.json']
    : undefined);

const firebaseConfig: AppFirebaseConfig = loadedFirebaseConfig || {
  projectId: 'adept-figure-463322-r2',
  appId: '1:743166930754:web:2c95524877bb09ee5c22db',
  apiKey: 'AIzaSyAvDwqeL3mu-vghn5GKkabuLPChw23BAww',
  authDomain: 'adept-figure-463322-r2.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-tedevo-7d8a47a2-4f24-4141-88f5-257ff7ffff58',
  storageBucket: 'adept-figure-463322-r2.firebasestorage.app',
  messagingSenderId: '743166930754'
};
import {
  User,
  Debt,
  Payment,
  NotificationItem,
  RecurringItem,
  ProfileUpdateRequest,
  PhoneChangeRequest,
  ApkUpdateInfo,
  AutoReminderConfig
} from '../types';
import { normalizePhone, phonesMatch, isApkUpdateAdmin, ADMIN_APK_UPDATE_PHONE } from '../utils/phone';
import {
  getLocalTodayIso,
  isValidIsoDate,
  addDaysIso,
  addMonthsIso,
  formatDateBr,
  formatMonthYearBr,
  buildRetroactivePeriodDates
} from '../utils/date';
import { formatBrl } from '../utils/currency';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const firebaseRuntimeConfig = {
  projectId: firebaseConfig.projectId || 'adept-figure-463322-r2',
  databaseId:
    firebaseConfig.firestoreDatabaseId || 'ai-studio-tedevo-7d8a47a2-4f24-4141-88f5-257ff7ffff58',
  apiKey: firebaseConfig.apiKey || ''
};

const APK_CHUNK_SENDER = '0000000000';
const APK_RAW_CHUNK_BYTES = 248 * 1024; // 248 KB per chunk (~338,604 chars base64, strictly under 350,000 Firestore rule limit)

function firestoreRestDocUrl(collectionName: string, docId: string): string {
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseRuntimeConfig.projectId
  )}/databases/${encodeURIComponent(firebaseRuntimeConfig.databaseId)}/documents/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;
  return firebaseRuntimeConfig.apiKey
    ? `${base}?key=${encodeURIComponent(firebaseRuntimeConfig.apiKey)}`
    : base;
}

async function firestoreRestGetStringFields(
  collectionName: string,
  docId: string,
  authToken?: string | null,
  timeoutMs: number = 5000
): Promise<Record<string, string> | null> {
  const url = firestoreRestDocUrl(collectionName, docId);
  const headers: Record<string, string> = {};
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    if (!res.ok) return null;
    const json = await res.json();
    const out: Record<string, string> = {};
    if (json && json.fields && typeof json.fields === 'object') {
      for (const [k, v] of Object.entries(json.fields as Record<string, any>)) {
        if (v && typeof v.stringValue === 'string') {
          out[k] = v.stringValue;
        }
      }
    }
    return out;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function firestoreRestPatchStringFields(
  collectionName: string,
  docId: string,
  stringFields: Record<string, string>,
  authToken?: string | null,
  timeoutMs: number = 20000
): Promise<void> {
  const url = firestoreRestDocUrl(collectionName, docId);
  const fields: Record<string, { stringValue: string }> = {};
  for (const [key, value] of Object.entries(stringFields)) {
    fields[key] = { stringValue: value };
  }
  const body = JSON.stringify({ fields });
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const maxAttempts = 4;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers,
        body,
        signal: controller.signal
      });
      clearTimeout(timer);

      if (res.ok) {
        return;
      }

      const errText = await res.text().catch(() => '');
      const status = res.status;
      // Do not retry client schema/permission rejections
      if (status === 400 || status === 403) {
        throw new Error(`Erro HTTP ${status} ao gravar ${collectionName}/${docId}: ${errText.slice(0, 200)}`);
      }
      lastError = new Error(`Falha temporária HTTP ${status}: ${errText.slice(0, 160)}`);
    } catch (err: any) {
      clearTimeout(timer);
      if (err?.message?.startsWith('Erro HTTP 400') || err?.message?.startsWith('Erro HTTP 403')) {
        throw err;
      }
      lastError =
        err?.name === 'AbortError'
          ? new Error(`Tempo esgotado (${Math.round(timeoutMs / 1000)}s) enviando parte do APK.`)
          : err instanceof Error
          ? err
          : new Error(String(err));
    }

    if (attempt < maxAttempts) {
      const delayMs = 350 * attempt;
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }

  throw lastError || new Error(`Falha ao gravar ${collectionName}/${docId} na nuvem.`);
}

async function firestoreRestDeleteDoc(
  collectionName: string,
  docId: string,
  authToken?: string | null,
  timeoutMs: number = 8000
): Promise<void> {
  const url = firestoreRestDocUrl(collectionName, docId);
  const headers: Record<string, string> = {};
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetch(url, { method: 'DELETE', headers, signal: controller.signal });
  } catch {
    // Best effort delete
  } finally {
    clearTimeout(timer);
  }
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const step = 8192;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

async function uint8ArrayToBase64Async(bytes: Uint8Array): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const blob = new Blob([bytes as unknown as BlobPart]);
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        const commaIdx = dataUrl.indexOf(',');
        resolve(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }
  return uint8ArrayToBase64(bytes);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64.trim());
  const len = binary.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Deletes all chunks for a specific uploadId using deterministic document IDs.
 * Bounded with a timeout so cleanup never stalls APK uploads.
 */
async function purgeOldApkByUploadId(oldUploadId: string, maxChunks: number = 400): Promise<void> {
  if (!oldUploadId) return;
  try {
    for (let i = 0; i < maxChunks; i += 400) {
      const batch = writeBatch(db);
      const end = Math.min(i + 400, maxChunks);
      for (let idx = i; idx < end; idx++) {
        const chunkId = `apkc_${oldUploadId}_${String(idx).padStart(4, '0')}`;
        batch.delete(doc(db, 'profileUpdates', chunkId));
      }
      await Promise.race([
        batch.commit(),
        new Promise<void>(resolve => setTimeout(resolve, 6000))
      ]);
    }
  } catch (err) {
    console.warn('purgeOldApkByUploadId warning:', err);
  }
}

/**
 * Fast purge of the active APK record and its chunks.
 * Uses direct REST GET/DELETE so cleanup never blocks upload progress.
 */
async function startBackgroundApkPurge(authToken?: string | null): Promise<{
  deletedCount: number;
  done: Promise<void>;
}> {
  let deletedCount = 0;
  let oldId = '';
  let count = 0;

  try {
    const lData = await firestoreRestGetStringFields('apkUpdates', 'latest', authToken);
    if (lData && lData.id) {
      oldId = lData.id;
      const countMatch = (lData.downloadUrl || '').match(/[?&]c=(\d+)/);
      count = countMatch ? Math.max(10, Math.min(1200, Number(countMatch[1]))) : 400;
      deletedCount = count;
      await firestoreRestDeleteDoc('apkUpdates', 'latest', authToken);
    }
  } catch (err) {
    console.warn('startBackgroundApkPurge warning:', err);
  }

  const done = oldId ? purgeOldApkByUploadId(oldId, count) : Promise.resolve();
  return { deletedCount, done };
}

async function purgeAllApkChunksAndRecords(authToken?: string | null): Promise<number> {
  const { deletedCount, done } = await startBackgroundApkPurge(authToken);
  await done;
  return deletedCount;
}
let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(
    app,
    { experimentalAutoDetectLongPolling: true },
    firebaseRuntimeConfig.databaseId
  );
} catch {
  dbInstance = getFirestore(app, firebaseRuntimeConfig.databaseId);
}
export const db = dbInstance;
export const storage = getStorage(app);
storage.maxUploadRetryTime = 15000;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email
        })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const cleaned: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      cleaned[key] = val;
    }
  }
  return cleaned as T;
}

function sanitizeUser(u: User): User {
  const { pin: _pin, ...safe } = u as User & { pin?: string };
  return safe;
}

function sanitizeAvatar(avatar: unknown): string | undefined {
  if (typeof avatar !== 'string') return undefined;
  const trimmed = avatar.trim();
  if (!trimmed) return undefined;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed.slice(0, 350000);
  }
  if (/^https:\/\/[^\s<>"]+$/.test(trimmed)) {
    return trimmed.slice(0, 500);
  }
  if (trimmed.length <= 16 && !/[<>:]/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function safeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function isNearOrOverdue(dueDateStr?: string): boolean {
  if (!dueDateStr) return true;
  const dueMs = new Date(dueDateStr + 'T23:59:59').getTime();
  if (isNaN(dueMs)) return true;
  return dueMs <= Date.now() + 3 * 86400000;
}

function isOfflineFirestoreError(error: unknown): boolean {
  const code = (error as any)?.code || '';
  const msg = String((error as any)?.message || error || '').toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('could not reach cloud firestore backend')
  );
}

let connectionTested = false;
export async function testConnection(): Promise<boolean> {
  if (connectionTested) return true;
  try {
    await enableNetwork(db).catch(() => {});
    const testDoc = doc(db, 'users', 'connection_test_sentinel');
    await getDocFromServer(testDoc);
    connectionTested = true;
    return true;
  } catch (error: any) {
    if (isOfflineFirestoreError(error)) {
      console.warn('Firebase client is offline or network is unreachable');
      return false;
    }
    connectionTested = true;
    return true;
  }
}

export interface FirestoreAppData {
  users: User[];
  debts: Debt[];
  payments: Payment[];
  notifications: NotificationItem[];
  recurring: RecurringItem[];
  profileUpdates: ProfileUpdateRequest[];
  phoneChangeRequests: PhoneChangeRequest[];
  apkUpdate: ApkUpdateInfo | undefined;
  autoReminderConfigs: AutoReminderConfig[];
}

export const firebaseDbService = {
  async testConnection(): Promise<{ ok: boolean; message: string }> {
    try {
      const snap = await getDocFromServer(doc(db, 'apkUpdates', 'latest'));
      connectionTested = true;
      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      const debtsSnap = await getDocs(query(collection(db, 'debts'), limit(1000)));
      return {
        ok: true,
        message: `Conectado ao Firebase Firestore! (${usersSnap.size} membro(s) e ${debtsSnap.size} dívida(s) na nuvem${snap.exists() ? ', atualização APK disponível' : ''}).`
      };
    } catch (err: any) {
      return {
        ok: false,
        message: err?.message || 'Não foi possível conectar ao Firebase Firestore. Verifique sua internet.'
      };
    }
  },

  async getAllData(): Promise<FirestoreAppData> {
    const fetchOnce = async (): Promise<FirestoreAppData> => {
      const [
        usersSnap,
        debtsSnap,
        paymentsSnap,
        notifsSnap,
        recurringSnap,
        profileSnap,
        phoneChangeSnap,
        apkSnap,
        reminderSnap
      ] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(500))),
        getDocs(query(collection(db, 'debts'), limit(1000))),
        getDocs(query(collection(db, 'payments'), limit(1000))),
        getDocs(query(collection(db, 'notifications'), limit(500))),
        getDocs(query(collection(db, 'recurring'), limit(200))),
        getDocs(query(collection(db, 'profileUpdates'), where('senderPhone', '!=', APK_CHUNK_SENDER), limit(200))),
        getDocs(query(collection(db, 'phoneChangeRequests'), limit(100))),
        getDocs(query(collection(db, 'apkUpdates'), limit(5))).catch(() => null),
        getDocs(query(collection(db, 'autoReminderConfigs'), limit(100)))
      ]);

      const users: User[] = [];
      usersSnap.forEach(d => users.push(sanitizeUser(d.data() as User)));

      const debts: Debt[] = [];
      debtsSnap.forEach(d => debts.push(d.data() as Debt));

      const payments: Payment[] = [];
      paymentsSnap.forEach(d => payments.push(d.data() as Payment));

      const notifications: NotificationItem[] = [];
      notifsSnap.forEach(d => notifications.push(d.data() as NotificationItem));
      notifications.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      const recurring: RecurringItem[] = [];
      recurringSnap.forEach(d => recurring.push(d.data() as RecurringItem));

      const profileUpdates: ProfileUpdateRequest[] = [];
      profileSnap.forEach(d => {
        const pu = d.data() as ProfileUpdateRequest;
        if (pu.senderPhone !== APK_CHUNK_SENDER && !pu.id?.startsWith('apkc_')) {
          profileUpdates.push(pu);
        }
      });
      profileUpdates.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      const phoneChangeRequests: PhoneChangeRequest[] = [];
      phoneChangeSnap.forEach(d => phoneChangeRequests.push(d.data() as PhoneChangeRequest));
      phoneChangeRequests.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      const autoReminderConfigs: AutoReminderConfig[] = [];
      reminderSnap.forEach(d => autoReminderConfigs.push(d.data() as AutoReminderConfig));

      let apkUpdate: ApkUpdateInfo | undefined;
      if (apkSnap && !apkSnap.empty) {
        const latestDoc = apkSnap.docs.find(d => d.id === 'latest') || apkSnap.docs[0];
        if (latestDoc) {
          apkUpdate = latestDoc.data() as ApkUpdateInfo;
        }
      }

      return {
        users,
        debts,
        payments,
        notifications,
        recurring,
        profileUpdates,
        phoneChangeRequests,
        apkUpdate,
        autoReminderConfigs
      };
    };

    try {
      return await fetchOnce();
    } catch (err) {
      if (isOfflineFirestoreError(err)) {
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          try {
            await enableNetwork(db).catch(() => {});
            await new Promise(resolve => setTimeout(resolve, 350));
            return await fetchOnce();
          } catch (retryErr) {
            if (isOfflineFirestoreError(retryErr)) {
              throw retryErr;
            }
            handleFirestoreError(retryErr, OperationType.LIST, 'appData');
          }
        }
        throw err;
      }
      handleFirestoreError(err, OperationType.LIST, 'appData');
    }
  },

  subscribeAllData(onUpdate: (data: FirestoreAppData) => void, onError?: (err: any) => void): Unsubscribe {
    const currentData: FirestoreAppData = {
      users: [],
      debts: [],
      payments: [],
      notifications: [],
      recurring: [],
      profileUpdates: [],
      phoneChangeRequests: [],
      apkUpdate: undefined,
      autoReminderConfigs: []
    };

    const emit = () => {
      onUpdate({ ...currentData });
    };

    const unsubs: Unsubscribe[] = [];
    const safeUnsub = (fn: Unsubscribe) => unsubs.push(fn);

    try {
      safeUnsub(
        onSnapshot(
          query(collection(db, 'users'), limit(500)),
          snap => {
            const list: User[] = [];
            snap.forEach(d => list.push(sanitizeUser(d.data() as User)));
            currentData.users = list;
            emit();
          },
          err => {
            onError?.(err);
          }
        )
      );

      safeUnsub(
        onSnapshot(
          query(collection(db, 'debts'), limit(1000)),
          snap => {
            const list: Debt[] = [];
            snap.forEach(d => list.push(d.data() as Debt));
            currentData.debts = list;
            emit();
          },
          err => {
            onError?.(err);
          }
        )
      );

      safeUnsub(
        onSnapshot(
          query(collection(db, 'payments'), limit(1000)),
          snap => {
            const list: Payment[] = [];
            snap.forEach(d => list.push(d.data() as Payment));
            currentData.payments = list;
            emit();
          },
          err => {
            onError?.(err);
          }
        )
      );

      safeUnsub(
        onSnapshot(
          query(collection(db, 'notifications'), limit(500)),
          snap => {
            const list: NotificationItem[] = [];
            snap.forEach(d => list.push(d.data() as NotificationItem));
            list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            currentData.notifications = list;
            emit();
          },
          err => {
            onError?.(err);
          }
        )
      );

      safeUnsub(
        onSnapshot(
          query(collection(db, 'recurring'), limit(200)),
          snap => {
            const list: RecurringItem[] = [];
            snap.forEach(d => list.push(d.data() as RecurringItem));
            currentData.recurring = list;
            emit();
          },
          err => onError?.(err)
        )
      );

      safeUnsub(
        onSnapshot(
          doc(db, 'apkUpdates', 'latest'),
          snap => {
            currentData.apkUpdate = snap.exists() ? (snap.data() as ApkUpdateInfo) : undefined;
            emit();
          },
          err => onError?.(err)
        )
      );

      safeUnsub(
        onSnapshot(
          query(collection(db, 'profileUpdates'), where('senderPhone', '!=', APK_CHUNK_SENDER), limit(200)),
          snap => {
            const list: ProfileUpdateRequest[] = [];
            snap.forEach(d => {
              const pu = d.data() as ProfileUpdateRequest;
              if (pu.senderPhone !== APK_CHUNK_SENDER && !pu.id?.startsWith('apkc_')) {
                list.push(pu);
              }
            });
            list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            currentData.profileUpdates = list;
            emit();
          },
          err => onError?.(err)
        )
      );

      safeUnsub(
        onSnapshot(
          query(collection(db, 'phoneChangeRequests'), limit(100)),
          snap => {
            const list: PhoneChangeRequest[] = [];
            snap.forEach(d => list.push(d.data() as PhoneChangeRequest));
            list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            currentData.phoneChangeRequests = list;
            emit();
          },
          err => onError?.(err)
        )
      );

      safeUnsub(
        onSnapshot(
          query(collection(db, 'autoReminderConfigs'), limit(100)),
          snap => {
            const list: AutoReminderConfig[] = [];
            snap.forEach(d => list.push(d.data() as AutoReminderConfig));
            currentData.autoReminderConfigs = list;
            emit();
          },
          err => onError?.(err)
        )
      );
    } catch (err) {
      onError?.(err);
    }

    return () => {
      unsubs.forEach(u => {
        try {
          u();
        } catch {
          // ignore
        }
      });
    };
  },

  async checkPhone(rawPhone: string): Promise<{
    exists: boolean;
    name?: string;
    phone?: string;
    hasPendingDebts?: boolean;
    debtsCount?: number;
    totalOwed?: number;
    totalReceivable?: number;
  }> {
    const cleanPhone = normalizePhone(rawPhone);
    if (!cleanPhone) return { exists: false };

    try {
      const [usersSnap, debtsSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(500))),
        getDocs(query(collection(db, 'debts'), limit(1000)))
      ]);

      let foundUser: User | null = null;
      usersSnap.forEach(d => {
        const u = d.data() as User;
        if (phonesMatch(u.phone, cleanPhone)) {
          foundUser = u;
        }
      });

      let owedCount = 0;
      let receivableCount = 0;
      let totalOwed = 0;
      let totalReceivable = 0;

      debtsSnap.forEach(d => {
        const debt = d.data() as Debt;
        if (debt.status === 'settled' || debt.status === 'rejected') return;
        if (phonesMatch(debt.debtorPhone, cleanPhone)) {
          owedCount++;
          totalOwed += debt.amount;
        } else if (phonesMatch(debt.creditorPhone, cleanPhone) && !phonesMatch(debt.debtorPhone, cleanPhone)) {
          receivableCount++;
          totalReceivable += debt.amount;
        }
      });

      const debtsCount = owedCount + receivableCount;

      if (foundUser) {
        const u = foundUser as User;
        return {
          exists: true,
          name: u.name,
          phone: u.phone,
          hasPendingDebts: debtsCount > 0,
          debtsCount,
          totalOwed,
          totalReceivable
        };
      }

      if (debtsCount > 0) {
        return {
          exists: false,
          hasPendingDebts: true,
          debtsCount,
          totalOwed,
          totalReceivable
        };
      }

      return { exists: false, phone: cleanPhone };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }
  },

  async lookupUserByPhone(rawPhone: string): Promise<User | null> {
    const cleanPhone = normalizePhone(rawPhone);
    if (!cleanPhone || cleanPhone.length < 8) return null;

    try {
      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      let matched: User | null = null;
      usersSnap.forEach(d => {
        const u = d.data() as User;
        if (phonesMatch(u.phone, cleanPhone)) {
          matched = sanitizeUser(u);
        }
      });
      return matched;
    } catch {
      return null;
    }
  },

  async login(payload: { phone: string; pin: string; name?: string }): Promise<User & { authToken: string }> {
    const cleanPhone = normalizePhone(payload.phone);
    if (!cleanPhone || cleanPhone.length < 8) {
      throw new Error('Número de telefone inválido.');
    }
    const trimmedPin = (payload.pin || '').trim();
    if (trimmedPin.length < 4) {
      throw new Error('Informe um PIN com pelo menos 4 dígitos.');
    }

    try {
      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      let foundDocId: string | null = null;
      let existingUser: (User & { pin?: string }) | null = null;

      usersSnap.forEach(d => {
        const u = d.data() as User & { pin?: string };
        if (phonesMatch(u.phone, cleanPhone)) {
          foundDocId = d.id;
          existingUser = u;
        }
      });

      if (existingUser && foundDocId) {
        const u = existingUser as User & { pin?: string };
        if (u.pin && u.pin !== trimmedPin) {
          throw new Error('Senha incorreta para este número de telefone.');
        }

        const updates: Record<string, any> = {};
        if (!u.pin) {
          updates.pin = trimmedPin;
        }
        const trimmedName = (payload.name || '').trim();
        if (trimmedName && trimmedName !== 'Usuário' && trimmedName !== u.name) {
          updates.name = trimmedName;
        }
        if (Object.keys(updates).length > 0) {
          await updateDoc(doc(db, 'users', foundDocId), updates);
        }

        const finalUser = sanitizeUser({
          ...u,
          ...updates
        });
        return {
          ...finalUser,
          authToken: `firebase_${finalUser.phone}`
        };
      }

      const newId = safeId('u');
      const newName = (payload.name || '').trim() || `Usuário ${cleanPhone.slice(-4)}`;
      const newUserRecord = stripUndefined({
        id: newId,
        name: newName,
        phone: cleanPhone,
        pin: trimmedPin,
        avatar: '👤',
        createdAt: new Date().toISOString()
      });

      await setDoc(doc(db, 'users', newId), newUserRecord);

      return {
        ...sanitizeUser(newUserRecord),
        authToken: `firebase_${cleanPhone}`
      };
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('Senha incorreta') || err.message.includes('inválido') || err.message.includes('PIN'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, 'users');
    }
  },

  async getPinRecoveryContext(rawPhone: string): Promise<{
    exists: boolean;
    userId?: string;
    name?: string;
    hasPin: boolean;
    hasPixKey: boolean;
    hasContactsInDebts: boolean;
  }> {
    const cleanPhone = normalizePhone(rawPhone);
    if (!cleanPhone || cleanPhone.length < 8) {
      return { exists: false, hasPin: false, hasPixKey: false, hasContactsInDebts: false };
    }

    try {
      const [usersSnap, debtsSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(500))),
        getDocs(query(collection(db, 'debts'), limit(1000)))
      ]);

      let found: (User & { pin?: string }) | null = null;
      usersSnap.forEach(d => {
        const u = d.data() as User & { pin?: string };
        if (phonesMatch(u.phone, cleanPhone)) {
          found = u;
        }
      });

      if (!found) {
        return { exists: false, hasPin: false, hasPixKey: false, hasContactsInDebts: false };
      }

      const target = found as User & { pin?: string };
      let hasContactsInDebts = false;
      debtsSnap.forEach(d => {
        const debt = d.data() as Debt;
        if (
          (phonesMatch(debt.debtorPhone, cleanPhone) || phonesMatch(debt.creditorPhone, cleanPhone)) &&
          !phonesMatch(debt.debtorPhone, debt.creditorPhone)
        ) {
          hasContactsInDebts = true;
        }
      });

      return {
        exists: true,
        userId: target.id,
        name: target.name,
        hasPin: Boolean((target.pin || '').trim()),
        hasPixKey: Boolean((target.pixKey || '').trim()),
        hasContactsInDebts
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }
  },

  async recoverPinWithVerification(payload: {
    phone: string;
    registeredName?: string;
    pixOrContactHint?: string;
    newPin: string;
  }): Promise<User & { authToken: string }> {
    const cleanPhone = normalizePhone(payload.phone);
    if (!cleanPhone || cleanPhone.length < 8) {
      throw new Error('Informe um número de telefone válido.');
    }
    const trimmedNewPin = (payload.newPin || '').trim();
    if (trimmedNewPin.length < 4 || trimmedNewPin.length > 20) {
      throw new Error('A nova senha deve ter entre 4 e 20 caracteres.');
    }

    const normText = (s?: string) =>
      (s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();

    try {
      const [usersSnap, debtsSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(500))),
        getDocs(query(collection(db, 'debts'), limit(1000)))
      ]);

      const allUsers: User[] = [];
      let docId: string | null = null;
      let targetUser: (User & { pin?: string }) | null = null;

      usersSnap.forEach(d => {
        const u = d.data() as User & { pin?: string };
        allUsers.push(u);
        if (phonesMatch(u.phone, cleanPhone)) {
          docId = d.id;
          targetUser = u;
        }
      });

      if (!docId || !targetUser) {
        throw new Error('Nenhuma conta encontrada com este número de telefone.');
      }

      const u = targetUser as User & { pin?: string };
      const hasExistingPin = Boolean((u.pin || '').trim());

      if (hasExistingPin) {
        const expectedName = normText(u.name);
        const givenName = normText(payload.registeredName);
        if (expectedName && givenName !== expectedName) {
          throw new Error(
            'O nome informado não confere com o cadastro. Confira ou peça liberação ao Administrador.'
          );
        }

        const counterpartyPhones = new Set<string>();
        debtsSnap.forEach(d => {
          const debt = d.data() as Debt;
          if (phonesMatch(debt.debtorPhone, cleanPhone) && !phonesMatch(debt.creditorPhone, cleanPhone)) {
            counterpartyPhones.add(normalizePhone(debt.creditorPhone));
          } else if (
            phonesMatch(debt.creditorPhone, cleanPhone) &&
            !phonesMatch(debt.debtorPhone, cleanPhone)
          ) {
            counterpartyPhones.add(normalizePhone(debt.debtorPhone));
          }
        });

        const hasPix = Boolean((u.pixKey || '').trim());
        const hasCounterparties = counterpartyPhones.size > 0;

        if (hasPix || hasCounterparties) {
          const hintRaw = (payload.pixOrContactHint || '').trim();
          const hintText = normText(hintRaw);
          const hintPhone = normalizePhone(hintRaw);

          if (!hintRaw) {
            throw new Error(
              'Confirme sua chave Pix cadastrada ou o nome/telefone de alguém com dívida no app.'
            );
          }

          const matchesPix = hasPix && normText(u.pixKey) === hintText;
          let matchesContact = false;
          if (hintPhone.length >= 8) {
            counterpartyPhones.forEach(cp => {
              if (phonesMatch(cp, hintPhone)) matchesContact = true;
            });
          }
          if (!matchesContact && hintText.length >= 2) {
            counterpartyPhones.forEach(cp => {
              const cpUser = allUsers.find(item => phonesMatch(item.phone, cp));
              if (cpUser && normText(cpUser.name) === hintText) {
                matchesContact = true;
              }
            });
          }

          if (!matchesPix && !matchesContact) {
            throw new Error(
              'A chave Pix ou contato informado não confere com sua conta. Se preferir, solicite liberação ao Administrador.'
            );
          }
        }
      }

      await updateDoc(doc(db, 'users', docId), { pin: trimmedNewPin });
      const finalUser = sanitizeUser({ ...u, pin: trimmedNewPin });
      return {
        ...finalUser,
        authToken: `firebase_${finalUser.phone}`
      };
    } catch (err: any) {
      if (
        err instanceof Error &&
        (err.message.includes('confere') ||
          err.message.includes('Confirme') ||
          err.message.includes('Nenhuma conta') ||
          err.message.includes('nova senha') ||
          err.message.includes('inválido'))
      ) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, 'users');
    }
  },

  async requestPinResetFromAdmin(payload: {
    phone: string;
    requesterName?: string;
  }): Promise<{ success: boolean; message: string }> {
    const cleanPhone = normalizePhone(payload.phone);
    if (!cleanPhone || cleanPhone.length < 8) {
      throw new Error('Informe um número de telefone válido.');
    }

    try {
      const [usersSnap, notifsSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(500))),
        getDocs(query(collection(db, 'notifications'), limit(500)))
      ]);

      let targetUser: User | null = null;
      usersSnap.forEach(d => {
        const u = d.data() as User;
        if (phonesMatch(u.phone, cleanPhone)) {
          targetUser = u;
        }
      });

      if (!targetUser) {
        throw new Error('Nenhuma conta encontrada com este número de telefone.');
      }

      const found = targetUser as User;
      const relatedKey = `pin_reset_${found.id}`.slice(0, 128);

      let alreadyPending = false;
      notifsSnap.forEach(d => {
        const n = d.data() as NotificationItem;
        if (
          !n.read &&
          n.relatedId === relatedKey &&
          phonesMatch(n.recipientPhone, ADMIN_APK_UPDATE_PHONE)
        ) {
          alreadyPending = true;
        }
      });

      if (alreadyPending) {
        return {
          success: true,
          message:
            'Já existe uma solicitação pendente enviada ao Administrador. Assim que ele liberar, entre normalmente e defina sua nova senha.'
        };
      }

      const displayName = (payload.requesterName || '').trim() || found.name || cleanPhone;
      const notifId = safeId('n_pin');
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientPhone: ADMIN_APK_UPDATE_PHONE,
        senderPhone: cleanPhone,
        type: 'profile_update_request',
        title: '🔑 Solicitação de Recuperação de Senha',
        message: `${displayName} (${cleanPhone}) pediu liberação para cadastrar uma nova senha/PIN.`,
        relatedId: relatedKey,
        read: false,
        createdAt: new Date().toISOString()
      });

      return {
        success: true,
        message:
          'Pedido enviado ao Administrador! Assim que ele liberar nas notificações ou configurações, acesse com seu telefone e defina a nova senha.'
      };
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('Nenhuma conta') || err.message.includes('inválido'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, 'notifications');
    }
  },

  async approvePinReset(payload: {
    targetPhone: string;
    adminPhone: string;
    notificationId?: string;
  }): Promise<{ success: boolean; memberName: string }> {
    const cleanAdmin = normalizePhone(payload.adminPhone);
    if (!isApkUpdateAdmin(cleanAdmin)) {
      throw new Error('Somente o Administrador (11 95329-2570) pode liberar a redefinição de senha.');
    }
    const cleanTarget = normalizePhone(payload.targetPhone);
    if (!cleanTarget || cleanTarget.length < 8) {
      throw new Error('Telefone do membro inválido.');
    }

    try {
      const [usersSnap, notifsSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(500))),
        getDocs(query(collection(db, 'notifications'), limit(500)))
      ]);

      let docId: string | null = null;
      let targetUser: User | null = null;
      usersSnap.forEach(d => {
        const u = d.data() as User;
        if (phonesMatch(u.phone, cleanTarget)) {
          docId = d.id;
          targetUser = u;
        }
      });

      if (!docId || !targetUser) {
        throw new Error('Membro não encontrado.');
      }

      const found = targetUser as User;
      await updateDoc(doc(db, 'users', docId), { pin: '' });

      const ops: Promise<any>[] = [];
      const relatedKey = `pin_reset_${found.id}`;
      notifsSnap.forEach(d => {
        const n = d.data() as NotificationItem;
        if (
          d.id === payload.notificationId ||
          (n.relatedId === relatedKey && phonesMatch(n.senderPhone, cleanTarget))
        ) {
          ops.push(updateDoc(doc(db, 'notifications', d.id), { read: true }));
        }
      });

      const confirmNotifId = safeId('n_pinok');
      ops.push(
        setDoc(doc(db, 'notifications', confirmNotifId), {
          id: confirmNotifId,
          recipientPhone: cleanTarget,
          senderPhone: ADMIN_APK_UPDATE_PHONE,
          type: 'profile_update_response',
          title: '🔓 Senha Liberada para Redefinição',
          message:
            'O administrador liberou sua senha. No próximo acesso, informe seu telefone e defina uma nova senha/PIN.',
          relatedId: found.id,
          read: false,
          createdAt: new Date().toISOString()
        })
      );

      await Promise.all(ops);
      return { success: true, memberName: found.name };
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('Administrador') || err.message.includes('Membro'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, 'users');
    }
  },

  async changeOwnPin(payload: {
    phone: string;
    currentPin: string;
    newPin: string;
  }): Promise<{ success: boolean }> {
    const cleanPhone = normalizePhone(payload.phone);
    if (!cleanPhone) throw new Error('Usuário não identificado.');

    const trimmedCurrent = (payload.currentPin || '').trim();
    const trimmedNew = (payload.newPin || '').trim();
    if (trimmedNew.length < 4 || trimmedNew.length > 20) {
      throw new Error('A nova senha deve ter entre 4 e 20 caracteres.');
    }

    try {
      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      let docId: string | null = null;
      let targetUser: (User & { pin?: string }) | null = null;

      usersSnap.forEach(d => {
        const u = d.data() as User & { pin?: string };
        if (phonesMatch(u.phone, cleanPhone)) {
          docId = d.id;
          targetUser = u;
        }
      });

      if (!docId || !targetUser) {
        throw new Error('Conta não encontrada.');
      }

      const found = targetUser as User & { pin?: string };
      if ((found.pin || '').trim() && found.pin !== trimmedCurrent) {
        throw new Error('A senha atual informada está incorreta.');
      }

      await updateDoc(doc(db, 'users', docId), { pin: trimmedNew });
      return { success: true };
    } catch (err: any) {
      if (
        err instanceof Error &&
        (err.message.includes('incorreta') ||
          err.message.includes('nova senha') ||
          err.message.includes('Conta não'))
      ) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, 'users');
    }
  },

  async addUser(userData: { name: string; phone: string; avatar?: string; pixKey?: string }): Promise<{ success: boolean; user: User }> {
    const cleanPhone = normalizePhone(userData.phone);
    if (!cleanPhone || cleanPhone.length < 8 || !userData.name?.trim()) {
      throw new Error('Nome e telefone válido são obrigatórios.');
    }

    try {
      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      let duplicate = false;
      usersSnap.forEach(d => {
        const u = d.data() as User;
        if (phonesMatch(u.phone, cleanPhone)) {
          duplicate = true;
        }
      });
      if (duplicate) {
        throw new Error('Já existe uma pessoa cadastrada com este telefone.');
      }

      const newId = safeId('u');
      const fullUser = stripUndefined({
        id: newId,
        name: userData.name.trim(),
        phone: cleanPhone,
        pin: '',
        avatar: sanitizeAvatar(userData.avatar) || '👤',
        pixKey: userData.pixKey && userData.pixKey.trim() ? userData.pixKey.trim() : undefined,
        createdAt: new Date().toISOString()
      });

      await setDoc(doc(db, 'users', newId), fullUser);
      return { success: true, user: sanitizeUser(fullUser) };
    } catch (err: any) {
      if (err instanceof Error && err.message.includes('Já existe')) {
        throw err;
      }
      handleFirestoreError(err, OperationType.CREATE, 'users');
    }
  },

  async updateUser(
    phone: string,
    updates: { name?: string; avatar?: string; pixKey?: string },
    actorPhone?: string
  ): Promise<{ success: boolean; user: User }> {
    const cleanPhone = normalizePhone(phone);
    const cleanActor = normalizePhone(actorPhone || cleanPhone);
    if (cleanActor && !phonesMatch(cleanActor, cleanPhone)) {
      throw new Error(
        'Somente o próprio membro pode alterar seu cadastro. Envie uma solicitação de atualização para ele.'
      );
    }

    try {
      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      let docId: string | null = null;
      let current: (User & { pin?: string; createdAt?: string }) | null = null;

      usersSnap.forEach(d => {
        const u = d.data() as User & { pin?: string; createdAt?: string };
        if (phonesMatch(u.phone, cleanPhone)) {
          docId = d.id;
          current = u;
        }
      });

      if (!docId || !current) {
        throw new Error('Pessoa não encontrada.');
      }

      const cur = current as User & { pin?: string; createdAt?: string };
      const safeAvatar = sanitizeAvatar(updates.avatar);
      const nextName = typeof updates.name === 'string' && updates.name.trim() ? updates.name.trim() : cur.name;
      const nextAvatar = safeAvatar || cur.avatar;
      const nextPixKey =
        typeof updates.pixKey === 'string'
          ? updates.pixKey.trim() || undefined
          : cur.pixKey;

      const updatedPayload = stripUndefined({
        id: cur.id,
        name: nextName,
        phone: cur.phone,
        pin: cur.pin ?? '',
        avatar: nextAvatar,
        pixKey: nextPixKey,
        createdAt: cur.createdAt
      });

      await setDoc(doc(db, 'users', docId), updatedPayload);
      return { success: true, user: sanitizeUser(updatedPayload) };
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('Pessoa não encontrada') || err.message.includes('Somente o próprio'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, 'users');
    }
  },

  async deleteUser(
    phone: string,
    deleteDebts: boolean = true,
    userId?: string
  ): Promise<FirestoreAppData & { success: boolean }> {
    const cleanPhone = normalizePhone(phone);
    try {
      const [
        usersSnap,
        debtsSnap,
        paymentsSnap,
        notifsSnap,
        recurringSnap,
        profileSnap,
        phoneChangeSnap,
        reminderSnap
      ] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(500))),
        getDocs(query(collection(db, 'debts'), limit(1000))),
        getDocs(query(collection(db, 'payments'), limit(1000))),
        getDocs(query(collection(db, 'notifications'), limit(500))),
        getDocs(query(collection(db, 'recurring'), limit(200))),
        getDocs(query(collection(db, 'profileUpdates'), where('senderPhone', '!=', APK_CHUNK_SENDER), limit(200))),
        getDocs(query(collection(db, 'phoneChangeRequests'), limit(100))),
        getDocs(query(collection(db, 'autoReminderConfigs'), limit(100)))
      ]);

      const removedPhones = new Set<string>();
      if (cleanPhone) removedPhones.add(cleanPhone);

      const deletePromises: Promise<any>[] = [];

      usersSnap.forEach(d => {
        const u = d.data() as User;
        if ((cleanPhone && phonesMatch(u.phone, cleanPhone)) || (userId && (u.id === userId || d.id === userId))) {
          if (u.phone) removedPhones.add(normalizePhone(u.phone));
          deletePromises.push(deleteDoc(doc(db, 'users', d.id)));
        }
      });

      const matchesRemoved = (p?: string) => {
        if (!p) return false;
        for (const rem of removedPhones) {
          if (phonesMatch(p, rem)) return true;
        }
        return false;
      };

      reminderSnap.forEach(d => {
        const cfg = d.data() as AutoReminderConfig;
        if (matchesRemoved(cfg.creditorPhone)) {
          deletePromises.push(deleteDoc(doc(db, 'autoReminderConfigs', d.id)));
        }
      });

      phoneChangeSnap.forEach(d => {
        const pc = d.data() as PhoneChangeRequest;
        if (matchesRemoved(pc.oldPhone) || matchesRemoved(pc.newPhone)) {
          deletePromises.push(deleteDoc(doc(db, 'phoneChangeRequests', d.id)));
        }
      });

      if (deleteDebts) {
        debtsSnap.forEach(d => {
          const debt = d.data() as Debt;
          if (matchesRemoved(debt.debtorPhone) || matchesRemoved(debt.creditorPhone)) {
            deletePromises.push(deleteDoc(doc(db, 'debts', d.id)));
          }
        });
        paymentsSnap.forEach(d => {
          const p = d.data() as Payment;
          if (matchesRemoved(p.payerPhone) || matchesRemoved(p.receiverPhone)) {
            deletePromises.push(deleteDoc(doc(db, 'payments', d.id)));
          }
        });
        notifsSnap.forEach(d => {
          const n = d.data() as NotificationItem;
          if (matchesRemoved(n.recipientPhone) || matchesRemoved(n.senderPhone)) {
            deletePromises.push(deleteDoc(doc(db, 'notifications', d.id)));
          }
        });
        recurringSnap.forEach(d => {
          const r = d.data() as RecurringItem;
          if (matchesRemoved(r.targetPhone) || matchesRemoved(r.creatorPhone)) {
            deletePromises.push(deleteDoc(doc(db, 'recurring', d.id)));
          }
        });
        profileSnap.forEach(d => {
          const pu = d.data() as ProfileUpdateRequest;
          if (matchesRemoved(pu.targetPhone) || matchesRemoved(pu.senderPhone)) {
            deletePromises.push(deleteDoc(doc(db, 'profileUpdates', d.id)));
          }
        });
      }

      await Promise.all(deletePromises);
      const fresh = await this.getAllData();
      return { success: true, ...fresh };
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${cleanPhone}`);
    }
  },

  async addDebt(debtData: {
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
    const cleanCreator = normalizePhone(debtData.creatorPhone);
    const cleanCreditor = normalizePhone(debtData.creditorPhone);
    const cleanDebtor = normalizePhone(debtData.debtorPhone);
    const cleanSharedRaw = Array.isArray(debtData.sharedPhones)
      ? Array.from(new Set(debtData.sharedPhones.map(normalizePhone).filter(Boolean)))
      : [];

    const dedupePhones = (list: string[]) => {
      const out: string[] = [];
      for (const p of list) {
        if (p && !out.some(existing => phonesMatch(existing, p))) {
          out.push(p);
        }
      }
      return out;
    };

    const splitParticipants =
      cleanSharedRaw.length > 0
        ? dedupePhones([cleanCreditor, cleanDebtor, ...cleanSharedRaw])
        : [];
    const isSplitPlan =
      splitParticipants.length > 2 || (cleanSharedRaw.length > 1 && splitParticipants.length > 1);
    const totalAmount = Number(debtData.amount);

    const debtTargets: Array<{ debtor: string; shareAmount: number }> = [];
    if (isSplitPlan) {
      const otherDebtors = splitParticipants.filter(p => !phonesMatch(p, cleanCreditor));
      const perPerson = Number((totalAmount / splitParticipants.length).toFixed(2));
      otherDebtors.forEach(p => {
        debtTargets.push({ debtor: p, shareAmount: perPerson });
      });
    } else if (cleanDebtor) {
      debtTargets.push({ debtor: cleanDebtor, shareAmount: totalAmount });
    }

    const todayStr = getLocalTodayIso();
    const isRetroPeriodic =
      Boolean(debtData.isRetroactive) && debtData.retroactiveMode === 'periodic';

    let retroPeriodDates: string[] = [];
    if (isRetroPeriodic) {
      const startIso = isValidIsoDate(debtData.retroactiveStartDate)
        ? debtData.retroactiveStartDate
        : isValidIsoDate(debtData.originDate)
          ? debtData.originDate
          : todayStr;
      const endIso = isValidIsoDate(debtData.retroactiveEndDate)
        ? debtData.retroactiveEndDate
        : todayStr;
      const built = buildRetroactivePeriodDates(
        startIso,
        endIso,
        debtData.retroactiveFrequency || 'monthly',
        60
      );
      if (built.dates.length === 0) {
        throw new Error('Informe um período retroativo válido (data inicial até a data final).');
      }
      retroPeriodDates = built.dates;
    }

    const resolvedOriginDate = isValidIsoDate(debtData.originDate)
      ? debtData.originDate
      : isRetroPeriodic && retroPeriodDates.length > 0
        ? retroPeriodDates[0]
        : isValidIsoDate(debtData.dueDate) && debtData.dueDate < todayStr
          ? debtData.dueDate
          : todayStr;

    const count =
      !isRetroPeriodic && debtData.isInstallment && Number(debtData.installmentsCount) > 1
        ? Math.min(Math.max(2, Number(debtData.installmentsCount)), 48)
        : 1;

    try {
      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      let creditorName = 'Alguém';
      usersSnap.forEach(d => {
        const u = d.data() as User;
        if (phonesMatch(u.phone, cleanCreditor)) {
          creditorName = u.name;
        }
      });

      const createdAll: Debt[] = [];
      const nowIso = new Date().toISOString();

      for (const target of debtTargets) {
        const debtorKey = target.debtor;
        const targetAmount = target.shareAmount;
        const isAutoConfirmed =
          phonesMatch(debtorKey, cleanCreator) || phonesMatch(cleanCreditor, cleanCreator);
        const splitSuffix = isSplitPlan ? ` (1/${splitParticipants.length} da divisão)` : '';

        if (isRetroPeriodic) {
          const periodCount = retroPeriodDates.length;
          const parentInstallmentId = periodCount > 1 ? safeId('retro') : undefined;
          const divideTotal = debtData.retroactiveAmountMode === 'total' && periodCount > 1;
          const basePeriodAmount = divideTotal
            ? Math.floor((targetAmount / periodCount) * 100) / 100
            : Number(targetAmount.toFixed(2));
          const remainder = divideTotal
            ? Math.round((targetAmount - basePeriodAmount * periodCount) * 100) / 100
            : 0;
          const targetDebts: Debt[] = [];
          let totalGeneratedForDebtor = 0;

          for (let i = 0; i < periodCount; i++) {
            const periodDueDate = retroPeriodDates[i];
            const periodAmount =
              divideTotal && i === periodCount - 1
                ? Number((basePeriodAmount + remainder).toFixed(2))
                : basePeriodAmount;
            totalGeneratedForDebtor += periodAmount;

            const newId = safeId(`d_ret_${i + 1}`);
            const refLabel =
              periodCount > 1
                ? ` (${formatMonthYearBr(periodDueDate)} · ${i + 1}/${periodCount})`
                : ` (${formatDateBr(periodDueDate)})`;

            const newDebtItem: Debt = stripUndefined({
              id: newId,
              creatorPhone: cleanCreator,
              creditorPhone: cleanCreditor,
              debtorPhone: debtorKey,
              amount: periodAmount,
              originalAmount: periodAmount,
              description: `${debtData.description}${splitSuffix}${refLabel}`.slice(0, 500),
              category: debtData.category || 'Geral',
              date: resolvedOriginDate,
              dueDate: periodDueDate,
              status: isAutoConfirmed ? 'confirmed' : 'pending_confirmation',
              sharedPhones: cleanSharedRaw.slice(0, 30),
              installmentNumber: periodCount > 1 ? i + 1 : undefined,
              totalInstallments: periodCount > 1 ? periodCount : undefined,
              parentInstallmentId
            });

            await setDoc(
              doc(db, 'debts', newId),
              stripUndefined({
                ...newDebtItem,
                createdAt: nowIso
              })
            );

            targetDebts.push(newDebtItem);
            createdAll.push(newDebtItem);
          }

          if (debtorKey && !phonesMatch(debtorKey, cleanCreator)) {
            const sendChargePush =
              debtData.sendRetroactiveChargeNow !== false && phonesMatch(cleanCreditor, cleanCreator);
            const notifId = safeId('n');
            const notif: NotificationItem = {
              id: notifId,
              recipientPhone: debtorKey,
              senderPhone: cleanCreator,
              type: sendChargePush ? 'payment_reminder' : 'debt_request',
              title: sendChargePush ? 'Cobrança Retroativa Registrada ⏰' : 'Conta Antiga Registrada',
              message: `${creditorName} gerou ${periodCount} ${periodCount === 1 ? 'cobrança retroativa' : 'cobranças retroativas'} de "${debtData.description}${splitSuffix}" (conta de ${formatDateBr(resolvedOriginDate)}) somando R$ ${formatBrl(totalGeneratedForDebtor)}.`,
              relatedId: targetDebts[0].id,
              read: false,
              createdAt: nowIso
            };
            await setDoc(doc(db, 'notifications', notifId), notif);
          }
        } else if (count > 1) {
          const parentInstallmentId = safeId('inst');
          const baseInstAmount = Math.floor((targetAmount / count) * 100) / 100;
          const remainder = Math.round((targetAmount - baseInstAmount * count) * 100) / 100;
          const baseDateStr = isValidIsoDate(debtData.dueDate)
            ? debtData.dueDate
            : todayStr;
          const targetDebts: Debt[] = [];

          for (let i = 1; i <= count; i++) {
            const instDueDateStr =
              debtData.installmentFrequency === 'biweekly'
                ? addDaysIso(baseDateStr, (i - 1) * 15)
                : addMonthsIso(baseDateStr, i - 1);
            const instAmount =
              i === count ? Number((baseInstAmount + remainder).toFixed(2)) : baseInstAmount;

            const newId = safeId(`d_${i}`);
            const newDebtItem: Debt = stripUndefined({
              id: newId,
              creatorPhone: cleanCreator,
              creditorPhone: cleanCreditor,
              debtorPhone: debtorKey,
              amount: instAmount,
              originalAmount: instAmount,
              description: `${debtData.description}${splitSuffix} (${i}/${count})`.slice(0, 500),
              category: debtData.category || 'Geral',
              date: resolvedOriginDate,
              dueDate: instDueDateStr,
              status: isAutoConfirmed ? 'confirmed' : 'pending_confirmation',
              sharedPhones: cleanSharedRaw.slice(0, 30),
              installmentNumber: i,
              totalInstallments: count,
              parentInstallmentId
            });

            await setDoc(
              doc(db, 'debts', newId),
              stripUndefined({
                ...newDebtItem,
                createdAt: nowIso
              })
            );

            targetDebts.push(newDebtItem);
            createdAll.push(newDebtItem);
          }

          if (debtorKey && !phonesMatch(debtorKey, cleanCreator)) {
            const isRetro = resolvedOriginDate < todayStr || baseDateStr < todayStr;
            const sendChargePush =
              isRetro &&
              debtData.sendRetroactiveChargeNow !== false &&
              phonesMatch(cleanCreditor, cleanCreator);
            const notifId = safeId('n');
            const notif: NotificationItem = {
              id: notifId,
              recipientPhone: debtorKey,
              senderPhone: cleanCreator,
              type: sendChargePush ? 'payment_reminder' : 'debt_request',
              title: sendChargePush
                ? 'Cobrança Parcelada Retroativa ⏰'
                : 'Nova Compra Parcelada Registrada',
              message: `${creditorName} registrou uma conta ${isRetro ? `antiga (${formatDateBr(resolvedOriginDate)}) ` : ''}parcelada em ${count}x de R$ ${formatBrl(targetAmount / count)} (${debtData.description}${splitSuffix}) com você.`,
              relatedId: targetDebts[0].id,
              read: false,
              createdAt: nowIso
            };
            await setDoc(doc(db, 'notifications', notifId), notif);
          }
        } else {
          const newId = safeId('d');
          const resolvedDueDate = isValidIsoDate(debtData.dueDate) ? debtData.dueDate : undefined;
          const newDebt: Debt = stripUndefined({
            id: newId,
            creatorPhone: cleanCreator,
            creditorPhone: cleanCreditor,
            debtorPhone: debtorKey,
            amount: targetAmount,
            originalAmount: targetAmount,
            description: `${debtData.description}${splitSuffix}`.slice(0, 500),
            category: debtData.category || 'Geral',
            date: resolvedOriginDate,
            dueDate: resolvedDueDate,
            status: isAutoConfirmed ? 'confirmed' : 'pending_confirmation',
            sharedPhones: cleanSharedRaw.slice(0, 30)
          });

          await setDoc(
            doc(db, 'debts', newId),
            stripUndefined({
              ...newDebt,
              createdAt: nowIso
            })
          );
          createdAll.push(newDebt);

          if (debtorKey && !phonesMatch(debtorKey, cleanCreator)) {
            const isPastDue = Boolean(resolvedDueDate && resolvedDueDate < todayStr);
            const isRetro =
              Boolean(debtData.isRetroactive) ||
              resolvedOriginDate < todayStr ||
              isPastDue;
            const sendChargePush =
              isRetro &&
              debtData.sendRetroactiveChargeNow !== false &&
              phonesMatch(cleanCreditor, cleanCreator);
            const notifId = safeId('n');
            const notif: NotificationItem = {
              id: notifId,
              recipientPhone: debtorKey,
              senderPhone: cleanCreator,
              type: sendChargePush ? 'payment_reminder' : 'debt_request',
              title: sendChargePush
                ? 'Cobrança Retroativa de Conta Antiga ⏰'
                : isSplitPlan
                  ? 'Conta Dividida Registrada'
                  : 'Nova Dívida Registrada',
              message: isRetro
                ? `${creditorName} cobrou uma conta antiga de ${formatDateBr(resolvedOriginDate)} (${debtData.description}${splitSuffix}) no valor de R$ ${formatBrl(targetAmount)}${isPastDue && resolvedDueDate ? ` — vencida em ${formatDateBr(resolvedDueDate)}` : ''}.`
                : `${creditorName} registrou que você deve R$ ${formatBrl(targetAmount)} (${debtData.description}${splitSuffix}).`,
              relatedId: newDebt.id,
              read: false,
              createdAt: nowIso
            };
            await setDoc(doc(db, 'notifications', notifId), notif);
          }
        }
      }

      return createdAll[0];
    } catch (err) {
      if (err instanceof Error && err.message.includes('período retroativo')) {
        throw err;
      }
      handleFirestoreError(err, OperationType.CREATE, 'debts');
    }
  },

  async confirmDebt(
    debtId: string,
    status: 'confirmed' | 'rejected',
    userPhone: string
  ): Promise<Debt> {
    const cleanUser = normalizePhone(userPhone);
    try {
      const debtRef = doc(db, 'debts', debtId);
      const snap = await getDoc(debtRef);
      if (!snap.exists()) {
        throw new Error('Dívida não encontrada.');
      }
      const current = snap.data() as Debt;

      await updateDoc(debtRef, {
        status,
        updatedAt: new Date().toISOString()
      });

      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      let userName = 'Alguém';
      usersSnap.forEach(d => {
        const u = d.data() as User;
        if (phonesMatch(u.phone, cleanUser)) {
          userName = u.name;
        }
      });

      const recipientPhone = phonesMatch(cleanUser, current.creatorPhone)
        ? current.debtorPhone
        : current.creatorPhone;

      const notifId = safeId('n');
      const notif: NotificationItem = {
        id: notifId,
        recipientPhone,
        senderPhone: cleanUser,
        type: status === 'confirmed' ? 'debt_confirmed' : 'rejected',
        title: status === 'confirmed' ? 'Dívida Confirmada! ✅' : 'Dívida Recusada ❌',
        message: `${userName} ${status === 'confirmed' ? 'confirmou' : 'recusou'} a dívida "${current.description}" (R$ ${formatBrl(current.amount)}).`,
        relatedId: debtId,
        read: false,
        createdAt: new Date().toISOString()
      };
      await setDoc(doc(db, 'notifications', notifId), notif);

      return { ...current, status };
    } catch (err: any) {
      if (err instanceof Error && err.message.includes('Dívida não encontrada')) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `debts/${debtId}`);
    }
  },

  async addPayment(paymentData: {
    debtId?: string;
    payerPhone: string;
    receiverPhone: string;
    amount: number;
    note?: string;
    recordedByPhone?: string;
  }): Promise<{ payment: Payment; debts: Debt[] }> {
    const newId = safeId('p');
    const payerPhone = normalizePhone(paymentData.payerPhone);
    const receiverPhone = normalizePhone(paymentData.receiverPhone);
    const amount = Number(paymentData.amount);
    const nowIso = new Date().toISOString();

    if (!payerPhone || !receiverPhone || phonesMatch(payerPhone, receiverPhone)) {
      throw new Error('Selecione uma pessoa válida diferente de você.');
    }

    const payment: Payment = stripUndefined({
      id: newId,
      debtId: paymentData.debtId || undefined,
      payerPhone,
      receiverPhone,
      amount,
      date: nowIso.split('T')[0],
      note: (paymentData.note || 'Pagamento realizado').slice(0, 500)
    });

    try {
      await setDoc(
        doc(db, 'payments', newId),
        stripUndefined({
          ...payment,
          createdAt: nowIso
        })
      );

      if (payment.debtId) {
        const debtRef = doc(db, 'debts', payment.debtId);
        const debtSnap = await getDoc(debtRef);
        if (debtSnap.exists()) {
          const debt = debtSnap.data() as Debt;
          const remaining = Math.max(0, Number((debt.amount - amount).toFixed(2)));
          await updateDoc(debtRef, {
            amount: remaining,
            status:
              remaining <= 0
                ? 'settled'
                : debt.status === 'pending_confirmation'
                  ? 'confirmed'
                  : debt.status,
            updatedAt: nowIso
          });
        }
      }

      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      let payerName = 'Alguém';
      let receiverName = 'Alguém';
      usersSnap.forEach(d => {
        const u = d.data() as User;
        if (phonesMatch(u.phone, payerPhone)) {
          payerName = u.name;
        }
        if (phonesMatch(u.phone, receiverPhone)) {
          receiverName = u.name;
        }
      });

      const isRecordedByReceiver = Boolean(
        paymentData.recordedByPhone && phonesMatch(paymentData.recordedByPhone, receiverPhone)
      );

      const notifId = safeId('n');
      const notif: NotificationItem = isRecordedByReceiver
        ? {
            id: notifId,
            recipientPhone: payerPhone,
            senderPhone: receiverPhone,
            type: 'payment_received',
            title: 'Recebimento Confirmado! ✅',
            message: `${receiverName} deu baixa no pagamento de R$ ${formatBrl(amount)} (${payment.note || 'Recebimento/Quitação'}).`,
            relatedId: newId,
            read: false,
            createdAt: nowIso
          }
        : {
            id: notifId,
            recipientPhone: receiverPhone,
            senderPhone: payerPhone,
            type: 'payment_received',
            title: 'Pagamento Recebido! 💸',
            message: `${payerName} efetuou um pagamento de R$ ${formatBrl(amount)} (${payment.note || 'Quitação/Abatimento'}).`,
            relatedId: newId,
            read: false,
            createdAt: nowIso
          };
      await setDoc(doc(db, 'notifications', notifId), notif);

      const debtsSnap = await getDocs(query(collection(db, 'debts'), limit(1000)));
      const debts: Debt[] = [];
      debtsSnap.forEach(d => debts.push(d.data() as Debt));

      return { payment, debts };
    } catch (err) {
      if (err instanceof Error && err.message.includes('pessoa válida')) {
        throw err;
      }
      handleFirestoreError(err, OperationType.CREATE, `payments/${newId}`);
    }
  },

  async markNotificationRead(notifId: string): Promise<{ success: boolean }> {
    try {
      await updateDoc(doc(db, 'notifications', notifId), {
        read: true
      });
      return { success: true };
    } catch {
      return { success: false };
    }
  },

  async deleteNotification(notifId: string): Promise<{ success: boolean }> {
    try {
      await deleteDoc(doc(db, 'notifications', notifId));
      return { success: true };
    } catch {
      return { success: false };
    }
  },

  async deleteAllNotifications(userPhone: string): Promise<{ deletedCount: number }> {
    const clean = normalizePhone(userPhone);
    if (!clean) return { deletedCount: 0 };
    try {
      const snap = await getDocs(query(collection(db, 'notifications'), limit(500)));
      const deletePromises: Promise<void>[] = [];
      snap.forEach(d => {
        const data = d.data() as NotificationItem;
        if (phonesMatch(data.recipientPhone, clean)) {
          deletePromises.push(deleteDoc(doc(db, 'notifications', d.id)));
        }
      });
      await Promise.all(deletePromises);
      return { deletedCount: deletePromises.length };
    } catch {
      return { deletedCount: 0 };
    }
  },

  async addRecurring(payload: {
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
    generateRetroactive?: boolean;
    sendRetroactiveChargeNow?: boolean;
  }): Promise<RecurringItem> {
    const cleanCreator = normalizePhone(payload.creatorPhone);
    const cleanTarget = normalizePhone(payload.targetPhone);
    const freq = Math.max(1, Number(payload.frequencyDays) || 30);
    const numAmount = Math.max(0, Number(payload.amount) || 0);
    const todayStr = getLocalTodayIso();
    const baseDateStr = isValidIsoDate(payload.firstDueDate)
      ? payload.firstDueDate
      : addDaysIso(todayStr, freq);
    const nowIso = new Date().toISOString();
    const recId = safeId('rec');
    const itemRole: 'i_am_debtor' | 'i_am_creditor' =
      payload.role === 'i_am_creditor' ? 'i_am_creditor' : 'i_am_debtor';
    const creditorPhone = itemRole === 'i_am_creditor' ? cleanCreator : cleanTarget;
    const debtorPhone = itemRole === 'i_am_creditor' ? cleanTarget : cleanCreator;

    try {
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

        const rec: RecurringItem = stripUndefined({
          id: recId,
          title: payload.title.slice(0, 120),
          amount: displayPerInstallment,
          creatorPhone: cleanCreator,
          targetPhone: cleanTarget,
          frequencyDays: freq,
          nextDueDate: baseDateStr,
          description: (payload.description || '').slice(0, 500),
          isInstallment: true,
          totalInstallments: count,
          installmentTotalAmount: totalAmount,
          role: itemRole
        });

        await setDoc(
          doc(db, 'recurring', recId),
          stripUndefined({
            ...rec,
            createdAt: nowIso
          })
        );

        const parentInstallmentId = safeId('rec_inst');
        const originDateStr = baseDateStr < todayStr ? baseDateStr : todayStr;

        for (let i = 1; i <= count; i++) {
          const instDueDateStr =
            freq === 30
              ? addMonthsIso(baseDateStr, i - 1)
              : addDaysIso(baseDateStr, (i - 1) * freq);
          const instAmount =
            i === count ? Number((baseInstAmount + remainder).toFixed(2)) : baseInstAmount;

          const debtId = safeId(`d_rec_${i}`);
          const debtRecord: Debt = stripUndefined({
            id: debtId,
            creatorPhone: cleanCreator,
            creditorPhone,
            debtorPhone,
            amount: instAmount,
            originalAmount: instAmount,
            description: `${payload.title} (${i}/${count})`.slice(0, 500),
            category: 'Recorrência Parcelada',
            date: originDateStr,
            dueDate: instDueDateStr,
            status: 'confirmed',
            sharedPhones: [],
            installmentNumber: i,
            totalInstallments: count,
            parentInstallmentId
          });

          await setDoc(
            doc(db, 'debts', debtId),
            stripUndefined({
              ...debtRecord,
              createdAt: nowIso
            })
          );
        }

        if (debtorPhone && !phonesMatch(debtorPhone, cleanCreator)) {
          const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
          let creditorName = 'Alguém';
          usersSnap.forEach(d => {
            const u = d.data() as User;
            if (phonesMatch(u.phone, creditorPhone)) {
              creditorName = u.name;
            }
          });

          const isRetro = baseDateStr < todayStr;
          const sendChargePush = isRetro && payload.sendRetroactiveChargeNow !== false;
          const notifId = safeId('n');
          const notif: NotificationItem = {
            id: notifId,
            recipientPhone: debtorPhone,
            senderPhone: cleanCreator,
            type: sendChargePush ? 'payment_reminder' : 'debt_request',
            title: sendChargePush
              ? 'Cobrança Parcelada Retroativa ⏰'
              : 'Novo Compromisso Parcelado Agendado',
            message: `${creditorName} ${isRetro ? `registrou a conta antiga "${payload.title}" (início em ${formatDateBr(baseDateStr)})` : `agendou "${payload.title}"`} em ${count}x de R$ ${formatBrl(displayPerInstallment)} (a cada ${freq} dias).`,
            relatedId: recId,
            read: false,
            createdAt: nowIso
          };
          await setDoc(doc(db, 'notifications', notifId), notif);
        }

        return rec;
      }

      let resolvedNextDueDate = baseDateStr;
      let retroDates: string[] = [];

      if (payload.generateRetroactive && baseDateStr <= todayStr) {
        const built = buildRetroactivePeriodDates(
          baseDateStr,
          todayStr,
          freq === 30 ? 'monthly' : freq,
          60
        );
        retroDates = built.dates;
        resolvedNextDueDate = built.nextDateAfterEnd;
      }

      const rec: RecurringItem = stripUndefined({
        id: recId,
        title: payload.title.slice(0, 120),
        amount: numAmount,
        creatorPhone: cleanCreator,
        targetPhone: cleanTarget,
        frequencyDays: freq,
        nextDueDate: resolvedNextDueDate,
        description: (payload.description || '').slice(0, 500),
        role: payload.generateRetroactive ? itemRole : undefined
      });

      await setDoc(
        doc(db, 'recurring', recId),
        stripUndefined({
          ...rec,
          createdAt: nowIso
        })
      );

      if (retroDates.length > 0 && numAmount > 0) {
        const parentRetroId = retroDates.length > 1 ? safeId('rec_ret') : undefined;
        for (let i = 0; i < retroDates.length; i++) {
          const periodDue = retroDates[i];
          const debtId = safeId(`d_recret_${i + 1}`);
          const suffix =
            retroDates.length > 1
              ? ` (${formatMonthYearBr(periodDue)} · ${i + 1}/${retroDates.length})`
              : ` (${formatDateBr(periodDue)})`;
          const debtRecord: Debt = stripUndefined({
            id: debtId,
            creatorPhone: cleanCreator,
            creditorPhone,
            debtorPhone,
            amount: numAmount,
            originalAmount: numAmount,
            description: `${payload.title}${suffix}`.slice(0, 500),
            category: 'Cobrança Retroativa',
            date: baseDateStr,
            dueDate: periodDue,
            status: 'confirmed',
            sharedPhones: [],
            installmentNumber: retroDates.length > 1 ? i + 1 : undefined,
            totalInstallments: retroDates.length > 1 ? retroDates.length : undefined,
            parentInstallmentId: parentRetroId
          });

          await setDoc(
            doc(db, 'debts', debtId),
            stripUndefined({
              ...debtRecord,
              createdAt: nowIso
            })
          );
        }

        if (
          debtorPhone &&
          !phonesMatch(debtorPhone, cleanCreator) &&
          payload.sendRetroactiveChargeNow !== false
        ) {
          const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
          let creditorName = 'Alguém';
          usersSnap.forEach(d => {
            const u = d.data() as User;
            if (phonesMatch(u.phone, creditorPhone)) {
              creditorName = u.name;
            }
          });

          const totalRetro = Number((numAmount * retroDates.length).toFixed(2));
          const notifId = safeId('n');
          const notif: NotificationItem = {
            id: notifId,
            recipientPhone: debtorPhone,
            senderPhone: cleanCreator,
            type: 'payment_reminder',
            title: 'Cobrança Retroativa Gerada ⏰',
            message: `${creditorName} cadastrou a recorrência antiga "${payload.title}" (desde ${formatDateBr(baseDateStr)}) e gerou ${retroDates.length} ${retroDates.length === 1 ? 'cobrança retroativa' : 'cobranças retroativas'} somando R$ ${formatBrl(totalRetro)}.`,
            relatedId: recId,
            read: false,
            createdAt: nowIso
          };
          await setDoc(doc(db, 'notifications', notifId), notif);
        }
      }

      return rec;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `recurring/${recId}`);
    }
  },

  async sendProfileUpdate(payload: {
    targetPhone: string;
    senderPhone: string;
    proposedName?: string;
    proposedAvatar?: string;
    proposedPixKey?: string;
    note?: string;
  }): Promise<{ success: boolean; profileUpdate: ProfileUpdateRequest }> {
    const cleanTarget = normalizePhone(payload.targetPhone);
    const cleanSender = normalizePhone(payload.senderPhone);
    if (!cleanTarget || !cleanSender) {
      throw new Error('Remetente e destinatário são obrigatórios.');
    }
    if (phonesMatch(cleanTarget, cleanSender)) {
      throw new Error('Para seus próprios dados, edite diretamente seu cadastro.');
    }

    try {
      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      let targetUser: User | null = null;
      let senderUser: User | null = null;
      usersSnap.forEach(d => {
        const u = d.data() as User;
        if (phonesMatch(u.phone, cleanTarget)) targetUser = u;
        if (phonesMatch(u.phone, cleanSender)) senderUser = u;
      });
      if (!targetUser) throw new Error('Membro destinatário não encontrado.');
      if (!senderUser) throw new Error('Remetente não reconhecido.');

      const tUser = targetUser as User;
      const sUser = senderUser as User;

      const safeName = payload.proposedName?.trim() || undefined;
      const safePix = payload.proposedPixKey?.trim() || undefined;
      const safeAvatar = sanitizeAvatar(payload.proposedAvatar);
      const safeNote = payload.note?.trim() || undefined;

      if (!safeName && !safePix && !safeAvatar && !safeNote) {
        throw new Error('Informe ao menos um dado ou mensagem para enviar ao membro.');
      }

      const id = safeId('pu');
      const nowIso = new Date().toISOString();
      const updateReq: ProfileUpdateRequest = stripUndefined({
        id,
        targetPhone: tUser.phone,
        senderPhone: sUser.phone,
        proposedName: safeName,
        proposedAvatar: safeAvatar,
        proposedPixKey: safePix,
        note: safeNote,
        status: 'pending',
        createdAt: nowIso
      });

      await setDoc(doc(db, 'profileUpdates', id), updateReq);

      const notifId = safeId('n');
      const notif: NotificationItem = {
        id: notifId,
        recipientPhone: tUser.phone,
        senderPhone: sUser.phone,
        type: 'profile_update_request',
        title: 'Dados enviados para atualizar seu cadastro',
        message: `${sUser.name} enviou uma sugestão para seu cadastro.${safeNote ? ` Obs: "${safeNote}"` : ''}`,
        relatedId: id,
        read: false,
        createdAt: nowIso
      };
      await setDoc(doc(db, 'notifications', notifId), notif);

      return { success: true, profileUpdate: updateReq };
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('obrigatórios') || err.message.includes('próprios dados') || err.message.includes('encontrado') || err.message.includes('reconhecido') || err.message.includes('Informe ao menos'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.CREATE, 'profileUpdates');
    }
  },

  async respondProfileUpdate(
    id: string,
    action: 'accept' | 'reject',
    actorPhone: string
  ): Promise<{ success: boolean; profileUpdate: ProfileUpdateRequest; user: User }> {
    const cleanActor = normalizePhone(actorPhone);
    try {
      const puRef = doc(db, 'profileUpdates', id);
      const puSnap = await getDoc(puRef);
      if (!puSnap.exists()) {
        throw new Error('Solicitação de atualização não encontrada.');
      }
      const updateReq = puSnap.data() as ProfileUpdateRequest;
      if (!phonesMatch(updateReq.targetPhone, cleanActor)) {
        throw new Error('Somente o próprio membro pode aprovar ou recusar alterações no seu cadastro.');
      }
      if (updateReq.status !== 'pending') {
        throw new Error('Esta solicitação já foi respondida.');
      }

      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      let userDocId: string | null = null;
      let targetUser: (User & { pin?: string; createdAt?: string }) | null = null;
      usersSnap.forEach(d => {
        const u = d.data() as User & { pin?: string; createdAt?: string };
        if (phonesMatch(u.phone, cleanActor)) {
          userDocId = d.id;
          targetUser = u;
        }
      });
      if (!userDocId || !targetUser) {
        throw new Error('Usuário não encontrado.');
      }
      const curUser = targetUser as User & { pin?: string; createdAt?: string };

      const nowIso = new Date().toISOString();
      const nextStatus: ProfileUpdateRequest['status'] = action === 'accept' ? 'accepted' : 'rejected';

      let finalUser: User = sanitizeUser(curUser);
      if (action === 'accept') {
        const updatedUserDoc = stripUndefined({
          id: curUser.id,
          name: updateReq.proposedName || curUser.name,
          phone: curUser.phone,
          pin: curUser.pin ?? '',
          avatar: updateReq.proposedAvatar || curUser.avatar,
          pixKey: updateReq.proposedPixKey || curUser.pixKey,
          createdAt: curUser.createdAt
        });
        await setDoc(doc(db, 'users', userDocId), updatedUserDoc);
        finalUser = sanitizeUser(updatedUserDoc);
      }

      const updatedReq: ProfileUpdateRequest = stripUndefined({
        ...updateReq,
        status: nextStatus,
        respondedAt: nowIso
      });
      await setDoc(puRef, updatedReq);

      // Mark related notifications read
      const notifsSnap = await getDocs(query(collection(db, 'notifications'), limit(500)));
      const markReads: Promise<any>[] = [];
      notifsSnap.forEach(d => {
        const n = d.data() as NotificationItem;
        if (n.relatedId === updateReq.id && phonesMatch(n.recipientPhone, cleanActor) && !n.read) {
          markReads.push(updateDoc(doc(db, 'notifications', d.id), { read: true }));
        }
      });
      await Promise.all(markReads);

      const respNotifId = safeId('n');
      const respNotif: NotificationItem = {
        id: respNotifId,
        recipientPhone: updateReq.senderPhone,
        senderPhone: finalUser.phone,
        type: 'profile_update_response',
        title: action === 'accept' ? 'Cadastro atualizado pelo membro' : 'Sugestão de atualização recusada',
        message:
          action === 'accept'
            ? `${finalUser.name} aceitou e aplicou os dados enviados no próprio cadastro.`
            : `${finalUser.name} recusou a sugestão de atualização cadastral.`,
        relatedId: updateReq.id,
        read: false,
        createdAt: nowIso
      };
      await setDoc(doc(db, 'notifications', respNotifId), respNotif);

      return { success: true, profileUpdate: updatedReq, user: finalUser };
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('não encontrada') || err.message.includes('Somente o próprio') || err.message.includes('respondida'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `profileUpdates/${id}`);
    }
  },

  async migratePhoneAcrossFirestore(oldPhone: string, newPhone: string): Promise<User> {
    const cleanOld = normalizePhone(oldPhone);
    const cleanNew = normalizePhone(newPhone);

    const [
      usersSnap,
      debtsSnap,
      paymentsSnap,
      recurringSnap,
      notifsSnap,
      profileSnap,
      reminderSnap
    ] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(500))),
      getDocs(query(collection(db, 'debts'), limit(1000))),
      getDocs(query(collection(db, 'payments'), limit(1000))),
      getDocs(query(collection(db, 'recurring'), limit(200))),
      getDocs(query(collection(db, 'notifications'), limit(500))),
      getDocs(query(collection(db, 'profileUpdates'), where('senderPhone', '!=', APK_CHUNK_SENDER), limit(200))),
      getDocs(query(collection(db, 'autoReminderConfigs'), limit(100)))
    ]);

    let targetDocId: string | null = null;
    let targetUser: (User & { pin?: string; createdAt?: string }) | null = null;
    let placeholderDocId: string | null = null;
    let placeholderUser: (User & { pin?: string }) | null = null;

    usersSnap.forEach(d => {
      const u = d.data() as User & { pin?: string; createdAt?: string };
      if (phonesMatch(u.phone, cleanOld)) {
        targetDocId = d.id;
        targetUser = u;
      } else if (phonesMatch(u.phone, cleanNew) && !u.pin) {
        placeholderDocId = d.id;
        placeholderUser = u;
      }
    });

    if (!targetDocId || !targetUser) {
      throw new Error('Usuário não encontrado.');
    }

    const cur = targetUser as User & { pin?: string; createdAt?: string };
    const ph = placeholderUser as (User & { pin?: string }) | null;
    const ops: Promise<any>[] = [];

    if (placeholderDocId && ph) {
      ops.push(deleteDoc(doc(db, 'users', placeholderDocId)));
    }

    const updatedTarget = stripUndefined({
      id: cur.id,
      name: cur.name,
      phone: cleanNew,
      pin: cur.pin ?? '',
      avatar: (!cur.avatar || cur.avatar === '👤') && ph?.avatar ? ph.avatar : cur.avatar,
      pixKey: !cur.pixKey && ph?.pixKey ? ph.pixKey : cur.pixKey,
      createdAt: cur.createdAt
    });
    ops.push(setDoc(doc(db, 'users', targetDocId), updatedTarget));

    const swap = (val: string) => (phonesMatch(val, cleanOld) ? cleanNew : val);

    debtsSnap.forEach(d => {
      const debt = d.data() as Debt;
      if (
        phonesMatch(debt.creatorPhone, cleanOld) ||
        phonesMatch(debt.creditorPhone, cleanOld) ||
        phonesMatch(debt.debtorPhone, cleanOld) ||
        (Array.isArray(debt.sharedPhones) && debt.sharedPhones.some(p => phonesMatch(p, cleanOld)))
      ) {
        ops.push(
          updateDoc(doc(db, 'debts', d.id), {
            creatorPhone: swap(debt.creatorPhone),
            creditorPhone: swap(debt.creditorPhone),
            debtorPhone: swap(debt.debtorPhone),
            ...(Array.isArray(debt.sharedPhones)
              ? { sharedPhones: debt.sharedPhones.map(swap) }
              : {})
          })
        );
      }
    });

    paymentsSnap.forEach(d => {
      const p = d.data() as Payment;
      if (phonesMatch(p.payerPhone, cleanOld) || phonesMatch(p.receiverPhone, cleanOld)) {
        ops.push(
          updateDoc(doc(db, 'payments', d.id), {
            payerPhone: swap(p.payerPhone),
            receiverPhone: swap(p.receiverPhone)
          })
        );
      }
    });

    recurringSnap.forEach(d => {
      const r = d.data() as RecurringItem;
      if (phonesMatch(r.creatorPhone, cleanOld) || phonesMatch(r.targetPhone, cleanOld)) {
        ops.push(
          updateDoc(doc(db, 'recurring', d.id), {
            creatorPhone: swap(r.creatorPhone),
            targetPhone: swap(r.targetPhone)
          })
        );
      }
    });

    notifsSnap.forEach(d => {
      const n = d.data() as NotificationItem;
      if (phonesMatch(n.recipientPhone, cleanOld) || phonesMatch(n.senderPhone, cleanOld)) {
        ops.push(
          updateDoc(doc(db, 'notifications', d.id), {
            recipientPhone: swap(n.recipientPhone),
            senderPhone: swap(n.senderPhone)
          })
        );
      }
    });

    profileSnap.forEach(d => {
      const pu = d.data() as ProfileUpdateRequest;
      if (phonesMatch(pu.targetPhone, cleanOld) || phonesMatch(pu.senderPhone, cleanOld)) {
        ops.push(
          updateDoc(doc(db, 'profileUpdates', d.id), {
            targetPhone: swap(pu.targetPhone),
            senderPhone: swap(pu.senderPhone)
          })
        );
      }
    });

    reminderSnap.forEach(d => {
      const cfg = d.data() as AutoReminderConfig;
      if (phonesMatch(cfg.creditorPhone, cleanOld)) {
        ops.push(
          updateDoc(doc(db, 'autoReminderConfigs', d.id), {
            creditorPhone: cleanNew
          })
        );
      }
    });

    await Promise.all(ops);
    return sanitizeUser(updatedTarget);
  },

  async requestPhoneChange(
    newPhone: string,
    actorPhone: string
  ): Promise<{
    status: 'pending' | 'completed';
    phoneChangeRequest?: PhoneChangeRequest;
    user?: User;
    authToken?: string;
  }> {
    const authPhone = normalizePhone(actorPhone);
    const cleanNew = normalizePhone(newPhone);
    if (!cleanNew || cleanNew.length < 8) {
      throw new Error('Informe um novo número válido (mínimo 8 dígitos).');
    }
    if (phonesMatch(cleanNew, authPhone)) {
      throw new Error('O novo número precisa ser diferente do número atual.');
    }

    try {
      const [usersSnap, debtsSnap, recurringSnap, pcSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(500))),
        getDocs(query(collection(db, 'debts'), limit(1000))),
        getDocs(query(collection(db, 'recurring'), limit(200))),
        getDocs(query(collection(db, 'phoneChangeRequests'), limit(100)))
      ]);

      let currentUser: (User & { pin?: string }) | null = null;
      let conflictingUser: (User & { pin?: string }) | null = null;
      const existingUsersPhones: string[] = [];

      usersSnap.forEach(d => {
        const u = d.data() as User & { pin?: string };
        existingUsersPhones.push(normalizePhone(u.phone));
        if (phonesMatch(u.phone, authPhone)) {
          currentUser = u;
        } else if (phonesMatch(u.phone, cleanNew) && u.pin) {
          conflictingUser = u;
        }
      });

      if (!currentUser) throw new Error('Usuário não encontrado.');
      if (conflictingUser) {
        throw new Error(`Este número já está em uso por ${(conflictingUser as User).name}.`);
      }

      const cur = currentUser as User;

      // Reject previous pending requests
      const rejectPromises: Promise<any>[] = [];
      const nowIso = new Date().toISOString();
      pcSnap.forEach(d => {
        const pc = d.data() as PhoneChangeRequest;
        if (phonesMatch(pc.oldPhone, authPhone) && pc.status === 'pending') {
          rejectPromises.push(
            updateDoc(doc(db, 'phoneChangeRequests', d.id), {
              status: 'rejected',
              completedAt: nowIso
            })
          );
        }
      });
      await Promise.all(rejectPromises);

      const hasRegisteredUser = (p: string) => existingUsersPhones.some(ep => phonesMatch(ep, p));
      const counterparties: string[] = [];
      const addCp = (p?: string) => {
        const clean = normalizePhone(p);
        if (
          clean &&
          !phonesMatch(clean, authPhone) &&
          hasRegisteredUser(clean) &&
          !counterparties.some(existing => phonesMatch(existing, clean))
        ) {
          counterparties.push(clean);
        }
      };

      debtsSnap.forEach(d => {
        const debt = d.data() as Debt;
        if (debt.status === 'rejected') return;
        if (
          phonesMatch(debt.debtorPhone, authPhone) ||
          phonesMatch(debt.creditorPhone, authPhone) ||
          phonesMatch(debt.creatorPhone, authPhone)
        ) {
          addCp(debt.debtorPhone);
          addCp(debt.creditorPhone);
          addCp(debt.creatorPhone);
        }
      });

      recurringSnap.forEach(d => {
        const r = d.data() as RecurringItem;
        if (phonesMatch(r.creatorPhone, authPhone) || phonesMatch(r.targetPhone, authPhone)) {
          addCp(r.creatorPhone);
          addCp(r.targetPhone);
        }
      });

      if (counterparties.length === 0) {
        const migratedUser = await this.migratePhoneAcrossFirestore(cur.phone, cleanNew);
        return {
          status: 'completed',
          user: migratedUser,
          authToken: `firebase_${migratedUser.phone}`
        };
      }

      const pcId = safeId('pc');
      const pcReq: PhoneChangeRequest = {
        id: pcId,
        userId: cur.id,
        oldPhone: cur.phone,
        newPhone: cleanNew,
        requesterName: cur.name,
        approvals: counterparties.map(p => ({ phone: p, status: 'pending' })),
        status: 'pending',
        createdAt: nowIso
      };

      await setDoc(doc(db, 'phoneChangeRequests', pcId), pcReq);

      await Promise.all(
        counterparties.map(cpPhone => {
          const nId = safeId('n_pc');
          const notif: NotificationItem = {
            id: nId,
            recipientPhone: cpPhone,
            senderPhone: cur.phone,
            type: 'phone_change_request',
            title: 'Solicitação de Troca de Número',
            message: `${cur.name} (${cur.phone}) quer trocar o número para ${cleanNew}. Aceite para atualizar todas as contas entre vocês.`,
            relatedId: pcId,
            read: false,
            createdAt: nowIso
          };
          return setDoc(doc(db, 'notifications', nId), notif);
        })
      );

      return { status: 'pending', phoneChangeRequest: pcReq };
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('número') || err.message.includes('em uso') || err.message.includes('não encontrado'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, 'phoneChangeRequests');
    }
  },

  async respondPhoneChange(
    id: string,
    action: 'accept' | 'reject',
    actorPhone: string
  ): Promise<{ success: boolean; phoneChangeRequest: PhoneChangeRequest; migrated: boolean }> {
    const authPhone = normalizePhone(actorPhone);
    try {
      const pcRef = doc(db, 'phoneChangeRequests', id);
      const pcSnap = await getDoc(pcRef);
      if (!pcSnap.exists()) {
        throw new Error('Solicitação de troca de número não encontrada.');
      }
      const pcReq = pcSnap.data() as PhoneChangeRequest;
      if (pcReq.status !== 'pending') {
        throw new Error('Esta solicitação de troca de número já foi encerrada.');
      }

      const approvalIdx = pcReq.approvals.findIndex(a => phonesMatch(a.phone, authPhone));
      if (approvalIdx === -1) {
        throw new Error('Você não está entre os envolvidos desta solicitação de troca de número.');
      }
      if (pcReq.approvals[approvalIdx].status !== 'pending') {
        throw new Error('Você já respondeu a esta solicitação.');
      }

      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      let responderName = authPhone;
      usersSnap.forEach(d => {
        const u = d.data() as User;
        if (phonesMatch(u.phone, authPhone)) responderName = u.name;
      });

      const nowIso = new Date().toISOString();
      const updatedApprovals = pcReq.approvals.map((a, idx) =>
        idx === approvalIdx
          ? {
              ...a,
              status: (action === 'accept' ? 'accepted' : 'rejected') as 'accepted' | 'rejected',
              respondedAt: nowIso
            }
          : a
      );

      const notifsSnap = await getDocs(query(collection(db, 'notifications'), limit(500)));
      const markReads: Promise<any>[] = [];
      notifsSnap.forEach(d => {
        const n = d.data() as NotificationItem;
        if (n.relatedId === pcReq.id && phonesMatch(n.recipientPhone, authPhone) && !n.read) {
          markReads.push(updateDoc(doc(db, 'notifications', d.id), { read: true }));
        }
      });
      await Promise.all(markReads);

      if (action === 'reject') {
        const updatedReq: PhoneChangeRequest = {
          ...pcReq,
          approvals: updatedApprovals,
          status: 'rejected',
          completedAt: nowIso
        };
        await setDoc(pcRef, updatedReq);

        const nId = safeId('n_pc_res');
        await setDoc(doc(db, 'notifications', nId), {
          id: nId,
          recipientPhone: pcReq.oldPhone,
          senderPhone: authPhone,
          type: 'phone_change_response',
          title: 'Troca de número recusada',
          message: `${responderName} recusou a troca de número de ${pcReq.oldPhone} para ${pcReq.newPhone}.`,
          relatedId: pcReq.id,
          read: false,
          createdAt: nowIso
        });
        return { success: true, phoneChangeRequest: updatedReq, migrated: false };
      }

      if (updatedApprovals.every(a => a.status === 'accepted')) {
        await this.migratePhoneAcrossFirestore(pcReq.oldPhone, pcReq.newPhone);
        const updatedReq: PhoneChangeRequest = {
          ...pcReq,
          approvals: updatedApprovals,
          status: 'completed',
          completedAt: nowIso
        };
        await setDoc(pcRef, updatedReq);

        const nId = safeId('n_pc_done');
        await setDoc(doc(db, 'notifications', nId), {
          id: nId,
          recipientPhone: pcReq.newPhone,
          senderPhone: authPhone,
          type: 'phone_change_response',
          title: 'Número alterado e contas atualizadas!',
          message: `Todos os envolvidos aceitaram! O número de ${pcReq.requesterName} foi atualizado de ${pcReq.oldPhone} para ${pcReq.newPhone}.`,
          relatedId: pcReq.id,
          read: false,
          createdAt: nowIso
        });
        return { success: true, phoneChangeRequest: updatedReq, migrated: true };
      }

      const updatedReq: PhoneChangeRequest = {
        ...pcReq,
        approvals: updatedApprovals
      };
      await setDoc(pcRef, updatedReq);

      const acceptedCount = updatedApprovals.filter(a => a.status === 'accepted').length;
      const nId = safeId('n_pc_part');
      await setDoc(doc(db, 'notifications', nId), {
        id: nId,
        recipientPhone: pcReq.oldPhone,
        senderPhone: authPhone,
        type: 'phone_change_response',
        title: 'Aceite parcial na troca de número',
        message: `${responderName} aceitou sua troca para ${pcReq.newPhone} (${acceptedCount}/${updatedApprovals.length} confirmaram).`,
        relatedId: pcReq.id,
        read: false,
        createdAt: nowIso
      });

      return { success: true, phoneChangeRequest: updatedReq, migrated: false };
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('não encontrada') || err.message.includes('encerrada') || err.message.includes('envolvidos') || err.message.includes('respondeu'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `phoneChangeRequests/${id}`);
    }
  },

  async sendDebtReminders(options: {
    creditorPhone: string;
    debtId?: string;
    includeUnconfirmed?: boolean;
    onlyNearOrOverdue?: boolean;
    isAutomatic?: boolean;
  }): Promise<{ sentCount: number; pushDeliveredCount: number }> {
    const cleanCreditor = normalizePhone(options.creditorPhone);
    const includeUnconfirmed = options.includeUnconfirmed ?? true;

    try {
      const [usersSnap, debtsSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(500))),
        getDocs(query(collection(db, 'debts'), limit(1000)))
      ]);

      let creditorName = 'Um membro';
      usersSnap.forEach(d => {
        const u = d.data() as User;
        if (phonesMatch(u.phone, cleanCreditor)) creditorName = u.name;
      });

      const matchingDebts: Debt[] = [];
      debtsSnap.forEach(d => {
        const debt = d.data() as Debt;
        if (options.debtId && debt.id !== options.debtId) return;
        if (!phonesMatch(debt.creditorPhone, cleanCreditor)) return;
        if (phonesMatch(debt.debtorPhone, cleanCreditor)) return;
        if (debt.amount <= 0) return;
        if (debt.status === 'settled' || debt.status === 'rejected') return;
        if (!includeUnconfirmed && debt.status !== 'confirmed') return;
        if (options.onlyNearOrOverdue && !isNearOrOverdue(debt.dueDate)) return;
        matchingDebts.push(debt);
      });

      if (matchingDebts.length === 0) {
        return { sentCount: 0, pushDeliveredCount: 0 };
      }

      const grouped = new Map<string, Debt[]>();
      matchingDebts.forEach(d => {
        const debtor = normalizePhone(d.debtorPhone);
        const existingKey = Array.from(grouped.keys()).find(k => phonesMatch(k, debtor)) || debtor;
        const list = grouped.get(existingKey) || [];
        list.push(d);
        grouped.set(existingKey, list);
      });

      const nowIso = new Date().toISOString();
      const writes: Promise<any>[] = [];
      let sentCount = 0;

      for (const [cleanDebtor, debtorDebts] of grouped.entries()) {
        const totalPending = debtorDebts.reduce((acc, d) => acc + d.amount, 0);
        const firstDesc = debtorDebts[0].description;
        const body =
          debtorDebts.length === 1
            ? `${creditorName} lembrou da dívida "${firstDesc}" no valor de R$ ${formatBrl(totalPending)}.`
            : `${creditorName} enviou um lembrete: ${debtorDebts.length} dívidas pendentes somando R$ ${formatBrl(totalPending)}.`;

        const nId = safeId('n_rem');
        const notif: NotificationItem = {
          id: nId,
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
        };
        writes.push(setDoc(doc(db, 'notifications', nId), notif));
        sentCount++;
      }

      await Promise.all(writes);
      return { sentCount, pushDeliveredCount: 0 };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'notifications');
    }
  },

  async saveAutoReminder(config: {
    creditorPhone: string;
    enabled: boolean;
    frequencyHours: number;
    includeUnconfirmed: boolean;
    onlyNearOrOverdue: boolean;
    runImmediately?: boolean;
  }): Promise<{ sentCount: number; pushDeliveredCount: number }> {
    const creditorPhone = normalizePhone(config.creditorPhone);
    const id = `ar_${creditorPhone}`.replace(/[^a-zA-Z0-9_-]/g, '_');

    try {
      let sentCount = 0;
      if (config.enabled && config.runImmediately) {
        const res = await this.sendDebtReminders({
          creditorPhone,
          includeUnconfirmed: config.includeUnconfirmed,
          onlyNearOrOverdue: config.onlyNearOrOverdue,
          isAutomatic: true
        });
        sentCount = res.sentCount;
      }

      const autoReminder = stripUndefined({
        id,
        creditorPhone,
        enabled: Boolean(config.enabled),
        frequencyHours: Math.min(720, Math.max(1, Number(config.frequencyHours) || 24)),
        includeUnconfirmed: config.includeUnconfirmed !== false,
        onlyNearOrOverdue: Boolean(config.onlyNearOrOverdue),
        lastRunAt: sentCount > 0 ? new Date().toISOString() : undefined,
        lastSentCount: sentCount > 0 ? sentCount : undefined
      });

      await setDoc(doc(db, 'autoReminderConfigs', id), autoReminder);
      return { sentCount, pushDeliveredCount: 0 };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `autoReminderConfigs/${id}`);
    }
  },

  async getApkUpdate(): Promise<{ apkUpdate: ApkUpdateInfo | null }> {
    try {
      const snap = await getDoc(doc(db, 'apkUpdates', 'latest'));
      return { apkUpdate: snap.exists() ? (snap.data() as ApkUpdateInfo) : null };
    } catch {
      return { apkUpdate: null };
    }
  },

  async publishApkUpdate(payload: {
    version?: string;
    message?: string;
    downloadUrl: string;
    senderPhone: string;
  }): Promise<{ success: boolean; apkUpdate: ApkUpdateInfo; notifiedCount: number; pushDeliveredCount: number }> {
    const cleanAdmin = normalizePhone(payload.senderPhone);
    if (!isApkUpdateAdmin(cleanAdmin)) {
      throw new Error('Somente o número autorizado (11 95329-2570) pode publicar atualizações do APK.');
    }

    const downloadUrl = (payload.downloadUrl || '').trim();
    if (!/^https?:\/\//i.test(downloadUrl)) {
      throw new Error('Link inválido para o arquivo APK na nuvem.');
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const autoVersion =
      (payload.version || '').trim().slice(0, 30) ||
      `${now.getDate().toString().padStart(2, '0')}.${(now.getMonth() + 1).toString().padStart(2, '0')}`;
    const autoMessage =
      (payload.message || '').trim().slice(0, 1000) ||
      'Nova versão do aplicativo TeDevo disponível na nuvem! Toque para baixar e atualizar.';

    try {
      const latestRef = doc(db, 'apkUpdates', 'latest');
      const existingSnap = await getDoc(latestRef);
      const preservedId =
        existingSnap.exists() && (existingSnap.data() as ApkUpdateInfo)?.id
          ? (existingSnap.data() as ApkUpdateInfo).id
          : 'latest';

      const apkUpdate: ApkUpdateInfo = {
        id: preservedId,
        version: autoVersion,
        message: autoMessage,
        downloadUrl: downloadUrl.slice(0, 500),
        publishedBy: ADMIN_APK_UPDATE_PHONE,
        publishedAt: nowIso
      };

      await setDoc(latestRef, apkUpdate);

      // Remove previous apk_update notifications so members only keep the latest update alert
      try {
        const prevNotifsSnap = await getDocs(query(collection(db, 'notifications'), limit(500)));
        const staleDeletes: Promise<void>[] = [];
        prevNotifsSnap.forEach(d => {
          const item = d.data() as NotificationItem;
          if (item.type === 'apk_update') {
            staleDeletes.push(deleteDoc(doc(db, 'notifications', d.id)));
          }
        });
        if (staleDeletes.length > 0) {
          await Promise.all(staleDeletes);
        }
      } catch {
        // Ignore cleanup errors
      }

      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      const uniqueRecipients = new Set<string>();
      usersSnap.forEach(d => {
        const u = d.data() as User;
        const p = normalizePhone(u.phone);
        if (p) uniqueRecipients.add(p);
      });

      const notifPromises: Promise<any>[] = [];
      uniqueRecipients.forEach(recipientPhone => {
        const notifId = safeId('n_apk');
        notifPromises.push(
          setDoc(doc(db, 'notifications', notifId), {
            id: notifId,
            recipientPhone,
            senderPhone: ADMIN_APK_UPDATE_PHONE,
            type: 'apk_update',
            title: '🚀 Nova Atualização do TeDevo disponível!',
            message: autoMessage,
            relatedId: apkUpdate.id,
            actionUrl: downloadUrl,
            read: false,
            createdAt: nowIso
          })
        );
      });
      await Promise.all(notifPromises);

      return {
        success: true,
        apkUpdate,
        notifiedCount: uniqueRecipients.size,
        pushDeliveredCount: 0
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'apkUpdates/latest');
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
    const cleanAdmin = normalizePhone(options.senderPhone);
    if (!isApkUpdateAdmin(cleanAdmin)) {
      throw new Error('Somente o número autorizado (11 95329-2570) pode enviar arquivos APK para a nuvem.');
    }
    if (!file) {
      throw new Error('Selecione um arquivo válido.');
    }
    if (file.size <= 0 || file.size > 110 * 1024 * 1024) {
      throw new Error('Tamanho de arquivo inválido (máximo permitido: 110 MB).');
    }

    const rawName = (file.name || 'TeDevo.apk');
    const safeFileName = (rawName.toLowerCase().endsWith('.zip') ? rawName.slice(0, -4) + '.apk' : rawName)
      .replace(/[^\w.\-() ]+/g, '_')
      .slice(0, 120) || 'TeDevo.apk';
    const uploadId = `apk_${Date.now()}`;
    const totalChunks = Math.ceil(file.size / APK_RAW_CHUNK_BYTES);
    const now = new Date();
    const nowIso = now.toISOString();

    const authToken = await auth.currentUser?.getIdToken().catch(() => null);

    options.onProgress?.(3);

    // Read file bytes AND prepare cleanup in parallel so upload starts immediately
    const [arrayBuffer, purgeHandle] = await Promise.all([
      file.arrayBuffer(),
      startBackgroundApkPurge(authToken)
    ]);
    const deletedCount = purgeHandle.deletedCount;
    const fullBytes = new Uint8Array(arrayBuffer);

    options.onProgress?.(6);

    // Upload 330 KB chunks via 8 parallel HTTP/2 REST PATCH streams
    // ~2.6 MB per network round-trip with automatic retries and smooth progress updates
    const CONCURRENCY = 8;
    let nextIdx = 0;
    let uploadedChunks = 0;

    const uploadWorker = async () => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= totalChunks) return;

        const byteStart = idx * APK_RAW_CHUNK_BYTES;
        const byteEnd = Math.min(byteStart + APK_RAW_CHUNK_BYTES, fullBytes.length);
        const slice = fullBytes.subarray(byteStart, byteEnd);
        const base64Data = uint8ArrayToBase64(slice);
        const chunkId = `apkc_${uploadId}_${String(idx).padStart(4, '0')}`;

        await firestoreRestPatchStringFields(
          'profileUpdates',
          chunkId,
          {
            id: chunkId,
            targetPhone: ADMIN_APK_UPDATE_PHONE,
            senderPhone: APK_CHUNK_SENDER,
            proposedName: uploadId,
            proposedAvatar: base64Data,
            proposedPixKey: `${idx}:${totalChunks}:${file.size}`,
            note: safeFileName,
            status: 'accepted',
            createdAt: nowIso
          },
          authToken
        );

        uploadedChunks += 1;
        const pct = Math.min(95, Math.max(7, Math.round((uploadedChunks / totalChunks) * 89) + 6));
        options.onProgress?.(pct);
      }
    };

    const workers = Array.from({ length: Math.min(CONCURRENCY, totalChunks) }, () => uploadWorker());
    await Promise.all([...workers, purgeHandle.done]);

    const downloadUrl = `https://tedevo-cloud.app/apk-cloud/${uploadId}/${encodeURIComponent(safeFileName)}?c=${totalChunks}`;
    const autoVersion =
      (options.version || '').trim().slice(0, 30) ||
      `${now.getDate().toString().padStart(2, '0')}.${(now.getMonth() + 1).toString().padStart(2, '0')}`;

    // Write apkUpdates/latest via REST with strictly the 6 allowed fields from security rules
    await firestoreRestPatchStringFields(
      'apkUpdates',
      'latest',
      {
        id: uploadId,
        version: autoVersion,
        message: 'Nova versão do aplicativo TeDevo disponível na nuvem! Toque para baixar e atualizar.',
        downloadUrl: downloadUrl.slice(0, 500),
        publishedBy: ADMIN_APK_UPDATE_PHONE,
        publishedAt: nowIso
      },
      authToken
    );

    options.onProgress?.(100);

    return {
      downloadUrl,
      fileName: safeFileName,
      fileSize: file.size,
      storagePath: `apk-cloud/${uploadId}/${safeFileName}`,
      deletedOldFiles: deletedCount > 0 ? 1 : 0,
      remainingCloudFiles: 1
    };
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
    let targetUploadId = '';
    if (urlOrUploadId) {
      const m = urlOrUploadId.match(/\/apk-cloud\/([a-zA-Z0-9_\-]+)/);
      if (m && m[1]) {
        targetUploadId = m[1];
      } else if (/^apk_[a-zA-Z0-9_\-]+$/.test(urlOrUploadId.trim())) {
        targetUploadId = urlOrUploadId.trim();
      }
    }

    // If targetUploadId not explicitly given, read from apkUpdates/latest
    if (!targetUploadId) {
      try {
        const latestSnap = await getDoc(doc(db, 'apkUpdates', 'latest'));
        if (latestSnap.exists()) {
          const lData = latestSnap.data() as ApkUpdateInfo;
          if (lData.id) {
            targetUploadId = lData.id;
          }
        }
      } catch {
        // Fallback to query below
      }
    }

    onProgress?.(5);
    let snap = targetUploadId
      ? await getDocs(
          query(collection(db, 'profileUpdates'), where('proposedName', '==', targetUploadId), limit(1200))
        )
      : await getDocs(
          query(collection(db, 'profileUpdates'), where('senderPhone', '==', APK_CHUNK_SENDER), limit(1200))
        );

    if (snap.empty && targetUploadId) {
      snap = await getDocs(
        query(collection(db, 'profileUpdates'), where('senderPhone', '==', APK_CHUNK_SENDER), limit(1200))
      );
    }

    if (snap.empty) {
      throw new Error('Nenhum arquivo .apk encontrado na nuvem no momento.');
    }

    const byUpload = new Map<string, ProfileUpdateRequest[]>();
    snap.forEach(d => {
      const item = d.data() as ProfileUpdateRequest;
      const uid = item.proposedName || 'unknown';
      const arr = byUpload.get(uid) || [];
      arr.push(item);
      byUpload.set(uid, arr);
    });

    let selectedList = targetUploadId ? byUpload.get(targetUploadId) : undefined;
    if (!selectedList || selectedList.length === 0) {
      // Pick the upload group with the most chunks or latest ID
      const sortedIds = Array.from(byUpload.keys()).sort((a, b) => b.localeCompare(a));
      selectedList = sortedIds[0] ? byUpload.get(sortedIds[0]) : undefined;
    }

    if (!selectedList || selectedList.length === 0) {
      throw new Error('Arquivo .apk não encontrado na nuvem.');
    }

    const chunkMap = new Map<number, { data: string; totalChunks: number; fileSize: number; fileName: string }>();
    let expectedTotal = 0;
    let expectedFileSize = 0;
    let fileName = 'TeDevo.apk';

    selectedList.forEach(item => {
      const parts = (item.proposedPixKey || '0:1:0').split(':');
      const idx = Number(parts[0]) || 0;
      const total = Number(parts[1]) || selectedList!.length;
      const sz = Number(parts[2]) || 0;
      if (total > expectedTotal) expectedTotal = total;
      if (sz > expectedFileSize) expectedFileSize = sz;
      if (item.note) fileName = item.note;
      chunkMap.set(idx, {
        data: item.proposedAvatar || '',
        totalChunks: total,
        fileSize: sz,
        fileName: item.note || 'TeDevo.apk'
      });
    });

    if (expectedTotal === 0 || chunkMap.size < expectedTotal) {
      throw new Error(`Arquivo incompleto na nuvem (${chunkMap.size} de ${expectedTotal} partes). Reenvie o APK.`);
    }

    const chunks: Uint8Array[] = [];
    const base64Chunks: string[] = [];
    let assembledBytes = 0;

    for (let i = 0; i < expectedTotal; i++) {
      const entry = chunkMap.get(i);
      if (!entry || !entry.data) {
        throw new Error(`Parte ${i + 1} de ${expectedTotal} ausente na nuvem.`);
      }
      base64Chunks.push(entry.data);
      const chunkBytes = base64ToUint8Array(entry.data);
      chunks.push(chunkBytes);
      assembledBytes += chunkBytes.length;
      const pct = Math.min(99, Math.max(10, Math.round(((i + 1) / expectedTotal) * 100)));
      onProgress?.(pct);
    }

    if (expectedFileSize > 0 && assembledBytes !== expectedFileSize) {
      console.warn(`Verificação de integridade: esperado ${expectedFileSize} bytes, obtido ${assembledBytes} bytes.`);
    }

    onProgress?.(100);
    return {
      fileName: fileName || 'TeDevo.apk',
      fileSize: expectedFileSize > 0 ? expectedFileSize : assembledBytes,
      chunks,
      base64Chunks,
      totalChunks: expectedTotal
    };
  },

  async getApkCloudFiles(): Promise<{ count: number; files: string[]; latestUrl?: string }> {
    try {
      const latestSnap = await getDoc(doc(db, 'apkUpdates', 'latest')).catch(() => null);
      if (!latestSnap || !latestSnap.exists()) {
        return { count: 0, files: [] };
      }
      const data = latestSnap.data() as ApkUpdateInfo;
      if (!data || !data.downloadUrl) {
        return { count: 0, files: [] };
      }
      const urlParts = data.downloadUrl.split('/');
      const rawName = urlParts[urlParts.length - 1] || 'TeDevo.apk';
      const decodedName = decodeURIComponent(rawName);
      return {
        count: 1,
        files: [decodedName],
        latestUrl: data.downloadUrl
      };
    } catch {
      return { count: 0, files: [] };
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
    const cleanAdmin = normalizePhone(senderPhone);
    if (!isApkUpdateAdmin(cleanAdmin)) {
      throw new Error('Somente o número autorizado (11 95329-2570) pode excluir o APK da nuvem.');
    }

    let deletedNotifications = 0;

    try {
      // 1. Instantly purge all APK chunks and apkUpdates/latest in atomic batches (< 500ms)
      const deletedChunks = await purgeAllApkChunksAndRecords();

      // 2. Remove apk_update notifications using batch delete
      try {
        const notifsSnap = await getDocs(query(collection(db, 'notifications'), limit(500)));
        const staleDocs = notifsSnap.docs.filter(d => {
          const item = d.data() as NotificationItem;
          return item.type === 'apk_update';
        });

        if (staleDocs.length > 0) {
          for (let i = 0; i < staleDocs.length; i += 450) {
            const batch = writeBatch(db);
            const slice = staleDocs.slice(i, i + 450);
            slice.forEach(d => batch.delete(d.ref));
            await batch.commit();
            deletedNotifications += slice.length;
          }
        }
      } catch {
        // Ignore notification cleanup errors
      }

      return {
        success: true,
        deletedStorageFiles: deletedChunks > 0 ? 1 : 0,
        deletedNotifications,
        remainingCloudFiles: 0
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'apkUpdates/latest');
    }
  }
};
