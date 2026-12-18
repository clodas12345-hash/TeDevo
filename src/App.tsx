import { useState, useEffect, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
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
} from './types';
import { LoginModal } from './components/LoginModal';
import { Navbar } from './components/Navbar';
import { Dashboard } from './components/Dashboard';
import { DebtsView } from './components/DebtsView';
import { CalendarView } from './components/CalendarView';
import { ContactsView } from './components/ContactsView';
import { AddDebtModal } from './components/AddDebtModal';
import { PaymentModal } from './components/PaymentModal';
import { NotificationsModal } from './components/NotificationsModal';
import { SettingsModal, SettingsTab } from './components/SettingsModal';
import { TopicDetailModal, KpiTopic } from './components/TopicDetailModal';
import { AboutAppModal } from './components/AboutAppModal';
import { PushBannerToast } from './components/PushBannerToast';
import { BackgroundUploadWidget } from './components/BackgroundUploadWidget';
import { IS_NATIVE_APK, IS_OFFLINE_PREVIEW } from './services/appRuntime';
import { tedevoClient, SyncStatusInfo } from './services/tedevoClient';
import {
  dispatchSystemNotification,
  getPushPermissionStatus,
  markNativePushIds,
  requestPushPermissionUnified,
  saveNativePushSession
} from './services/nativeNotifications';
import { normalizePhone, phonesMatch } from './utils/phone';
import { WifiOff, RefreshCw, BellRing } from 'lucide-react';

const APP_LOGO = '/assets/aistudio/file_000000004a44820eaa9eab6433516e8e_3fa97a16.png';

function getPushedStorageKey(phone: string): string {
  const clean = normalizePhone(phone) || phone;
  return `tedevo_pushed_notifs_${clean}`;
}

