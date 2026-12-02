import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createClient as createSupabaseClient, SupabaseClient } from '@supabase/supabase-js';
import {
  MultiplayerRoomStore,
  isValidEntityId,
  sanitizeTacticsPatch,
} from './server/roomStore';
import type { CareerState } from './src/types/domain';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Optional server-side Supabase admin mirror (keeps SUPABASE_SERVICE_ROLE_KEY strictly on server)
function createServerSupabaseClient(): SupabaseClient | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey || !/^https?:\/\//i.test(url)) return null;
  return createSupabaseClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const supabaseAdmin = createServerSupabaseClient();
const store = new MultiplayerRoomStore();

const ALLOWED_WS_TYPES = new Set([
  'chat_message',
  'club_claimed',
  'auction_bid',
  'clock_sync',
  'match_command',
  'presence_ping',
  'tactics_updated',
]);

interface RoomSocket extends WebSocket {
  careerId?: string;
  userId?: string;
}

const roomClients = new Map<string, Set<RoomSocket>>();

function broadcastToRoom(careerId: string, envelope: Record<string, unknown>, excludeUserId?: string) {
  const sockets = roomClients.get(careerId);
  if (!sockets || sockets.size === 0) return;
  const serialized = JSON.stringify(envelope);
  for (const sock of sockets) {
    if (sock.readyState !== WebSocket.OPEN) continue;
    if (excludeUserId && sock.userId === excludeUserId) continue;
    try {
      sock.send(serialized);
    } catch {
      // ignore broken socket write
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.text({ type: 'text/plain', limit: '10mb' }));

  const persistCareerToSupabaseMirror = (careerId: string, saved: CareerState) => {
    if (!supabaseAdmin) return;
    const nowIso = new Date(saved.lastSavedAt || Date.now()).toISOString();
    const compact = store.getRoomEnvelope(careerId) ?? saved;

    Promise.resolve(
      supabaseAdmin.from('careers').upsert(
        {
          id: careerId,
          name: saved.config.nome,
          phase: saved.phase,
          current_season: saved.temporadaAtual,
          current_round: saved.rodadaAtual,
          state_revision: saved.stateRevision ?? 1,
          config_json: saved.config,
          state_snapshot_json: compact,
          clock_now_ms: saved.clockNowMs,
          clock_paused: saved.clockPaused,
          clock_speed: saved.clockSpeedMultiplier,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      )
    ).catch(() => {});

    if (saved.transfers.length > 0) {
      const transferRows = saved.transfers.slice(0, 50).map((t) => ({
        career_id: careerId,
        id: t.id,
        player_id: t.playerId,
        player_name: t.playerName,
        player_overall: t.playerOverall,
        position: t.posicao,
        origin_club_id: t.origemClubId ?? null,
        origin_club_name: t.origemNome,
        destination_club_id: t.destinoClubId,
        destination_club_name: t.destinoNome,
        fee_brl: t.valor,
        salary_brl: t.salarioMensal,
        season: t.temporada,
        round: t.rodada,
        transferred_at: new Date(t.timestamp || Date.now()).toISOString(),
      }));
      Promise.resolve(
        supabaseAdmin
          .from('club_transfers')
          .upsert(transferRows, { onConflict: 'career_id,id' })
      ).catch(() => {});
    }
  };

  // Health & backend mode diagnostics
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: supabaseAdmin ? 'supabase-mirror+ws' : 'express-ws',
      supabaseServerReady: Boolean(supabaseAdmin),
      serverTimeMs: Date.now(),
    });
  });

  // List active multiplayer rooms
  app.get('/api/careers', (_req, res) => {
    res.json({ careers: store.listRooms(), serverTimeMs: Date.now() });
  });

  // Fetch authoritative career state (compact dehydrated envelope)
  app.get('/api/careers/:careerId', async (req, res) => {
    const { careerId } = req.params;
    if (!isValidEntityId(careerId)) {
      res.status(400).json({ error: 'Identificador de carreira inválido.' });
      return;
    }

    let envelope = store.getRoomEnvelope(careerId);
    if (!envelope && supabaseAdmin) {
      const { data } = await supabaseAdmin
        .from('careers')
        .select('state_snapshot_json')
        .eq('id', careerId)
        .maybeSingle();
      if (data?.state_snapshot_json) {
        store.upsertRoom(data.state_snapshot_json as CareerState);
        envelope = store.getRoomEnvelope(careerId);
      }
    }

    if (!envelope) {
      res.json({ found: false, state: null, serverTimeMs: Date.now() });
      return;
    }
    res.json({ found: true, state: envelope, serverTimeMs: Date.now() });
  });

  // Upsert authoritative career state (monotonic anti-rollback protected)
  app.put('/api/careers/:careerId', async (req, res) => {
    const { careerId } = req.params;
    if (!isValidEntityId(careerId)) {
      res.status(400).json({ error: 'Identificador de carreira inválido.' });
      return;
    }

    const body = req.body as { state?: CareerState };
    const incoming = body?.state;
    if (!incoming || !incoming.config || incoming.config.id !== careerId || !Array.isArray(incoming.clubs)) {
      res.status(400).json({ error: 'Estado de carreira inválido.' });
      return;
    }

    const saved = store.upsertRoom(incoming);
    persistCareerToSupabaseMirror(careerId, saved);

    res.json({
      ok: true,
      updatedAt: saved.lastSavedAt,
      revision: saved.stateRevision ?? 1,
      rodadaAtual: saved.rodadaAtual,
      serverTimeMs: Date.now(),
    });
  });

  // Reliable unload/pagehide beacon flush so closing or refreshing NEVER loses rounds or signings
  app.post('/api/careers/:careerId/beacon', (req, res) => {
    const { careerId } = req.params;
    if (!isValidEntityId(careerId)) {
      res.status(400).json({ error: 'Identificador de carreira inválido.' });
      return;
    }

    let parsedBody: { state?: CareerState } | null = null;
    if (typeof req.body === 'string') {
      try {
        parsedBody = JSON.parse(req.body) as { state?: CareerState };
      } catch {
        res.status(400).json({ error: 'Payload beacon inválido.' });
        return;
      }
    } else if (req.body && typeof req.body === 'object') {
      parsedBody = req.body as { state?: CareerState };
    }

    const incoming = parsedBody?.state;
    if (!incoming || !incoming.config || incoming.config.id !== careerId || !Array.isArray(incoming.clubs)) {
      res.status(400).json({ error: 'Estado de carreira inválido.' });
      return;
    }

    const saved = store.upsertRoom(incoming);
    persistCareerToSupabaseMirror(careerId, saved);
    res.status(204).end();
  });

  // Delete multiplayer career room
  app.delete('/api/careers/:careerId', async (req, res) => {
    const { careerId } = req.params;
    if (!isValidEntityId(careerId)) {
      res.status(400).json({ error: 'Identificador de carreira inválido.' });
      return;
    }
    store.deleteRoom(careerId);
    if (supabaseAdmin) {
      try {
        await supabaseAdmin.from('careers').delete().eq('id', careerId);
      } catch {
        // ignore offline supabase mirror error
      }
    }
    res.json({ ok: true });
  });

  // Fetch exact latest synced tactics for any club (used by Análise do Adversário)
  app.get('/api/careers/:careerId/clubs/:clubId/tactics', async (req, res) => {
    const { careerId, clubId } = req.params;
    if (!isValidEntityId(careerId) || !isValidEntityId(clubId)) {
      res.status(400).json({ error: 'Parâmetros inválidos.' });
      return;
    }

    let record = store.getClubTactics(careerId, clubId);
    if (!record && supabaseAdmin) {
      const { data } = await supabaseAdmin
        .from('clubs')
        .select('id, career_id, tactics_json, owner_user_id, owner_name, tactics_updated_at')
        .eq('career_id', careerId)
        .eq('id', clubId)
        .maybeSingle();
      if (data?.tactics_json) {
        const updatedAt = data.tactics_updated_at ? Date.parse(data.tactics_updated_at) : Date.now();
        record = {
          careerId,
          clubId,
          tatica: data.tactics_json,
          ownerId: data.owner_user_id ?? null,
          ownerName: data.owner_name ?? null,
          updatedAt,
        };
      }
    }

    if (!record) {
      res.json({ found: false, record: null, serverTimeMs: Date.now() });
      return;
    }
    res.json({ found: true, record, serverTimeMs: Date.now() });
  });

  // Update club tactics atomically & broadcast to all connected room clients immediately
  app.patch('/api/careers/:careerId/clubs/:clubId/tactics', async (req, res) => {
    const { careerId, clubId } = req.params;
    if (!isValidEntityId(careerId) || !isValidEntityId(clubId)) {
      res.status(400).json({ error: 'Parâmetros inválidos.' });
      return;
    }

    const sanitized = sanitizeTacticsPatch(req.body?.tatica ?? req.body);
    if (!sanitized.ok) {
      res.status(400).json({ error: sanitized.error });
      return;
    }

    const actorUserId =
      typeof req.headers['x-user-id'] === 'string'
        ? req.headers['x-user-id'].slice(0, 80)
        : typeof req.body?.actorUserId === 'string'
          ? req.body.actorUserId.slice(0, 80)
          : undefined;

    const result = store.updateClubTactics(careerId, clubId, sanitized.patch, actorUserId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    if (supabaseAdmin) {
      Promise.resolve(
        supabaseAdmin
          .from('clubs')
          .update({
            tactics_json: result.record.tatica,
            tactics_updated_at: new Date(result.record.updatedAt).toISOString(),
            tactics_updated_by: result.record.tatica.updatedBy ?? null,
            updated_at: new Date(result.record.updatedAt).toISOString(),
          })
          .eq('career_id', careerId)
          .eq('id', clubId)
      ).catch(() => {});
    }

    broadcastToRoom(
      careerId,
      {
        channel: careerId,
        type: 'tactics_updated',
        senderId: actorUserId ?? 'server',
        serverTimestamp: result.record.updatedAt,
        payload: {
          clubId,
          tatica: result.record.tatica,
          updatedAt: result.record.updatedAt,
        },
      },
      actorUserId
    );

    res.json({ ok: true, record: result.record, serverTimeMs: Date.now() });
  });

  const server = http.createServer(app);

  // Authoritative Multiplayer WebSocket Server on /ws (same port 3000)
  // Uses `noServer: true` so non-/ws upgrade requests (e.g. Vite HMR) are never destroyed.
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 256 * 1024,
  });

  server.on('upgrade', (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (reqUrl.pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      // ignore malformed upgrade URLs
    }
  });

  wss.on('connection', (ws: RoomSocket, req) => {
    try {
      const reqUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
      const careerId = reqUrl.searchParams.get('careerId') || '';
      const userId = (reqUrl.searchParams.get('userId') || 'anon').slice(0, 80);

      if (!isValidEntityId(careerId)) {
        ws.close(1008, 'Invalid careerId');
        return;
      }

      ws.careerId = careerId;
      ws.userId = userId;

      if (!roomClients.has(careerId)) {
        roomClients.set(careerId, new Set());
      }
      roomClients.get(careerId)!.add(ws);

      // Send authoritative server clock sync on connect
      ws.send(
        JSON.stringify({
          channel: careerId,
          type: 'clock_sync',
          senderId: 'server',
          serverTimestamp: Date.now(),
          payload: { serverTimeMs: Date.now() },
        })
      );

      ws.on('message', (raw) => {
        try {
          const parsed = JSON.parse(raw.toString()) as {
            type?: string;
            payload?: Record<string, unknown>;
          };
          if (!parsed || typeof parsed.type !== 'string' || !ALLOWED_WS_TYPES.has(parsed.type)) {
            return;
          }

          // If a client sends tactics_updated over WS, persist it into authoritative roomStore too
          if (parsed.type === 'tactics_updated' && parsed.payload) {
            const clubId = parsed.payload.clubId;
            const check = sanitizeTacticsPatch(parsed.payload.tatica);
            if (isValidEntityId(clubId) && check.ok) {
              store.updateClubTactics(careerId, clubId, check.patch, userId);
            }
          }

          broadcastToRoom(
            careerId,
            {
              channel: careerId,
              type: parsed.type,
              senderId: userId,
              serverTimestamp: Date.now(),
              payload: parsed.payload ?? {},
            },
            userId
          );
        } catch {
          // ignore malformed frames
        }
      });

      ws.on('close', () => {
        const set = roomClients.get(careerId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) roomClients.delete(careerId);
        }
      });
    } catch {
      ws.close();
    }
  });

  // Mount Vite middleware in development, or serve built dist/ in production
  if (!IS_PROD) {
    if (process.env.ENABLE_HMR !== 'true') {
      process.env.DISABLE_HMR = 'true';
    }
    const enableHmr = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: enableHmr ? { server, path: '/__vite_hmr' } : false,
        ws: enableHmr ? undefined : false,
      },
      appType: 'spa',
    });

    // When HMR is disabled (e.g. AI Studio preview / Cloud Run proxy), Vite 8 still serves
    // /@vite/client with a fallback WebSocket to port 24678 which fails with "WebSocket closed
    // without opened.". Provide a clean WebSocket-free /@vite/client implementing the 5 exports.
    if (!enableHmr) {
      const noWsViteClient = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + hash;
}
export class ErrorOverlay extends HTMLElement {}
`;
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(noWsViteClient);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Brasileirao2026] Server running on http://0.0.0.0:${PORT} (${supabaseAdmin ? 'Supabase+WS' : 'Express+WS'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
