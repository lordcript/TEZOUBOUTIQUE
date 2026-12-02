import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import {
  dbAll,
  dbGet,
  dbInsert,
  dbRun,
  ensureDatabaseReady,
  hasAnyAdmin,
  isPostgres,
  withTransaction,
} from './db.ts';

export const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'client';
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

export interface ActivePresence {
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

export interface RealtimeHooks {
  broadcastToAdmins: (payload: unknown) => void;
  broadcastToThread: (threadId: string, payload: unknown) => void;
  getOnlineClientsList: () => ActivePresence[];
}

const defaultHooks: RealtimeHooks = {
  broadcastToAdmins: () => {},
  broadcastToThread: () => {},
  getOnlineClientsList: () => [],
};

function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Format accepté : JPG, PNG ou WEBP uniquement'));
    }
  },
});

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
  if (!trimmed || trimmed.includes('..')) return false;
  if (
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/api/media/')
  ) {
    return true;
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

async function authenticateToken(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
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
    const row = await dbGet<AuthUser>(
      'SELECT id, name, email, role FROM users WHERE id = ?',
      [userId]
    );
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
  }).catch(next);
}

async function optionalAuth(req: AuthedRequest): Promise<AuthUser | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  try {
    const decoded = jwt.verify(header.slice(7).trim(), JWT_SECRET, {
      algorithms: ['HS256'],
    }) as jwt.JwtPayload;
    const userId = Number(decoded.sub);
    if (!userId) return null;
    const row = await dbGet<AuthUser>(
      'SELECT id, name, email, role FROM users WHERE id = ?',
      [userId]
    );
    return row || null;
  } catch {
    return null;
  }
}

function normalizeBuckets(
  rows: { label: string; visits: number | string; uniqueVisitors?: number | string; uniquevisitors?: number | string }[]
) {
  return rows.map((r) => ({
    label: String(r.label),
    visits: Number(r.visits ?? 0),
    uniqueVisitors: Number(r.uniqueVisitors ?? r.uniquevisitors ?? 0),
  }));
}

