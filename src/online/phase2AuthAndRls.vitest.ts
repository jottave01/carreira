import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  getStoredAuthSession,
  restoreAuthSession,
  signInWithEmailPassword,
} from '../services/authService';
import { resetSupabaseClientForTests } from '../services/supabaseClient';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

describe('Phase 2 — Auth Hardening & Migration 0103 Security Contract', () => {
  const originalEnv = { ...process.env };
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;

  beforeEach(() => {
    resetSupabaseClientForTests();
    const memStorage = createMemoryStorage();
    (globalThis as { localStorage?: unknown }).localStorage = memStorage;
    (globalThis as { window?: unknown }).window = {
      localStorage: memStorage,
    };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetSupabaseClientForTests();
    (globalThis as { window?: unknown }).window = originalWindow;
    (globalThis as { localStorage?: unknown }).localStorage = originalLocalStorage;
  });

  it('blocks fake local sessions when VITE_ONLINE_MODE=true across login, restore, and localStorage tampering', async () => {
    const server = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            error: 'invalid_grant',
            error_description: 'Invalid login credentials',
          })
        );
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    try {
      process.env.VITE_ONLINE_MODE = 'true';
      process.env.VITE_SUPABASE_URL = `http://127.0.0.1:${addr.port}`;
      process.env.VITE_SUPABASE_ANON_KEY = 'test-anon-key';
      resetSupabaseClientForTests();

      // 1. Tampered local session in localStorage must be rejected in online mode
      globalThis.localStorage.setItem(
        'br26_auth_session_v1',
        JSON.stringify({
          userId: 'local_forged',
          email: 'hacker@clube.com',
          nickname: null,
          provider: 'local',
          signedInAt: Date.now(),
        })
      );
      expect(getStoredAuthSession()).toBeNull();

      // 2. Failed online login must return error and never create a local session
      const loginRes = await signInWithEmailPassword('amigo@clube.com', 'errada123');
      expect(loginRes.ok).toBe(false);
      expect(loginRes.session).toBeUndefined();
      expect(getStoredAuthSession()).toBeNull();

      // 3. Restoring session with no Supabase session returns null (never falls back to local)
      const restored = await restoreAuthSession();
      expect(restored).toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('enforces all Phase 2 security invariants in migration 20260103000000_online_authoritative.sql', () => {
    const sqlPath = path.resolve(
      import.meta.dirname,
      '../../supabase/migrations/20260103000000_online_authoritative.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');

    // Direct DML revoked
    expect(sql).toMatch(/revoke insert, update, delete on all tables in schema public from anon, authenticated/i);
    // append_event and legacy write/admin functions revoked from clients
    expect(sql).toMatch(/revoke all on function public\.append_event\(text, text, jsonb\) from public, anon, authenticated/i);
    expect(sql).toMatch(/revoke all on function public\.save_career_state_monotonic/i);
    expect(sql).toMatch(/revoke all on function public\.complete_transfer_atomic/i);
    expect(sql).toMatch(/revoke all on function public\.prune_old_career_data\(\) from public, anon, authenticated/i);
    // Every SECURITY DEFINER function has search_path = public
    const definerBlocks = sql.split(/security definer/gi).slice(1);
    expect(definerBlocks.length).toBeGreaterThanOrEqual(13);
    for (const block of definerBlocks) {
      expect(block.slice(0, 120)).toMatch(/set search_path = public/i);
    }
    // Realtime messages only grants SELECT (no client INSERT broadcast policy)
    expect(sql).toMatch(/on realtime\.messages for select/i);
    expect(sql).not.toMatch(/on realtime\.messages for insert/i);
    // Signup disabled in supabase/config.toml
    const configToml = fs.readFileSync(
      path.resolve(import.meta.dirname, '../../supabase/config.toml'),
      'utf8'
    );
    expect(configToml).toMatch(/enable_signup\s*=\s*false/);
  });
});