function loadPushedIds(phone: string): Set<string> {
  try {
    const raw = localStorage.getItem(getPushedStorageKey(phone));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter(x => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function savePushedIds(phone: string, ids: Set<string>): void {
  try {
    const trimmed = Array.from(ids).slice(-300);
    localStorage.setItem(getPushedStorageKey(phone), JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('tedevo_current_user');
    if (!saved) return null;
    try {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        const { pin: _pin, authToken: _token, ...safeUser } = parsed;
        return safeUser as User;
      }
    } catch {
      return null;
    }
    return null;
  });

  // In-memory session token (never stored in localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [sessionVerified, setSessionVerified] = useState<boolean>(false);
  const [apkConnectionError, setApkConnectionError] = useState<string | null>(() =>
    IS_NATIVE_APK && typeof navigator !== 'undefined' && navigator.onLine === false
      ? 'Sem conexão com a internet. O aplicativo APK funciona 100% online.'
      : null
  );
  const [retryingConnection, setRetryingConnection] = useState(false);

  const [users, setUsers] = useState<User[]>([]);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [recurring, setRecurring] = useState<RecurringItem[]>([]);
  const [profileUpdates, setProfileUpdates] = useState<ProfileUpdateRequest[]>([]);
  const [phoneChangeRequests, setPhoneChangeRequests] = useState<PhoneChangeRequest[]>([]);
  const [autoReminderConfigs, setAutoReminderConfigs] = useState<AutoReminderConfig[]>([]);
  const [apkUpdate, setApkUpdate] = useState<ApkUpdateInfo | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo>(() => tedevoClient.getSyncStatus());
  const [isSyncing, setIsSyncing] = useState(false);
  const [pushBanners, setPushBanners] = useState<NotificationItem[]>([]);
  const [pushPermStatus, setPushPermStatus] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const pushedNotifIdsRef = useRef<Set<string>>(new Set());
  const activeBannerIdsRef = useRef<Set<string>>(new Set());
  const bannerTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const currentUserPhoneRef = useRef<string | null>(currentUser?.phone || null);
  const currentUserIdRef = useRef<string | null>(currentUser?.id || null);
  const fetchSeqRef = useRef(0);
  const mutationVersionRef = useRef(0);
  const autoReminderCheckInFlightRef = useRef(false);

  const [activeTab, setActiveTabState] = useState<string>('dashboard');
  const tabHistoryRef = useRef<string[]>(['dashboard']);

  const setActiveTab = (tab: string) => {
    if (tab !== activeTab) {
      tabHistoryRef.current.push(tab);
      setActiveTabState(tab);
    }
  };

  // Modals state
  const [showAddDebt, setShowAddDebt] = useState(false);
  const [initialDebtValues, setInitialDebtValues] = useState<{ description?: string; amount?: number; category?: string; targetPhone?: string } | undefined>(undefined);
  const [showPayment, setShowPayment] = useState(false);
  const [selectedDebtForPayment, setSelectedDebtForPayment] = useState<Debt | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('cloud');
  const [backgroundUploadingApk, setBackgroundUploadingApk] = useState(false);
  const [backgroundUploadProgress, setBackgroundUploadProgress] = useState(0);
  const [backgroundUploadFileName, setBackgroundUploadFileName] = useState<string | null>(null);
  const [backgroundUploadStatus, setBackgroundUploadStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [backgroundUploadMessage, setBackgroundUploadMessage] = useState<string | null>(null);
  const [backgroundUploadMinimized, setBackgroundUploadMinimized] = useState(false);
  const [showAboutApp, setShowAboutApp] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState<KpiTopic | null>(null);

  const openSettings = (tab: SettingsTab = 'cloud') => {
    setSettingsTab(tab);
    setShowSettings(true);
  };

  // Keep a reference to current state so the single listener instance accesses fresh values
  const stateRef = useRef({
    showAboutApp,
    showSettings,
    showNotifications,
    showPayment,
    showAddDebt,
    selectedTopic,
    activeTab
  });

  useEffect(() => {
    stateRef.current = {
      showAboutApp,
      showSettings,
      showNotifications,
      showPayment,
      showAddDebt,
      selectedTopic,
      activeTab
    };
  });

  // Register App.addListener('backButton') once on app init, and remove on unmount
  useEffect(() => {
    let listenerHandle: { remove: () => Promise<void> | void } | null = null;

    CapacitorApp.addListener('backButton', () => {
      const current = stateRef.current;

      // 1. Se houver um modal, menu ou tela aberta por cima, feche só isso.
      if (current.showAboutApp) {
        setShowAboutApp(false);
        return;
      }
      if (current.showSettings) {
        setShowSettings(false);
        return;
      }
      if (current.showNotifications) {
        setShowNotifications(false);
        return;
      }
      if (current.showPayment) {
        setShowPayment(false);
        setSelectedDebtForPayment(null);
        return;
      }
      if (current.showAddDebt) {
        setShowAddDebt(false);
        setInitialDebtValues(undefined);
        return;
      }
      if (current.selectedTopic) {
        setSelectedTopic(null);
        return;
      }

      // 2. Se estiver em uma tela interna, volte para a tela anterior dentro do app.
      if (tabHistoryRef.current.length > 1) {
        tabHistoryRef.current.pop();
        const prevTab = tabHistoryRef.current[tabHistoryRef.current.length - 1] || 'dashboard';
        setActiveTabState(prevTab);
        return;
      }

      if (current.activeTab !== 'dashboard') {
        setActiveTabState('dashboard');
        return;
      }

      // 3. Se já estiver na tela inicial ('dashboard'), não faça nada. Nunca chame App.exitApp().
    }).then(handle => {
      listenerHandle = handle;
    });

    return () => {
      if (listenerHandle) {
        listenerHandle.remove();
      }
    };
  }, []);

  const dismissPushBanner = (id: string) => {
    activeBannerIdsRef.current.delete(id);
    if (bannerTimersRef.current[id]) {
      clearTimeout(bannerTimersRef.current[id]);
      delete bannerTimersRef.current[id];
    }
    setPushBanners(prev => prev.filter(item => item.id !== id));
  };

  const enqueuePushBanner = (notif: NotificationItem) => {
    if (activeBannerIdsRef.current.has(notif.id)) return;
    activeBannerIdsRef.current.add(notif.id);
    setPushBanners(prev => [notif, ...prev.filter(x => x.id !== notif.id)].slice(0, 3));
    bannerTimersRef.current[notif.id] = setTimeout(() => {
      dismissPushBanner(notif.id);
    }, 8000);
  };

  const showLocalPushNotification = async (notif: NotificationItem): Promise<boolean> => {
    enqueuePushBanner(notif);
    return dispatchSystemNotification({
      id: notif.id,
      title: notif.title,
      body: notif.message,
      actionUrl: notif.actionUrl
    });
  };

  const registerPushSubscription = async (phone: string) => {
    // No modo Preview 100% offline é proibido conectar na nuvem (/api/push/*)
    if (IS_OFFLINE_PREVIEW) {
      return;
    }
    if (
      !phone ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      typeof Notification === 'undefined' ||
      Notification.permission !== 'granted'
    ) {
      return;
    }
    try {
      const publicKey = await tedevoClient.getVapidPublicKey();
      if (!publicKey) return;

      const reg = await navigator.serviceWorker.ready;
      let subscription = await reg.pushManager.getSubscription();
      if (!subscription) {
        const appKey = urlBase64ToUint8Array(publicKey);
        subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appKey.buffer as ArrayBuffer
        });
      }

      await tedevoClient.subscribePush(
        phone,
        subscription.toJSON ? subscription.toJSON() : subscription
      );
    } catch {
      // Push manager unavailable; online sync remains active
    }
  };

  const applySnapshot = (data: {
    users?: User[];
    debts?: Debt[];
    payments?: Payment[];
    notifications?: NotificationItem[];
    recurring?: RecurringItem[];
    profileUpdates?: ProfileUpdateRequest[];
    phoneChangeRequests?: PhoneChangeRequest[];
    autoReminderConfigs?: AutoReminderConfig[];
    apkUpdate?: ApkUpdateInfo;
  }) => {
    if (IS_NATIVE_APK) {
      setApkConnectionError(null);
    }

    const incomingUsers: User[] = data.users || [];
    const incomingNotifs: NotificationItem[] = data.notifications || [];

    setUsers(incomingUsers);
    setDebts(data.debts || []);
    setPayments(data.payments || []);
    setNotifications(incomingNotifs);
    setRecurring(data.recurring || []);
    setProfileUpdates(data.profileUpdates || []);
    setPhoneChangeRequests(data.phoneChangeRequests || []);
    setAutoReminderConfigs(data.autoReminderConfigs || []);
    setApkUpdate(data.apkUpdate || null);

    // Sync currentUser phone/details if migrated after counterparty approval
    const activeId = currentUserIdRef.current;
    if (activeId) {
      const refreshedSelf = incomingUsers.find(u => u.id === activeId);
      if (refreshedSelf && !phonesMatch(refreshedSelf.phone, currentUserPhoneRef.current)) {
        currentUserPhoneRef.current = refreshedSelf.phone;
        setCurrentUser(refreshedSelf);
        localStorage.setItem('tedevo_current_user', JSON.stringify(refreshedSelf));
        setSessionVerified(false);
      }
    }

    const activePhone = currentUserPhoneRef.current;
    if (activePhone) {
      const myUnreadNotifs = incomingNotifs.filter(
        n => phonesMatch(n.recipientPhone, activePhone) && !n.read
      );

      if (pushedNotifIdsRef.current.size === 0) {
        pushedNotifIdsRef.current = loadPushedIds(activePhone);
      }

      const toPush = myUnreadNotifs.filter(n => !pushedNotifIdsRef.current.has(n.id));
      if (toPush.length > 0) {
        const dispatchBatch = toPush.slice(0, 3);
        const overflowIds = toPush.slice(3).map(n => n.id);

        if (!IS_NATIVE_APK) {
          dispatchBatch.forEach(n => {
            showLocalPushNotification(n);
            pushedNotifIdsRef.current.add(n.id);
          });
          overflowIds.forEach(id => pushedNotifIdsRef.current.add(id));
          savePushedIds(activePhone, pushedNotifIdsRef.current);
        } else {
          // On Android APK, only mark IDs as natively pushed once OS notification succeeds
          Promise.all(
            dispatchBatch.map(async n => ({
              id: n.id,
              shown: await showLocalPushNotification(n)
            }))
          ).then(results => {
            const shownIds = results.filter(r => r.shown).map(r => r.id);
            if (shownIds.length > 0) {
              shownIds.forEach(id => pushedNotifIdsRef.current.add(id));
              overflowIds.forEach(id => pushedNotifIdsRef.current.add(id));
              savePushedIds(activePhone, pushedNotifIdsRef.current);
              markNativePushIds([...shownIds, ...overflowIds]);
            }
          });
        }
      }
    }
  };

  const fetchData = async (silent = false) => {
    const seq = ++fetchSeqRef.current;
    const startedAtMutationVersion = mutationVersionRef.current;
    if (!silent) {
      setIsSyncing(true);
    }
    try {
      const data = await tedevoClient.getData();

      // Ignore stale responses if a newer fetch or mutation occurred while in flight
      if (seq < fetchSeqRef.current || startedAtMutationVersion !== mutationVersionRef.current) {
        return;
      }

      applySnapshot(data);
    } catch (err: any) {
      if (err?.isNetworkError) {
        if (IS_NATIVE_APK) {
          setApkConnectionError(
            err.message || 'Sem conexão com a internet. O aplicativo requer conexão para sincronizar.'
          );
        } else {
          console.warn('Firebase sync unavailable (network/offline):', err.message);
        }
      } else {
        console.error('Error fetching data:', err);
      }
    } finally {
      if (!silent && seq === fetchSeqRef.current) {
        setIsSyncing(false);
      }
    }
  };

  useEffect(() => {
    const unsubscribeSync = tedevoClient.subscribeSyncStatus(setSyncStatus);
    const unsubscribeData = tedevoClient.subscribeAllData(
      data => {
        applySnapshot(data);
      },
      err => {
        console.error('Realtime Firestore sync error:', err);
      }
    );
    fetchData();
    // Service Worker push only runs in Online mode
    if (!IS_OFFLINE_PREVIEW && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(err => {
        console.log('SW registration note:', err);
      });
    }

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        fetchData(true);
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    let appStateHandle: { remove: () => Promise<void> | void } | null = null;
    if (IS_NATIVE_APK) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          getPushPermissionStatus().then(setPushPermStatus).catch(() => {});
          fetchData(true);
        }
      })
        .then(handle => {
          appStateHandle = handle;
        })
        .catch(() => {});
    }

    return () => {
      unsubscribeSync();
      unsubscribeData();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      if (appStateHandle) {
        appStateHandle.remove();
      }
    };
  }, []);

  useEffect(() => {
    if (!IS_NATIVE_APK) return;
    const handleOffline = () => {
      setApkConnectionError(
        'Conexão perdida. O aplicativo TeDevo no APK funciona 100% online.'
      );
    };
    const handleOnline = () => {
      setApkConnectionError(null);
      fetchData();
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  useEffect(() => {
    currentUserPhoneRef.current = currentUser?.phone || null;
    currentUserIdRef.current = currentUser?.id || null;
    pushedNotifIdsRef.current = currentUser?.phone ? loadPushedIds(currentUser.phone) : new Set();

    getPushPermissionStatus().then(setPushPermStatus).catch(() => {});
    saveNativePushSession(currentUser?.phone || null);

    if (!currentUser?.phone) return;

    registerPushSubscription(currentUser.phone);
    fetchData(true);

    if (IS_OFFLINE_PREVIEW) return;

    const intervalId = setInterval(() => {
      fetchData(true);
    }, 90000);

    return () => clearInterval(intervalId);
  }, [currentUser?.phone, currentUser?.id]);

  // Periodically check if the logged-in creditor has an enabled automatic reminder rule that is due
  useEffect(() => {
    if (!currentUser?.phone || IS_OFFLINE_PREVIEW) return;
    const myConfig = autoReminderConfigs.find(c => phonesMatch(c.creditorPhone, currentUser.phone));
    if (!myConfig?.enabled) return;

    const freqMs = Math.max(1, Number(myConfig.frequencyHours) || 24) * 3600 * 1000;
    const lastMs = myConfig.lastRunAt ? new Date(myConfig.lastRunAt).getTime() : 0;
    if (isNaN(lastMs) || Date.now() - lastMs >= freqMs) {
      if (autoReminderCheckInFlightRef.current) return;
      autoReminderCheckInFlightRef.current = true;
      tedevoClient
        .saveAutoReminder({
          creditorPhone: currentUser.phone,
          enabled: true,
          frequencyHours: myConfig.frequencyHours,
          includeUnconfirmed: myConfig.includeUnconfirmed,
          onlyNearOrOverdue: myConfig.onlyNearOrOverdue,
          runImmediately: true
        })
        .catch(() => {})
        .finally(() => {
          autoReminderCheckInFlightRef.current = false;
        });
    }
  }, [currentUser?.phone, autoReminderConfigs]);

  useEffect(() => {
    if (currentUser?.phone) {
      fetchData(true);
    }
  }, [activeTab]);

  useEffect(() => {
    if (!currentUser) {
      setSessionVerified(false);
      return;
    }
    if (authToken) {
      setSessionVerified(true);
      return;
    }
    tedevoClient
      .checkSession(currentUser.phone, authToken)
      .then(ok => {
        setSessionVerified(ok);
      })
      .catch(() => {
        setSessionVerified(false);
      });
  }, [currentUser?.phone, authToken]);

  const handleLogin = (loginResponse: User & { authToken?: string }) => {
    const { authToken: token, pin: _pin, ...safeUser } = loginResponse;
    if (token) {
      setAuthToken(token);
    }
    setSessionVerified(true);
    setCurrentUser(safeUser);
    localStorage.setItem('tedevo_current_user', JSON.stringify(safeUser));
    fetchData();
  };

  const handleLogout = () => {
    tedevoClient.logout();
    setAuthToken(null);
    setSessionVerified(false);
    setCurrentUser(null);
    localStorage.removeItem('tedevo_current_user');
  };

  const reauthWithPin = async (pin: string): Promise<string | null> => {
    if (!currentUser) throw new Error('Usuário não conectado.');
    const data = await tedevoClient.login({
      phone: currentUser.phone,
      pin: pin.trim(),
      name: currentUser.name
    });
    const { authToken: newToken, pin: _pin, ...safeUser } = data;
    if (newToken) {
      setAuthToken(newToken);
    }
    setSessionVerified(true);
    setCurrentUser(safeUser);
    localStorage.setItem('tedevo_current_user', JSON.stringify(safeUser));
    return newToken || null;
  };

  const handleConfirmDebt = async (debtId: string, status: 'confirmed' | 'rejected') => {
    if (!currentUser) return;
    try {
      await tedevoClient.confirmDebt(debtId, status, currentUser.phone);
      await fetchData();
    } catch (err) {
      console.error('Error confirming debt:', err);
    }
  };

  const handleMarkRead = async (notifId: string) => {
    try {
      await tedevoClient.markNotificationRead(notifId);
      await fetchData(true);
    } catch (err) {
      console.error('Error marking notification read:', err);
    }
  };

  const handleDeleteNotification = async (notifId: string) => {
    try {
      setNotifications(prev => prev.filter(n => n.id !== notifId));
      await tedevoClient.deleteNotification(notifId);
      await fetchData(true);
    } catch (err) {
      console.error('Error deleting notification:', err);
    }
  };

  const handleDeleteAllNotifications = async () => {
    if (!currentUser?.phone) return;
    try {
      const cleanPhone = currentUser.phone;
      setNotifications(prev => prev.filter(n => !phonesMatch(n.recipientPhone, cleanPhone)));
      await tedevoClient.deleteAllNotifications(cleanPhone);
      await fetchData(true);
    } catch (err) {
      console.error('Error deleting all notifications:', err);
    }
  };

  const handleAddRecurring = async (item: {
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
  }) => {
    if (!currentUser) return;
    try {
      await tedevoClient.addRecurring({
        ...item,
        creatorPhone: currentUser.phone
      });
      await fetchData();
    } catch (err) {
      console.error('Error adding recurring item:', err);
    }
  };

  const handleDeleteUser = async (phone: string, deleteDebts: boolean = true, userId?: string) => {
    try {
      const data = await tedevoClient.deleteUser(phone, deleteDebts, userId);
      mutationVersionRef.current += 1;
      if (Array.isArray(data.users)) setUsers(data.users);
      if (Array.isArray(data.debts)) setDebts(data.debts);
      if (Array.isArray(data.payments)) setPayments(data.payments);
      if (Array.isArray(data.notifications)) setNotifications(data.notifications);
      if (Array.isArray(data.recurring)) setRecurring(data.recurring);
      if (Array.isArray(data.profileUpdates)) setProfileUpdates(data.profileUpdates);
      if (Array.isArray(data.phoneChangeRequests)) setPhoneChangeRequests(data.phoneChangeRequests);
      await fetchData();
    } catch (err) {
      console.error('Error deleting user:', err);
      throw err;
    }
  };

  const handleAddUser = async (user: { name: string; phone: string; avatar?: string; pixKey?: string }) => {
    try {
      await tedevoClient.addUser(user);
      await fetchData();
    } catch (err) {
      console.error('Error adding user:', err);
      throw err;
    }
  };

  const handleUpdateUser = async (
    phone: string,
    updates: { name?: string; avatar?: string; pixKey?: string },
    pinForReauth?: string
  ) => {
    let tokenToUse = authToken;
    if (pinForReauth) {
      tokenToUse = await reauthWithPin(pinForReauth);
    }

    try {
      const data = await tedevoClient.updateUser(phone, updates, tokenToUse, currentUser?.phone);
      if (currentUser && phonesMatch(currentUser.phone, data.user.phone)) {
        setCurrentUser(data.user);
        localStorage.setItem('tedevo_current_user', JSON.stringify(data.user));
      }
      await fetchData();
    } catch (err: any) {
      if (err?.requiresReauth) {
        setSessionVerified(false);
      }
      throw err;
    }
  };

  const handleSendProfileUpdate = async (payload: {
    targetPhone: string;
    proposedName?: string;
    proposedAvatar?: string;
    proposedPixKey?: string;
    note?: string;
  }) => {
    if (!currentUser) throw new Error('Faça login para enviar dados.');
    await tedevoClient.sendProfileUpdate(
      {
        ...payload,
        senderPhone: currentUser.phone
      },
      authToken
    );
    await fetchData();
  };

  const handleRespondProfileUpdate = async (
    id: string,
    action: 'accept' | 'reject',
    pinForReauth?: string
  ) => {
    let tokenToUse = authToken;
    if (pinForReauth) {
      tokenToUse = await reauthWithPin(pinForReauth);
    }

    try {
      const data = await tedevoClient.respondProfileUpdate(
        id,
        action,
        tokenToUse,
        currentUser?.phone
      );
      if (data.user && currentUser && phonesMatch(currentUser.phone, data.user.phone)) {
        setCurrentUser(data.user);
        localStorage.setItem('tedevo_current_user', JSON.stringify(data.user));
      }
      await fetchData();
    } catch (err: any) {
      if (err?.requiresReauth) {
        setSessionVerified(false);
      }
      throw err;
    }
  };

  const handleRequestPhoneChange = async (newPhone: string, pinForReauth?: string) => {
    let tokenToUse = authToken;
    if (pinForReauth) {
      tokenToUse = await reauthWithPin(pinForReauth);
    }

    try {
      const data = await tedevoClient.requestPhoneChange(newPhone, tokenToUse, currentUser?.phone);
      mutationVersionRef.current += 1;
      if (data.status === 'completed' && data.user) {
        const { authToken: nextToken, user: updatedUser } = data;
        if (nextToken) setAuthToken(nextToken);
        currentUserPhoneRef.current = updatedUser.phone;
        setSessionVerified(true);
        setCurrentUser(updatedUser);
        localStorage.setItem('tedevo_current_user', JSON.stringify(updatedUser));
      }
      await fetchData();
      return {
        status: data.status as 'pending' | 'completed',
        phoneChangeRequest: data.phoneChangeRequest as PhoneChangeRequest | undefined
      };
    } catch (err: any) {
      if (err?.requiresReauth) {
        setSessionVerified(false);
      }
      throw err;
    }
  };

  const handleRespondPhoneChange = async (
    id: string,
    action: 'accept' | 'reject',
    pinForReauth?: string
  ) => {
    let tokenToUse = authToken;
    if (pinForReauth) {
      tokenToUse = await reauthWithPin(pinForReauth);
    }

    try {
      await tedevoClient.respondPhoneChange(id, action, tokenToUse, currentUser?.phone);
      mutationVersionRef.current += 1;
      await fetchData();
    } catch (err: any) {
      if (err?.requiresReauth) {
        setSessionVerified(false);
      }
      throw err;
    }
  };

  const handleRequestPushPermission = async (): Promise<NotificationPermission | 'unsupported'> => {
    const perm = await requestPushPermissionUnified();
    setPushPermStatus(perm);
    if (perm === 'granted' && currentUser?.phone) {
      await saveNativePushSession(currentUser.phone);
      if (!IS_OFFLINE_PREVIEW) {
        await registerPushSubscription(currentUser.phone);
      }
      await fetchData();
    }
    return perm;
  };

  const handleSaveAutoReminder = async (payload: {
    enabled: boolean;
    frequencyHours: number;
    includeUnconfirmed: boolean;
    onlyNearOrOverdue: boolean;
    runImmediately?: boolean;
  }) => {
    if (!currentUser) throw new Error('Faça login para configurar lembretes.');
    const data = await tedevoClient.saveAutoReminder(
      {
        creditorPhone: currentUser.phone,
        ...payload
      },
      authToken
    );
    await fetchData();
    return {
      sentCount: Number(data.sentCount) || 0,
      pushDeliveredCount: Number(data.pushDeliveredCount) || 0
    };
  };

  const handleSendDebtReminders = async (debtId?: string) => {
    if (!currentUser) throw new Error('Faça login para enviar lembretes.');
    const data = await tedevoClient.sendDebtReminders(
      {
        creditorPhone: currentUser.phone,
        debtId,
        includeUnconfirmed: true
      },
      authToken
    );
    await fetchData();
    return {
      sentCount: Number(data.sentCount) || 0,
      pushDeliveredCount: Number(data.pushDeliveredCount) || 0
    };
  };

  const handleManualSync = async () => {
    await fetchData();
  };

  const handlePublishApkUpdate = async (
    payload: { version?: string; message?: string; downloadUrl: string },
    pinForReauth?: string
  ) => {
    if (!currentUser) throw new Error('Usuário não conectado.');
    let tokenToUse = authToken;
    if (pinForReauth) {
      tokenToUse = await reauthWithPin(pinForReauth);
    }

    try {
      const res = await tedevoClient.publishApkUpdate(
        {
          ...payload,
          senderPhone: currentUser.phone
        },
        tokenToUse
      );
      setApkUpdate(res.apkUpdate);
      await fetchData();
      return res;
    } catch (err: any) {
      if (err?.requiresReauth) {
        setSessionVerified(false);
      }
      throw err;
    }
  };

  const handleUploadApkFile = async (
    file: File,
    version?: string,
    onProgress?: (pct: number) => void
  ) => {
    if (!currentUser) throw new Error('Usuário não conectado.');
    setBackgroundUploadingApk(true);
    setBackgroundUploadStatus('uploading');
    setBackgroundUploadProgress(3);
    setBackgroundUploadFileName(file.name);
    setBackgroundUploadMessage('Iniciando envio em segundo plano...');
    setBackgroundUploadMinimized(false);

    // Launch upload asynchronously so the user can close settings and navigate around the app
    (async () => {
      try {
        const res = await tedevoClient.uploadApkFile(file, {
          senderPhone: currentUser.phone,
          version,
          onProgress: pct => {
            setBackgroundUploadProgress(pct);
            if (pct < 10) {
              setBackgroundUploadMessage('Preparando arquivo para a nuvem...');
            } else if (pct < 95) {
              setBackgroundUploadMessage(`Enviando partes do APK (${pct}%)...`);
            } else {
              setBackgroundUploadMessage('Finalizando gravação na nuvem...');
            }
            onProgress?.(pct);
          }
        });

        const pubRes = await tedevoClient.publishApkUpdate({
          downloadUrl: res.downloadUrl,
          message: 'Nova versão do aplicativo TeDevo disponível na nuvem! Toque para baixar e atualizar.',
          senderPhone: currentUser.phone
        });

        setApkUpdate(pubRes.apkUpdate);
        await fetchData();
        setBackgroundUploadProgress(100);
        setBackgroundUploadStatus('success');
        setBackgroundUploadMessage(`APK "${res.fileName}" publicado com sucesso na nuvem!`);
      } catch (err: any) {
        setBackgroundUploadStatus('error');
        setBackgroundUploadMessage(err?.message || 'Falha no upload do APK.');
      } finally {
        setBackgroundUploadingApk(false);
      }
    })();

    return {
      downloadUrl: '',
      fileName: file.name,
      fileSize: file.size,
      storagePath: '',
      deletedOldFiles: 0,
      remainingCloudFiles: 1
    };
  };

  const handleDeleteApkUpdate = async () => {
    if (!currentUser) throw new Error('Usuário não conectado.');
    const res = await tedevoClient.deleteApkUpdate(currentUser.phone);
    setApkUpdate(null);
    await fetchData();
    return res;
  };

  const handleApprovePinReset = async (targetPhone: string, notificationId?: string) => {
    if (!currentUser) throw new Error('Usuário não conectado.');
    const res = await tedevoClient.approvePinReset({
      targetPhone,
      adminPhone: currentUser.phone,
      notificationId
    });
    await fetchData();
    return res;
  };

  if (!currentUser) {
    return <LoginModal onLogin={handleLogin} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-32">
      <Navbar
        currentUser={currentUser}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        notifications={notifications}
        pushPermission={pushPermStatus}
        onOpenNotifications={() => setShowNotifications(true)}
        onOpenSettings={() => openSettings('cloud')}
        onOpenAbout={() => setShowAboutApp(true)}
        onLogout={handleLogout}
      />

      <PushBannerToast
        banners={pushBanners}
        onDismiss={dismissPushBanner}
        onOpenNotification={notif => {
          dismissPushBanner(notif.id);
          if (notif.type === 'debt_request' || notif.type === 'payment_reminder') {
            handleMarkRead(notif.id);
            setActiveTab('debts');
          } else {
            setShowNotifications(true);
          }
        }}
      />

      <main>
        {IS_NATIVE_APK && pushPermStatus !== 'granted' && (
          <div className="max-w-7xl mx-auto px-3.5 sm:px-6 pt-3">
            <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-2xl p-3 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200">
                <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Ative a permissão de notificações do Android para o APK disparar avisos push no celular.</span>
              </div>
              <button
                type="button"
                onClick={handleRequestPushPermission}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-semibold shrink-0"
              >
                Ativar Push
              </button>
            </div>
          </div>
        )}
        {apkConnectionError && (
          <div className="max-w-7xl mx-auto px-3.5 sm:px-6 pt-3">
            <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-2xl p-3.5 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 text-rose-800 dark:text-rose-200">
                <WifiOff className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{apkConnectionError}</span>
              </div>
              <button
                type="button"
                disabled={retryingConnection}
                onClick={async () => {
                  setRetryingConnection(true);
                  try {
                    await fetchData();
                  } finally {
                    setRetryingConnection(false);
                  }
                }}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-semibold flex items-center gap-1.5 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${retryingConnection ? 'animate-spin' : ''}`} />
                <span>Tentar novamente</span>
              </button>
            </div>
          </div>
        )}
        {activeTab === 'dashboard' && (
          <Dashboard
            currentUser={currentUser}
            users={users}
            debts={debts}
            payments={payments}
            profileUpdates={profileUpdates}
            phoneChangeRequests={phoneChangeRequests}
            syncStatus={syncStatus}
            isSyncing={isSyncing}
            apkUpdate={apkUpdate}
            onManualSync={handleManualSync}
            onOpenSettings={openSettings}
            onOpenAddDebt={() => {
              setInitialDebtValues(undefined);
              setShowAddDebt(true);
            }}
            onOpenPayment={() => {
              setSelectedDebtForPayment(null);
              setShowPayment(true);
            }}
            onSelectTab={setActiveTab}
            onOpenNotifications={() => setShowNotifications(true)}
            onOpenTopic={setSelectedTopic}
          />
        )}

        {activeTab === 'debts' && (
          <DebtsView
            currentUser={currentUser}
            users={users}
            debts={debts}
            autoReminderConfig={autoReminderConfigs.find(
              c => phonesMatch(c.creditorPhone, currentUser.phone)
            )}
            onOpenAddDebt={() => {
              setInitialDebtValues(undefined);
              setShowAddDebt(true);
            }}
            onOpenPaymentForDebt={debt => {
              setSelectedDebtForPayment(debt);
              setShowPayment(true);
            }}
            onConfirmDebt={handleConfirmDebt}
            onSendReminders={handleSendDebtReminders}
            onOpenReminderSettings={() => openSettings('reminders')}
            onQuickSettled={fetchData}
          />
        )}

        {activeTab === 'calendar' && (
          <CalendarView
            currentUser={currentUser}
            users={users}
            recurring={recurring}
            debts={debts}
            onAddRecurring={handleAddRecurring}
          />
        )}

        {activeTab === 'contacts' && (
          <ContactsView
            currentUser={currentUser}
            users={users}
            debts={debts}
            profileUpdates={profileUpdates}
            phoneChangeRequests={phoneChangeRequests}
            sessionVerified={sessionVerified}
            onOpenAddDebtWithPerson={phone => {
              setInitialDebtValues({ targetPhone: phone });
              setShowAddDebt(true);
            }}
            onDeleteUser={handleDeleteUser}
            onAddUser={handleAddUser}
            onUpdateUser={handleUpdateUser}
            onSendProfileUpdate={handleSendProfileUpdate}
            onRequestPhoneChange={handleRequestPhoneChange}
            onOpenNotifications={() => setShowNotifications(true)}
          />
        )}
      </main>

      {/* Modals */}
      {showAddDebt && (
        <AddDebtModal
          currentUser={currentUser}
          users={users}
          initialValues={initialDebtValues}
          onClose={() => {
            setShowAddDebt(false);
            setInitialDebtValues(undefined);
          }}
          onSuccess={() => {
            setShowAddDebt(false);
            setInitialDebtValues(undefined);
            fetchData();
          }}
        />
      )}

      {showPayment && (
        <PaymentModal
          currentUser={currentUser}
          users={users}
          selectedDebt={selectedDebtForPayment}
          onClose={() => {
            setShowPayment(false);
            setSelectedDebtForPayment(null);
          }}
          onSuccess={() => {
            setShowPayment(false);
            setSelectedDebtForPayment(null);
            fetchData();
          }}
        />
      )}

      {showNotifications && (
        <NotificationsModal
          currentUser={currentUser}
          users={users}
          notifications={notifications}
          profileUpdates={profileUpdates}
          phoneChangeRequests={phoneChangeRequests}
          sessionVerified={sessionVerified}
          apkUpdate={apkUpdate}
          onClose={() => setShowNotifications(false)}
          onMarkRead={handleMarkRead}
          onDeleteNotification={handleDeleteNotification}
          onDeleteAllNotifications={handleDeleteAllNotifications}
          onGoToDebts={() => setActiveTab('debts')}
          onRespondProfileUpdate={handleRespondProfileUpdate}
          onRespondPhoneChange={handleRespondPhoneChange}
          onApprovePinReset={handleApprovePinReset}
        />
      )}

      {showSettings && (
        <SettingsModal
          initialTab={settingsTab}
          currentUser={currentUser}
          users={users}
          apkUpdate={apkUpdate}
          autoReminderConfig={autoReminderConfigs.find(
            c => phonesMatch(c.creditorPhone, currentUser.phone)
          )}
          onManualSync={handleManualSync}
          onUploadApkFile={handleUploadApkFile}
          onPublishApkUpdate={handlePublishApkUpdate}
          onDeleteApkUpdate={handleDeleteApkUpdate}
          onApprovePinReset={targetPhone => handleApprovePinReset(targetPhone)}
          onSaveAutoReminder={handleSaveAutoReminder}
          onActivatePush={handleRequestPushPermission}
          onTestPushBanner={title => {
            const testNotif: NotificationItem = {
              id: `test_${Date.now()}`,
              recipientPhone: currentUser.phone,
              senderPhone: currentUser.phone,
              type: 'payment_reminder',
              title: title || 'TeDevo: Notificação Push de Teste 💸',
              message: 'Lembrete de cobrança ativo para dívidas e atualizações.',
              relatedId: 'test_push',
              read: true,
              createdAt: new Date().toISOString()
            };
            showLocalPushNotification(testNotif);
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showAboutApp && (
        <AboutAppModal onClose={() => setShowAboutApp(false)} />
      )}

      {selectedTopic && (
        <TopicDetailModal
          topic={selectedTopic}
          onChangeTopic={setSelectedTopic}
          currentUser={currentUser}
          users={users}
          debts={debts}
          onClose={() => setSelectedTopic(null)}
          onOpenPaymentForDebt={debt => {
            setSelectedDebtForPayment(debt);
            setShowPayment(true);
          }}
          onOpenAddDebt={() => {
            setInitialDebtValues(undefined);
            setShowAddDebt(true);
          }}
          onQuickSettled={fetchData}
        />
      )}

      {/* Pop-up flutuante para acompanhamento de upload de APK em segundo plano */}
      <BackgroundUploadWidget
        isUploading={backgroundUploadingApk}
        status={backgroundUploadStatus}
        progress={backgroundUploadProgress}
        fileName={backgroundUploadFileName}
        message={backgroundUploadMessage}
        minimized={backgroundUploadMinimized}
        onToggleMinimize={() => setBackgroundUploadMinimized(prev => !prev)}
        onClose={() => {
          setBackgroundUploadStatus('idle');
          setBackgroundUploadMessage(null);
        }}
      />
    </div>
  );
}
