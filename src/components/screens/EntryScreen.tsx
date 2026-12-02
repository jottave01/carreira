import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  FolderOpen,
  KeyRound,
  LogOut,
  PlusCircle,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { useCareer } from '../../store/CareerContext';
import { isOnlineMode } from '../../services/supabaseClient';
import { PWAInstallButton } from '../ui/PWAInstallButton';
import { MOTION_DURATIONS, MOTION_EASINGS } from '../../motion/tokens';
import { BRASILEIRAO_TROPHY_ICON, MARACANA_CRISTO_HERO_IMG } from './LoginScreen';

const HERO_IMG = MARACANA_CRISTO_HERO_IMG;

export const EntryScreen: React.FC<{
  onOpenMotionLab: () => void;
  authEmail?: string;
  authNickname?: string | null;
  onSignOut?: () => void;
  initialRoomCode?: string;
  onConsumeInitialRoomCode?: () => void;
}> = ({
  onOpenMotionLab,
  authEmail,
  authNickname,
  onSignOut,
  initialRoomCode = '',
  onConsumeInitialRoomCode,
}) => {
  const {
    goToWizard,
    joinCareerByCode,
    savedCareers,
    loadSavedCareerById,
    deleteSavedCareer,
  } = useCareer();

  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [displayName, setDisplayName] = useState(
    () => authNickname?.trim() || authEmail?.split('@')[0] || ''
  );
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const roomCodeInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialRoomCode) {
      setRoomCode(initialRoomCode);
      onConsumeInitialRoomCode?.();
    }
  }, [initialRoomCode, onConsumeInitialRoomCode]);

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    if (!roomCode.trim()) {
      setJoinError('Digite o código da sala enviado pelo administrador.');
      roomCodeInputRef.current?.focus();
      return;
    }
    setJoining(true);
    try {
      const res = await joinCareerByCode(roomCode, displayName.trim() || undefined);
      if (!res.ok) {
        setJoinError(res.error ?? 'Não foi possível entrar na sala.');
      }
    } finally {
      setJoining(false);
    }
  };

  const focusRoomCodeInput = () => {
    roomCodeInputRef.current?.focus();
    roomCodeInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-gradient-to-br from-[#07160f] via-[#0c2317] to-[#06101b] text-white flex flex-col justify-between">
      {/* Full-bleed Aerial Maracanã Flamengo Matchday + Cristo Redentor Backdrop */}
      {!heroImgFailed && (
        <img
          src={HERO_IMG}
          alt="Vista aérea do Maracanã lotado em dia de jogo do Flamengo com o Cristo Redentor ao fundo no Rio de Janeiro"
          referrerPolicy="no-referrer"
          onError={() => setHeroImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover object-center scale-[1.01]"
        />
      )}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(106deg, rgba(6,16,12,0.88) 0%, rgba(6,16,12,0.62) 48%, rgba(6,16,12,0.34) 100%)',
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(6,14,18,0.28) 0%, rgba(6,14,18,0.04) 36%, rgba(6,14,12,0.66) 100%)',
        }}
      />

      {/* Top Bar */}
      <div className="relative z-10 max-w-7xl w-full mx-auto px-5 sm:px-8 pt-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-white/95 p-1.5 shadow-lg ring-1 ring-amber-400/50 flex items-center justify-center shrink-0">
            <img
              src={BRASILEIRAO_TROPHY_ICON}
              alt="Taça do Brasileirão"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain block"
            />
          </div>
          <span className="font-display text-2xl font-extrabold tracking-wide whitespace-nowrap">
            SÉRIE A 2026
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap justify-end">
          <span
            data-testid="connection-status-pill"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${
              isOnlineMode()
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                : 'bg-amber-500/20 border-amber-400/40 text-amber-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isOnlineMode() ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <span>
              {isOnlineMode() ? 'Online · Supabase' : 'Offline · Configure VITE_* na Vercel'}
            </span>
          </span>
          {authEmail && (
            <span className="hidden md:inline text-xs text-white/75 truncate max-w-[220px]">
              {authEmail}
            </span>
          )}
          <button
            type="button"
            onClick={onOpenMotionLab}
            className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span>Motion Lab</span>
          </button>
          <PWAInstallButton compact />
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sair da conta"
              className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-4 h-4 text-white/80" />
              <span>Sair</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Split Stage: Hero CTAs + Join by Code & User's Careers */}
      <div className="relative z-10 max-w-7xl w-full mx-auto px-5 sm:px-8 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: MOTION_DURATIONS.slow, ease: MOTION_EASINGS.enter }}
          className="lg:col-span-7 max-w-xl space-y-6 lg:pt-4"
        >
          <div className="space-y-2">
            <p className="text-xs font-semibold tracking-[0.18em] uppercase text-amber-300">
              Temporada Oficial · 20 Clubes · 38 Rodadas
            </p>
            <h1 className="font-display text-5xl sm:text-7xl font-extrabold leading-[0.94] tracking-tight text-white">
              BRASILEIRÃO 2026
              <span className="block text-amber-400">MODO CARREIRA</span>
            </h1>
          </div>

          <p className="text-base sm:text-lg text-white/85 leading-relaxed max-w-lg">
            Crie uma sala privada para seus amigos ou entre usando o código da sala para escolher seu
            clube, disputar leilões multiplayer e acompanhar as rodadas ao vivo.
          </p>

          {/* Primary Actions: Join Room Code or Create Multiplayer Room */}
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-2">
            <button
              type="button"
              data-testid="entry-focus-code-btn"
              onClick={focusRoomCodeInput}
              className="min-h-[52px] px-6 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#111814] font-bold text-base inline-flex items-center justify-center gap-2 shadow-xl transition-transform active:scale-[0.98] whitespace-nowrap cursor-pointer"
            >
              <KeyRound className="w-5 h-5" />
              <span>Entrar com Código da Sala</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              data-testid="entry-create-career-btn"
              onClick={goToWizard}
              className="min-h-[52px] px-6 rounded-xl bg-emerald-700/90 hover:bg-emerald-600 text-white border border-white/20 font-semibold text-base inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98] whitespace-nowrap cursor-pointer"
            >
              <PlusCircle className="w-5 h-5" />
              <span>Criar Carreira Multiplayer</span>
            </button>
          </div>
        </motion.div>

        {/* Right Column: Join Room Card + User's Own Joined/Created Careers */}
        <div className="lg:col-span-5 space-y-4">
          <motion.section
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: MOTION_DURATIONS.base, ease: MOTION_EASINGS.enter }}
            data-testid="entry-join-room-card"
            className="rounded-2xl bg-[#091810]/88 backdrop-blur-md border border-amber-400/30 p-4 sm:p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-300" />
                <h2 className="font-display text-2xl font-extrabold tracking-tight">
                  Entrar em uma Sala
                </h2>
              </div>
              <span className="text-[11px] text-amber-300 font-semibold">Código de Convite</span>
            </div>

            <form onSubmit={handleJoinSubmit} className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-white/85">
                  Código ou Link da Sala
                </span>
                <input
                  ref={roomCodeInputRef}
                  type="text"
                  data-testid="room-code-input"
                  value={roomCode}
                  onChange={(e) => {
                    setRoomCode(e.target.value);
                    if (joinError) setJoinError(null);
                  }}
                  placeholder="Ex: K7M9P2 ou link da sala"
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-white/10 border border-white/20 text-sm font-semibold text-white placeholder:text-white/45 focus:outline-none focus:ring-2 focus:ring-amber-400/50"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-white/85">
                  Seu Nome na Sala
                </span>
                <input
                  type="text"
                  data-testid="room-display-name-input"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Como seus amigos vão ver você"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/8 border border-white/15 text-sm text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
                />
              </label>

              {joinError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-500/20 border border-red-400/40 px-3 py-2 text-xs font-medium text-red-200"
                >
                  {joinError}
                </div>
              )}

              <button
                type="submit"
                disabled={joining}
                data-testid="join-room-submit-btn"
                className="w-full min-h-[46px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-[#111814] font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg transition-transform active:scale-[0.98] cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>{joining ? 'Entrando na Sala...' : 'Entrar na Sala'}</span>
              </button>
            </form>
          </motion.section>

          <motion.section
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: MOTION_DURATIONS.base, ease: MOTION_EASINGS.enter }}
            data-testid="entry-saved-careers"
            className="rounded-2xl bg-[#091810]/85 backdrop-blur-md border border-white/15 p-4 sm:p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
              <h2 className="font-display text-2xl font-extrabold tracking-tight flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-400" />
                <span>Suas Carreiras ({savedCareers.length})</span>
              </h2>
              <span className="text-[11px] text-white/65 font-semibold">Conta atual</span>
            </div>

            {savedCareers.length === 0 ? (
              <p className="text-xs text-white/75 leading-relaxed py-2">
                Você ainda não entrou em nenhuma sala. Cole acima o código enviado pelo
                administrador ou clique em <strong>Criar Carreira Multiplayer</strong>.
              </p>
            ) : (
              <div className="space-y-2 max-h-[260px] overflow-y-auto pr-0.5">
                {savedCareers.map((c) => {
                  const isConfirming = confirmDeleteId === c.id;
                  const canDelete = c.isAdmin !== false;
                  return (
                    <div
                      key={c.id}
                      data-testid={`entry-career-card-${c.id}`}
                      className="p-3 rounded-xl bg-white/6 border border-white/10 flex flex-wrap items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="font-bold text-sm text-white truncate">{c.nome}</p>
                          {c.roomCode && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 font-mono text-[10px] font-bold shrink-0">
                              {c.roomCode}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-white/75 font-tabular mt-0.5">
                          {c.clubName ? `${c.clubName} · ` : ''}
                          {c.phase === 'lobby'
                            ? 'No Lobby · Escolha de Clubes'
                            : `Temp. ${c.temporada} · Rod. ${c.rodada}/38`}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => loadSavedCareerById(c.id)}
                          className="min-h-[34px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#111814] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>Entrar</span>
                        </button>

                        {canDelete &&
                          (!isConfirming ? (
                            <button
                              type="button"
                              aria-label={`Excluir carreira ${c.nome}`}
                              onClick={() => setConfirmDeleteId(c.id)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-red-500/20 hover:bg-red-500/35 text-red-200 border border-red-400/30 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Excluir</span>
                            </button>
                          ) : (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteSavedCareer(c.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[34px] px-2 rounded-lg bg-white/15 text-white text-xs font-semibold cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.section>
        </div>
      </div>

      {/* Footer */}
      <div className="relative z-10 max-w-7xl w-full mx-auto px-5 sm:px-8 pb-6 flex flex-wrap items-center justify-between gap-3 text-xs text-white/65">
        <span>Motor 2D PixiJS Determinístico · Regras CBF · Salas Privadas por Código</span>
        <span>Apenas convidados com o código entram na sala</span>
      </div>
    </div>
  );
};
