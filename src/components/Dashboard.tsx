import { useState } from 'react';
import { User, Debt, Payment, ProfileUpdateRequest, PhoneChangeRequest, ApkUpdateInfo, OFFICIAL_APK_DRIVE_URL } from '../types';
import { toDirectApkDownloadUrl, triggerApkDownload, resolveDriveFolderFile } from '../utils/apk';
import { KpiTopic } from './TopicDetailModal';
import { UserAvatar } from './UserAvatar';
import { SyncStatusInfo, tedevoClient } from '../services/tedevoClient';
import { phonesMatch, isApkUpdateAdmin } from '../utils/phone';
import { formatBrl } from '../utils/currency';
import {
  ArrowUpRight,
  ArrowDownLeft,
  Plus,
  DollarSign,
  Clock,
  CheckCircle2,
  AlertCircle,
  Cloud,
  CloudOff,
  RefreshCw,
  ChevronRight,
  UserCheck,
  Phone,
  CloudDownload,
  Megaphone,
  Server
} from 'lucide-react';

interface DashboardProps {
  currentUser: User;
  users: User[];
  debts: Debt[];
  payments: Payment[];
  profileUpdates?: ProfileUpdateRequest[];
  phoneChangeRequests?: PhoneChangeRequest[];
  syncStatus?: SyncStatusInfo;
  isSyncing?: boolean;
  apkUpdate?: ApkUpdateInfo | null;
  sessionVerified?: boolean;
  onManualSync?: () => Promise<void> | void;
  onCheckApkUpdate?: () => Promise<ApkUpdateInfo | null>;
  onPublishApkUpdate?: (
    payload: { version: string; message: string; downloadUrl: string },
    pinForReauth?: string
  ) => Promise<{ success: boolean; apkUpdate: ApkUpdateInfo; notifiedCount: number; pushDeliveredCount: number }>;
  onOpenAddDebt: () => void;
  onOpenPayment: () => void;
  onQuickDiarista?: () => void;
  onSelectTab: (tab: string) => void;
  onOpenPermissions?: () => void;
  onOpenNotifications?: () => void;
  onOpenTopic?: (topic: KpiTopic) => void;
}

