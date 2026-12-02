import React from 'react';
import { motion } from 'motion/react';
import { Sun, Moon } from 'lucide-react';
import { useCareer } from '../../store/CareerContext';
import { MainTab } from '../../types/domain';
import { ClubCrest } from './ClubCrest';
import { Icon3D, Icon3DName } from './Icon3D';
import { formatBRL } from '../../design/tokens';
import { MOTION_SPRINGS } from '../../motion/tokens';
import { getClubNotifications, MAX_VISIBLE_NOTIFICATIONS } from '../../engine/notifications';
import { formatClockShortBRT } from '../../engine/schedule';
import { useEffectiveClockNow } from '../../online/useServerClock';

const OfficialClockDisplay: React.FC<{
  fallbackMs: number;
  compact?: boolean;
  prefix?: string;
  suffix?: string;
}> = React.memo(({ fallbackMs, compact = false, prefix = '', suffix = '' }) => {
  const effectiveMs = useEffectiveClockNow(fallbackMs);
  return (
    <>
      {prefix}
      {formatClockShortBRT(effectiveMs, compact)}
      {suffix}
    </>
  );
});

const NAV_ITEMS: Array<{ id: MainTab; label: string; icon: Icon3DName }> = [
  { id: 'home', label: 'Início', icon: 'home' },
  { id: 'club', label: 'Meu Clube', icon: 'club' },
  { id: 'market', label: 'Mercado', icon: 'market' },
  { id: 'calendar', label: 'Calendário', icon: 'calendar' },
  { id: 'championship', label: 'Campeonato', icon: 'trophy' },
  { id: 'match', label: 'Jogo', icon: 'match' },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    state,
    userClub,
    activeTab,
    setActiveTab,
    theme,
    toggleTheme,
    setShowAdminModal,
    setShowSettingsModal,
    setShowNotificationsDrawer,
  } = useCareer();

  const unreadCount = getClubNotifications(
    state.notifications,
    userClub?.id,
    MAX_VISIBLE_NOTIFICATIONS
  ).filter((n) => !n.lida).length;
  const isLive = !!state.activeMatchFixtureId;

  return (
    <div className="min-h-screen w-full overflow-x-clip flex flex-col lg:flex-row bg-[var(--surface-canvas)] text-[var(--ink-primary)]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-[var(--surface-card)] border-r border-[var(--border-hairline)]">
        {/* Club Identity Banner */}
        <div
          className="p-5 border-b border-[var(--border-hairline)]"
          style={{
            background: `linear-gradient(135deg, var(--club-banner, var(--club-primary)) 0%, #0b2919 100%)`,
            color: '#FFFFFF',
          }}
        >
          <div className="flex items-center gap-3">
            {userClub ? (
              <ClubCrest club={userClub} size={46} />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center font-display font-bold text-lg">
                BR
              </div>
            )}
            <div className="min-w-0">
              <p className="font-display text-xl font-bold leading-none truncate">
                {userClub ? userClub.nomeCurto : 'Modo Observador'}
              </p>
              <p className="text-xs text-white/80 mt-1 font-tabular whitespace-nowrap">
                Série A {state.temporadaAtual} · Rod. {state.rodadaAtual}/38
              </p>
            </div>
          </div>
          {userClub && (
            <div className="mt-3 pt-2.5 border-t border-white/15 flex items-center justify-between text-xs">
              <span className="text-white/75">Caixa livre</span>
              <span className="font-tabular font-bold">
                {formatBRL(userClub.caixa - userClub.caixaReservado, true)}
              </span>
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-3 space-y-1" aria-label="Navegação principal">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative w-full min-h-[46px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'text-[var(--club-contrast)]'
                    : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="desktop-nav-active"
                    transition={MOTION_SPRINGS.snappy}
                    className="absolute inset-0 rounded-xl bg-[var(--club-primary)]"
                  />
                )}
                <Icon3D name={item.icon} size={23} active={active} className="relative z-10" />
                <span className="relative z-10">{item.label}</span>
                {item.id === 'match' && isLive && (
                  <span className="relative z-10 ml-auto text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-red-600 text-white">
                    Ao vivo
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Utility Actions */}
        <div className="p-3 border-t border-[var(--border-hairline)] space-y-1.5">
          <div className="px-3 py-2 rounded-xl bg-[var(--surface-subtle)] flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-[var(--ink-secondary)]">
              <Icon3D name="clock" size={16} />
              Relógio
            </span>
            <span className="font-tabular font-semibold text-[var(--ink-primary)]">
              <OfficialClockDisplay
                fallbackMs={state.clockNowMs}
                suffix={state.clockSpeedMultiplier > 1 ? ` · ${state.clockSpeedMultiplier}x` : ''}
              />
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => setShowAdminModal(true)}
              className="min-h-[42px] rounded-xl bg-[var(--surface-subtle)] hover:bg-black/10 dark:hover:bg-white/10 flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors"
              aria-label="Painel Admin"
            >
              <Icon3D name="admin" size={18} />
              <span>Admin</span>
            </button>
            <button
              type="button"
              onClick={() => setShowNotificationsDrawer(true)}
              className="relative min-h-[42px] rounded-xl bg-[var(--surface-subtle)] hover:bg-black/10 dark:hover:bg-white/10 flex items-center justify-center transition-colors"
              aria-label="Notificações"
            >
              <Icon3D name="bell" size={18} />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-3 font-tabular text-[10px] font-bold text-red-600 dark:text-red-400">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowSettingsModal(true)}
              className="min-h-[42px] rounded-xl bg-[var(--surface-subtle)] hover:bg-black/10 dark:hover:bg-white/10 flex items-center justify-center transition-colors"
              aria-label="Configurações"
            >
              <Icon3D name="settings" size={18} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Mobile Top App Bar (<= 54px, obeying 15% mobile sticky cap together with bottom nav) */}
        <header className="lg:hidden sticky top-0 z-30 h-[54px] px-3.5 pt-safe bg-[var(--surface-card)]/95 backdrop-blur-md border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {userClub && <ClubCrest club={userClub} size={32} />}
            <div className="min-w-0">
              <p className="font-display text-lg font-bold leading-none truncate">
                {userClub ? userClub.nomeCurto : state.config.nome}
              </p>
              <p className="text-[11px] text-[var(--ink-muted)] font-tabular whitespace-nowrap">
                <OfficialClockDisplay
                  fallbackMs={state.clockNowMs}
                  compact
                  prefix={`R${state.rodadaAtual} · `}
                />
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowAdminModal(true)}
              aria-label="Abrir Painel Admin"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
            >
              <Icon3D name="admin" size={21} />
            </button>
            <button
              type="button"
              onClick={() => setShowNotificationsDrawer(true)}
              aria-label="Abrir Notificações"
              className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
            >
              <Icon3D name="bell" size={21} />
              {unreadCount > 0 && (
                <span className="absolute top-2 right-2 font-tabular text-[10px] font-bold text-red-600 dark:text-red-400">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowSettingsModal(true)}
              aria-label="Abrir Configurações"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
            >
              <Icon3D name="settings" size={21} />
            </button>
          </div>
        </header>

        {/* Desktop Subtle Top Utility Strip */}
        <div className="hidden lg:flex items-center justify-between px-8 h-14 border-b border-[var(--border-hairline)] bg-[var(--surface-card)]/80">
          <div className="flex items-center gap-3 text-sm">
            <span className="font-display text-xl font-bold text-[var(--ink-primary)]">
              {state.config.nome}
            </span>
            <span className="text-[var(--ink-muted)]">·</span>
            <span className="text-xs text-[var(--ink-secondary)] font-tabular">
              Temporada {state.temporadaAtual} · {state.rodadaAtual === 0 ? 'Janela Inicial 24h' : `Rodada ${state.rodadaAtual} de 38`}
            </span>
            {state.observerMode && (
              <>
                <span className="text-[var(--ink-muted)]">·</span>
                <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">Modo Observador</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Alternar tema claro e escuro"
              className="min-h-[40px] min-w-[40px] rounded-xl border border-[var(--border-hairline)] flex items-center justify-center text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] transition-colors"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setShowAdminModal(true)}
              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-semibold hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              Painel Admin & Relógio
            </button>
          </div>
        </div>

        {/* Scrollable Screen Container */}
        <main className="flex-1 w-full min-w-0 max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-3.5 sm:pt-4 pb-24 lg:pb-10 overflow-x-clip">
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom 6-Tab Navigation Bar with proportional spacing so labels never crowd */}
      <nav
        aria-label="Menu inferior"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--surface-card)]/95 backdrop-blur-md border-t border-[var(--border-hairline)] pb-safe"
      >
        <div className="grid grid-cols-[0.78fr_1.04fr_0.94fr_1.16fr_1.22fr_0.74fr] gap-0.5 px-1.5 h-[62px]">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center min-h-[48px] px-1 transition-colors ${
                  active ? 'text-[var(--club-accent)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="mobile-tab-indicator"
                    transition={MOTION_SPRINGS.bounce}
                    className="absolute top-0 left-2 right-2 h-[3px] rounded-b-full bg-[var(--club-accent)]"
                  />
                )}
                <motion.div
                  animate={active ? { y: -1, scale: 1.08 } : { y: 0, scale: 1 }}
                  transition={MOTION_SPRINGS.bounce}
                >
                  <Icon3D name={item.icon} size={22} active={active} />
                </motion.div>
                <span className="text-[9.5px] font-semibold tracking-[-0.015em] mt-1 leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
