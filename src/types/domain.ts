export type PositionGroup = 'GOL' | 'DEF' | 'MEI' | 'ATA';

export type Position =
  | 'GOL'
  | 'ZAG'
  | 'LD'
  | 'LE'
  | 'VOL'
  | 'MC'
  | 'MEI'
  | 'PE'
  | 'PD'
  | 'ATA';

export type PreferredFoot = 'Direito' | 'Esquerdo' | 'Ambidestro';

export type CardRarity = 'bronze' | 'prata' | 'ouro' | 'elite' | 'lendario';

export type GameModel =
  | 'Contra-ataque'
  | 'Bola longa'
  | 'Jogada pelas pontas'
  | 'Chute de fora'
  | 'Equilibrado'
  | 'Posse de bola';

export type LivePosture = 'Atacar' | 'Equilibrado' | 'Defender' | 'Pressão';

export type PlayerFormPhase = 'Em Alta' | 'Promessa' | 'Estável' | 'Experiente' | 'Em Queda';

export type FormationName =
  | '4-3-3'
  | '4-4-2'
  | '4-2-3-1'
  | '3-5-2'
  | '5-3-2'
  | '4-1-4-1'
  | '3-4-3';

export type DifficultyPreset = 'Casual' | 'Realista' | 'Hardcore';

export type TransferDifficulty = 'Fácil' | 'Normal' | 'Difícil' | 'Rigoroso';

export type AnimationPreference = 'full' | 'reduced' | 'off';

export type ThemeMode = 'light' | 'dark';

export type MainTab = 'home' | 'club' | 'market' | 'calendar' | 'championship' | 'match';

export interface PlayerAttributes {
  ritmo: number;
  finalizacao: number;
  passe: number;
  drible: number;
  defesa: number;
  fisico: number;
  goleiro: number;
}

export interface PlayerSeasonStats {
  jogos: number;
  gols: number;
  assistencias: number;
  amarelos: number;
  vermelhos: number;
  notaMedia: number;
  minutos: number;
}

export interface Player {
  id: string;
  nome: string;
  clubeId: string | null; // null or external club id for market players
  clubeAtualNome?: string;
  clubeOrigemSlug?: string;
  ligaOrigem?: string;
  clubeOrigemCor?: string;
  clubeOrigemCorSecundaria?: string;
  posicao: Position;
  posicoesSecundarias: Position[];
  nacionalidade: string;
  bandeira: string;
  idade: number;
  overall: number;
  overallAnterior?: number;
  potencial: number;
  atributos: PlayerAttributes;
  pe: PreferredFoot;
  valorMercado: number; // BRL
  salarioMensal: number; // BRL
  fimContrato: string; // e.g. '2027-12'
  condicaoFisica: number; // 0-100
  moral: number; // 0-100
  lesaoRodadas: number; // 0 = healthy
  suspensoRodadas: number; // 0 = eligible
  cartoesAmarelosAcumulados: number; // 3 = 1 match suspension (CBF)
  dadosAVerificar?: boolean;
  faseAtual?: PlayerFormPhase;
  stats: PlayerSeasonStats;
  avatarSeed: number;
}

export type KitPattern = 'solid' | 'vertical' | 'horizontal' | 'sash' | 'tricolor';

export interface ClubInfrastructure {
  estadioNivel: number; // 1-5
  baseNivel: number; // 1-5
  staffNivel: number; // 1-5
  departamentoMedicoNivel: number; // 1-5
}

export interface ClubFinanceRecord {
  id: string;
  temporada?: number;
  rodada: number;
  categoria: 'Bilheteria' | 'TV' | 'Patrocínio' | 'Salários' | 'Transferências' | 'Infraestrutura' | 'Premiação';
  tipo: 'receita' | 'despesa';
  valor: number;
  descricao: string;
  timestamp: number;
}

export interface ClubTactics {
  formacao: FormationName;
  modeloJogo: GameModel;
  postura?: LivePosture;
  titulares: string[]; // 11 player IDs matching formation slot indices
  banco: string[]; // up to 12 player IDs
  updatedAt?: number; // authoritative ms timestamp for live multiplayer scouting sync
  updatedBy?: string; // actor name or userId who last updated tactics
}

export type CompetitionId = 'brasileirao' | 'libertadores' | 'sul_americana' | 'copa_do_brasil';

