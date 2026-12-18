import { useState, useEffect } from 'react';
import { User } from '../types';
import { AboutAppModal } from './AboutAppModal';
import { tedevoClient } from '../services/tedevoClient';
import { IS_OFFLINE_PREVIEW } from '../services/appRuntime';
import {
  Phone,
  Lock,
  User as UserIcon,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  KeyRound,
  Send
} from 'lucide-react';

interface LoginModalProps {
  users?: User[];
  onLogin: (user: User & { authToken?: string }) => void;
}

export function LoginModal({ onLogin }: LoginModalProps) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [, setCheckingPhone] = useState(false);
  const [existingAccount, setExistingAccount] = useState<{
    exists: boolean;
    name?: string;
    hasPendingDebts?: boolean;
    debtsCount?: number;
    totalOwed?: number;
    totalReceivable?: number;
  } | null>(null);

  // Recovery mode state
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryContext, setRecoveryContext] = useState<{
    exists: boolean;
    userId?: string;
    name?: string;
    hasPin: boolean;
    hasPixKey: boolean;
    hasContactsInDebts: boolean;
  } | null>(null);
  const [checkingRecovery, setCheckingRecovery] = useState(false);
  const [recoveryName, setRecoveryName] = useState('');
  const [recoveryHint, setRecoveryHint] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [recoveryFeedback, setRecoveryFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [submittingRecovery, setSubmittingRecovery] = useState(false);
  const [requestingAdminReset, setRequestingAdminReset] = useState(false);

  // Auto-detect if phone has an account or pending debts
  useEffect(() => {
    const clean = phone.replace(/\D/g, '');
    if (clean.length < 8) {
      setExistingAccount(null);
      setRecoveryContext(null);
      return;
    }

    const timer = setTimeout(async () => {
      if (recoveryMode) {
        setCheckingRecovery(true);
        try {
          const ctx = await tedevoClient.getPinRecoveryContext(clean);
          setRecoveryContext(ctx);
        } catch {
          // quiet error
        } finally {
          setCheckingRecovery(false);
        }
        return;
      }

      setCheckingPhone(true);
      try {
        const info = await tedevoClient.checkPhone(clean);
        if (info.exists) {
          setExistingAccount(info);
          if (info.name && !name) {
            setName(info.name);
          }
        } else if (info.hasPendingDebts) {
          setExistingAccount(info);
        } else {
          setExistingAccount(null);
        }
      } catch {
        // quiet error
      } finally {
        setCheckingPhone(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [phone, recoveryMode]);

  const openRecoveryMode = () => {
    setError('');
    setRecoveryFeedback(null);
    setNewPin('');
    setConfirmNewPin('');
    setRecoveryName('');
    setRecoveryHint('');
    setRecoveryMode(true);
  };

  const closeRecoveryMode = () => {
    setRecoveryMode(false);
    setRecoveryFeedback(null);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone || phone.replace(/\D/g, '').length < 8) {
      setError('Por favor, informe um número de telefone válido.');
      return;
    }
    if (!pin || pin.trim().length < 4) {
      setError('Por favor, defina uma senha de pelo menos 4 dígitos.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const data = await tedevoClient.login({
        phone,
        pin,
        name: name || existingAccount?.name || 'Usuário'
      });
      onLogin(data);
    } catch (err: any) {
      setError(
        err.message ||
          (IS_OFFLINE_PREVIEW
            ? 'Erro ao autenticar localmente no Preview.'
            : 'Erro ao conectar com o servidor online.')
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRecoverPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryFeedback(null);

    if (!phone || phone.replace(/\D/g, '').length < 8) {
      setRecoveryFeedback({ ok: false, text: 'Informe seu número de telefone cadastrado.' });
      return;
    }
    if (newPin.trim().length < 4) {
      setRecoveryFeedback({ ok: false, text: 'A nova senha deve ter pelo menos 4 dígitos.' });
      return;
    }
    if (newPin.trim() !== confirmNewPin.trim()) {
      setRecoveryFeedback({ ok: false, text: 'As duas senhas digitadas não conferem.' });
      return;
    }

    setSubmittingRecovery(true);
    try {
      const userData = await tedevoClient.recoverPinWithVerification({
        phone,
        registeredName: recoveryName,
        pixOrContactHint: recoveryHint,
        newPin: newPin.trim()
      });
      onLogin(userData);
    } catch (err: any) {
      setRecoveryFeedback({
        ok: false,
        text: err?.message || 'Não foi possível redefinir a senha. Confira os dados.'
      });
    } finally {
      setSubmittingRecovery(false);
    }
  };

  const handleRequestAdminUnlock = async () => {
    if (!phone || phone.replace(/\D/g, '').length < 8) {
      setRecoveryFeedback({ ok: false, text: 'Informe seu número de telefone primeiro.' });
      return;
    }

    setRequestingAdminReset(true);
    setRecoveryFeedback(null);
    try {
      const res = await tedevoClient.requestPinResetFromAdmin({
        phone,
        requesterName: recoveryName
      });
      setRecoveryFeedback({ ok: true, text: res.message });
    } catch (err: any) {
      setRecoveryFeedback({
        ok: false,
        text: err?.message || 'Não foi possível enviar o pedido ao Administrador.'
      });
    } finally {
      setRequestingAdminReset(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm">
      <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-800 p-6 sm:p-8 relative">
        {/* Decorative header glow */}
        <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-500" />

        {!recoveryMode ? (
          <>
            <div className="text-center mb-6">
              <button
                type="button"
                onClick={() => setShowAbout(true)}
                className="w-24 h-24 bg-white rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-md border border-slate-200 dark:border-slate-700 p-1.5 overflow-hidden hover:scale-105 transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                title="Clique para ver para que serve o TeDevo"
                aria-label="Sobre o aplicativo TeDevo"
              >
                <img
                  src="/assets/aistudio/file_000000004a44820eaa9eab6433516e8e_3fa97a16.png"
                  alt="Logo TeDevo"
                  className="w-full h-full object-contain"
                />
              </button>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                TeDevo
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Comunidade inteligente de dívidas e contas compartilhadas por telefone. Sem burocracia.
              </p>
            </div>
            {showAbout && <AboutAppModal onClose={() => setShowAbout(false)} />}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Seu Número de Telefone (WhatsApp / Celular)
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                    <Phone className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    placeholder="(11) 99999-9999"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {existingAccount?.exists && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 rounded-xl text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5 animate-fadeIn">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block font-bold text-emerald-800 dark:text-emerald-300">
                      {IS_OFFLINE_PREVIEW
                        ? 'Conta encontrada localmente!'
                        : 'Conta encontrada no servidor!'}
                    </strong>
                    <span>
                      Olá, <strong>{existingAccount.name}</strong>! Digite seu PIN para restaurar
                      automaticamente suas contas a pagar e a receber.
                    </span>
                  </div>
                </div>
              )}

              {existingAccount?.hasPendingDebts && !existingAccount.exists && (
                <div className="p-3 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-300 dark:border-indigo-800 rounded-xl text-xs text-indigo-900 dark:text-indigo-200 flex items-start gap-2.5 animate-fadeIn">
                  <RefreshCw className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block font-bold text-indigo-800 dark:text-indigo-300">
                      Dívidas pendentes encontradas para o seu número!
                    </strong>
                    <span>
                      Identificamos contas compartilhadas com este telefone. Defina seu nome e crie
                      seu PIN para acessar.
                    </span>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Seu Nome (Como apareces na comunidade)
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                    <UserIcon className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    placeholder="Ex: Clodas, Cátia, Tatiane..."
                    value={name}
                    onChange={e => setName(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Senha / PIN de Acesso (4 dígitos ou mais)
                  </label>
                  <button
                    type="button"
                    onClick={openRecoveryMode}
                    className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    Esqueci minha senha
                  </button>
                </div>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                    <Lock className="w-4 h-4" />
                  </span>
                  <input
                    type="password"
                    placeholder="••••"
                    maxLength={20}
                    value={pin}
                    onChange={e => setPin(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 tracking-widest"
                  />
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Usado apenas para proteger sua conta neste número. Sem cadastros complexos!
                </p>
              </div>

              {error && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 text-xs rounded-xl border border-rose-200 dark:border-rose-800 space-y-1.5">
                  <div>{error}</div>
                  {error.toLowerCase().includes('senha incorreta') && (
                    <button
                      type="button"
                      onClick={openRecoveryMode}
                      className="font-bold text-rose-700 dark:text-rose-200 underline inline-flex items-center gap-1"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Recuperar ou redefinir minha senha agora</span>
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
              >
                <span>{loading ? 'Entrando...' : 'Acessar TeDevo'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </>
        ) : (
          <div className="space-y-4 pt-2">
            <button
              type="button"
              onClick={closeRecoveryMode}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar para o login</span>
            </button>

            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">
                  Recuperar Senha / PIN
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Confirme seus dados cadastrais ou peça liberação ao Administrador.
                </p>
              </div>
            </div>

            <form onSubmit={handleRecoverPinSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Número de Telefone da Conta
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                    <Phone className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    placeholder="(11) 99999-9999"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                {checkingRecovery && (
                  <p className="text-[11px] text-slate-400 mt-1">Verificando conta...</p>
                )}
              </div>

              {recoveryContext && !recoveryContext.exists && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                  Nenhuma conta cadastrada com este telefone ainda. Volte ao login para criar seu
                  acesso.
                </div>
              )}

              {recoveryContext?.exists && !recoveryContext.hasPin && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Conta liberada! Defina sua nova senha abaixo para acessar o TeDevo imediatamente.
                  </span>
                </div>
              )}

              {recoveryContext?.exists && recoveryContext.hasPin && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Nome exato cadastrado na conta
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Digite o nome salvo no seu perfil"
                      value={recoveryName}
                      onChange={e => setRecoveryName(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  {(recoveryContext.hasPixKey || recoveryContext.hasContactsInDebts) && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        {recoveryContext.hasPixKey && recoveryContext.hasContactsInDebts
                          ? 'Chave Pix cadastrada OU nome/telefone de alguém com dívida'
                          : recoveryContext.hasPixKey
                            ? 'Sua chave Pix cadastrada'
                            : 'Nome ou telefone de uma pessoa com dívida no app'}
                      </label>
                      <input
                        type="text"
                        required
                        placeholder={
                          recoveryContext.hasPixKey
                            ? 'Ex: sua chave Pix ou contato do app'
                            : 'Ex: João ou (11) 99999-9999'
                        }
                        value={recoveryHint}
                        onChange={e => setRecoveryHint(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  )}
                </>
              )}

              {recoveryContext?.exists && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Nova Senha / PIN
                      </label>
                      <input
                        type="password"
                        required
                        maxLength={20}
                        placeholder="Mín. 4 dígitos"
                        value={newPin}
                        onChange={e => setNewPin(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Confirmar Nova Senha
                      </label>
                      <input
                        type="password"
                        required
                        maxLength={20}
                        placeholder="Repita a senha"
                        value={confirmNewPin}
                        onChange={e => setConfirmNewPin(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submittingRecovery}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold rounded-xl shadow-md flex items-center justify-center gap-2 text-sm"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>
                      {submittingRecovery ? 'Salvando...' : 'Redefinir Senha e Entrar'}
                    </span>
                  </button>
                </>
              )}

              {recoveryFeedback && (
                <div
                  className={`p-3 rounded-xl text-xs border ${
                    recoveryFeedback.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                  }`}
                >
                  {recoveryFeedback.text}
                </div>
              )}

              {recoveryContext?.exists && recoveryContext.hasPin && (
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Não lembra esses dados?
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Envie um pedido rápido para o Administrador liberar a criação de uma nova senha neste telefone.
                  </p>
                  <button
                    type="button"
                    disabled={requestingAdminReset}
                    onClick={handleRequestAdminUnlock}
                    className="w-full py-2.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 disabled:opacity-60 text-white rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {requestingAdminReset
                        ? 'Enviando pedido...'
                        : 'Solicitar Liberação ao Administrador'}
                    </span>
                  </button>
                </div>
              )}
            </form>
          </div>
        )}

        <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 text-center flex items-center justify-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          <span>Privacidade garantida via número de telefone e PIN</span>
        </div>
      </div>
    </div>
  );
}
