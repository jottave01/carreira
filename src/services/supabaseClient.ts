import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { createMeteredFetch } from '../online/usageMeter';

type ClientEnvKey =
  | 'VITE_ONLINE_MODE'
  | 'VITE_SUPABASE_URL'
  | 'VITE_SUPABASE_ANON_KEY'
  | 'VITE_SUPABASE_PUBLISHABLE_KEY';

let cachedClient: SupabaseClient | null = null;
let checkedEnv = false;

function readClientEnv(key: ClientEnvKey): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    const fromMeta = (metaEnv?.[key] ?? '').trim();
    if (fromMeta) return fromMeta;
  } catch {
    // ignore import.meta access errors outside Vite
  }
  try {
    const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } })
      .process?.env;
    return (procEnv?.[key] ?? '').trim();
  } catch {
    return '';
  }
}

export function isSupabaseConfigured(): boolean {
  const url = readClientEnv('VITE_SUPABASE_URL');
  const anonKey =
    readClientEnv('VITE_SUPABASE_ANON_KEY') || readClientEnv('VITE_SUPABASE_PUBLISHABLE_KEY');
  return Boolean(url && anonKey && /^https?:\/\//i.test(url));
}

export function isOnlineMode(): boolean {
  const flag = readClientEnv('VITE_ONLINE_MODE').toLowerCase();
  return (flag === 'true' || flag === '1') && isSupabaseConfigured();
}

export function resetSupabaseClientForTests(): void {
  cachedClient = null;
  checkedEnv = false;
}

/**
 * Returns a typed singleton Supabase client when VITE_SUPABASE_URL and
 * VITE_SUPABASE_ANON_KEY (or VITE_SUPABASE_PUBLISHABLE_KEY) are configured;
 * otherwise returns null safely.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (checkedEnv) return cachedClient;
  checkedEnv = true;
  if (!isSupabaseConfigured()) return null;

  const url = readClientEnv('VITE_SUPABASE_URL');
  const anonKey =
    readClientEnv('VITE_SUPABASE_ANON_KEY') || readClientEnv('VITE_SUPABASE_PUBLISHABLE_KEY');
  cachedClient = createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
    },
    global: {
      fetch: createMeteredFetch(),
    },
    realtime: {
      params: {
        eventsPerSecond: 2,
      },
    },
  });
  return cachedClient;
}
