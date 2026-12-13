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
  AutoReminderConfig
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
import { PermissionsModal } from './components/PermissionsModal';
import { TopicDetailModal, KpiTopic } from './components/TopicDetailModal';
import { AboutAppModal } from './components/AboutAppModal';

const APP_LOGO = '/assets/aistudio/file_000000004a44820eaa9eab6433516e8e_3fa97a16.png';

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

type AuthError = Error & { requiresReauth?: boolean };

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

  const [users, setUsers] = useState<User[]>([]);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [recurring, setRecurring] = useState<RecurringItem[]>([]);
  const [profileUpdates, setProfileUpdates] = useState<ProfileUpdateRequest[]>([]);
  const [phoneChangeRequests, setPhoneChangeRequests] = useState<PhoneChangeRequest[]>([]);
  const [autoReminderConfigs, setAutoReminderConfigs] = useState<AutoReminderConfig[]>([]);

  const seenNotifIdsRef = useRef<Set<string> | null>(null);
  const currentUserPhoneRef = useRef<string | null>(currentUser?.phone || null);
  const currentUserIdRef = useRef<string | null>(currentUser?.id || null);
  const fetchSeqRef = useRef(0);
  const mutationVersionRef = useRef(0);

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
  const [initialDebtValues, setInitialDebtValues] = useState<{ description?: string; amount?: number; category?: string } | undefined>(undefined);
  const [showPayment, setShowPayment] = useState(false);
  const [selectedDebtForPayment, setSelectedDebtForPayment] = useState<Debt | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showPermissions, setShowPermissions] = useState(false);
  const [showAboutApp, setShowAboutApp] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState<KpiTopic | null>(null);

  // Keep a reference to current state so the single listener instance accesses fresh values
  const stateRef = useRef({
    showAboutApp,
    showPermissions,
    showNotifications,
    showPayment,
    showAddDebt,
    selectedTopic,
    activeTab
  });

  useEffect(() => {
    stateRef.current = {
      showAboutApp,
      showPermissions,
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
      if (current.showPermissions) {
        setShowPermissions(false);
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

  const showLocalPushNotification = async (notif: NotificationItem) => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const options: NotificationOptions = {
      body: notif.message,
      icon: APP_LOGO,
      badge: APP_LOGO,
      tag: notif.id
    };
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        if (reg && 'showNotification' in reg) {
          await reg.showNotification(notif.title, options);
          return;
        }
      }
      new Notification(notif.title, options);
    } catch {
      // Ignore notification display errors inside restricted frames
    }
  };

  const registerPushSubscription = async (phone: string) => {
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
      const keyRes = await fetch('/api/push/vapid-public-key');
      if (!keyRes.ok) return;
      const { publicKey } = await keyRes.json();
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

      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone,
          subscription: subscription.toJSON ? subscription.toJSON() : subscription
        })
      });
    } catch {
      // Push manager unavailable in embedded preview frames; foreground sync remains active
    }
  };

  const fetchData = async () => {
    const seq = ++fetchSeqRef.current;
    const startedAtMutationVersion = mutationVersionRef.current;
    try {
      const res = await fetch('/api/data', {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      });
      const data = await res.json();

      // Ignore stale responses if a newer fetch or mutation occurred while in flight
      if (seq < fetchSeqRef.current || startedAtMutationVersion !== mutationVersionRef.current) {
        return;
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

      // Sync currentUser phone/details if migrated after counterparty approval
      const activeId = currentUserIdRef.current;
      if (activeId) {
        const refreshedSelf = incomingUsers.find(u => u.id === activeId);
        if (refreshedSelf && refreshedSelf.phone !== currentUserPhoneRef.current) {
          currentUserPhoneRef.current = refreshedSelf.phone;
          setCurrentUser(refreshedSelf);
          localStorage.setItem('tedevo_current_user', JSON.stringify(refreshedSelf));
          setSessionVerified(false);
        }
      }

      const activePhone = currentUserPhoneRef.current;
      if (activePhone) {
        const cleanActive = activePhone.replace(/\D/g, '');
        const myNotifs = incomingNotifs.filter(
          n => n.recipientPhone.replace(/\D/g, '') === cleanActive
        );
        if (seenNotifIdsRef.current === null) {
          seenNotifIdsRef.current = new Set(myNotifs.map(n => n.id));
        } else {
          const unseen = myNotifs.filter(n => !n.read && !seenNotifIdsRef.current!.has(n.id));
          unseen.slice(0, 3).forEach(n => {
            showLocalPushNotification(n);
          });
          myNotifs.forEach(n => seenNotifIdsRef.current!.add(n.id));
        }
      }
    } catch (err) {
      console.error('Error fetching data:', err);
    }
  };

  useEffect(() => {
    fetchData();
    // Register Service Worker for push notifications & offline
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(err => {
        console.log('SW registration note:', err);
      });
    }
  }, []);

  useEffect(() => {
    currentUserPhoneRef.current = currentUser?.phone || null;
    currentUserIdRef.current = currentUser?.id || null;
    seenNotifIdsRef.current = null;
    if (!currentUser?.phone) return;

    registerPushSubscription(currentUser.phone);
    fetchData();

    const intervalId = setInterval(() => {
      fetchData();
    }, 20000);

    return () => clearInterval(intervalId);
  }, [currentUser?.phone, currentUser?.id]);

  useEffect(() => {
    if (!currentUser) {
      setSessionVerified(false);
      return;
    }
    if (authToken) {
      setSessionVerified(true);
      return;
    }
    fetch('/api/auth/session', { headers: { 'X-Requested-With': 'TeDevo' } })
      .then(res => res.json())
      .then(info => {
        const cleanCurrent = currentUser.phone.replace(/\D/g, '');
        setSessionVerified(Boolean(info.authenticated && info.phone === cleanCurrent));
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
    setAuthToken(null);
    setSessionVerified(false);
    setCurrentUser(null);
    localStorage.removeItem('tedevo_current_user');
  };

  const getAuthHeaders = (tokenOverride?: string | null): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'TeDevo'
    };
    const token = tokenOverride ?? authToken;
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  };

  const reauthWithPin = async (pin: string): Promise<string | null> => {
    if (!currentUser) throw new Error('Usuário não conectado.');
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'TeDevo' },
      body: JSON.stringify({
        phone: currentUser.phone,
        pin: pin.trim(),
        name: currentUser.name
      })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'PIN incorreto.');
    }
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
      await fetch(`/api/debts/${debtId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, userPhone: currentUser.phone })
      });
      await fetchData();
    } catch (err) {
      console.error('Error confirming debt:', err);
    }
  };

  const handleMarkRead = async (notifId: string) => {
    try {
      await fetch(`/api/notifications/${notifId}/read`, { method: 'POST' });
      await fetchData();
    } catch (err) {
      console.error('Error marking notification read:', err);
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
  }) => {
    if (!currentUser) return;
    try {
      await fetch('/api/recurring', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...item,
          creatorPhone: currentUser.phone
        })
      });
      await fetchData();
    } catch (err) {
      console.error('Error adding recurring item:', err);
    }
  };

  const handleDeleteUser = async (phone: string, deleteDebts: boolean = true, userId?: string) => {
    try {
      const query = new URLSearchParams({
        deleteDebts: String(deleteDebts),
        ...(userId ? { userId } : {})
      }).toString();

      let res = await fetch(`/api/users/${encodeURIComponent(phone)}?${query}`, {
        method: 'DELETE',
        cache: 'no-store'
      });

      if (res.status === 404 || res.status === 405) {
        res = await fetch(`/api/users/${encodeURIComponent(phone)}/delete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deleteDebts, userId })
        });
      }

      if (!res.ok) {
        throw new Error('Falha ao excluir pessoa.');
      }

      const data = await res.json();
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
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(user)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao adicionar pessoa.');
      }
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

    const res = await fetch(`/api/users/${encodeURIComponent(phone)}`, {
      method: 'PUT',
      headers: getAuthHeaders(tokenToUse),
      body: JSON.stringify(updates)
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.requiresReauth) {
        setSessionVerified(false);
      }
      const err: AuthError = new Error(data.error || 'Falha ao atualizar pessoa.');
      err.requiresReauth = Boolean(data.requiresReauth);
      throw err;
    }
    if (currentUser && currentUser.phone === data.user.phone) {
      setCurrentUser(data.user);
      localStorage.setItem('tedevo_current_user', JSON.stringify(data.user));
    }
    await fetchData();
  };

  const handleSendProfileUpdate = async (payload: {
    targetPhone: string;
    proposedName?: string;
    proposedAvatar?: string;
    proposedPixKey?: string;
    note?: string;
  }) => {
    if (!currentUser) throw new Error('Faça login para enviar dados.');
    const res = await fetch('/api/profile-updates', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        ...payload,
        senderPhone: currentUser.phone
      })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Falha ao enviar atualização para o membro.');
    }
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

    const res = await fetch(`/api/profile-updates/${encodeURIComponent(id)}/respond`, {
      method: 'POST',
      headers: getAuthHeaders(tokenToUse),
      body: JSON.stringify({ action })
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.requiresReauth) {
        setSessionVerified(false);
      }
      const err: AuthError = new Error(data.error || 'Falha ao responder atualização.');
      err.requiresReauth = Boolean(data.requiresReauth);
      throw err;
    }
    if (data.user && currentUser && currentUser.phone === data.user.phone) {
      setCurrentUser(data.user);
      localStorage.setItem('tedevo_current_user', JSON.stringify(data.user));
    }
    await fetchData();
  };

  const handleRequestPhoneChange = async (newPhone: string, pinForReauth?: string) => {
    let tokenToUse = authToken;
    if (pinForReauth) {
      tokenToUse = await reauthWithPin(pinForReauth);
    }

    const res = await fetch('/api/phone-changes', {
      method: 'POST',
      headers: getAuthHeaders(tokenToUse),
      body: JSON.stringify({ newPhone })
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.requiresReauth) {
        setSessionVerified(false);
      }
      const err: AuthError = new Error(data.error || 'Falha ao solicitar troca de número.');
      err.requiresReauth = Boolean(data.requiresReauth);
      throw err;
    }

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

    const res = await fetch(`/api/phone-changes/${encodeURIComponent(id)}/respond`, {
      method: 'POST',
      headers: getAuthHeaders(tokenToUse),
      body: JSON.stringify({ action })
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.requiresReauth) {
        setSessionVerified(false);
      }
      const err: AuthError = new Error(data.error || 'Falha ao responder troca de número.');
      err.requiresReauth = Boolean(data.requiresReauth);
      throw err;
    }
    mutationVersionRef.current += 1;
    await fetchData();
  };

  const handleRequestPushPermission = async (): Promise<NotificationPermission | 'unsupported'> => {
    if (typeof Notification === 'undefined') return 'unsupported';
    const perm = await Notification.requestPermission();
    if (perm === 'granted' && currentUser?.phone) {
      await registerPushSubscription(currentUser.phone);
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
    const res = await fetch('/api/debts/auto-reminders', {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        creditorPhone: currentUser.phone,
        ...payload
      })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Erro ao salvar lembretes automáticos.');
    }
    await fetchData();
    return {
      sentCount: Number(data.sentCount) || 0,
      pushDeliveredCount: Number(data.pushDeliveredCount) || 0
    };
  };

  const handleSendDebtReminders = async (debtId?: string) => {
    if (!currentUser) throw new Error('Faça login para enviar lembretes.');
    const res = await fetch('/api/debts/send-reminders', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        creditorPhone: currentUser.phone,
        debtId,
        includeUnconfirmed: true
      })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Erro ao enviar lembretes.');
    }
    await fetchData();
    return {
      sentCount: Number(data.sentCount) || 0,
      pushDeliveredCount: Number(data.pushDeliveredCount) || 0
    };
  };

  const handleQuickDiarista = () => {
    setInitialDebtValues({
      description: 'Faxina do apartamento quinzenal',
      amount: 150,
      category: 'Serviços'
    });
    setShowAddDebt(true);
  };

  if (!currentUser) {
    return <LoginModal onLogin={handleLogin} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-16">
      <Navbar
        currentUser={currentUser}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        notifications={notifications}
        onOpenNotifications={() => setShowNotifications(true)}
        onOpenPermissions={() => setShowPermissions(true)}
        onOpenAbout={() => setShowAboutApp(true)}
        onLogout={handleLogout}
      />

      <main>
        {activeTab === 'dashboard' && (
          <Dashboard
            currentUser={currentUser}
            users={users}
            debts={debts}
            payments={payments}
            profileUpdates={profileUpdates}
            phoneChangeRequests={phoneChangeRequests}
            onOpenAddDebt={() => {
              setInitialDebtValues(undefined);
              setShowAddDebt(true);
            }}
            onOpenPayment={() => {
              setSelectedDebtForPayment(null);
              setShowPayment(true);
            }}
            onQuickDiarista={handleQuickDiarista}
            onSelectTab={setActiveTab}
            onOpenPermissions={() => setShowPermissions(true)}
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
              c => c.creditorPhone.replace(/\D/g, '') === currentUser.phone.replace(/\D/g, '')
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
            onSaveAutoReminder={handleSaveAutoReminder}
            onSendReminders={handleSendDebtReminders}
            onRequestPushPermission={handleRequestPushPermission}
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
              setInitialDebtValues(undefined);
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
          onClose={() => setShowNotifications(false)}
          onMarkRead={handleMarkRead}
          onGoToDebts={() => setActiveTab('debts')}
          onRespondProfileUpdate={handleRespondProfileUpdate}
          onRespondPhoneChange={handleRespondPhoneChange}
        />
      )}

      {showPermissions && (
        <PermissionsModal
          currentUserPhone={currentUser.phone}
          onActivatePush={handleRequestPushPermission}
          onClose={() => setShowPermissions(false)}
        />
      )}

      {showAboutApp && (
        <AboutAppModal
          onClose={() => setShowAboutApp(false)}
        />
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
        />
      )}
    </div>
  );
}
