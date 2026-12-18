import { useState, useRef, useEffect } from 'react';
import { User, ApkUpdateInfo, AutoReminderConfig } from '../types';
import { tedevoClient } from '../services/tedevoClient';
import { isApkUpdateAdmin, phonesMatch } from '../utils/phone';
import {
  dispatchSystemNotification,
  getPushPermissionStatus,
  requestPushPermissionUnified
} from '../services/nativeNotifications';
import { pickDeviceContact } from '../services/nativeContacts';
import { triggerApkDownload } from '../utils/apk';
import {
  X,
  Settings,
  Cloud,
  CloudDownload,
  RefreshCw,
  Upload,
  Trash2,
  FileArchive,
  Megaphone,
  BellRing,
  ShieldCheck,
  Check,
  Smartphone,
  Camera,
  Mic,
  Calendar,
  FileText,
  CheckCircle2,
  Play,
  Square,
  MapPin,
  Contact,
  Phone,
  KeyRound,
  Lock
} from 'lucide-react';

export type SettingsTab = 'cloud' | 'reminders' | 'permissions';

interface ReminderResult {
  sentCount: number;
  pushDeliveredCount: number;
}

interface SettingsModalProps {
  initialTab?: SettingsTab;
  currentUser: User;
  users?: User[];
  apkUpdate?: ApkUpdateInfo | null;
  autoReminderConfig?: AutoReminderConfig;
  onManualSync?: () => Promise<void> | void;
  onUploadApkFile?: (
    file: File,
    version?: string,
    onProgress?: (pct: number) => void
  ) => Promise<{
    downloadUrl: string;
    fileName: string;
    fileSize: number;
    storagePath: string;
    deletedOldFiles: number;
    remainingCloudFiles: number;
  }>;
  onPublishApkUpdate?: (
    payload: { version?: string; message?: string; downloadUrl: string },
    pinForReauth?: string
  ) => Promise<{ success: boolean; apkUpdate: ApkUpdateInfo; notifiedCount: number; pushDeliveredCount: number }>;
  onDeleteApkUpdate?: () => Promise<{
    success: boolean;
    deletedStorageFiles: number;
    deletedNotifications: number;
    remainingCloudFiles: number;
  }>;
  onApprovePinReset?: (targetPhone: string) => Promise<{ success: boolean; memberName: string }>;
  onSaveAutoReminder?: (config: {
    enabled: boolean;
    frequencyHours: number;
    includeUnconfirmed: boolean;
    onlyNearOrOverdue: boolean;
    runImmediately?: boolean;
  }) => Promise<ReminderResult>;
  onActivatePush?: () => Promise<NotificationPermission | 'unsupported'>;
  onTestPushBanner?: (title?: string) => void;
  onClose: () => void;
}

const APP_LOGO = '/assets/aistudio/file_000000004a44820eaa9eab6433516e8e_3fa97a16.png';

const AUTO_APK_UPDATE_MESSAGE =
  'Nova versão do aplicativo TeDevo disponível na nuvem! Toque para baixar e atualizar.';

