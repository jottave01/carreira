import { computeCanonicalStateHash } from '../engine/authoritative/stateHash';
import { aggregateMatchEvents } from '../engine/liveStats';
import {
  compareMatchCommands,
  sortMatchEventsChronologically,
  toMatchTotalSeconds,
} from '../engine/matchEvents';
import { reconcileCareerIntegrity } from '../services/careerPersistence';
import type {
  BidEntry,
  CareerPhase,
  CareerState,
  ChatMessage,
  ClubTactics,
  MatchCommand,
  MatchEvent,
  NewsItem,
  Player,
  SeasonCupsState,
  TransferAuction,
  TransferHistoryEntry,
} from '../types/domain';

export interface CareerEventRecord {
  seq: number;
  k: string;
  d: Record<string, unknown>;
  ts?: number;
}

export interface ApplyEventResult {
  state: CareerState;
  applied: boolean;
  needsCheckpointReload?: boolean;
  expectedStateHash?: string;
  checkpointPath?: string | null;
}

export interface ApplyBatchResult {
  state: CareerState;
  lastSeq: number;
  gapStartSeq: number | null;
  bufferedFutureEvents: CareerEventRecord[];
  needsCheckpointReload: boolean;
  expectedStateHash: string | null;
  checkpointPath: string | null;
}

function emptyTeamStats() {
  return {
    posse: 50,
    xg: 0,
    finalizacoes: 0,
    finalizacoesNoGol: 0,
    escanteios: 0,
    faltas: 0,
    amarelos: 0,
    vermelhos: 0,
    passesCertos: 0,
    defesas: 0,
  };
}

/**
 * Pure, deterministic state reducer for server-emitted `career_events`.
 * Never calls Date.now() / Math.random() or performs network I/O.
 */
