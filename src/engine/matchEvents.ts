import {
  MatchCommand,
  MatchEvent,
  MatchEventActionOutcome,
  MatchEventTacticalChange,
  MatchEventType,
  MatchPlaySubType,
} from '../types/domain';

export function toMatchTotalSeconds(minuto: number, segundo = 0): number {
  const safeMin = Number.isFinite(minuto) ? Math.max(1, Math.floor(minuto)) : 1;
  const safeSec = Number.isFinite(segundo)
    ? Math.max(0, Math.min(59, Math.floor(segundo)))
    : 0;
  return safeMin * 60 + safeSec;
}

export function compareMatchCommands(a: MatchCommand, b: MatchCommand): number {
  if (a.minuto !== b.minuto) return a.minuto - b.minuto;
  const secA = a.segundo ?? 0;
  const secB = b.segundo ?? 0;
  if (secA !== secB) return secA - secB;
  const seqA = a.commandSeq ?? Number.MAX_SAFE_INTEGER;
  const seqB = b.commandSeq ?? Number.MAX_SAFE_INTEGER;
  if (seqA !== seqB) return seqA - seqB;
  return (a.id ?? '').localeCompare(b.id ?? '');
}

/**
 * Computes the exact live match instant (minuto, segundo) from current playback state.
 * Never schedules into `displayMin + 1` and never rounds with `Math.round`.
 */
export function computeCurrentCommandInstant(
  latestEvent: Pick<MatchEvent, 'minuto' | 'segundo'> | null | undefined,
  nextEvent: Pick<MatchEvent, 'minuto' | 'segundo'> | null | undefined,
  progress: number,
  isHalftimeBreak: boolean
): { minuto: number; segundo: number } {
  if (isHalftimeBreak) {
    return { minuto: 45, segundo: 59 };
  }
  if (!latestEvent) {
    return { minuto: 1, segundo: 1 };
  }
  const curMin = Math.max(1, Math.floor(latestEvent.minuto));
  const curSec = Math.max(0, Math.min(59, Math.floor(latestEvent.segundo ?? 0)));
  const nextSameMinSec =
    nextEvent && Math.floor(nextEvent.minuto) === curMin
      ? Math.max(
          curSec + 1,
          Math.min(59, Math.floor(nextEvent.segundo ?? curSec + 1))
        )
      : Math.min(59, curSec + 8);
  const clampedProgress = Math.max(0, Math.min(0.99, Number.isFinite(progress) ? progress : 0));
  const span = Math.max(1, nextSameMinSec - curSec);
  const offsetSec = Math.max(1, Math.floor(clampedProgress * span));
  return {
    minuto: curMin,
    segundo: Math.min(59, curSec + offsetSec),
  };
}

export function compareMatchEventsChronologically(a: MatchEvent, b: MatchEvent): number {
  if (a.minuto !== b.minuto) return a.minuto - b.minuto;
  const secA = a.segundo ?? 0;
  const secB = b.segundo ?? 0;
  if (secA !== secB) return secA - secB;
  const seqA = a.seq ?? Number.MAX_SAFE_INTEGER;
  const seqB = b.seq ?? Number.MAX_SAFE_INTEGER;
  if (seqA !== seqB) return seqA - seqB;
  if ((a.playStep ?? 0) !== (b.playStep ?? 0)) {
    return (a.playStep ?? 0) - (b.playStep ?? 0);
  }
  return a.id.localeCompare(b.id);
}

export function sortMatchEventsChronologically(events: MatchEvent[]): MatchEvent[] {
  return [...events].sort(compareMatchEventsChronologically);
}

export function isEventChronologicallyOrdered(events: MatchEvent[]): boolean {
  for (let i = 1; i < events.length; i++) {
    const prev = events[i - 1];
    const curr = events[i];
    if (curr.minuto < prev.minuto) return false;
    if (curr.minuto === prev.minuto) {
      const prevSec = prev.segundo ?? 0;
      const currSec = curr.segundo ?? 0;
      if (currSec < prevSec) return false;
      if (
        currSec === prevSec &&
        prev.seq !== undefined &&
        curr.seq !== undefined &&
        curr.seq < prev.seq
      ) {
        return false;
      }
      if (
        prev.playId &&
        curr.playId &&
        prev.playId === curr.playId &&
        (curr.playStep ?? 0) < (prev.playStep ?? 0)
      ) {
        return false;
      }
    }
  }
  return true;
}

const ADMIN_EVENT_TYPES = new Set<MatchEventType>([
  'tactic_change',
  'swap_positions',
  'substitution',
  'added_time',
]);

