import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { db, initDatabase, hasAnyAdmin } from './server/db.ts';

initDatabase();

const PORT = 3000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const isProd = process.env.NODE_ENV === 'production';

interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'client';
}

interface AuthedRequest extends Request {
  user?: AuthUser;
}

interface ActivePresence {
  connectionId: string;
  visitorId: string;
  threadId: string;
  displayName: string;
  email: string;
  role: 'admin' | 'client' | 'visitor';
  currentPage: string;
  connectedAt: string;
  lastActivity: string;
}

interface ClientSocketMeta {
  connectionId: string;
  visitorId: string;
  threadId: string;
  displayName: string;
  email: string;
  role: 'admin' | 'client' | 'visitor';
  currentPage: string;
  connectedAt: string;
  lastActivity: string;
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Security headers suitable for iframe preview & modern browsers
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Ensure uploads directory exists
const uploadsDir = path.resolve(process.cwd(), 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use('/uploads', express.static(uploadsDir));

// Multer configuration with strict MIME & size validation
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const extMap: Record<string, string> = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
    };
    const ext = extMap[file.mimetype] || '.jpg';
    const randomName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
    const resolved = path.resolve(uploadsDir, randomName);
    if (!resolved.startsWith(uploadsDir + path.sep)) {
      cb(new Error('Chemin de fichier invalide'), '');
      return;
    }
    cb(null, randomName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Format accepté : JPG, PNG ou WEBP uniquement'));
    }
  },
});

// Simple sliding-window rate limiter for auth endpoints
const authAttempts = new Map<string, number[]>();
function checkAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  const windowMs = 60_000;
  const recent = (authAttempts.get(ip) || []).filter((t) => now - t < windowMs);
  if (recent.length >= 25) {
    authAttempts.set(ip, recent);
    return false;
  }
  recent.push(now);
  authAttempts.set(ip, recent);
  return true;
}

function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('/src/assets/') || trimmed.startsWith('/uploads/')) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function signUserToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: String(user.id),
      email: user.email,
      name: user.name,
      role: user.role,
    },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '12h' }
  );
}

function authenticateToken(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentification requise' });
    return;
  }
  const token = header.slice(7).trim();
  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    const userId = Number(decoded.sub);
    if (!userId) {
      res.status(401).json({ error: 'Jeton invalide' });
      return;
    }
    const row = db
      .prepare('SELECT id, name, email, role FROM users WHERE id = ?')
      .get(userId) as AuthUser | undefined;
    if (!row) {
      res.status(401).json({ error: 'Compte introuvable' });
      return;
    }
    req.user = row;
    next();
  } catch {
    res.status(401).json({ error: 'Session expirée ou invalide' });
  }
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  authenticateToken(req, res, () => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Accès réservé à l’administration' });
      return;
    }
    next();
  });
}

function optionalAuth(req: AuthedRequest): AuthUser | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  try {
    const decoded = jwt.verify(header.slice(7).trim(), JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    const userId = Number(decoded.sub);
    if (!userId) return null;
    const row = db
      .prepare('SELECT id, name, email, role FROM users WHERE id = ?')
      .get(userId) as AuthUser | undefined;
    return row || null;
  } catch {
    return null;
  }
}

// WebSocket hub state
const socketMeta = new Map<WebSocket, ClientSocketMeta>();

