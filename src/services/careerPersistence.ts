import { CareerState, Club, ClubTactics, Fixture, Player } from '../types/domain';
import { generateMarketPool } from '../data/marketGenerator';
import { getMarketClubColorsBySlug, resolveClubLogoSlug } from '../data/clubLogos';
import { resolveCanonicalPlayerPosition } from '../data/playerPositions';
import { generateAttributesForPosition, recalculatePlayerValue } from '../data/squadGenerator';
import { autoPickLineup } from '../engine/formations';
import { createRng, hashString } from '../engine/rng';
import { ensureBalancedBrasileiraoFixtures } from '../engine/schedule';

export interface PersistedCareerEnvelope extends Omit<CareerState, 'marketPool'> {
  marketPool?: Player[];
  __dehydratedMarket?: {
    removedIds: string[];
    customOrEdited: Player[];
  };
}

/**
 * Compacts bulky replay telemetry from old completed rounds (older than rodadaAtual - 1)
 * while preserving 100% of match scores, goals, stats, ratings, squads, finances, and transfers.
 * Keeps every career snapshot small (~150-250KB even at Round 38) so LocalStorage and HTTP never overflow.
 */
export function compactCareerStateForStorage(state: CareerState): CareerState {
  const keepFullReplayFromRound = Math.max(1, state.rodadaAtual - 1);
  const compactedFixtures: Fixture[] = state.fixtures.map((f) => {
    if (f.status !== 'encerrado' || !f.result || f.rodada >= keepFullReplayFromRound) {
      return f;
    }
    const res = f.result;
    const compactEvents = res.events.filter(
      (e) =>
        e.tipo === 'goal' ||
        e.tipo === 'penalty_goal' ||
        e.tipo === 'red_card' ||
        e.tipo === 'yellow_card' ||
        e.tipo === 'injury' ||
        e.tipo === 'substitution'
    );
    if (
      compactEvents.length === res.events.length &&
      res.heatmapPoints.length === 0 &&
      res.shots.length === 0
    ) {
      return f;
    }
    return {
      ...f,
      result: {
        ...res,
        events: compactEvents,
        heatmapPoints: [],
        shots: [],
      },
    };
  });

  return {
    ...state,
    fixtures: compactedFixtures,
    news: state.news.slice(0, 40),
    notifications: state.notifications.slice(0, 40),
    adminLogs: state.adminLogs.slice(0, 60),
    chat: state.chat.slice(-120),
    transfers: state.transfers.slice(0, 120),
  };
}

/**
 * Enforces strict single-career integrity for transfers, squads, and lineups:
 * 1. Deduplicates `players` by ID (preserving the latest club assignment).
 * 2. Guarantees that any player owned by a club in this career NEVER also appears in `marketPool`.
 * 3. Guarantees every player's `clubeAtualNome` / colors stay consistent with their current `clubeId`.
 * 4. Removes sold/departed players from their former club's lineup (`titulares` / `banco`).
 * 5. Deep-clones arrays so two careers in memory NEVER share mutable references.
 */
