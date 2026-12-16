import { NotificationItem } from '../types';
import { BellRing, X, ArrowRight, CloudDownload } from 'lucide-react';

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
  if (banners.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-[calc(env(safe-area-inset-top,0px)+3.75rem)] left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-md space-y-2 pointer-events-none"
    >
      {banners.slice(0, 3).map(notif => {
        const isApk = notif.type === 'apk_update';
        const isReminder = notif.type === 'payment_reminder';

        return (
          <div
            key={notif.id}
            className="pointer-events-auto bg-slate-900 dark:bg-slate-800 text-white rounded-2xl shadow-2xl border border-slate-700/80 p-3.5 flex items-start gap-3 animate-in fade-in slide-in-from-top-3 duration-200"
          >
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                isApk
                  ? 'bg-indigo-500/25 text-indigo-300'
                  : isReminder
                    ? 'bg-amber-500/25 text-amber-300'
                    : 'bg-emerald-500/25 text-emerald-300'
              }`}
            >
              {isApk ? <CloudDownload className="w-4.5 h-4.5" /> : <BellRing className="w-4.5 h-4.5" />}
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
              <div className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                <span>{isApk ? 'Ver atualização' : 'Abrir notificação'}</span>
                <ArrowRight className="w-3 h-3" />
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