export interface ClubTrophy {
  id: string;
  competicao: CompetitionId;
  competicaoNome: string;
  temporada: number;
  titulo: string;
  logoUrl?: string;
  tacaUrl?: string;
  dataConquista: number;
  detalhe?: string;
}

export interface SeasonCompetitionQualification {
  competicao: CompetitionId;
  nome: string;
  fase: string;
  temporada: number;
  logoUrl?: string;
  criterio: string;
}

export type CupGoalStage = 'grupos' | 'oitavas' | 'quartas' | 'semifinal' | 'final' | 'campeao';

export interface BoardObjective {
  id: string;
  titulo: string;
  descricao: string;
  metaPosicao?: number;
  metaPontos?: number;
  metaSaldo?: number;
  metaCompeticao?: CompetitionId;
  metaFaseAlvo?: CupGoalStage;
  progresso: number; // 0-100 (probabilidade real estimada de cumprimento ao fim da temporada)
  concluido: boolean;
}

export interface Club {
  id: string;
  slug: string;
  nome: string;
  nomeCurto: string;
  sigla: string;
  cidade: string;
  estado: string;
  estadio: string;
  capacidadeEstadio: number;
  torcida: number; // fanbase count
  corPrimaria: string;
  corSecundaria: string;
  corTerciaria?: string;
  padraoUniforme: KitPattern;
  caixa: number; // BRL
  caixaReservado: number; // BRL locked in active auction bids
  reputacao: number; // 1-100
  ownerId: string | null; // null = Bot
  ownerName: string | null;
  tatica: ClubTactics;
  infra: ClubInfrastructure;
  confiancaDiretoria: number; // 0-100
  ultimaVariacaoConfianca?: number; // delta from most recent round
  objetivos: BoardObjective[];
  financasHistorico: ClubFinanceRecord[];
  patrocinadorMaster?: string;
  receitaTvMensal: number;
  receitaPatrocinioMensal: number;
  formaRecente: ('V' | 'E' | 'D')[];
  trofeus?: ClubTrophy[];
  classificacoesProximaTemporada?: SeasonCompetitionQualification[];
  bonusMetaTemporadaPago?: number; // season year already settled for goal bonus
  premiosPagosIds?: string[]; // idempotent milestone keys for competition prizes
  infraEvolucoes?: number; // total infrastructure upgrades completed by club (human or bot)
}

export interface CareerConfig {
  id: string;
  nome: string;
  numHumanos: number;
  temporadas: number;
  idioma: 'pt-BR' | 'en-US' | 'es-ES';
  // Calendário
  rodadasPorDia: 2;
  horarioRodada1: string; // e.g. '19:00'
  horarioRodada2: string; // e.g. '21:30'
  fusoHorario: 'America/Sao_Paulo';
  duracaoPartidaMinutos: number; // default 12
  intervaloMinutos: number; // default 2
  // Janelas
  janelaInicialHoras: number; // default 24
  duracaoLeilaoHoras: number; // default 5
  antiSnipeMinutos: number; // default 5
  // Dificuldade e realismo
  preset: DifficultyPreset;
  dificuldadeContratacao?: TransferDifficulty;
  nivelBots: number; // 1-100
  frequenciaLesoes: number; // 0-100
  intensidadeFadiga: number; // 0-100
  rigorCartoes: number; // 0-100
  aleatoriedade: number; // 0-100
  rigorFinanceiro: number; // 0-100
  ritmoEvolucao: number; // 0-100
  // Economia
  tetoFolhaMultiplicador: number; // % of club budget/revenue
  limiteElenco: number; // default 32
  multaRescisoriaMultiplicador: number; // default 2.5
  multiplicadorBilheteria: number;
  multiplicadorTv: number;
  multiplicadorPatrocinio: number;
  criadoEm: number;
  roomCode?: string;
  linkConvite: string;
}

export interface LobbyParticipant {
  id: string;
  nome: string;
  avatarCor: string;
  iniciais: string;
  isAdmin: boolean;
  isOnline: boolean;
  clubeId: string | null;
  joinedAt: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  texto: string;
  timestamp: number;
  tipo?: 'chat' | 'system';
}

export interface BidEntry {
  id: string;
  clubId: string;
  clubName: string;
  ownerName: string;
  isBot: boolean;
  valorTransferencia: number;
  salarioMensal: number;
  duracaoAnos: number;
  timestamp: number;
}