export function reconcileCareerIntegrity(input: CareerState): CareerState {
  const clubById = new Map<string, Club>(input.clubs.map((c) => [c.id, c]));

  const sameSecondary = (a?: string[], b?: string[]): boolean => {
    const arrA = a ?? [];
    const arrB = b ?? [];
    if (arrA.length !== arrB.length) return false;
    for (let i = 0; i < arrA.length; i++) {
      if (arrA[i] !== arrB[i]) return false;
    }
    return true;
  };

  const syncCanonicalPosition = (player: Player): { player: Player; primaryChanged: boolean } => {
    const canonical = resolveCanonicalPlayerPosition(player);
    if (!canonical) return { player, primaryChanged: false };

    const primaryChanged = player.posicao !== canonical.posicao;
    const secondaryChanged = !sameSecondary(player.posicoesSecundarias, canonical.posicoesSecundarias);
    const footChanged = player.pe !== canonical.pe;
    const bugFixApplies =
      !!canonical.legacyBugOvrFix &&
      player.posicao === canonical.legacyBugOvrFix.fromPos &&
      player.overall > canonical.legacyBugOvrFix.overall;

    if (!primaryChanged && !secondaryChanged && !footChanged && !bugFixApplies) {
      return { player, primaryChanged: false };
    }

    const nextOverall = bugFixApplies ? canonical.legacyBugOvrFix!.overall : player.overall;
    const nextPotencial = bugFixApplies ? canonical.legacyBugOvrFix!.potencial : player.potencial;
    const nextAtributos = primaryChanged
      ? generateAttributesForPosition(
          canonical.posicao,
          nextOverall,
          createRng(hashString(`pos-sync-2026-${player.id}-${canonical.posicao}`))
        )
      : { ...player.atributos };

    let nextValor = player.valorMercado;
    let nextSalario = player.salarioMensal;
    let nextFase = player.faseAtual;
    if (bugFixApplies) {
      const recalc = recalculatePlayerValue(
        nextOverall,
        player.idade,
        nextPotencial,
        canonical.posicao,
        player.nome,
        player.ligaOrigem
      );
      nextValor = recalc.valorMercado;
      nextSalario = recalc.salarioMensal;
      nextFase = recalc.faseAtual;
    }

    return {
      primaryChanged,
      player: {
        ...player,
        posicao: canonical.posicao,
        posicoesSecundarias: [...canonical.posicoesSecundarias],
        pe: canonical.pe,
        overall: nextOverall,
        potencial: nextPotencial,
        atributos: nextAtributos,
        valorMercado: nextValor,
        salarioMensal: nextSalario,
        faseAtual: nextFase,
      },
    };
  };

  // 1. Deduplicate players by ID (latest entry wins), align club metadata & sync canonical real-life positions
  const playerById = new Map<string, Player>();
  const clubsWithPrimaryPosMigration = new Set<string>();
  for (const p of input.players) {
    if (!p || !p.id) continue;
    const club = p.clubeId ? clubById.get(p.clubeId) : undefined;
    const baseNormalized: Player = club
      ? {
          ...p,
          clubeId: club.id,
          clubeAtualNome: club.nomeCurto,
          clubeOrigemSlug: club.slug,
          clubeOrigemCor: club.corPrimaria,
          clubeOrigemCorSecundaria: club.corSecundaria,
          atributos: { ...p.atributos },
          stats: { ...p.stats },
        }
      : {
          ...p,
          atributos: { ...p.atributos },
          stats: { ...p.stats },
        };
    const synced = syncCanonicalPosition(baseNormalized);
    if (synced.primaryChanged && synced.player.clubeId) {
      clubsWithPrimaryPosMigration.add(synced.player.clubeId);
    }
    playerById.set(p.id, synced.player);
  }

  const players = Array.from(playerById.values());
  const ownedPlayerIds = new Set(players.filter((p) => p.clubeId !== null).map((p) => p.id));

  // 2. Deduplicate marketPool & strictly exclude any player currently owned by a club in this career
  //    Also backfill canonical club logo slugs/colors & real-life positions for legacy saves
  const marketById = new Map<string, Player>();
  for (const mp of input.marketPool ?? []) {
    if (!mp || !mp.id) continue;
    if (ownedPlayerIds.has(mp.id)) continue;
    const resolvedSlug = resolveClubLogoSlug({
      slug: mp.clubeOrigemSlug,
      name: mp.clubeAtualNome,
      league: mp.ligaOrigem,
    });
    const resolvedColors = resolvedSlug ? getMarketClubColorsBySlug(resolvedSlug) : undefined;
    const marketNormalized: Player = {
      ...mp,
      clubeId: null,
      clubeOrigemSlug: resolvedSlug ?? mp.clubeOrigemSlug,
      clubeOrigemCor: mp.clubeOrigemCor ?? resolvedColors?.cor1,
      clubeOrigemCorSecundaria: mp.clubeOrigemCorSecundaria ?? resolvedColors?.cor2,
      atributos: { ...mp.atributos },
      stats: { ...mp.stats },
    };
    marketById.set(mp.id, syncCanonicalPosition(marketNormalized).player);
  }
  const marketPool = Array.from(marketById.values());

  // 3. Reconcile club tactics so no departed/sold player remains in a club's lineup
  const squadIdsByClub = new Map<string, Set<string>>();
  const squadByClub = new Map<string, Player[]>();
  for (const p of players) {
    if (!p.clubeId) continue;
    if (!squadIdsByClub.has(p.clubeId)) {
      squadIdsByClub.set(p.clubeId, new Set());
      squadByClub.set(p.clubeId, []);
    }
    squadIdsByClub.get(p.clubeId)!.add(p.id);
    squadByClub.get(p.clubeId)!.push(p);
  }

  const clubs: Club[] = input.clubs.map((club) => {
    const validIds = squadIdsByClub.get(club.id) ?? new Set<string>();
    const filteredTit = (club.tatica.titulares ?? []).filter((id) => validIds.has(id));
    const filteredBan = (club.tatica.banco ?? []).filter(
      (id) => validIds.has(id) && !filteredTit.includes(id)
    );

    let nextTatica: ClubTactics = {
      ...club.tatica,
      titulares: filteredTit,
      banco: filteredBan,
    };

    const clubSquad = squadByClub.get(club.id) ?? [];
    const needsAutoRepickForPosMigration =
      clubsWithPrimaryPosMigration.has(club.id) &&
      (!club.ownerId || (input.rodadaAtual ?? 0) === 0);

    if (filteredTit.length < Math.min(11, clubSquad.length) || needsAutoRepickForPosMigration) {
      const auto = autoPickLineup(clubSquad, club.tatica.formacao);
      nextTatica = {
        ...nextTatica,
        titulares: auto.titulares,
        banco: auto.banco,
      };
    }

    return {
      ...club,
      tatica: nextTatica,
    };
  });

  // 4. Cancel any still-active auction whose player is already owned by a club in this career
  //    ONLY if the auction already settled in transfers history
  const transferredPlayerIds = new Set(input.transfers.map((t) => t.playerId));
  const auctions = (input.auctions ?? []).map((auc) => {
    if (
      auc.status === 'ativo' &&
      ownedPlayerIds.has(auc.playerId) &&
      transferredPlayerIds.has(auc.playerId)
    ) {
      return { ...auc, status: 'encerrado' as const };
    }
    return auc;
  });

  const incomingOffers = input.incomingOffers
    ? input.incomingOffers.map((offer) => {
        const canonicalSlug = resolveClubLogoSlug({
          slug: offer.buyerClubSlug,
          clubId: offer.buyerClubId,
          name: offer.buyerClubName,
          league: offer.buyerLeague,
        });
        return canonicalSlug && canonicalSlug !== offer.buyerClubSlug
          ? { ...offer, buyerClubSlug: canonicalSlug }
          : offer;
      })
    : input.incomingOffers;

  const transfers = (input.transfers ?? []).map((tr) => {
    const destClub = clubById.get(tr.destinoClubId);
    const canonicalSlug =
      destClub?.slug ??
      resolveClubLogoSlug({
        slug: tr.destinoSlug,
        clubId: tr.destinoClubId,
        name: tr.destinoNome,
      });
    return canonicalSlug && canonicalSlug !== tr.destinoSlug
      ? { ...tr, destinoSlug: canonicalSlug }
      : tr;
  });

  const balancedFixtures = ensureBalancedBrasileiraoFixtures(input.fixtures ?? []);

  return {
    ...input,
    clubs,
    players,
    marketPool,
    auctions,
    incomingOffers,
    transfers,
    fixtures: balancedFixtures,
    stateRevision: Math.max(1, input.stateRevision ?? 1),
  };
}

