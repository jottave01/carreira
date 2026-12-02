import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Copy, Check, KeyRound, Lock, Play, Send, Users } from 'lucide-react';
import { useCareer } from '../../store/CareerContext';
import { ClubCrest } from '../ui/ClubCrest';
import { formatBRL } from '../../design/tokens';
import { MOTION_SPRINGS, VARIANTS } from '../../motion/tokens';
import { computeClubEffectiveOverall } from '../../engine/continentalCups';

type SortKey = 'reputacao' | 'caixa' | 'overall' | 'torcida';

export const LobbyScreen: React.FC = () => {
  const {
    state,
    userClub,
    claimClub,
    sendChatMessage,
    startCareerFromLobby,
    enterActiveCareerFromLobby,
    exitCareerToMenu,
    pushToast,
  } = useCareer();

  const [sortBy, setSortBy] = useState<SortKey>('overall');
  const [filterAvail, setFilterAvail] = useState<'all' | 'free'>('all');
  const [search, setSearch] = useState('');
  const [chatText, setChatText] = useState('');
  const [shakingClubId, setShakingClubId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copied, setCopied] = useState(false);

  const meParticipant = useMemo(
    () => state.participants.find((p) => p.id === state.currentUserId) ?? null,
    [state.participants, state.currentUserId]
  );
  const isAdmin = meParticipant?.isAdmin ?? true;
  const careerStartedAlready =
    state.rodadaAtual > 0 || state.adminLogs.some((l) => l.acao === 'Carreira iniciada');
  const roomCode = state.config.roomCode ?? state.config.id;

  const clubAvgOverall = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of state.clubs) {
      map.set(c.id, computeClubEffectiveOverall(c, state.players));
    }
    return map;
  }, [state.clubs, state.players]);

  const sortedClubs = useMemo(() => {
    return state.clubs
      .filter((c) => {
        if (filterAvail === 'free' && c.ownerId !== null) return false;
        if (search && !c.nomeCurto.toLowerCase().includes(search.toLowerCase()) && !c.cidade.toLowerCase().includes(search.toLowerCase())) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'overall') return (clubAvgOverall.get(b.id) ?? 70) - (clubAvgOverall.get(a.id) ?? 70);
        if (sortBy === 'caixa') return b.caixa - a.caixa;
        if (sortBy === 'torcida') return b.torcida - a.torcida;
        return b.reputacao - a.reputacao;
      });
  }, [state.clubs, filterAvail, search, sortBy, clubAvgOverall]);

  const handleSelectClub = (clubId: string) => {
    const res = claimClub(clubId);
    if (!res.ok) {
      setShakingClubId(clubId);
      pushToast({ titulo: 'Clube indisponível', mensagem: res.error, tipo: 'alerta' });
      setTimeout(() => setShakingClubId(null), 420);
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    sendChatMessage(chatText);
    setChatText('');
  };

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(roomCode).catch(() => {});
    setCopiedCode(true);
    pushToast({ titulo: 'Código da sala copiado', mensagem: roomCode, tipo: 'sucesso' });
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleCopy = () => {
    navigator.clipboard?.writeText(state.config.linkConvite).catch(() => {});
    setCopied(true);
    pushToast({ titulo: 'Link da sala copiado', tipo: 'sucesso' });
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="min-h-screen bg-[var(--surface-canvas)] text-[var(--ink-primary)] py-5 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Top Lobby Header */}
        <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                Sala Privada Multiplayer · Escolha de Clubes (quem clicar primeiro leva)
              </p>
              <span
                data-testid="lobby-room-code-badge"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-400/20 border border-amber-500/40 text-amber-800 dark:text-amber-300 font-mono text-xs font-extrabold tracking-widest"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>CÓDIGO: {roomCode}</span>
              </span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold leading-tight mt-0.5">
              {state.config.nome}
            </h1>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              Apenas amigos com o código entram na sala · Clubes livres viram CPU · Janela inicial de {state.config.janelaInicialHoras}h
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void exitCareerToMenu()}
              className="min-h-[44px] px-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar ao Menu</span>
            </button>

            <button
              type="button"
              onClick={handleCopyCode}
              className="min-h-[44px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#111814] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedCode ? 'Código Copiado' : 'Copiar Código'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[44px] px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Link Copiado' : 'Copiar Link'}</span>
            </button>

            {isAdmin ? (
              <button
                type="button"
                onClick={startCareerFromLobby}
                disabled={!userClub}
                className="min-h-[46px] px-6 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] font-bold text-sm inline-flex items-center gap-2 disabled:opacity-45 shadow-md transition-transform active:scale-[0.98] cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Iniciar Carreira (Admin)</span>
              </button>
            ) : careerStartedAlready ? (
              <button
                type="button"
                onClick={enterActiveCareerFromLobby}
                disabled={!userClub}
                className="min-h-[46px] px-6 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] font-bold text-sm inline-flex items-center gap-2 disabled:opacity-45 shadow-md transition-transform active:scale-[0.98] cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Entrar no Campeonato</span>
              </button>
            ) : (
              <span className="min-h-[44px] px-4 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--ink-secondary)] inline-flex items-center gap-2">
                <Lock className="w-3.5 h-3.5" />
                <span>Aguardando o Admin iniciar...</span>
              </span>
            )}
          </div>
        </div>

        {/* Main 2-Column Layout: Club Selection Grid + Presence & Live Chat */}
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* Left: Club Grid (8 cols) */}
          <div className="lg:col-span-8 space-y-4">
            {/* Filters & Sort Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar clube ou cidade..."
                  aria-label="Buscar clube"
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-sm"
                />
                <div className="flex p-1 rounded-xl bg-[var(--surface-subtle)] shrink-0">
                  <button
                    type="button"
                    onClick={() => setFilterAvail('all')}
                    className={`px-3 min-h-[34px] rounded-lg text-xs font-semibold ${
                      filterAvail === 'all' ? 'bg-[var(--surface-card)] shadow-sm' : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    Todos (20)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterAvail('free')}
                    className={`px-3 min-h-[34px] rounded-lg text-xs font-semibold ${
                      filterAvail === 'free' ? 'bg-[var(--surface-card)] shadow-sm' : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    Livres
                  </button>
                </div>
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="Ordenar clubes"
                className="min-h-[42px] px-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs font-semibold"
              >
                <option value="overall">Ordenar: Overall</option>
                <option value="caixa">Ordenar: Caixa (R$)</option>
                <option value="reputacao">Ordenar: Reputação</option>
                <option value="torcida">Ordenar: Torcida</option>
              </select>
            </div>

            {/* 20 Clubs Grid */}
            <motion.div
              variants={VARIANTS.staggerContainer}
              initial="hidden"
              animate="visible"
              className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3"
            >
              {sortedClubs.map((club) => {
                const isMine = club.ownerId === state.currentUserId;
                const isTakenByOther = club.ownerId !== null && !isMine;
                const avgOvr = clubAvgOverall.get(club.id) ?? 72;
                const isShaking = shakingClubId === club.id;

                return (
                  <motion.button
                    key={club.id}
                    type="button"
                    variants={VARIANTS.staggerItem}
                    animate={isShaking ? { x: [0, -7, 7, -5, 5, 0] } : { x: 0 }}
                    transition={{ duration: 0.32 }}
                    onClick={() => handleSelectClub(club.id)}
                    className={`text-left rounded-2xl p-4 border transition-all active:scale-[0.98] ${
                      isMine
                        ? 'bg-[var(--surface-card)] border-2 border-[var(--club-primary)] shadow-md'
                        : isTakenByOther
                          ? 'bg-[var(--surface-subtle)]/70 border-[var(--border-hairline)] opacity-75'
                          : 'bg-[var(--surface-card)] border-[var(--border-hairline)] hover:border-emerald-700/40 shadow-sm'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <motion.div layoutId={isMine ? `crest-fly-${club.id}` : undefined}>
                          <ClubCrest club={club} size={46} />
                        </motion.div>
                        <div className="min-w-0">
                          <p className="font-display text-xl font-bold leading-tight truncate">
                            {club.nomeCurto}
                          </p>
                          <p className="text-xs text-[var(--ink-muted)] truncate">
                            {club.cidade} · {club.estado}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-display text-2xl font-extrabold font-tabular leading-none">
                          {avgOvr}
                        </span>
                        <span className="block text-[10px] text-[var(--ink-muted)]">OVR</span>
                      </div>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-[var(--border-hairline)] grid grid-cols-3 gap-2 text-[11px]">
                      <div>
                        <span className="text-[var(--ink-muted)] block">Caixa</span>
                        <span className="font-tabular font-semibold">{formatBRL(club.caixa, true)}</span>
                      </div>
                      <div>
                        <span className="text-[var(--ink-muted)] block">Reputação</span>
                        <span className="font-tabular font-semibold">{club.reputacao}/100</span>
                      </div>
                      <div>
                        <span className="text-[var(--ink-muted)] block">Torcida</span>
                        <span className="font-tabular font-semibold">
                          {(club.torcida / 1_000_000).toFixed(1)}M
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between text-xs">
                      {isMine ? (
                        <span className="font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> Seu Clube ({club.ownerName})
                        </span>
                      ) : isTakenByOther ? (
                        <span className="font-semibold text-amber-700 dark:text-amber-400 inline-flex items-center gap-1">
                          <Lock className="w-3.5 h-3.5" /> {club.ownerName}
                        </span>
                      ) : (
                        <span className="text-[var(--ink-muted)]">Disponível · Clique para assumir</span>
                      )}
                    </div>
                  </motion.button>
                );
              })}
            </motion.div>
          </div>

          {/* Right: Connected Participants + Live Room Chat (4 cols) */}
          <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-5">
            {/* Participants Card */}
            <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-bold inline-flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Na Sala ({state.participants.length}/{state.config.numHumanos})</span>
                </h2>
                <span className="text-xs text-[var(--ink-muted)]">Tempo real</span>
              </div>

              <div className="space-y-2">
                {state.participants.map((p) => {
                  const pClub = state.clubs.find((c) => c.id === p.clubeId);
                  return (
                    <motion.div
                      key={p.id}
                      initial={{ opacity: 0, scale: 0.92 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={MOTION_SPRINGS.soft}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative shrink-0">
                          <div
                            className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white"
                            style={{ backgroundColor: p.avatarCor }}
                          >
                            {p.iniciais}
                          </div>
                          {p.isOnline && (
                            <span
                              className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-[var(--surface-canvas)]"
                              title="Conectado"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">
                            {p.nome} {p.isAdmin ? '(Admin)' : ''}
                          </p>
                          <p className="text-[11px] text-[var(--ink-muted)] truncate">
                            {pClub ? pClub.nomeCurto : 'Escolhendo clube...'}
                          </p>
                        </div>
                      </div>
                      {pClub && <ClubCrest club={pClub} size={28} />}
                    </motion.div>
                  );
                })}
              </div>
            </div>

            {/* Live Room Chat */}
            <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 flex flex-col h-[340px]">
              <h2 className="font-display text-xl font-bold pb-2.5 border-b border-[var(--border-hairline)]">
                Chat da Sala
              </h2>
              <div className="flex-1 overflow-y-auto py-3 space-y-2.5 pr-1">
                {state.chat.map((msg) => (
                  <div key={msg.id} className="text-xs leading-relaxed">
                    {msg.tipo === 'system' ? (
                      <p className="text-[var(--ink-muted)] italic">{msg.texto}</p>
                    ) : (
                      <div>
                        <span className="font-bold mr-1.5" style={{ color: msg.senderColor }}>
                          {msg.senderName}:
                        </span>
                        <span className="text-[var(--ink-primary)]">{msg.texto}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <form onSubmit={handleSendChat} className="pt-2 border-t border-[var(--border-hairline)] flex gap-2">
                <input
                  type="text"
                  maxLength={280}
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Enviar mensagem na sala..."
                  aria-label="Mensagem do chat"
                  className="flex-1 min-h-[42px] px-3 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-xs"
                />
                <button
                  type="submit"
                  aria-label="Enviar mensagem"
                  className="min-h-[42px] min-w-[44px] rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] flex items-center justify-center"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
