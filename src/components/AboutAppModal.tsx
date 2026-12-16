import { useState } from 'react';
import { ApkUpdateInfo, OFFICIAL_APK_DRIVE_URL } from '../types';
import { toDirectApkDownloadUrl, triggerApkDownload } from '../utils/apk';
import { X, ShieldCheck, BellRing, QrCode, Users, CloudDownload, RefreshCw } from 'lucide-react';

interface AboutAppModalProps {
  apkUpdate?: ApkUpdateInfo | null;
  onCheckApkUpdate?: () => Promise<ApkUpdateInfo | null>;
  onClose: () => void;
}

const APP_LOGO = '/assets/aistudio/file_000000004a44820eaa9eab6433516e8e_3fa97a16.png';

export function AboutAppModal({ apkUpdate, onCheckApkUpdate, onClose }: AboutAppModalProps) {
  const [expandedLogo, setExpandedLogo] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [checkFeedback, setCheckFeedback] = useState<string | null>(null);

  const handleCheckUpdate = async () => {
    if (!onCheckApkUpdate) return;
    setCheckingUpdate(true);
    setCheckFeedback(null);
    try {
      const latest = await onCheckApkUpdate();
      if (latest) {
        setCheckFeedback(`Versão v${latest.version} disponível na nuvem para download.`);
      } else {
        setCheckFeedback('Nenhuma nova versão do APK foi publicada na nuvem até o momento.');
      }
    } catch (err: any) {
      setCheckFeedback(err?.message || 'Não foi possível verificar atualizações na nuvem.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm"
        onClick={onClose}
      >
        <div
          className="w-full max-w-md max-h-[90dvh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden relative"
          onClick={e => e.stopPropagation()}
        >
          <div className="h-2 bg-gradient-to-r from-blue-600 via-emerald-500 to-teal-500 shrink-0" />

          {/* Pinned Header */}
          <div className="px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0 bg-white dark:bg-slate-900">
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={() => setExpandedLogo(true)}
                className="w-14 h-14 rounded-2xl bg-white p-1 border border-slate-200 dark:border-slate-700 shadow-sm shrink-0 overflow-hidden cursor-zoom-in hover:scale-105 hover:border-blue-400 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                title="Clique para ampliar a logo em tamanho real"
                aria-label="Ampliar logo do TeDevo"
              >
                <img
                  src={APP_LOGO}
                  alt="Logo TeDevo"
                  className="w-full h-full object-contain"
                />
              </button>
              <div>
                <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-tight">
                  TeDevo
                </h3>
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400 mt-0.5">
                  Controle de dívidas e contas entre família e amigos
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              O <strong>TeDevo</strong> serve para organizar empréstimos, contas divididas, parcelamentos e compromissos recorrentes direto pelo número de telefone, sem planilhas ou cobranças constrangedoras.
            </p>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <Users className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <div className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">Saldo Líquido Familiar:</strong> acompanhe em tempo real quanto você deve, quanto tem para receber e o saldo final com cada pessoa.
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <QrCode className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">Pagamentos e Pix Fácil:</strong> registre pagamentos parciais ou totais, crie cobranças parceladas e copie a chave Pix de qualquer membro.
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <BellRing className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">Lembretes Push Automáticos:</strong> configure avisos periódicos para lembrar devedores com pendências.
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                <div className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">Cadastro Protegido por PIN:</strong> somente o próprio membro edita seus dados, e trocas de telefone exigem confirmação dos envolvidos nas contas.
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-indigo-900 dark:text-indigo-200">
                  <CloudDownload className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Atualização do APK na Nuvem</span>
                </div>
                {onCheckApkUpdate && (
                  <button
                    type="button"
                    disabled={checkingUpdate}
                    onClick={handleCheckUpdate}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 font-semibold inline-flex items-center gap-1 hover:bg-indigo-100/60"
                  >
                    <RefreshCw className={`w-3 h-3 ${checkingUpdate ? 'animate-spin' : ''}`} />
                    <span>{checkingUpdate ? 'Buscando...' : 'Buscar na Nuvem'}</span>
                  </button>
                )}
              </div>

              {apkUpdate ? (
                <div className="space-y-2">
                  <div className="text-slate-700 dark:text-slate-300">
                    <strong className="text-indigo-800 dark:text-indigo-200">v{apkUpdate.version}</strong> · {apkUpdate.message}
                  </div>
                  <a
                    href={toDirectApkDownloadUrl(apkUpdate.downloadUrl || OFFICIAL_APK_DRIVE_URL)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      triggerApkDownload(apkUpdate.downloadUrl || OFFICIAL_APK_DRIVE_URL).catch(() => {});
                    }}
                    className="w-full min-h-[38px] px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
                  >
                    <CloudDownload className="w-4 h-4" />
                    <span>Baixar APK v{apkUpdate.version} (Download Automático)</span>
                  </a>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    {checkFeedback || 'Baixe automaticamente a versão oficial do APK diretamente pelo Google Drive.'}
                  </p>
                  <a
                    href={toDirectApkDownloadUrl(OFFICIAL_APK_DRIVE_URL)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      triggerApkDownload(OFFICIAL_APK_DRIVE_URL).catch(() => {});
                    }}
                    className="w-full min-h-[38px] px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
                  >
                    <CloudDownload className="w-4 h-4" />
                    <span>Baixar APK Direto do Drive</span>
                  </a>
                </div>
              )}

              {apkUpdate && checkFeedback && (
                <p className="text-[11px] text-indigo-700 dark:text-indigo-300 font-medium">
                  {checkFeedback}
                </p>
              )}
            </div>
          </div>

          {/* Pinned Footer */}
          <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900">
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] py-2.5 bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs sm:text-sm transition-colors flex items-center justify-center gap-2"
            >
              <span>Entendi / Fechar</span>
            </button>
          </div>
        </div>
      </div>

      {/* Full-size logo viewer */}
      {expandedLogo && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md cursor-zoom-out"
          onClick={() => setExpandedLogo(false)}
        >
          <button
            type="button"
            onClick={() => setExpandedLogo(false)}
            aria-label="Fechar visualização da logo"
            className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-6 h-6" />
          </button>

          <div
            className="bg-white rounded-3xl p-4 sm:p-6 shadow-2xl max-w-[92vw] max-h-[85vh] flex items-center justify-center"
            onClick={e => e.stopPropagation()}
          >
            <img
              src={APP_LOGO}
              alt="Logo TeDevo em tamanho real"
              className="max-w-full max-h-[75vh] w-auto h-auto object-contain"
            />
          </div>
        </div>
      )}
    </>
  );
}
