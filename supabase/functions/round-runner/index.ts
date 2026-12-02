import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, createAdminClient, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { gunzipJson, gzipJson } from '../_shared/gzip.ts';
import {
  decodeAuthoritativeCheckpoint,
  encodeAuthoritativeCheckpoint,
  reconcileCareerIntegrity,
  simulateAuthoritativeRound,
} from '../_shared/engine.bundle.js';

const BUCKET = 'career-data';
const MAX_KEPT_CHECKPOINTS = 5;

async function loadAuthoritativeCareerState(
  admin: ReturnType<typeof createAdminClient>,
  careerId: string,
  careerRow: { checkpoint_path: string | null; state_snapshot_json: unknown }
) {
  let state;
  if (careerRow.checkpoint_path) {
    const { data: blob, error: dlErr } = await admin.storage
      .from(BUCKET)
      .download(careerRow.checkpoint_path);
    if (dlErr || !blob) {
      throw new Error(`Falha ao baixar checkpoint ${careerRow.checkpoint_path}: ${dlErr?.message}`);
    }
    const env = await gunzipJson(await blob.arrayBuffer());
    state = decodeAuthoritativeCheckpoint(env);
  } else if (careerRow.state_snapshot_json) {
    state = reconcileCareerIntegrity(careerRow.state_snapshot_json);
  } else {
    throw new Error('Carreira sem checkpoint nem snapshot inicial.');
  }

  // Overlay latest authoritative tactics & club balances from public.clubs
  const { data: clubRows } = await admin
    .from('clubs')
    .select('id, owner_user_id, owner_name, tactics_json, budget_brl, reserved_brl')
    .eq('career_id', careerId);

  if (Array.isArray(clubRows) && clubRows.length > 0) {
    const byId = new Map(clubRows.map((r) => [r.id, r]));
    state = {
      ...state,
      clubs: state.clubs.map((club: Record<string, unknown>) => {
        const row = byId.get(club.id as string);
        if (!row) return club;
        return {
          ...club,
          ownerId: row.owner_user_id ?? null,
          ownerName: row.owner_name ?? null,
          caixa: typeof row.budget_brl === 'number' ? row.budget_brl : club.caixa,
          caixaReservado:
            typeof row.reserved_brl === 'number' ? row.reserved_brl : club.caixaReservado,
          tatica: row.tactics_json ?? club.tatica,
        };
      }),
    };
  }

  return state;
}

async function pruneOldCheckpoints(
  admin: ReturnType<typeof createAdminClient>,
  careerId: string,
  keepPath: string
) {
  const prefix = `checkpoints/${careerId}`;
  const { data: files } = await admin.storage.from(BUCKET).list(prefix, {
    limit: 50,
    sortBy: { column: 'created_at', order: 'desc' },
  });
  if (!Array.isArray(files) || files.length <= MAX_KEPT_CHECKPOINTS) return;
  const toDelete = files
    .slice(MAX_KEPT_CHECKPOINTS)
    .map((f) => `${prefix}/${f.name}`)
    .filter((p) => p !== keepPath);
  if (toDelete.length > 0) {
    await admin.storage.from(BUCKET).remove(toDelete);
  }
}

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
    const expectedRound =
      typeof body?.expectedRound === 'number' ? body.expectedRound : null;
    const bypassScheduleCheck = Boolean(body?.bypassScheduleCheck);

    if (!careerId) {
      return jsonResponse({ error: 'careerId é obrigatório.' }, 400);
    }

    const auth = await verifyCaller(req, admin, careerId, {
      allowCron: true,
      requireAdmin: bypassScheduleCheck,
    });
    if (!auth.ok) return auth.res;

    const { data: careerRow, error: careerErr } = await admin
      .from('careers')
      .select('id, phase, current_season, current_round, next_round_at, checkpoint_path, state_snapshot_json')
      .eq('id', careerId)
      .maybeSingle();

    if (careerErr || !careerRow) {
      return jsonResponse({ error: 'Carreira não encontrada.' }, 404);
    }
    if (careerRow.phase !== 'active' || careerRow.current_round >= 38) {
      return jsonResponse({ ok: true, skipped: true, reason: 'inactive_or_finished' });
    }

    const nowMs = Date.now();
    if (!bypassScheduleCheck && careerRow.next_round_at) {
      const dueAtMs = new Date(careerRow.next_round_at).getTime();
      if (Number.isFinite(dueAtMs) && dueAtMs > nowMs + 2_000) {
        return jsonResponse({ ok: true, skipped: true, reason: 'not_due_yet' });
      }
    }

    const { data: lockRes, error: lockErr } = await admin.rpc('acquire_round_lock', {
      p_career_id: careerId,
      p_expected_round: expectedRound,
      p_stale_seconds: 90,
    });

    if (lockErr) {
      throw new Error(`Erro ao adquirir trava CAS: ${lockErr.message}`);
    }
    if (!lockRes?.acquired) {
      return jsonResponse({ ok: true, skipped: true, reason: 'lock_contended' });
    }
    lockAcquired = true;

    const state = await loadAuthoritativeCareerState(admin, careerId, careerRow);
    const out = simulateAuthoritativeRound(state, { nowMs });

    // Upload lossless delta checkpoint (.json.gz < 150 KB) — no per-match replays uploaded to Storage
    const checkpointEnv = encodeAuthoritativeCheckpoint(out.settledState);
    const gzCheckpoint = await gzipJson(checkpointEnv);
    const checkpointPath = `checkpoints/${careerId}/s${out.settledState.temporadaAtual}_r${out.round}_${out.mode}_${nowMs}.json.gz`;
    const { error: cpErr } = await admin.storage
      .from(BUCKET)
      .upload(checkpointPath, gzCheckpoint, {
        contentType: 'application/gzip',
        upsert: true,
      });
    if (cpErr) {
      throw new Error(`Falha no upload do checkpoint: ${cpErr.message}`);
    }

    const fixtureUpdates = Object.entries(out.fixtureReplays).map(
      ([fixtureId, res]) => ({
        id: fixtureId,
        replayPath: null,
        result: {
          fixtureId: res.fixtureId,
          homeGoals: res.homeGoals,
          awayGoals: res.awayGoals,
          homeStats: res.homeStats,
          awayStats: res.awayStats,
        },
      })
    );

    const { data: commitRes, error: commitErr } = await admin.rpc(
      'commit_authoritative_round',
      {
        p_career_id: careerId,
        p_mode: out.mode,
        p_round: out.round,
        p_next_round_at: out.nextRoundAt
          ? new Date(out.nextRoundAt).toISOString()
          : null,
        p_checkpoint_path: checkpointPath,
        p_state_hash: out.stateHash,
        p_clock_now_ms: out.settledState.clockNowMs,
        p_round_started_payload: out.roundStartedPayload,
        p_round_finished_payload: out.roundFinishedPayload,
        p_fixture_updates: fixtureUpdates,
        p_news_items: out.generatedNews.slice(0, 40),
      }
    );

    if (commitErr) {
      throw new Error(`Falha ao commitar rodada: ${commitErr.message}`);
    }
    lockAcquired = false;

    await pruneOldCheckpoints(admin, careerId, checkpointPath).catch(() => {});

    return jsonResponse({
      ok: true,
      mode: out.mode,
      round: out.round,
      stateHash: out.stateHash,
      checkpointPath,
      checkpointBytesGz: gzCheckpoint.byteLength,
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
