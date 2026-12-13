import { Capacitor } from '@capacitor/core';

export const IS_NATIVE_APK = Capacitor.isNativePlatform();
export const IS_OFFLINE_PREVIEW = !IS_NATIVE_APK;

export const ONLINE_API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  'https://ais-pre-jiozl5nvrrw3owvp2iogv6-473118395752.us-west2.run.app'
).replace(/\/+$/, '');

function isCloudOrApiUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return false;
  }
  try {
    const parsed = new URL(trimmed, window.location.href);
    if (parsed.origin !== window.location.origin) {
      return true;
    }
    if (parsed.pathname === '/api' || parsed.pathname.startsWith('/api/')) {
      return true;
    }
    return false;
  } catch {
    return trimmed.startsWith('/api') || /^https?:\/\//i.test(trimmed);
  }
}

export function enforceOfflinePreviewGuard(): void {
  if (!IS_OFFLINE_PREVIEW || typeof window === 'undefined') return;

  const win = window as unknown as { __tedevoOfflineGuardInstalled?: boolean };
  if (win.__tedevoOfflineGuardInstalled) return;
  win.__tedevoOfflineGuardInstalled = true;

  const nativeFetch = window.fetch ? window.fetch.bind(window) : globalThis.fetch.bind(globalThis);
  try {
    Object.defineProperty(window, 'fetch', {
      value: (input: RequestInfo | URL, init?: RequestInit) => {
        const rawUrl =
          typeof input === 'string'
            ? input
            : input instanceof URL
            ? input.toString()
            : input.url;

        if (isCloudOrApiUrl(rawUrl)) {
          return Promise.reject(
            new Error('Conexão na nuvem proibida no Preview (modo 100% offline).')
          );
        }
        return nativeFetch(input, init);
      },
      writable: true,
      configurable: true
    });
  } catch {
    // If window.fetch is non-configurable, rely on tedevoClient fallback
  }

  if (typeof XMLHttpRequest !== 'undefined') {
    const nativeOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null
    ) {
      const rawUrl = typeof url === 'string' ? url : url.toString();
      if (isCloudOrApiUrl(rawUrl)) {
        throw new Error('Conexão na nuvem proibida no Preview (modo 100% offline).');
      }
      return nativeOpen.call(
        this,
        method,
        url,
        async !== undefined ? async : true,
        username ?? null,
        password ?? null
      );
    };
  }

  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const nativeBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
      const rawUrl = typeof url === 'string' ? url : url.toString();
      if (isCloudOrApiUrl(rawUrl)) {
        return false;
      }
      return nativeBeacon(url, data);
    };
  }
}

export function buildOnlineApiUrl(path: string): string {
  if (IS_OFFLINE_PREVIEW) {
    throw new Error('Conexão na nuvem proibida no Preview (modo 100% offline).');
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${ONLINE_API_BASE_URL}${normalizedPath}`;
}
