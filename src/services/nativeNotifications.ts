import { registerPlugin } from '@capacitor/core';
import { IS_NATIVE_APK } from './appRuntime';
import { firebaseRuntimeConfig } from './firebase';

interface TeDevoNotifyPlugin {
  checkPermission(): Promise<{ status: 'granted' | 'denied' | 'default' }>;
  requestPermission(): Promise<{ status: 'granted' | 'denied' | 'default' }>;
  showNotification(options: {
    id: string;
    title: string;
    body: string;
    actionUrl?: string;
  }): Promise<{ shown: boolean; reason?: string }>;
  saveSession(options: {
    phone: string;
    projectId: string;
    databaseId: string;
    apiKey: string;
  }): Promise<{ saved: boolean }>;
  markIdsPushed(options: { ids: string[] }): Promise<{ ok: boolean }>;
  checkPendingNow(): Promise<{ dispatched: number }>;
  openUrl(options: { url: string }): Promise<{ opened: boolean }>;
  downloadApkDirect(options: { url?: string; fileId?: string }): Promise<{ success: boolean; downloadUrl?: string; enqueued?: boolean }>;
}

const TeDevoNotify = IS_NATIVE_APK
  ? registerPlugin<TeDevoNotifyPlugin>('TeDevoNotify')
  : null;

const APP_LOGO = '/assets/aistudio/file_000000004a44820eaa9eab6433516e8e_3fa97a16.png';

export async function getPushPermissionStatus(): Promise<NotificationPermission | 'unsupported'> {
  if (IS_NATIVE_APK && TeDevoNotify) {
    try {
      const res = await TeDevoNotify.checkPermission();
      return res.status || 'default';
    } catch {
      return 'default';
    }
  }
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export async function requestPushPermissionUnified(): Promise<NotificationPermission | 'unsupported'> {
  if (IS_NATIVE_APK && TeDevoNotify) {
    try {
      const res = await TeDevoNotify.requestPermission();
      return res.status || 'default';
    } catch {
      return 'denied';
    }
  }
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function saveNativePushSession(phone: string | null): Promise<void> {
  if (!IS_NATIVE_APK || !TeDevoNotify) return;
  try {
    await TeDevoNotify.saveSession({
      phone: phone || '',
      projectId: firebaseRuntimeConfig.projectId,
      databaseId: firebaseRuntimeConfig.databaseId,
      apiKey: firebaseRuntimeConfig.apiKey
    });
  } catch {
    // Ignore native bridge unavailable in web environments
  }
}

export async function markNativePushIds(ids: string[]): Promise<void> {
  if (!IS_NATIVE_APK || !TeDevoNotify || ids.length === 0) return;
  try {
    await TeDevoNotify.markIdsPushed({ ids });
  } catch {
    // Ignore
  }
}

export async function checkNativePendingPushNow(): Promise<number> {
  if (!IS_NATIVE_APK || !TeDevoNotify) return 0;
  try {
    const res = await TeDevoNotify.checkPendingNow();
    return Number(res?.dispatched) || 0;
  } catch {
    return 0;
  }
}

export async function dispatchSystemNotification(options: {
  id: string;
  title: string;
  body: string;
  actionUrl?: string;
}): Promise<boolean> {
  if (IS_NATIVE_APK && TeDevoNotify) {
    try {
      const res = await TeDevoNotify.showNotification(options);
      return Boolean(res?.shown);
    } catch {
      return false;
    }
  }

  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return false;
  }

  const notifOptions: NotificationOptions = {
    body: options.body,
    icon: APP_LOGO,
    badge: APP_LOGO,
    tag: options.id
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(options.title, {
          ...notifOptions,
          data: { url: options.actionUrl || '/' }
        });
        return true;
      }
    }
  } catch {
    // Fallback to direct Web Notification API
  }

  try {
    new Notification(options.title, notifOptions);
    return true;
  } catch {
    return false;
  }
}

export async function openExternalSystemUrl(url: string): Promise<boolean> {
  const target = (url || '').trim();
  if (!target) return false;

  if (IS_NATIVE_APK && TeDevoNotify) {
    try {
      const res = await TeDevoNotify.openUrl({ url: target });
      if (res?.opened) return true;
    } catch {
      // Fallback below
    }
  }

  try {
    const a = document.createElement('a');
    a.href = target;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
    }, 500);
    return true;
  } catch {
    return false;
  }
}