function getOnlineClientsList(): ActivePresence[] {
  const list: ActivePresence[] = [];
  for (const meta of socketMeta.values()) {
    if (meta.role !== 'admin') {
      list.push({
        connectionId: meta.connectionId,
        visitorId: meta.visitorId,
        threadId: meta.threadId,
        displayName: meta.displayName,
        email: meta.email,
        role: meta.role,
        currentPage: meta.currentPage,
        connectedAt: meta.connectedAt,
        lastActivity: meta.lastActivity,
      });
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

function getAnalyticsSnapshot() {
  const summaryRow = db
    .prepare(`
      SELECT
        SUM(CASE WHEN date(visited_at) = date('now') THEN 1 ELSE 0 END) AS today,
        SUM(CASE WHEN visited_at >= datetime('now', '-6 days', 'start of day') THEN 1 ELSE 0 END) AS thisWeek,
        SUM(CASE WHEN strftime('%Y-%m', visited_at) = strftime('%Y-%m', 'now') THEN 1 ELSE 0 END) AS thisMonth,
        SUM(CASE WHEN strftime('%Y', visited_at) = strftime('%Y', 'now') THEN 1 ELSE 0 END) AS thisYear,
        COUNT(*) AS total
      FROM visitor_logs
    `)
    .get() as {
      today: number | null;
      thisWeek: number | null;
      thisMonth: number | null;
      thisYear: number | null;
      total: number | null;
    };

  const daily = db
    .prepare(`
      SELECT
        date(visited_at) AS label,
        COUNT(*) AS visits,
        COUNT(DISTINCT visitor_id) AS uniqueVisitors
      FROM visitor_logs
      WHERE visited_at >= datetime('now', '-13 days', 'start of day')
      GROUP BY date(visited_at)
      ORDER BY label ASC
    `)
    .all();

  const weekly = db
    .prepare(`
      SELECT
        strftime('%Y-S%W', visited_at) AS label,
        COUNT(*) AS visits,
        COUNT(DISTINCT visitor_id) AS uniqueVisitors
      FROM visitor_logs
      WHERE visited_at >= datetime('now', '-56 days')
      GROUP BY strftime('%Y-%W', visited_at)
      ORDER BY label ASC
    `)
    .all();

  const monthly = db
    .prepare(`
      SELECT
        strftime('%Y-%m', visited_at) AS label,
        COUNT(*) AS visits,
        COUNT(DISTINCT visitor_id) AS uniqueVisitors
      FROM visitor_logs
      WHERE visited_at >= datetime('now', '-11 months', 'start of month')
      GROUP BY strftime('%Y-%m', visited_at)
      ORDER BY label ASC
    `)
    .all();

  const yearly = db
    .prepare(`
      SELECT
        strftime('%Y', visited_at) AS label,
        COUNT(*) AS visits,
        COUNT(DISTINCT visitor_id) AS uniqueVisitors
      FROM visitor_logs
      GROUP BY strftime('%Y', visited_at)
      ORDER BY label ASC
    `)
    .all();

  return {
    summary: {
      today: summaryRow?.today ?? 0,
      thisWeek: summaryRow?.thisWeek ?? 0,
      thisMonth: summaryRow?.thisMonth ?? 0,
      thisYear: summaryRow?.thisYear ?? 0,
      total: summaryRow?.total ?? 0,
    },
    daily,
    weekly,
    monthly,
    yearly,
  };
}

// ==========================================
// AUTHENTICATION ROUTES (UNIFIED CLIENT & ADMIN)
// ==========================================

app.get('/api/auth/setup-status', (_req: Request, res: Response) => {
  const envConfigured = Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD);
  const adminExists = hasAnyAdmin();
  res.json({
    needsAdminClaim: !adminExists && !envConfigured,
  });
});

app.post('/api/auth/claim-admin', (req: Request, res: Response) => {
  if (!checkAuthRateLimit(req.ip || 'unknown')) {
    res.status(429).json({ error: 'Trop de tentatives. Patientez une minute.' });
    return;
  }
  if (hasAnyAdmin() || (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD)) {
    res.status(403).json({ error: 'Le compte administrateur est déjà configuré.' });
    return;
  }

  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : 'Administratrice TezoBoutique';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Adresse e-mail valide requise.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
    return;
  }

  const passwordHash = bcrypt.hashSync(password, 12);
  try {
    db.exec('BEGIN IMMEDIATE');
    if (hasAnyAdmin()) {
      db.exec('ROLLBACK');
      res.status(403).json({ error: 'Le compte administrateur existe déjà.' });
      return;
    }
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
    let userId: number;
    if (existing) {
      db.prepare('UPDATE users SET name = ?, password_hash = ?, role = ? WHERE id = ?').run(
        name,
        passwordHash,
        'admin',
        existing.id
      );
      userId = existing.id;
    } else {
      const info = db
        .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
        .run(name, email, passwordHash, 'admin');
      userId = Number(info.lastInsertRowid);
    }
    db.exec('COMMIT');

    const user: AuthUser = { id: userId, name, email, role: 'admin' };
    const token = signUserToken(user);
    res.status(201).json({ token, user });
  } catch {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: 'Erreur lors de la création du compte administrateur.' });
  }
});

