import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  CheckCircle2,
  AlertTriangle,
  Info,
  X,
  Trophy,
  HeartPulse,
  ShieldAlert,
  Calendar,
  Briefcase,
  TrendingUp,
  UserMinus,
  DollarSign,
  Sparkles,
  UserPlus,
  Building2,
} from 'lucide-react';
import { useCareer } from '../../store/CareerContext';
import { MOTION_SPRINGS } from '../../motion/tokens';
import { MotionSheetModal } from '../../motion/components';
import { formatTimeBRT } from '../../engine/schedule';
import {
  getLiveClubNotifications,
  inferNotificationCategory,
  MAX_VISIBLE_NOTIFICATIONS,
} from '../../engine/notifications';
import { AppNotification, NotificationCategory } from '../../types/domain';

const CATEGORY_META: Record<
  NotificationCategory,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    toneClass: string;
  }
> = {
  aposentadoria: {
    label: 'Aposentadoria',
    icon: UserMinus,
    toneClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  titulo: {
    label: 'Título',
    icon: Trophy,
    toneClass: 'bg-yellow-500/20 text-yellow-700 dark:text-yellow-300',
  },
  contratacao: {
    label: 'Contratação',
    icon: UserPlus,
    toneClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  venda: {
    label: 'Venda',
    icon: Briefcase,
    toneClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  proximo_jogo: {
    label: 'Próximo Jogo',
    icon: Calendar,
    toneClass: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  },
  janela: {
    label: 'Janela',
    icon: Briefcase,
    toneClass: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  },
  lesao: {
    label: 'DM / Lesão',
    icon: HeartPulse,
    toneClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  },
  suspensao: {
    label: 'Suspensão',
    icon: ShieldAlert,
    toneClass: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  },
  diretoria: {
    label: 'Diretoria',
    icon: Building2,
    toneClass: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  },
  financas: {
    label: 'Receitas',
    icon: DollarSign,
    toneClass: 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300',
  },
  evolucao: {
    label: 'Evolução',
    icon: TrendingUp,
    toneClass: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  },
  classificacao: {
    label: 'Classificação',
    icon: Sparkles,
    toneClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  geral: {
    label: 'Clube',
    icon: Bell,
    toneClass: 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)]',
  },
};

export const NotificationItemIcon: React.FC<{ notification: AppNotification }> = ({ notification }) => {
  const cat = inferNotificationCategory(notification);
  const meta = CATEGORY_META[cat] ?? CATEGORY_META.geral;
  const Icon = meta.icon;
  return (
    <span
      className={`w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 mt-0.5 ${meta.toneClass}`}
      title={meta.label}
    >
      <Icon className="w-3.5 h-3.5" />
    </span>
  );
};

export function getNotificationCategoryLabel(notification: AppNotification): string {
  const cat = inferNotificationCategory(notification);
  return CATEGORY_META[cat]?.label ?? 'Clube';
}

export const ToastCenter: React.FC = () => {
  const { toasts, dismissToast } = useCareer();

  return (
    <div
      className="fixed top-4 right-4 z-[60] flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
      aria-live="polite"
    >
      <AnimatePresence>
        {toasts.map((t) => {
          const icon =
            t.tipo === 'sucesso' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : t.tipo === 'alerta' || t.tipo === 'erro' ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            );

          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: -14, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24, scale: 0.95 }}
              transition={MOTION_SPRINGS.snappy}
              className="pointer-events-auto flex items-start gap-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3.5 shadow-lg"
            >
              {icon}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-[var(--ink-primary)] leading-snug">{t.titulo}</p>
                {t.mensagem && (
                  <p className="text-xs text-[var(--ink-secondary)] mt-0.5 leading-relaxed">{t.mensagem}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Fechar aviso"
                className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};

export const NotificationsDrawer: React.FC = () => {
  const {
    state,
    userClub,
    showNotificationsDrawer,
    setShowNotificationsDrawer,
    markAllNotificationsRead,
  } = useCareer();

  const visibleNotifications = getLiveClubNotifications({
    notifications: state.notifications,
    club: userClub,
    players: state.players,
    clubs: state.clubs,
    fixtures: state.fixtures,
    config: state.config,
    temporadaAtual: state.temporadaAtual,
    rodadaAtual: state.rodadaAtual,
    clockNowMs: state.clockNowMs,
    activeCups: state.activeCups,
    limit: MAX_VISIBLE_NOTIFICATIONS,
  });

  return (
    <MotionSheetModal
      open={showNotificationsDrawer}
      onClose={() => setShowNotificationsDrawer(false)}
      title="Central de Notificações"
      subtitle={`Últimos ${MAX_VISIBLE_NOTIFICATIONS} acontecimentos do clube`}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs text-[var(--ink-muted)] font-tabular">
            {visibleNotifications.filter((n) => !n.lida).length} não lidas · {visibleNotifications.length}/{MAX_VISIBLE_NOTIFICATIONS}
          </span>
          <button
            type="button"
            onClick={markAllNotificationsRead}
            className="text-xs font-semibold text-[var(--club-primary)] hover:underline min-h-[36px] px-2"
          >
            Marcar todas como lidas
          </button>
        </div>

        {visibleNotifications.length === 0 ? (
          <div className="py-10 text-center text-sm text-[var(--ink-muted)]">
            <Bell className="w-8 h-8 mx-auto mb-2 opacity-30" />
            Nenhuma notificação por enquanto.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]" data-testid="notifications-drawer-list">
            {visibleNotifications.map((n) => (
              <div
                key={n.id}
                data-testid="notification-drawer-item"
                className={`py-3 flex items-start gap-3 ${n.lida ? 'opacity-70' : ''}`}
              >
                <NotificationItemIcon notification={n} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                      {getNotificationCategoryLabel(n)}
                    </span>
                    <span className="text-[11px] text-[var(--ink-muted)] font-tabular shrink-0">
                      {formatTimeBRT(n.timestamp)} BRT
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[var(--ink-primary)] mt-0.5 leading-snug">{n.titulo}</p>
                  <p className="text-xs text-[var(--ink-secondary)] mt-0.5 leading-relaxed">{n.mensagem}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </MotionSheetModal>
  );
};
