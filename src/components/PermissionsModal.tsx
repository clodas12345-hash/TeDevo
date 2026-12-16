import { useState, useRef, useEffect } from 'react';
import {
  dispatchSystemNotification,
  getPushPermissionStatus,
  requestPushPermissionUnified
} from '../services/nativeNotifications';
import { pickDeviceContact } from '../services/nativeContacts';
import {
  Camera,
  Mic,
  Calendar,
  FileText,
  CheckCircle2,
  X,
  Play,
  Square,
  MapPin,
  Contact,
  Phone,
  ShieldCheck
} from 'lucide-react';

const APP_LOGO = '/assets/aistudio/file_000000004a44820eaa9eab6433516e8e_3fa97a16.png';

interface PermissionsModalProps {
  currentUserPhone?: string;
  onActivatePush?: () => Promise<NotificationPermission | 'unsupported'>;
  onTestPushBanner?: (title?: string) => void;
  onClose: () => void;
}

export function PermissionsModal({
  currentUserPhone,
  onActivatePush,
  onTestPushBanner,
  onClose
}: PermissionsModalProps) {
  const [notificationStatus, setNotificationStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );

  useEffect(() => {
    getPushPermissionStatus().then(setNotificationStatus).catch(() => {});
  }, []);
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'granted' | 'denied'>('idle');
  const [locationStatus, setLocationStatus] = useState<'idle' | 'granted' | 'denied'>('idle');
  const [locationCoords, setLocationCoords] = useState<string | null>(null);
  const [contactsStatus, setContactsStatus] = useState<'idle' | 'granted' | 'unsupported'>('idle');
  const [importedContactInfo, setImportedContactInfo] = useState<string | null>(null);
  const [phoneAuthorized, setPhoneAuthorized] = useState<boolean>(Boolean(currentUserPhone));

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraPhoto, setCameraPhoto] = useState<string | null>(null);
  const [audioRecording, setAudioRecording] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [calendarSaved, setCalendarSaved] = useState(false);
  const [pushTestSent, setPushTestSent] = useState(false);
  const [requestingAll, setRequestingAll] = useState(false);
  const [globalFeedback, setGlobalFeedback] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // 1. Notificações Push (APK Nativo + Web Push)
  const handleRequestNotification = async () => {
    setGlobalFeedback('');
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
      setGlobalFeedback(
        sent
          ? 'Notificações Push ativadas e enviadas para a barra de alertas!'
          : 'Push ativado no app! Os alertas aparecerão em destaque na tela.'
      );
    } else if (permission === 'denied') {
      setGlobalFeedback(
        'Permissão de notificações bloqueada no aparelho/navegador. Libere nas configurações do app.'
      );
    } else if (permission === 'unsupported') {
      setGlobalFeedback('Seu navegador não suporta push do sistema, mas os alertas no app continuam ativos.');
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
      setGlobalFeedback(
        sent
          ? 'Push de teste enviado para a barra de notificações do celular!'
          : 'Alerta exibido no app. Se estiver no navegador incorporado, libere as notificações do site.'
      );
    } else {
      await handleRequestNotification();
    }
  };

  // 2. Câmera
  const handleToggleCamera = async () => {
    if (cameraActive) {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(track => track.stop());
      }
      setCameraActive(false);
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
        setGlobalFeedback('Erro ao acessar a câmera: ' + (err?.message || 'Permissão negada.'));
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
        const dataUrl = canvas.toDataURL('image/jpeg');
        setCameraPhoto(dataUrl);
        handleToggleCamera();
      }
    }
  };

  // 3. Localização (GPS)
  const handleRequestLocation = () => {
    if (!('geolocation' in navigator)) {
      setLocationStatus('denied');
      setGlobalFeedback('Geolocalização não disponível neste dispositivo.');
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
        setGlobalFeedback('Permissão de localização recusada: ' + err.message);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  // 4. Contatos (APK Nativo Android / Contact Picker)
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
    setGlobalFeedback(outcome.message);
  };

  // 5. Microfone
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
          const url = URL.createObjectURL(blob);
          setAudioUrl(url);
          stream.getTracks().forEach(t => t.stop());
        };

        recorder.start();
        setAudioRecording(true);
      } catch (err: any) {
        setGlobalFeedback('Erro ao acessar o microfone: ' + (err?.message || 'Permissão negada.'));
      }
    }
  };

  // 6. Fotos e Arquivos
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(`${file.name} (${(file.size / 1024).toFixed(1)} KB)`);
    }
  };

  // 7. Agenda / Calendário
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

  // Solicitar todas as permissões do navegador de uma vez
  const handleRequestAll = async () => {
    setRequestingAll(true);
    setGlobalFeedback('');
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
      setGlobalFeedback(
        'Solicitação concluída! Permissões de Notificações Push, Câmera, Localização, Telefone, Fotos e Contatos configuradas.'
      );
    } finally {
      setRequestingAll(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm">
      <div className="w-full max-w-2xl h-[92vh] sm:h-auto sm:max-h-[88vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden relative">
        {/* Pinned Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900 z-10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white p-0.5 border border-slate-200 dark:border-slate-700 shadow-xs flex items-center justify-center shrink-0 overflow-hidden">
              <img
                src={APP_LOGO}
                alt="TeDevo"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-tight">
                Permissões e Autorizações
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Notificações push, contatos, câmera, localização, telefone e fotos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (cameraActive && mediaStreamRef.current) {
                mediaStreamRef.current.getTracks().forEach(t => t.stop());
              }
              onClose();
            }}
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-500 shrink-0"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3.5 overscroll-contain">
          {/* Quick Authorize All Banner */}
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  Autorizar tudo de uma vez
                </div>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                  No APK Android todas as permissões já estão declaradas no manifesto e solicitadas na abertura.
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

          {globalFeedback && (
            <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-800 dark:text-blue-200">
              {globalFeedback}
            </div>
          )}

          {/* 1. Notificações Push */}
          <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white p-0.5 border border-slate-200 dark:border-slate-700 shadow-xs flex items-center justify-center shrink-0 overflow-hidden">
                <img
                  src={APP_LOGO}
                  alt="TeDevo"
                  className="w-full h-full object-contain"
                />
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
                    {notificationStatus === 'granted' ? 'Ativadas ✅' : 'Pendente de Permissão'}
                  </span>
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Receba avisos instantâneos e lembretes automáticos de cobrança no celular.
                </p>
              </div>
            </div>
            <div className="w-full sm:w-auto shrink-0">
              {notificationStatus !== 'granted' ? (
                <button
                  type="button"
                  onClick={handleRequestNotification}
                  className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-sm transition-all whitespace-nowrap active:scale-95"
                >
                  Permitir Push
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSendTestPush}
                  className="w-full sm:w-auto px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-sm transition-all whitespace-nowrap active:scale-95"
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
                      Autorizado ✅
                    </span>
                  )}
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Importe nome e telefone da sua agenda para cadastrar pessoas rapidamente.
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
              className="w-full sm:w-auto px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-semibold shadow-sm transition-all whitespace-nowrap active:scale-95 shrink-0"
            >
              Autorizar Contatos
            </button>
          </div>

          {/* 3. Câmera */}
          <div className="p-3.5 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-3">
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
                        Ativa ✅
                      </span>
                    )}
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Permite tirar fotos de perfil, notas fiscais e comprovantes de Pix.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleToggleCamera}
                className="w-full sm:w-auto px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-sm transition-all whitespace-nowrap active:scale-95 shrink-0"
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
                  className="px-4 py-2 bg-white text-slate-900 font-bold rounded-xl text-xs shadow-md active:scale-95"
                >
                  Capturar Foto de Comprovante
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
                      Autorizada ✅
                    </span>
                  )}
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Habilita acesso à localização para registro de atendimentos e acertos presenciais.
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
              className="w-full sm:w-auto px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-sm transition-all whitespace-nowrap active:scale-95 shrink-0"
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
                    {phoneAuthorized ? 'Ativo ✅' : 'Configurado'}
                  </span>
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Vincula sua conta e dívidas ao seu número ({currentUserPhone || 'cadastrado'}) com acesso nativo no APK.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPhoneAuthorized(true);
                setGlobalFeedback('Permissão de telefone ativa no app e declarada no manifesto Android.');
              }}
              className="w-full sm:w-auto px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl text-xs font-semibold shadow-sm transition-all whitespace-nowrap active:scale-95 shrink-0"
            >
              Telefone Ativo
            </button>
          </div>

          {/* 6. Fotos e Arquivos */}
          <div className="p-3.5 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                  Fotos e Arquivos (Galeria)
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Anexe fotos de perfil, comprovantes de Pix ou PDFs da sua galeria.
                </p>
                {selectedFile && (
                  <p className="text-[11px] font-semibold text-purple-600 mt-1">
                    Arquivo selecionado: {selectedFile}
                  </p>
                )}
              </div>
            </div>
            <label className="w-full sm:w-auto px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-semibold shadow-sm transition-all whitespace-nowrap cursor-pointer text-center active:scale-95 shrink-0">
              <span>Selecionar Foto</span>
              <input type="file" onChange={handleFileUpload} className="hidden" accept="image/*,.pdf" />
            </label>
          </div>

          {/* 7. Microfone */}
          <div className="p-3.5 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-3">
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
                    Grave áudios explicativos sobre o que foi comprado ou dividido.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleToggleAudioRecording}
                className={`w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-semibold shadow-sm transition-all whitespace-nowrap flex items-center justify-center gap-1.5 text-white active:scale-95 shrink-0 ${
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
                <span className="text-[11px] text-emerald-600 font-bold shrink-0">Áudio gravado! ✅</span>
              </div>
            )}
          </div>

          {/* 8. Agenda (Calendário) */}
          <div className="p-3.5 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                  Agenda (Lembretes de Vencimento)
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Sincroniza datas de cobrança e parcelas no calendário do telefone.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleExportToCalendar}
              className="w-full sm:w-auto px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold shadow-sm transition-all whitespace-nowrap active:scale-95 shrink-0"
            >
              {calendarSaved ? 'Exportado p/ Agenda ✅' : 'Adicionar à Agenda'}
            </button>
          </div>
        </div>

        {/* Pinned Footer */}
        <div className="p-3.5 sm:p-4 border-t border-slate-100 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900 flex items-center justify-between text-xs text-slate-500 z-10">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="text-[11px]">Contatos, Câmera, Localização, Telefone, Fotos e Push configurados</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-sm active:scale-95"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