app.post('/api/auth/register', (req: Request, res: Response) => {
  if (!checkAuthRateLimit(req.ip || 'unknown')) {
    res.status(429).json({ error: 'Trop de tentatives. Patientez une minute.' });
    return;
  }
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Veuillez indiquer votre nom complet.' });
    return;
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Adresse e-mail invalide.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Le mot de passe doit contenir au moins 6 caractères.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
    return;
  }

  const passwordHash = bcrypt.hashSync(password, 12);
  const info = db
    .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(name, email, passwordHash, 'client');

  const user: AuthUser = {
    id: Number(info.lastInsertRowid),
    name,
    email,
    role: 'client',
  };
  const token = signUserToken(user);
  res.status(201).json({ token, user });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  if (!checkAuthRateLimit(req.ip || 'unknown')) {
    res.status(429).json({ error: 'Trop de tentatives. Patientez une minute.' });
    return;
  }
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'E-mail et mot de passe requis.' });
    return;
  }

  const userRow = db
    .prepare('SELECT id, name, email, password_hash, role FROM users WHERE email = ?')
    .get(email) as (AuthUser & { password_hash: string }) | undefined;

  if (!userRow || !bcrypt.compareSync(password, userRow.password_hash)) {
    res.status(401).json({ error: 'Identifiants incorrects.' });
    return;
  }

  const user: AuthUser = {
    id: userRow.id,
    name: userRow.name,
    email: userRow.email,
    role: userRow.role,
  };
  const token = signUserToken(user);
  res.json({ token, user });
});

app.get('/api/auth/me', authenticateToken, (req: AuthedRequest, res: Response) => {
  res.json({ user: req.user });
});

// ==========================================
// CATALOG & COMMENTS ROUTES
// ==========================================

app.get('/api/products', (req: Request, res: Response) => {
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  let sql = `
    SELECT p.*,
      (SELECT COUNT(*) FROM product_comments c WHERE c.product_id = p.id) AS comments_count
    FROM products p
    WHERE 1=1
  `;
  const params: (string | number)[] = [];

  if (category && category !== 'Tout') {
    sql += ' AND p.category = ?';
    params.push(category);
  }
  if (search) {
    sql += ' AND (p.name LIKE ? OR p.description LIKE ? OR p.category LIKE ?)';
    const pattern = `%${search}%`;
    params.push(pattern, pattern, pattern);
  }
  sql += ' ORDER BY p.featured DESC, p.id DESC';

  const products = db.prepare(sql).all(...params);
  const categoriesRows = db
    .prepare('SELECT DISTINCT category FROM products ORDER BY category ASC')
    .all() as { category: string }[];

  res.json({
    products,
    categories: categoriesRows.map((r) => r.category),
  });
});

app.get('/api/products/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant invalide' });
    return;
  }
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!product) {
    res.status(404).json({ error: 'Article introuvable' });
    return;
  }
  const comments = db
    .prepare('SELECT id, product_id, author_name, author_role, content, created_at FROM product_comments WHERE product_id = ? ORDER BY id DESC')
    .all(id);
  res.json({ product, comments });
});

