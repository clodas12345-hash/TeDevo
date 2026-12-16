import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import * as webpush from 'web-push';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '5mb' }));

const DATA_FILE = path.join(__dirname, 'data.json');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_COOKIE_NAME = 'tedevo_session';
const APP_LOGO_PATH = '/assets/aistudio/file_000000004a44820eaa9eab6433516e8e_3fa97a16.png';

interface User {
  id: string;
  name: string;
  phone: string;
  pin: string;
  avatar?: string;
  pixKey?: string;
}

interface Debt {
  id: string;
  creatorPhone: string;
  creditorPhone: string; // Quem vai receber
  debtorPhone: string;   // Quem deve
  amount: number;        // Valor restante atual
  originalAmount: number;// Valor original
  description: string;
  category: string;
  date: string;
  dueDate?: string;
  status: 'pending_confirmation' | 'confirmed' | 'settled' | 'rejected';
  sharedPhones?: string[]; // Se for divisão entre vários
  installmentNumber?: number;
  totalInstallments?: number;
  parentInstallmentId?: string;
}

interface Payment {
  id: string;
  debtId?: string;
  payerPhone: string;
  receiverPhone: string;
  amount: number;
  date: string;
  note: string;
}

interface NotificationItem {
  id: string;
  recipientPhone: string;
  senderPhone: string;
  type:
    | 'debt_request'
    | 'debt_confirmed'
    | 'payment_received'
    | 'payment_reminder'
    | 'rejected'
    | 'profile_update_request'
    | 'profile_update_response'
    | 'phone_change_request'
    | 'phone_change_response'
    | 'apk_update';
  title: string;
  message: string;
  relatedId: string;
  actionUrl?: string;
  read: boolean;
  createdAt: string;
}

interface ApkUpdateInfo {
  id: string;
  version: string;
  message: string;
  downloadUrl: string;
  publishedBy: string;
  publishedAt: string;
}

interface PushSubscriptionRecord {
  phone: string;
  subscription: webpush.PushSubscription;
  updatedAt: string;
}

interface AutoReminderConfig {
  creditorPhone: string;
  enabled: boolean;
  frequencyHours: number;
  includeUnconfirmed: boolean;
  onlyNearOrOverdue: boolean;
  lastRunAt?: string;
  lastSentCount?: number;
}

interface ProfileUpdateRequest {
  id: string;
  targetPhone: string;
  senderPhone: string;
  proposedName?: string;
  proposedAvatar?: string;
  proposedPixKey?: string;
  note?: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
  respondedAt?: string;
}

interface PhoneChangeApproval {
  phone: string;
  status: 'pending' | 'accepted' | 'rejected';
  respondedAt?: string;
}

interface PhoneChangeRequest {
  id: string;
  userId: string;
  oldPhone: string;
  newPhone: string;
  requesterName: string;
  approvals: PhoneChangeApproval[];
  status: 'pending' | 'completed' | 'rejected';
  createdAt: string;
  completedAt?: string;
}

interface RecurringItem {
  id: string;
  title: string;
  amount: number;
  creatorPhone: string;
  targetPhone: string;
  frequencyDays: number;
  nextDueDate: string;
  description: string;
  isInstallment?: boolean;
  totalInstallments?: number;
  installmentTotalAmount?: number;
  role?: 'i_am_debtor' | 'i_am_creditor';
}

interface AppData {
  users: User[];
  debts: Debt[];
  payments: Payment[];
  notifications: NotificationItem[];
  recurring: RecurringItem[];
  profileUpdates?: ProfileUpdateRequest[];
  phoneChangeRequests?: PhoneChangeRequest[];
  vapidKeys?: { publicKey: string; privateKey: string };
  pushSubscriptions?: PushSubscriptionRecord[];
  autoReminderConfigs?: AutoReminderConfig[];
  reminderHistory?: Record<string, string>;
  dueDateNotifiedKeys?: string[];
  apkUpdate?: ApkUpdateInfo;
}

const ADMIN_APK_UPDATE_PHONE = '11953292570';

const initialData: AppData = {
  users: [],
  debts: [],
  payments: [],
  notifications: [],
  recurring: [],
  profileUpdates: [],
  phoneChangeRequests: [],
  pushSubscriptions: [],
  autoReminderConfigs: [],
  reminderHistory: {},
  dueDateNotifiedKeys: [],
  apkUpdate: undefined
};

