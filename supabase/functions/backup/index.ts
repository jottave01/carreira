import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, createAdminClient, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { gunzipJson, gzipJson } from '../_shared/gzip.ts';

const BUCKET = 'career-data';
const MAX_KEPT_BACKUPS = 4;

async function backupSingleCareer(
  admin: ReturnType<typeof createAdminClient>,
  careerId: string,
  checkpointPath: string | null,
  fallbackSnapshot: unknown
) {
  let payload: unknown = fallbackSnapshot;
  if (checkpointPath) {
    const { data: blob, error } = await admin.storage
      .from(BUCKET)
      .download(checkpointPath);
    if (!error && blob) {
      payload = await gunzipJson(await blob.arrayBuffer());
    }
  }
  if (!payload) return { careerId, skipped: true };

  const gz = await gzipJson({
    exportedAt: new Date().toISOString(),
    careerId,
    sourceCheckpoint: checkpointPath,
    checkpoint: payload,
  });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `backups/${careerId}/${stamp}.json.gz`;
  const { error: upErr } = await admin.storage
    .from(BUCKET)
    .upload(backupPath, gz, {
      contentType: 'application/gzip',
      upsert: true,
    });
  if (upErr) {
    throw new Error(`Erro no upload de backup (${careerId}): ${upErr.message}`);
  }

  // Enforce retention: keep at most 4 weekly backups per career
  const prefix = `backups/${careerId}`;
  const { data: existing } = await admin.storage.from(BUCKET).list(prefix, {
    limit: 30,
    sortBy: { column: 'created_at', order: 'desc' },
  });
  if (Array.isArray(existing) && existing.length > MAX_KEPT_BACKUPS) {
    const obsolete = existing
      .slice(MAX_KEPT_BACKUPS)
      .map((f) => `${prefix}/${f.name}`)
      .filter((p) => p !== backupPath);
    if (obsolete.length > 0) {
      await admin.storage.from(BUCKET).remove(obsolete);
    }
  }

  return { careerId, backupPath, bytesGz: gz.byteLength };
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
    const careerId = typeof body?.careerId === 'string' ? body.careerId.trim() : '';

    if (careerId) {
      const auth = await verifyCaller(req, admin, careerId, {
        allowCron: true,
        requireAdmin: true,
      });
      if (!auth.ok) return auth.res;

      const { data: row, error } = await admin
        .from('careers')
        .select('id, checkpoint_path, state_snapshot_json')
        .eq('id', careerId)
        .maybeSingle();
      if (error || !row) {
        return jsonResponse({ error: 'Carreira não encontrada.' }, 404);
      }
      const res = await backupSingleCareer(
        admin,
        row.id,
        row.checkpoint_path,
        row.state_snapshot_json
      );
      return jsonResponse({ ok: true, results: [res] });
    }

    // Batch weekly cron mode (cron secret required)
    const auth = await verifyCaller(req, admin, undefined, { allowCron: true });
    if (!auth.ok) return auth.res;
    if (!auth.ctx.isCron) {
      return jsonResponse(
        { error: 'Backup em lote permitido apenas para rotina agendada.' },
        403
      );
    }

    const { data: rows } = await admin
      .from('careers')
      .select('id, checkpoint_path, state_snapshot_json')
      .eq('phase', 'active');

    const results = [];
    for (const row of rows ?? []) {
      results.push(
        await backupSingleCareer(
          admin,
          row.id,
          row.checkpoint_path,
          row.state_snapshot_json
        )
      );
    }
    return jsonResponse({ ok: true, results });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: message }, 500);
  }
});