export function Dashboard({
  currentUser,
  users,
  debts,
  payments,
  profileUpdates = [],
  phoneChangeRequests = [],
  syncStatus,
  isSyncing = false,
  apkUpdate,
  sessionVerified = false,
  onManualSync,
  onCheckApkUpdate,
  onPublishApkUpdate,
  onOpenAddDebt,
  onOpenPayment,
  onSelectTab,
  onOpenNotifications,
  onOpenTopic
}: DashboardProps) {
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(syncStatus?.serverUrl || '');
  const [testingServer, setTestingServer] = useState(false);
  const [serverTestMsg, setServerTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Admin APK Broadcast state (11953292570 only)
  const isAdmin = isApkUpdateAdmin(currentUser.phone);
  const [showApkBroadcast, setShowApkBroadcast] = useState(false);
  const [apkVersion, setApkVersion] = useState(apkUpdate?.version || '1.1.0');
  const [apkMessage, setApkMessage] = useState('');
  const [apkDownloadUrl, setApkDownloadUrl] = useState(
    apkUpdate?.downloadUrl || OFFICIAL_APK_DRIVE_URL
  );
  const [apkPin, setApkPin] = useState('');
  const [publishingApk, setPublishingApk] = useState(false);
  const [checkingDriveFolder, setCheckingDriveFolder] = useState(false);
  const [apkFeedback, setApkFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Calculate totals using normalized phone matching
  const myConfirmedDebts = debts.filter(
    d => phonesMatch(d.debtorPhone, currentUser.phone) && d.status === 'confirmed' && d.amount > 0
  );
  const totalIOwe = myConfirmedDebts.reduce((acc, d) => acc + d.amount, 0);

  const othersOweMe = debts.filter(
    d =>
      phonesMatch(d.creditorPhone, currentUser.phone) &&
      d.status === 'confirmed' &&
      d.amount > 0 &&
      !phonesMatch(d.debtorPhone, currentUser.phone)
  );
  const totalOwedToMe = othersOweMe.reduce((acc, d) => acc + d.amount, 0);

  const netBalance = totalOwedToMe - totalIOwe;

  const pendingConfirmationCount = debts.filter(
    d => phonesMatch(d.debtorPhone, currentUser.phone) && d.status === 'pending_confirmation'
  ).length;

  const pendingProfileUpdatesCount = profileUpdates.filter(
    pu => phonesMatch(pu.targetPhone, currentUser.phone) && pu.status === 'pending'
  ).length;

  const pendingPhoneChangeCount = phoneChangeRequests.filter(
    pc =>
      pc.status === 'pending' &&
      pc.approvals.some(a => phonesMatch(a.phone, currentUser.phone) && a.status === 'pending')
  ).length;

  const getUserName = (phone: string) => {
    const u = users.find(user => phonesMatch(user.phone, phone));
    return u ? u.name : phone;
  };

  const recentInvolvingMe = debts
    .filter(
      d =>
        (phonesMatch(d.debtorPhone, currentUser.phone) ||
          phonesMatch(d.creditorPhone, currentUser.phone)) &&
        d.status !== 'rejected'
    )
    .slice()
    .reverse()
    .slice(0, 4);

  const recentPayments = payments.slice().reverse().slice(0, 4);

  const isCloudConnected = syncStatus?.mode === 'cloud';
  const isLocalFallback = syncStatus?.mode === 'local_fallback';

  const handleTestAndSaveServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestingServer(true);
    setServerTestMsg(null);
    try {
      const target = serverUrlInput.trim();
      const result = await tedevoClient.testCloudConnection(target || undefined);
      setServerTestMsg({ ok: result.ok, text: result.message });
      if (result.ok && onManualSync) {
        await onManualSync();
      }
    } catch (err: any) {
      setServerTestMsg({
        ok: false,
        text: err?.message || 'Não foi possível conectar neste endereço.'
      });
    } finally {
      setTestingServer(false);
    }
  };

  const handlePublishApk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onPublishApkUpdate) return;
    setPublishingApk(true);
    setApkFeedback(null);
    try {
      const res = await onPublishApkUpdate(
        {
          version: apkVersion.trim(),
          message: apkMessage.trim(),
          downloadUrl: apkDownloadUrl.trim() || OFFICIAL_APK_DRIVE_URL
        },
        !sessionVerified && apkPin.trim() ? apkPin.trim() : undefined
      );
      setApkFeedback({
        ok: true,
        text: `Notificação v${res.apkUpdate.version} enviada para ${res.notifiedCount} membro(s)!`
      });
      setApkMessage('');
      setApkPin('');
    } catch (err: any) {
      setApkFeedback({
        ok: false,
        text: err?.message || 'Erro ao publicar atualização do APK.'
      });
    } finally {
      setPublishingApk(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 max-w-7xl mx-auto px-3.5 sm:px-6 pt-2.5 sm:pt-5 pb-6">
      {/* Welcome & Quick Actions Card */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-6 border border-slate-200/80 dark:border-slate-800 shadow-sm relative overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <UserAvatar
              avatar={currentUser.avatar}
              name={currentUser.name}
              className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              textClassName="text-2xl"
            />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Olá, {currentUser.name}
                </h2>

                {isCloudConnected ? (
                  <button
                    type="button"
                    onClick={() => onManualSync?.()}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
                    title="Sincronizado em tempo real com Firebase Firestore. Toque para atualizar."
                  >
                    <Cloud className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Firebase Nuvem</span>
                    <RefreshCw className={`w-2.5 h-2.5 ml-0.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
                  </button>
                ) : isLocalFallback ? (
                  <button
                    type="button"
                    onClick={() => setShowServerConfig(prev => !prev)}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 transition-colors"
                    title="Sem conexão com o Firebase Firestore. Toque para testar."
                  >
                    <CloudOff className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                    <span>Firebase Desconectado</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    <CloudOff className="w-3 h-3" />
                    <span>Modo Local</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                {currentUser.phone}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={onOpenAddDebt}
              className="flex-1 sm:flex-initial px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs sm:text-sm shadow-sm transition-all flex items-center justify-center gap-2 active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Dívida</span>
            </button>
            <button
              type="button"
              onClick={onOpenPayment}
              className="flex-1 sm:flex-initial px-4 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-semibold rounded-xl text-xs sm:text-sm shadow-sm transition-all flex items-center justify-center gap-2 active:scale-95"
            >
              <DollarSign className="w-4 h-4" />
              <span>Registrar Pagamento</span>
            </button>
          </div>
        </div>
      </div>

      {/* Warning Banner when Firebase cannot connect */}
      {isLocalFallback && (
        <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-2xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 bg-rose-600 text-white rounded-xl flex items-center justify-center shrink-0 mt-0.5">
                <CloudOff className="w-4 h-4" />
              </div>
              <div className="text-xs space-y-1">
                <h4 className="font-bold text-rose-900 dark:text-rose-200 text-sm">
                  Sincronização com o Firebase está indisponível
                </h4>
                <p className="text-rose-800 dark:text-rose-300 leading-relaxed">
                  Verifique a conexão com a internet para que os dados sincronizem entre os celulares na nuvem Firebase.
                  {syncStatus?.lastError ? ` Detalhe: ${syncStatus.lastError}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleTestAndSaveServer}
                disabled={testingServer || isSyncing}
                className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testingServer || isSyncing ? 'animate-spin' : ''}`} />
                <span>{testingServer ? 'Testando...' : 'Reconectar Firebase'}</span>
              </button>
            </div>
          </div>

          {(showServerConfig || serverTestMsg) && (
            <div className="pt-2 border-t border-rose-200 dark:border-rose-800/70">
              <p
                className={`text-xs font-medium ${
                  serverTestMsg?.ok
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-rose-700 dark:text-rose-300'
                }`}
              >
                {serverTestMsg?.text || 'Toque em Reconectar Firebase para testar a nuvem.'}
              </p>
            </div>
          )}
        </div>
      )}

      {/* APK Cloud Update Notification Banner for Members */}
      {apkUpdate && (
        <div className="bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-indigo-600 text-white rounded-xl flex items-center justify-center shrink-0">
              <CloudDownload className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-indigo-950 dark:text-indigo-100">
                Nova versão do APK disponível (v{apkUpdate.version})
              </h4>
              <p className="text-xs text-indigo-700 dark:text-indigo-300 mt-0.5">
                {apkUpdate.message}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onCheckApkUpdate && (
              <button
                type="button"
                onClick={() => onCheckApkUpdate()}
                className="px-3 py-2 bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs font-semibold hover:bg-indigo-100/60"
              >
                Buscar na Nuvem
              </button>
            )}
            <a
              href={toDirectApkDownloadUrl(apkUpdate.downloadUrl || OFFICIAL_APK_DRIVE_URL)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                triggerApkDownload(apkUpdate.downloadUrl || OFFICIAL_APK_DRIVE_URL).catch(() => {});
              }}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
            >
              <CloudDownload className="w-3.5 h-3.5" />
              <span>Baixar APK Direto</span>
            </a>
          </div>
        </div>
      )}

      {/* Exclusive APK Broadcast Panel (11 95329-2570 only) */}
      {isAdmin && onPublishApkUpdate && (
        <div className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Megaphone className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                  Aviso Exclusivo de Atualização do APK
                </h4>
                <p className="text-[11px] text-slate-500">
                  Autorizado para o número 11 95329-2570 notificar todos os membros na nuvem.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowApkBroadcast(prev => !prev)}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shrink-0"
            >
              {showApkBroadcast ? 'Fechar' : 'Notificar Atualização'}
            </button>
          </div>

          {showApkBroadcast && (
            <form onSubmit={handlePublishApk} className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Versão do APK
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: 1.2.0"
                    value={apkVersion}
                    onChange={e => setApkVersion(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Link na Nuvem do APK (Google Drive)
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={checkingDriveFolder}
                        onClick={async () => {
                          setCheckingDriveFolder(true);
                          setApkFeedback(null);
                          try {
                            const res = await resolveDriveFolderFile(apkDownloadUrl);
                            if (res.found && res.directUrl) {
                              setApkDownloadUrl(res.directUrl);
                              setApkFeedback({
                                ok: true,
                                text: `Arquivo "${res.fileName || 'APK'}" detectado na pasta! Link direto de download aplicado automaticamente.`
                              });
                            } else {
                              setApkFeedback({
                                ok: false,
                                text:
                                  res.message ||
                                  'Nenhum arquivo APK detectado na pasta ainda. Se você já subiu o arquivo, cole o link direto de compartilhamento dele aqui.'
                              });
                            }
                          } finally {
                            setCheckingDriveFolder(false);
                          }
                        }}
                        className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                      >
                        <RefreshCw className={`w-2.5 h-2.5 ${checkingDriveFolder ? 'animate-spin' : ''}`} />
                        <span>{checkingDriveFolder ? 'Detectando...' : 'Detectar APK na Pasta'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setApkDownloadUrl(OFFICIAL_APK_DRIVE_URL)}
                        className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        Usar Pasta do Drive
                      </button>
                    </div>
                  </div>
                  <input
                    type="url"
                    required
                    placeholder={OFFICIAL_APK_DRIVE_URL}
                    value={apkDownloadUrl}
                    onChange={e => setApkDownloadUrl(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Ao salvar o link da pasta ou do arquivo, o aplicativo inicia o download direto do APK automaticamente para todos os membros.
                  </p>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Mensagem para todos os membros
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Nova atualização disponível com sincronização melhorada!"
                  value={apkMessage}
                  onChange={e => setApkMessage(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                />
              </div>
              {!sessionVerified && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Confirme seu PIN para publicar
                  </label>
                  <input
                    type="password"
                    maxLength={8}
                    placeholder="••••"
                    value={apkPin}
                    onChange={e => setApkPin(e.target.value)}
                    className="w-40 px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white tracking-widest"
                  />
                </div>
              )}
              {apkFeedback && (
                <p className={`text-xs font-medium ${apkFeedback.ok ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {apkFeedback.text}
                </p>
              )}
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={publishingApk}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold"
                >
                  {publishingApk ? 'Enviando...' : 'Publicar & Notificar Todos'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Pending Confirmation Alert if any */}
      {pendingConfirmationCount > 0 && (
        <div
          onClick={() => onSelectTab('debts')}
          className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 flex items-center justify-between cursor-pointer hover:bg-amber-100/60 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-amber-500 text-white rounded-xl flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5 animate-bounce" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                Você tem {pendingConfirmationCount} {pendingConfirmationCount === 1 ? 'dívida pendente' : 'dívidas pendentes'} de confirmação!
              </h4>
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Alguém registrou uma conta em seu nome. Clique para revisar e confirmar.
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-200/60 dark:bg-amber-900/60 px-3 py-1.5 rounded-xl">
            Revisar &rarr;
          </span>
        </div>
      )}

      {/* Pending Profile Update Request Banner */}
      {pendingProfileUpdatesCount > 0 && onOpenNotifications && (
        <div
          onClick={onOpenNotifications}
          className="bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 rounded-2xl p-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-teal-100/60 dark:hover:bg-teal-900/40 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-teal-600 text-white rounded-xl flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-teal-900 dark:text-teal-200">
                {pendingProfileUpdatesCount === 1
                  ? 'Alguém enviou dados para atualizar seu cadastro'
                  : `${pendingProfileUpdatesCount} sugestões enviadas para seu cadastro`}
              </h4>
              <p className="text-xs text-teal-700 dark:text-teal-400">
                Apenas você pode alterar seus dados. Toque para revisar e aplicar ou recusar.
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-200/60 dark:bg-teal-900/60 px-3 py-1.5 rounded-xl shrink-0">
            Revisar &rarr;
          </span>
        </div>
      )}

      {/* Pending Phone Change Request Banner */}
      {pendingPhoneChangeCount > 0 && onOpenNotifications && (
        <div
          onClick={onOpenNotifications}
          className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-2xl p-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-blue-100/60 dark:hover:bg-blue-900/40 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-600 text-white rounded-xl flex items-center justify-center shrink-0">
              <Phone className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-blue-900 dark:text-blue-200">
                {pendingPhoneChangeCount === 1
                  ? 'Solicitação de troca de número aguardando seu aceite'
                  : `${pendingPhoneChangeCount} trocas de número aguardando seu aceite`}
              </h4>
              <p className="text-xs text-blue-700 dark:text-blue-400">
                Aceite a alteração para atualizar automaticamente as contas vinculadas entre vocês.
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold text-blue-800 dark:text-blue-300 bg-blue-200/60 dark:bg-blue-900/60 px-3 py-1.5 rounded-xl shrink-0">
            Responder &rarr;
          </span>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Total Owed By Me - Red outline */}
        <button
          type="button"
          onClick={() => onOpenTopic?.('owe')}
          className="text-left w-full bg-white dark:bg-slate-900 rounded-2xl p-6 border-2 border-red-500 shadow-md shadow-red-500/10 hover:shadow-lg hover:bg-red-50/15 dark:hover:bg-red-950/15 transition-all cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 relative overflow-hidden flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-bold text-red-600 dark:text-red-400 uppercase tracking-wider flex items-center gap-1.5">
                <span>🔴</span>
                <span>Você Deve</span>
              </span>
              <div className="w-10 h-10 bg-red-100 dark:bg-red-950/60 text-red-600 rounded-xl flex items-center justify-center">
                <ArrowUpRight className="w-5 h-5" />
              </div>
            </div>
            <div className="text-3xl font-black text-red-600 dark:text-red-400 tabular-nums">
              R$ {formatBrl(totalIOwe)}
            </div>
            <p className="text-xs text-slate-500 mt-2">
              {myConfirmedDebts.length} {myConfirmedDebts.length === 1 ? 'conta ativa' : 'contas ativas'} pendentes de acerto
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-red-600 dark:text-red-400">
            <span>Ver valores e membros</span>
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>

        {/* Total Owed To Me - Green outline */}
        <button
          type="button"
          onClick={() => onOpenTopic?.('receive')}
          className="text-left w-full bg-white dark:bg-slate-900 rounded-2xl p-6 border-2 border-emerald-500 shadow-md shadow-emerald-500/10 hover:shadow-lg hover:bg-emerald-50/15 dark:hover:bg-emerald-950/15 transition-all cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 relative overflow-hidden flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                <span>🟢</span>
                <span>Te Devem</span>
              </span>
              <div className="w-10 h-10 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 rounded-xl flex items-center justify-center">
                <ArrowDownLeft className="w-5 h-5" />
              </div>
            </div>
            <div className="text-3xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
              R$ {formatBrl(totalOwedToMe)}
            </div>
            <p className="text-xs text-slate-500 mt-2">
              {othersOweMe.length} {othersOweMe.length === 1 ? 'pessoa te deve' : 'pessoas te devem'}
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <span>Ver valores e membros</span>
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>

        {/* Net Balance - Blue outline */}
        <button
          type="button"
          onClick={() => onOpenTopic?.('balance')}
          className="text-left w-full bg-white dark:bg-slate-900 rounded-2xl p-6 border-2 border-blue-500 shadow-md shadow-blue-500/10 hover:shadow-lg hover:bg-blue-50/15 dark:hover:bg-blue-950/15 transition-all cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 relative overflow-hidden flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider flex items-center gap-1.5">
                <span>🔵</span>
                <span>Saldo Líquido Familiar</span>
              </span>
              <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
                <DollarSign className="w-5 h-5" />
              </div>
            </div>
            <div className="text-3xl font-black tabular-nums text-blue-600 dark:text-blue-400">
              {netBalance >= 0 ? `+ R$ ${formatBrl(netBalance)}` : `- R$ ${formatBrl(Math.abs(netBalance))}`}
            </div>
            <p className="text-xs text-slate-500 mt-2">
              {netBalance >= 0 ? 'Você tem saldo positivo geral' : 'Você está devendo no total geral'}
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-blue-600 dark:text-blue-400">
            <span>Ver valores e membros</span>
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>
      </div>

      {/* Recent Debts & Activities Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Active Debts Involving Me */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-emerald-500" />
              <span>Dívidas Recentes Envolvendo Você</span>
            </h3>
            <button
              onClick={() => onSelectTab('debts')}
              className="text-xs font-semibold text-emerald-600 hover:underline"
            >
              Ver todas &rarr;
            </button>
          </div>

          <div className="space-y-3">
            {recentInvolvingMe.map(debt => {
              const isIOwe = phonesMatch(debt.debtorPhone, currentUser.phone);
              const otherPhone = isIOwe ? debt.creditorPhone : debt.debtorPhone;
              const otherName = getUserName(otherPhone);

              return (
                <div
                  key={debt.id}
                  className={`p-3.5 rounded-xl border-2 flex items-center justify-between gap-3 transition-all ${
                    isIOwe
                      ? 'border-red-500 bg-red-50/25 dark:bg-red-950/20 shadow-xs'
                      : 'border-emerald-500 bg-emerald-50/25 dark:bg-emerald-950/20 shadow-xs'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isIOwe
                          ? 'bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400'
                          : 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400'
                      }`}
                    >
                      {isIOwe ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownLeft className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {debt.description}
                        </span>
                        {debt.installmentNumber && debt.totalInstallments && (
                          <span className="px-1.5 py-0.2 text-[9px] font-bold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 rounded border border-indigo-200 dark:border-indigo-800">
                            {debt.installmentNumber}/{debt.totalInstallments}
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.2 text-[10px] font-bold rounded ${
                            isIOwe ? 'bg-red-500 text-white' : 'bg-emerald-600 text-white'
                          }`}
                        >
                          {isIOwe ? '🔴 Devo' : '🟢 Receber'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {isIOwe ? `Você deve para ${otherName}` : `${otherName} te deve`} · {debt.date}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`text-sm font-black tabular-nums ${
                        isIOwe ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      R$ {formatBrl(debt.amount)}
                    </div>
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-medium ${
                        debt.status === 'confirmed'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : debt.status === 'pending_confirmation'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {debt.status === 'confirmed'
                        ? 'Confirmada'
                        : debt.status === 'pending_confirmation'
                          ? 'Pendente'
                          : 'Quitada'}
                    </span>
                  </div>
                </div>
              );
            })}

            {recentInvolvingMe.length === 0 && (
              <div className="text-center py-8 text-slate-400 text-xs">
                Nenhuma dívida registrada ainda. Adicione a primeira!
              </div>
            )}
          </div>
        </div>

        {/* Recent Payments Feed */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-500" />
              <span>Últimos Pagamentos Realizados</span>
            </h3>
            <span className="text-xs text-slate-400">Abatimentos e Quitações</span>
          </div>

          <div className="space-y-3">
            {recentPayments.map(pay => {
              const payerName = getUserName(pay.payerPhone);
              const receiverName = getUserName(pay.receiverPhone);
              const isMyPayment = phonesMatch(pay.payerPhone, currentUser.phone);
              const isMyReceipt = phonesMatch(pay.receiverPhone, currentUser.phone);

              return (
                <div
                  key={pay.id}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 bg-teal-100 dark:bg-teal-950/60 text-teal-600 rounded-xl flex items-center justify-center shrink-0">
                      💸
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {pay.note}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {payerName} pagou para {receiverName} · {pay.date}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-teal-600 dark:text-teal-400 tabular-nums">
                      R$ {formatBrl(pay.amount)}
                    </div>
                    <span className="text-[10px] text-slate-400">
                      {isMyPayment ? 'Você pagou' : isMyReceipt ? 'Você recebeu' : 'Registrado'}
                    </span>
                  </div>
                </div>
              );
            })}

            {recentPayments.length === 0 && (
              <div className="text-center py-8 text-slate-400 text-xs">
                Nenhum pagamento registrado ainda.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