export async function getAnalyticsSnapshot() {
  if (isPostgres) {
    const summaryRow = await dbGet<{
      today: string | number | null;
      thisweek: string | number | null;
      thismonth: string | number | null;
      thisyear: string | number | null;
      total: string | number | null;
    }>(`
      SELECT
        SUM(CASE WHEN (visited_at AT TIME ZONE 'UTC')::date = (NOW() AT TIME ZONE 'UTC')::date THEN 1 ELSE 0 END) AS today,
        SUM(CASE WHEN visited_at >= DATE_TRUNC('day', NOW() AT TIME ZONE 'UTC') - INTERVAL '6 days' THEN 1 ELSE 0 END) AS thisweek,
        SUM(CASE WHEN TO_CHAR(visited_at AT TIME ZONE 'UTC', 'YYYY-MM') = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM') THEN 1 ELSE 0 END) AS thismonth,
        SUM(CASE WHEN TO_CHAR(visited_at AT TIME ZONE 'UTC', 'YYYY') = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY') THEN 1 ELSE 0 END) AS thisyear,
        COUNT(*) AS total
      FROM visitor_logs
    `);

    const daily = await dbAll<{ label: string; visits: string; uniquevisitors: string }>(`
      SELECT
        TO_CHAR(visited_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS label,
        COUNT(*) AS visits,
        COUNT(DISTINCT visitor_id) AS uniquevisitors
      FROM visitor_logs
      WHERE visited_at >= NOW() - INTERVAL '13 days'
      GROUP BY 1
      ORDER BY label ASC
    `);

    const weekly = await dbAll<{ label: string; visits: string; uniquevisitors: string }>(`
      SELECT
        TO_CHAR(visited_at AT TIME ZONE 'UTC', 'IYYY-"S"IW') AS label,
        COUNT(*) AS visits,
        COUNT(DISTINCT visitor_id) AS uniquevisitors
      FROM visitor_logs
      WHERE visited_at >= NOW() - INTERVAL '56 days'
      GROUP BY 1
      ORDER BY label ASC
    `);

    const monthly = await dbAll<{ label: string; visits: string; uniquevisitors: string }>(`
      SELECT
        TO_CHAR(visited_at AT TIME ZONE 'UTC', 'YYYY-MM') AS label,
        COUNT(*) AS visits,
        COUNT(DISTINCT visitor_id) AS uniquevisitors
      FROM visitor_logs
      WHERE visited_at >= NOW() - INTERVAL '11 months'
      GROUP BY 1
      ORDER BY label ASC
    `);

    const yearly = await dbAll<{ label: string; visits: string; uniquevisitors: string }>(`
      SELECT
        TO_CHAR(visited_at AT TIME ZONE 'UTC', 'YYYY') AS label,
        COUNT(*) AS visits,
        COUNT(DISTINCT visitor_id) AS uniquevisitors
      FROM visitor_logs
      GROUP BY 1
      ORDER BY label ASC
    `);

    return {
      summary: {
        today: Number(summaryRow?.today ?? 0),
        thisWeek: Number(summaryRow?.thisweek ?? 0),
        thisMonth: Number(summaryRow?.thismonth ?? 0),
        thisYear: Number(summaryRow?.thisyear ?? 0),
        total: Number(summaryRow?.total ?? 0),
      },
      daily: normalizeBuckets(daily),
      weekly: normalizeBuckets(weekly),
      monthly: normalizeBuckets(monthly),
      yearly: normalizeBuckets(yearly),
    };
  }

  const summaryRow = await dbGet<{
    today: number | null;
    thisWeek: number | null;
    thisMonth: number | null;
    thisYear: number | null;
    total: number | null;
  }>(`
    SELECT
      SUM(CASE WHEN date(visited_at) = date('now') THEN 1 ELSE 0 END) AS today,
      SUM(CASE WHEN visited_at >= datetime('now', '-6 days', 'start of day') THEN 1 ELSE 0 END) AS thisWeek,
      SUM(CASE WHEN strftime('%Y-%m', visited_at) = strftime('%Y-%m', 'now') THEN 1 ELSE 0 END) AS thisMonth,
      SUM(CASE WHEN strftime('%Y', visited_at) = strftime('%Y', 'now') THEN 1 ELSE 0 END) AS thisYear,
      COUNT(*) AS total
    FROM visitor_logs
  `);

  const daily = await dbAll<{ label: string; visits: number; uniqueVisitors: number }>(`
    SELECT
      date(visited_at) AS label,
      COUNT(*) AS visits,
      COUNT(DISTINCT visitor_id) AS uniqueVisitors
    FROM visitor_logs
    WHERE visited_at >= datetime('now', '-13 days', 'start of day')
    GROUP BY date(visited_at)
    ORDER BY label ASC
  `);

  const weekly = await dbAll<{ label: string; visits: number; uniqueVisitors: number }>(`
    SELECT
      strftime('%Y-S%W', visited_at) AS label,
      COUNT(*) AS visits,
      COUNT(DISTINCT visitor_id) AS uniqueVisitors
    FROM visitor_logs
    WHERE visited_at >= datetime('now', '-56 days')
    GROUP BY strftime('%Y-%W', visited_at)
    ORDER BY label ASC
  `);

  const monthly = await dbAll<{ label: string; visits: number; uniqueVisitors: number }>(`
    SELECT
      strftime('%Y-%m', visited_at) AS label,
      COUNT(*) AS visits,
      COUNT(DISTINCT visitor_id) AS uniqueVisitors
    FROM visitor_logs
    WHERE visited_at >= datetime('now', '-11 months', 'start of month')
    GROUP BY strftime('%Y-%m', visited_at)
    ORDER BY label ASC
  `);

  const yearly = await dbAll<{ label: string; visits: number; uniqueVisitors: number }>(`
    SELECT
      strftime('%Y', visited_at) AS label,
      COUNT(*) AS visits,
      COUNT(DISTINCT visitor_id) AS uniqueVisitors
    FROM visitor_logs
    GROUP BY strftime('%Y', visited_at)
    ORDER BY label ASC
  `);

  return {
    summary: {
      today: Number(summaryRow?.today ?? 0),
      thisWeek: Number(summaryRow?.thisWeek ?? 0),
      thisMonth: Number(summaryRow?.thisMonth ?? 0),
      thisYear: Number(summaryRow?.thisYear ?? 0),
      total: Number(summaryRow?.total ?? 0),
    },
    daily: normalizeBuckets(daily),
    weekly: normalizeBuckets(weekly),
    monthly: normalizeBuckets(monthly),
    yearly: normalizeBuckets(yearly),
  };
}

