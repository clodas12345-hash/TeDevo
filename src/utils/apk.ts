import { OFFICIAL_APK_DRIVE_URL } from '../types';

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
 * Returns a direct download URL that automatically downloads the APK file
 * without requiring the user to navigate the Google Drive folder UI.
 */
export function toDirectApkDownloadUrl(url?: string | null): string {
  const target = (url || '').trim() || OFFICIAL_APK_DRIVE_URL;

  // 1. If it's already a direct Google Drive export download link:
  if (target.includes('/uc?') && target.includes('export=download')) {
    return target.includes('confirm=t') ? target : `${target}&confirm=t`;
  }

  // 2. If it's a specific file inside Google Drive, convert to direct download URL:
  const fileId = extractGoogleDriveFileId(target);
  if (fileId) {
    return `https://drive.google.com/uc?export=download&confirm=t&id=${fileId}`;
  }

  // 3. If it's a Google Drive folder or relative/api link, route to our backend auto-downloader
  const folderId = extractGoogleDriveFolderId(target);
  if (folderId) {
    return `/api/apk/download?url=${encodeURIComponent(target)}`;
  }

  // 4. If it's already a direct .apk file link on another server:
  if (/^https?:\/\/.*\.apk(\?.*)?$/i.test(target)) {
    return target;
  }

  // Fallback to backend resolver endpoint
  return `/api/apk/download?url=${encodeURIComponent(target)}`;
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
    // offline or local preview
  }

  return {
    found: false,
    message: 'Não foi possível verificar a pasta no momento.'
  };
}

/**
 * Dispatches an automatic APK file download in the browser or APK.
 */
export async function triggerApkDownload(url?: string | null): Promise<void> {
  const directUrl = toDirectApkDownloadUrl(url);

  // If the direct URL is ready (i.e. Direct Google Drive UC link)
  if (directUrl.startsWith('https://drive.google.com/uc?') || directUrl.endsWith('.apk')) {
    const a = document.createElement('a');
    a.href = directUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.download = 'TeDevo.apk';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
    }, 1500);
    return;
  }

  // Otherwise, try resolving folder file or open the server redirect
  try {
    const resolved = await resolveDriveFolderFile(url);
    if (resolved.found && resolved.directUrl) {
      const a = document.createElement('a');
      a.href = resolved.directUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.download = resolved.fileName || 'TeDevo.apk';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
      }, 1500);
      return;
    }
  } catch {
    // fallback below
  }

  // Fallback: navigate directly to `/api/apk/download`
  window.open(directUrl, '_blank', 'noopener,noreferrer');
}