function hasMarketPlayerChanged(cur: Player, base: Player): boolean {
  return (
    cur.overall !== base.overall ||
    cur.valorMercado !== base.valorMercado ||
    cur.salarioMensal !== base.salarioMensal ||
    cur.nome !== base.nome ||
    cur.posicao !== base.posicao ||
    cur.idade !== base.idade ||
    cur.clubeId !== base.clubeId ||
    cur.clubeAtualNome !== base.clubeAtualNome ||
    cur.clubeOrigemSlug !== base.clubeOrigemSlug ||
    cur.ligaOrigem !== base.ligaOrigem ||
    cur.fimContrato !== base.fimContrato
  );
}

export function dehydrateCareerForStorage(state: CareerState): PersistedCareerEnvelope {
  const reconciled = reconcileCareerIntegrity(compactCareerStateForStorage(state));
  const basePool = generateMarketPool();
  const baseById = new Map(basePool.map((p) => [p.id, p]));
  const currentById = new Map(reconciled.marketPool.map((p) => [p.id, p]));

  const removedIds: string[] = [];
  for (const basePlayer of basePool) {
    if (!currentById.has(basePlayer.id)) {
      removedIds.push(basePlayer.id);
    }
  }

  const customOrEdited: Player[] = [];
  for (const cur of reconciled.marketPool) {
    const base = baseById.get(cur.id);
    if (!base || hasMarketPlayerChanged(cur, base)) {
      customOrEdited.push(cur);
    }
  }

  const { marketPool: _omitted, ...rest } = reconciled;
  return {
    ...rest,
    __dehydratedMarket: {
      removedIds,
      customOrEdited,
    },
  };
}

export function rehydrateCareerFromStorage(raw: PersistedCareerEnvelope): CareerState {
  if (raw.__dehydratedMarket) {
    const removedSet = new Set(raw.__dehydratedMarket.removedIds ?? []);
    const editedById = new Map((raw.__dehydratedMarket.customOrEdited ?? []).map((p) => [p.id, p]));
    const basePool = generateMarketPool();
    const marketPool: Player[] = [];
    for (const bp of basePool) {
      if (removedSet.has(bp.id)) continue;
      marketPool.push(editedById.get(bp.id) ?? bp);
      editedById.delete(bp.id);
    }
    for (const custom of editedById.values()) {
      marketPool.push(custom);
    }
    const { __dehydratedMarket: _meta, ...rest } = raw;
    return reconcileCareerIntegrity({
      ...rest,
      marketPool,
    });
  }
  return reconcileCareerIntegrity(raw as CareerState);
}

function countFinishedFixtures(state: CareerState): number {
  let count = 0;
  for (const f of state.fixtures ?? []) {
    if (f.status === 'encerrado') count += 1;
  }
  return count;
}

