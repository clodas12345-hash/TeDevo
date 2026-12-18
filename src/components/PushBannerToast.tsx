import { useState } from 'react';
import { NotificationItem } from '../types';
import { X, ArrowRight, CloudDownload } from 'lucide-react';
import { triggerApkDownload } from '../utils/apk';

const APP_LOGO = '/assets/aistudio/file_000000004a44820eaa9eab6433516e8e_3fa97a16.png';

interface PushBannerToastProps {
  banners: NotificationItem[];
  onDismiss: (id: string) => void;
  onOpenNotification: (notif: NotificationItem) => void;
}

export function PushBannerToast({
  banners,
  onDismiss,
  onOpenNotification
}: PushBannerToastProps) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadPct, setDownloadPct] = useState(0);

  if (banners.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-[calc(env(safe-area-inset-top,0px)+3.75rem)] left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-md space-y-2 pointer-events-none"
    >
      {banners.slice(0, 3).map(notif => {
        const isApk = notif.type === 'apk_update' && Boolean(notif.actionUrl);

        return (
          <div
            key={notif.id}
            className="pointer-events-auto bg-slate-900 dark:bg-slate-800 text-white rounded-2xl shadow-2xl border border-slate-700/80 p-3.5 flex items-start gap-3 animate-in fade-in slide-in-from-top-3 duration-200"
          >
            <div className="w-10 h-10 rounded-xl bg-white p-0.5 border border-slate-200/80 flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
              <img
                src={APP_LOGO}
                alt="TeDevo"
                className="w-full h-full object-contain"
              />
            </div>

            <button
              type="button"
              onClick={() => onOpenNotification(notif)}
              className="flex-1 min-w-0 text-left"
            >
              <div className="text-xs font-bold text-white leading-snug truncate">
                {notif.title}
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5 line-clamp-2 leading-snug">
                {notif.message}
              </p>
              <div className="mt-1.5 flex items-center gap-2.5 flex-wrap">
                <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                  <span>{isApk ? 'Ver detalhes' : 'Abrir notificação'}</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
                {isApk && (
                  <button
                    type="button"
                    disabled={downloadingId === notif.id}
                    onClick={async e => {
                      e.stopPropagation();
                      setDownloadingId(notif.id);
                      setDownloadPct(0);
                      try {
                        await triggerApkDownload(notif.actionUrl, pct => setDownloadPct(pct));
                      } catch {
                        onOpenNotification(notif);
                      } finally {
                        setDownloadingId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:opacity-60 text-white text-[10px] font-bold shadow-xs active:scale-95"
                  >
                    <CloudDownload className="w-3 h-3" />
                    <span>
                      {downloadingId === notif.id
                        ? downloadPct > 0
                          ? `Baixando ${downloadPct}%`
                          : 'Baixando...'
                        : 'Baixar APK Direto'}
                    </span>
                  </button>
                )}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onDismiss(notif.id)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/60 shrink-0"
              aria-label="Dispensar alerta"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
