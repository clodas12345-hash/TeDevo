import { useState } from 'react';
import { User, NotificationItem, ProfileUpdateRequest, PhoneChangeRequest, ApkUpdateInfo } from '../types';
import { triggerApkDownload } from '../utils/apk';
import { UserAvatar } from './UserAvatar';
import { phonesMatch, isApkUpdateAdmin } from '../utils/phone';
import { X, CheckCircle2, ArrowRight, Check, UserCheck, Phone, CloudDownload, Trash2, KeyRound } from 'lucide-react';

const APP_LOGO = '/assets/aistudio/file_000000004a44820eaa9eab6433516e8e_3fa97a16.png';

interface NotificationsModalProps {
  currentUser: User;
  users: User[];
  notifications: NotificationItem[];
  profileUpdates?: ProfileUpdateRequest[];
  phoneChangeRequests?: PhoneChangeRequest[];
  sessionVerified?: boolean;
  apkUpdate?: ApkUpdateInfo | null;
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onDeleteNotification?: (id: string) => Promise<void> | void;
  onDeleteAllNotifications?: () => Promise<void> | void;
  onGoToDebts: () => void;
  onRespondProfileUpdate?: (
    id: string,
    action: 'accept' | 'reject',
    pinForReauth?: string
  ) => Promise<void>;
  onRespondPhoneChange?: (
    id: string,
    action: 'accept' | 'reject',
    pinForReauth?: string
  ) => Promise<void>;
  onApprovePinReset?: (
    targetPhone: string,
    notificationId: string
  ) => Promise<{ success: boolean; memberName: string }>;
}

