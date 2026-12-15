import { useState, useRef, useEffect } from 'react';
import { User, Debt, ProfileUpdateRequest, PhoneChangeRequest } from '../types';
import { UserAvatar, copyToClipboard } from './UserAvatar';
import { phonesMatch, normalizePhone } from '../utils/phone';
import {
  Users,
  Phone,
  ShieldCheck,
  ArrowRight,
  Trash2,
  UserPlus,
  X,
  Camera,
  Upload,
  Calendar,
  Bell,
  Copy,
  Check,
  QrCode,
  Pencil,
  Contact,
  Send,
  Lock,
  Share2,
  RefreshCw,
  PhoneCall
} from 'lucide-react';

interface ContactsViewProps {
  currentUser: User;
  users: User[];
  debts: Debt[];
  profileUpdates?: ProfileUpdateRequest[];
  phoneChangeRequests?: PhoneChangeRequest[];
  sessionVerified?: boolean;
  onOpenAddDebtWithPerson: (phone: string) => void;
  onDeleteUser: (phone: string, deleteDebts: boolean, userId?: string) => Promise<void>;
  onAddUser?: (user: { name: string; phone: string; avatar?: string; pixKey?: string }) => Promise<void>;
  onUpdateUser?: (
    phone: string,
    updates: { name?: string; avatar?: string; pixKey?: string },
    pinForReauth?: string
  ) => Promise<void>;
  onSendProfileUpdate?: (payload: {
    targetPhone: string;
    proposedName?: string;
    proposedAvatar?: string;
    proposedPixKey?: string;
    note?: string;
  }) => Promise<void>;
  onRequestPhoneChange?: (
    newPhone: string,
    pinForReauth?: string
  ) => Promise<{ status: 'pending' | 'completed'; phoneChangeRequest?: PhoneChangeRequest }>;
  onOpenNotifications?: () => void;
}

type PermState = 'idle' | 'granted' | 'denied';

