import React, { useEffect } from 'react';
import { CloudUpload, CheckCircle2, AlertCircle, Minimize2, Maximize2, X, Loader2 } from 'lucide-react';

interface BackgroundUploadWidgetProps {
  isUploading: boolean;
  status: 'idle' | 'uploading' | 'success' | 'error';
  progress: number;
  fileName: string | null;
  message: string | null;
  minimized: boolean;
  onToggleMinimize: () => void;
  onClose: () => void;
}

export const BackgroundUploadWidget: React.FC<BackgroundUploadWidgetProps> = ({
  isUploading,
  status,
  progress,
  fileName,
  message,
  minimized,
  onToggleMinimize,
  onClose
}) => {
  // Auto-close after 8 seconds on success
  useEffect(() => {
    if (status === 'success') {
      const timer = setTimeout(() => {
        onClose();
      }, 8000);
      return () => clearTimeout(timer);
    }
  }, [status, onClose]);

  if (status === 'idle') return null;

  const cleanFileName = fileName || 'TeDevo.apk';
  const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));

  if (minimized) {
    return (
      <aside
        aria-label="Progresso de upload em segundo plano minimizado"
        onClick={onToggleMinimize}
        className="fixed top-[calc(4.5rem+env(safe-area-inset-top,0px))] right-3 sm:top-20 sm:right-4 z-[70] flex items-center gap-2.5 px-3.5 py-2 rounded-full shadow-2xl cursor-pointer transition-all duration-200 transform hover:scale-105 active:scale-95 bg-slate-900/95 text-white border border-blue-500/40 backdrop-blur-md"
      >
        {status === 'uploading' && (
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-500"></span>
            </span>
            <CloudUpload className="w-4 h-4 text-blue-400 animate-pulse" />
            <span className="text-xs font-semibold text-slate-100">
              APK: <strong className="text-blue-400">{clampedProgress}%</strong>
            </span>
          </div>
        )}

        {status === 'success' && (
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-semibold text-emerald-300">APK Enviado (100%)</span>
          </div>
        )}

        {status === 'error' && (
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400" />
            <span className="text-xs font-semibold text-rose-300">Falha no Upload</span>
          </div>
        )}

        <Maximize2 className="w-3.5 h-3.5 text-slate-400 hover:text-white transition ml-1" />
      </aside>
    );
  }

  return (
    <aside
      aria-label="Painel de upload de APK em segundo plano"
      className="fixed top-[calc(4.5rem+env(safe-area-inset-top,0px))] right-3 left-3 sm:left-auto sm:top-20 sm:right-4 sm:w-96 z-[70] rounded-2xl shadow-2xl transition-all duration-300 border bg-slate-900/95 backdrop-blur-xl border-slate-700/80 text-white p-4"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
              status === 'success'
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                : status === 'error'
                ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                : 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
            }`}
          >
            {status === 'uploading' && <CloudUpload className="w-4 h-4 animate-pulse" />}
            {status === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
            {status === 'error' && <AlertCircle className="w-4 h-4 text-rose-400" />}
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <span>Upload em 2º Plano</span>
              {status === 'uploading' && (
                <span className="inline-flex items-center px-1.5 py-0.2 text-[10px] font-semibold bg-blue-500/20 text-blue-300 rounded border border-blue-500/30">
                  Ao Vivo
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-400 truncate font-medium">{cleanFileName}</p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleMinimize}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            title="Minimizar pop-up"
          >
            <Minimize2 className="w-4 h-4" />
          </button>
          {status !== 'uploading' && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
              title="Fechar"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar & Status */}
      <div className="pt-3 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-300 font-medium">
            {status === 'uploading' && (
              <span className="flex items-center gap-1.5 text-blue-300">
                <Loader2 className="w-3 h-3 animate-spin text-blue-400" />
                {message || 'Enviando partes para a nuvem...'}
              </span>
            )}
            {status === 'success' && (
              <span className="text-emerald-300 font-semibold flex items-center gap-1">
                Concluído com sucesso!
              </span>
            )}
            {status === 'error' && (
              <span className="text-rose-400 font-medium truncate max-w-[220px]">
                {message || 'Erro no envio.'}
              </span>
            )}
          </span>
          <span
            className={`font-bold tabular-nums text-sm ${
              status === 'success'
                ? 'text-emerald-400'
                : status === 'error'
                ? 'text-rose-400'
                : 'text-blue-400'
            }`}
          >
            {clampedProgress}%
          </span>
        </div>

        {/* Progress track */}
        <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden border border-slate-700/50">
          <div
            className={`h-full transition-all duration-300 ease-out rounded-full ${
              status === 'success'
                ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                : status === 'error'
                ? 'bg-rose-500'
                : 'bg-gradient-to-r from-blue-500 via-indigo-500 to-cyan-400'
            }`}
            style={{ width: `${clampedProgress}%` }}
          />
        </div>

        {/* Subtitle helper */}
        <p className="text-[11px] text-slate-400 leading-tight">
          {status === 'uploading' &&
            'Você pode fechar telas e navegar livremente pelo TeDevo. O envio continua em segundo plano.'}
          {status === 'success' &&
            'O APK foi gravado e publicado na nuvem. Todos os membros já podem baixar a nova versão.'}
          {status === 'error' &&
            'Verifique sua conexão e tente enviar novamente quando desejar.'}
        </p>

        {status !== 'uploading' && (
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="text-xs px-3 py-1 rounded-lg font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
            >
              Fechar aviso
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
