import { User, NotificationItem } from '../types';
import { phonesMatch } from '../utils/phone';
import { Bell, LogOut, Users, Calendar, DollarSign, PieChart, Settings } from 'lucide-react';

interface NavbarProps {
  currentUser: User;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  notifications: NotificationItem[];
  pushPermission?: NotificationPermission | 'unsupported';
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
  onOpenAbout: () => void;
  onLogout: () => void;
}

export function Navbar({
  currentUser,
  activeTab,
  setActiveTab,
  notifications,
  pushPermission = 'default',
  onOpenNotifications,
  onOpenSettings,
  onOpenAbout,
  onLogout
}: NavbarProps) {
  const unreadCount = notifications.filter(
    n => phonesMatch(n.recipientPhone, currentUser.phone) && !n.read
  ).length;

  return (
    <>
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 pt-[env(safe-area-inset-top,0px)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Zone 1: Brand Wordmark (clickable logo opens app overview) */}
          <button
            type="button"
            onClick={onOpenAbout}
            className="flex items-center gap-2.5 text-left rounded-2xl p-1 -ml-1 hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            title="Toque para saber sobre o TeDevo"
            aria-label="Sobre o aplicativo TeDevo"
          >
            <img
              src="/assets/aistudio/file_000000004a44820eaa9eab6433516e8e_3fa97a16.png"
              alt="Logo TeDevo"
              className="w-8 h-8 rounded-xl object-contain bg-white p-0.5 border border-slate-200 dark:border-slate-700 shadow-xs shrink-0"
            />
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-white leading-none">
                TeDevo
              </h1>
              <span className="text-[10px] text-slate-400 font-medium tracking-wide">
                Comunidade de Dívidas
              </span>
            </div>
          </button>

          {/* Zone 2: Desktop Navigation Links (hidden on mobile) */}
          <nav className="hidden md:flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                activeTab === 'dashboard'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <PieChart className="w-3.5 h-3.5" />
              <span>Resumo</span>
            </button>
            <button
              onClick={() => setActiveTab('debts')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                activeTab === 'debts'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <DollarSign className="w-3.5 h-3.5" />
              <span>Dívidas</span>
            </button>
            <button
              onClick={() => setActiveTab('calendar')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                activeTab === 'calendar'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Agenda & Parcelas</span>
            </button>
            <button
              onClick={() => setActiveTab('contacts')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                activeTab === 'contacts'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Pessoas</span>
            </button>
          </nav>

          {/* Zone 3: Primary Actions (Permissions/Push, Notifications & Profile) */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onOpenSettings}
              className="relative p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors"
              title="Configurações"
              aria-label="Abrir configurações"
            >
              <Settings className="w-4 h-4" />
              {pushPermission !== 'granted' && (
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 bg-amber-500 rounded-full border-2 border-white dark:border-slate-900" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenNotifications}
              className="relative p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors"
              title="Notificações e Confirmações"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-rose-500 text-white rounded-full text-[9px] font-bold flex items-center justify-center animate-pulse">
                  {unreadCount}
                </span>
              )}
            </button>

            <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
              <div className="hidden sm:block text-right">
                <div className="text-xs font-bold text-slate-900 dark:text-white truncate max-w-[100px]">
                  {currentUser.name}
                </div>
                <div className="text-[10px] text-slate-400 font-mono">
                  {currentUser.phone}
                </div>
              </div>
              <button
                onClick={onLogout}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 text-slate-500 transition-colors"
                title="Trocar de Conta / Sair"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar (Rodapé Fixo com Safe Area) */}
      <nav
        aria-label="Navegação Principal"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 pt-1 pb-[calc(env(safe-area-inset-bottom,0px)+0.35rem)] shadow-lg shadow-slate-900/5"
      >
        <div className="flex items-center justify-around max-w-md mx-auto">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`flex flex-col items-center py-1 px-3 rounded-xl text-[11px] font-semibold transition-all ${
              activeTab === 'dashboard'
                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <PieChart className="w-4 h-4 mb-0.5" />
            <span>Resumo</span>
          </button>
          <button
            onClick={() => setActiveTab('debts')}
            className={`flex flex-col items-center py-1 px-3 rounded-xl text-[11px] font-semibold transition-all ${
              activeTab === 'debts'
                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <DollarSign className="w-4 h-4 mb-0.5" />
            <span>Dívidas</span>
          </button>
          <button
            onClick={() => setActiveTab('calendar')}
            className={`flex flex-col items-center py-1 px-3 rounded-xl text-[11px] font-semibold transition-all ${
              activeTab === 'calendar'
                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Calendar className="w-4 h-4 mb-0.5" />
            <span>Agenda</span>
          </button>
          <button
            onClick={() => setActiveTab('contacts')}
            className={`flex flex-col items-center py-1 px-3 rounded-xl text-[11px] font-semibold transition-all ${
              activeTab === 'contacts'
                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Users className="w-4 h-4 mb-0.5" />
            <span>Pessoas</span>
          </button>
        </div>
      </nav>
    </>
  );
}