export function isAdministrativeEvent(ev: MatchEvent | null | undefined): boolean {
  if (!ev) return false;
  return ADMIN_EVENT_TYPES.has(ev.tipo);
}

const DEAD_BALL_SUBTYPES = new Set<MatchPlaySubType>([
  'kickoff',
  'second_half',
  'halftime',
  'fulltime',
  'added_time',
  'tactic_change',
  'swap_positions',
  'substitution',
  'injury',
  'foul_tactical',
  'yellow_card',
  'red_card',
  'offside',
  'corner_short',
  'corner_inswinger',
  'corner_outswinger',
  'free_kick_direct',
  'free_kick_indirect',
  'free_kick_crossed',
  'penalty_setup',
  'throw_in',
]);

export function isDeadBallEvent(ev: MatchEvent | null | undefined): boolean {
  if (!ev) return false;
  if (ev.playSubType && DEAD_BALL_SUBTYPES.has(ev.playSubType)) return true;
  return (
    ev.tipo === 'kickoff' ||
    ev.tipo === 'halftime' ||
    ev.tipo === 'second_half' ||
    ev.tipo === 'fulltime' ||
    ev.tipo === 'added_time' ||
    ev.tipo === 'foul' ||
    ev.tipo === 'yellow_card' ||
    ev.tipo === 'red_card' ||
    ev.tipo === 'offside' ||
    ev.tipo === 'throw_in' ||
    ev.tipo === 'penalty_awarded' ||
    ev.tipo === 'substitution' ||
    ev.tipo === 'tactic_change' ||
    ev.tipo === 'swap_positions' ||
    ev.tipo === 'injury'
  );
}

export interface NarrationContext {
  clubName?: string;
  clubSigla?: string;
  opponentName?: string;
  opponentSigla?: string;
  homeSigla?: string;
  awaySigla?: string;
  homeScore?: number;
  awayScore?: number;
  stadium?: string;
  tempoExtra?: number;
  playSubType?: MatchPlaySubType;
  actionOutcome?: MatchEventActionOutcome;
  playerName?: string;
  secondaryPlayerName?: string;
  tacticalChange?: MatchEventTacticalChange;
  seq?: number;
}

function pickVariant(options: string[], seedIndex = 0): string {
  if (options.length === 0) return '';
  return options[Math.abs(seedIndex) % options.length];
}

/**
 * Single Source of Truth narration builder: produces descriptive Portuguese commentary
 * strictly FROM structured event fields (playSubType, actors, outcome, tacticalChange).
 * Never used in reverse by the 2D pitch engine!
 */
