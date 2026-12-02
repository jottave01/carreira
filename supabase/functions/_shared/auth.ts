import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function jsonResponse(
  body: unknown,
  status = 200
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

export function createAdminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    throw new Error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function timingSafeEquals(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export interface CallerContext {
  isCron: boolean;
  userId: string | null;
  isAdmin: boolean;
}

export async function verifyCaller(
  req: Request,
  admin: SupabaseClient,
  careerId?: string,
  opts: { allowCron?: boolean; requireAdmin?: boolean } = {}
): Promise<{ ok: true; ctx: CallerContext } | { ok: false; res: Response }> {
  const allowCron = opts.allowCron !== false;
  const cronHeader = req.headers.get('x-cron-secret') ?? '';
  const expectedCronSecret = Deno.env.get('CRON_SHARED_SECRET') ?? '';

  if (
    allowCron &&
    expectedCronSecret.length > 0 &&
    timingSafeEquals(cronHeader, expectedCronSecret)
  ) {
    return { ok: true, ctx: { isCron: true, userId: null, isAdmin: true } };
  }

  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return {
      ok: false,
      res: jsonResponse({ error: 'Token de autenticação ausente.' }, 401),
    };
  }
  const jwt = authHeader.slice(7).trim();
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  if (userErr || !userData?.user) {
    return {
      ok: false,
      res: jsonResponse({ error: 'Sessão inválida ou expirada.' }, 401),
    };
  }

  const userId = userData.user.id;
  if (!careerId) {
    return { ok: true, ctx: { isCron: false, userId, isAdmin: false } };
  }

  const { data: participant, error: partErr } = await admin
    .from('career_participants')
    .select('is_admin')
    .eq('career_id', careerId)
    .eq('user_id', userId)
    .maybeSingle();

  if (partErr || !participant) {
    return {
      ok: false,
      res: jsonResponse({ error: 'Acesso negado a esta carreira.' }, 403),
    };
  }

  if (opts.requireAdmin && !participant.is_admin) {
    return {
      ok: false,
      res: jsonResponse(
        { error: 'Apenas o administrador da carreira pode executar esta ação.' },
        403
      ),
    };
  }

  return {
    ok: true,
    ctx: {
      isCron: false,
      userId,
      isAdmin: Boolean(participant.is_admin),
    },
  };
}
