import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { createApiApp, JWT_SECRET, type ActivePresence } from './server/app.ts';
import { dbGet, ensureDatabaseReady } from './server/db.ts';

const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

interface ClientSocketMeta extends ActivePresence {}

const socketMeta = new Map<WebSocket, ClientSocketMeta>();

function getOnlineClientsList(): ActivePresence[] {
  const list: ActivePresence[] = [];
  for (const meta of socketMeta.values()) {
    if (meta.role !== 'admin') {
      list.push({ ...meta });
    }
  }
  return list;
}

function broadcastToAdmins(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  for (const [ws, meta] of socketMeta.entries()) {
    if (meta.role === 'admin' && ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function broadcastToThread(threadId: string, payload: unknown): void {
  const serialized = JSON.stringify(payload);
  for (const [ws, meta] of socketMeta.entries()) {
    if ((meta.threadId === threadId || meta.role === 'admin') && ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

async function startServer() {
  await ensureDatabaseReady();

  const app = createApiApp({
    broadcastToAdmins,
    broadcastToThread,
    getOnlineClientsList,
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    const connectionId = crypto.randomUUID();
    const now = new Date().toISOString();
    socketMeta.set(ws, {
      connectionId,
      visitorId: connectionId,
      threadId: `visitor-${connectionId}`,
      displayName: 'Visiteur',
      email: '',
      role: 'visitor',
      currentPage: 'Boutique',
      connectedAt: now,
      lastActivity: now,
    });

    ws.on('message', async (rawData) => {
      try {
        const msg = JSON.parse(String(rawData));
        const meta = socketMeta.get(ws);
        if (!meta) return;
        meta.lastActivity = new Date().toISOString();

        if (msg.type === 'hello') {
          const visitorId =
            typeof msg.visitorId === 'string' && msg.visitorId.trim()
              ? msg.visitorId.trim().slice(0, 80)
              : meta.visitorId;
          const currentPage =
            typeof msg.currentPage === 'string' ? msg.currentPage.slice(0, 80) : 'Boutique';
          let resolvedRole: 'admin' | 'client' | 'visitor' = 'visitor';
          let resolvedName =
            typeof msg.displayName === 'string' && msg.displayName.trim()
              ? msg.displayName.trim().slice(0, 60)
              : `Visiteur #${visitorId.slice(0, 4).toUpperCase()}`;
          let resolvedEmail = '';
          let threadId = `visitor-${visitorId}`;

          if (typeof msg.token === 'string' && msg.token) {
            try {
              const decoded = jwt.verify(msg.token, JWT_SECRET, {
                algorithms: ['HS256'],
              }) as jwt.JwtPayload;
              const userRow = await dbGet<{
                id: number;
                name: string;
                email: string;
                role: 'admin' | 'client';
              }>('SELECT id, name, email, role FROM users WHERE id = ?', [Number(decoded.sub)]);
              if (userRow) {
                resolvedRole = userRow.role;
                resolvedName = userRow.name;
                resolvedEmail = userRow.email;
                threadId = userRow.role === 'admin' ? 'admin' : `user-${userRow.id}`;
              }
            } catch {
              // ignore invalid token
            }
          }

          meta.visitorId = visitorId;
          meta.role = resolvedRole;
          meta.displayName = resolvedName;
          meta.email = resolvedEmail;
          meta.threadId = threadId;
          meta.currentPage = currentPage;

          broadcastToAdmins({
            type: 'presence:update',
            activeClients: getOnlineClientsList(),
          });

          if (resolvedRole === 'admin' && ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'presence:update',
                activeClients: getOnlineClientsList(),
              })
            );
          }
        } else if (msg.type === 'page:change') {
          if (typeof msg.currentPage === 'string') {
            meta.currentPage = msg.currentPage.slice(0, 80);
            broadcastToAdmins({
              type: 'presence:update',
              activeClients: getOnlineClientsList(),
            });
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on('close', () => {
      socketMeta.delete(ws);
      broadcastToAdmins({
        type: 'presence:update',
        activeClients: getOnlineClientsList(),
      });
    });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TezoBoutique server listening on http://localhost:${PORT}`);
  });
}

startServer();
