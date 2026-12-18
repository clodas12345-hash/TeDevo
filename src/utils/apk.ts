import { OFFICIAL_APK_DRIVE_URL, OFFICIAL_APK_FILE_ID } from '../types';
import { openExternalSystemUrl } from '../services/nativeNotifications';
import { IS_NATIVE_APK } from '../services/appRuntime';
import { tedevoClient } from '../services/tedevoClient';
import { registerPlugin } from '@capacitor/core';

interface TeDevoPluginExtension {
  downloadApkDirect(options: { url?: string; fileId?: string }): Promise<{ success: boolean; downloadUrl?: string }>;
  beginApkSave(options: { fileName: string }): Promise<{ ok: boolean }>;
  appendApkSaveChunk(options: { base64: string }): Promise<{ ok: boolean }>;
  finishApkSave(options: { fileName: string }): Promise<{ ok: boolean; savedPath?: string }>;
}

const TeDevoPluginExt = IS_NATIVE_APK ? registerPlugin<TeDevoPluginExtension>('TeDevoNotify') : null;

function uint8ToBase64(bytes: Uint8Array): string {
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function extractGoogleDriveFileId(url?: string | null): string | null {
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

export function toDirectApkDownloadUrl(url?: string | null): string {
  const target = (url || '').trim();
  if (!target) {
    return `https://drive.google.com/uc?export=download&confirm=t&id=${OFFICIAL_APK_FILE_ID}`;
  }

  if (target.includes('/uc?') && target.includes('export=download')) {
    return target.includes('confirm=t') ? target : `${target}&confirm=t`;
  }

  const fileId = extractGoogleDriveFileId(target);
  if (fileId) {
    return `https://drive.google.com/uc?export=download&confirm=t&id=${fileId}`;
  }

  const folderId = extractGoogleDriveFolderId(target);
  if (folderId || target.includes('drive.google.com')) {
    return `https://drive.google.com/uc?export=download&confirm=t&id=${OFFICIAL_APK_FILE_ID}`;
  }

  return target;
}

/**
 * Downloads the active cloud APK (Firestore chunked binary or external HTTPS link)
 * and triggers an immediate file download on Web/Chrome or saves+installs on Android APK.
 */
export async function triggerApkDownload(
  url?: string | null,
  onProgress?: (progressPercent: number) => void
): Promise<{ fileName: string; method: 'cloud_blob' | 'native_saved' | 'external_url' }> {
  const target = (url || '').trim();
  const isFirestoreCloudApk = !target || target.includes('/apk-cloud/');

  if (isFirestoreCloudApk) {
    const pkg = await tedevoClient.downloadCloudApk(target || null, onProgress);

    if (IS_NATIVE_APK && TeDevoPluginExt) {
      try {
        await TeDevoPluginExt.beginApkSave({ fileName: pkg.fileName });
        for (let i = 0; i < pkg.chunks.length; i++) {
          const b64 = pkg.base64Chunks?.[i] || uint8ToBase64(pkg.chunks[i]);
          await TeDevoPluginExt.appendApkSaveChunk({
            base64: b64
          });
        }
        await TeDevoPluginExt.finishApkSave({ fileName: pkg.fileName });
        return { fileName: pkg.fileName, method: 'native_saved' };
      } catch {
        // Older APK version without native chunk saver — fallback to WebView/blob anchor below
      }
    }

    const blob = new Blob(pkg.chunks as BlobPart[], {
      type: 'application/vnd.android.package-archive'
    });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = pkg.fileName || 'TeDevo.apk';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try {
        document.body.removeChild(a);
      } catch {
        // Ignore
      }
      URL.revokeObjectURL(blobUrl);
    }, 60000);

    return { fileName: pkg.fileName, method: 'cloud_blob' };
  }

  const directUrl = toDirectApkDownloadUrl(target);
  const isDrive =
    directUrl.includes('drive.google.com') || directUrl.includes('drive.usercontent.google.com');

  if (IS_NATIVE_APK && TeDevoPluginExt) {
    try {
      await TeDevoPluginExt.downloadApkDirect({
        url: directUrl,
        fileId: isDrive ? OFFICIAL_APK_FILE_ID : ''
      });
      return { fileName: 'TeDevo.apk', method: 'native_saved' };
    } catch {
      // Fallback
    }
  }

  await openExternalSystemUrl(directUrl);
  return { fileName: 'TeDevo.apk', method: 'external_url' };
}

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