export interface TransferAuction {
  id: string;
  playerId: string;
  playerSnapshot: Player;
  status: 'ativo' | 'encerrado' | 'cancelado';
  abertoEm: number;
  encerraEm: number;
  extensoesAntiSnipe: number;
  lances: BidEntry[];
  lanceAtual: BidEntry;
  participantesClubIds: string[];
}

export interface IncomingTransferOffer {
  id: string;
  playerId: string;
  playerSnapshot: Player;
  buyerClubId: string;
  buyerClubName: string;
  buyerClubSlug: string;
  buyerLeague: string;
  buyerCor1: string;
  buyerCor2: string;
  valorOferta: number;
  valorInicial?: number;
  contraPropostaValor?: number;
  contraPropostasUsadas?: number;
  respostaNota?: string;
  alivioFolhaMensal: number;
  status: 'pendente' | 'aceita' | 'recusada' | 'expirada';
  criadoEm: number;
  expiraEm: number;
}

export interface TransferHistoryEntry {
  id: string;
  playerId: string;
  playerName: string;
  playerOverall: number;
  posicao: Position;
  origemClubId?: string | null;
  origemNome: string;
  destinoClubId: string;
  destinoNome: string;
  destinoSlug?: string;
  valor: number;
  salarioMensal: number;
  temporada: number;
  rodada: number;
  timestamp: number;
}

export type MatchEventType =
  | 'kickoff'
  | 'pass'
  | 'cross'
  | 'dribble'
  | 'tackle'
  | 'interception'
  | 'clearance'
  | 'block'
  | 'offside'
  | 'throw_in'
  | 'gk_action'
  | 'shot_saved'
  | 'shot_off'
  | 'shot_post'
  | 'goal'
  | 'foul'
  | 'yellow_card'
  | 'red_card'
  | 'corner'
  | 'penalty_awarded'
  | 'penalty_goal'
  | 'penalty_missed'
  | 'substitution'
  | 'injury'
  | 'tactic_change'
  | 'swap_positions'
  | 'halftime'
  | 'second_half'
  | 'added_time'
  | 'fulltime';

export type MatchPlaySubType =
  // Construção e troca de passes
  | 'short_pass'
  | 'build_up_back'
  | 'cb_recycle'
  | 'dm_pivot_pass'
  | 'one_two_wall_pass'
  | 'first_time_pass'
  | 'through_ball'
  | 'line_breaking_pass'
  | 'long_switch'
  | 'long_ball_aerial'
  | 'diagonal_pass'
  | 'third_man_run'
  | 'press_escape_pass'
  | 'possession_retention'
  | 'corridor_progression'
  // Jogadas ofensivas
  | 'individual_dribble'
  | 'direction_change_dribble'
  | 'feint_dribble'
  | 'explosive_burst'
  | 'fullback_overlap'
  | 'byline_run'
  | 'low_cross'
  | 'lofted_cross'
  | 'early_cross'
  | 'combination_play'
  | 'cut_inside'
  | 'cutback_pass'
  | 'midfield_infiltration'
  | 'counter_carry'
  | 'numerical_superiority_attack'
  | 'positional_attack'
  | 'shot_long_range'
  | 'shot_inside_box'
  | 'shot_header'
  | 'shot_first_time'
  | 'rebound_shot'
  | 'second_ball_duel'
  // Ações defensivas
  | 'high_press_win'
  | 'ball_carrier_press'
  | 'defensive_cover'
  | 'interception'
  | 'anticipation'
  | 'tackle_win'
  | 'shot_blocked'
  | 'cross_cleared'
  | 'defensive_retreat'
  | 'defensive_recomposition'
  | 'counter_press'
  | 'low_block_clearance'
  | 'midfield_recovery'
  // Goleiros
  | 'gk_simple_save'
  | 'gk_diving_save'
  | 'gk_parry_rebound'
  | 'gk_two_stage_save'
  | 'gk_sweep_rush'
  | 'gk_cross_claim'
  | 'gk_short_distribution'
  | 'gk_long_distribution'
  | 'gk_counter_launch'
  | 'gk_rebound_reaction'
  // Bolas paradas
  | 'corner_short'
  | 'corner_inswinger'
  | 'corner_outswinger'
  | 'free_kick_direct'
  | 'free_kick_indirect'
  | 'free_kick_crossed'
  | 'penalty_setup'
  | 'penalty_goal'
  | 'penalty_saved'
  | 'penalty_missed_wide'
  | 'throw_in'
  | 'set_piece_second_ball'
  // Partida / Disciplina / Administração
  | 'kickoff'
  | 'second_half'
  | 'halftime'
  | 'added_time'
  | 'fulltime'
  | 'foul_tactical'
  | 'yellow_card'
  | 'red_card'
  | 'offside'
  | 'injury'
  | 'substitution'
  | 'tactic_change'
  | 'swap_positions';