function loadData(): AppData {
  if (fs.existsSync(DATA_FILE)) {
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return {
        users: (parsed.users || []).map((u: User) => ({ ...u, phone: normalizePhone(u.phone) })),
        debts: (parsed.debts || []).map((d: Debt) => ({
          ...d,
          creatorPhone: normalizePhone(d.creatorPhone),
          creditorPhone: normalizePhone(d.creditorPhone),
          debtorPhone: normalizePhone(d.debtorPhone),
          sharedPhones: Array.isArray(d.sharedPhones)
            ? Array.from(new Set(d.sharedPhones.map(normalizePhone).filter(Boolean)))
            : []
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
        vapidKeys: parsed.vapidKeys,
        pushSubscriptions: parsed.pushSubscriptions || [],
        autoReminderConfigs: parsed.autoReminderConfigs || [],
        reminderHistory: parsed.reminderHistory || {},
        dueDateNotifiedKeys: parsed.dueDateNotifiedKeys || [],
        apkUpdate: parsed.apkUpdate || undefined
      };
    } catch {
      return initialData;
    }
  }
  saveData(initialData);
  return initialData;
}

function saveData(data: AppData) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function ensureVapidKeys(data: AppData): { publicKey: string; privateKey: string } {
  const envPublic = process.env.VAPID_PUBLIC_KEY;
  const envPrivate = process.env.VAPID_PRIVATE_KEY;
  if (envPublic && envPrivate) {
    webpush.setVapidDetails('mailto:suporte@tedevo.app', envPublic, envPrivate);
    return { publicKey: envPublic, privateKey: envPrivate };
  }
  if (!data.vapidKeys?.publicKey || !data.vapidKeys?.privateKey) {
    data.vapidKeys = webpush.generateVAPIDKeys();
    saveData(data);
  }
  webpush.setVapidDetails('mailto:suporte@tedevo.app', data.vapidKeys.publicKey, data.vapidKeys.privateKey);
  return data.vapidKeys;
}

async function sendWebPushToPhone(
  data: AppData,
  recipientPhone: string,
  payload: { title: string; body: string; url?: string; tag?: string }
): Promise<number> {
  const cleanRecipient = normalizePhone(recipientPhone);
  const subs = (data.pushSubscriptions || []).filter(
    s => normalizePhone(s.phone) === cleanRecipient
  );
  if (subs.length === 0) return 0;

  ensureVapidKeys(data);
  let delivered = 0;
  const staleEndpoints = new Set<string>();

  await Promise.all(
    subs.map(async record => {
      try {
        await webpush.sendNotification(
          record.subscription,
          JSON.stringify({
            title: payload.title,
            body: payload.body,
            icon: APP_LOGO_PATH,
            tag: payload.tag || `tedevo-${cleanRecipient}`,
            url: payload.url || '/'
          })
        );
        delivered++;
      } catch (err: any) {
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          staleEndpoints.add(record.subscription.endpoint);
        }
      }
    })
  );

  if (staleEndpoints.size > 0 && data.pushSubscriptions) {
    data.pushSubscriptions = data.pushSubscriptions.filter(
      s => !staleEndpoints.has(s.subscription.endpoint)
    );
  }
  return delivered;
}

function isNearOrOverdue(dueDateStr?: string): boolean {
  if (!dueDateStr) return true;
  const dueMs = new Date(dueDateStr + 'T23:59:59').getTime();
  if (isNaN(dueMs)) return true;
  const threeDaysAhead = Date.now() + 3 * 86400000;
  return dueMs <= threeDaysAhead;
}

async function dispatchDebtReminders(
  data: AppData,
  options: {
    creditorPhone: string;
    debtId?: string;
    includeUnconfirmed?: boolean;
    onlyNearOrOverdue?: boolean;
    cooldownHours?: number;
    isAutomatic?: boolean;
  }
): Promise<{ sentCount: number; pushDeliveredCount: number; notificationsCreated: NotificationItem[] }> {
  const cleanCreditor = normalizePhone(options.creditorPhone);
  const creditorUser = data.users.find(u => phonesMatch(u.phone, cleanCreditor));
  const creditorName = creditorUser?.name || 'Um membro';
  const includeUnconfirmed = options.includeUnconfirmed ?? true;

  let matchingDebts = data.debts.filter(d => {
    if (options.debtId && d.id !== options.debtId) return false;
    if (!phonesMatch(d.creditorPhone, cleanCreditor)) return false;
    if (phonesMatch(d.debtorPhone, cleanCreditor)) return false;
    if (d.amount <= 0) return false;
    if (d.status === 'settled' || d.status === 'rejected') return false;
    if (!includeUnconfirmed && d.status !== 'confirmed') return false;
    if (options.onlyNearOrOverdue && !isNearOrOverdue(d.dueDate)) return false;
    return true;
  });

  if (matchingDebts.length === 0) {
    return { sentCount: 0, pushDeliveredCount: 0, notificationsCreated: [] };
  }

  // Group by debtorPhone so each debtor receives a clear reminder
  const groupedByDebtor = new Map<string, Debt[]>();
  matchingDebts.forEach(d => {
    const cleanDebtor = normalizePhone(d.debtorPhone);
    const list = groupedByDebtor.get(cleanDebtor) || [];
    list.push(d);
    groupedByDebtor.set(cleanDebtor, list);
  });

  if (!data.reminderHistory) {
    data.reminderHistory = {};
  }

  let pushDeliveredCount = 0;
  const notificationsCreated: NotificationItem[] = [];
  const nowIso = new Date().toISOString();

  for (const [cleanDebtor, debtorDebts] of groupedByDebtor.entries()) {
    const historyKey = `${cleanCreditor}:${cleanDebtor}`;
    if (options.cooldownHours && options.cooldownHours > 0) {
      const lastSentIso = data.reminderHistory[historyKey];
      if (lastSentIso) {
        const elapsedHours = (Date.now() - new Date(lastSentIso).getTime()) / 3600000;
        if (elapsedHours < options.cooldownHours) {
          continue;
        }
      }
    }

    const totalPending = debtorDebts.reduce((acc, d) => acc + d.amount, 0);
    const pendingConfirmCount = debtorDebts.filter(d => d.status === 'pending_confirmation').length;
    const firstDesc = debtorDebts[0].description;

    const title = options.isAutomatic
      ? `Lembrete automático de cobrança (${creditorName})`
      : `Lembrete de pagamento (${creditorName})`;

    const body =
      debtorDebts.length === 1
        ? `${creditorName} lembrou da dívida "${firstDesc}" no valor de R$ ${totalPending.toFixed(2)}${
            debtorDebts[0].dueDate ? ` (venc. ${debtorDebts[0].dueDate})` : ''
          }.${pendingConfirmCount > 0 ? ' Pendente de confirmação.' : ''}`
        : `${creditorName} enviou um lembrete: você tem ${debtorDebts.length} dívidas pendentes somando R$ ${totalPending.toFixed(2)}.`;

    const notif: NotificationItem = {
      id: `n_rem_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      recipientPhone: cleanDebtor,
      senderPhone: cleanCreditor,
      type: 'payment_reminder',
      title,
      message: body,
      relatedId: debtorDebts[0].id,
      read: false,
      createdAt: nowIso
    };

    data.notifications.unshift(notif);
    notificationsCreated.push(notif);
    data.reminderHistory[historyKey] = nowIso;

    const delivered = await sendWebPushToPhone(data, cleanDebtor, {
      title,
      body,
      tag: `tedevo-rem-${cleanCreditor}-${cleanDebtor}`,
      url: '/'
    });
    pushDeliveredCount += delivered;
  }

  return {
    sentCount: notificationsCreated.length,
    pushDeliveredCount,
    notificationsCreated
  };
}

function normalizePhone(p: string | undefined | null): string {
  if (!p) return '';
  let digits = String(p).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length >= 14 && digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length >= 12 && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  if ((digits.length === 13 || digits.length === 14) && digits.startsWith('0')) {
    digits = digits.slice(3);
  }
  if (digits.length >= 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length >= 12 && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  return digits;
}

function phonesMatch(a: string | undefined | null, b: string | undefined | null): boolean {
  const na = normalizePhone(a);
  const nb = normalizePhone(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length === 11 && nb.length === 10 && na.slice(0, 2) === nb.slice(0, 2) && na[2] === '9') {
    return na.slice(3) === nb.slice(2);
  }
  if (nb.length === 11 && na.length === 10 && nb.slice(0, 2) === na.slice(0, 2) && nb[2] === '9') {
    return nb.slice(3) === na.slice(2);
  }
  return false;
}

function sanitizeUser(u: User): Omit<User, 'pin'> {
  const { pin: _pin, ...safeUser } = u;
  return safeUser;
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
  // Allow plain emoji / short icon text without HTML/protocol injection
  if (trimmed.length <= 16 && !/[<>:]/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function createSessionToken(phone: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      phone: normalizePhone(phone),
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (!parsed || typeof parsed.phone !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return normalizePhone(parsed.phone);
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  cookieHeader.split(';').forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      const key = pair.slice(0, idx).trim();
      const val = decodeURIComponent(pair.slice(idx + 1).trim());
      result[key] = val;
    }
  });
  return result;
}

function isOriginTrusted(req: express.Request): boolean {
  if (req.headers['x-requested-with'] === 'TeDevo') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (!origin || !host) return true;
  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

function getAuthenticatedPhone(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const verified = verifySessionToken(authHeader.slice(7).trim());
    if (verified) return verified;
  }

  if (!isOriginTrusted(req)) {
    return null;
  }
  const cookies = parseCookies(req.headers.cookie);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
}

function setSessionCookie(req: express.Request, res: express.Response, token: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${30 * 24 * 60 * 60}`
  ];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

const ALLOWED_CAPACITOR_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'ionic://localhost'
]);

// Enable CORS for 100% online Capacitor Android APK and prevent stale caching
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  let allowOrigin = false;
  if (origin) {
    if (ALLOWED_CAPACITOR_ORIGINS.has(origin) || /^https?:\/\/localhost(:\d+)?$/i.test(origin)) {
      allowOrigin = true;
    } else if (host) {
      try {
        allowOrigin = new URL(origin).host === host;
      } catch {
        allowOrigin = false;
      }
    }
  }

  if (allowOrigin && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Requested-With, Cache-Control, Pragma'
  );
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// API Routes
app.get('/api/data', (req, res) => {
  const data = loadData();
  res.json({
    users: data.users.map(sanitizeUser),
    debts: data.debts,
    payments: data.payments,
    notifications: data.notifications,
    recurring: data.recurring,
    profileUpdates: data.profileUpdates || [],
    phoneChangeRequests: data.phoneChangeRequests || [],
    autoReminderConfigs: data.autoReminderConfigs || [],
    apkUpdate: data.apkUpdate || null
  });
});

const OFFICIAL_APK_DRIVE_URL =
  'https://drive.google.com/drive/folders/1OD5MB_Hp_HoLf4PZwlW7UPoNmW4jOd9I';

function extractGoogleDriveFileId(url?: string | null): string | null {
  if (!url) return null;
  const clean = url.trim();
  const fileMatch = clean.match(/\/file\/d\/([a-zA-Z0-9_-]{20,})/);
  if (fileMatch) return fileMatch[1];
  if (!clean.includes('/folders/')) {
    const idMatch = clean.match(/[?&]id=([a-zA-Z0-9_-]{20,})/);
    if (idMatch) return idMatch[1];
  }
  const openMatch = clean.match(/\/open\?[^#]*\bid=([a-zA-Z0-9_-]{20,})/);
  if (openMatch) return openMatch[1];
  const ucMatch = clean.match(/\/uc\?[^#]*\bid=([a-zA-Z0-9_-]{20,})/);
  if (ucMatch) return ucMatch[1];
  return null;
}

function extractGoogleDriveFolderId(url?: string | null): string | null {
  if (!url) return null;
  const clean = url.trim();
  const folderMatch = clean.match(/\/folders\/([a-zA-Z0-9_-]{20,})/);
  if (folderMatch) return folderMatch[1];
  if (clean.includes('/folders/') || clean.includes('drive_folder') || clean.includes('embeddedfolderview')) {
    const idMatch = clean.match(/[?&]id=([a-zA-Z0-9_-]{20,})/);
    if (idMatch) return idMatch[1];
  }
  return null;
}

async function findFileInDriveFolder(folderId: string): Promise<{ fileId: string; fileName?: string } | null> {
  const sources = [
    `https://drive.google.com/embeddedfolderview?id=${folderId}#list`,
    `https://drive.google.com/drive/folders/${folderId}`
  ];
  for (const src of sources) {
    try {
      const res = await fetch(src, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
        }
      });
      if (!res.ok) continue;
      const html = await res.text();

      // Look for files ending in .apk
      const apkMatch =
        html.match(/\["([a-zA-Z0-9_-]{25,45})",null,"([^"]+\.apk)"/i) ||
        html.match(/href="https:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{25,45})\/[^"]*"\s*[^>]*>([^<]*\.apk)/i);
      if (apkMatch) {
        return { fileId: apkMatch[1], fileName: apkMatch[2] };
      }

      // Look for direct download link in embeddedfolderview
      const ucMatch = html.match(/\/uc\?(?:[^"'\s>]*&)?id=([a-zA-Z0-9_-]{25,45})/);
      if (ucMatch) {
        return { fileId: ucMatch[1] };
      }

      // Look for any file link in embeddedfolderview
      const fileMatch = html.match(/\/file\/d\/([a-zA-Z0-9_-]{25,45})/);
      if (fileMatch) {
        return { fileId: fileMatch[1] };
      }
    } catch {
      // Continue to next source
    }
  }
  return null;
}

// Cloud APK Update Check & Exclusive Admin Broadcast (only 11953292570)
app.get('/api/apk-update', (req, res) => {
  const data = loadData();
  res.json({ apkUpdate: data.apkUpdate || null });
});

app.get('/api/apk/resolve-drive', async (req, res) => {
  const targetUrl =
    typeof req.query?.url === 'string' && req.query.url.trim()
      ? req.query.url.trim()
      : OFFICIAL_APK_DRIVE_URL;

  const fileId = extractGoogleDriveFileId(targetUrl);
  if (fileId) {
    return res.json({
      found: true,
      fileId,
      directUrl: `https://drive.google.com/uc?export=download&confirm=t&id=${fileId}`
    });
  }

  const folderId = extractGoogleDriveFolderId(targetUrl);
  if (folderId) {
    const found = await findFileInDriveFolder(folderId);
    if (found?.fileId) {
      return res.json({
        found: true,
        fileId: found.fileId,
        fileName: found.fileName,
        directUrl: `https://drive.google.com/uc?export=download&confirm=t&id=${found.fileId}`
      });
    }
    return res.json({
      found: false,
      folderId,
      message: 'Nenhum arquivo APK detectado na pasta ainda.'
    });
  }

  return res.json({ found: false, message: 'URL não reconhecida como Google Drive.' });
});

app.get('/api/apk/download', async (req, res) => {
  const data = loadData();
  const rawUrl =
    typeof req.query?.url === 'string' && req.query.url.trim()
      ? req.query.url.trim()
      : data.apkUpdate?.downloadUrl || OFFICIAL_APK_DRIVE_URL;

  // 1. If it's already a direct Google Drive export download link:
  if (rawUrl.includes('/uc?') && rawUrl.includes('export=download')) {
    const finalUrl = rawUrl.includes('confirm=t') ? rawUrl : `${rawUrl}&confirm=t`;
    return res.redirect(302, finalUrl);
  }

  // 2. Is it a Google Drive file link?
  const fileId = extractGoogleDriveFileId(rawUrl);
  if (fileId) {
    return res.redirect(302, `https://drive.google.com/uc?export=download&confirm=t&id=${fileId}`);
  }

  // 3. Is it a Google Drive folder?
  const folderId = extractGoogleDriveFolderId(rawUrl);
  if (folderId) {
    const found = await findFileInDriveFolder(folderId);
    if (found?.fileId) {
      return res.redirect(302, `https://drive.google.com/uc?export=download&confirm=t&id=${found.fileId}`);
    }
    // Fallback if empty folder: redirect to Google Drive folder page
    return res.redirect(302, `https://drive.google.com/drive/folders/${folderId}`);
  }

  // 4. Any other direct URL:
  if (/^https?:\/\//i.test(rawUrl)) {
    return res.redirect(302, rawUrl);
  }

  res.redirect(302, OFFICIAL_APK_DRIVE_URL);
});

app.post('/api/apk-update', async (req, res) => {
  const authPhone = getAuthenticatedPhone(req);
  if (!authPhone) {
    return res.status(401).json({
      error: 'Confirme seu PIN para publicar uma atualização do APK para todos os membros.',
      requiresReauth: true
    });
  }
  if (authPhone !== ADMIN_APK_UPDATE_PHONE) {
    return res.status(403).json({
      error: 'Acesso exclusivo: somente o número 11 95329-2570 pode notificar atualizações do APK.'
    });
  }

  const version = typeof req.body?.version === 'string' ? req.body.version.trim() : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const downloadUrl = typeof req.body?.downloadUrl === 'string' ? req.body.downloadUrl.trim() : '';

  if (!version) {
    return res.status(400).json({ error: 'Informe a versão da atualização (ex: 1.2.0).' });
  }
  if (!message) {
    return res.status(400).json({ error: 'Informe uma mensagem sobre a atualização.' });
  }
  if (!/^https?:\/\/[^\s<>"]+$/i.test(downloadUrl)) {
    return res.status(400).json({ error: 'Informe um link válido na nuvem (https://...) para baixar o APK.' });
  }

  const data = loadData();
  const apkUpdate: ApkUpdateInfo = {
    id: 'apk_' + Date.now(),
    version,
    message,
    downloadUrl,
    publishedBy: ADMIN_APK_UPDATE_PHONE,
    publishedAt: new Date().toISOString()
  };
  data.apkUpdate = apkUpdate;

  const uniqueRecipients = new Set<string>(
    data.users.map(u => normalizePhone(u.phone)).filter(Boolean)
  );
  const nowIso = new Date().toISOString();
  const title = `🚀 Nova Atualização do TeDevo (v${version})`;
  const body = `${message} Toque para baixar a nova versão na nuvem.`;

  let notifiedCount = 0;
  let pushDeliveredCount = 0;

  for (const recipientPhone of uniqueRecipients) {
    data.notifications.unshift({
      id: `n_apk_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      recipientPhone,
      senderPhone: ADMIN_APK_UPDATE_PHONE,
      type: 'apk_update',
      title,
      message: body,
      relatedId: apkUpdate.id,
      actionUrl: downloadUrl,
      read: false,
      createdAt: nowIso
    });
    notifiedCount++;

    const delivered = await sendWebPushToPhone(data, recipientPhone, {
      title,
      body,
      tag: `tedevo-apk-${apkUpdate.id}`,
      url: downloadUrl
    });
    pushDeliveredCount += delivered;
  }

  saveData(data);
  res.json({ success: true, apkUpdate, notifiedCount, pushDeliveredCount });
});

// Web Push VAPID public key
app.get('/api/push/vapid-public-key', (req, res) => {
  const data = loadData();
  const keys = ensureVapidKeys(data);
  res.json({ publicKey: keys.publicKey });
});

// Register Web Push subscription for a user phone
app.post('/api/push/subscribe', (req, res) => {
  const { phone, subscription } = req.body;
  const clean = normalizePhone(phone);
  if (!clean || !subscription?.endpoint) {
    return res.status(400).json({ error: 'Telefone e inscrição push são obrigatórios.' });
  }
  const data = loadData();
  if (!data.pushSubscriptions) {
    data.pushSubscriptions = [];
  }
  data.pushSubscriptions = data.pushSubscriptions.filter(
    s => s.subscription?.endpoint !== subscription.endpoint
  );
  data.pushSubscriptions.push({
    phone: clean,
    subscription,
    updatedAt: new Date().toISOString()
  });
  saveData(data);
  res.json({ success: true });
});

// Get auto-reminder config for a creditor
app.get('/api/debts/auto-reminders', (req, res) => {
  const phone = normalizePhone(req.query.phone as string);
  if (!phone) return res.status(400).json({ error: 'Telefone obrigatório.' });
  const data = loadData();
  const existing = (data.autoReminderConfigs || []).find(
    c => normalizePhone(c.creditorPhone) === phone
  );
  res.json(
    existing || {
      creditorPhone: phone,
      enabled: false,
      frequencyHours: 24,
      includeUnconfirmed: true,
      onlyNearOrOverdue: false
    }
  );
});

// Save auto-reminder config for a creditor
app.put('/api/debts/auto-reminders', async (req, res) => {
  const {
    creditorPhone,
    enabled,
    frequencyHours,
    includeUnconfirmed,
    onlyNearOrOverdue,
    runImmediately
  } = req.body;
  const cleanCreditor = normalizePhone(creditorPhone);
  if (!cleanCreditor) {
    return res.status(400).json({ error: 'Telefone do credor é obrigatório.' });
  }

  const data = loadData();
  if (!data.autoReminderConfigs) {
    data.autoReminderConfigs = [];
  }

  let config = data.autoReminderConfigs.find(
    c => normalizePhone(c.creditorPhone) === cleanCreditor
  );
  if (!config) {
    config = {
      creditorPhone: cleanCreditor,
      enabled: Boolean(enabled),
      frequencyHours: Math.max(1, Number(frequencyHours) || 24),
      includeUnconfirmed: includeUnconfirmed !== false,
      onlyNearOrOverdue: Boolean(onlyNearOrOverdue)
    };
    data.autoReminderConfigs.push(config);
  } else {
    config.enabled = Boolean(enabled);
    config.frequencyHours = Math.max(1, Number(frequencyHours) || 24);
    config.includeUnconfirmed = includeUnconfirmed !== false;
    config.onlyNearOrOverdue = Boolean(onlyNearOrOverdue);
  }

  let immediateResult = { sentCount: 0, pushDeliveredCount: 0 };
  if (config.enabled && runImmediately) {
    const dispatched = await dispatchDebtReminders(data, {
      creditorPhone: cleanCreditor,
      includeUnconfirmed: config.includeUnconfirmed,
      onlyNearOrOverdue: config.onlyNearOrOverdue,
      cooldownHours: config.frequencyHours,
      isAutomatic: true
    });
    immediateResult = {
      sentCount: dispatched.sentCount,
      pushDeliveredCount: dispatched.pushDeliveredCount
    };
    if (dispatched.sentCount > 0) {
      config.lastRunAt = new Date().toISOString();
      config.lastSentCount = dispatched.sentCount;
    }
  }

  saveData(data);
  res.json({ success: true, config, ...immediateResult });
});

// Send manual push reminders (for one debt or all pending debts of a creditor)
app.post('/api/debts/send-reminders', async (req, res) => {
  const { creditorPhone, debtId, includeUnconfirmed } = req.body;
  const cleanCreditor = normalizePhone(creditorPhone);
  if (!cleanCreditor) {
    return res.status(400).json({ error: 'Telefone do credor é obrigatório.' });
  }

  const data = loadData();
  const result = await dispatchDebtReminders(data, {
    creditorPhone: cleanCreditor,
    debtId: typeof debtId === 'string' && debtId ? debtId : undefined,
    includeUnconfirmed: includeUnconfirmed !== false,
    onlyNearOrOverdue: false,
    isAutomatic: false
  });

  if (result.sentCount > 0) {
    const cfg = (data.autoReminderConfigs || []).find(
      c => normalizePhone(c.creditorPhone) === cleanCreditor
    );
    if (cfg) {
      cfg.lastRunAt = new Date().toISOString();
      cfg.lastSentCount = result.sentCount;
    }
    saveData(data);
  }

  res.json({
    success: true,
    sentCount: result.sentCount,
    pushDeliveredCount: result.pushDeliveredCount
  });
});

app.get('/api/auth/session', (req, res) => {
  const authPhone = getAuthenticatedPhone(req);
  res.json({
    authenticated: Boolean(authPhone),
    phone: authPhone || null
  });
});

// Check if phone already has registered debts / account
app.get('/api/auth/check-phone', (req, res) => {
  const phone = req.query.phone as string;
  if (!phone) return res.json({ exists: false });
  const data = loadData();
  const clean = normalizePhone(phone);
  
  const user = data.users.find(u => phonesMatch(u.phone, clean));
  
  // Calculate debts already linked to this phone (even before they installed or after reinstall)
  const debtsOwed = data.debts.filter(d => phonesMatch(d.debtorPhone, clean) && d.status !== 'settled' && d.status !== 'rejected');
  const debtsToReceive = data.debts.filter(d => phonesMatch(d.creditorPhone, clean) && !phonesMatch(d.debtorPhone, clean) && d.status !== 'settled' && d.status !== 'rejected');

  const totalOwed = debtsOwed.reduce((acc, d) => acc + d.amount, 0);
  const totalReceivable = debtsToReceive.reduce((acc, d) => acc + d.amount, 0);

  if (user) {
    return res.json({
      exists: true,
      name: user.name,
      phone: user.phone,
      totalOwed,
      totalReceivable,
      debtsCount: debtsOwed.length + debtsToReceive.length
    });
  }

  // Even if user hasn't created a PIN yet, someone might have registered a debt against their phone!
  if (debtsOwed.length > 0 || debtsToReceive.length > 0) {
    return res.json({
      exists: false,
      hasPendingDebts: true,
      totalOwed,
      totalReceivable,
      debtsCount: debtsOwed.length + debtsToReceive.length
    });
  }

  res.json({ exists: false });
});

// Auth / User registration & login by phone + pin
app.post('/api/auth/login', (req, res) => {
  const { phone, pin, name } = req.body;
  const data = loadData();
  const clean = normalizePhone(phone);

  if (!clean || clean.length < 8) {
    return res.status(400).json({ error: 'Número de telefone inválido.' });
  }
  if (typeof pin !== 'string' || pin.trim().length < 4) {
    return res.status(400).json({ error: 'Informe um PIN com pelo menos 4 dígitos.' });
  }
  
  let user = data.users.find(u => phonesMatch(u.phone, clean));
  if (!user) {
    // Register new user on first access
    user = {
      id: Date.now().toString(),
      name: (typeof name === 'string' && name.trim()) ? name.trim() : 'Usuário',
      phone: clean,
      pin: pin.trim(),
      avatar: '👤'
    };
    data.users.push(user);
    saveData(data);
  } else {
    if (user.pin && user.pin !== pin.trim()) {
      return res.status(401).json({ error: 'Senha incorreta para este número de telefone.' });
    }
    if (!user.pin && pin.trim()) {
      user.pin = pin.trim();
      saveData(data);
    }
    if (typeof name === 'string' && name.trim() && name.trim() !== 'Usuário' && name.trim() !== user.name) {
      user.name = name.trim();
      saveData(data);
    }
  }

  const authToken = createSessionToken(user.phone);
  setSessionCookie(req, res, authToken);
  res.json({ ...sanitizeUser(user), authToken });
});

function performDeleteUser(phone: string, deleteDebts: boolean, userId?: string) {
  const data = loadData();
  const clean = normalizePhone(phone);

  const removedUsers = data.users.filter(
    u => (clean && normalizePhone(u.phone) === clean) || (userId && u.id === userId)
  );
  const removedPhones = new Set<string>(
    [clean, ...removedUsers.map(u => normalizePhone(u.phone))].filter(Boolean)
  );

  data.users = data.users.filter(
    u => !removedPhones.has(normalizePhone(u.phone)) && (!userId || u.id !== userId)
  );

  data.pushSubscriptions = (data.pushSubscriptions || []).filter(
    s => !removedPhones.has(normalizePhone(s.phone))
  );
  data.autoReminderConfigs = (data.autoReminderConfigs || []).filter(
    c => !removedPhones.has(normalizePhone(c.creditorPhone))
  );
  data.phoneChangeRequests = (data.phoneChangeRequests || []).filter(
    pc =>
      !removedPhones.has(normalizePhone(pc.oldPhone)) &&
      !removedPhones.has(normalizePhone(pc.newPhone))
  );

  if (deleteDebts) {
    data.debts = data.debts.filter(
      d =>
        !removedPhones.has(normalizePhone(d.debtorPhone)) &&
        !removedPhones.has(normalizePhone(d.creditorPhone))
    );
    data.payments = data.payments.filter(
      p =>
        !removedPhones.has(normalizePhone(p.payerPhone)) &&
        !removedPhones.has(normalizePhone(p.receiverPhone))
    );
    data.notifications = data.notifications.filter(
      n =>
        !removedPhones.has(normalizePhone(n.recipientPhone)) &&
        !removedPhones.has(normalizePhone(n.senderPhone))
    );
    data.recurring = data.recurring.filter(
      r =>
        !removedPhones.has(normalizePhone(r.targetPhone)) &&
        !removedPhones.has(normalizePhone(r.creatorPhone))
    );
    data.profileUpdates = (data.profileUpdates || []).filter(
      pu =>
        !removedPhones.has(normalizePhone(pu.targetPhone)) &&
        !removedPhones.has(normalizePhone(pu.senderPhone))
    );
  }

  saveData(data);
  return {
    success: true,
    users: data.users.map(sanitizeUser),
    debts: data.debts,
    payments: data.payments,
    notifications: data.notifications,
    recurring: data.recurring,
    profileUpdates: data.profileUpdates || [],
    phoneChangeRequests: data.phoneChangeRequests || []
  };
}

// Delete user from community list
app.delete('/api/users/:phone', (req, res) => {
  const { phone } = req.params;
  const deleteDebts = req.query.deleteDebts === 'true';
  const userId = typeof req.query.userId === 'string' ? req.query.userId : undefined;
  res.json(performDeleteUser(phone, deleteDebts, userId));
});

// Fallback POST delete endpoint for restricted proxies/WebViews
app.post('/api/users/:phone/delete', (req, res) => {
  const { phone } = req.params;
  const deleteDebts = req.body?.deleteDebts !== false;
  const userId = typeof req.body?.userId === 'string' ? req.body.userId : undefined;
  res.json(performDeleteUser(phone, deleteDebts, userId));
});

// Add new user / contact to community (unclaimed until the member sets their PIN on first login)
app.post('/api/users', (req, res) => {
  const { name, phone, avatar, pixKey } = req.body;
  if (!phone || !name) {
    return res.status(400).json({ error: 'Nome e telefone são obrigatórios.' });
  }
  const clean = normalizePhone(phone);
  const data = loadData();
  const existing = data.users.find(u => normalizePhone(u.phone) === clean);
  if (existing) {
    return res.status(400).json({ error: 'Já existe uma pessoa cadastrada com este telefone.' });
  }

  const newUser: User = {
    id: Date.now().toString(),
    name: String(name).trim(),
    phone: clean,
    pin: '',
    avatar: sanitizeAvatar(avatar) || '👤',
    pixKey: typeof pixKey === 'string' && pixKey.trim() ? pixKey.trim() : undefined
  };

  data.users.push(newUser);
  saveData(data);
  res.json({ success: true, user: sanitizeUser(newUser) });
});

// Update own user details ONLY (name, avatar/photo, pixKey)
app.put('/api/users/:phone', (req, res) => {
  const { phone } = req.params;
  const { name, avatar, pixKey } = req.body;
  const clean = normalizePhone(phone);

  const authPhone = getAuthenticatedPhone(req);
  if (!authPhone) {
    return res.status(401).json({
      error: 'Confirme seu PIN para autenticar a alteração do seu cadastro.',
      requiresReauth: true
    });
  }
  if (authPhone !== clean) {
    return res.status(403).json({
      error: 'Somente o próprio membro pode alterar seu cadastro. Envie uma solicitação de atualização para ele.'
    });
  }

  const data = loadData();
  const user = data.users.find(u => normalizePhone(u.phone) === clean);
  if (!user) {
    return res.status(404).json({ error: 'Pessoa não encontrada.' });
  }

  if (typeof name === 'string' && name.trim()) {
    user.name = name.trim();
  }
  const safeAvatar = sanitizeAvatar(avatar);
  if (safeAvatar) {
    user.avatar = safeAvatar;
  }
  if (typeof pixKey === 'string') {
    user.pixKey = pixKey.trim() || undefined;
  }

  saveData(data);
  res.json({ success: true, user: sanitizeUser(user) });
});

// Send profile update suggestion to another member (cannot alter directly)
app.post('/api/profile-updates', (req, res) => {
  const { targetPhone, senderPhone, proposedName, proposedAvatar, proposedPixKey, note } = req.body;
  const cleanTarget = normalizePhone(targetPhone);
  const authPhone = getAuthenticatedPhone(req);
  const cleanSender = authPhone || normalizePhone(senderPhone);

  if (!cleanTarget || !cleanSender) {
    return res.status(400).json({ error: 'Remetente e destinatário são obrigatórios.' });
  }
  if (cleanTarget === cleanSender) {
    return res.status(400).json({ error: 'Para seus próprios dados, edite diretamente seu cadastro.' });
  }

  const data = loadData();
  const targetUser = data.users.find(u => normalizePhone(u.phone) === cleanTarget);
  const senderUser = data.users.find(u => normalizePhone(u.phone) === cleanSender);
  if (!targetUser) {
    return res.status(404).json({ error: 'Membro destinatário não encontrado.' });
  }
  if (!senderUser) {
    return res.status(403).json({ error: 'Remetente não reconhecido.' });
  }

  const safeProposedName = typeof proposedName === 'string' && proposedName.trim() ? proposedName.trim() : undefined;
  const safeProposedPix = typeof proposedPixKey === 'string' && proposedPixKey.trim() ? proposedPixKey.trim() : undefined;
  const safeProposedAvatar = sanitizeAvatar(proposedAvatar);
  const safeNote = typeof note === 'string' && note.trim() ? note.trim() : undefined;

  if (!safeProposedName && !safeProposedPix && !safeProposedAvatar && !safeNote) {
    return res.status(400).json({ error: 'Informe ao menos um dado ou mensagem para enviar ao membro.' });
  }

  if (!data.profileUpdates) {
    data.profileUpdates = [];
  }

  const updateReq: ProfileUpdateRequest = {
    id: 'pu_' + Date.now(),
    targetPhone: targetUser.phone,
    senderPhone: senderUser.phone,
    proposedName: safeProposedName,
    proposedAvatar: safeProposedAvatar,
    proposedPixKey: safeProposedPix,
    note: safeNote,
    status: 'pending',
    createdAt: new Date().toISOString()
  };

  data.profileUpdates.unshift(updateReq);

  const suggestedParts: string[] = [];
  if (safeProposedName) suggestedParts.push(`Nome (${safeProposedName})`);
  if (safeProposedPix) suggestedParts.push(`Chave Pix (${safeProposedPix})`);
  if (safeProposedAvatar) suggestedParts.push('Nova foto de perfil');
  const summaryText = suggestedParts.length > 0 ? suggestedParts.join(', ') : 'Atualização cadastral';

  data.notifications.unshift({
    id: 'n_' + Date.now() + Math.floor(Math.random() * 1000),
    recipientPhone: targetUser.phone,
    senderPhone: senderUser.phone,
    type: 'profile_update_request',
    title: 'Dados enviados para atualizar seu cadastro',
    message: `${senderUser.name} enviou uma sugestão para seu cadastro: ${summaryText}.${safeNote ? ` Obs: "${safeNote}"` : ''}`,
    relatedId: updateReq.id,
    read: false,
    createdAt: new Date().toISOString()
  });

  saveData(data);
  res.json({ success: true, profileUpdate: updateReq });
});

// Member accepts or rejects a profile update suggestion on their own account
app.post('/api/profile-updates/:id/respond', (req, res) => {
  const { id } = req.params;
  const { action } = req.body;
  if (action !== 'accept' && action !== 'reject') {
    return res.status(400).json({ error: 'Ação inválida.' });
  }

  const authPhone = getAuthenticatedPhone(req);
  if (!authPhone) {
    return res.status(401).json({
      error: 'Confirme seu PIN para aprovar ou recusar alterações no seu cadastro.',
      requiresReauth: true
    });
  }

  const data = loadData();
  const profileUpdates = data.profileUpdates || [];
  const updateReq = profileUpdates.find(pu => pu.id === id);
  if (!updateReq) {
    return res.status(404).json({ error: 'Solicitação de atualização não encontrada.' });
  }
  if (normalizePhone(updateReq.targetPhone) !== authPhone) {
    return res.status(403).json({
      error: 'Somente o próprio membro pode aprovar ou recusar alterações no seu cadastro.'
    });
  }
  if (updateReq.status !== 'pending') {
    return res.status(400).json({ error: 'Esta solicitação já foi respondida.' });
  }

  const targetUser = data.users.find(u => normalizePhone(u.phone) === authPhone);
  if (!targetUser) {
    return res.status(404).json({ error: 'Usuário não encontrado.' });
  }

  if (action === 'accept') {
    if (updateReq.proposedName) targetUser.name = updateReq.proposedName;
    if (updateReq.proposedAvatar) targetUser.avatar = updateReq.proposedAvatar;
    if (updateReq.proposedPixKey) targetUser.pixKey = updateReq.proposedPixKey;
    updateReq.status = 'accepted';
  } else {
    updateReq.status = 'rejected';
  }
  updateReq.respondedAt = new Date().toISOString();

  // Mark recipient notification read
  data.notifications.forEach(n => {
    if (n.relatedId === updateReq.id && normalizePhone(n.recipientPhone) === authPhone) {
      n.read = true;
    }
  });

  // Notify sender of response
  data.notifications.unshift({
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

  saveData(data);
  res.json({ success: true, profileUpdate: updateReq, user: sanitizeUser(targetUser) });
});

function getInvolvedCounterparties(data: AppData, oldPhone: string): string[] {
  const cleanOld = normalizePhone(oldPhone);
  const counterparties = new Set<string>();
  const existingUsersSet = new Set(data.users.map(u => normalizePhone(u.phone)));

  data.debts.forEach(d => {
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

  data.recurring.forEach(r => {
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

function migrateMemberPhone(data: AppData, oldPhone: string, newPhone: string): User | null {
  const cleanOld = normalizePhone(oldPhone);
  const cleanNew = normalizePhone(newPhone);
  const targetUser = data.users.find(u => normalizePhone(u.phone) === cleanOld);
  if (!targetUser) return null;

  // Merge any unclaimed placeholder contact with the new phone
  const placeholder = data.users.find(
    u => normalizePhone(u.phone) === cleanNew && u.id !== targetUser.id && !u.pin
  );
  if (placeholder) {
    if (!targetUser.pixKey && placeholder.pixKey) targetUser.pixKey = placeholder.pixKey;
    if ((!targetUser.avatar || targetUser.avatar === '👤') && placeholder.avatar) {
      targetUser.avatar = placeholder.avatar;
    }
    data.users = data.users.filter(u => u.id !== placeholder.id);
  }

  targetUser.phone = cleanNew;

  const swap = (val: string) => (normalizePhone(val) === cleanOld ? cleanNew : val);

  data.debts.forEach(d => {
    d.creatorPhone = swap(d.creatorPhone);
    d.creditorPhone = swap(d.creditorPhone);
    d.debtorPhone = swap(d.debtorPhone);
    if (Array.isArray(d.sharedPhones)) {
      d.sharedPhones = d.sharedPhones.map(swap);
    }
  });

  data.payments.forEach(p => {
    p.payerPhone = swap(p.payerPhone);
    p.receiverPhone = swap(p.receiverPhone);
  });

  data.recurring.forEach(r => {
    r.creatorPhone = swap(r.creatorPhone);
    r.targetPhone = swap(r.targetPhone);
  });

  data.notifications.forEach(n => {
    n.recipientPhone = swap(n.recipientPhone);
    n.senderPhone = swap(n.senderPhone);
  });

  (data.profileUpdates || []).forEach(pu => {
    pu.targetPhone = swap(pu.targetPhone);
    pu.senderPhone = swap(pu.senderPhone);
  });

  (data.autoReminderConfigs || []).forEach(c => {
    c.creditorPhone = swap(c.creditorPhone);
  });

  (data.pushSubscriptions || []).forEach(s => {
    s.phone = swap(s.phone);
  });

  if (data.reminderHistory) {
    const nextHistory: Record<string, string> = {};
    Object.entries(data.reminderHistory).forEach(([k, v]) => {
      const [c, d] = k.split(':');
      nextHistory[`${swap(c)}:${swap(d)}`] = v;
    });
    data.reminderHistory = nextHistory;
  }

  return targetUser;
}

// Member requests changing their own phone number (requires counterparties in debts to accept)
app.post('/api/phone-changes', async (req, res) => {
  const { newPhone } = req.body;
  const authPhone = getAuthenticatedPhone(req);
  if (!authPhone) {
    return res.status(401).json({
      error: 'Confirme seu PIN para solicitar a troca do seu número de telefone.',
      requiresReauth: true
    });
  }

  const cleanNew = normalizePhone(newPhone);
  if (!cleanNew || cleanNew.length < 8) {
    return res.status(400).json({ error: 'Informe um novo número válido (mínimo 8 dígitos).' });
  }
  if (cleanNew === authPhone) {
    return res.status(400).json({ error: 'O novo número precisa ser diferente do número atual.' });
  }

  const data = loadData();
  const currentUser = data.users.find(u => normalizePhone(u.phone) === authPhone);
  if (!currentUser) {
    return res.status(404).json({ error: 'Usuário não encontrado.' });
  }

  const conflictingUser = data.users.find(
    u => normalizePhone(u.phone) === cleanNew && u.id !== currentUser.id && Boolean(u.pin)
  );
  if (conflictingUser) {
    return res.status(400).json({
      error: `Este número já está em uso por ${conflictingUser.name}.`
    });
  }

  if (!data.phoneChangeRequests) {
    data.phoneChangeRequests = [];
  }

  // Supersede previous pending request from the same member
  data.phoneChangeRequests.forEach(pc => {
    if (normalizePhone(pc.oldPhone) === authPhone && pc.status === 'pending') {
      pc.status = 'rejected';
      pc.completedAt = new Date().toISOString();
    }
  });

  const counterparties = getInvolvedCounterparties(data, authPhone);

  // If no counterparties have debts/recurring with this user, migrate immediately
  if (counterparties.length === 0) {
    const migratedUser = migrateMemberPhone(data, authPhone, cleanNew);
    if (!migratedUser) {
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }
    const newToken = createSessionToken(migratedUser.phone);
    setSessionCookie(req, res, newToken);
    saveData(data);
    return res.json({
      success: true,
      status: 'completed',
      user: sanitizeUser(migratedUser),
      authToken: newToken
    });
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

  data.phoneChangeRequests.unshift(pcReq);

  for (const cpPhone of counterparties) {
    const title = 'Solicitação de Troca de Número';
    const message = `${currentUser.name} (${currentUser.phone}) quer trocar o número para ${cleanNew}. Aceite para atualizar todas as contas entre vocês.`;

    data.notifications.unshift({
      id: `n_pc_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      recipientPhone: cpPhone,
      senderPhone: currentUser.phone,
      type: 'phone_change_request',
      title,
      message,
      relatedId: pcReq.id,
      read: false,
      createdAt: new Date().toISOString()
    });

    await sendWebPushToPhone(data, cpPhone, {
      title,
      body: message,
      tag: `tedevo-pc-${pcReq.id}`,
      url: '/'
    });
  }

  saveData(data);
  res.json({
    success: true,
    status: 'pending',
    phoneChangeRequest: pcReq
  });
});

// Counterparty accepts or rejects a member's phone number change
app.post('/api/phone-changes/:id/respond', async (req, res) => {
  const { id } = req.params;
  const { action } = req.body;
  if (action !== 'accept' && action !== 'reject') {
    return res.status(400).json({ error: 'Ação inválida.' });
  }

  const authPhone = getAuthenticatedPhone(req);
  if (!authPhone) {
    return res.status(401).json({
      error: 'Confirme seu PIN para aceitar ou recusar a troca de número.',
      requiresReauth: true
    });
  }

  const data = loadData();
  const list = data.phoneChangeRequests || [];
  const pcReq = list.find(pc => pc.id === id);
  if (!pcReq) {
    return res.status(404).json({ error: 'Solicitação de troca de número não encontrada.' });
  }
  if (pcReq.status !== 'pending') {
    return res.status(400).json({ error: 'Esta solicitação de troca de número já foi encerrada.' });
  }

  const approval = pcReq.approvals.find(a => normalizePhone(a.phone) === authPhone);
  if (!approval) {
    return res.status(403).json({
      error: 'Você não está entre os envolvidos desta solicitação de troca de número.'
    });
  }
  if (approval.status !== 'pending') {
    return res.status(400).json({ error: 'Você já respondeu a esta solicitação.' });
  }

  const responderUser = data.users.find(u => normalizePhone(u.phone) === authPhone);
  const responderName = responderUser?.name || authPhone;
  const nowIso = new Date().toISOString();

  approval.status = action === 'accept' ? 'accepted' : 'rejected';
  approval.respondedAt = nowIso;

  // Mark recipient notification read
  data.notifications.forEach(n => {
    if (n.relatedId === pcReq.id && normalizePhone(n.recipientPhone) === authPhone) {
      n.read = true;
    }
  });

  if (action === 'reject') {
    pcReq.status = 'rejected';
    pcReq.completedAt = nowIso;

    const title = 'Troca de número recusada';
    const message = `${responderName} recusou a troca de número de ${pcReq.oldPhone} para ${pcReq.newPhone}. As contas permanecem no número atual.`;

    data.notifications.unshift({
      id: `n_pc_res_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      recipientPhone: pcReq.oldPhone,
      senderPhone: authPhone,
      type: 'phone_change_response',
      title,
      message,
      relatedId: pcReq.id,
      read: false,
      createdAt: nowIso
    });

    await sendWebPushToPhone(data, pcReq.oldPhone, {
      title,
      body: message,
      tag: `tedevo-pc-res-${pcReq.id}`,
      url: '/'
    });

    saveData(data);
    return res.json({ success: true, phoneChangeRequest: pcReq, migrated: false });
  }

  // Check if all involved counterparties accepted
  const allAccepted = pcReq.approvals.every(a => a.status === 'accepted');
  if (allAccepted) {
    const conflictingUser = data.users.find(
      u => normalizePhone(u.phone) === normalizePhone(pcReq.newPhone) && u.id !== pcReq.userId && Boolean(u.pin)
    );
    if (conflictingUser) {
      return res.status(400).json({
        error: `O número ${pcReq.newPhone} já está sendo usado por outro membro cadastrado.`
      });
    }

    const migratedUser = migrateMemberPhone(data, pcReq.oldPhone, pcReq.newPhone);
    if (!migratedUser) {
      return res.status(404).json({ error: 'Conta solicitante não encontrada para migração.' });
    }

    pcReq.status = 'completed';
    pcReq.completedAt = nowIso;

    const title = 'Número alterado e contas atualizadas!';
    const message = `Todos os envolvidos aceitaram! O número de ${pcReq.requesterName} foi atualizado de ${pcReq.oldPhone} para ${pcReq.newPhone} em todas as contas.`;

    data.notifications.unshift({
      id: `n_pc_done_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      recipientPhone: pcReq.newPhone,
      senderPhone: authPhone,
      type: 'phone_change_response',
      title,
      message,
      relatedId: pcReq.id,
      read: false,
      createdAt: nowIso
    });

    await sendWebPushToPhone(data, pcReq.newPhone, {
      title,
      body: message,
      tag: `tedevo-pc-done-${pcReq.id}`,
      url: '/'
    });

    saveData(data);
    return res.json({ success: true, phoneChangeRequest: pcReq, migrated: true });
  }

  // Still awaiting other counterparties
  const acceptedCount = pcReq.approvals.filter(a => a.status === 'accepted').length;
  const totalCount = pcReq.approvals.length;
  const title = 'Aceite parcial na troca de número';
  const message = `${responderName} aceitou sua troca para ${pcReq.newPhone} (${acceptedCount}/${totalCount} envolvidos confirmaram).`;

  data.notifications.unshift({
    id: `n_pc_part_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
    recipientPhone: pcReq.oldPhone,
    senderPhone: authPhone,
    type: 'phone_change_response',
    title,
    message,
    relatedId: pcReq.id,
    read: false,
    createdAt: nowIso
  });

  saveData(data);
  res.json({ success: true, phoneChangeRequest: pcReq, migrated: false });
});

// Add Debt (single, split, or installment / parcelada)
app.post('/api/debts', async (req, res) => {
  const {
    creatorPhone,
    creditorPhone,
    debtorPhone,
    amount,
    description,
    category,
    dueDate,
    sharedPhones,
    isInstallment,
    installmentsCount,
    installmentFrequency
  } = req.body;
  const data = loadData();

  const cleanCreator = normalizePhone(creatorPhone);
  const cleanCreditor = normalizePhone(creditorPhone);
  const cleanDebtor = normalizePhone(debtorPhone);
  const cleanSharedRaw = Array.isArray(sharedPhones)
    ? Array.from(new Set(sharedPhones.map((p: string) => normalizePhone(p)).filter(Boolean)))
    : [];

  // Build split participants when multi-person split is requested
  const splitParticipants =
    cleanSharedRaw.length > 0
      ? Array.from(new Set([cleanCreditor, cleanDebtor, ...cleanSharedRaw].filter(Boolean)))
      : [];
  const isSplitPlan = splitParticipants.length > 2 || (cleanSharedRaw.length > 1 && splitParticipants.length > 1);
  const totalAmount = Number(amount);

  // Determine debtor targets and amounts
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

  const count = isInstallment && Number(installmentsCount) > 1
    ? Math.min(Math.max(2, Number(installmentsCount)), 48)
    : 1;

  const createdAll: Debt[] = [];
  const nowIso = new Date().toISOString();
  const todayStr = nowIso.split('T')[0];
  const creditorUser = data.users.find(u => phonesMatch(u.phone, cleanCreditor))?.name || 'Alguém';

  for (const target of debtTargets) {
    const debtorKey = target.debtor;
    const targetAmount = target.shareAmount;
    const isAutoConfirmed =
      phonesMatch(debtorKey, cleanCreator) || phonesMatch(cleanCreditor, cleanCreator);
    const splitSuffix = isSplitPlan ? ` (1/${splitParticipants.length} da divisão)` : '';

    if (count > 1) {
      const parentInstallmentId = `inst_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const baseInstAmount = Math.floor((targetAmount / count) * 100) / 100;
      const remainder = Math.round((targetAmount - baseInstAmount * count) * 100) / 100;
      const baseDate = dueDate ? new Date(dueDate + 'T00:00:00') : new Date(Date.now() + 30 * 86400000);
      const targetDebts: Debt[] = [];

      for (let i = 1; i <= count; i++) {
        const instDate = new Date(baseDate);
        if (installmentFrequency === 'biweekly') {
          instDate.setDate(instDate.getDate() + (i - 1) * 15);
        } else {
          instDate.setMonth(instDate.getMonth() + (i - 1));
        }
        const instDueDateStr = instDate.toISOString().split('T')[0];
        const instAmount = i === count ? Number((baseInstAmount + remainder).toFixed(2)) : baseInstAmount;

        const newDebtItem: Debt = {
          id: `d_${Date.now()}_${i}_${Math.floor(Math.random() * 10000)}`,
          creatorPhone: cleanCreator,
          creditorPhone: cleanCreditor,
          debtorPhone: debtorKey,
          amount: instAmount,
          originalAmount: instAmount,
          description: `${description}${splitSuffix} (${i}/${count})`,
          category: category || 'Geral',
          date: todayStr,
          dueDate: instDueDateStr,
          status: isAutoConfirmed ? 'confirmed' : 'pending_confirmation',
          sharedPhones: cleanSharedRaw,
          installmentNumber: i,
          totalInstallments: count,
          parentInstallmentId
        };

        data.debts.push(newDebtItem);
        targetDebts.push(newDebtItem);
        createdAll.push(newDebtItem);
      }

      if (debtorKey && !phonesMatch(debtorKey, cleanCreator)) {
        const title = 'Nova Compra Parcelada Registrada';
        const message = `${creditorUser} registrou uma conta parcelada em ${count}x de R$ ${(targetAmount / count).toFixed(2)} (${description}${splitSuffix}) com você.`;
        data.notifications.unshift({
          id: `n_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
          recipientPhone: debtorKey,
          senderPhone: cleanCreator,
          type: 'debt_request',
          title,
          message,
          relatedId: targetDebts[0].id,
          read: false,
          createdAt: nowIso
        });
        await sendWebPushToPhone(data, debtorKey, {
          title,
          body: message,
          tag: `tedevo-debt-${targetDebts[0].id}`,
          url: '/'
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
        description: `${description}${splitSuffix}`,
        category: category || 'Geral',
        date: todayStr,
        dueDate: dueDate || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
        status: isAutoConfirmed ? 'confirmed' : 'pending_confirmation',
        sharedPhones: cleanSharedRaw
      };

      data.debts.push(newDebt);
      createdAll.push(newDebt);

      if (debtorKey && !phonesMatch(debtorKey, cleanCreator)) {
        const title = isSplitPlan ? 'Conta Dividida Registrada' : 'Nova Dívida Registrada';
        const message = `${creditorUser} registrou que você deve R$ ${targetAmount.toFixed(2)} (${description}${splitSuffix}).`;
        data.notifications.unshift({
          id: `n_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
          recipientPhone: debtorKey,
          senderPhone: cleanCreator,
          type: 'debt_request',
          title,
          message,
          relatedId: newDebt.id,
          read: false,
          createdAt: nowIso
        });
        await sendWebPushToPhone(data, debtorKey, {
          title,
          body: message,
          tag: `tedevo-debt-${newDebt.id}`,
          url: '/'
        });
      }
    }
  }

  saveData(data);
  res.json(createdAll[0]);
});

// Confirm or Reject Debt
app.post('/api/debts/:id/status', (req, res) => {
  const { id } = req.params;
  const { status, userPhone } = req.body; // 'confirmed' or 'rejected'
  const data = loadData();

  const debt = data.debts.find(d => d.id === id);
  if (!debt) return res.status(404).json({ error: 'Dívida não encontrada' });

  const cleanUser = normalizePhone(userPhone);
  debt.status = status;
  saveData(data);

  // Notify creator
  const userObj = data.users.find(u => normalizePhone(u.phone) === cleanUser)?.name || 'Alguém';
  data.notifications.push({
    id: 'n_' + Date.now(),
    recipientPhone: normalizePhone(debt.creatorPhone),
    senderPhone: cleanUser,
    type: status === 'confirmed' ? 'debt_confirmed' : 'rejected',
    title: status === 'confirmed' ? 'Dívida Confirmada! ✅' : 'Dívida Recusada ❌',
    message: `${userObj} ${status === 'confirmed' ? 'confirmou' : 'recusou'} a dívida "${debt.description}" (R$ ${debt.amount.toFixed(2)}).`,
    relatedId: debt.id,
    read: false,
    createdAt: new Date().toISOString()
  });
  saveData(data);

  res.json(debt);
});

// Add Payment (Full or Partial)
app.post('/api/payments', (req, res) => {
  const { debtId, payerPhone, receiverPhone, amount, note } = req.body;
  const data = loadData();

  const cleanPayer = normalizePhone(payerPhone);
  const cleanReceiver = normalizePhone(receiverPhone);
  const paymentAmount = Number(amount);
  const payment: Payment = {
    id: 'p_' + Date.now(),
    debtId,
    payerPhone: cleanPayer,
    receiverPhone: cleanReceiver,
    amount: paymentAmount,
    date: new Date().toISOString().split('T')[0],
    note: note || 'Pagamento realizado'
  };

  data.payments.push(payment);

  if (debtId) {
    const debt = data.debts.find(d => d.id === debtId);
    if (debt) {
      debt.amount = Math.max(0, debt.amount - paymentAmount);
      if (debt.amount === 0) {
        debt.status = 'settled';
      }
    }
  }

  // Notify receiver
  const payerName = data.users.find(u => normalizePhone(u.phone) === cleanPayer)?.name || 'Alguém';
  data.notifications.push({
    id: 'n_' + Date.now(),
    recipientPhone: cleanReceiver,
    senderPhone: cleanPayer,
    type: 'payment_received',
    title: 'Pagamento Recebido! 💸',
    message: `${payerName} efetuou um pagamento de R$ ${paymentAmount.toFixed(2)} (${note || 'Quitação/Abatimento'}).`,
    relatedId: payment.id,
    read: false,
    createdAt: new Date().toISOString()
  });

  saveData(data);
  res.json({ payment, debts: data.debts });
});

// Mark Notification as Read
app.post('/api/notifications/:id/read', (req, res) => {
  const { id } = req.params;
  const data = loadData();
  const notif = data.notifications.find(n => n.id === id);
  if (notif) {
    notif.read = true;
    saveData(data);
  }
  res.json({ success: true });
});

// Add Recurring Item (continuous or installment / parcelado)
app.post('/api/recurring', (req, res) => {
  const {
    title,
    amount,
    creatorPhone,
    targetPhone,
    frequencyDays,
    description,
    isInstallment,
    installmentsCount,
    amountMode,
    firstDueDate,
    role
  } = req.body;
  const data = loadData();

  const cleanCreator = normalizePhone(creatorPhone);
  const cleanTarget = normalizePhone(targetPhone);
  const freq = Math.max(1, Number(frequencyDays) || 15);
  const numAmount = Math.max(0, Number(amount) || 0);
  const baseDate = firstDueDate
    ? new Date(firstDueDate + 'T00:00:00')
    : new Date(Date.now() + freq * 86400000);
  const baseDateStr = baseDate.toISOString().split('T')[0];

  if (isInstallment) {
    const count = Math.min(Math.max(2, Number(installmentsCount) || 2), 48);
    const isTotalMode = amountMode === 'total';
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
      role === 'i_am_creditor' ? 'i_am_creditor' : 'i_am_debtor';

    const item: RecurringItem = {
      id: 'r_' + Date.now(),
      title,
      amount: displayPerInstallment,
      creatorPhone: cleanCreator,
      targetPhone: cleanTarget,
      frequencyDays: freq,
      nextDueDate: baseDateStr,
      description,
      isInstallment: true,
      totalInstallments: count,
      installmentTotalAmount: totalAmount,
      role: itemRole
    };

    data.recurring.push(item);

    // Also generate scheduled installment entries so they appear in Cronograma & Dívidas
    const parentInstallmentId = 'rec_inst_' + Date.now();
    const creditorPhone = itemRole === 'i_am_creditor' ? cleanCreator : cleanTarget;
    const debtorPhone = itemRole === 'i_am_creditor' ? cleanTarget : cleanCreator;

    for (let i = 1; i <= count; i++) {
      const instDate = new Date(baseDate);
      if (freq === 30) {
        instDate.setMonth(instDate.getMonth() + (i - 1));
      } else {
        instDate.setDate(instDate.getDate() + (i - 1) * freq);
      }
      const instDueDateStr = instDate.toISOString().split('T')[0];
      const instAmount = i === count ? Number((baseInstAmount + remainder).toFixed(2)) : baseInstAmount;

      data.debts.push({
        id: `d_${Date.now()}_${i}_${Math.floor(Math.random() * 1000)}`,
        creatorPhone: cleanCreator,
        creditorPhone,
        debtorPhone,
        amount: instAmount,
        originalAmount: instAmount,
        description: `${title} (${i}/${count})`,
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
      const creditorUser = data.users.find(u => normalizePhone(u.phone) === creditorPhone)?.name || 'Alguém';
      data.notifications.push({
        id: 'n_' + Date.now() + Math.floor(Math.random() * 1000),
        recipientPhone: debtorPhone,
        senderPhone: cleanCreator,
        type: 'debt_request',
        title: 'Novo Compromisso Parcelado Agendado',
        message: `${creditorUser} agendou "${title}" em ${count}x de R$ ${displayPerInstallment.toFixed(2)} (a cada ${freq} dias).`,
        relatedId: item.id,
        read: false,
        createdAt: new Date().toISOString()
      });
    }

    saveData(data);
    return res.json(item);
  }

  const item: RecurringItem = {
    id: 'r_' + Date.now(),
    title,
    amount: numAmount,
    creatorPhone: cleanCreator,
    targetPhone: cleanTarget,
    frequencyDays: freq,
    nextDueDate: baseDateStr,
    description
  };

  data.recurring.push(item);
  saveData(data);
  res.json(item);
});

// Automatic Scheduled Debt Push Reminders Worker (checks every 60s)
async function runScheduledDebtReminders() {
  try {
    const data = loadData();
    const configs = (data.autoReminderConfigs || []).filter(c => c.enabled);
    if (configs.length === 0) return;

    const allCreatedNotifs: NotificationItem[] = [];
    const updatedHistoryEntries: Record<string, string> = {};
    const updatedConfigStats: Record<string, { lastRunAt: string; lastSentCount: number }> = {};

    for (const cfg of configs) {
      const dispatched = await dispatchDebtReminders(data, {
        creditorPhone: cfg.creditorPhone,
        includeUnconfirmed: cfg.includeUnconfirmed,
        onlyNearOrOverdue: cfg.onlyNearOrOverdue,
        cooldownHours: cfg.frequencyHours,
        isAutomatic: true
      });
      if (dispatched.sentCount > 0) {
        const nowIso = new Date().toISOString();
        allCreatedNotifs.push(...dispatched.notificationsCreated);
        dispatched.notificationsCreated.forEach(n => {
          updatedHistoryEntries[`${normalizePhone(cfg.creditorPhone)}:${normalizePhone(n.recipientPhone)}`] = nowIso;
        });
        updatedConfigStats[normalizePhone(cfg.creditorPhone)] = {
          lastRunAt: nowIso,
          lastSentCount: dispatched.sentCount
        };
      }
    }

    if (allCreatedNotifs.length > 0) {
      const fresh = loadData();
      fresh.notifications = [...allCreatedNotifs, ...fresh.notifications];
      fresh.reminderHistory = { ...(fresh.reminderHistory || {}), ...updatedHistoryEntries };
      (fresh.autoReminderConfigs || []).forEach(c => {
        const stat = updatedConfigStats[normalizePhone(c.creditorPhone)];
        if (stat) {
          c.lastRunAt = stat.lastRunAt;
          c.lastSentCount = stat.lastSentCount;
        }
      });
      saveData(fresh);
    }
  } catch (err) {
    console.error('Error in scheduled debt reminders:', err);
  }
}

// Automatic Due Date Push Notification Worker (checks daily / hourly for debts due today)
async function runDueDateNotifications() {
  try {
    const data = loadData();
    const todayStr = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    const dueDebts = data.debts.filter(d => d.dueDate === todayStr && d.amount > 0 && d.status === 'confirmed');
    if (dueDebts.length === 0) return;

    if (!data.dueDateNotifiedKeys) {
      data.dueDateNotifiedKeys = [];
    }

    let modified = false;
    const nowIso = new Date().toISOString();

    for (const debt of dueDebts) {
      const key = `${todayStr}:${debt.id}`;
      if (data.dueDateNotifiedKeys.includes(key)) continue;

      const creditorPhone = normalizePhone(debt.creditorPhone);
      const debtorPhone = normalizePhone(debt.debtorPhone);
      const creditorUser = data.users.find(u => normalizePhone(u.phone) === creditorPhone);
      const debtorUser = data.users.find(u => normalizePhone(u.phone) === debtorPhone);
      const creditorName = creditorUser?.name || 'Credor';
      const debtorName = debtorUser?.name || 'Devedor';

      const title = `⚠️ Vencimento Hoje: ${debt.description}`;
      const msgDebtor = `Olá ${debtorName}, a sua dívida "${debt.description}" no valor de R$ ${debt.amount.toFixed(2)} vence hoje (${todayStr}) com ${creditorName}.`;
      const msgCreditor = `A dívida de ${debtorName} ("${debt.description}") no valor de R$ ${debt.amount.toFixed(2)} vence hoje (${todayStr}).`;

      // Notify Debtor
      const notifDebtor: NotificationItem = {
        id: `n_due_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        recipientPhone: debtorPhone,
        senderPhone: creditorPhone,
        type: 'payment_reminder',
        title,
        message: msgDebtor,
        relatedId: debt.id,
        read: false,
        createdAt: nowIso
      };
      data.notifications.unshift(notifDebtor);
      await sendWebPushToPhone(data, debtorPhone, {
        title,
        body: msgDebtor,
        tag: `tedevo-due-${debt.id}`,
        url: '/'
      });

      // Notify Creditor
      const notifCreditor: NotificationItem = {
        id: `n_due_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        recipientPhone: creditorPhone,
        senderPhone: debtorPhone,
        type: 'payment_reminder',
        title,
        message: msgCreditor,
        relatedId: debt.id,
        read: false,
        createdAt: nowIso
      };
      data.notifications.unshift(notifCreditor);
      await sendWebPushToPhone(data, creditorPhone, {
        title,
        body: msgCreditor,
        tag: `tedevo-due-cred-${debt.id}`,
        url: '/'
      });

      data.dueDateNotifiedKeys.push(key);
      modified = true;
    }

    if (modified) {
      saveData(data);
    }
  } catch (err) {
    console.error('Error in due date notifications worker:', err);
  }
}

setInterval(runScheduledDebtReminders, 60 * 1000);
setInterval(runDueDateNotifications, 60 * 1000);

// Vite middleware in dev
if (process.env.NODE_ENV !== 'production') {
  import('vite').then(async ({ createServer }) => {
    const viteServer = await createServer({
      server: { middlewareMode: true, hmr: process.env.DISABLE_HMR !== 'true' }
    });
    app.use(viteServer.middlewares);
    
    app.listen(3000, '0.0.0.0', () => {
      console.log('TeDevo running on http://localhost:3000');
    });
  });
} else {
  app.use(express.static(path.join(__dirname, 'dist')));
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'dist', 'index.html'));
  });
  app.listen(3000, '0.0.0.0', () => {
    console.log('TeDevo production server on port 3000');
  });
}