export function SettingsModal({
  initialTab = 'cloud',
  currentUser,
  users = [],
  apkUpdate,
  autoReminderConfig,
  onManualSync,
  onUploadApkFile,
  onPublishApkUpdate,
  onDeleteApkUpdate,
  onApprovePinReset,
  onSaveAutoReminder,
  onActivatePush,
  onTestPushBanner,
  onClose
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const isAdmin = isApkUpdateAdmin(currentUser.phone);

  // Own PIN change state
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [changingPin, setChangingPin] = useState(false);
  const [pinChangeFeedback, setPinChangeFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Admin member PIN reset state
  const otherMembers = users.filter(u => !phonesMatch(u.phone, currentUser.phone));
  const [selectedResetPhone, setSelectedResetPhone] = useState<string>('');
  const [approvingReset, setApprovingReset] = useState(false);
  const [adminResetFeedback, setAdminResetFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Admin APK upload / delete state (11953292570 only)
  const [apkFeedback, setApkFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [uploadingApk, setUploadingApk] = useState(false);
  const [uploadStage, setUploadStage] = useState<'uploading' | 'notifying' | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [cloudApkFiles, setCloudApkFiles] = useState<{
    count: number;
    files: string[];
    latestUrl?: string;
  } | null>(null);
  const [checkingApk, setCheckingApk] = useState(false);
  const [downloadingApk, setDownloadingApk] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadFeedback, setDownloadFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDeleteApk, setConfirmDeleteApk] = useState(false);
  const [deletingApk, setDeletingApk] = useState(false);
  const apkFileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshCloudApkFiles = async () => {
    const info = await tedevoClient.getApkCloudFiles();
    if (info.count >= 0) {
      setCloudApkFiles(info);
    }
  };

  useEffect(() => {
    if (activeTab === 'cloud') {
      refreshCloudApkFiles().catch(() => {});
    }
  }, [activeTab, apkUpdate?.id, apkUpdate?.publishedAt]);

  const effectiveApkDownloadUrl = apkUpdate?.downloadUrl || cloudApkFiles?.latestUrl || '';

  const handleDownloadApk = async () => {
    if (!effectiveApkDownloadUrl || downloadingApk) return;
    setDownloadingApk(true);
    setDownloadProgress(0);
    setDownloadFeedback(null);
    try {
      const res = await triggerApkDownload(effectiveApkDownloadUrl, pct => {
        setDownloadProgress(pct);
      });
      setDownloadFeedback({
        ok: true,
        text:
          res.method === 'native_saved'
            ? `APK "${res.fileName}" salvo na pasta Downloads!`
            : `Download iniciado: "${res.fileName}". Confira a barra de downloads.`
      });
    } catch (err: any) {
      setDownloadFeedback({
        ok: false,
        text: err?.message || 'Não foi possível baixar o APK da nuvem.'
      });
    } finally {
      setDownloadingApk(false);
    }
  };

  // Auto reminders state
  const [autoEnabled, setAutoEnabled] = useState<boolean>(Boolean(autoReminderConfig?.enabled));
  const [frequencyHours, setFrequencyHours] = useState<number>(
    autoReminderConfig?.frequencyHours || 24
  );
  const [includeUnconfirmed, setIncludeUnconfirmed] = useState<boolean>(
    autoReminderConfig?.includeUnconfirmed ?? true
  );
  const [onlyNearOrOverdue, setOnlyNearOrOverdue] = useState<boolean>(
    Boolean(autoReminderConfig?.onlyNearOrOverdue)
  );
  const [savingAuto, setSavingAuto] = useState(false);
  const [reminderFeedback, setReminderFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  useEffect(() => {
    if (autoReminderConfig) {
      setAutoEnabled(Boolean(autoReminderConfig.enabled));
      setFrequencyHours(autoReminderConfig.frequencyHours || 24);
      setIncludeUnconfirmed(autoReminderConfig.includeUnconfirmed ?? true);
      setOnlyNearOrOverdue(Boolean(autoReminderConfig.onlyNearOrOverdue));
    }
  }, [
    autoReminderConfig?.enabled,
    autoReminderConfig?.frequencyHours,
    autoReminderConfig?.includeUnconfirmed,
    autoReminderConfig?.onlyNearOrOverdue
  ]);

  // Device Permissions state
  const [notificationStatus, setNotificationStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'granted' | 'denied'>('idle');
  const [locationStatus, setLocationStatus] = useState<'idle' | 'granted' | 'denied'>('idle');
  const [locationCoords, setLocationCoords] = useState<string | null>(null);
  const [contactsStatus, setContactsStatus] = useState<'idle' | 'granted' | 'unsupported'>('idle');
  const [importedContactInfo, setImportedContactInfo] = useState<string | null>(null);
  const [phoneAuthorized, setPhoneAuthorized] = useState<boolean>(Boolean(currentUser.phone));
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraPhoto, setCameraPhoto] = useState<string | null>(null);
  const [audioRecording, setAudioRecording] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [calendarSaved, setCalendarSaved] = useState(false);
  const [pushTestSent, setPushTestSent] = useState(false);
  const [requestingAll, setRequestingAll] = useState(false);
  const [permFeedback, setPermFeedback] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    getPushPermissionStatus().then(setNotificationStatus).catch(() => {});
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  const stopCameraStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
    }
    setCameraActive(false);
  };

  const handleCloseModal = () => {
    stopCameraStream();
    onClose();
  };

  const handleApkFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadApkFile || !onPublishApkUpdate) return;

    setUploadingApk(true);
    setUploadStage('uploading');
    setUploadProgress(0);
    setUploadedFileName(file.name);
    setApkFeedback(null);

    try {
      const res = await onUploadApkFile(file, undefined, pct => {
        setUploadProgress(pct);
      });

      setUploadStage('notifying');
      const pubRes = await onPublishApkUpdate({
        downloadUrl: res.downloadUrl,
        message: AUTO_APK_UPDATE_MESSAGE
      });

      const mb = (res.fileSize / (1024 * 1024)).toFixed(1);
      const cleanupSummary =
        res.deletedOldFiles > 0
          ? `${res.deletedOldFiles} arquivo(s) antigo(s) removido(s) da nuvem.`
          : 'Arquivo anterior verificado.';
      const remainingSummary =
        res.remainingCloudFiles === 1
          ? 'Conferido na nuvem: apenas 1 arquivo ativo.'
          : `Atenção: ${res.remainingCloudFiles} arquivos encontrados na nuvem.`;

      await refreshCloudApkFiles();

      setApkFeedback({
        ok: res.remainingCloudFiles <= 1,
        text: `APK "${res.fileName}" (${mb} MB) enviado! ${cleanupSummary} ${remainingSummary} Notificação automática enviada para ${pubRes.notifiedCount} membro(s).`
      });
    } catch (err: any) {
      setApkFeedback({
        ok: false,
        text: err?.message || 'Falha ao enviar o arquivo APK para o Firebase.'
      });
    } finally {
      setUploadingApk(false);
      setUploadStage(null);
    }
  };

  const handleConfirmDeleteApk = async () => {
    if (!onDeleteApkUpdate) return;
    setDeletingApk(true);
    setApkFeedback(null);
    try {
      const res = await onDeleteApkUpdate();
      setConfirmDeleteApk(false);
      setUploadedFileName(null);
      await refreshCloudApkFiles();
      setApkFeedback({
        ok: res.remainingCloudFiles === 0,
        text: `APK excluído da nuvem! ${
          res.deletedStorageFiles > 0
            ? `${res.deletedStorageFiles} arquivo(s) removido(s) da nuvem.`
            : 'Registro removido.'
        } ${
          res.remainingCloudFiles === 0
            ? 'Conferido: nenhum arquivo restante na nuvem.'
            : `Restam ${res.remainingCloudFiles} arquivo(s) na nuvem.`
        }`
      });
    } catch (err: any) {
      setApkFeedback({
        ok: false,
        text: err?.message || 'Não foi possível excluir o APK da nuvem.'
      });
    } finally {
      setDeletingApk(false);
    }
  };

  const handleChangeOwnPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinChangeFeedback(null);
    if (!currentPinInput.trim()) {
      setPinChangeFeedback({ ok: false, text: 'Informe sua senha/PIN atual.' });
      return;
    }
    if (newPinInput.trim().length < 4 || newPinInput.trim().length > 20) {
      setPinChangeFeedback({ ok: false, text: 'A nova senha deve ter entre 4 e 20 caracteres.' });
      return;
    }
    if (newPinInput.trim() !== confirmPinInput.trim()) {
      setPinChangeFeedback({ ok: false, text: 'A confirmação da nova senha não confere.' });
      return;
    }

    setChangingPin(true);
    try {
      await tedevoClient.changeOwnPin({
        phone: currentUser.phone,
        currentPin: currentPinInput.trim(),
        newPin: newPinInput.trim()
      });
      setCurrentPinInput('');
      setNewPinInput('');
      setConfirmPinInput('');
      setPinChangeFeedback({ ok: true, text: 'Sua senha/PIN foi alterada com sucesso!' });
    } catch (err: any) {
      setPinChangeFeedback({
        ok: false,
        text: err?.message || 'Não foi possível alterar sua senha/PIN.'
      });
    } finally {
      setChangingPin(false);
    }
  };

  const handleAdminUnlockMemberPin = async () => {
    if (!onApprovePinReset || !selectedResetPhone) return;
    setApprovingReset(true);
    setAdminResetFeedback(null);
    try {
      const res = await onApprovePinReset(selectedResetPhone);
      setAdminResetFeedback({
        ok: true,
        text: `Senha liberada para ${res.memberName}! No próximo acesso, essa pessoa poderá definir uma nova senha.`
      });
      setSelectedResetPhone('');
    } catch (err: any) {
      setAdminResetFeedback({
        ok: false,
        text: err?.message || 'Não foi possível liberar a senha deste membro.'
      });
    } finally {
      setApprovingReset(false);
    }
  };

  // Reminder handler
  const handleSaveReminderConfig = async (nextEnabled?: boolean) => {
    if (!onSaveAutoReminder) return;
    const enabledValue = typeof nextEnabled === 'boolean' ? nextEnabled : autoEnabled;
    setAutoEnabled(enabledValue);
    setSavingAuto(true);
    setReminderFeedback(null);
    try {
      const res = await onSaveAutoReminder({
        enabled: enabledValue,
        frequencyHours,
        includeUnconfirmed,
        onlyNearOrOverdue,
        runImmediately: enabledValue
      });
      setReminderFeedback({
        ok: true,
        text: enabledValue
          ? res.sentCount > 0
            ? `Envio automático ativado! ${res.sentCount} lembrete(s) inicial(is) enviado(s).`
            : 'Envio automático ativado! O sistema cobrará automaticamente no intervalo definido.'
          : 'Envio automático pausado. Você ainda pode enviar cobranças manuais na aba Dívidas.'
      });
    } catch (err: any) {
      setReminderFeedback({
        ok: false,
        text: err?.message || 'Falha ao salvar configuração automática.'
      });
    } finally {
      setSavingAuto(false);
    }
  };

  // Permissions handlers
  const handleRequestNotification = async () => {
    setPermFeedback('');
    const permission = onActivatePush
      ? await onActivatePush()
      : await requestPushPermissionUnified();
    setNotificationStatus(permission);

    if (permission === 'granted') {
      onTestPushBanner?.('TeDevo - Notificações Push Ativadas! 🔔');
      const sent = await dispatchSystemNotification({
        id: `test_perm_${Date.now()}`,
        title: 'TeDevo - Notificações Push Ativadas! 🔔',
        body: 'Você receberá alertas e lembretes de cobrança automaticamente no TeDevo.'
      });
      setPushTestSent(true);
      setPermFeedback(
        sent
          ? 'Notificações Push ativadas e enviadas para a barra de alertas!'
          : 'Push ativado no app! Os alertas aparecerão em destaque na tela.'
      );
    } else if (permission === 'denied') {
      setPermFeedback(
        'Permissão de notificações bloqueada no aparelho/navegador. Libere nas configurações do app.'
      );
    } else if (permission === 'unsupported') {
      setPermFeedback(
        'Seu navegador não suporta push do sistema, mas os alertas no app continuam ativos.'
      );
    }
    return permission;
  };

  const handleSendTestPush = async () => {
    const currentPerm = await getPushPermissionStatus();
    setNotificationStatus(currentPerm);
    if (currentPerm === 'granted') {
      onTestPushBanner?.('TeDevo: Notificação Push de Teste 💸');
      const sent = await dispatchSystemNotification({
        id: `test_push_${Date.now()}`,
        title: 'TeDevo: Notificação Push de Teste 💸',
        body: 'Lembrete de cobrança ativo para dívidas pendentes.'
      });
      setPushTestSent(true);
      setPermFeedback(
        sent
          ? 'Push de teste enviado para a barra de notificações do celular!'
          : 'Alerta exibido no app. Se estiver no navegador incorporado, libere as notificações do site.'
      );
    } else {
      await handleRequestNotification();
    }
  };

  const handleToggleCamera = async () => {
    if (cameraActive) {
      stopCameraStream();
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' }
        });
        mediaStreamRef.current = stream;
        setCameraStatus('granted');
        setCameraActive(true);
        setTimeout(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => {});
          }
        }, 100);
      } catch (err: any) {
        setCameraStatus('denied');
        setPermFeedback('Erro ao acessar a câmera: ' + (err?.message || 'Permissão negada.'));
      }
    }
  };

  const handleCapturePhoto = () => {
    if (videoRef.current) {
      const canvas = document.createElement('canvas');
      canvas.width = videoRef.current.videoWidth || 640;
      canvas.height = videoRef.current.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
        setCameraPhoto(canvas.toDataURL('image/jpeg'));
        stopCameraStream();
      }
    }
  };

  const handleRequestLocation = () => {
    if (!('geolocation' in navigator)) {
      setLocationStatus('denied');
      setPermFeedback('Geolocalização não disponível neste dispositivo.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        setLocationStatus('granted');
        setLocationCoords(
          `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`
        );
      },
      err => {
        setLocationStatus('denied');
        setPermFeedback('Permissão de localização recusada: ' + err.message);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleRequestContacts = async () => {
    const outcome = await pickDeviceContact();
    if (outcome.status === 'picked') {
      setContactsStatus('granted');
      const label = [outcome.name, outcome.phone].filter(Boolean).join(' · ');
      setImportedContactInfo(label || 'Contato selecionado');
      return;
    }
    if (outcome.status === 'cancelled') {
      setContactsStatus('granted');
      return;
    }
    setContactsStatus('unsupported');
    setPermFeedback(outcome.message);
  };

  const handleToggleAudioRecording = async () => {
    if (audioRecording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      setAudioRecording(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioChunksRef.current = [];
        const recorder = new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = e => {
          if (e.data.size > 0) {
            audioChunksRef.current.push(e.data);
          }
        };

        recorder.onstop = () => {
          const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          setAudioUrl(URL.createObjectURL(blob));
          stream.getTracks().forEach(t => t.stop());
        };

        recorder.start();
        setAudioRecording(true);
      } catch (err: any) {
        setPermFeedback('Erro ao acessar o microfone: ' + (err?.message || 'Permissão negada.'));
      }
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(`${file.name} (${(file.size / 1024).toFixed(1)} KB)`);
    }
  };

  const handleExportToCalendar = () => {
    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//TeDevo//App de Dividas//PT',
      'BEGIN:VEVENT',
      `UID:tedevo-${Date.now()}@tedevo.app`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
      `DTSTART:${new Date(Date.now() + 15 * 86400000).toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
      'SUMMARY:Lembrete TeDevo: Vencimento de Conta Agendada',
      'DESCRIPTION:Lembrete de vencimento e pagamento registrado no aplicativo TeDevo.',
      'STATUS:CONFIRMED',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'lembrete_tedevo.ics');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setCalendarSaved(true);
  };

  const handleRequestAll = async () => {
    setRequestingAll(true);
    setPermFeedback('');
    try {
      await handleRequestNotification();

      if (navigator.mediaDevices?.getUserMedia) {
        try {
          const camStream = await navigator.mediaDevices.getUserMedia({ video: true });
          camStream.getTracks().forEach(t => t.stop());
          setCameraStatus('granted');
        } catch {
          setCameraStatus('denied');
        }
      }

      if ('geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition(
          pos => {
            setLocationStatus('granted');
            setLocationCoords(
              `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`
            );
          },
          () => setLocationStatus('denied'),
          { timeout: 6000 }
        );
      }

      setPhoneAuthorized(true);
      setPermFeedback(
        'Permissões de Notificações Push, Câmera, Localização, Telefone, Fotos e Contatos configuradas.'
      );
    } finally {
      setRequestingAll(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm"
      onClick={handleCloseModal}
    >
      <div
        className="w-full max-w-2xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden relative"
        onClick={e => e.stopPropagation()}
      >
        {/* Pinned Header */}
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center shrink-0 shadow-sm">
                <Settings className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-tight">
                  Configurações
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Aplicativo (.APK), segurança, lembretes automáticos e permissões do aparelho.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCloseModal}
              className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 shrink-0"
              aria-label="Fechar configurações"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Section Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                stopCameraStream();
                setActiveTab('cloud');
              }}
              className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                activeTab === 'cloud'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Nuvem</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopCameraStream();
                setActiveTab('reminders');
              }}
              className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                activeTab === 'reminders'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>Lembretes</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('permissions')}
              className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all relative ${
                activeTab === 'permissions'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Permissões</span>
              {notificationStatus !== 'granted' && (
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 overscroll-contain">
          {/* TAB 1: NUVEM */}
          {activeTab === 'cloud' && (
            <>
              {/* Member APK Download Card (visible to ALL members in Settings -> Nuvem) */}
              <div className="p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/30 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                      <CloudDownload className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-indigo-950 dark:text-indigo-100">
                        Baixar Aplicativo (.APK)
                      </h4>
                      <p className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">
                        {effectiveApkDownloadUrl
                          ? apkUpdate?.publishedAt
                            ? `Versão disponível na nuvem (enviada em ${new Date(
                                apkUpdate.publishedAt
                              ).toLocaleDateString('pt-BR')}).`
                            : 'Arquivo .apk disponível para download direto pela nuvem.'
                          : 'Nenhum arquivo .apk disponível na nuvem no momento.'}
                      </p>
                    </div>
                  </div>

                  {effectiveApkDownloadUrl ? (
                    <button
                      type="button"
                      disabled={downloadingApk}
                      onClick={handleDownloadApk}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:opacity-60 text-white rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm active:scale-95 shrink-0"
                    >
                      <CloudDownload className="w-3.5 h-3.5" />
                      <span>
                        {downloadingApk
                          ? downloadProgress > 0
                            ? `Baixando ${downloadProgress}%`
                            : 'Baixando...'
                          : 'Baixar APK'}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={checkingApk}
                      onClick={async () => {
                        setCheckingApk(true);
                        try {
                          await refreshCloudApkFiles();
                          if (onManualSync) await onManualSync();
                        } finally {
                          setCheckingApk(false);
                        }
                      }}
                      className="px-3.5 py-2 bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checkingApk ? 'animate-spin' : ''}`} />
                      <span>{checkingApk ? 'Verificando...' : 'Verificar'}</span>
                    </button>
                  )}
                </div>

                {downloadingApk && (
                  <div className="space-y-1">
                    <div className="w-full h-1.5 bg-indigo-100 dark:bg-indigo-900/50 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 transition-all duration-200"
                        style={{ width: `${downloadProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {downloadFeedback && (
                  <p
                    className={`text-xs font-medium ${
                      downloadFeedback.ok
                        ? 'text-indigo-700 dark:text-indigo-300'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {downloadFeedback.text}
                  </p>
                )}
              </div>

              {/* Admin APK Upload / Delete (11 95329-2570 only) */}
              {isAdmin && onPublishApkUpdate && onUploadApkFile && (
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 space-y-3.5">
                  <input
                    ref={apkFileInputRef}
                    type="file"
                    accept=".apk,.zip,application/vnd.android.package-archive,application/zip,*/*"
                    onChange={handleApkFileSelected}
                    className="hidden"
                  />

                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <Megaphone className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                        Subir APK para a Nuvem (Admin)
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Ao subir um novo .apk, o arquivo anterior é excluído da nuvem (ficando apenas 1 arquivo) e todos os membros são notificados automaticamente.
                      </p>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/60 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 text-xs text-emerald-900 dark:text-emerald-200">
                        <FileArchive className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <div>
                          <span className="font-bold">Arquivo .APK na Nuvem</span>
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                            {cloudApkFiles && cloudApkFiles.count > 0
                              ? cloudApkFiles.count === 1
                                ? `1 arquivo ativo na nuvem (${cloudApkFiles.files[0]})`
                                : `${cloudApkFiles.count} arquivos na nuvem — suba ou exclua para manter apenas 1.`
                              : uploadedFileName
                                ? `Arquivo ativo: ${uploadedFileName}`
                                : apkUpdate?.downloadUrl
                                  ? `APK ativo na nuvem (atualizado em ${new Date(
                                      apkUpdate.publishedAt
                                    ).toLocaleDateString('pt-BR')}).`
                                  : 'Nenhum APK na nuvem. Envie o .apk direto do aparelho.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        <button
                          type="button"
                          disabled={uploadingApk || deletingApk}
                          onClick={() => apkFileInputRef.current?.click()}
                          className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {uploadingApk
                              ? uploadStage === 'notifying'
                                ? 'Notificando membros...'
                                : `Enviando ${uploadProgress}%`
                              : 'Subir APK (.apk)'}
                          </span>
                        </button>

                        {(apkUpdate || (cloudApkFiles && cloudApkFiles.count > 0)) &&
                          onDeleteApkUpdate &&
                          !confirmDeleteApk && (
                            <button
                              type="button"
                              disabled={deletingApk || uploadingApk}
                              onClick={() => setConfirmDeleteApk(true)}
                              className="px-3 py-2 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Excluir da Nuvem</span>
                            </button>
                          )}
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-white/70 dark:bg-slate-900/50 border border-emerald-200/60 dark:border-emerald-800/40 rounded-lg px-2.5 py-1.5">
                      Notificação automática enviada aos membros ao subir:{' '}
                      <span className="font-medium">“{AUTO_APK_UPDATE_MESSAGE}”</span>
                    </p>

                    {uploadingApk && (
                      <div className="space-y-1">
                        <div className="w-full h-2 bg-emerald-100 dark:bg-emerald-900/50 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 transition-all duration-200"
                            style={{ width: `${uploadProgress}%` }}
                          />
                        </div>
                        <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 text-right">
                          {uploadStage === 'notifying'
                            ? 'Limpando arquivo antigo e enviando notificação automática...'
                            : `${uploadProgress}% concluído — não feche esta tela até concluir`}
                        </p>
                      </div>
                    )}
                  </div>

                  {confirmDeleteApk && (apkUpdate || (cloudApkFiles && cloudApkFiles.count > 0)) && onDeleteApkUpdate && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="text-xs text-rose-800 dark:text-rose-200">
                        Deseja excluir o APK atual e remover todos os arquivos da nuvem?
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={deletingApk}
                          onClick={() => setConfirmDeleteApk(false)}
                          className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-semibold"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={deletingApk}
                          onClick={handleConfirmDeleteApk}
                          className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{deletingApk ? 'Excluindo...' : 'Sim, Excluir'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {apkFeedback && (
                    <p
                      className={`text-xs font-medium ${
                        apkFeedback.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {apkFeedback.text}
                    </p>
                  )}
                </div>
              )}

              {/* Segurança / Alterar Minha Senha (PIN) */}
              <form
                onSubmit={handleChangeOwnPin}
                className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                      Segurança / Trocar Minha Senha (PIN)
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Atualize sua senha de acesso quando desejar.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Senha Atual
                    </label>
                    <input
                      type="password"
                      maxLength={20}
                      placeholder="••••"
                      value={currentPinInput}
                      onChange={e => setCurrentPinInput(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white tracking-widest focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Nova Senha
                    </label>
                    <input
                      type="password"
                      maxLength={20}
                      placeholder="Mín. 4 dígitos"
                      value={newPinInput}
                      onChange={e => setNewPinInput(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white tracking-widest focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Confirmar Nova
                    </label>
                    <input
                      type="password"
                      maxLength={20}
                      placeholder="Repita a senha"
                      value={confirmPinInput}
                      onChange={e => setConfirmPinInput(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white tracking-widest focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>

                {pinChangeFeedback && (
                  <p
                    className={`text-xs font-medium ${
                      pinChangeFeedback.ok
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {pinChangeFeedback.text}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={changingPin}
                    className="px-4 py-2 bg-slate-900 dark:bg-amber-600 hover:bg-slate-800 dark:hover:bg-amber-700 disabled:opacity-60 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{changingPin ? 'Salvando...' : 'Atualizar Minha Senha'}</span>
                  </button>
                </div>
              </form>

              {/* Admin Member PIN Unlock (11 95329-2570 only) */}
              {isAdmin && onApprovePinReset && otherMembers.length > 0 && (
                <div className="p-4 rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/20 space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                        Liberar Redefinição de Senha de Membro (Admin)
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Se algum membro esqueceu o PIN, libere a conta para ele cadastrar uma nova senha ao entrar.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                    <select
                      value={selectedResetPhone}
                      onChange={e => setSelectedResetPhone(e.target.value)}
                      className="flex-1 px-3 py-2.5 bg-white dark:bg-slate-800 border border-amber-200 dark:border-amber-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">Selecione um membro...</option>
                      {otherMembers.map(m => (
                        <option key={m.id} value={m.phone}>
                          {m.name} ({m.phone})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!selectedResetPhone || approvingReset}
                      onClick={handleAdminUnlockMemberPin}
                      className="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 shadow-sm"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>{approvingReset ? 'Liberando...' : 'Liberar Nova Senha'}</span>
                    </button>
                  </div>

                  {adminResetFeedback && (
                    <p
                      className={`text-xs font-medium ${
                        adminResetFeedback.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {adminResetFeedback.text}
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {/* TAB 2: LEMBRETES PUSH */}
          {activeTab === 'reminders' && (
            <div className="space-y-4">
              {/* Device Push Activation */}
              <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                      <span>Notificações Push neste Aparelho</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          notificationStatus === 'granted'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {notificationStatus === 'granted' ? 'Ativo' : 'Pendente'}
                      </span>
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Receba avisos de novas dívidas, pagamentos e cobranças direto na barra do sistema.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={
                    notificationStatus === 'granted'
                      ? handleSendTestPush
                      : handleRequestNotification
                  }
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shrink-0"
                >
                  {notificationStatus === 'granted' ? 'Enviar Push de Teste' : 'Ativar Push Agora'}
                </button>
              </div>

              {/* Automatic Billing Rules */}
              {onSaveAutoReminder && (
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                      Cobrança Automática de Devedores
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Configure a periodicidade e quais dívidas recebem lembretes automáticos.
                    </p>
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        Notificação Automática
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {autoEnabled
                          ? 'Ativa — enviando conforme frequência abaixo'
                          : 'Pausada — apenas envios manuais'}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoEnabled}
                      disabled={savingAuto}
                      onClick={() => handleSaveReminderConfig(!autoEnabled)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                        autoEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                          autoEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      Frequência do Lembrete
                    </label>
                    <select
                      value={frequencyHours}
                      onChange={e => setFrequencyHours(Number(e.target.value))}
                      className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value={24}>A cada 24 horas (Diário)</option>
                      <option value={72}>A cada 3 dias</option>
                      <option value={168}>A cada 7 dias (Semanal)</option>
                    </select>
                  </div>

                  <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlyNearOrOverdue}
                        onChange={e => setOnlyNearOrOverdue(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>Apenas dívidas vencidas ou a vencer em até 3 dias</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeUnconfirmed}
                        onChange={e => setIncludeUnconfirmed(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>Incluir dívidas aguardando confirmação</span>
                    </label>
                  </div>

                  {autoReminderConfig?.lastRunAt && (
                    <p className="text-[11px] text-slate-400">
                      Último envio automático:{' '}
                      {new Date(autoReminderConfig.lastRunAt).toLocaleString('pt-BR')}
                    </p>
                  )}

                  {reminderFeedback && (
                    <p
                      className={`text-xs font-medium ${
                        reminderFeedback.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {reminderFeedback.text}
                    </p>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingAuto}
                      onClick={() => handleSaveReminderConfig(autoEnabled)}
                      className="min-h-[40px] px-4 py-2 bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{savingAuto ? 'Salvando...' : 'Salvar Regra Automática'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: PERMISSÕES */}
          {activeTab === 'permissions' && (
            <div className="space-y-3.5">
              {/* Quick Authorize All Banner */}
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                      Autorizar tudo de uma vez
                    </div>
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                      Libere Push, Câmera, Localização, Telefone, Fotos e Contatos em um clique.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={requestingAll}
                  onClick={handleRequestAll}
                  className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-sm whitespace-nowrap shrink-0"
                >
                  {requestingAll ? 'Solicitando...' : 'Ativar Todas Agora'}
                </button>
              </div>

              {permFeedback && (
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-800 dark:text-blue-200">
                  {permFeedback}
                </div>
              )}

              {/* 1. Notificações Push */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white p-0.5 border border-slate-200 dark:border-slate-700 shadow-xs flex items-center justify-center shrink-0 overflow-hidden">
                    <img src={APP_LOGO} alt="TeDevo" className="w-full h-full object-contain" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                      <span>Notificações Push</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          notificationStatus === 'granted'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {notificationStatus === 'granted' ? 'Ativadas' : 'Pendente'}
                      </span>
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Receba avisos instantâneos e lembretes de cobrança no celular.
                    </p>
                  </div>
                </div>
                <div className="w-full sm:w-auto shrink-0">
                  {notificationStatus !== 'granted' ? (
                    <button
                      type="button"
                      onClick={handleRequestNotification}
                      className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-sm whitespace-nowrap"
                    >
                      Permitir Push
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSendTestPush}
                      className="w-full sm:w-auto px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-sm whitespace-nowrap"
                    >
                      {pushTestSent ? 'Testar Novamente' : 'Enviar Push de Teste'}
                    </button>
                  )}
                </div>
              </div>

              {/* 2. Contatos */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-950/60 text-sky-600 flex items-center justify-center shrink-0">
                    <Contact className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                      <span>Contatos</span>
                      {contactsStatus === 'granted' && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                          Autorizado
                        </span>
                      )}
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Importe nome e telefone da sua agenda para cadastrar pessoas.
                    </p>
                    {importedContactInfo && (
                      <p className="text-[11px] font-semibold text-sky-600 mt-1">
                        Importado: {importedContactInfo}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRequestContacts}
                  className="w-full sm:w-auto px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-semibold shadow-sm whitespace-nowrap shrink-0"
                >
                  Autorizar Contatos
                </button>
              </div>

              {/* 3. Câmera */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-3">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-teal-100 dark:bg-teal-950/60 text-teal-600 flex items-center justify-center shrink-0">
                      <Camera className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                        <span>Câmera (Fotos e Comprovantes)</span>
                        {cameraStatus === 'granted' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                            Ativa
                          </span>
                        )}
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Tire fotos de perfil, notas fiscais e comprovantes de Pix.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleCamera}
                    className="w-full sm:w-auto px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-sm whitespace-nowrap shrink-0"
                  >
                    {cameraActive ? 'Fechar Câmera' : 'Autorizar / Testar Câmera'}
                  </button>
                </div>

                {cameraActive && (
                  <div className="mt-3 p-3 bg-slate-900 rounded-2xl text-center space-y-2">
                    <video
                      ref={videoRef}
                      playsInline
                      autoPlay
                      className="w-full max-h-52 rounded-xl bg-black object-cover mx-auto"
                    />
                    <button
                      type="button"
                      onClick={handleCapturePhoto}
                      className="px-4 py-2 bg-white text-slate-900 font-bold rounded-xl text-xs shadow-md"
                    >
                      Capturar Foto
                    </button>
                  </div>
                )}

                {cameraPhoto && (
                  <div className="mt-2 flex items-center gap-3 p-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                    <img src={cameraPhoto} alt="Comprovante" className="w-12 h-12 object-cover rounded-lg" />
                    <span className="text-[11px] text-slate-700 dark:text-slate-300 font-medium">
                      Foto capturada com sucesso!
                    </span>
                  </div>
                )}
              </div>

              {/* 4. Localização */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 flex items-center justify-center shrink-0">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                      <span>Localização (GPS)</span>
                      {locationStatus === 'granted' && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                          Autorizada
                        </span>
                      )}
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Habilita localização para registros presenciais.
                    </p>
                    {locationCoords && (
                      <p className="text-[11px] font-mono text-blue-600 mt-1">
                        Coordenadas: {locationCoords}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRequestLocation}
                  className="w-full sm:w-auto px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-sm whitespace-nowrap shrink-0"
                >
                  {locationStatus === 'granted' ? 'Localização Ativa' : 'Autorizar Localização'}
                </button>
              </div>

              {/* 5. Telefone */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-cyan-100 dark:bg-cyan-950/60 text-cyan-600 flex items-center justify-center shrink-0">
                    <Phone className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                      <span>Telefone</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                        {phoneAuthorized ? 'Ativo' : 'Configurado'}
                      </span>
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Conta vinculada ao número {currentUser.phone}.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPhoneAuthorized(true);
                    setPermFeedback('Permissão de telefone ativa no aplicativo.');
                  }}
                  className="w-full sm:w-auto px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl text-xs font-semibold shadow-sm whitespace-nowrap shrink-0"
                >
                  Telefone Ativo
                </button>
              </div>

              {/* 6. Fotos e Arquivos */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                      Fotos e Arquivos (Galeria)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Anexe fotos de perfil, comprovantes de Pix ou PDFs.
                    </p>
                    {selectedFile && (
                      <p className="text-[11px] font-semibold text-purple-600 mt-1">
                        Arquivo: {selectedFile}
                      </p>
                    )}
                  </div>
                </div>
                <label className="w-full sm:w-auto px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-semibold shadow-sm whitespace-nowrap cursor-pointer text-center shrink-0">
                  <span>Selecionar Foto</span>
                  <input type="file" onChange={handleFileUpload} className="hidden" accept="image/*,.pdf" />
                </label>
              </div>

              {/* 7. Microfone */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-3">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 flex items-center justify-center shrink-0">
                      <Mic className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                        Microfone (Notas de Voz)
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Grave áudios explicativos sobre cobranças ou acertos.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleAudioRecording}
                    className={`w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-semibold shadow-sm whitespace-nowrap flex items-center justify-center gap-1.5 text-white shrink-0 ${
                      audioRecording ? 'bg-rose-600 animate-pulse' : 'bg-indigo-600 hover:bg-indigo-700'
                    }`}
                  >
                    {audioRecording ? (
                      <>
                        <Square className="w-3.5 h-3.5" />
                        <span>Parar Gravação</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>Testar Microfone</span>
                      </>
                    )}
                  </button>
                </div>

                {audioUrl && (
                  <div className="mt-2 p-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                    <audio controls src={audioUrl} className="h-8 w-full max-w-xs" />
                    <span className="text-[11px] text-emerald-600 font-bold shrink-0">Gravado</span>
                  </div>
                )}
              </div>

              {/* 8. Agenda */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center shrink-0">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                      Agenda (Lembretes de Vencimento)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Exporte datas de cobrança para o calendário do telefone.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleExportToCalendar}
                  className="w-full sm:w-auto px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold shadow-sm whitespace-nowrap shrink-0"
                >
                  {calendarSaved ? 'Exportado p/ Agenda' : 'Adicionar à Agenda'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Pinned Footer */}
        <div className="p-3.5 sm:p-4 border-t border-slate-100 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900 flex items-center justify-between text-xs text-slate-500">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="text-[11px]">Todas as configurações centralizadas no TeDevo</span>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            className="px-5 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-sm"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