export type MatchEventActionOutcome =
  | 'completed'
  | 'intercepted'
  | 'tackled'
  | 'blocked'
  | 'cleared'
  | 'saved'
  | 'parried'
  | 'post'
  | 'off_target'
  | 'goal'
  | 'foul'
  | 'offside'
  | 'applied'
  | 'neutral';

export interface MatchEventStatDelta {
  side: 'home' | 'away';
  passAttempted?: number;
  passCompleted?: number;
  dribble?: number;
  cross?: number;
  tackle?: number;
  interception?: number;
  clearance?: number;
  shot?: number;
  shotOnTarget?: number;
  goal?: number;
  xg?: number;
  corner?: number;
  foul?: number;
  yellowCard?: number;
  redCard?: number;
  offside?: number;
  saveSide?: 'home' | 'away';
  save?: number;
  saveGkId?: string;
}

export interface MatchEventTacticalChange {
  formation?: FormationName;
  model?: GameModel;
  posture?: LivePosture;
  swapSlotA?: number;
  swapSlotB?: number;
  playerOutId?: string;
  playerOutName?: string;
  playerInId?: string;
  playerInName?: string;
  slotIndex?: number;
  positionAssigned?: Position;
  source?: 'human' | 'bot_ai';
}

export interface PlayerMatchStatLine {
  playerId: string;
  playerName: string;
  clubId: string;
  passesTentados: number;
  passesCertos: number;
  dribles: number;
  cruzamentos: number;
  desarmes: number;
  interceptacoes: number;
  finalizacoes: number;
  finalizacoesNoGol: number;
  gols: number;
  assistencias: number;
  defesas: number;
  faltas: number;
  amarelos: number;
  vermelhos: number;
  xg: number;
}

export interface PitchCoord {
  x: number; // 0..100 (left to right, home attacks right)
  y: number; // 0..100 (top to bottom)
}

export interface MatchEvent {
  id: string;
  seq?: number;
  playId?: string;
  playStep?: number;
  minuto: number;
  segundo: number;
  tempoExtra?: number;
  tipo: MatchEventType;
  playSubType?: MatchPlaySubType;
  actionOutcome?: MatchEventActionOutcome;
  lado: 'home' | 'away' | 'neutral';
  possessionSide?: 'home' | 'away' | 'neutral';
  possessionDurationSec?: number;
  clubId?: string;
  playerId?: string;
  playerName?: string;
  secondaryPlayerId?: string;
  secondaryPlayerName?: string;
  origem: PitchCoord;
  destino: PitchCoord;
  actorStart?: PitchCoord;
  actorEnd?: PitchCoord;
  receiverStart?: PitchCoord;
  receiverEnd?: PitchCoord;
  ballHeightPeak?: number;
  ballCurve?: number;
  shotOutcome?: 'goal' | 'saved' | 'post' | 'off' | 'blocked';
  statDelta?: MatchEventStatDelta;
  tacticalChange?: MatchEventTacticalChange;
  xg?: number;
  texto: string;
  isHighlight?: boolean;
}

export interface MatchCommand {
  id?: string;
  minuto: number;
  segundo?: number;
  commandSeq?: number;
  lado: 'home' | 'away';
  tipo: 'substitution' | 'tactic' | 'swap_positions';
  playerOutId?: string;
  playerInId?: string;
  swapSlotA?: number;
  swapSlotB?: number;
  novoModelo?: GameModel;
  novaPostura?: LivePosture;
  novaFormacao?: FormationName;
  source: 'human' | 'bot_ai';
}