export function generateStructuredEventNarration(
  tipo: MatchEventType,
  ctx: NarrationContext
): string {
  const actor = ctx.playerName ?? 'O jogador';
  const partner = ctx.secondaryPlayerName ?? 'o companheiro';
  const club = ctx.clubName ?? ctx.clubSigla ?? 'a equipe';
  const opp = ctx.opponentName ?? ctx.opponentSigla ?? 'o adversário';
  const variant = ctx.seq ?? 0;
  const st = ctx.playSubType;

  // 1. Match lifecycle & administrative events
  if (tipo === 'kickoff') {
    return `Apita o árbitro! Bola rolando no ${ctx.stadium ?? 'estádio'} para ${ctx.homeSigla ?? 'MAN'} x ${ctx.awaySigla ?? 'VIS'}!`;
  }
  if (tipo === 'halftime') {
    return `Fim do 1º tempo! ${ctx.homeSigla ?? 'MAN'} ${ctx.homeScore ?? 0} x ${ctx.awayScore ?? 0} ${ctx.awaySigla ?? 'VIS'}.`;
  }
  if (tipo === 'second_half') {
    return `Começa o 2º tempo no ${ctx.stadium ?? 'estádio'}! ${club} dá a saída.`;
  }
  if (tipo === 'added_time') {
    const mins = ctx.tempoExtra ?? 3;
    return `Placa levantada: +${mins} ${mins === 1 ? 'minuto' : 'minutos'} de acréscimo!`;
  }
  if (tipo === 'fulltime') {
    return `FIM DE JOGO no ${ctx.stadium ?? 'estádio'}! ${ctx.homeSigla ?? 'MAN'} ${ctx.homeScore ?? 0} x ${ctx.awayScore ?? 0} ${ctx.awaySigla ?? 'VIS'}.`;
  }
  if (tipo === 'substitution') {
    const inName = ctx.tacticalChange?.playerInName ?? actor;
    const outName = ctx.tacticalChange?.playerOutName ?? partner;
    const posNote = ctx.tacticalChange?.positionAssigned ? ` (${ctx.tacticalChange.positionAssigned})` : '';
    return `Substituição no ${club}: entra ${inName}${posNote}, sai ${outName}.`;
  }
  if (tipo === 'swap_positions' || st === 'swap_positions') {
    const outA = ctx.tacticalChange?.playerOutName ?? actor;
    const inB = ctx.tacticalChange?.playerInName ?? partner;
    return `Inversão tática no ${club}: ${outA} e ${inB} trocam de setor em campo.`;
  }
  if (tipo === 'tactic_change') {
    const tc = ctx.tacticalChange;
    const parts: string[] = [];
    if (tc?.posture) parts.push(tc.posture);
    if (tc?.model) parts.push(tc.model);
    if (tc?.formation) parts.push(tc.formation);
    const desc = parts.length > 0 ? parts.join(' · ') : 'ajuste tático';
    return `${club} reorganiza o time em campo: ${desc}.`;
  }
  if (tipo === 'injury') {
    return `Atendimento médico: ${actor} (${club}) sente problema físico e preocupa o banco.`;
  }

  // 2. Shots, Goals & Penalties
  if (tipo === 'penalty_awarded') {
    return `PÊNALTI para o ${club}! ${actor} posiciona a bola na marca da cal!`;
  }
  if (tipo === 'penalty_goal' || st === 'penalty_goal') {
    return `GOOOOL DE PÊNALTI! ${actor} desloca o goleiro com frieza e marca para o ${club}!`;
  }
  if (tipo === 'penalty_missed') {
    if (st === 'penalty_saved') {
      return `DEFENDEU ${partner.toUpperCase()}! Pênalti cobrado por ${actor} espalmado pelo goleiro!`;
    }
    return `PRA FORA! ${actor} desperdiça a cobrança de pênalti mandando pela linha de fundo!`;
  }
  if (tipo === 'goal') {
    if (st === 'shot_header') {
      return `GOOOOL DO ${club.toUpperCase()}! ${actor} sobe mais alto na área após passe de ${partner} e cabeceia firme para a rede!`;
    }
    if (st === 'shot_long_range') {
      return `GOLAÇO DE MÉDIA DISTÂNCIA! ${actor} solta o pé de fora da área no ângulo!`;
    }
    if (st === 'shot_first_time') {
      return `GOOOOL DE PRIMEIRA! ${actor} pega de primeira após assistência de ${partner} e fuzila as redes!`;
    }
    if (st === 'rebound_shot') {
      return `GOOOOL NO REBOTE! ${actor} aproveita a sobra dentro da área e empurra para o gol!`;
    }
    if (ctx.secondaryPlayerName && partner !== actor) {
      return `GOOOOL DO ${club.toUpperCase()}! ${actor} recebe passe preciso de ${partner} e manda no fundo da rede!`;
    }
    return `GOOOOL DO ${club.toUpperCase()}! ${actor} finaliza com precisão para explodir a torcida!`;
  }
  if (tipo === 'shot_post') {
    return `NA TRAVE! ${actor} finaliza forte e a bola explode no poste adversário!`;
  }
  if (tipo === 'shot_off') {
    if (st === 'shot_long_range') {
      return `${actor} arrisca de média distância, mas a bola sobe demais e sai por cima.`;
    }
    if (st === 'shot_header') {
      return `${actor} ganha pelo alto e testa firme, mas a bola sai tirando tinta da trave.`;
    }
    return `${actor} finaliza de dentro da área buscando o canto, mas manda para fora.`;
  }
  if (tipo === 'shot_saved' || tipo === 'gk_action') {
    if (st === 'gk_simple_save') {
      return `${partner} encaixa com segurança a finalização de ${actor}.`;
    }
    if (st === 'gk_diving_save') {
      return `DEFESAÇA DE ${partner.toUpperCase()}! O goleiro voa no canto para evitar o gol de ${actor}!`;
    }
    if (st === 'gk_parry_rebound') {
      return `ESPALMOU ${partner.toUpperCase()}! ${actor} enche o pé e o goleiro rebate para o lado!`;
    }
    if (st === 'gk_two_stage_save') {
      return `EM DOIS TEMPOS! ${partner} amortece o chute de ${actor} e segura firme antes da chegada do ataque.`;
    }
    if (st === 'gk_sweep_rush') {
      return `Saída providencial do gol! ${actor} antecipa fora da pequena área e afasta o perigo.`;
    }
    if (st === 'gk_cross_claim') {
      return `${actor} sai bem do gol e segura firme o cruzamento pelo alto.`;
    }
    if (st === 'gk_short_distribution') {
      return `Reposição curta de ${actor}, iniciando a saída de bola com ${partner}.`;
    }
    if (st === 'gk_long_distribution') {
      return `Reposição longa de ${actor} buscando o campo ofensivo para ${partner}.`;
    }
    if (st === 'gk_counter_launch') {
      return `Lançamento rápido do goleiro ${actor}! Contra-ataque armado na corrida de ${partner}!`;
    }
    if (st === 'gk_rebound_reaction') {
      return `Reação felina de ${partner}! O goleiro se levanta rápido e bloqueia a segunda tentativa de ${actor}!`;
    }
    return `Grande defesa de ${partner} após finalização de ${actor}!`;
  }

  // 3. Subtype-specific Play-by-Play Commentary
  switch (st) {
    // Build-up & Passing
    case 'build_up_back':
      return pickVariant(
        [
          `${club} constrói desde a defesa: ${actor} inicia a saída buscando ${partner}.`,
          `Saída organizada de trás no ${club}: ${actor} aciona ${partner} com tranquilidade.`,
        ],
        variant
      );
    case 'cb_recycle':
      return `${actor} gira o jogo entre os zagueiros encontrando ${partner} no outro lado da defesa.`;
    case 'dm_pivot_pass':
      return `Participação do volante: ${actor} recebe de costas, protege e distribui para ${partner}.`;
    case 'short_pass':
      return pickVariant(
        [
          `${actor} troca passe curto seguro encontrando ${partner}.`,
          `Toque curto no ${club}: ${actor} entrega no pé de ${partner}.`,
        ],
        variant
      );
    case 'one_two_wall_pass':
      return `Tabela rápida! ${actor} toca de parede e devolve para a ultrapassagem de ${partner}!`;
    case 'first_time_pass':
      return `Passe de primeira! ${actor} acelera a jogada com um toque rápido para ${partner}.`;
    case 'through_ball':
      return `Passe em profundidade! ${actor} acha o espaço nas costas da zaga e enfia para ${partner}!`;
    case 'line_breaking_pass':
      return `Passe entre linhas! ${actor} rompe o bloco do ${opp} encontrando ${partner} livre entre os setores.`;
    case 'long_switch':
      return `Inversão de jogo! ${actor} vira a bola de corredor a corredor acionando ${partner} aberto.`;
    case 'long_ball_aerial':
      return `Lançamento longo! ${actor} manda bola esticada pelo alto buscando o domínio de ${partner}.`;
    case 'diagonal_pass':
      return `Passe diagonal preciso de ${actor}, mudando o ângulo de ataque para ${partner}.`;
    case 'third_man_run':
      return `Jogada de terceiro homem! ${actor} atrai a marcação e deixa ${partner} em ótima condição.`;
    case 'press_escape_pass':
      return `Saída sob pressão! ${actor} escapa da marcação fechada e limpa a jogada com ${partner}.`;
    case 'possession_retention':
      return `${club} retém a posse com calma: ${actor} recua e garante controle com ${partner}.`;
    case 'corridor_progression':
      return `Progressão pelo corredor! ${actor} avança pelo lado e serve ${partner} no campo ofensivo.`;

    // Offensive plays
    case 'individual_dribble':
      return `Drible individual! ${actor} vai para cima do marcador e passa com categoria.`;
    case 'direction_change_dribble':
      return `Mudança rápida de direção! ${actor} corta o marcador e abre ângulo para avançar.`;
    case 'feint_dribble':
      return `Finta curta de ${actor}, deixando o marcador para trás no duelo um contra um!`;
    case 'explosive_burst':
      return `Arrancada explosiva de ${actor}, ganhando na velocidade pela faixa do campo!`;
    case 'fullback_overlap':
      return `Ultrapassagem de lateral! ${actor} aciona a passagem em velocidade de ${partner} pelo corredor!`;
    case 'byline_run':
      return `${actor} ataca a linha de fundo com velocidade tentando ganhar espaço para o passe na área.`;
    case 'low_cross':
      return `Cruzamento rasteiro e tenso de ${actor} atravessando a pequena área para ${partner}!`;
    case 'lofted_cross':
      return `Cruzamento alto de ${actor} na segunda trave buscando a subida de ${partner}!`;
    case 'early_cross':
      return `Cruzamento antecipado de ${actor} antes da recomposição defensiva, procurando ${partner}!`;
    case 'combination_play':
      return `Jogada de aproximação! ${actor} combina em curto espaço com ${partner} na entrada da área.`;
    case 'cut_inside':
      return `${actor} corta da ponta para dentro buscando espaço de finalização no corredor central!`;
    case 'cutback_pass':
      return `Passe para trás na área! ${actor} chega ao fundo e rola na marca do pênalti para ${partner}!`;
    case 'midfield_infiltration':
      return `Infiltração do meio-campo! ${actor} enxerga a chegada surpresa de ${partner} entrando na área!`;
    case 'counter_carry':
      return `Contra-ataque em velocidade do ${club}! ${actor} dispara pelo campo aberto para acionar ${partner}!`;
    case 'numerical_superiority_attack':
      return `Ataque em superioridade numérica! ${actor} conduz três contra dois e serve ${partner}!`;
    case 'positional_attack':
      return `Ataque posicional do ${club}: ${actor} move a defesa do ${opp} encontrando ${partner}.`;
    case 'second_ball_duel':
      return `Disputa pela segunda bola! ${actor} antecipa a sobra e mantém o ${club} vivo no ataque.`;

    // Defensive actions
    case 'high_press_win':
      return `Pressão alta funciona! ${actor} rouba a bola ainda na saída adversária!`;
    case 'ball_carrier_press':
      return `${actor} aperta o portador da bola e força a perda da posse no campo ofensivo.`;
    case 'defensive_cover':
      return `Cobertura defensiva perfeita! ${actor} fecha o corredor nas costas do companheiro e recupera.`;
    case 'interception':
      return `Interceptação precisa! ${actor} lê a linha de passe e corta antes que chegue a ${partner}.`;
    case 'anticipation':
      return `Antecipação de ${actor}, chegando na frente do atacante para tomar a posse.`;
    case 'tackle_win':
      return `Desarme limpo de ${actor}, tomando a bola com firmeza no duelo direto!`;
    case 'shot_blocked':
      return `Bloqueio salvador! ${actor} se atira na frente da finalização de ${partner} e trava o chute!`;
    case 'cross_cleared':
      return `Corte providencial na área! ${actor} afasta o cruzamento antes da finalização.`;
    case 'defensive_retreat':
      return `Recuo defensivo organizado do ${club}: ${actor} ganha tempo para a zaga se fechar.`;
    case 'defensive_recomposition':
      return `Recomposição rápida! ${actor} recompõe a linha defensiva e neutraliza o espaço.`;
    case 'counter_press':
      return `Contra-pressão pós-perda! ${actor} morde em cima logo após a perda e recupera rápido.`;
    case 'low_block_clearance':
      return `Defesa em bloco baixo: ${actor} protege a entrada da área e afasta o perigo.`;
    case 'midfield_recovery':
      return `Recuperação no meio-campo! ${actor} toma a bola na faixa central para o ${club}.`;

    // Set pieces
    case 'corner_short':
      return `Escanteio curto para o ${club}: ${actor} toca rápido com ${partner} para abrir ângulo.`;
    case 'corner_inswinger':
      return `Escanteio fechado de ${actor} na direção do gol buscando o desvio na pequena área!`;
    case 'corner_outswinger':
      return `Escanteio aberto de ${actor} viajando na altura da marca do pênalti!`;
    case 'free_kick_direct':
      return `Falta direta! ${actor} bate colocado por cima da barreira visando o ângulo!`;
    case 'free_kick_indirect':
      return `Falta indireta: ${actor} rola curto para ${partner} movimentar a marcação.`;
    case 'free_kick_crossed':
      return `Cobrança de falta levantada na área por ${actor} buscando o cabeceio de ${partner}!`;
    case 'throw_in':
      return `Cobrança de lateral do ${club}: ${actor} repõe a bola em jogo para ${partner}.`;
    case 'set_piece_second_ball':
      return `Sobra de bola parada! ${actor} fica com a segunda bola na entrada da área.`;
    case 'offside':
      return `Impedimento marcado! ${actor} arranca um passo adiantado ao receber o passe de ${partner}.`;

    // Disciplinary
    case 'yellow_card':
      return `Cartão amarelo para ${actor} (${club}) após falta em ${partner}.`;
    case 'red_card':
      return `EXPULSO! Cartão vermelho para ${actor} (${club}), que deixa o time com um jogador a menos!`;
    case 'foul_tactical':
    default: {
      if (tipo === 'foul') {
        return `Falta marcada: ${actor} (${club}) interrompe o avanço de ${partner}.`;
      }
      if (tipo === 'cross') {
        return `${actor} cruza na área buscando ${partner}.`;
      }
      if (tipo === 'dribble') {
        return `${actor} conduz em progressão no meio e busca ${partner}.`;
      }
      return `${actor} faz o passe para ${partner}.`;
    }
  }
}