export function applyCareerEvent(
  state: CareerState,
  event: CareerEventRecord
): ApplyEventResult {
  const d = event.d ?? {};

  switch (event.k) {
    case 'tactics_committed': {
      const clubId = String(d.clubId ?? '');
      const tatica = d.tatica as ClubTactics | undefined;
      if (!clubId || !tatica) return { state, applied: false };
      let changed = false;
      const clubs = state.clubs.map((c) => {
        if (c.id !== clubId) return c;
        changed = true;
        return { ...c, tatica: { ...tatica } };
      });
      return changed
        ? {
            state: {
              ...state,
              clubs,
              stateRevision: (state.stateRevision ?? 1) + 1,
            },
            applied: true,
          }
        : { state, applied: false };
    }

    case 'auction_opened': {
      const auctionId = String(d.auctionId ?? '');
      const playerId = String(d.playerId ?? '');
      const clubId = String(d.clubId ?? '');
      const fee = Number(d.fee ?? 0);
      const salary = Number(d.salary ?? 0);
      const years = Number(d.years ?? 3);
      const openedAt = Number(d.openedAt ?? event.ts ?? state.clockNowMs);
      const closesAt = Number(d.closesAt ?? openedAt + 5 * 3600_000);
      if (!auctionId || !playerId || !clubId || fee <= 0) {
        return { state, applied: false };
      }
      if (state.auctions.some((a) => a.id === auctionId)) {
        return { state, applied: false };
      }

      const existingPlayer =
        state.marketPool.find((p) => p.id === playerId) ??
        state.players.find((p) => p.id === playerId);
      const rawSnap = (d.playerSnapshot ?? {}) as Partial<Player>;
      const playerSnapshot: Player = existingPlayer
        ? { ...existingPlayer, ...rawSnap }
        : {
            id: playerId,
            nome: String(rawSnap.nome ?? 'Jogador'),
            nacionalidade: String(rawSnap.nacionalidade ?? 'Brasil'),
            bandeira: String(rawSnap.bandeira ?? '🇧🇷'),
            idade: Number(rawSnap.idade ?? 24),
            posicao: rawSnap.posicao ?? 'MC',
            posicoesSecundarias: rawSnap.posicoesSecundarias ?? [],
            pe: rawSnap.pe ?? 'Direito',
            overall: Number(rawSnap.overall ?? 75),
            potencial: Number(rawSnap.potencial ?? 78),
            atributos: rawSnap.atributos ?? {
              ritmo: 74,
              finalizacao: 72,
              passe: 74,
              drible: 74,
              defesa: 65,
              fisico: 73,
              goleiro: 20,
            },
            valorMercado: Number(rawSnap.valorMercado ?? fee),
            salarioMensal: Number(rawSnap.salarioMensal ?? salary),
            fimContrato: rawSnap.fimContrato ?? `${state.temporadaAtual + years}-12`,
            clubeId: rawSnap.clubeId ?? null,
            clubeAtualNome: String(rawSnap.clubeAtualNome ?? 'Mercado Internacional'),
            ligaOrigem: rawSnap.ligaOrigem,
            moral: 85,
            condicaoFisica: 95,
            lesaoRodadas: 0,
            suspensoRodadas: 0,
            cartoesAmarelosAcumulados: 0,
            stats: rawSnap.stats ?? {
              jogos: 0,
              gols: 0,
              assistencias: 0,
              amarelos: 0,
              vermelhos: 0,
              notaMedia: 7.0,
              minutos: 0,
            },
            avatarSeed: rawSnap.avatarSeed ?? 1,
          };

      const bidEntry: BidEntry = {
        id: `bid_${openedAt}_${clubId}`,
        clubId,
        clubName: String(d.clubName ?? clubId),
        ownerName: String(d.ownerName ?? 'Técnico'),
        isBot: Boolean(d.isBot),
        valorTransferencia: fee,
        salarioMensal: salary,
        duracaoAnos: years,
        timestamp: openedAt,
      };

      const newAuction: TransferAuction = {
        id: auctionId,
        playerId,
        playerSnapshot,
        status: 'ativo',
        abertoEm: openedAt,
        encerraEm: closesAt,
        extensoesAntiSnipe: 0,
        lances: [bidEntry],
        lanceAtual: bidEntry,
        participantesClubIds: [clubId],
      };

      const clubs = state.clubs.map((c) =>
        c.id === clubId ? { ...c, caixaReservado: c.caixaReservado + fee } : c
      );

      return {
        state: {
          ...state,
          clubs,
          auctions: [newAuction, ...state.auctions],
          stateRevision: (state.stateRevision ?? 1) + 1,
        },
        applied: true,
      };
    }

    case 'auction_bid': {
      const auctionId = String(d.auctionId ?? '');
      const clubId = String(d.clubId ?? '');
      const fee = Number(d.fee ?? 0);
      const salary = Number(d.salary ?? 0);
      const years = Number(d.years ?? 3);
      const closesAt = Number(d.closesAt ?? 0);
      const antiSnipeCount = Number(d.antiSnipeCount ?? 0);
      const timestamp = Number(d.timestamp ?? event.ts ?? state.clockNowMs);
      const target = state.auctions.find((a) => a.id === auctionId);
      if (!target || !clubId || fee <= 0) return { state, applied: false };

      const prevClubId = target.lanceAtual?.clubId;
      const prevFee = target.lanceAtual?.valorTransferencia ?? 0;

      const bidEntry: BidEntry = {
        id: `bid_${timestamp}_${clubId}`,
        clubId,
        clubName: String(d.clubName ?? clubId),
        ownerName: String(d.ownerName ?? 'Técnico'),
        isBot: Boolean(d.isBot),
        valorTransferencia: fee,
        salarioMensal: salary,
        duracaoAnos: years,
        timestamp,
      };

      const clubs = state.clubs.map((c) => {
        if (prevClubId === clubId && c.id === clubId) {
          return {
            ...c,
            caixaReservado: Math.max(0, c.caixaReservado - prevFee) + fee,
          };
        }
        if (c.id === prevClubId && prevClubId !== clubId) {
          return {
            ...c,
            caixaReservado: Math.max(0, c.caixaReservado - prevFee),
          };
        }
        if (c.id === clubId) {
          return {
            ...c,
            caixaReservado: c.caixaReservado + fee,
          };
        }
        return c;
      });

      const auctions = state.auctions.map((a) =>
        a.id === auctionId
          ? {
              ...a,
              encerraEm: closesAt > 0 ? closesAt : a.encerraEm,
              extensoesAntiSnipe: antiSnipeCount,
              lanceAtual: bidEntry,
              lances: [bidEntry, ...a.lances].slice(0, 30),
              participantesClubIds: a.participantesClubIds.includes(clubId)
                ? a.participantesClubIds
                : [...a.participantesClubIds, clubId],
            }
          : a
      );

      return {
        state: {
          ...state,
          clubs,
          auctions,
          stateRevision: (state.stateRevision ?? 1) + 1,
        },
        applied: true,
      };
    }

    case 'auction_closed': {
      const auctionId = String(d.auctionId ?? '');
      const status = d.status === 'cancelado' ? 'cancelado' : 'encerrado';
      const target = state.auctions.find((a) => a.id === auctionId);
      if (!target) return { state, applied: false };

      let clubs = state.clubs;
      if (status === 'cancelado' && target.lanceAtual?.clubId) {
        const prevClubId = target.lanceAtual.clubId;
        const prevFee = target.lanceAtual.valorTransferencia ?? 0;
        clubs = state.clubs.map((c) =>
          c.id === prevClubId
            ? { ...c, caixaReservado: Math.max(0, c.caixaReservado - prevFee) }
            : c
        );
      }

      const auctions = state.auctions.map((a) =>
        a.id === auctionId ? { ...a, status: status as 'encerrado' | 'cancelado' } : a
      );

      return {
        state: {
          ...state,
          clubs,
          auctions,
          stateRevision: (state.stateRevision ?? 1) + 1,
        },
        applied: true,
      };
    }

    case 'transfer_done': {
      const transferId = String(d.transferId ?? '');
      const playerId = String(d.playerId ?? '');
      const origemClubId = (d.origemClubId as string | null | undefined) ?? null;
      const destinoClubId = String(d.destinoClubId ?? '');
      const fee = Number(d.fee ?? 0);
      const salary = Number(d.salary ?? 0);
      const contractEnd = typeof d.contractEnd === 'string' ? d.contractEnd : undefined;
      const timestamp = Number(d.timestamp ?? event.ts ?? state.clockNowMs);
      if (!transferId || !playerId) return { state, applied: false };

      if (state.transfers.some((t) => t.id === transferId)) {
        return { state, applied: false };
      }

      const destClub = state.clubs.find((c) => c.id === destinoClubId);
      const isDomesticDest = Boolean(destClub);

      const clubs = state.clubs.map((c) => {
        if (c.id === destinoClubId) {
          return {
            ...c,
            caixa: c.caixa - fee,
            caixaReservado: Math.max(0, c.caixaReservado - fee),
          };
        }
        if (origemClubId && c.id === origemClubId) {
          return {
            ...c,
            caixa: c.caixa + fee,
          };
        }
        return c;
      });

      const fromMarket = state.marketPool.find((p) => p.id === playerId);
      let players = state.players;
      let marketPool = state.marketPool;

      if (isDomesticDest) {
        marketPool = state.marketPool.filter((p) => p.id !== playerId);
        const existsInPlayers = players.some((p) => p.id === playerId);
        if (existsInPlayers) {
          players = players.map((p) =>
            p.id === playerId
              ? {
                  ...p,
                  clubeId: destinoClubId,
                  clubeAtualNome: destClub?.nomeCurto ?? p.clubeAtualNome,
                  salarioMensal: salary > 0 ? salary : p.salarioMensal,
                  fimContrato: contractEnd ?? p.fimContrato,
                }
              : p
          );
        } else if (fromMarket) {
          players = [
            ...players,
            {
              ...fromMarket,
              clubeId: destinoClubId,
              clubeAtualNome: destClub?.nomeCurto ?? fromMarket.clubeAtualNome,
              salarioMensal: salary > 0 ? salary : fromMarket.salarioMensal,
              fimContrato: contractEnd ?? fromMarket.fimContrato,
            },
          ];
        }
      } else {
        players = players.map((p) =>
          p.id === playerId ? { ...p, clubeId: null } : p
        );
      }

      const existingPlayer =
        players.find((p) => p.id === playerId) ?? fromMarket;

      const entry: TransferHistoryEntry = {
        id: transferId,
        playerId,
        playerName: String(d.playerName ?? existingPlayer?.nome ?? 'Jogador'),
        playerOverall: Number(
          d.playerOverall ?? existingPlayer?.overall ?? 75
        ),
        posicao: (d.posicao as TransferHistoryEntry['posicao']) ??
          existingPlayer?.posicao ??
          'MC',
        origemClubId,
        origemNome: String(d.origemNome ?? 'Mercado Internacional'),
        destinoClubId,
        destinoNome: String(d.destinoNome ?? destClub?.nomeCurto ?? 'Clube'),
        destinoSlug: destClub?.slug,
        valor: fee,
        salarioMensal: salary,
        temporada: state.temporadaAtual,
        rodada: state.rodadaAtual,
        timestamp,
      };

      const reconciled = reconcileCareerIntegrity({
        ...state,
        clubs,
        players,
        marketPool,
        transfers: [entry, ...state.transfers].slice(0, 120),
        stateRevision: (state.stateRevision ?? 1) + 1,
      });

      return { state: reconciled, applied: true };
    }

    case 'chat_message': {
      const id = String(d.id ?? '');
      if (!id || state.chat.some((m) => m.id === id)) {
        return { state, applied: false };
      }
      const msg: ChatMessage = {
        id,
        senderId: String(d.senderId ?? ''),
        senderName: String(d.senderName ?? 'Técnico'),
        senderColor: String(d.senderColor ?? '#166534'),
        texto: String(d.texto ?? ''),
        timestamp: Number(d.timestamp ?? event.ts ?? state.clockNowMs),
        tipo: 'chat',
      };
      return {
        state: {
          ...state,
          chat: [...state.chat, msg].slice(-120),
        },
        applied: true,
      };
    }

    case 'phase_changed': {
      const phase = d.phase as CareerPhase | undefined;
      if (!phase || !['entry', 'wizard', 'lobby', 'active'].includes(phase)) {
        return { state, applied: false };
      }
      return {
        state: {
          ...state,
          phase,
          stateRevision: (state.stateRevision ?? 1) + 1,
        },
        applied: true,
      };
    }

    case 'room_created': {
      return { state, applied: true };
    }

    case 'participant_joined': {
      const userId = String(d.userId ?? '');
      const displayName = String(d.displayName ?? 'Técnico');
      const avatarColor = String(d.avatarColor ?? '#1D4ED8');
      const isAdmin = Boolean(d.isAdmin);
      const joinedAt = Number(d.joinedAt ?? event.ts ?? state.clockNowMs);
      if (!userId) return { state, applied: false };

      const exists = state.participants.some((p) => p.id === userId);
      const participants = exists
        ? state.participants.map((p) =>
            p.id === userId
              ? { ...p, nome: displayName, avatarCor: avatarColor, isOnline: true }
              : p
          )
        : [
            ...state.participants,
            {
              id: userId,
              nome: displayName,
              avatarCor: avatarColor,
              iniciais: displayName.slice(0, 2).toUpperCase(),
              isAdmin,
              isOnline: true,
              clubeId: null,
              joinedAt,
            },
          ];

      const joinMsgId = `chat_join_${userId}`;
      const hasJoinMsg = state.chat.some((m) => m.id === joinMsgId);
      const chat: ChatMessage[] = hasJoinMsg
        ? state.chat
        : [
            ...state.chat,
            {
              id: joinMsgId,
              senderId: 'system',
              senderName: 'Sala',
              senderColor: avatarColor,
              texto: `${displayName} entrou na sala!`,
              timestamp: joinedAt,
              tipo: 'system' as const,
            },
          ].slice(-120);

      return {
        state: {
          ...state,
          participants,
          chat,
          stateRevision: (state.stateRevision ?? 1) + 1,
        },
        applied: true,
      };
    }

    case 'club_assigned': {
      const userId = String(d.userId ?? '');
      const clubId = String(d.clubId ?? '');
      const ownerName = String(d.ownerName ?? 'Técnico');
      if (!userId || !clubId) return { state, applied: false };

      const hasParticipant = state.participants.some((p) => p.id === userId);
      const participants = hasParticipant
        ? state.participants.map((p) =>
            p.id === userId ? { ...p, clubeId: clubId, nome: ownerName } : p
          )
        : [
            ...state.participants,
            {
              id: userId,
              nome: ownerName,
              avatarCor: '#1D4ED8',
              iniciais: ownerName.slice(0, 2).toUpperCase(),
              isAdmin: false,
              isOnline: true,
              clubeId: clubId,
              joinedAt: Number(event.ts ?? state.clockNowMs),
            },
          ];

      let claimedClubName = clubId;
      let claimedClubColor = '#166534';
      const clubs = state.clubs.map((c) => {
        if (c.id === clubId) {
          claimedClubName = c.nomeCurto;
          claimedClubColor = c.corPrimaria;
          return { ...c, ownerId: userId, ownerName };
        }
        if (c.ownerId === userId) {
          return { ...c, ownerId: null, ownerName: null };
        }
        return c;
      });

      const claimMsgId = `chat_claim_${event.seq}`;
      const chat: ChatMessage[] =
        state.phase === 'lobby' && !state.chat.some((m) => m.id === claimMsgId)
          ? [
              ...state.chat,
              {
                id: claimMsgId,
                senderId: 'system',
                senderName: 'Sala',
                senderColor: claimedClubColor,
                texto: `${ownerName} assumiu o comando do ${claimedClubName}!`,
                timestamp: Number(event.ts ?? state.clockNowMs),
                tipo: 'system' as const,
              },
            ].slice(-120)
          : state.chat;

      return {
        state: {
          ...state,
          participants,
          clubs,
          chat,
          stateRevision: (state.stateRevision ?? 1) + 1,
        },
        applied: true,
      };
    }

    case 'schedule_updated': {
      const nextRoundAt = Number(d.nextRoundAt ?? 0);
      if (!Number.isFinite(nextRoundAt) || nextRoundAt <= 0) {
        return { state, applied: false };
      }
      const targetRound = state.rodadaAtual + 1;
      const fixtures = state.fixtures.map((f) =>
        f.rodada === targetRound && f.status === 'agendado'
          ? { ...f, scheduledAt: nextRoundAt }
          : f
      );
      return {
        state: { ...state, fixtures },
        applied: true,
      };
    }

function upsertLiveCommand(
  existing: MatchCommand[],
  incoming: MatchCommand
): MatchCommand[] {
  const filtered = incoming.id
    ? existing.filter((c) => c.id !== incoming.id)
    : existing;
  return [...filtered, incoming].sort(compareMatchCommands);
}

    case 'match_command_queued': {
      const fixtureId = String(d.fixtureId ?? '');
      const minuto = Math.max(1, Math.min(120, Math.floor(Number(d.minute ?? 1))));
      const segundo = Math.max(0, Math.min(59, Math.floor(Number(d.second ?? 0))));
      const commandSeq =
        typeof d.commandSeq === 'number' && Number.isFinite(d.commandSeq)
          ? d.commandSeq
          : undefined;
      const commandId =
        typeof d.commandId === 'string' && d.commandId.trim() ? d.commandId.trim() : undefined;
      const lado = d.side === 'away' ? 'away' : 'home';
      const tipo = (d.type as MatchCommand['tipo']) ?? 'tactic';
      const rawPayload = (d.payload ?? d.payload_json ?? {}) as Record<string, unknown>;
      if (!fixtureId) return { state, applied: false };
      const existing = state.liveCommands[fixtureId] ?? [];
      const cmd: MatchCommand = {
        ...(commandId ? { id: commandId } : {}),
        minuto,
        segundo,
        ...(commandSeq !== undefined ? { commandSeq } : {}),
        lado,
        tipo,
        ...(typeof rawPayload.playerOutId === 'string' ? { playerOutId: rawPayload.playerOutId } : {}),
        ...(typeof rawPayload.playerInId === 'string' ? { playerInId: rawPayload.playerInId } : {}),
        ...(typeof rawPayload.swapSlotA === 'number' ? { swapSlotA: rawPayload.swapSlotA } : {}),
        ...(typeof rawPayload.swapSlotB === 'number' ? { swapSlotB: rawPayload.swapSlotB } : {}),
        ...(typeof rawPayload.novoModelo === 'string'
          ? { novoModelo: rawPayload.novoModelo as MatchCommand['novoModelo'] }
          : {}),
        ...(typeof rawPayload.novaPostura === 'string'
          ? { novaPostura: rawPayload.novaPostura as MatchCommand['novaPostura'] }
          : {}),
        ...(typeof rawPayload.novaFormacao === 'string'
          ? { novaFormacao: rawPayload.novaFormacao as MatchCommand['novaFormacao'] }
          : {}),
        source: 'human',
      };
      return {
        state: {
          ...state,
          liveCommands: {
            ...state.liveCommands,
            [fixtureId]: upsertLiveCommand(existing, cmd),
          },
        },
        applied: true,
      };
    }

    case 'round_started': {
      const round = Number(d.round ?? 0);
      const kickoffAt = Number(d.kickoffAt ?? event.ts ?? state.clockNowMs);
      const fxList = Array.isArray(d.fixtures)
        ? (d.fixtures as Array<{ id: string; h: string; a: string }>)
        : [];
      const liveIds = new Set(fxList.map((x) => x.id));
      const userClubId =
        state.clubs.find((c) => c.ownerId === state.currentUserId)?.id ?? null;
      const myFx =
        (userClubId
          ? fxList.find((x) => x.h === userClubId || x.a === userClubId)
          : undefined) ?? fxList[0];

      const fixtures = state.fixtures.map((f) =>
        f.rodada === round || liveIds.has(f.id)
          ? { ...f, status: 'ao_vivo' as const }
          : f
      );
      return {
        state: {
          ...state,
          fixtures,
          activeMatchFixtureId: myFx?.id ?? state.activeMatchFixtureId,
          liveMatchStartedAtMs: kickoffAt,
        },
        applied: true,
      };
    }

    case 'fixture_rev': {
      const fixtureId = String(d.fixtureId ?? '');
      const fromMinute = Math.max(1, Math.floor(Number(d.fromMinute ?? 1)));
      const fromSecond = Math.max(0, Math.min(59, Math.floor(Number(d.fromSecond ?? 0))));
      const cutTotalSec = toMatchTotalSeconds(fromMinute, fromSecond);
      const homeGoals = Number(d.homeGoals ?? 0);
      const awayGoals = Number(d.awayGoals ?? 0);
      const tailEvents = Array.isArray(d.tailEvents)
        ? (d.tailEvents as MatchEvent[])
        : [];
      const rawCommand =
        d.command && typeof d.command === 'object'
          ? (d.command as MatchCommand)
          : null;
      if (!fixtureId) return { state, applied: false };

      let nextLiveCommands = state.liveCommands;
      if (rawCommand) {
        const normalizedCommand: MatchCommand = {
          ...rawCommand,
          ...(typeof d.commandId === 'string' ? { id: d.commandId } : {}),
          minuto: fromMinute,
          segundo: fromSecond,
          ...(typeof d.commandSeq === 'number' ? { commandSeq: d.commandSeq } : {}),
        };
        const existingCmds = state.liveCommands[fixtureId] ?? [];
        nextLiveCommands = {
          ...state.liveCommands,
          [fixtureId]: upsertLiveCommand(existingCmds, normalizedCommand),
        };
      }

      const mergeFixtureResult = (res: NonNullable<CareerState['fixtures'][number]['result']>) => {
        if (tailEvents.length === 0) {
          return { ...res, homeGoals, awayGoals };
        }
        const prefix = res.events.filter((e) => {
          const evSec = toMatchTotalSeconds(e.minuto, e.segundo);
          if (fromSecond < 59) return evSec < cutTotalSec;
          return (
            evSec <= cutTotalSec &&
            !(
              e.minuto === fromMinute &&
              (e.segundo ?? 0) === 59 &&
              e.tacticalChange?.source === 'human'
            )
          );
        });
        const mergedEvents = sortMatchEventsChronologically([
          ...prefix,
          ...tailEvents,
        ]);
        const aggregated = aggregateMatchEvents(mergedEvents, {
          homeClubId: res.homeClubId,
          awayClubId: res.awayClubId,
          isFinished: true,
        });
        return {
          ...res,
          homeGoals,
          awayGoals,
          homeStats: aggregated.homeStats,
          awayStats: aggregated.awayStats,
          shots: aggregated.shots,
          heatmapPoints: aggregated.heatmapPoints,
          playerMatchStats: aggregated.playerMatchStats,
          events: mergedEvents,
        };
      };

      const fixtures = state.fixtures.map((f) => {
        if (f.id !== fixtureId || !f.result) return f;
        return {
          ...f,
          result: mergeFixtureResult(f.result),
        };
      });

      const liveCupFixtures = state.liveCupFixtures?.map((f) => {
        if (f.id !== fixtureId || !f.result) return f;
        return {
          ...f,
          result: mergeFixtureResult(f.result),
        };
      });

      return {
        state: { ...state, liveCommands: nextLiveCommands, fixtures, liveCupFixtures },
        applied: true,
      };
    }

    case 'round_finished': {
      const mode = d.mode === 'cup' ? 'cup' : 'league';
      const round = Number(d.round ?? state.rodadaAtual);
      const results = Array.isArray(d.results)
        ? (d.results as Array<{
            id: string;
            h: string;
            a: string;
            hg: number;
            ag: number;
          }>)
        : [];
      const expectedStateHash =
        typeof d.stateHash === 'string' ? d.stateHash : undefined;
      const checkpointPath =
        typeof d.checkpointPath === 'string' ? d.checkpointPath : null;

      const byId = new Map(results.map((r) => [r.id, r]));
      const fixtures = state.fixtures.map((f) => {
        const res = byId.get(f.id);
        if (!res) return f;
        return {
          ...f,
          status: 'encerrado' as const,
          result: f.result
            ? { ...f.result, homeGoals: res.hg, awayGoals: res.ag }
            : {
                fixtureId: f.id,
                seed: f.seed,
                engineVersion: '2026.3',
                homeClubId: res.h,
                awayClubId: res.a,
                homeGoals: res.hg,
                awayGoals: res.ag,
                homeStats: emptyTeamStats(),
                awayStats: emptyTeamStats(),
                events: [],
                commands: [],
                playerRatings: {},
                motmPlayerId: '',
                motmPlayerName: '',
                motmRating: 7,
                bilheteriaEstimada: 0,
                publicoPresente: 0,
                shots: [],
                heatmapPoints: [],
              },
        };
      });

      const nextState: CareerState = {
        ...state,
        rodadaAtual: mode === 'league' ? Math.max(state.rodadaAtual, round) : state.rodadaAtual,
        fixtures,
        liveCupFixtures: [],
        activeMatchFixtureId: null,
        liveMatchStartedAtMs: null,
        stateRevision: (state.stateRevision ?? 1) + 1,
      };

      const actualHash = computeCanonicalStateHash(nextState);
      const needsCheckpointReload = Boolean(
        expectedStateHash && actualHash !== expectedStateHash
      );

      return {
        state: nextState,
        applied: true,
        needsCheckpointReload,
        expectedStateHash,
        checkpointPath,
      };
    }

    case 'season_started': {
      return {
        state,
        applied: true,
        needsCheckpointReload: true,
        expectedStateHash:
          typeof d.stateHash === 'string' ? d.stateHash : undefined,
        checkpointPath:
          typeof d.checkpointPath === 'string' ? d.checkpointPath : null,
      };
    }

    case 'cup_draw':
    case 'cup_round': {
      const cups = d.activeCups as SeasonCupsState | undefined;
      const expectedStateHash =
        typeof d.stateHash === 'string' ? d.stateHash : undefined;
      const checkpointPath =
        typeof d.checkpointPath === 'string' ? d.checkpointPath : null;
      if (!cups) {
        return {
          state,
          applied: true,
          needsCheckpointReload: Boolean(checkpointPath),
          expectedStateHash,
          checkpointPath,
        };
      }
      const nextState: CareerState = {
        ...state,
        activeCups: cups,
        stateRevision: (state.stateRevision ?? 1) + 1,
      };
      const actualHash = computeCanonicalStateHash(nextState);
      return {
        state: nextState,
        applied: true,
        needsCheckpointReload: Boolean(
          expectedStateHash && actualHash !== expectedStateHash
        ),
        expectedStateHash,
        checkpointPath,
      };
    }

    case 'news': {
      const incoming = Array.isArray(d.items) ? (d.items as NewsItem[]) : [];
      if (incoming.length === 0) {
        return { state, applied: true };
      }
      const seen = new Set(state.news.map((n) => n.id));
      const fresh = incoming.filter((n) => n?.id && !seen.has(n.id));
      if (fresh.length === 0) return { state, applied: true };
      const merged = [...fresh, ...state.news]
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 120);
      return {
        state: { ...state, news: merged },
        applied: true,
      };
    }

    default:
      return { state, applied: false };
  }
}