export interface MatchTeamStats {
  posse: number; // percentage
  xg: number;
  finalizacoes: number;
  finalizacoesNoGol: number;
  escanteios: number;
  faltas: number;
  amarelos: number;
  vermelhos: number;
  passesCertos: number;
  defesas: number;
  passesTentados?: number;
  precisaoPasses?: number;
  dribles?: number;
  cruzamentos?: number;
  desarmes?: number;
  interceptacoes?: number;
  impedimentos?: number;
}

export interface MatchResult {
  fixtureId: string;
  seed: number;
  engineVersion: string;
  homeClubId: string;
  awayClubId: string;
  homeGoals: number;
  awayGoals: number;
  homeStats: MatchTeamStats;
  awayStats: MatchTeamStats;
  events: MatchEvent[];
  commands: MatchCommand[];
  playerRatings: Record<string, number>;
  playerMatchStats?: Record<string, PlayerMatchStatLine>;
  motmPlayerId: string;
  motmPlayerName: string;
  motmRating: number;
  bilheteriaEstimada: number;
  publicoPresente: number;
  cotaTvVisitante?: number;
  custoManutencaoEstadio?: number;
  shots: Array<{
    eventId?: string;
    playId?: string;
    lado: 'home' | 'away';
    x: number;
    y: number;
    xg: number;
    outcome: 'goal' | 'saved' | 'post' | 'off' | 'blocked';
    playerName: string;
    minuto: number;
  }>;
  heatmapPoints: Array<{
    eventId?: string;
    playerId?: string;
    minuto?: number;
    lado: 'home' | 'away';
    x: number;
    y: number;
    weight: number;
  }>;
}

export interface CupMatchReference {
  competitionId: 'libertadores' | 'sul_americana' | 'copa_do_brasil';
  groupId?: string;
  groupMatchId?: string;
  tieId?: string;
  leg?: 1 | 2;
  isPreStage?: boolean;
}

export interface Fixture {
  id: string;
  rodada: number; // 1..38
  turno: 1 | 2;
  homeClubId: string;
  awayClubId: string;
  scheduledAt: number; // simulated authoritative timestamp
  status: 'agendado' | 'ao_vivo' | 'encerrado';
  seed: number;
  result?: MatchResult;
  competitionId?: CompetitionId;
  competitionName?: string;
  stageLabel?: string;
  cupMatchRef?: CupMatchReference;
}

export interface StandingRow {
  clubId: string;
  clubName: string;
  sigla: string;
  slug: string;
  pontos: number;
  jogos: number;
  vitorias: number;
  empates: number;
  derrotas: number;
  golsPro: number;
  golsContra: number;
  saldoGols: number;
  amarelos: number;
  vermelhos: number;
  aproveitamento: number;
  posicaoAnterior?: number;
  forma: ('V' | 'E' | 'D')[];
}

export interface NewsItem {
  id: string;
  rodada: number;
  titulo: string;
  resumo: string;
  categoria: 'Rodada' | 'Mercado' | 'Bastidores' | 'Recorde' | 'Copa' | 'Título';
  subcategoria?: string;
  timestamp: number;
  clubId?: string;
}

export type NotificationCategory =
  | 'aposentadoria'
  | 'titulo'
  | 'contratacao'
  | 'venda'
  | 'proximo_jogo'
  | 'janela'
  | 'lesao'
  | 'suspensao'
  | 'diretoria'
  | 'financas'
  | 'evolucao'
  | 'classificacao'
  | 'geral';

export interface AppNotification {
  id: string;
  titulo: string;
  mensagem: string;
  tipo: 'info' | 'alerta' | 'sucesso' | 'leilao' | 'jogo';
  categoria?: NotificationCategory;
  clubId?: string; // undefined = global (visible to all clubs); string = specific club
  lida: boolean;
  timestamp: number;
}

export interface AdminLogEntry {
  id: string;
  timestamp: number;
  ator: string;
  acao: string;
  detalhe: string;
}

export interface SeasonHistoryRecord {
  temporada: number;
  campeaoId: string;
  campeaoNome: string;
  viceId: string;
  viceNome: string;
  artilheiroNome: string;
  artilheiroClube: string;
  artilheiroGols: number;
  rebaixados: string[];
  promovidos: string[];
  tabelaFinal: StandingRow[];
  campeaoLibertadoresNome?: string;
  campeaoCopaDoBrasilNome?: string;
  campeaoSulAmericanaNome?: string;
}

