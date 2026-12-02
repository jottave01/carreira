import React, { useEffect, useRef } from 'react';
import {
  Club,
  FormationName,
  GameModel,
  LivePosture,
  MatchEvent,
  Player,
} from '../../types/domain';
import {
  DeterministicPitchEvaluator,
  InitialTeamLineupSpec,
  PitchActorState,
  PitchSimulationState,
  clamp,
  createInitialPitchState,
  getBroadcastPhaseLabel,
  stepPitchSimulation,
} from '../../engine/matchPitchEngine';
import {
  KitVisualSpec,
  buildStaticPitchLayer,
  drawAthleteLabels,
  drawBroadcastBall,
  drawCornerFlags,
  drawGoalWithNet,
  drawOnPitchEffectCue,
  drawPassCue,
  drawVectorAthlete,
  getViewport,
  pickAwayKitColors,
  pickGkKitSpec,
  pickHomeKitSpec,
  toPx,
} from './pitchVectorRenderer';

export interface PixiMatchPitchProps {
  fixtureId?: string;
  matchSeed?: number;
  engineVersion?: string;
  homeClub: Club;
  awayClub: Club;
  homeFormation: FormationName;
  awayFormation: FormationName;
  homePosture: LivePosture;
  awayPosture: LivePosture;
  homeModel?: GameModel;
  awayModel?: GameModel;
  homePlayers: Player[];
  awayPlayers: Player[];
  events?: MatchEvent[];
  activeIndex?: number;
  initialHomeTeam?: InitialTeamLineupSpec;
  initialAwayTeam?: InitialTeamLineupSpec;
  activeEvent: MatchEvent | null;
  nextEvent?: MatchEvent | null;
  eventProgress: number; // 0..1
  visibleEvents?: MatchEvent[];
  isReplay?: boolean;
  isFinished?: boolean;
  animationMode?: 'full' | 'reduced' | 'off';
  highlightedPlayerId?: string | null;
  cameraMode?: 'fm_full' | 'broadcast';
}

