import { CareerState, MatchResult } from '../../types/domain';

/**
 * Synchronous deterministic 64-bit FNV-1a digest rendered as 16 lowercase hex chars.
 * Guarantees bit-identical output across Node, Deno, and browsers.
 */
export function fnv1aHex64(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hi = (h1 >>> 0).toString(16).padStart(8, '0');
  const lo = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hi}${lo}`;
}

/**
 * Compact scoreline timeline: `[minute, homeGoals, awayGoals][]` for goal events.
 * Keeps `round_started` broadcast payloads tiny (~40-100 bytes per match).
 */
export function extractMatchScoreline(
  result: MatchResult
): Array<[number, number, number]> {
  const goals = result.events
    .filter((e) => e.tipo === 'goal' || e.tipo === 'penalty_goal')
    .sort((a, b) => a.minuto - b.minuto || a.segundo - b.segundo);

  const timeline: Array<[number, number, number]> = [];
  let hg = 0;
  let ag = 0;
  for (const g of goals) {
    if (g.lado === 'home') hg += 1;
    else if (g.lado === 'away') ag += 1;
    timeline.push([g.minuto, hg, ag]);
  }
  return timeline;
}

/**
 * Canonical game-state hash used to verify Node ≡ Deno determinism and client sync convergence.
 * Covers all authoritative competitive, financial, tactical, roster, and cup progress state,
 * independent of transient UI fields or non-goal match replay telemetry.
 */
export function computeCanonicalStateHash(state: CareerState): string {
  const canonicalClubs = [...state.clubs]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((c) => ({
      id: c.id,
      ownerId: c.ownerId,
      caixa: Math.round(c.caixa),
      caixaReservado: Math.round(c.caixaReservado),
      confiancaDiretoria: c.confiancaDiretoria,
      formaRecente: c.formaRecente,
      tatica: {
        formacao: c.tatica.formacao,
        modeloJogo: c.tatica.modeloJogo,
        postura: c.tatica.postura ?? 'Equilibrado',
        titulares: c.tatica.titulares,
        banco: c.tatica.banco,
      },
      infra: c.infra,
    }));

  const canonicalPlayers = [...state.players]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => ({
      id: p.id,
      clubeId: p.clubeId,
      idade: p.idade,
      overall: p.overall,
      potencial: p.potencial,
      salarioMensal: Math.round(p.salarioMensal),
      fimContrato: p.fimContrato,
      condicaoFisica: p.condicaoFisica,
      moral: p.moral,
      lesaoRodadas: p.lesaoRodadas,
      suspensoRodadas: p.suspensoRodadas,
      cartoesAmarelosAcumulados: p.cartoesAmarelosAcumulados,
      stats: {
        jogos: p.stats.jogos,
        gols: p.stats.gols,
        assistencias: p.stats.assistencias,
        amarelos: p.stats.amarelos,
        vermelhos: p.stats.vermelhos,
        minutos: p.stats.minutos,
      },
    }));

  const canonicalFixtures = [...state.fixtures]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((f) => ({
      id: f.id,
      r: f.rodada,
      s: f.status,
      hg: f.result?.homeGoals ?? null,
      ag: f.result?.awayGoals ?? null,
      hy: f.result?.homeStats.amarelos ?? 0,
      hr: f.result?.homeStats.vermelhos ?? 0,
      ay: f.result?.awayStats.amarelos ?? 0,
      ar: f.result?.awayStats.vermelhos ?? 0,
    }));

  const canonicalAuctions = [...(state.auctions ?? [])]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((a) => ({
      id: a.id,
      playerId: a.playerId,
      status: a.status,
      encerraEm: a.encerraEm,
      bidClub: a.lanceAtual?.clubId ?? null,
      bidFee: a.lanceAtual?.valorTransferencia ?? 0,
    }));

  const canonicalTransfers = (state.transfers ?? [])
    .slice(0, 120)
    .map((t) => `${t.id}:${t.playerId}->${t.destinoClubId}:${Math.round(t.valor)}`);

  const canonicalCups = state.activeCups
    ? {
        temporada: state.activeCups.temporada,
        lib: state.activeCups.libertadores.campeaoClubId ?? state.activeCups.libertadores.faseAtualLabel,
        sul: state.activeCups.sulAmericana.campeaoClubId ?? state.activeCups.sulAmericana.faseAtualLabel,
        cdb: state.activeCups.copaDoBrasil.campeaoClubId ?? state.activeCups.copaDoBrasil.faseAtualLabel,
      }
    : null;

  const payload = JSON.stringify({
    careerId: state.config.id,
    phase: state.phase,
    temporadaAtual: state.temporadaAtual,
    rodadaAtual: state.rodadaAtual,
    clubs: canonicalClubs,
    players: canonicalPlayers,
    fixtures: canonicalFixtures,
    auctions: canonicalAuctions,
    transfersCount: state.transfers?.length ?? 0,
    transfers: canonicalTransfers,
    cups: canonicalCups,
  });

  return fnv1aHex64(payload);
}