app.post('/api/products', requireAdmin, (req: AuthedRequest, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
  const price = Number(req.body?.price);
  const stock = Number.isInteger(Number(req.body?.stock)) ? Math.max(0, Number(req.body.stock)) : 1;
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const adminComment = typeof req.body?.admin_comment === 'string' ? req.body.admin_comment.trim() : '';
  const imageUrl = typeof req.body?.image_url === 'string' ? req.body.image_url.trim() : '';
  const featured = req.body?.featured ? 1 : 0;

  if (!name || !category || !Number.isFinite(price) || price <= 0) {
    res.status(400).json({ error: 'Nom, catégorie et prix positif requis.' });
    return;
  }
  if (!isSafeImageUrl(imageUrl)) {
    res.status(400).json({ error: 'URL ou chemin d’image invalide.' });
    return;
  }

  const info = db
    .prepare(`
      INSERT INTO products (name, category, price, currency, stock, description, admin_comment, image_url, featured)
      VALUES (?, ?, ?, 'FCFA', ?, ?, ?, ?, ?)
    `)
    .run(name, category, Math.round(price), stock, description, adminComment, imageUrl, featured);

  const created = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ product: created });
});

app.put('/api/products/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant invalide' });
    return;
  }
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Article introuvable' });
    return;
  }

  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
  const price = Number(req.body?.price);
  const stock = Number.isInteger(Number(req.body?.stock)) ? Math.max(0, Number(req.body.stock)) : 0;
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const adminComment = typeof req.body?.admin_comment === 'string' ? req.body.admin_comment.trim() : '';
  const imageUrl = typeof req.body?.image_url === 'string' ? req.body.image_url.trim() : '';
  const featured = req.body?.featured ? 1 : 0;

  if (!name || !category || !Number.isFinite(price) || price <= 0) {
    res.status(400).json({ error: 'Nom, catégorie et prix positif requis.' });
    return;
  }
  if (!isSafeImageUrl(imageUrl)) {
    res.status(400).json({ error: 'URL ou chemin d’image invalide.' });
    return;
  }

  db.prepare(`
    UPDATE products
    SET name = ?, category = ?, price = ?, stock = ?, description = ?, admin_comment = ?, image_url = ?, featured = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(name, category, Math.round(price), stock, description, adminComment, imageUrl, featured, id);

  const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  res.json({ product: updated });
});

app.delete('/api/products/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant invalide' });
    return;
  }
  const info = db.prepare('DELETE FROM products WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Article introuvable' });
    return;
  }
  res.json({ deleted: true, id });
});

app.post('/api/products/:id/comments', (req: AuthedRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant invalide' });
    return;
  }
  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
  if (!product) {
    res.status(404).json({ error: 'Article introuvable' });
    return;
  }

  const authed = optionalAuth(req);
  const authorName = authed
    ? authed.name
    : typeof req.body?.author_name === 'string'
      ? req.body.author_name.trim().slice(0, 60)
      : '';
  const content = typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 600) : '';

  if (!authorName || content.length < 2) {
    res.status(400).json({ error: 'Nom et commentaire (min. 2 caractères) requis.' });
    return;
  }

  const authorRole = authed ? authed.role : 'visitor';
  const info = db
    .prepare('INSERT INTO product_comments (product_id, author_name, author_role, content) VALUES (?, ?, ?, ?)')
    .run(id, authorName, authorRole, content);

  const comment = db.prepare('SELECT * FROM product_comments WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ comment });
});

app.delete('/api/comments/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant invalide' });
    return;
  }
  db.prepare('DELETE FROM product_comments WHERE id = ?').run(id);
  res.json({ deleted: true, id });
});

app.post('/api/admin/upload', requireAdmin, (req: AuthedRequest, res: Response) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err.message || 'Échec du téléversement' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Aucun fichier reçu' });
      return;
    }
    res.status(201).json({ imageUrl: `/uploads/${req.file.filename}` });
  });
});

// ==========================================
// VISITOR ANALYTICS & ACTIVE CLIENTS ROUTES
// ==========================================

app.post('/api/analytics/visit', (req: Request, res: Response) => {
  const visitorId =
    typeof req.body?.visitorId === 'string' && req.body.visitorId.trim()
      ? req.body.visitorId.trim().slice(0, 80)
      : crypto.randomUUID();
  const pagePath = typeof req.body?.path === 'string' ? req.body.path.trim().slice(0, 120) : '/';
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 200);

  db.prepare('INSERT INTO visitor_logs (visitor_id, path, user_agent) VALUES (?, ?, ?)').run(
    visitorId,
    pagePath,
    userAgent
  );

  const snapshot = getAnalyticsSnapshot();
  broadcastToAdmins({ type: 'visitor:update', analytics: snapshot });
  res.status(201).json({ ok: true, visitorId });
});

app.get('/api/admin/analytics', requireAdmin, (_req: AuthedRequest, res: Response) => {
  res.json(getAnalyticsSnapshot());
});

app.get('/api/admin/clients', requireAdmin, (_req: AuthedRequest, res: Response) => {
  const activeOnline = getOnlineClientsList();
  const registeredClients = db
    .prepare(`
      SELECT u.id, u.name, u.email, u.created_at,
        (SELECT COUNT(*) FROM messages m WHERE m.thread_id = ('user-' || u.id)) AS messages_count
      FROM users u
      WHERE u.role = 'client'
      ORDER BY u.id DESC
    `)
    .all();

  res.json({
    activeOnline,
    registeredClients,
  });
});

// ==========================================
// MESSAGING & VISITOR MESSAGES ROUTES
// ==========================================

app.get('/api/messages/my-thread', (req: AuthedRequest, res: Response) => {
  const authed = optionalAuth(req);
  const visitorId = typeof req.query.visitorId === 'string' ? req.query.visitorId.trim().slice(0, 80) : '';

  const threadId = authed ? `user-${authed.id}` : visitorId ? `visitor-${visitorId}` : '';
  if (!threadId) {
    res.json({ threadId: '', messages: [] });
    return;
  }

  const messages = db
    .prepare('SELECT id, thread_id, sender_role, sender_name, content, created_at FROM messages WHERE thread_id = ? ORDER BY id ASC')
    .all(threadId);
  res.json({ threadId, messages });
});

app.post('/api/messages', (req: AuthedRequest, res: Response) => {
  const authed = optionalAuth(req);
  const visitorId = typeof req.body?.visitorId === 'string' ? req.body.visitorId.trim().slice(0, 80) : '';
  const rawName = typeof req.body?.senderName === 'string' ? req.body.senderName.trim().slice(0, 60) : '';
  const rawEmail = typeof req.body?.senderEmail === 'string' ? req.body.senderEmail.trim().slice(0, 100) : '';
  const content = typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 1200) : '';

  if (!content) {
    res.status(400).json({ error: 'Le message ne peut pas être vide.' });
    return;
  }

  const threadId = authed ? `user-${authed.id}` : visitorId ? `visitor-${visitorId}` : '';
  if (!threadId) {
    res.status(400).json({ error: 'Identifiant de session visiteur manquant.' });
    return;
  }

  const senderRole: 'client' | 'visitor' = authed ? 'client' : 'visitor';
  const senderName = authed ? authed.name : rawName || 'Visiteur TezoBoutique';
  const senderEmail = authed ? authed.email : rawEmail;

  const existingThread = db.prepare('SELECT id FROM chat_threads WHERE id = ?').get(threadId);
  if (!existingThread) {
    db.prepare(`
      INSERT INTO chat_threads (id, participant_name, participant_email, user_id, is_registered, last_message_at, unread_admin)
      VALUES (?, ?, ?, ?, ?, datetime('now'), 1)
    `).run(threadId, senderName, senderEmail, authed ? authed.id : null, authed ? 1 : 0);
  } else {
    db.prepare(`
      UPDATE chat_threads
      SET participant_name = ?,
          participant_email = CASE WHEN ? != '' THEN ? ELSE participant_email END,
          last_message_at = datetime('now'),
          unread_admin = unread_admin + 1
      WHERE id = ?
    `).run(senderName, senderEmail, senderEmail, threadId);
  }

  const info = db
    .prepare('INSERT INTO messages (thread_id, sender_role, sender_name, content) VALUES (?, ?, ?, ?)')
    .run(threadId, senderRole, senderName, content);

  const createdMsg = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(info.lastInsertRowid));
  broadcastToThread(threadId, { type: 'chat:message', message: createdMsg });

  const threads = getAdminThreads();
  broadcastToAdmins({ type: 'chat:threads', threads });

  res.status(201).json({ threadId, message: createdMsg });
});

function getAdminThreads() {
  return db
    .prepare(`
      SELECT t.*,
        (SELECT content FROM messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_message
      FROM chat_threads t
      ORDER BY t.last_message_at DESC
    `)
    .all();
}

app.get('/api/admin/threads', requireAdmin, (_req: AuthedRequest, res: Response) => {
  res.json({ threads: getAdminThreads() });
});

app.get('/api/admin/threads/:threadId/messages', requireAdmin, (req: AuthedRequest, res: Response) => {
  const threadId = String(req.params.threadId || '').trim();
  if (!threadId) {
    res.status(400).json({ error: 'Fil introuvable' });
    return;
  }
  db.prepare('UPDATE chat_threads SET unread_admin = 0 WHERE id = ?').run(threadId);
  db.prepare("UPDATE messages SET is_read = 1 WHERE thread_id = ? AND sender_role != 'admin'").run(threadId);
  const messages = db
    .prepare('SELECT * FROM messages WHERE thread_id = ? ORDER BY id ASC')
    .all(threadId);
  broadcastToAdmins({ type: 'chat:threads', threads: getAdminThreads() });
  res.json({ messages });
});

app.post('/api/admin/threads/:threadId/reply', requireAdmin, (req: AuthedRequest, res: Response) => {
  const threadId = String(req.params.threadId || '').trim();
  const content = typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 1200) : '';
  if (!threadId || !content) {
    res.status(400).json({ error: 'Contenu de réponse requis.' });
    return;
  }

  let thread = db.prepare('SELECT id FROM chat_threads WHERE id = ?').get(threadId);
  if (!thread) {
    // Allow admin to initiate chat with an active online visitor/client
    const activeTarget = getOnlineClientsList().find((c) => c.threadId === threadId);
    if (!activeTarget) {
      res.status(404).json({ error: 'Conversation introuvable.' });
      return;
    }
    db.prepare(`
      INSERT INTO chat_threads (id, participant_name, participant_email, is_registered, last_message_at, unread_admin)
      VALUES (?, ?, ?, ?, datetime('now'), 0)
    `).run(threadId, activeTarget.displayName, activeTarget.email, activeTarget.role === 'client' ? 1 : 0);
  } else {
    db.prepare("UPDATE chat_threads SET last_message_at = datetime('now'), unread_admin = 0 WHERE id = ?").run(threadId);
  }

  const adminName = req.user?.name || 'TezoBoutique Atelier';
  const info = db
    .prepare("INSERT INTO messages (thread_id, sender_role, sender_name, content, is_read) VALUES (?, 'admin', ?, ?, 1)")
    .run(threadId, adminName, content);

  const createdMsg = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(info.lastInsertRowid));
  broadcastToThread(threadId, { type: 'chat:message', message: createdMsg });
  broadcastToAdmins({ type: 'chat:threads', threads: getAdminThreads() });

  res.status(201).json({ message: createdMsg });
});

// ==========================================
// ORDERS ROUTES (STOREFRONT CHECKOUT)
// ==========================================

app.post('/api/orders', (req: Request, res: Response) => {
  const customerName = typeof req.body?.customerName === 'string' ? req.body.customerName.trim().slice(0, 80) : '';
  const customerPhone = typeof req.body?.customerPhone === 'string' ? req.body.customerPhone.trim().slice(0, 40) : '';
  const customerAddress = typeof req.body?.customerAddress === 'string' ? req.body.customerAddress.trim().slice(0, 200) : '';
  const items = Array.isArray(req.body?.items) ? req.body.items : [];

  if (!customerName || !customerPhone || !customerAddress || items.length === 0) {
    res.status(400).json({ error: 'Veuillez renseigner vos coordonnées et au moins un article.' });
    return;
  }

  let totalAmount = 0;
  const verifiedItems: { productId: number; name: string; quantity: number; unitPrice: number }[] = [];

  try {
    db.exec('BEGIN IMMEDIATE');
    for (const raw of items) {
      const productId = Number(raw?.productId);
      const qty = Math.max(1, Math.min(20, Number(raw?.quantity) || 1));
      const product = db
        .prepare('SELECT id, name, price, stock FROM products WHERE id = ?')
        .get(productId) as { id: number; name: string; price: number; stock: number } | undefined;

      if (!product) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Un article de votre panier n’est plus disponible.' });
        return;
      }
      if (product.stock < qty) {
        db.exec('ROLLBACK');
        res.status(400).json({ error: `Stock insuffisant pour ${product.name}.` });
        return;
      }

      db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(qty, product.id);
      totalAmount += product.price * qty;
      verifiedItems.push({
        productId: product.id,
        name: product.name,
        quantity: qty,
        unitPrice: product.price,
      });
    }

    const orderCode = `TZ-${crypto.randomInt(1000, 9999)}`;
    db.prepare(`
      INSERT INTO orders (order_code, customer_name, customer_phone, customer_address, items_json, total_amount)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(orderCode, customerName, customerPhone, customerAddress, JSON.stringify(verifiedItems), totalAmount);
    db.exec('COMMIT');

    broadcastToAdmins({ type: 'order:created', orderCode, totalAmount });
    res.status(201).json({ orderCode, totalAmount, items: verifiedItems });
  } catch {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: 'Impossible de finaliser la commande.' });
  }
});

