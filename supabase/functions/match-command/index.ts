import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, createAdminClient, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { gunzipJson } from '../_shared/gzip.ts';
import {
  decodeAuthoritativeCheckpoint,
  recalculateMatchTail,
  reconcileCareerIntegrity,
} from '../_shared/engine.bundle.js';

const BUCKET = 'career-data';

function mapDbCommandsToEngine(
  rows: Array<{
    minute: number;
    side: 'home' | 'away';
    command_type: string;
    payload_json: Record<string, unknown> | null;
  }>
) {
  return rows.map((row) => ({
    minuto: row.minute,
    lado: row.side,
    tipo: row.command_type,
    playerOutId: row.payload_json?.playerOutId,
    playerInId: row.payload_json?.playerInId,
    swapSlotA: row.payload_json?.swapSlotA,
    swapSlotB: row.payload_json?.swapSlotB,
    novoModelo: row.payload_json?.novoModelo,
    novaPostura: row.payload_json?.novaPostura,
    novaFormacao: row.payload_json?.novaFormacao,
    source: 'human' as const,
  }));
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const admin = createAdminClient();
  try {
    const body = await req.json().catch(() => ({}));
    const careerId = String(body?.careerId ?? '').trim();
    const fixtureId = String(body?.fixtureId ?? '').trim();
    const fromMinute = Number(body?.fromMinute ?? 1);

    if (!careerId || !fixtureId) {
      return jsonResponse({ error: 'careerId e fixtureId são obrigatórios.' }, 400);
    }

    const auth = await verifyCaller(req, admin, careerId, { allowCron: false });
    if (!auth.ok) return auth.res;

    const { data: careerRow, error: careerErr } = await admin
      .from('careers')
      .select('id, checkpoint_path, state_snapshot_json')
      .eq('id', careerId)
      .maybeSingle();
    if (careerErr || !careerRow) {
      return jsonResponse({ error: 'Carreira não encontrada.' }, 404);
    }

    const [{ data: cmdRows }, cpData] = await Promise.all([
      admin
        .from('match_commands')
        .select('minute, side, command_type, payload_json')
        .eq('career_id', careerId)
        .eq('fixture_id', fixtureId)
        .order('minute', { ascending: true })
        .order('created_at', { ascending: true }),
      careerRow.checkpoint_path
        ? admin.storage.from(BUCKET).download(careerRow.checkpoint_path)
        : Promise.resolve({ data: null }),
    ]);

    const state = cpData?.data
      ? decodeAuthoritativeCheckpoint(
          await gunzipJson(await cpData.data.arrayBuffer())
        )
      : reconcileCareerIntegrity(careerRow.state_snapshot_json);

    const engineCommands = mapDbCommandsToEngine(cmdRows ?? []);
    if (engineCommands.length === 0) {
      return jsonResponse({ ok: true, skipped: true, reason: 'no_commands' });
    }

    const matchingAtMinute = engineCommands.filter((c) => c.minuto === fromMinute);
    const latestCmd =
      matchingAtMinute.length > 0
        ? matchingAtMinute[matchingAtMinute.length - 1]
        : engineCommands[engineCommands.length - 1];
    const priorCmds = engineCommands.filter((c) => c !== latestCmd);

    const { data: fxRow } = await admin
      .from('fixtures')
      .select('live_rev')
      .eq('career_id', careerId)
      .eq('id', fixtureId)
      .maybeSingle();

    const nextRev = Number(fxRow?.live_rev ?? 0) + 1;

    const tailOut = recalculateMatchTail(state, {
      fixtureId,
      command: latestCmd,
      existingCommands: priorCmds,
      rev: nextRev,
    });

    const { data: commitRes, error: commitErr } = await admin.rpc(
      'commit_fixture_tail',
      {
        p_career_id: careerId,
        p_fixture_id: fixtureId,
        p_from_minute: latestCmd.minuto,
        p_replay_path: null,
        p_tail_payload: {
          ...tailOut.fixtureRevPayload,
          tailEvents: tailOut.tailEvents.slice(0, 60),
        },
      }
    );
    if (commitErr) {
      throw new Error(`Falha ao commitar revisão da partida: ${commitErr.message}`);
    }

    return jsonResponse({
      ok: true,
      fixtureId,
      fromMinute: latestCmd.minuto,
      rev: commitRes?.rev ?? nextRev,
      seq: commitRes?.seq ?? null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: message }, 500);
  }
});
