import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, createAdminClient, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { gunzipJson, gzipJson } from '../_shared/gzip.ts';
import {
  decodeAuthoritativeCheckpoint,
  encodeAuthoritativeCheckpoint,
  reconcileCareerIntegrity,
  runAuthoritativeSeasonRollover,
} from '../_shared/engine.bundle.js';

const BUCKET = 'career-data';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let careerId = '';
  let lockAcquired = false;
  const admin = createAdminClient();

  try {
    const body = await req.json().catch(() => ({}));
    careerId = String(body?.careerId ?? '').trim();
    const expectedSeason =
      typeof body?.expectedSeason === 'number' ? body.expectedSeason : null;

    if (!careerId) {
      return jsonResponse({ error: 'careerId é obrigatório.' }, 400);
    }

    const auth = await verifyCaller(req, admin, careerId, {
      allowCron: true,
      requireAdmin: true,
    });
    if (!auth.ok) return auth.res;

    const { data: lockRes, error: lockErr } = await admin.rpc(
      'acquire_season_lock',
      {
        p_career_id: careerId,
        p_expected_season: expectedSeason,
        p_stale_seconds: 120,
      }
    );
    if (lockErr) {
      throw new Error(`Falha ao adquirir trava de temporada: ${lockErr.message}`);
    }
    if (!lockRes?.acquired) {
      return jsonResponse({ ok: true, skipped: true, reason: 'not_eligible_or_locked' });
    }
    lockAcquired = true;

    const { data: careerRow } = await admin
      .from('careers')
      .select('checkpoint_path, state_snapshot_json')
      .eq('id', careerId)
      .single();

    let state;
    if (careerRow?.checkpoint_path) {
      const { data: blob, error: dlErr } = await admin.storage
        .from(BUCKET)
        .download(careerRow.checkpoint_path);
      if (dlErr || !blob) {
        throw new Error(`Checkpoint ausente para virada: ${dlErr?.message}`);
      }
      state = decodeAuthoritativeCheckpoint(
        await gunzipJson(await blob.arrayBuffer())
      );
    } else {
      state = reconcileCareerIntegrity(careerRow?.state_snapshot_json);
    }

    const nowMs = Date.now();
    const rollover = runAuthoritativeSeasonRollover(state, { nowMs });

    const checkpointEnv = encodeAuthoritativeCheckpoint(rollover.nextState);
    const gzCheckpoint = await gzipJson(checkpointEnv);
    const checkpointPath = `checkpoints/${careerId}/s${rollover.nextState.temporadaAtual}_r0_${nowMs}.json.gz`;

    const { error: upErr } = await admin.storage
      .from(BUCKET)
      .upload(checkpointPath, gzCheckpoint, {
        contentType: 'application/gzip',
        upsert: true,
      });
    if (upErr) {
      throw new Error(`Falha ao salvar checkpoint da nova temporada: ${upErr.message}`);
    }

    const compactFixtures = rollover.nextState.fixtures.map(
      (f: {
        id: string;
        rodada: number;
        homeClubId: string;
        awayClubId: string;
        scheduledAt: number;
        seed: number;
      }) => ({
        id: f.id,
        rodada: f.rodada,
        homeClubId: f.homeClubId,
        awayClubId: f.awayClubId,
        scheduledAt: f.scheduledAt,
        seed: f.seed,
      })
    );

    const { data: commitRes, error: commitErr } = await admin.rpc(
      'commit_season_rollover',
      {
        p_career_id: careerId,
        p_new_season: rollover.nextState.temporadaAtual,
        p_next_round_at: rollover.nextRoundAt
          ? new Date(rollover.nextRoundAt).toISOString()
          : null,
        p_checkpoint_path: checkpointPath,
        p_state_hash: rollover.stateHash,
        p_clock_now_ms: rollover.nextState.clockNowMs,
        p_season_payload: rollover.seasonStartedPayload,
        p_fixtures: compactFixtures,
      }
    );
    if (commitErr) {
      throw new Error(`Falha ao commitar virada de temporada: ${commitErr.message}`);
    }
    lockAcquired = false;

    return jsonResponse({
      ok: true,
      temporada: rollover.nextState.temporadaAtual,
      stateHash: rollover.stateHash,
      checkpointPath,
      commit: commitRes,
    });
  } catch (err) {
    if (lockAcquired && careerId) {
      await admin.rpc('release_round_lock', { p_career_id: careerId }).catch(() => {});
    }
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: message }, 500);
  }
});