export interface TournamentParticipant {
  id: string;
  nome: string;
  nomeCurto: string;
  sigla: string;
  pais: string;
  bandeira: string;
  corPrimaria: string;
  corSecundaria: string;
  slug?: string;
  overall: number;
  isSerieAClub: boolean;
  veioDaLibertadores?: boolean;
}

export interface TournamentGroupRow {
  clubId: string;
  clubName: string;
  sigla: string;
  pais: string;
  bandeira: string;
  slug?: string;
  pontos: number;
  jogos: number;
  vitorias: number;
  empates: number;
  derrotas: number;
  golsPro: number;
  golsContra: number;
  saldoGols: number;
}

export interface TournamentMatch {
  id: string;
  groupOrStage: string;
  matchday: number;
  triggerRound: number;
  homeClubId: string;
  awayClubId: string;
  status: 'agendado' | 'encerrado';
  homeGoals?: number;
  awayGoals?: number;
}

export interface TournamentGroup {
  id: string;
  nome: string; // 'Grupo A' .. 'Grupo H'
  clubIds: string[];
  standings: TournamentGroupRow[];
  matches: TournamentMatch[];
}

export type KnockoutStageId =
  | 'pre_libertadores'
  | 'playoffs_oitavas'
  | 'terceira_fase'
  | 'oitavas'
  | 'quartas'
  | 'semifinal'
  | 'final';

export interface KnockoutTie {
  id: string;
  stage: KnockoutStageId;
  label: string;
  isSingleLeg: boolean;
  triggerRoundLeg1: number;
  triggerRoundLeg2?: number;
  homeClubId: string;
  awayClubId: string;
  leg1HomeGoals?: number;
  leg1AwayGoals?: number;
  leg2HomeGoals?: number;
  leg2AwayGoals?: number;
  penaltisHome?: number;
  penaltisAway?: number;
  status: 'agendado' | 'em_andamento' | 'encerrado';
  winnerClubId?: string;
}

export interface ContinentalTournamentState {
  competitionId: 'libertadores' | 'sul_americana' | 'copa_do_brasil';
  temporada: number;
  nome: string;
  logoUrl: string;
  faseAtualLabel: string;
  participants: TournamentParticipant[];
  preStageTies?: KnockoutTie[];
  groups?: TournamentGroup[];
  knockoutTies: KnockoutTie[];
  campeaoClubId?: string;
  campeaoNome?: string;
  viceClubId?: string;
  viceNome?: string;
  premioPago?: boolean;
}

export interface SeasonCupsState {
  temporada: number;
  libertadores: ContinentalTournamentState;
  sulAmericana: ContinentalTournamentState;
  copaDoBrasil: ContinentalTournamentState;
}

export type CareerPhase = 'entry' | 'wizard' | 'lobby' | 'active';

export interface CareerState {
  version: string;
  phase: CareerPhase;
  config: CareerConfig;
  temporadaAtual: number;
  rodadaAtual: number; // 0 = initial 24h market window before round 1; 1..38 = rounds
  janelaAbertaAte: number; // simulated epoch ms
  clockNowMs: number; // authoritative simulated epoch ms
  clockPaused: boolean;
  clockSpeedMultiplier: number; // 1 = real time, 60 / 3600 / etc for accelerated test mode
  observerMode: boolean;
  currentUserId: string;
  currentUserName: string;
  participants: LobbyParticipant[];
  chat: ChatMessage[];
  clubs: Club[];
  players: Player[];
  marketPool: Player[];
  watchlistIds: string[];
  auctions: TransferAuction[];
  incomingOffers?: IncomingTransferOffer[];
  nextIncomingOfferAtMs?: number;
  transfers: TransferHistoryEntry[];
  fixtures: Fixture[];
  liveCupFixtures?: Fixture[];
  activeCups?: SeasonCupsState | null;
  standingsPreviousOrder: Record<string, number>;
  news: NewsItem[];
  notifications: AppNotification[];
  adminLogs: AdminLogEntry[];
  seasonHistory: SeasonHistoryRecord[];
  activeMatchFixtureId: string | null;
  liveMatchStartedAtMs: number | null;
  liveCommands: Record<string, MatchCommand[]>;
  lastSavedAt: number;
  stateRevision?: number;
  lastResetAt?: number;
}