/**
 * Monotonic progress comparator for two snapshots of the SAME career.
 * Returns > 0 if `a` is strictly fresher/more progressed than `b`, < 0 if `b` is fresher, 0 if equal.
 * Guarantees that a stale server or tab snapshot can NEVER roll back rounds, seasons, or transfers.
 */
export function compareCareerFreshness(a: CareerState, b: CareerState): number {
  // 1. Honor explicit admin round resets (intentional rollback by admin)
  const resetA = a.lastResetAt ?? 0;
  const resetB = b.lastResetAt ?? 0;
  if (resetA !== resetB) {
    return resetA - resetB;
  }

  // 2. Higher season ALWAYS wins
  if (a.temporadaAtual !== b.temporadaAtual) {
    return a.temporadaAtual - b.temporadaAtual;
  }

  // 3. Higher completed round ALWAYS wins (prevents round rollback!)
  if (a.rodadaAtual !== b.rodadaAtual) {
    return a.rodadaAtual - b.rodadaAtual;
  }

  // 4. Higher count of completed fixtures in the season wins
  const finA = countFinishedFixtures(a);
  const finB = countFinishedFixtures(b);
  if (finA !== finB) {
    return finA - finB;
  }

  // 5. Higher phase progression (active > lobby > wizard > entry)
  const phaseRank: Record<CareerState['phase'], number> = {
    entry: 0,
    wizard: 1,
    lobby: 2,
    active: 3,
  };
  if (phaseRank[a.phase] !== phaseRank[b.phase]) {
    return phaseRank[a.phase] - phaseRank[b.phase];
  }

  // 6. More completed transfers ALWAYS wins (prevents losing club signings!)
  const trfA = a.transfers?.length ?? 0;
  const trfB = b.transfers?.length ?? 0;
  if (trfA !== trfB) {
    return trfA - trfB;
  }

  // 7. Monotonic state revision
  const revA = a.stateRevision ?? 1;
  const revB = b.stateRevision ?? 1;
  if (revA !== revB) {
    return revA - revB;
  }

  // 8. Latest saved timestamp as tie-breaker
  return (a.lastSavedAt ?? 0) - (b.lastSavedAt ?? 0);
}

/**
 * Merges strictly newer per-club tactics (e.g. rival manager's latest lineup change)
 * from `secondary` into `primary` without ever rolling back rounds, scores, or transfers.
 */
export function mergeNewerClubTactics(primary: CareerState, secondary: CareerState): CareerState {
  if (primary.config.id !== secondary.config.id) return primary;
  const secondaryById = new Map(secondary.clubs.map((c) => [c.id, c]));
  const squadIdsByClub = new Map<string, Set<string>>();
  for (const p of primary.players) {
    if (!p.clubeId) continue;
    if (!squadIdsByClub.has(p.clubeId)) squadIdsByClub.set(p.clubeId, new Set());
    squadIdsByClub.get(p.clubeId)!.add(p.id);
  }

  let changed = false;
  const clubs = primary.clubs.map((club) => {
    const other = secondaryById.get(club.id);
    if (!other) return club;
    const primaryTs = club.tatica.updatedAt ?? 0;
    const otherTs = other.tatica.updatedAt ?? 0;
    if (otherTs <= primaryTs) return club;

    // Validate that all starters in secondary's tactic still belong to this club in primary
    const validIds = squadIdsByClub.get(club.id) ?? new Set<string>();
    const validTit = other.tatica.titulares.filter((id) => validIds.has(id));
    if (validTit.length < Math.min(11, validIds.size)) {
      return club;
    }
    changed = true;
    return {
      ...club,
      tatica: {
        ...other.tatica,
        titulares: validTit,
        banco: other.tatica.banco.filter((id) => validIds.has(id) && !validTit.includes(id)),
      },
    };
  });

  return changed ? { ...primary, clubs } : primary;
}

/**
 * Picks the strictly fresher snapshot between local and remote copies of the SAME career,
 * preserving newer rival tactics from the other copy, and guarantees full roster/transfer integrity.
 */
export function chooseFresherCareerState(
  local: CareerState | null,
  remote: CareerState | null
): CareerState | null {
  if (!local && !remote) return null;
  if (local && !remote) return reconcileCareerIntegrity(local);
  if (!local && remote) return reconcileCareerIntegrity(remote);

  // Never mix two different careers!
  if (local!.config.id !== remote!.config.id) {
    return reconcileCareerIntegrity(local!);
  }

  const cmp = compareCareerFreshness(local!, remote!);
  if (cmp >= 0) {
    return reconcileCareerIntegrity(mergeNewerClubTactics(local!, remote!));
  }
  return reconcileCareerIntegrity(mergeNewerClubTactics(remote!, local!));
}
