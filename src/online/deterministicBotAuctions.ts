import { createRng, hashString } from '../engine/rng';
import type { BidEntry, Club, TransferAuction } from '../types/domain';

export interface DeterministicBotBidEvaluation {
  hasBotBid: boolean;
  virtualBids: BidEntry[];
  effectiveLeader: BidEntry;
  effectiveAuction: TransferAuction;
  ceilingBrl: number;
}

const MILESTONE_FRACTIONS = [0.28, 0.58, 0.82] as const;

function roundBidStep(amount: number): number {
  return Math.max(100_000, Math.round(amount / 100_000) * 100_000);
}

/**
 * Pure deterministic time-based bot bidding evaluator f(auctionSeed, t).
 * Produces identical virtual bot counter-bids on every client and on the server
 * with ZERO database writes and ZERO Realtime messages per tick.
 */
export function computeDeterministicBotBidState(
  auction: TransferAuction,
  clubs: readonly Club[],
  serverNowMs: number
): DeterministicBotBidEvaluation {
  const baseLeader = auction.lanceAtual;
  const seed = hashString(`${auction.id}:${auction.playerId}:${auction.abertoEm}`);
  const rng = createRng(seed);

  const playerMarket = Math.max(
    1_000_000,
    auction.playerSnapshot.valorMercado || baseLeader.valorTransferencia
  );
  const overallFactor =
    auction.playerSnapshot.overall >= 82
      ? 1.32
      : auction.playerSnapshot.overall >= 76
        ? 1.18
        : 1.05;
  const ceilingBrl = roundBidStep(
    playerMarket * overallFactor * rng.range(0.95, 1.28)
  );

  if (auction.status !== 'ativo' || serverNowMs <= auction.abertoEm) {
    return {
      hasBotBid: false,
      virtualBids: [],
      effectiveLeader: baseLeader,
      effectiveAuction: auction,
      ceilingBrl,
    };
  }

  const originClubId = auction.playerSnapshot.clubeId ?? null;
  const eligibleBots = clubs
    .filter(
      (c) =>
        c.ownerId === null &&
        c.id !== originClubId &&
        c.caixa - c.caixaReservado > baseLeader.valorTransferencia
    )
    .sort((a, b) => b.caixa - b.caixaReservado - (a.caixa - a.caixaReservado));

  if (eligibleBots.length === 0) {
    return {
      hasBotBid: false,
      virtualBids: [],
      effectiveLeader: baseLeader,
      effectiveAuction: auction,
      ceilingBrl,
    };
  }

  // Pick 1..2 deterministic rival bots from top eligible pool
  const poolSize = Math.min(eligibleBots.length, 6);
  const firstIdx = rng.int(0, poolSize - 1);
  const primaryBot = eligibleBots[firstIdx];
  const secondaryBot =
    eligibleBots.length > 1
      ? eligibleBots[(firstIdx + rng.int(1, poolSize - 1)) % poolSize]
      : primaryBot;
  const chosenBots =
    primaryBot.id === secondaryBot.id ? [primaryBot] : [primaryBot, secondaryBot];

  const durationMs = Math.max(60_000, auction.encerraEm - auction.abertoEm);
  const virtualBids: BidEntry[] = [];
  let runningLeader = baseLeader;

  for (let i = 0; i < MILESTONE_FRACTIONS.length; i++) {
    const jitter = rng.range(-0.04, 0.04);
    const milestoneTs = Math.round(
      auction.abertoEm + durationMs * (MILESTONE_FRACTIONS[i] + jitter)
    );
    if (serverNowMs < milestoneTs) continue;
    if (milestoneTs >= auction.encerraEm) continue;

    // Never outbid an offer that already sits at or above the bot ceiling
    if (runningLeader.valorTransferencia >= ceilingBrl) break;

    // If a real bid occurred after this milestone with >= proposed amount, respect real history
    const realBidAfterMilestone = auction.lances.find(
      (b) => !b.isBot && b.timestamp >= milestoneTs
    );
    if (realBidAfterMilestone) {
      if (realBidAfterMilestone.valorTransferencia > runningLeader.valorTransferencia) {
        runningLeader = realBidAfterMilestone;
      }
      if (runningLeader.valorTransferencia >= ceilingBrl) break;
    }

    const botClub = chosenBots[i % chosenBots.length];
    if (!botClub || runningLeader.clubId === botClub.id) continue;

    const botFreeCash = Math.max(0, botClub.caixa - botClub.caixaReservado);
    const stepPct = rng.range(1.05, 1.09);
    const proposedFee = Math.min(
      ceilingBrl,
      roundBidStep(runningLeader.valorTransferencia * stepPct)
    );

    if (proposedFee <= runningLeader.valorTransferencia || proposedFee > botFreeCash) {
      continue;
    }

    const proposedSalary = Math.max(
      auction.playerSnapshot.salarioMensal || runningLeader.salarioMensal,
      roundBidStep(runningLeader.salarioMensal * 1.03)
    );

    const vBid: BidEntry = {
      id: `vbot_${auction.id}_${i}_${botClub.id}`,
      clubId: botClub.id,
      clubName: botClub.nomeCurto,
      ownerName: 'Bot IA',
      isBot: true,
      valorTransferencia: proposedFee,
      salarioMensal: proposedSalary,
      duracaoAnos: 3,
      timestamp: milestoneTs,
    };

    virtualBids.push(vBid);
    runningLeader = vBid;
  }

  if (virtualBids.length === 0) {
    return {
      hasBotBid: false,
      virtualBids: [],
      effectiveLeader: baseLeader,
      effectiveAuction: auction,
      ceilingBrl,
    };
  }

  const combined = [...virtualBids, ...auction.lances].sort(
    (a, b) => b.valorTransferencia - a.valorTransferencia || b.timestamp - a.timestamp
  );
  const effectiveLeader = combined[0] ?? baseLeader;
  const participants = Array.from(
    new Set([
      ...auction.participantesClubIds,
      ...virtualBids.map((b) => b.clubId),
    ])
  );

  return {
    hasBotBid: true,
    virtualBids,
    effectiveLeader,
    effectiveAuction: {
      ...auction,
      lanceAtual: effectiveLeader,
      lances: combined.slice(0, 30),
      participantesClubIds: participants,
    },
    ceilingBrl,
  };
}

export function getEffectiveAuctionForDisplay(
  auction: TransferAuction,
  clubs: readonly Club[],
  serverNowMs: number
): TransferAuction {
  return computeDeterministicBotBidState(auction, clubs, serverNowMs)
    .effectiveAuction;
}