export const PixiMatchPitch: React.FC<PixiMatchPitchProps> = ({
  fixtureId,
  matchSeed,
  engineVersion,
  homeClub,
  awayClub,
  homeFormation,
  awayFormation,
  homePosture,
  awayPosture,
  homeModel = 'Equilibrado',
  awayModel = 'Equilibrado',
  homePlayers,
  awayPlayers,
  events,
  activeIndex,
  initialHomeTeam,
  initialAwayTeam,
  activeEvent,
  eventProgress,
  visibleEvents,
  isReplay = false,
  isFinished = false,
  animationMode = 'full',
  highlightedPlayerId = null,
  cameraMode = 'fm_full',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticPitchRef = useRef<{
    key: string;
    canvas: HTMLCanvasElement;
  } | null>(null);
  const kitCacheRef = useRef<{
    key: string;
    homeKit: KitVisualSpec;
    awayKit: KitVisualSpec;
    homeGkKit: KitVisualSpec;
    awayGkKit: KitVisualSpec;
  } | null>(null);
  const sortedActorsRef = useRef<PitchActorState[]>([]);

  const simRef = useRef<PitchSimulationState | null>(null);
  const evaluatorRef = useRef<DeterministicPitchEvaluator | null>(null);
  const propsRef = useRef({
    fixtureId,
    matchSeed,
    engineVersion,
    homeClub,
    awayClub,
    homeFormation,
    awayFormation,
    homePosture,
    awayPosture,
    homeModel,
    awayModel,
    homePlayers,
    awayPlayers,
    events,
    activeIndex,
    initialHomeTeam,
    initialAwayTeam,
    activeEvent,
    eventProgress,
    visibleEvents,
    isReplay,
    isFinished,
    animationMode,
    highlightedPlayerId,
    cameraMode,
  });

  propsRef.current = {
    fixtureId,
    matchSeed,
    engineVersion,
    homeClub,
    awayClub,
    homeFormation,
    awayFormation,
    homePosture,
    awayPosture,
    homeModel,
    awayModel,
    homePlayers,
    awayPlayers,
    events,
    activeIndex,
    initialHomeTeam,
    initialAwayTeam,
    activeEvent,
    eventProgress,
    visibleEvents,
    isReplay,
    isFinished,
    animationMode,
    highlightedPlayerId,
    cameraMode,
  };

  const matchIdentityKey = fixtureId
    ? `${fixtureId}:${matchSeed ?? 0}:${engineVersion ?? 'legacy'}:${events?.length ?? 0}:${events?.[events.length - 1]?.id ?? ''}`
    : `${homeClub.id}_${awayClub.id}`;

  useEffect(() => {
    const p = propsRef.current;
    if (p.events && p.events.length > 0 && p.initialHomeTeam && p.initialAwayTeam) {
      evaluatorRef.current = new DeterministicPitchEvaluator({
        matchKey: matchIdentityKey,
        events: p.events,
        initialHome: p.initialHomeTeam,
        initialAway: p.initialAwayTeam,
        isReplay: p.isReplay,
        cameraMode: p.cameraMode,
      });
      simRef.current = evaluatorRef.current.evaluateAt(p.activeIndex ?? 0, p.eventProgress);
    } else {
      evaluatorRef.current = null;
      simRef.current = createInitialPitchState(
        p.homeFormation,
        p.awayFormation,
        p.homePlayers,
        p.awayPlayers
      );
    }
  }, [matchIdentityKey]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    if (!simRef.current) {
      const p = propsRef.current;
      simRef.current = createInitialPitchState(
        p.homeFormation,
        p.awayFormation,
        p.homePlayers,
        p.awayPlayers
      );
    }

    let rafId = 0;
    let lastTs = performance.now();
    let cssW = Math.max(320, container.clientWidth || 880);
    let cssH = Math.max(200, Math.round(cssW * 0.625));

    const resize = () => {
      if (!container || !canvas) return;
      const w = Math.max(300, Math.round(container.clientWidth));
      const h = Math.max(190, Math.round(container.clientHeight || w * 0.625));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cssW = w;
      cssH = h;
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    const renderFrame = (now: number) => {
      const dt = clamp((now - lastTs) / 1000, 0.004, 0.045);
      lastTs = now;

      const p = propsRef.current;
      let sim: PitchSimulationState;

      if (
        p.events &&
        p.events.length > 0 &&
        p.initialHomeTeam &&
        p.initialAwayTeam &&
        p.activeIndex !== undefined
      ) {
        const keyNow = p.fixtureId
          ? `${p.fixtureId}:${p.matchSeed ?? 0}:${p.engineVersion ?? 'legacy'}:${p.events.length}:${p.events[p.events.length - 1]?.id ?? ''}`
          : `${p.homeClub.id}_${p.awayClub.id}`;
        if (!evaluatorRef.current || evaluatorRef.current.matchKey !== keyNow) {
          evaluatorRef.current = new DeterministicPitchEvaluator({
            matchKey: keyNow,
            events: p.events,
            initialHome: p.initialHomeTeam,
            initialAway: p.initialAwayTeam,
            isReplay: p.isReplay,
            cameraMode: p.cameraMode,
          });
        }
        sim = evaluatorRef.current.evaluateAt(p.activeIndex, p.eventProgress);
        simRef.current = sim;
      } else {
        sim = simRef.current!;
        stepPitchSimulation(sim, {
          homeFormation: p.homeFormation,
          awayFormation: p.awayFormation,
          homePosture: p.homePosture,
          awayPosture: p.awayPosture,
          homeModel: p.homeModel,
          awayModel: p.awayModel,
          homePlayers: p.homePlayers,
          awayPlayers: p.awayPlayers,
          activeEvent: p.activeEvent,
          eventProgress: p.eventProgress,
          visibleEvents: p.visibleEvents,
          isReplay: p.isReplay,
          cameraMode: p.cameraMode,
          dt: p.isFinished ? dt * 0.25 : dt,
        });
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const staticKey = `${cssW}x${cssH}@${dpr}:${p.homeClub.id}:${p.awayClub.id}`;
      if (!staticPitchRef.current || staticPitchRef.current.key !== staticKey) {
        staticPitchRef.current = {
          key: staticKey,
          canvas: buildStaticPitchLayer(cssW, cssH, dpr, p.homeClub, p.awayClub),
        };
      }

      const kitKey = `${p.homeClub.id}:${p.homeClub.corPrimaria}:${p.homeClub.corSecundaria}:${p.homeClub.padraoUniforme}|${p.awayClub.id}:${p.awayClub.corPrimaria}:${p.awayClub.corSecundaria}:${p.awayClub.padraoUniforme}`;
      if (!kitCacheRef.current || kitCacheRef.current.key !== kitKey) {
        const homeKit = pickHomeKitSpec(p.homeClub);
        const awayKit = pickAwayKitColors(p.homeClub, p.awayClub);
        kitCacheRef.current = {
          key: kitKey,
          homeKit,
          awayKit,
          homeGkKit: pickGkKitSpec(homeKit.primary, awayKit.primary, true),
          awayGkKit: pickGkKitSpec(homeKit.primary, awayKit.primary, false),
        };
      }
      const { homeKit, awayKit, homeGkKit, awayGkKit } = kitCacheRef.current;

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        ctx.fillStyle = '#0d2f1a';
        ctx.fillRect(0, 0, cssW, cssH);

        const vp = getViewport(cssW, cssH);
        const isCompactMobile = cssW < 540;

        // Top-Down Camera Transform (full pitch visible in fm_full; gentle zoom only on replay)
        const cam = sim.camera;
        const zoom = p.animationMode === 'full' ? cam.zoom : 1.0;
        const focusPx = p.animationMode === 'full' ? toPx(cam.x, cam.y, vp) : toPx(50, 50, vp);
        const halfViewW = cssW / (2 * zoom);
        const halfViewH = cssH / (2 * zoom);
        const clampedCamPxX = clamp(focusPx.px, halfViewW, cssW - halfViewW);
        const clampedCamPxY = clamp(focusPx.py, halfViewH, cssH - halfViewH);

        ctx.save();
        ctx.translate(cssW * 0.5, cssH * 0.5);
        ctx.scale(zoom, zoom);
        ctx.translate(-clampedCamPxX, -clampedCamPxY);

        // 1. Pro Stadium Turf & Regulation FIFA Markings (cached offscreen)
        ctx.drawImage(staticPitchRef.current.canvas, 0, 0, cssW, cssH);

        // 2. Animated Corner Flags
        drawCornerFlags(ctx, vp, sim.elapsed, p.homeClub.corPrimaria);

        // 3. Top-Down Goals with Dynamic Net Ripple
        drawGoalWithNet(
          ctx,
          vp,
          'left',
          sim.netRippleLeft.intensity,
          sim.netRippleLeft.impactY,
          sim.elapsed
        );
        drawGoalWithNet(
          ctx,
          vp,
          'right',
          sim.netRippleRight.intensity,
          sim.netRippleRight.impactY,
          sim.elapsed
        );

        // 4. Pass/Shot Trajectory Preview Cue
        if (sim.passCue) {
          const cueAccent =
            sim.lastPossession === 'home' ? p.homeClub.corPrimaria : p.awayClub.corPrimaria;
          drawPassCue(ctx, vp, sim.passCue, cueAccent);
        }

        // 5. On-Pitch Offside Line Underneath Athletes
        if (sim.effectCue?.kind === 'offside') {
          drawOnPitchEffectCue(ctx, vp, sim);
        }

        // 6. Detailed Top-Down 2D Vector Athletes (reuse array buffer for zero GC pressure)
        const allActors = sortedActorsRef.current;
        allActors.length = 0;
        for (let i = 0; i < sim.homeActors.length; i++) allActors.push(sim.homeActors[i]);
        for (let i = 0; i < sim.awayActors.length; i++) allActors.push(sim.awayActors[i]);
        allActors.sort((a, b) => a.y - b.y);

        for (let i = 0; i < allActors.length; i++) {
          const actor = allActors[i];
          const isHome = actor.side === 'home';
          drawVectorAthlete(
            ctx,
            vp,
            actor,
            isHome ? homeKit : awayKit,
            isHome ? homeGkKit : awayGkKit,
            actor.playerId === p.highlightedPlayerId,
            isCompactMobile
          );
        }

        // 7. Clean De-Overlapped Surname Labels
        drawAthleteLabels(
          ctx,
          vp,
          allActors,
          homeKit.primary,
          awayKit.primary,
          p.highlightedPlayerId,
          isCompactMobile
        );

        // 8. Patterned 2D Football with Altitude Lift, Shadow & Trajectory Trail
        drawBroadcastBall(ctx, vp, sim.ball);

        // 9. On-Pitch Card / Foul / Woodwork / Sub Cues
        if (sim.effectCue && sim.effectCue.kind !== 'offside') {
          drawOnPitchEffectCue(ctx, vp, sim);
        }

        ctx.restore(); // undo camera transform

        // 10. Clean Top-Right Broadcast Phase Indicator (Screen-space)
        const phaseLabel = getBroadcastPhaseLabel(
          sim.activePlay,
          sim.homePhase,
          sim.awayPhase,
          sim.lastPossession
        );
        const possColor =
          sim.lastPossession === 'home' ? p.homeClub.corPrimaria : p.awayClub.corPrimaria;
        const possSigla =
          sim.lastPossession === 'home' ? p.homeClub.sigla : p.awayClub.sigla;
        const hudText = p.isReplay ? `REPLAY · ${phaseLabel}` : `${possSigla} · ${phaseLabel}`;
        ctx.font = '700 10px "Inter", system-ui, sans-serif';
        const tw = ctx.measureText(hudText).width;
        const boxW = tw + 20;
        const boxH = 21;
        const bx = cssW - boxW - 10;
        const by = 8;

        ctx.fillStyle = 'rgba(7, 13, 20, 0.84)';
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.fillStyle = p.isReplay ? '#EF4444' : possColor;
        ctx.fillRect(bx, by, 3, boxH);
        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(hudText, bx + 9, by + boxH * 0.52);

        // Clean Goal Lower-Third Bar during goal recovery
        if (sim.effectCue?.kind === 'goal' && sim.effectCue.label) {
          const alpha = clamp(Math.sin(clamp(sim.effectCue.progress, 0, 1) * Math.PI) * 1.6, 0, 0.96);
          if (alpha > 0.05) {
            ctx.save();
            ctx.globalAlpha = alpha;
            const gColor =
              sim.effectCue.side === 'away' ? p.awayClub.corPrimaria : p.homeClub.corPrimaria;
            const gClub =
              sim.effectCue.side === 'away' ? p.awayClub.nomeCurto : p.homeClub.nomeCurto;
            const barW = Math.min(cssW * 0.62, 340);
            const barH = 38;
            const barX = (cssW - barW) * 0.5;
            const barY = cssH - barH - 12;

            ctx.fillStyle = 'rgba(7, 11, 19, 0.92)';
            ctx.fillRect(barX, barY, barW, barH);
            ctx.fillStyle = gColor;
            ctx.fillRect(barX, barY, 4, barH);
            ctx.fillRect(barX, barY + barH - 2, barW, 2);

            ctx.fillStyle = '#FACC15';
            ctx.font = '800 10.5px "Inter", system-ui, sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(`GOOOOL · ${gClub.toUpperCase()}`, barX + 12, barY + 5);

            ctx.fillStyle = '#FFFFFF';
            ctx.font = '700 12.5px "Inter", system-ui, sans-serif';
            ctx.fillText(
              sim.effectCue.label.replace(/^GOL · /, ''),
              barX + 12,
              barY + 19
            );
            ctx.restore();
          }
        }

        ctx.restore();

        // Read-only verification attributes
        canvas.dataset.phase = phaseLabel;
        canvas.dataset.ball = `${Math.round(sim.ball.x)},${Math.round(sim.ball.y)}`;
        canvas.dataset.homeFormation = p.homeFormation;
        canvas.dataset.awayFormation = p.awayFormation;
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative w-full aspect-[16/9.2] bg-[#0d2f1a] overflow-hidden rounded-lg border border-white/15 shadow-[0_14px_34px_rgba(0,0,0,0.42)] select-none"
    >
      <canvas
        ref={canvasRef}
        data-testid="match-pitch-canvas"
        className="block w-full h-full"
      />
    </div>
  );
};
