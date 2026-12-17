import { OFFICIAL_APK_DRIVE_URL, OFFICIAL_APK_FILE_ID } from '../types';
import { openExternalSystemUrl } from '../services/nativeNotifications';
import { IS_NATIVE_APK } from '../services/appRuntime';
import { registerPlugin } from '@capacitor/core';

interface TeDevoPluginExtension {
  downloadApkDirect(options: { url?: string; fileId?: string }): Promise<{ success: boolean; downloadUrl?: string }>;
}

const TeDevoPluginExt = IS_NATIVE_APK ? registerPlugin<TeDevoPluginExtension>('TeDevoNotify') : null;

export function extractGoogleDriveFileId(url?: string | null): string | null {
  if (!url) return null;
  const clean = url.trim();

  // 1. /file/d/FILE_ID
  const fileMatch = clean.match(/\/file\/d\/([a-zA-Z0-9_-]{20,})/);
  if (fileMatch) return fileMatch[1];

  // 2. id=FILE_ID (excluding /folders/)
  if (!clean.includes('/folders/')) {
    const idMatch = clean.match(/[?&]id=([a-zA-Z0-9_-]{20,})/);
    if (idMatch) return idMatch[1];
  }

  // 3. /open?id=FILE_ID
  const openMatch = clean.match(/\/open\?[^#]*\bid=([a-zA-Z0-9_-]{20,})/);
  if (openMatch) return openMatch[1];

  // 4. /uc?id=FILE_ID
  const ucMatch = clean.match(/\/uc\?[^#]*\bid=([a-zA-Z0-9_-]{20,})/);
  if (ucMatch) return ucMatch[1];

  return null;
}

export function extractGoogleDriveFolderId(url?: string | null): string | null {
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

/**
 * Returns a direct download URL that automatically downloads the APK file.
 * NEVER returns relative paths (like /api/...) to prevent Capacitor WebView navigation/crashes!
 */
export function toDirectApkDownloadUrl(url?: string | null): string {
  const target = (url || '').trim();
  if (!target) {
    return `https://drive.google.com/uc?export=download&confirm=t&id=${OFFICIAL_APK_FILE_ID}`;
  }

  // 1. If it's already a direct Google Drive export download link:
  if (target.includes('/uc?') && target.includes('export=download')) {
    return target.includes('confirm=t') ? target : `${target}&confirm=t`;
  }

  // 2. If it's a specific file inside Google Drive, convert to direct download URL:
  const fileId = extractGoogleDriveFileId(target);
  if (fileId) {
    return `https://drive.google.com/uc?export=download&confirm=t&id=${fileId}`;
  }

  // 3. If it's a Google Drive folder link, fallback to the official APK file ID inside it:
  const folderId = extractGoogleDriveFolderId(target);
  if (folderId || target.includes('drive.google.com')) {
    return `https://drive.google.com/uc?export=download&confirm=t&id=${OFFICIAL_APK_FILE_ID}`;
  }

  // 4. Direct Firebase Storage or external HTTPS URL — return unchanged!
  return target;
}

/**
 * Dispatches an automatic APK file download in the browser or Android system.
 * Uses native downloadApkDirect Plugin in APK so DownloadManager handles background download with zero WebView flash.
 */
export async function triggerApkDownload(url?: string | null): Promise<void> {
  const target = (url || '').trim() || OFFICIAL_APK_DRIVE_URL;
  const directUrl = toDirectApkDownloadUrl(target);
  const isDrive =
    directUrl.includes('drive.google.com') || directUrl.includes('drive.usercontent.google.com');

  if (IS_NATIVE_APK && TeDevoPluginExt) {
    try {
      await TeDevoPluginExt.downloadApkDirect({
        url: directUrl,
        fileId: isDrive ? OFFICIAL_APK_FILE_ID : ''
      });
      return;
    } catch {
      // Fallback
    }
  }

  await openExternalSystemUrl(directUrl);
}

/**
 * Queries the backend resolver to find if an .apk file exists in the Drive folder
 */
export async function resolveDriveFolderFile(
  folderUrlOrId?: string | null
): Promise<{ found: boolean; fileId?: string; fileName?: string; directUrl?: string; message?: string }> {
  const target = (folderUrlOrId || '').trim() || OFFICIAL_APK_DRIVE_URL;
  const fileId = extractGoogleDriveFileId(target);
  if (fileId) {
    return {
      found: true,
      fileId,
      directUrl: `https://drive.google.com/uc?export=download&confirm=t&id=${fileId}`
    };
  }

  try {
    const res = await fetch(`/api/apk/resolve-drive?url=${encodeURIComponent(target)}`);
    if (res.ok) {
      return await res.json();
    }
  } catch {
    // Offline or mobile
  }

  return {
    found: false,
    message: 'Nenhum arquivo APK detectado na pasta ainda.'
  };
}