export function NotificationsModal({
  currentUser,
  users,
  notifications,
  profileUpdates = [],
  phoneChangeRequests = [],
  sessionVerified = false,
  apkUpdate,
  onClose,
  onMarkRead,
  onDeleteNotification,
  onDeleteAllNotifications,
  onGoToDebts,
  onRespondProfileUpdate,
  onRespondPhoneChange,
  onApprovePinReset
}: NotificationsModalProps) {
  const myNotifs = notifications.filter(n => phonesMatch(n.recipientPhone, currentUser.phone));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingAll, setDeletingAll] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [reauthRequestId, setReauthRequestId] = useState<string | null>(null);
  const [reauthAction, setReauthAction] = useState<'accept' | 'reject'>('accept');
  const [reauthPin, setReauthPin] = useState('');
  const [actionError, setActionError] = useState('');
  const [approvedPinIds, setApprovedPinIds] = useState<Record<string, string>>({});
  const [downloadingNotifId, setDownloadingNotifId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);

  const handleDeleteOne = async (id: string) => {
    if (!onDeleteNotification) return;
    setDeletingId(id);
    setActionError('');
    try {
      await onDeleteNotification(id);
    } catch (err: any) {
      setActionError(err?.message || 'Erro ao excluir notificação.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleConfirmDeleteAll = async () => {
    if (!onDeleteAllNotifications) return;
    setDeletingAll(true);
    setActionError('');
    try {
      await onDeleteAllNotifications();
      setConfirmClearAll(false);
    } catch (err: any) {
      setActionError(err?.message || 'Erro ao excluir notificações.');
    } finally {
      setDeletingAll(false);
    }
  };

  const getUserName = (phone: string) => {
    const u = users.find(user => phonesMatch(user.phone, phone));
    return u ? u.name : phone;
  };

  const handleProfileRespond = async (
    requestId: string,
    action: 'accept' | 'reject',
    pin?: string
  ) => {
    if (!onRespondProfileUpdate) return;
    if (!sessionVerified && !pin) {
      setReauthRequestId(requestId);
      setReauthAction(action);
      setActionError('');
      return;
    }
    setBusyId(requestId);
    setActionError('');
    try {
      await onRespondProfileUpdate(requestId, action, pin);
      setReauthRequestId(null);
      setReauthPin('');
    } catch (err: any) {
      if (err?.requiresReauth) {
        setReauthRequestId(requestId);
        setReauthAction(action);
      }
      setActionError(err.message || 'Erro ao responder solicitação.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePhoneChangeRespond = async (
    requestId: string,
    action: 'accept' | 'reject',
    pin?: string
  ) => {
    if (!onRespondPhoneChange) return;
    if (!sessionVerified && !pin) {
      setReauthRequestId(requestId);
      setReauthAction(action);
      setActionError('');
      return;
    }
    setBusyId(requestId);
    setActionError('');
    try {
      await onRespondPhoneChange(requestId, action, pin);
      setReauthRequestId(null);
      setReauthPin('');
    } catch (err: any) {
      if (err?.requiresReauth) {
        setReauthRequestId(requestId);
        setReauthAction(action);
      }
      setActionError(err.message || 'Erro ao responder troca de número.');
    } finally {
      setBusyId(null);
    }
  };

  const handleApprovePinReset = async (notifId: string, senderPhone: string) => {
    if (!onApprovePinReset) return;
    setBusyId(notifId);
    setActionError('');
    try {
      const res = await onApprovePinReset(senderPhone, notifId);
      setApprovedPinIds(prev => ({ ...prev, [notifId]: res.memberName }));
    } catch (err: any) {
      setActionError(err?.message || 'Erro ao liberar redefinição de senha.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-800 p-6 sm:p-8 relative max-h-[85vh] flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 mb-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-11 h-11 rounded-2xl bg-white p-0.5 border border-slate-200 dark:border-slate-700 shadow-xs flex items-center justify-center shrink-0 overflow-hidden">
              <img
                src={APP_LOGO}
                alt="TeDevo"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                Notificações & Alertas
              </h3>
              <p className="text-xs text-slate-500">
                Dívidas, atualizações cadastrais e pagamentos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {myNotifs.length > 0 && onDeleteAllNotifications && (
          <div className="mb-3 flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {myNotifs.length} {myNotifs.length === 1 ? 'notificação' : 'notificações'}
            </span>
            {!confirmClearAll ? (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-semibold transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Excluir todas</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={deletingAll}
                  onClick={() => setConfirmClearAll(false)}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={deletingAll}
                  onClick={handleConfirmDeleteAll}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{deletingAll ? 'Excluindo...' : 'Confirmar excluir todas'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {actionError && (
          <div className="mb-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 shrink-0">
            {actionError}
          </div>
        )}

        <div className="space-y-3 overflow-y-auto flex-1 pr-1">
          {myNotifs.map(n => {
            const senderName = getUserName(n.senderPhone);
            const updateReq =
              n.type === 'profile_update_request'
                ? profileUpdates.find(pu => pu.id === n.relatedId)
                : undefined;
            const phoneChangeReq =
              n.type === 'phone_change_request'
                ? phoneChangeRequests.find(pc => pc.id === n.relatedId)
                : undefined;

            return (
              <div
                key={n.id}
                className={`p-4 rounded-2xl border transition-all ${
                  !n.read
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/60'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="w-9 h-9 rounded-xl bg-white p-0.5 border border-slate-200 dark:border-slate-700 shadow-xs flex items-center justify-center shrink-0 overflow-hidden mt-0.5">
                      <img
                        src={APP_LOGO}
                        alt="TeDevo"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                          {n.title}
                        </h4>
                        {!n.read && (
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                        {n.message}
                      </p>
                      <span className="text-[10px] text-slate-400 mt-2 block">
                        De: {senderName} ({n.senderPhone}) · {new Date(n.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!n.read &&
                      n.type !== 'profile_update_request' &&
                      n.type !== 'phone_change_request' && (
                      <button
                        type="button"
                        onClick={() => onMarkRead(n.id)}
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-emerald-100 text-emerald-600 text-xs font-medium border border-slate-200 dark:border-slate-700"
                        title="Marcar como lida"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                      </button>
                    )}

                    {onDeleteNotification && (
                      <button
                        type="button"
                        disabled={deletingId === n.id || deletingAll}
                        onClick={() => handleDeleteOne(n.id)}
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 text-xs font-medium border border-slate-200 dark:border-slate-700 transition-colors disabled:opacity-50"
                        title="Excluir notificação"
                        aria-label="Excluir notificação"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {n.type === 'apk_update' && (n.actionUrl || apkUpdate?.downloadUrl) && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700/60 flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={downloadingNotifId === n.id}
                      onClick={async () => {
                        onMarkRead(n.id);
                        setDownloadingNotifId(n.id);
                        setDownloadProgress(0);
                        setActionError('');
                        try {
                          await triggerApkDownload(n.actionUrl || apkUpdate?.downloadUrl, pct => {
                            setDownloadProgress(pct);
                          });
                        } catch (err: any) {
                          setActionError(err?.message || 'Não foi possível baixar o APK.');
                        } finally {
                          setDownloadingNotifId(null);
                        }
                      }}
                      className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:opacity-60 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm active:scale-95"
                    >
                      <CloudDownload className="w-3.5 h-3.5" />
                      <span>
                        {downloadingNotifId === n.id
                          ? downloadProgress > 0
                            ? `Baixando ${downloadProgress}%`
                            : 'Baixando...'
                          : 'Baixar APK Direto'}
                      </span>
                    </button>
                  </div>
                )}

                {(n.type === 'debt_request' || n.type === 'payment_reminder') && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700/60 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        onMarkRead(n.id);
                        onClose();
                        onGoToDebts();
                      }}
                      className={`px-3 py-1.5 text-white rounded-xl text-xs font-semibold flex items-center gap-1 shadow-sm ${
                        n.type === 'payment_reminder'
                          ? 'bg-amber-600 hover:bg-amber-700'
                          : 'bg-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      <span>
                        {n.type === 'payment_reminder' ? 'Ver Dívida / Pagar' : 'Ver Dívida para Confirmar'}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {n.type === 'profile_update_request' &&
                  n.relatedId?.startsWith('pin_reset_') &&
                  isApkUpdateAdmin(currentUser.phone) && (
                    <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700/60 flex flex-wrap items-center justify-end gap-2">
                      {!n.read && !approvedPinIds[n.id] && onApprovePinReset ? (
                        <button
                          type="button"
                          disabled={busyId === n.id}
                          onClick={() => handleApprovePinReset(n.id, n.senderPhone)}
                          className="min-h-[36px] px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>{busyId === n.id ? 'Liberando...' : 'Liberar Nova Senha'}</span>
                        </button>
                      ) : (
                        <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          <span>
                            {approvedPinIds[n.id]
                              ? `Liberada para ${approvedPinIds[n.id]}`
                              : 'Senha liberada para redefinição'}
                          </span>
                        </span>
                      )}
                    </div>
                  )}

                {n.type === 'profile_update_request' && updateReq && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700/60 space-y-3">
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                      <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
                        <UserCheck className="w-4 h-4 text-teal-600" />
                        <span>Dados sugeridos para seu cadastro:</span>
                      </div>

                      {updateReq.proposedAvatar && (
                        <div className="flex items-center gap-2.5">
                          <span className="text-slate-500">Nova foto:</span>
                          <UserAvatar
                            avatar={updateReq.proposedAvatar}
                            name={updateReq.proposedName || currentUser.name}
                            className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                            textClassName="text-lg"
                          />
                        </div>
                      )}

                      {updateReq.proposedName && (
                        <div>
                          <span className="text-slate-500">Nome: </span>
                          <strong className="text-slate-900 dark:text-white">{updateReq.proposedName}</strong>
                        </div>
                      )}

                      {updateReq.proposedPixKey && (
                        <div>
                          <span className="text-slate-500">Chave Pix: </span>
                          <strong className="font-mono text-slate-900 dark:text-white break-all">
                            {updateReq.proposedPixKey}
                          </strong>
                        </div>
                      )}

                      {updateReq.note && (
                        <div className="text-slate-600 dark:text-slate-300 italic">
                          "{updateReq.note}"
                        </div>
                      )}
                    </div>

                    {updateReq.status === 'pending' && onRespondProfileUpdate ? (
                      <div className="space-y-2">
                        {reauthRequestId === updateReq.id && (
                          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2">
                            <label className="block text-[11px] font-bold text-amber-900 dark:text-amber-200">
                              Confirme seu PIN para aplicar no seu cadastro:
                            </label>
                            <div className="flex items-center gap-2">
                              <input
                                type="password"
                                maxLength={8}
                                placeholder="PIN (4+ dígitos)"
                                value={reauthPin}
                                onChange={e => setReauthPin(e.target.value)}
                                className="flex-1 px-3 py-2 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-lg text-xs text-slate-900 dark:text-white tracking-widest"
                              />
                              <button
                                type="button"
                                disabled={busyId === updateReq.id || reauthPin.trim().length < 4}
                                onClick={() =>
                                  handleProfileRespond(updateReq.id, reauthAction, reauthPin.trim())
                                }
                                className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold"
                              >
                                Confirmar
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={busyId === updateReq.id}
                            onClick={() => handleProfileRespond(updateReq.id, 'reject')}
                            className="min-h-[36px] px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-300 hover:text-rose-600 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition-colors"
                          >
                            Recusar
                          </button>
                          <button
                            type="button"
                            disabled={busyId === updateReq.id}
                            onClick={() => handleProfileRespond(updateReq.id, 'accept')}
                            className="min-h-[36px] px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>
                              {busyId === updateReq.id ? 'Aplicando...' : 'Aplicar no Meu Cadastro'}
                            </span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex justify-end">
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                            updateReq.status === 'accepted'
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {updateReq.status === 'accepted'
                            ? 'Aplicada no seu cadastro'
                            : 'Solicitação recusada'}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {n.type === 'phone_change_request' && phoneChangeReq && (() => {
                  const myApproval = phoneChangeReq.approvals.find(
                    a => phonesMatch(a.phone, currentUser.phone)
                  );
                  const canRespond =
                    phoneChangeReq.status === 'pending' &&
                    myApproval?.status === 'pending' &&
                    Boolean(onRespondPhoneChange);

                  return (
                    <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700/60 space-y-3">
                      <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                        <div className="flex items-center gap-2 font-semibold text-blue-700 dark:text-blue-300">
                          <Phone className="w-4 h-4" />
                          <span>Atualização de telefone vinculada às contas:</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 line-through">
                            {phoneChangeReq.oldPhone}
                          </span>
                          <span className="text-slate-400">→</span>
                          <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold">
                            {phoneChangeReq.newPhone}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {phoneChangeReq.approvals.map(a => (
                            <span
                              key={a.phone}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                                a.status === 'accepted'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : a.status === 'rejected'
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              {getUserName(a.phone)}:{' '}
                              {a.status === 'accepted'
                                ? 'Aceitou'
                                : a.status === 'rejected'
                                  ? 'Recusou'
                                  : 'Aguardando'}
                            </span>
                          ))}
                        </div>
                      </div>

                      {canRespond ? (
                        <div className="space-y-2">
                          {reauthRequestId === phoneChangeReq.id && (
                            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2">
                              <label className="block text-[11px] font-bold text-amber-900 dark:text-amber-200">
                                Confirme seu PIN para autorizar a atualização das contas:
                              </label>
                              <div className="flex items-center gap-2">
                                <input
                                  type="password"
                                  maxLength={8}
                                  placeholder="PIN (4+ dígitos)"
                                  value={reauthPin}
                                  onChange={e => setReauthPin(e.target.value)}
                                  className="flex-1 px-3 py-2 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-lg text-xs text-slate-900 dark:text-white tracking-widest"
                                />
                                <button
                                  type="button"
                                  disabled={busyId === phoneChangeReq.id || reauthPin.trim().length < 4}
                                  onClick={() =>
                                    handlePhoneChangeRespond(
                                      phoneChangeReq.id,
                                      reauthAction,
                                      reauthPin.trim()
                                    )
                                  }
                                  className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold"
                                >
                                  Confirmar
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={busyId === phoneChangeReq.id}
                              onClick={() => handlePhoneChangeRespond(phoneChangeReq.id, 'reject')}
                              className="min-h-[36px] px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-300 hover:text-rose-600 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition-colors"
                            >
                              Recusar
                            </button>
                            <button
                              type="button"
                              disabled={busyId === phoneChangeReq.id}
                              onClick={() => handlePhoneChangeRespond(phoneChangeReq.id, 'accept')}
                              className="min-h-[36px] px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>
                                {busyId === phoneChangeReq.id
                                  ? 'Atualizando...'
                                  : 'Aceitar e Atualizar Contas'}
                              </span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex justify-end">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                              phoneChangeReq.status === 'completed'
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : phoneChangeReq.status === 'rejected'
                                  ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                  : 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                            }`}
                          >
                            {phoneChangeReq.status === 'completed'
                              ? 'Troca concluída e contas atualizadas'
                              : phoneChangeReq.status === 'rejected'
                                ? 'Solicitação recusada'
                                : 'Você aceitou · aguardando os demais envolvidos'}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            );
          })}

          {myNotifs.length === 0 && (
            <div className="text-center py-16 text-slate-400 text-xs">
              Nenhuma notificação no momento.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
