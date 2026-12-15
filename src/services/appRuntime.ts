import { Capacitor } from '@capacitor/core';

export const IS_NATIVE_APK = Capacitor.isNativePlatform();
export const USE_FIREBASE_CLOUD = true;
export const IS_OFFLINE_PREVIEW = false;

export const DEFAULT_ONLINE_API_BASE_URL = 'Firebase Firestore';

export function getOnlineApiBaseUrl(): string {
  return DEFAULT_ONLINE_API_BASE_URL;
}

export function setCustomOnlineApiBaseUrl(_rawUrl: string | null): string {
  return DEFAULT_ONLINE_API_BASE_URL;
}

export const ONLINE_API_BASE_URL = DEFAULT_ONLINE_API_BASE_URL;

export function enforceOfflinePreviewGuard(): void {
  // Firebase Firestore cloud sync runs in both Web Preview and Android APK.
}

export function buildOnlineApiUrl(path: string, _baseUrlOverride?: string): string {
  return path.startsWith('/') ? path : `/${path}`;
}