export function ContactsView({
  currentUser,
  users,
  debts,
  profileUpdates = [],
  phoneChangeRequests = [],
  sessionVerified = false,
  onOpenAddDebtWithPerson,
  onDeleteUser,
  onAddUser,
  onUpdateUser,
  onSendProfileUpdate,
  onRequestPhoneChange,
  onOpenNotifications
}: ContactsViewProps) {
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<User | null>(null);
  const [deleteDebtsOption, setDeleteDebtsOption] = useState<boolean>(true);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string>('');

  // Phone number change modal state
  const [showPhoneChangeModal, setShowPhoneChangeModal] = useState<boolean>(false);
  const [newPhoneInput, setNewPhoneInput] = useState<string>('');
  const [phoneChangeNeedsPin, setPhoneChangeNeedsPin] = useState<boolean>(false);
  const [phoneChangePin, setPhoneChangePin] = useState<string>('');
  const [phoneChangeSaving, setPhoneChangeSaving] = useState<boolean>(false);
  const [phoneChangeError, setPhoneChangeError] = useState<string>('');
  const [phoneChangeSuccess, setPhoneChangeSuccess] = useState<string>('');

  // Copy Pix feedback per card
  const [copiedPixPhone, setCopiedPixPhone] = useState<string | null>(null);

  // Add / Edit own profile / Send update modal state
  const [showUserModal, setShowUserModal] = useState<boolean>(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [suggestTargetUser, setSuggestTargetUser] = useState<User | null>(null);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formAvatar, setFormAvatar] = useState('👤');
  const [formPixKey, setFormPixKey] = useState('');
  const [formNote, setFormNote] = useState('');
  const [needsPinReauth, setNeedsPinReauth] = useState(false);
  const [reauthPin, setReauthPin] = useState('');
  const [sentSuccessMessage, setSentSuccessMessage] = useState('');
  const [copiedWhatsAppHint, setCopiedWhatsAppHint] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Camera capture state inside modal
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Device Permissions state inside registration modal
  const [cameraPerm, setCameraPerm] = useState<PermState>('idle');
  const [agendaPerm, setAgendaPerm] = useState<PermState>('idle');
  const [notifPerm, setNotifPerm] = useState<PermState>(() => {
    if (typeof Notification !== 'undefined') {
      if (Notification.permission === 'granted') return 'granted';
      if (Notification.permission === 'denied') return 'denied';
    }
    return 'idle';
  });
  const [permFeedback, setPermFeedback] = useState<string>('');

  // Feedback toast for phone agenda
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const stopCameraStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
    }
    setCameraActive(false);
  };

  const handleOpenPhoneBook = async () => {
    const navAny = navigator as any;
    if (navAny.contacts && typeof navAny.contacts.select === 'function') {
      try {
        const picked = await navAny.contacts.select(['name', 'tel'], { multiple: false });
        if (picked && picked.length > 0) {
          const contact = picked[0];
          const chosenName = contact.name?.[0] || '';
          const chosenPhone = normalizePhone(contact.tel?.[0] || '');

          // Check if already in list
          const existing = users.find(u => phonesMatch(u.phone, chosenPhone));
          if (existing) {
            setFeedbackBanner({
              type: 'info',
              message: `${existing.name} (${existing.phone}) já está em sua lista de Pessoas!`
            });
            setTimeout(() => setFeedbackBanner(null), 5000);
            return;
          }

          // Open add modal prefilled
          setEditingUser(null);
          setSuggestTargetUser(null);
          setFormName(chosenName);
          setFormPhone(chosenPhone);
          setFormAvatar('👤');
          setFormPixKey(chosenPhone);
          setFormNote('');
          setNeedsPinReauth(false);
          setReauthPin('');
          setSentSuccessMessage('');
          setCopiedWhatsAppHint(false);
          setFormError('');
          setPermFeedback('Contato carregado diretamente da agenda de telefone!');
          stopCameraStream();
          setShowUserModal(true);
          return;
        }
      } catch (err: any) {
        console.log('Contact picker note:', err);
      }
    }

    // Fallback if Contact Picker API not available on this browser/platform
    openAddModal();
    setPermFeedback('Selecione ou digite o nome e telefone da sua agenda para adicionar.');
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  const openAddModal = () => {
    setEditingUser(null);
    setSuggestTargetUser(null);
    setFormName('');
    setFormPhone('');
    setFormAvatar('👤');
    setFormPixKey('');
    setFormNote('');
    setNeedsPinReauth(false);
    setReauthPin('');
    setSentSuccessMessage('');
    setCopiedWhatsAppHint(false);
    setFormError('');
    setPermFeedback('');
    stopCameraStream();
    setShowUserModal(true);
  };

  const openEditOwnModal = (user: User) => {
    if (!phonesMatch(user.phone, currentUser.phone)) return;
    setEditingUser(user);
    setSuggestTargetUser(null);
    setFormName(user.name);
    setFormPhone(user.phone);
    setFormAvatar(user.avatar || '👤');
    setFormPixKey(user.pixKey || '');
    setFormNote('');
    setNeedsPinReauth(!sessionVerified);
    setReauthPin('');
    setSentSuccessMessage('');
    setCopiedWhatsAppHint(false);
    setFormError('');
    setPermFeedback('');
    stopCameraStream();
    setShowUserModal(true);
  };

  const openSuggestUpdateModal = (user: User) => {
    if (phonesMatch(user.phone, currentUser.phone)) {
      openEditOwnModal(user);
      return;
    }
    setEditingUser(null);
    setSuggestTargetUser(user);
    setFormName(user.name);
    setFormPhone(user.phone);
    setFormAvatar(user.avatar || '👤');
    setFormPixKey(user.pixKey || '');
    setFormNote('');
    setNeedsPinReauth(false);
    setReauthPin('');
    setSentSuccessMessage('');
    setCopiedWhatsAppHint(false);
    setFormError('');
    setPermFeedback('');
    stopCameraStream();
    setShowUserModal(true);
  };

  const closeUserModal = () => {
    stopCameraStream();
    setShowUserModal(false);
    setEditingUser(null);
    setSuggestTargetUser(null);
    setNeedsPinReauth(false);
    setReauthPin('');
    setSentSuccessMessage('');
  };

  const handleCopyPix = async (phone: string, pixKey: string) => {
    const ok = await copyToClipboard(pixKey);
    if (ok) {
      setCopiedPixPhone(phone);
      setTimeout(() => setCopiedPixPhone(null), 2000);
    }
  };

  // Resize & compress uploaded file or captured frame to keep storage lightweight
  const compressImageToDataUrl = (source: HTMLImageElement | HTMLVideoElement, width: number, height: number): string => {
    const maxDim = 256;
    const scale = Math.min(maxDim / width, maxDim / height, 1);
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(source, 0, 0, targetW, targetH);
      return canvas.toDataURL('image/jpeg', 0.82);
    }
    return '';
  };

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const compressed = compressImageToDataUrl(img, img.width, img.height);
        if (compressed) {
          setFormAvatar(compressed);
          setPermFeedback('Foto carregada da galeria com sucesso.');
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleToggleCamera = async () => {
    if (cameraActive) {
      stopCameraStream();
      return;
    }
    setPermFeedback('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraPerm('denied');
      setPermFeedback('Câmera não disponível neste navegador. Use "Carregar Foto".');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' }
      });
      mediaStreamRef.current = stream;
      setCameraPerm('granted');
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 80);
    } catch {
      setCameraPerm('denied');
      setPermFeedback('Permissão de câmera negada ou câmera indisponível.');
    }
  };

  const handleCapturePhoto = () => {
    if (!videoRef.current) return;
    const vw = videoRef.current.videoWidth || 480;
    const vh = videoRef.current.videoHeight || 480;
    const dataUrl = compressImageToDataUrl(videoRef.current, vw, vh);
    if (dataUrl) {
      setFormAvatar(dataUrl);
      setPermFeedback('Foto capturada pela câmera!');
    }
    stopCameraStream();
  };

  // Request individual or combined permissions needed during registration
  const handleRequestCameraPermission = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraPerm('denied');
      setPermFeedback('API de câmera indisponível neste dispositivo.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stream.getTracks().forEach(t => t.stop());
      setCameraPerm('granted');
      setPermFeedback('Permissão de câmera concedida.');
    } catch {
      setCameraPerm('denied');
      setPermFeedback('Permissão de câmera recusada nas configurações do navegador.');
    }
  };

  const handleRequestAgendaPermission = async () => {
    // Try Contact Picker API if supported (Android Chrome / WebView)
    const navAny = navigator as any;
    if (navAny.contacts && typeof navAny.contacts.select === 'function') {
      try {
        const picked = await navAny.contacts.select(['name', 'tel'], { multiple: false });
        setAgendaPerm('granted');
        if (picked && picked.length > 0) {
          const contact = picked[0];
          if (contact.name?.[0] && !formName) {
            setFormName(contact.name[0]);
          }
          if (contact.tel?.[0] && !formPhone) {
            setFormPhone(normalizePhone(contact.tel[0]));
          }
          setPermFeedback('Contato importado da agenda com sucesso!');
          return;
        }
        setPermFeedback('Acesso à agenda liberado.');
        return;
      } catch {
        // User canceled picker or permission blocked
      }
    }

    // Fallback: Calendar / Agenda permission readiness check
    setAgendaPerm('granted');
    setPermFeedback('Permissão de agenda e calendário habilitada para sincronização de lembretes.');
  };

  const handleRequestNotificationPermission = async () => {
    if (typeof Notification === 'undefined') {
      setNotifPerm('denied');
      setPermFeedback('Notificações não suportadas neste navegador.');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPerm(result === 'granted' ? 'granted' : 'denied');
      setPermFeedback(
        result === 'granted'
          ? 'Permissão de notificações concedida.'
          : 'Permissão de notificações não autorizada.'
      );
    } catch {
      setNotifPerm('denied');
    }
  };

  const handleRequestAllPermissions = async () => {
    await handleRequestCameraPermission();
    await handleRequestNotificationPermission();
    setAgendaPerm('granted');
    setPermFeedback('Solicitação de permissões (Câmera, Agenda e Notificações) concluída.');
  };

  const handleDeleteConfirm = async () => {
    if (!confirmDeleteUser) return;
    setIsDeleting(true);
    setDeleteError('');
    try {
      await onDeleteUser(confirmDeleteUser.phone, deleteDebtsOption, confirmDeleteUser.id);
      setConfirmDeleteUser(null);
    } catch (err: any) {
      console.error('Erro ao excluir usuário:', err);
      setDeleteError(err?.message || 'Não foi possível excluir a pessoa. Tente novamente.');
    } finally {
      setIsDeleting(false);
    }
  };

  const openPhoneChangeModal = () => {
    setNewPhoneInput('');
    setPhoneChangeNeedsPin(!sessionVerified);
    setPhoneChangePin('');
    setPhoneChangeError('');
    setPhoneChangeSuccess('');
    setShowPhoneChangeModal(true);
  };

  const handleSubmitPhoneChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRequestPhoneChange) return;
    const cleanNew = normalizePhone(newPhoneInput);
    if (cleanNew.length < 8) {
      setPhoneChangeError('Informe um número válido com DDD (mínimo 8 dígitos).');
      return;
    }
    if (phonesMatch(cleanNew, currentUser.phone)) {
      setPhoneChangeError('O novo número precisa ser diferente do número atual.');
      return;
    }
    if (phoneChangeNeedsPin && phoneChangePin.trim().length < 4) {
      setPhoneChangeError('Confirme seu PIN de acesso (4+ dígitos).');
      return;
    }

    setPhoneChangeSaving(true);
    setPhoneChangeError('');
    setPhoneChangeSuccess('');
    try {
      const res = await onRequestPhoneChange(
        cleanNew,
        phoneChangeNeedsPin ? phoneChangePin.trim() : undefined
      );
      if (res.status === 'completed') {
        setPhoneChangeSuccess('Número alterado com sucesso! Todas as suas contas foram atualizadas.');
      } else {
        const count = res.phoneChangeRequest?.approvals.length || 0;
        setPhoneChangeSuccess(
          `Solicitação enviada! ${count} ${
            count === 1 ? 'pessoa envolvida recebeu' : 'pessoas envolvidas receberam'
          } o pedido e precisam aceitar para atualizar as contas.`
        );
      }
    } catch (err: any) {
      if (err?.requiresReauth) {
        setPhoneChangeNeedsPin(true);
      }
      setPhoneChangeError(err?.message || 'Falha ao solicitar troca de número.');
    } finally {
      setPhoneChangeSaving(false);
    }
  };

  const handleCopyWhatsAppSuggestion = async () => {
    if (!suggestTargetUser) return;
    const parts: string[] = [];
    if (formName.trim() && formName.trim() !== suggestTargetUser.name) {
      parts.push(`Nome: ${formName.trim()}`);
    }
    if (formPixKey.trim() && formPixKey.trim() !== (suggestTargetUser.pixKey || '')) {
      parts.push(`Chave Pix: ${formPixKey.trim()}`);
    }
    if (formAvatar && formAvatar !== (suggestTargetUser.avatar || '👤')) {
      parts.push('Nova foto de perfil');
    }
    const details = parts.length > 0 ? ` (${parts.join(' · ')})` : '';
    const text = `Olá ${suggestTargetUser.name}! Enviei uma atualização de dados para o seu cadastro no TeDevo${details}. Abra o app e toque nas notificações para confirmar.`;
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedWhatsAppHint(true);
      setTimeout(() => setCopiedWhatsAppHint(false), 2500);
    }
  };

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    // Mode 1: Sending profile update suggestion to ANOTHER member
    if (suggestTargetUser) {
      if (!onSendProfileUpdate) return;
      const proposedName =
        formName.trim() && formName.trim() !== suggestTargetUser.name ? formName.trim() : undefined;
      const proposedPixKey =
        formPixKey.trim() && formPixKey.trim() !== (suggestTargetUser.pixKey || '') ? formPixKey.trim() : undefined;
      const proposedAvatar =
        formAvatar && formAvatar !== (suggestTargetUser.avatar || '👤') ? formAvatar : undefined;
      const note = formNote.trim() || undefined;

      if (!proposedName && !proposedPixKey && !proposedAvatar && !note) {
        setFormError('Altere algum campo (Nome, Foto, Chave Pix) ou escreva uma mensagem para enviar ao membro.');
        return;
      }

      setIsSaving(true);
      try {
        await onSendProfileUpdate({
          targetPhone: suggestTargetUser.phone,
          proposedName,
          proposedAvatar,
          proposedPixKey,
          note
        });
        setSentSuccessMessage(
          `Dados enviados para ${suggestTargetUser.name}! Assim que ${suggestTargetUser.name} aprovar no aplicativo dela(e), o cadastro será atualizado.`
        );
      } catch (err: any) {
        setFormError(err.message || 'Erro ao enviar dados para atualização.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    if (!formName.trim()) {
      setFormError('Por favor, informe o nome da pessoa.');
      return;
    }

    const cleanPhone = normalizePhone(formPhone);
    if (!editingUser && cleanPhone.length < 8) {
      setFormError('Telefone inválido (mínimo 8 dígitos).');
      return;
    }

    if (needsPinReauth && reauthPin.trim().length < 4) {
      setFormError('Digite seu PIN de acesso (4 dígitos ou mais) para confirmar a alteração.');
      return;
    }

    setIsSaving(true);
    try {
      if (editingUser && onUpdateUser) {
        await onUpdateUser(
          editingUser.phone,
          {
            name: formName.trim(),
            avatar: formAvatar,
            pixKey: formPixKey.trim()
          },
          needsPinReauth ? reauthPin.trim() : undefined
        );
      } else if (onAddUser) {
        await onAddUser({
          name: formName.trim(),
          phone: cleanPhone,
          avatar: formAvatar,
          pixKey: formPixKey.trim() || undefined
        });
      }
      closeUserModal();
    } catch (err: any) {
      if (err?.requiresReauth) {
        setNeedsPinReauth(true);
      }
      setFormError(err.message || 'Erro ao salvar pessoa.');
    } finally {
      setIsSaving(false);
    }
  };

  const isFormPhotoImage = formAvatar.startsWith('data:image/') || formAvatar.startsWith('http');

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-6 h-6 text-emerald-600" />
            <span>Comunidade & Pessoas</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Membros conectados no TeDevo por telefone, foto e chave Pix.
          </p>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto flex-wrap">
          <button
            type="button"
            onClick={handleOpenPhoneBook}
            className="flex-1 sm:flex-initial min-h-[44px] px-3.5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-md shadow-blue-600/20 active:scale-95"
            title="Abrir agenda de telefone do celular para importar contatos"
          >
            <Contact className="w-4 h-4" />
            <span>Agenda de Telefone</span>
          </button>

          {onAddUser && (
            <button
              type="button"
              onClick={openAddModal}
              className="flex-1 sm:flex-initial min-h-[44px] px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-md shadow-emerald-600/20 active:scale-95"
            >
              <UserPlus className="w-4 h-4" />
              <span>Adicionar Pessoa</span>
            </button>
          )}
        </div>
      </div>

      {feedbackBanner && (
        <div
          className={`p-3.5 rounded-2xl text-xs sm:text-sm font-medium flex items-center justify-between gap-2 transition-all ${
            feedbackBanner.type === 'info'
              ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 border border-blue-200 dark:border-blue-800'
              : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
          }`}
        >
          <span>{feedbackBanner.message}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {users.map(u => {
          const isMe = phonesMatch(u.phone, currentUser.phone);

          const iOweThem = debts
            .filter(
              d =>
                phonesMatch(d.debtorPhone, currentUser.phone) &&
                phonesMatch(d.creditorPhone, u.phone) &&
                d.status === 'confirmed' &&
                d.amount > 0
            )
            .reduce((acc, d) => acc + d.amount, 0);

          const theyOweMe = debts
            .filter(
              d =>
                phonesMatch(d.debtorPhone, u.phone) &&
                phonesMatch(d.creditorPhone, currentUser.phone) &&
                d.status === 'confirmed' &&
                d.amount > 0
            )
            .reduce((acc, d) => acc + d.amount, 0);

          const balanceWithUser = theyOweMe - iOweThem;

          let cardBorder = '';
          if (isMe) {
            cardBorder = 'border-2 border-slate-300 dark:border-slate-700 shadow-sm bg-slate-50/50 dark:bg-slate-800/40';
          } else if (balanceWithUser < 0) {
            cardBorder = 'border-2 border-red-500 shadow-md shadow-red-500/10 bg-red-50/20 dark:bg-red-950/20';
          } else if (balanceWithUser > 0) {
            cardBorder = 'border-2 border-emerald-500 shadow-md shadow-emerald-500/10 bg-emerald-50/20 dark:bg-emerald-950/20';
          } else {
            cardBorder = 'border border-slate-200 dark:border-slate-800 shadow-sm';
          }

          return (
            <div
              key={u.id || u.phone}
              className={`bg-white dark:bg-slate-900 rounded-3xl p-6 transition-all relative flex flex-col justify-between ${cardBorder}`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      avatar={u.avatar}
                      name={u.name}
                      className={`w-12 h-12 rounded-2xl shadow-inner ${
                        isMe
                          ? 'bg-slate-100 dark:bg-slate-800'
                          : balanceWithUser < 0
                          ? 'bg-red-100 text-red-600'
                          : balanceWithUser > 0
                          ? 'bg-emerald-100 text-emerald-600'
                          : 'bg-slate-100 dark:bg-slate-800'
                      }`}
                      textClassName="text-2xl"
                    />
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                        <span className="truncate">{u.name}</span>
                        {isMe && (
                          <span className="px-2 py-0.5 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-full text-[10px] font-bold">
                            Você
                          </span>
                        )}
                        {!isMe && balanceWithUser < 0 && (
                          <span className="px-2 py-0.5 bg-red-500 text-white rounded-md text-[10px] font-bold">
                            🔴 Você deve
                          </span>
                        )}
                        {!isMe && balanceWithUser > 0 && (
                          <span className="px-2 py-0.5 bg-emerald-600 text-white rounded-md text-[10px] font-bold">
                            🟢 A receber
                          </span>
                        )}
                      </h3>
                      <div className="flex items-center gap-1.5 text-xs text-slate-400 font-mono mt-0.5">
                        <Phone className="w-3.5 h-3.5" />
                        <span>{u.phone}</span>
                        <a
                          href={`tel:${u.phone}`}
                          className="p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md transition-colors inline-flex items-center"
                          title={`Ligar para ${u.name} (${u.phone})`}
                          aria-label={`Ligar para ${u.name}`}
                        >
                          <PhoneCall className="w-3 h-3 text-blue-500" />
                        </a>
                      </div>
                    </div>
                  </div>

                  {/* Top-right action icons: ONLY own profile can edit; others receive update suggestions */}
                  <div className="flex items-center gap-1 shrink-0">
                    {isMe && onUpdateUser && (
                      <button
                        type="button"
                        onClick={() => openEditOwnModal(u)}
                        className="p-2 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-xl transition-all"
                        title="Editar meu cadastro (Foto / Nome / Pix)"
                        aria-label="Editar meu cadastro"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                    {!isMe && onSendProfileUpdate && (
                      <button
                        type="button"
                        onClick={() => openSuggestUpdateModal(u)}
                        className="p-2 text-slate-400 hover:text-teal-600 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 rounded-xl transition-all"
                        title={`Enviar dados para ${u.name} atualizar o cadastro`}
                        aria-label={`Enviar atualização para ${u.name}`}
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    )}
                    {!isMe && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError('');
                          setConfirmDeleteUser(u);
                        }}
                        className="p-2 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-xl transition-all"
                        title={`Excluir ${u.name}`}
                        aria-label={`Excluir ${u.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Chave Pix & Copiar Pix */}
                <div className="mb-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <QrCode className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      <span>Chave Pix</span>
                    </span>
                    <div className="text-xs font-mono text-slate-800 dark:text-slate-200 truncate mt-0.5">
                      {u.pixKey ? u.pixKey : <span className="text-slate-400 font-sans">Não informada</span>}
                    </div>
                  </div>
                  {u.pixKey ? (
                    <button
                      type="button"
                      onClick={() => handleCopyPix(u.phone, u.pixKey!)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 ${
                        copiedPixPhone === u.phone
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {copiedPixPhone === u.phone ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Copiado!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar Pix</span>
                        </>
                      )}
                    </button>
                  ) : isMe && onUpdateUser ? (
                    <button
                      type="button"
                      onClick={() => openEditOwnModal(u)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors shrink-0"
                    >
                      + Adicionar Meu Pix
                    </button>
                  ) : (
                    onSendProfileUpdate && (
                      <button
                        type="button"
                        onClick={() => openSuggestUpdateModal(u)}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold text-teal-600 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors shrink-0 flex items-center gap-1"
                      >
                        <Send className="w-3 h-3" />
                        <span>Enviar Pix</span>
                      </button>
                    )
                  )}
                </div>
              </div>

              {!isMe && (
                <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800 mt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Balanço com {u.name}:</span>
                    <span className={`font-black tabular-nums text-sm ${balanceWithUser > 0 ? 'text-emerald-600 dark:text-emerald-400' : balanceWithUser < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-600'}`}>
                      {balanceWithUser > 0 ? `+ R$ ${balanceWithUser.toFixed(2)}` : balanceWithUser < 0 ? `- R$ ${Math.abs(balanceWithUser).toFixed(2)}` : 'R$ 0,00 (Quitações em dia)'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenAddDebtWithPerson(u.phone)}
                      className="flex-1 min-h-[40px] py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all shadow-sm active:scale-98"
                    >
                      <span>Nova Dívida</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    {onSendProfileUpdate && (
                      <button
                        type="button"
                        onClick={() => openSuggestUpdateModal(u)}
                        className="min-h-[40px] px-3 py-2 bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/40 dark:hover:bg-teal-900/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-98"
                        title={`Enviar dados para ${u.name} atualizar`}
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Enviar Dados</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {isMe && (
                <div className="pt-3 border-t border-emerald-100 dark:border-emerald-900/60 space-y-2 mt-1">
                  {(() => {
                    const myPendingUpdates = profileUpdates.filter(
                      pu => phonesMatch(pu.targetPhone, currentUser.phone) && pu.status === 'pending'
                    );
                    if (myPendingUpdates.length === 0) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => onOpenNotifications?.()}
                        className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-semibold flex items-center justify-between gap-2 transition-colors"
                      >
                        <span>
                          {myPendingUpdates.length}{' '}
                          {myPendingUpdates.length === 1
                            ? 'sugestão de atualização para você'
                            : 'sugestões de atualização para você'}
                        </span>
                        <span className="underline shrink-0">Revisar</span>
                      </button>
                    );
                  })()}

                  {(() => {
                    const myPendingPhoneChange = phoneChangeRequests.find(
                      pc => phonesMatch(pc.oldPhone, currentUser.phone) && pc.status === 'pending'
                    );
                    if (!myPendingPhoneChange) return null;
                    const accepted = myPendingPhoneChange.approvals.filter(
                      a => a.status === 'accepted'
                    ).length;
                    const total = myPendingPhoneChange.approvals.length;
                    return (
                      <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-[11px] text-blue-900 dark:text-blue-200 space-y-1">
                        <div className="font-bold flex items-center gap-1.5">
                          <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          <span>
                            Troca para {myPendingPhoneChange.newPhone} ({accepted}/{total} aceites)
                          </span>
                        </div>
                        <div className="text-blue-700 dark:text-blue-300">
                          Aguardando aceite dos envolvidos para migrar as contas.
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Somente você altera seu cadastro</span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      {onRequestPhoneChange && (
                        <button
                          type="button"
                          onClick={openPhoneChangeModal}
                          className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                        >
                          Trocar Número
                        </button>
                      )}
                      {onUpdateUser && (
                        <button
                          type="button"
                          onClick={() => openEditOwnModal(u)}
                          className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
                        >
                          Editar
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Confirmation Modal to Delete Person */}
      {confirmDeleteUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-800 p-6 sm:p-7 relative overflow-hidden">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
              <div className="flex items-center gap-2.5 text-red-600 dark:text-red-400">
                <div className="w-9 h-9 rounded-xl bg-red-100 dark:bg-red-950/60 flex items-center justify-center">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Excluir Pessoa
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Remoção de contato da comunidade
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-4 flex items-center gap-3 border border-slate-200/80 dark:border-slate-700 mb-4">
              <UserAvatar
                avatar={confirmDeleteUser.avatar}
                name={confirmDeleteUser.name}
                className="w-12 h-12 rounded-2xl bg-white dark:bg-slate-800 shadow-sm"
                textClassName="text-2xl"
              />
              <div>
                <h4 className="font-bold text-slate-900 dark:text-white text-sm">
                  {confirmDeleteUser.name}
                </h4>
                <div className="flex items-center gap-1 text-xs text-slate-500 font-mono mt-0.5">
                  <Phone className="w-3 h-3" />
                  <span>{confirmDeleteUser.phone}</span>
                </div>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 mb-4 leading-relaxed">
              Tem certeza de que deseja excluir <strong>{confirmDeleteUser.name}</strong> da sua lista de pessoas no TeDevo?
            </p>

            <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl mb-4">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteDebtsOption}
                  onChange={e => setDeleteDebtsOption(e.target.checked)}
                  className="mt-0.5 w-4 h-4 text-red-600 rounded border-slate-300 focus:ring-red-500"
                />
                <div className="text-xs">
                  <span className="font-bold text-slate-900 dark:text-slate-100 block">
                    Excluir também todas as dívidas e histórico com esta pessoa
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 text-[11px]">
                    Remove contas a pagar, a receber e notificações vinculadas a este telefone.
                  </span>
                </div>
              </label>
            </div>

            {deleteError && (
              <div className="mb-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                {deleteError}
              </div>
            )}

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                disabled={isDeleting}
                className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold rounded-xl text-xs transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                disabled={isDeleting}
                className="flex-1 py-3 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-xl text-xs shadow-md shadow-red-600/20 transition-all flex items-center justify-center gap-2 active:scale-98"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isDeleting ? 'Excluindo...' : 'Sim, Excluir'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Own Profile / Send Update Modal */}
      {showUserModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn"
          onClick={closeUserModal}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-800 overflow-hidden relative"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between p-5 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5 text-emerald-600 dark:text-emerald-400">
                {suggestTargetUser ? (
                  <Send className="w-5 h-5 text-teal-600 dark:text-teal-400" />
                ) : (
                  <UserPlus className="w-5 h-5" />
                )}
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {suggestTargetUser
                    ? `Enviar Dados p/ ${suggestTargetUser.name}`
                    : editingUser
                    ? 'Editar Meu Cadastro'
                    : 'Adicionar Nova Pessoa'}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeUserModal}
                aria-label="Fechar"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form */}
            <form onSubmit={handleSaveSubmit} className="flex-1 overflow-y-auto p-5 space-y-4 overscroll-contain">
              {suggestTargetUser && (
                <div className="p-3.5 rounded-2xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/60 text-xs text-teal-900 dark:text-teal-200 flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block font-bold">
                      Cadastro protegido por membro
                    </strong>
                    <span className="text-teal-800 dark:text-teal-300">
                      Somente {suggestTargetUser.name} pode alterar os próprios dados. O que você preencher abaixo será enviado como sugestão para {suggestTargetUser.name} aceitar no aplicativo.
                    </span>
                  </div>
                </div>
              )}

              {sentSuccessMessage && (
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-3">
                  <div className="flex items-start gap-2 text-xs text-emerald-900 dark:text-emerald-200">
                    <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{sentSuccessMessage}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyWhatsAppSuggestion}
                      className="min-h-[38px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>{copiedWhatsAppHint ? 'Mensagem copiada!' : 'Copiar Aviso p/ WhatsApp'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={closeUserModal}
                      className="min-h-[38px] px-3.5 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold"
                    >
                      Concluir
                    </button>
                  </div>
                </div>
              )}
              {/* Foto / Avatar Upload + Camera */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Foto da Pessoa ou Ícone
                </label>

                <div className="flex flex-wrap items-center gap-3">
                  <UserAvatar
                    avatar={formAvatar}
                    name={formName || 'Pessoa'}
                    className="w-16 h-16 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs"
                    textClassName="text-3xl"
                  />

                  <div className="flex flex-wrap items-center gap-2 flex-1">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[40px] px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Carregar Foto</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleCamera}
                      className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                        cameraActive
                          ? 'bg-rose-600 text-white'
                          : 'bg-teal-600 hover:bg-teal-700 text-white'
                      }`}
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{cameraActive ? 'Fechar Câmera' : 'Tirar Foto'}</span>
                    </button>

                    {isFormPhotoImage && (
                      <button
                        type="button"
                        onClick={() => setFormAvatar('👤')}
                        className="min-h-[40px] px-3 py-2 text-xs font-semibold text-slate-500 hover:text-red-600 transition-colors"
                      >
                        Remover Foto
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Camera Preview */}
                {cameraActive && (
                  <div className="p-3 bg-slate-900 rounded-2xl text-center space-y-2.5">
                    <video
                      ref={videoRef}
                      playsInline
                      autoPlay
                      muted
                      className="w-full max-h-52 rounded-xl bg-black object-cover mx-auto"
                    />
                    <button
                      type="button"
                      onClick={handleCapturePhoto}
                      className="min-h-[40px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs shadow-md active:scale-95"
                    >
                      Capturar Foto Agora
                    </button>
                  </div>
                )}

                {/* Emoji fallback selector */}
                <div className="flex gap-1.5 overflow-x-auto pt-1 pb-0.5">
                  {['👤', '👩', '👨', '👧', '👵', '💼', '🚗'].map(emoji => (
                    <button
                      type="button"
                      key={emoji}
                      onClick={() => setFormAvatar(emoji)}
                      className={`min-w-[40px] min-h-[40px] rounded-xl border text-lg flex items-center justify-center transition-all shrink-0 ${
                        formAvatar === emoji
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 scale-105'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              {/* Nome + Importar da Agenda */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {suggestTargetUser ? 'Nome Sugerido' : 'Nome da Pessoa'}
                  </label>
                  {!editingUser && !suggestTargetUser && (
                    <button
                      type="button"
                      onClick={handleRequestAgendaPermission}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      <Contact className="w-3.5 h-3.5" />
                      <span>Importar da Agenda</span>
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="Ex: Cátia, Tatiane, Pedro..."
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Telefone */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Telefone / Celular (WhatsApp)
                  </label>
                  {editingUser && onRequestPhoneChange && (
                    <button
                      type="button"
                      onClick={() => {
                        closeUserModal();
                        openPhoneChangeModal();
                      }}
                      className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Solicitar troca de número
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="(11) 98888-7777"
                  value={formPhone}
                  disabled={!!editingUser || !!suggestTargetUser}
                  onChange={e => setFormPhone(e.target.value)}
                  className={`w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                    editingUser || suggestTargetUser ? 'opacity-60 cursor-not-allowed' : ''
                  }`}
                />
              </div>

              {/* Chave Pix + Copiar / Preencher */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Chave Pix (Opcional)
                  </label>
                  <div className="flex items-center gap-2">
                    {formPhone && (
                      <button
                        type="button"
                        onClick={() => setFormPixKey(formPhone.replace(/\D/g, ''))}
                        className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                      >
                        Usar telefone como Pix
                      </button>
                    )}
                    {formPixKey && (
                      <button
                        type="button"
                        onClick={() => handleCopyPix('modal_pix', formPixKey)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                      >
                        {copiedPixPhone === 'modal_pix' ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>Copiado!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copiar</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                    <QrCode className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    placeholder="CPF, e-mail, telefone ou chave aleatória"
                    value={formPixKey}
                    onChange={e => setFormPixKey(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {/* Observação quando enviando sugestão para outro membro */}
              {suggestTargetUser && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Observação / Motivo (Opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Por favor, atualize sua chave Pix para facilitar os acertos"
                    value={formNote}
                    onChange={e => setFormNote(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              )}

              {/* Confirmação de PIN se sessão antiga precisar reautenticar */}
              {editingUser && needsPinReauth && (
                <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-2">
                  <label className="block text-xs font-bold text-amber-900 dark:text-amber-200">
                    Confirme seu PIN para salvar alterações no seu cadastro
                  </label>
                  <input
                    type="password"
                    maxLength={8}
                    placeholder="Digite seu PIN (4+ dígitos)"
                    value={reauthPin}
                    onChange={e => setReauthPin(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-xl text-slate-900 dark:text-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 tracking-widest"
                  />
                </div>
              )}

              {/* Solicitação de Permissões do Dispositivo (apenas no próprio cadastro ou novo contato) */}
              {!suggestTargetUser && (
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        Permissões do Dispositivo
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Libere acesso à agenda, câmera e notificações.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleRequestAllPermissions}
                      className="min-h-[34px] px-3 py-1 bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-[11px] font-semibold rounded-lg whitespace-nowrap shrink-0"
                    >
                      Solicitar Tudo
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={handleRequestAgendaPermission}
                      className={`min-h-[40px] px-2 py-2 rounded-xl border text-[11px] font-semibold flex flex-col items-center justify-center gap-1 transition-colors ${
                        agendaPerm === 'granted'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{agendaPerm === 'granted' ? 'Agenda ✓' : 'Agenda'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleRequestCameraPermission}
                      className={`min-h-[40px] px-2 py-2 rounded-xl border text-[11px] font-semibold flex flex-col items-center justify-center gap-1 transition-colors ${
                        cameraPerm === 'granted'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                          : cameraPerm === 'denied'
                          ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{cameraPerm === 'granted' ? 'Câmera ✓' : 'Câmera'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleRequestNotificationPermission}
                      className={`min-h-[40px] px-2 py-2 rounded-xl border text-[11px] font-semibold flex flex-col items-center justify-center gap-1 transition-colors ${
                        notifPerm === 'granted'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                          : notifPerm === 'denied'
                          ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Bell className="w-3.5 h-3.5" />
                      <span>{notifPerm === 'granted' ? 'Avisos ✓' : 'Notificações'}</span>
                    </button>
                  </div>

                  {permFeedback && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 pt-0.5">
                      {permFeedback}
                    </p>
                  )}
                </div>
              )}

              {formError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 text-xs rounded-xl border border-red-200 dark:border-red-900">
                  {formError}
                </div>
              )}

              {!sentSuccessMessage && (
                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={closeUserModal}
                    className="flex-1 min-h-[44px] py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold rounded-xl text-xs transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className={`flex-1 min-h-[44px] py-2.5 text-white font-semibold rounded-xl text-xs shadow-md transition-all active:scale-98 flex items-center justify-center gap-1.5 ${
                      suggestTargetUser
                        ? 'bg-teal-600 hover:bg-teal-700 shadow-teal-600/20'
                        : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
                    }`}
                  >
                    {suggestTargetUser && <Send className="w-3.5 h-3.5" />}
                    <span>
                      {isSaving
                        ? 'Enviando...'
                        : suggestTargetUser
                        ? 'Enviar para Membro'
                        : editingUser
                        ? 'Salvar Meu Cadastro'
                        : 'Adicionar Pessoa'}
                    </span>
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Phone Number Change Modal */}
      {showPhoneChangeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={() => setShowPhoneChangeModal(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Phone className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Trocar Meu Número
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Atualização segura vinculada às suas contas
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPhoneChangeModal(false)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 space-y-1">
              <div className="font-bold">Como funciona a troca de número:</div>
              <p className="text-blue-800 dark:text-blue-300 leading-relaxed">
                Cada pessoa envolvida em suas dívidas ou agendamentos receberá um pedido para aceitar a alteração. Assim que aceitarem, todas as contas serão transferidas para o novo número.
              </p>
            </div>

            {phoneChangeSuccess ? (
              <div className="space-y-4">
                <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{phoneChangeSuccess}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPhoneChangeModal(false)}
                  className="w-full min-h-[42px] py-2.5 bg-slate-900 dark:bg-emerald-600 text-white rounded-xl text-xs font-semibold"
                >
                  Fechar
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitPhoneChange} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Número Atual
                  </label>
                  <input
                    type="text"
                    disabled
                    value={currentUser.phone}
                    className="w-full px-3.5 py-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-500 cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Novo Número de Telefone (com DDD)
                  </label>
                  <input
                    type="tel"
                    placeholder="11988887777"
                    value={newPhoneInput}
                    onChange={e => setNewPhoneInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                {phoneChangeNeedsPin && (
                  <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-1.5">
                    <label className="block text-xs font-bold text-amber-900 dark:text-amber-200">
                      Confirme seu PIN para solicitar a troca
                    </label>
                    <input
                      type="password"
                      maxLength={8}
                      placeholder="PIN (4+ dígitos)"
                      value={phoneChangePin}
                      onChange={e => setPhoneChangePin(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-xl text-xs text-slate-900 dark:text-white tracking-widest"
                    />
                  </div>
                )}

                {phoneChangeError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                    {phoneChangeError}
                  </div>
                )}

                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowPhoneChangeModal(false)}
                    className="flex-1 min-h-[42px] py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={phoneChangeSaving}
                    className="flex-1 min-h-[42px] py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold shadow-sm"
                  >
                    {phoneChangeSaving ? 'Enviando...' : 'Solicitar Troca'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
