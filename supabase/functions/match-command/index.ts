import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, createAdminClient, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { gunzipJson } from '../_shared/gzip.ts';
import {
  decodeAuthoritativeCheckpoint,
  recalculateMatchTail,
  reconcileCareerIntegrity,
  resolveAuthoritativeCommandInstant,
  simulateDeterministicLiveFixture,
} from '../_shared/engine.bundle.js';

const BUCKET = 'career-data';

function mapDbCommandsToEngine(
  rows: Array<{
    id: string;
    minute: number;
    second?: number | null;
    command_seq?: number | null;
    side: 'home' | 'away';
    command_type: string;
    payload_json: Record<string, unknown> | null;
  }>
) {
  return rows.map((row) => ({
    id: row.id,
    minuto: row.minute,
    segundo: typeof row.second === 'number' ? row.second : 0,
    commandSeq: typeof row.command_seq === 'number' ? row.command_seq : undefined,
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
    const commandId = typeof body?.commandId === 'string' ? body.commandId.trim() : '';
    const fromMinute = Math.max(1, Math.floor(Number(body?.fromMinute ?? 1)));
    const fromSecond = Math.max(0, Math.min(59, Math.floor(Number(body?.fromSecond ?? 0))));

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

    const [{ data: cmdRows }, { data: roundStartedRow }, cpData] = await Promise.all([
      admin
        .from('match_commands')
        .select('id, minute, second, command_seq, side, command_type, payload_json, created_at')
        .eq('career_id', careerId)
        .eq('fixture_id', fixtureId)
        .order('minute', { ascending: true })
        .order('second', { ascending: true })
        .order('command_seq', { ascending: true })
        .order('created_at', { ascending: true }),
      admin
        .from('career_events')
        .select('payload')
        .eq('career_id', careerId)
        .eq('kind', 'round_started')
        .order('seq', { ascending: false })
        .limit(1)
        .maybeSingle(),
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

    let targetCmd =
      (commandId ? engineCommands.find((c) => c.id === commandId) : undefined) ??
      engineCommands
        .filter((c) => c.minuto === fromMinute && (c.segundo ?? 0) === fromSecond)
        .at(-1) ??
      engineCommands.filter((c) => c.minuto === fromMinute).at(-1) ??
      engineCommands[engineCommands.length - 1];

    const priorCmds = engineCommands.filter((c) => c !== targetCmd);

    // Authoritative server clock guard: if network delay placed client instant in the past,
    // clamp cleanly forward to the current safe server timeline instant.
    const kickoffAtRaw = Number((roundStartedRow?.payload as Record<string, unknown> | null)?.kickoffAt ?? 0);
    if (Number.isFinite(kickoffAtRaw) && kickoffAtRaw > 0) {
      const priorResult = simulateDeterministicLiveFixture(state, fixtureId, priorCmds);
      if (priorResult && priorResult.events.length > 0) {
        const resolved = resolveAuthoritativeCommandInstant(
          priorResult.events,
          targetCmd.minuto,
          targetCmd.segundo ?? 0,
          Date.now() - kickoffAtRaw
        );
        if (
          resolved.clamped &&
          (resolved.minuto !== targetCmd.minuto || resolved.segundo !== (targetCmd.segundo ?? 0))
        ) {
          targetCmd = {
            ...targetCmd,
            minuto: resolved.minuto,
            segundo: resolved.segundo,
          };
          if (targetCmd.id) {
            await admin
              .from('match_commands')
              .update({ minute: resolved.minuto, second: resolved.segundo })
              .eq('id', targetCmd.id)
              .eq('career_id', careerId);
          }
        }
      }
    }

    const { data: fxRow } = await admin
      .from('fixtures')
      .select('live_rev')
      .eq('career_id', careerId)
      .eq('id', fixtureId)
      .maybeSingle();

    const nextRev = Number(fxRow?.live_rev ?? 0) + 1;

    const tailOut = recalculateMatchTail(state, {
      fixtureId,
      command: targetCmd,
      existingCommands: priorCmds,
      rev: nextRev,
    });

    const { data: commitRes, error: commitErr } = await admin.rpc(
      'commit_fixture_tail',
      {
        p_career_id: careerId,
        p_fixture_id: fixtureId,
        p_from_minute: targetCmd.minuto,
        p_from_second: targetCmd.segundo ?? 0,
        p_replay_path: null,
        p_tail_payload: {
          ...tailOut.fixtureRevPayload,
          tailEvents: tailOut.tailEvents,
        },
      }
    );
    if (commitErr) {
      throw new Error(`Falha ao commitar revisão da partida: ${commitErr.message}`);
    }

    return jsonResponse({
      ok: true,
      fixtureId,
      commandId: targetCmd.id ?? null,
      fromMinute: targetCmd.minuto,
      fromSecond: targetCmd.segundo ?? 0,
      rev: commitRes?.rev ?? nextRev,
      seq: commitRes?.seq ?? null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: message }, 500);
  }
});