async function getAdminThreads() {
  return dbAll(`
    SELECT t.*,
      (SELECT content FROM messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_message
    FROM chat_threads t
    ORDER BY t.last_message_at DESC
  `);
}

export function createApiApp(hooks: RealtimeHooks = defaultHooks) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      await ensureDatabaseReady();
      res.json({ ok: true, database: isPostgres ? 'neon-postgres' : 'sqlite' });
    })
  );

  // ==========================================
  // AUTHENTICATION ROUTES
  // ==========================================

  app.get(
    '/api/auth/setup-status',
    asyncHandler(async (_req, res) => {
      const envConfigured = Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD);
      const adminExists = await hasAnyAdmin();
      res.json({
        needsAdminClaim: !adminExists && !envConfigured,
      });
    })
  );

  app.post(
    '/api/auth/claim-admin',
    asyncHandler(async (req, res) => {
      if (!checkAuthRateLimit(req.ip || 'unknown')) {
        res.status(429).json({ error: 'Trop de tentatives. Patientez une minute.' });
        return;
      }
      if ((await hasAnyAdmin()) || (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD)) {
        res.status(403).json({ error: 'Le compte administrateur est déjà configuré.' });
        return;
      }

      const name =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim()
          : 'Administratrice TezoBoutique';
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
      const user = await withTransaction(async (tx) => {
        const countRow = await tx.get<{ count: number | string }>(
          "SELECT COUNT(*) as count FROM users WHERE role = 'admin'"
        );
        if (Number(countRow?.count ?? 0) > 0) {
          return null;
        }
        const existing = await tx.get<{ id: number }>(
          'SELECT id FROM users WHERE LOWER(email) = LOWER(?)',
          [email]
        );
        let userId: number;
        if (existing) {
          await tx.run('UPDATE users SET name = ?, password_hash = ?, role = ? WHERE id = ?', [
            name,
            passwordHash,
            'admin',
            existing.id,
          ]);
          userId = existing.id;
        } else {
          userId = await tx.insert(
            'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
            [name, email, passwordHash, 'admin']
          );
        }
        return { id: userId, name, email, role: 'admin' as const };
      });

      if (!user) {
        res.status(403).json({ error: 'Le compte administrateur existe déjà.' });
        return;
      }

      const token = signUserToken(user);
      res.status(201).json({ token, user });
    })
  );

  app.post(
    '/api/auth/register',
    asyncHandler(async (req, res) => {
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

      const existing = await dbGet('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [email]);
      if (existing) {
        res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
        return;
      }

      const passwordHash = bcrypt.hashSync(password, 12);
      const userId = await dbInsert(
        'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [name, email, passwordHash, 'client']
      );

      const user: AuthUser = { id: userId, name, email, role: 'client' };
      const token = signUserToken(user);
      res.status(201).json({ token, user });
    })
  );

  app.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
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

      const userRow = await dbGet<AuthUser & { password_hash: string }>(
        'SELECT id, name, email, password_hash, role FROM users WHERE LOWER(email) = LOWER(?)',
        [email]
      );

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
    })
  );

  app.get(
    '/api/auth/me',
    (req, res, next) => {
      authenticateToken(req as AuthedRequest, res, next).catch(next);
    },
    (req: AuthedRequest, res: Response) => {
      res.json({ user: req.user });
    }
  );

  // ==========================================
  // MEDIA ASSETS (SERVERLESS-SAFE IMAGE STORAGE)
  // ==========================================

  app.get(
    '/api/media/:id',
    asyncHandler(async (req, res) => {
      const id = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
        res.status(400).end();
        return;
      }
      const asset = await dbGet<{ mime_type: string; data_base64: string }>(
        'SELECT mime_type, data_base64 FROM media_assets WHERE id = ?',
        [id]
      );
      if (!asset) {
        res.status(404).end();
        return;
      }
      const buf = Buffer.from(asset.data_base64, 'base64');
      res.setHeader('Content-Type', asset.mime_type);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buf);
    })
  );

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
      const mediaId = crypto.randomBytes(16).toString('hex');
      const base64 = req.file.buffer.toString('base64');
      dbRun('INSERT INTO media_assets (id, mime_type, data_base64) VALUES (?, ?, ?)', [
        mediaId,
        req.file.mimetype,
        base64,
      ])
        .then(() => {
          res.status(201).json({ imageUrl: `/api/media/${mediaId}` });
        })
        .catch(() => {
          res.status(500).json({ error: 'Erreur lors de la sauvegarde de l’image.' });
        });
    });
  });

  // ==========================================
  // CATALOG & COMMENTS ROUTES
  // ==========================================

  app.get(
    '/api/products',
    asyncHandler(async (req, res) => {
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
        const likeOp = isPostgres ? 'ILIKE' : 'LIKE';
        sql += ` AND (p.name ${likeOp} ? OR p.description ${likeOp} ? OR p.category ${likeOp} ?)`;
        const pattern = `%${search}%`;
        params.push(pattern, pattern, pattern);
      }
      sql += ' ORDER BY p.featured DESC, p.id DESC';

      const rows = await dbAll<Record<string, unknown>>(sql, params);
      const products = rows.map((r) => ({
        ...r,
        id: Number(r.id),
        price: Number(r.price),
        stock: Number(r.stock),
        featured: Number(r.featured),
        comments_count: Number(r.comments_count ?? 0),
      }));

      const categoriesRows = await dbAll<{ category: string }>(
        'SELECT DISTINCT category FROM products ORDER BY category ASC'
      );

      res.json({
        products,
        categories: categoriesRows.map((r) => r.category),
      });
    })
  );

  app.get(
    '/api/products/:id',
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identifiant invalide' });
        return;
      }
      const product = await dbGet('SELECT * FROM products WHERE id = ?', [id]);
      if (!product) {
        res.status(404).json({ error: 'Article introuvable' });
        return;
      }
      const comments = await dbAll(
        'SELECT id, product_id, author_name, author_role, content, created_at FROM product_comments WHERE product_id = ? ORDER BY id DESC',
        [id]
      );
      res.json({ product, comments });
    })
  );

  app.post(
    '/api/products',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
      const price = Number(req.body?.price);
      const stock = Number.isInteger(Number(req.body?.stock))
        ? Math.max(0, Number(req.body.stock))
        : 1;
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const adminComment =
        typeof req.body?.admin_comment === 'string' ? req.body.admin_comment.trim() : '';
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

      const id = await dbInsert(
        `INSERT INTO products (name, category, price, currency, stock, description, admin_comment, image_url, featured)
         VALUES (?, ?, ?, 'FCFA', ?, ?, ?, ?, ?)`,
        [name, category, Math.round(price), stock, description, adminComment, imageUrl, featured]
      );

      const created = await dbGet('SELECT * FROM products WHERE id = ?', [id]);
      res.status(201).json({ product: created });
    })
  );

  app.put(
    '/api/products/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identifiant invalide' });
        return;
      }
      const existing = await dbGet('SELECT id FROM products WHERE id = ?', [id]);
      if (!existing) {
        res.status(404).json({ error: 'Article introuvable' });
        return;
      }

      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
      const price = Number(req.body?.price);
      const stock = Number.isInteger(Number(req.body?.stock))
        ? Math.max(0, Number(req.body.stock))
        : 0;
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const adminComment =
        typeof req.body?.admin_comment === 'string' ? req.body.admin_comment.trim() : '';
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

      const updatedAtExpr = isPostgres ? 'NOW()' : "datetime('now')";
      await dbRun(
        `UPDATE products
         SET name = ?, category = ?, price = ?, stock = ?, description = ?, admin_comment = ?, image_url = ?, featured = ?, updated_at = ${updatedAtExpr}
         WHERE id = ?`,
        [name, category, Math.round(price), stock, description, adminComment, imageUrl, featured, id]
      );

      const updated = await dbGet('SELECT * FROM products WHERE id = ?', [id]);
      res.json({ product: updated });
    })
  );

  app.delete(
    '/api/products/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identifiant invalide' });
        return;
      }
      const info = await dbRun('DELETE FROM products WHERE id = ?', [id]);
      if (info.changes === 0) {
        res.status(404).json({ error: 'Article introuvable' });
        return;
      }
      res.json({ deleted: true, id });
    })
  );

  app.post(
    '/api/products/:id/comments',
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identifiant invalide' });
        return;
      }
      const product = await dbGet('SELECT id FROM products WHERE id = ?', [id]);
      if (!product) {
        res.status(404).json({ error: 'Article introuvable' });
        return;
      }

      const authed = await optionalAuth(req);
      const authorName = authed
        ? authed.name
        : typeof req.body?.author_name === 'string'
          ? req.body.author_name.trim().slice(0, 60)
          : '';
      const content =
        typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 600) : '';

      if (!authorName || content.length < 2) {
        res.status(400).json({ error: 'Nom et commentaire (min. 2 caractères) requis.' });
        return;
      }

      const authorRole = authed ? authed.role : 'visitor';
      const commentId = await dbInsert(
        'INSERT INTO product_comments (product_id, author_name, author_role, content) VALUES (?, ?, ?, ?)',
        [id, authorName, authorRole, content]
      );

      const comment = await dbGet('SELECT * FROM product_comments WHERE id = ?', [commentId]);
      res.status(201).json({ comment });
    })
  );

  app.delete(
    '/api/comments/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identifiant invalide' });
        return;
      }
      await dbRun('DELETE FROM product_comments WHERE id = ?', [id]);
      res.json({ deleted: true, id });
    })
  );

  // ==========================================
  // VISITOR ANALYTICS & ACTIVE CLIENTS (NEON + WS)
  // ==========================================

  app.post(
    '/api/analytics/visit',
    asyncHandler(async (req, res) => {
      const visitorId =
        typeof req.body?.visitorId === 'string' && req.body.visitorId.trim()
          ? req.body.visitorId.trim().slice(0, 80)
          : crypto.randomUUID();
      const pagePath =
        typeof req.body?.path === 'string' ? req.body.path.trim().slice(0, 120) : '/';
      const userAgent = String(req.headers['user-agent'] || '').slice(0, 200);

      await dbRun(
        'INSERT INTO visitor_logs (visitor_id, path, user_agent) VALUES (?, ?, ?)',
        [visitorId, pagePath, userAgent]
      );

      const snapshot = await getAnalyticsSnapshot();
      hooks.broadcastToAdmins({ type: 'visitor:update', analytics: snapshot });
      res.status(201).json({ ok: true, visitorId });
    })
  );

  app.post(
    '/api/analytics/heartbeat',
    asyncHandler(async (req, res) => {
      const authed = await optionalAuth(req);
      if (authed?.role === 'admin') {
        res.json({ ok: true });
        return;
      }
      const visitorId =
        typeof req.body?.visitorId === 'string' && req.body.visitorId.trim()
          ? req.body.visitorId.trim().slice(0, 80)
          : '';
      if (!visitorId) {
        res.status(400).json({ error: 'visitorId requis' });
        return;
      }

      const currentPage =
        typeof req.body?.currentPage === 'string'
          ? req.body.currentPage.trim().slice(0, 80)
          : 'Boutique';
      const displayName = authed
        ? authed.name
        : typeof req.body?.displayName === 'string' && req.body.displayName.trim()
          ? req.body.displayName.trim().slice(0, 60)
          : `Visiteur #${visitorId.slice(0, 4).toUpperCase()}`;
      const email = authed ? authed.email : '';
      const role = authed ? authed.role : 'visitor';
      const threadId = authed ? `user-${authed.id}` : `visitor-${visitorId}`;
      const nowExpr = isPostgres ? 'NOW()' : "datetime('now')";

      await dbRun(
        `INSERT INTO client_sessions (visitor_id, thread_id, display_name, email, role, current_page, connected_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ${nowExpr}, ${nowExpr})
         ON CONFLICT (visitor_id) DO UPDATE SET
           thread_id = EXCLUDED.thread_id,
           display_name = EXCLUDED.display_name,
           email = EXCLUDED.email,
           role = EXCLUDED.role,
           current_page = EXCLUDED.current_page,
           last_seen_at = ${nowExpr}`,
        [visitorId, threadId, displayName, email, role, currentPage]
      );

      res.json({ ok: true });
    })
  );

  app.get(
    '/api/admin/analytics',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(await getAnalyticsSnapshot());
    })
  );

  app.get(
    '/api/admin/clients',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const wsOnline = hooks.getOnlineClientsList();
      const cutoffExpr = isPostgres ? "NOW() - INTERVAL '2 minutes'" : "datetime('now', '-2 minutes')";
      const dbSessions = await dbAll<{
        visitor_id: string;
        thread_id: string;
        display_name: string;
        email: string;
        role: 'client' | 'visitor';
        current_page: string;
        connected_at: string;
        last_seen_at: string;
      }>(`
        SELECT visitor_id, thread_id, display_name, email, role, current_page, connected_at, last_seen_at
        FROM client_sessions
        WHERE last_seen_at >= ${cutoffExpr}
        ORDER BY last_seen_at DESC
      `);

      const mergedMap = new Map<string, ActivePresence>();
      for (const s of dbSessions) {
        mergedMap.set(s.visitor_id, {
          connectionId: s.visitor_id,
          visitorId: s.visitor_id,
          threadId: s.thread_id,
          displayName: s.display_name,
          email: s.email,
          role: s.role,
          currentPage: s.current_page,
          connectedAt: s.connected_at,
          lastActivity: s.last_seen_at,
        });
      }
      for (const wsClient of wsOnline) {
        mergedMap.set(wsClient.visitorId, wsClient);
      }

      const registeredClients = await dbAll(`
        SELECT u.id, u.name, u.email, u.created_at,
          (SELECT COUNT(*) FROM messages m WHERE m.thread_id = ('user-' || u.id)) AS messages_count
        FROM users u
        WHERE u.role = 'client'
        ORDER BY u.id DESC
      `);

      res.json({
        activeOnline: Array.from(mergedMap.values()),
        registeredClients: registeredClients.map((r) => ({
          ...r,
          id: Number((r as { id: number }).id),
          messages_count: Number((r as { messages_count: number | string }).messages_count ?? 0),
        })),
      });
    })
  );

  // ==========================================
  // MESSAGING & VISITOR MESSAGES ROUTES
  // ==========================================

  app.get(
    '/api/messages/my-thread',
    asyncHandler(async (req, res) => {
      const authed = await optionalAuth(req);
      const visitorId =
        typeof req.query.visitorId === 'string' ? req.query.visitorId.trim().slice(0, 80) : '';

      const threadId = authed ? `user-${authed.id}` : visitorId ? `visitor-${visitorId}` : '';
      if (!threadId) {
        res.json({ threadId: '', messages: [] });
        return;
      }

      const messages = await dbAll(
        'SELECT id, thread_id, sender_role, sender_name, content, created_at FROM messages WHERE thread_id = ? ORDER BY id ASC',
        [threadId]
      );
      res.json({ threadId, messages });
    })
  );

  app.post(
    '/api/messages',
    asyncHandler(async (req, res) => {
      const authed = await optionalAuth(req);
      const visitorId =
        typeof req.body?.visitorId === 'string' ? req.body.visitorId.trim().slice(0, 80) : '';
      const rawName =
        typeof req.body?.senderName === 'string' ? req.body.senderName.trim().slice(0, 60) : '';
      const rawEmail =
        typeof req.body?.senderEmail === 'string' ? req.body.senderEmail.trim().slice(0, 100) : '';
      const content =
        typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 1200) : '';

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
      const nowExpr = isPostgres ? 'NOW()' : "datetime('now')";

      const existingThread = await dbGet('SELECT id FROM chat_threads WHERE id = ?', [threadId]);
      if (!existingThread) {
        await dbRun(
          `INSERT INTO chat_threads (id, participant_name, participant_email, user_id, is_registered, last_message_at, unread_admin)
           VALUES (?, ?, ?, ?, ?, ${nowExpr}, 1)`,
          [threadId, senderName, senderEmail, authed ? authed.id : null, authed ? 1 : 0]
        );
      } else {
        await dbRun(
          `UPDATE chat_threads
           SET participant_name = ?,
               participant_email = CASE WHEN ? != '' THEN ? ELSE participant_email END,
               last_message_at = ${nowExpr},
               unread_admin = unread_admin + 1
           WHERE id = ?`,
          [senderName, senderEmail, senderEmail, threadId]
        );
      }

      const msgId = await dbInsert(
        'INSERT INTO messages (thread_id, sender_role, sender_name, content) VALUES (?, ?, ?, ?)',
        [threadId, senderRole, senderName, content]
      );

      const createdMsg = await dbGet('SELECT * FROM messages WHERE id = ?', [msgId]);
      hooks.broadcastToThread(threadId, { type: 'chat:message', message: createdMsg });

      const threads = await getAdminThreads();
      hooks.broadcastToAdmins({ type: 'chat:threads', threads });

      res.status(201).json({ threadId, message: createdMsg });
    })
  );

  app.get(
    '/api/admin/threads',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json({ threads: await getAdminThreads() });
    })
  );

  app.get(
    '/api/admin/threads/:threadId/messages',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const threadId = String(req.params.threadId || '').trim();
      if (!threadId) {
        res.status(400).json({ error: 'Fil introuvable' });
        return;
      }
      await dbRun('UPDATE chat_threads SET unread_admin = 0 WHERE id = ?', [threadId]);
      await dbRun(
        "UPDATE messages SET is_read = 1 WHERE thread_id = ? AND sender_role != 'admin'",
        [threadId]
      );
      const messages = await dbAll('SELECT * FROM messages WHERE thread_id = ? ORDER BY id ASC', [
        threadId,
      ]);
      hooks.broadcastToAdmins({ type: 'chat:threads', threads: await getAdminThreads() });
      res.json({ messages });
    })
  );

  app.post(
    '/api/admin/threads/:threadId/reply',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const threadId = String(req.params.threadId || '').trim();
      const content =
        typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 1200) : '';
      if (!threadId || !content) {
        res.status(400).json({ error: 'Contenu de réponse requis.' });
        return;
      }

      const nowExpr = isPostgres ? 'NOW()' : "datetime('now')";
      const thread = await dbGet('SELECT id FROM chat_threads WHERE id = ?', [threadId]);
      if (!thread) {
        const wsTarget = hooks.getOnlineClientsList().find((c) => c.threadId === threadId);
        const dbTarget = await dbGet<{
          display_name: string;
          email: string;
          role: string;
        }>('SELECT display_name, email, role FROM client_sessions WHERE thread_id = ? LIMIT 1', [
          threadId,
        ]);

        const targetName = wsTarget?.displayName || dbTarget?.display_name;
        const targetEmail = wsTarget?.email || dbTarget?.email || '';
        const targetRole = wsTarget?.role || dbTarget?.role || 'visitor';

        if (!targetName) {
          res.status(404).json({ error: 'Conversation introuvable.' });
          return;
        }
        await dbRun(
          `INSERT INTO chat_threads (id, participant_name, participant_email, is_registered, last_message_at, unread_admin)
           VALUES (?, ?, ?, ?, ${nowExpr}, 0)`,
          [threadId, targetName, targetEmail, targetRole === 'client' ? 1 : 0]
        );
      } else {
        await dbRun(
          `UPDATE chat_threads SET last_message_at = ${nowExpr}, unread_admin = 0 WHERE id = ?`,
          [threadId]
        );
      }

      const adminName = req.user?.name || 'TezoBoutique Atelier';
      const msgId = await dbInsert(
        "INSERT INTO messages (thread_id, sender_role, sender_name, content, is_read) VALUES (?, 'admin', ?, ?, 1)",
        [threadId, adminName, content]
      );

      const createdMsg = await dbGet('SELECT * FROM messages WHERE id = ?', [msgId]);
      hooks.broadcastToThread(threadId, { type: 'chat:message', message: createdMsg });
      hooks.broadcastToAdmins({ type: 'chat:threads', threads: await getAdminThreads() });

      res.status(201).json({ message: createdMsg });
    })
  );

  // ==========================================
  // ORDERS ROUTES
  // ==========================================

  app.post(
    '/api/orders',
    asyncHandler(async (req, res) => {
      const customerName =
        typeof req.body?.customerName === 'string' ? req.body.customerName.trim().slice(0, 80) : '';
      const customerPhone =
        typeof req.body?.customerPhone === 'string'
          ? req.body.customerPhone.trim().slice(0, 40)
          : '';
      const customerAddress =
        typeof req.body?.customerAddress === 'string'
          ? req.body.customerAddress.trim().slice(0, 200)
          : '';
      const items = Array.isArray(req.body?.items) ? req.body.items : [];

      if (!customerName || !customerPhone || !customerAddress || items.length === 0) {
        res
          .status(400)
          .json({ error: 'Veuillez renseigner vos coordonnées et au moins un article.' });
        return;
      }

      try {
        const result = await withTransaction(async (tx) => {
          let totalAmount = 0;
          const verifiedItems: {
            productId: number;
            name: string;
            quantity: number;
            unitPrice: number;
          }[] = [];

          for (const raw of items) {
            const productId = Number(raw?.productId);
            const qty = Math.max(1, Math.min(20, Number(raw?.quantity) || 1));
            const product = await tx.get<{
              id: number;
              name: string;
              price: number;
              stock: number;
            }>('SELECT id, name, price, stock FROM products WHERE id = ?', [productId]);

            if (!product) {
              throw new Error('UNAVAILABLE');
            }
            if (Number(product.stock) < qty) {
              throw new Error(`STOCK:${product.name}`);
            }

            await tx.run('UPDATE products SET stock = stock - ? WHERE id = ?', [qty, product.id]);
            totalAmount += Number(product.price) * qty;
            verifiedItems.push({
              productId: Number(product.id),
              name: product.name,
              quantity: qty,
              unitPrice: Number(product.price),
            });
          }

          const orderCode = `TZ-${crypto.randomInt(1000, 9999)}`;
          await tx.run(
            `INSERT INTO orders (order_code, customer_name, customer_phone, customer_address, items_json, total_amount)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              orderCode,
              customerName,
              customerPhone,
              customerAddress,
              JSON.stringify(verifiedItems),
              totalAmount,
            ]
          );

          return { orderCode, totalAmount, items: verifiedItems };
        });

        hooks.broadcastToAdmins({
          type: 'order:created',
          orderCode: result.orderCode,
          totalAmount: result.totalAmount,
        });
        res.status(201).json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'UNAVAILABLE') {
          res.status(404).json({ error: 'Un article de votre panier n’est plus disponible.' });
          return;
        }
        if (msg.startsWith('STOCK:')) {
          res.status(400).json({ error: `Stock insuffisant pour ${msg.slice(6)}.` });
          return;
        }
        res.status(500).json({ error: 'Impossible de finaliser la commande.' });
      }
    })
  );

  app.get(
    '/api/admin/orders',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const orders = await dbAll('SELECT * FROM orders ORDER BY id DESC LIMIT 100');
      res.json({ orders });
    })
  );

  // Centralized error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('TezoBoutique API Error:', err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Erreur interne du serveur.' });
    }
  });

  return app;
}