app.get('/api/admin/orders', requireAdmin, (_req: AuthedRequest, res: Response) => {
  const orders = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 100').all();
  res.json({ orders });
});

// ==========================================
// SERVER + WEBSOCKET + VITE INTEGRATION
// ==========================================

async function startServer() {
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

    ws.on('message', (rawData) => {
      try {
        const msg = JSON.parse(String(rawData));
        const meta = socketMeta.get(ws);
        if (!meta) return;
        meta.lastActivity = new Date().toISOString();

        if (msg.type === 'hello') {
          const visitorId = typeof msg.visitorId === 'string' && msg.visitorId.trim()
            ? msg.visitorId.trim().slice(0, 80)
            : meta.visitorId;
          const currentPage = typeof msg.currentPage === 'string' ? msg.currentPage.slice(0, 80) : 'Boutique';
          let resolvedRole: 'admin' | 'client' | 'visitor' = 'visitor';
          let resolvedName = typeof msg.displayName === 'string' && msg.displayName.trim()
            ? msg.displayName.trim().slice(0, 60)
            : `Visiteur #${visitorId.slice(0, 4).toUpperCase()}`;
          let resolvedEmail = '';
          let threadId = `visitor-${visitorId}`;

          if (typeof msg.token === 'string' && msg.token) {
            try {
              const decoded = jwt.verify(msg.token, JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
              const userRow = db
                .prepare('SELECT id, name, email, role FROM users WHERE id = ?')
                .get(Number(decoded.sub)) as AuthUser | undefined;
              if (userRow) {
                resolvedRole = userRow.role;
                resolvedName = userRow.name;
                resolvedEmail = userRow.email;
                threadId = userRow.role === 'admin' ? 'admin' : `user-${userRow.id}`;
              }
            } catch {
              // ignore invalid token, keep visitor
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

          if (resolvedRole === 'admin') {
            ws.send(JSON.stringify({
              type: 'presence:update',
              activeClients: getOnlineClientsList(),
            }));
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
        // ignore malformed JSON frames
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