/**
 * Applies events strictly in monotonic `seq` order, buffering any events after a missing gap.
 */
export function applyCareerEventsBatch(
  initialState: CareerState,
  events: CareerEventRecord[],
  initialLastSeq: number
): ApplyBatchResult {
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  let state = initialState;
  let lastSeq = initialLastSeq;
  let gapStartSeq: number | null = null;
  const bufferedFutureEvents: CareerEventRecord[] = [];
  let needsCheckpointReload = false;
  let expectedStateHash: string | null = null;
  let checkpointPath: string | null = null;

  for (let i = 0; i < sorted.length; i++) {
    const ev = sorted[i];
    if (ev.seq <= lastSeq) continue;
    if (ev.seq > lastSeq + 1) {
      gapStartSeq = lastSeq;
      for (let j = i; j < sorted.length; j++) {
        if (sorted[j].seq > lastSeq + 1) {
          bufferedFutureEvents.push(sorted[j]);
        }
      }
      break;
    }

    const res = applyCareerEvent(state, ev);
    state = res.state;
    lastSeq = ev.seq;
    if (res.needsCheckpointReload) {
      needsCheckpointReload = true;
      expectedStateHash = res.expectedStateHash ?? expectedStateHash;
      checkpointPath = res.checkpointPath ?? checkpointPath;
    }
  }

  return {
    state,
    lastSeq,
    gapStartSeq,
    bufferedFutureEvents,
    needsCheckpointReload,
    expectedStateHash,
    checkpointPath,
  };
}
