export {
  fnv1aHex64,
  extractMatchScoreline,
  computeCanonicalStateHash,
} from './stateHash';

export {
  encodeAuthoritativeCheckpoint,
  decodeAuthoritativeCheckpoint,
  type AuthoritativeCheckpointEnvelope,
  type AuthoritativePlayerDelta,
} from './checkpoint';

export {
  computeNextRoundAtMs,
  lockLineupForKickoff,
  simulateAuthoritativeRound,
  simulateDeterministicLiveFixture,
  resolveAuthoritativeCommandInstant,
  recalculateMatchTail,
  runAuthoritativeSeasonRollover,
  type CompactRoundFixtureSummary,
  type RoundStartedEventPayload,
  type RoundFinishedEventPayload,
  type AuthoritativeRoundSimulationOutput,
} from './roundOrchestrator';

export { createInitialClubs } from '../../data/clubs2026';
export { generateAllSquads } from '../../data/squadGenerator';
export { generateMarketPool } from '../../data/marketGenerator';
export { generateBrasileiraoSchedule, computeStandings } from '../schedule';
export { simulateMatch } from '../matchEngine';
export { createSeasonCupsState } from '../continentalCups';
export { reconcileCareerIntegrity } from '../../services/careerPersistence';
export { choosePreMatchBotTactics } from '../../services/aiTacticsService';
export { applyRoundResultsToCareer, advanceToNextSeason } from '../careerSimulation';
export { runIntelligentBotTransferStep, isTransferWindowOpenForBots } from '../transferNegotiation';
