import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { createMeteredFetch } from '../online/usageMeter';

type ClientEnvKey =
  | 'VITE_ONLINE_MODE'
  | 'VITE_SUPABASE_URL'
  | 'VITE_SUPABASE_ANON_KEY'
  | 'VITE_SUPABASE_PUBLISHABLE_KEY';

let cachedClient: SupabaseClient | null = null;
let checkedEnv = false;

function readStaticMetaEnv(key: ClientEnvKey): string {
  try {
    switch (key) {
      case 'VITE_ONLINE_MODE':
        return String(import.meta.env?.VITE_ONLINE_MODE ?? '').trim();
      case 'VITE_SUPABASE_URL':
        return String(import.meta.env?.VITE_SUPABASE_URL ?? '').trim();
      case 'VITE_SUPABASE_ANON_KEY':
        return String(import.meta.env?.VITE_SUPABASE_ANON_KEY ?? '').trim();
      case 'VITE_SUPABASE_PUBLISHABLE_KEY':
        return String(import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
    }
  } catch {
    return '';
  }
}

function sanitizeEnvValue(key: ClientEnvKey, raw: string): string {
  let val = raw.trim();
  if (val.toLowerCase().startsWith(`${key.toLowerCase()}=`)) {
    val = val.slice(key.length + 1).trim();
  }
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

function readClientEnv(key: ClientEnvKey): string {
  const fromMeta = readStaticMetaEnv(key);
  if (fromMeta) return sanitizeEnvValue(key, fromMeta);
  try {
    const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } })
      .process?.env;
    return sanitizeEnvValue(key, procEnv?.[key] ?? '');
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
  if (flag === 'true' || flag === '1' || flag === 'yes' || flag === 'on') {
    return isSupabaseConfigured();
  }
  if (flag === 'false' || flag === '0') {
    return false;
  }
  try {
    if (import.meta.env?.PROD === true && isSupabaseConfigured()) {
      return true;
    }
  } catch {
    // ignore outside Vite
  }
  return false;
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
