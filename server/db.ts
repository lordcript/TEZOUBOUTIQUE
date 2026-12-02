import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { Pool, type PoolClient } from 'pg';

function getPgConnectionString(): string {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.DB_URL ||
    ''
  ).trim();
}

export const isPostgres = Boolean(getPgConnectionString());

export interface RunResult {
  lastInsertRowid: number;
  changes: number;
}

export interface DbExecutor {
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<RunResult>;
  insert(sql: string, params?: unknown[]): Promise<number>;
}

function convertPlaceholdersToPg(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

let pgPool: Pool | null = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sqliteDb: any = null;
let initPromise: Promise<void> | null = null;

function getPgPool(): Pool {
  if (!pgPool) {
    const connectionString = getPgConnectionString();
    const isLocal =
      connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
    pgPool = new Pool({
      connectionString,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 5,
    });
  }
  return pgPool;
}

async function getSqliteDb() {
  if (!sqliteDb) {
    const { DatabaseSync } = await import('node:sqlite');
    const rawDbName = process.env.DB_NAME || 'tezouB';
    const safeDbName = rawDbName.replace(/[^a-zA-Z0-9_-]/g, '') || 'tezouB';
    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.join(dataDir, `${safeDbName}.db`);
    sqliteDb = new DatabaseSync(dbPath);
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
  }
  return sqliteDb;
}

function makePgExecutor(client: Pool | PoolClient): DbExecutor {
  return {
    async all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await client.query(convertPlaceholdersToPg(sql), params);
      return res.rows as T[];
    },
    async get<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      const res = await client.query(convertPlaceholdersToPg(sql), params);
      return (res.rows[0] as T | undefined) ?? undefined;
    },
    async run(sql: string, params: unknown[] = []): Promise<RunResult> {
      const res = await client.query(convertPlaceholdersToPg(sql), params);
      return {
        lastInsertRowid: Number(res.rows?.[0]?.id ?? 0),
        changes: res.rowCount ?? 0,
      };
    },
    async insert(sql: string, params: unknown[] = []): Promise<number> {
      const hasReturning = /\bRETURNING\b/i.test(sql);
      const finalSql = hasReturning ? sql : `${sql.trim().replace(/;$/, '')} RETURNING id`;
      const res = await client.query(convertPlaceholdersToPg(finalSql), params);
      return Number(res.rows?.[0]?.id ?? 0);
    },
  };
}

async function makeSqliteExecutor(): Promise<DbExecutor> {
  const db = await getSqliteDb();
  return {
    async all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return db.prepare(sql).all(...params) as T[];
    },
    async get<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      return (db.prepare(sql).get(...params) as T | undefined) ?? undefined;
    },
    async run(sql: string, params: unknown[] = []): Promise<RunResult> {
      const info = db.prepare(sql).run(...params);
      return {
        lastInsertRowid: Number(info.lastInsertRowid ?? 0),
        changes: Number(info.changes ?? 0),
      };
    },
    async insert(sql: string, params: unknown[] = []): Promise<number> {
      const info = db.prepare(sql).run(...params);
      return Number(info.lastInsertRowid ?? 0);
    },
  };
}

export async function dbAll<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  await ensureDatabaseReady();
  const exec = isPostgres ? makePgExecutor(getPgPool()) : await makeSqliteExecutor();
  return exec.all<T>(sql, params);
}

export async function dbGet<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T | undefined> {
  await ensureDatabaseReady();
  const exec = isPostgres ? makePgExecutor(getPgPool()) : await makeSqliteExecutor();
  return exec.get<T>(sql, params);
}

export async function dbRun(sql: string, params: unknown[] = []): Promise<RunResult> {
  await ensureDatabaseReady();
  const exec = isPostgres ? makePgExecutor(getPgPool()) : await makeSqliteExecutor();
  return exec.run(sql, params);
}

export async function dbInsert(sql: string, params: unknown[] = []): Promise<number> {
  await ensureDatabaseReady();
  const exec = isPostgres ? makePgExecutor(getPgPool()) : await makeSqliteExecutor();
  return exec.insert(sql, params);
}

export async function withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  await ensureDatabaseReady();
  if (isPostgres) {
    const client = await getPgPool().connect();
    try {
      await client.query('BEGIN');
      const result = await fn(makePgExecutor(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback failure
      }
      throw err;
    } finally {
      client.release();
    }
  } else {
    const db = await getSqliteDb();
    const exec = await makeSqliteExecutor();
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn(exec);
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback failure
      }
      throw err;
    }
  }
}

export async function ensureDatabaseReady(): Promise<void> {
  if (!initPromise) {
    initPromise = runDatabaseInit().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

async function runDatabaseInit(): Promise<void> {
  if (isPostgres) {
    const pool = getPgPool();
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'client')) DEFAULT 'client',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        price INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'FCFA',
        stock INTEGER NOT NULL DEFAULT 1,
        description TEXT NOT NULL DEFAULT '',
        admin_comment TEXT NOT NULL DEFAULT '',
        image_url TEXT NOT NULL,
        featured INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS product_comments (
        id SERIAL PRIMARY KEY,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        author_name TEXT NOT NULL,
        author_role TEXT NOT NULL DEFAULT 'visitor',
        content TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS visitor_logs (
        id SERIAL PRIMARY KEY,
        visitor_id TEXT NOT NULL,
        path TEXT NOT NULL DEFAULT '/',
        user_agent TEXT NOT NULL DEFAULT '',
        visited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_visitor_logs_visited_at ON visitor_logs(visited_at);
      CREATE INDEX IF NOT EXISTS idx_visitor_logs_visitor_id ON visitor_logs(visitor_id);

      CREATE TABLE IF NOT EXISTS chat_threads (
        id TEXT PRIMARY KEY,
        participant_name TEXT NOT NULL,
        participant_email TEXT NOT NULL DEFAULT '',
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        is_registered INTEGER NOT NULL DEFAULT 0,
        last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        unread_admin INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS messages (
        id SERIAL PRIMARY KEY,
        thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
        sender_role TEXT NOT NULL CHECK (sender_role IN ('admin', 'client', 'visitor')),
        sender_name TEXT NOT NULL,
        content TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_messages_thread_id ON messages(thread_id);

      CREATE TABLE IF NOT EXISTS orders (
        id SERIAL PRIMARY KEY,
        order_code TEXT NOT NULL UNIQUE,
        customer_name TEXT NOT NULL,
        customer_phone TEXT NOT NULL,
        customer_address TEXT NOT NULL,
        items_json TEXT NOT NULL,
        total_amount INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'Confirmée',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS client_sessions (
        visitor_id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        display_name TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT 'visitor',
        current_page TEXT NOT NULL DEFAULT 'Boutique',
        connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS media_assets (
        id TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        data_base64 TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const exec = makePgExecutor(pool);
    await syncEnvAdmin(exec);
    await seedInitialCatalog(exec);
  } else {
    const db = await getSqliteDb();
    db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'client')) DEFAULT 'client',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        price INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'FCFA',
        stock INTEGER NOT NULL DEFAULT 1,
        description TEXT NOT NULL DEFAULT '',
        admin_comment TEXT NOT NULL DEFAULT '',
        image_url TEXT NOT NULL,
        featured INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS product_comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL,
        author_name TEXT NOT NULL,
        author_role TEXT NOT NULL DEFAULT 'visitor',
        content TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS visitor_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        visitor_id TEXT NOT NULL,
        path TEXT NOT NULL DEFAULT '/',
        user_agent TEXT NOT NULL DEFAULT '',
        visited_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_visitor_logs_visited_at ON visitor_logs(visited_at);
      CREATE INDEX IF NOT EXISTS idx_visitor_logs_visitor_id ON visitor_logs(visitor_id);

      CREATE TABLE IF NOT EXISTS chat_threads (
        id TEXT PRIMARY KEY,
        participant_name TEXT NOT NULL,
        participant_email TEXT NOT NULL DEFAULT '',
        user_id INTEGER,
        is_registered INTEGER NOT NULL DEFAULT 0,
        last_message_at TEXT NOT NULL DEFAULT (datetime('now')),
        unread_admin INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        thread_id TEXT NOT NULL,
        sender_role TEXT NOT NULL CHECK (sender_role IN ('admin', 'client', 'visitor')),
        sender_name TEXT NOT NULL,
        content TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_thread_id ON messages(thread_id);

      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_code TEXT NOT NULL UNIQUE,
        customer_name TEXT NOT NULL,
        customer_phone TEXT NOT NULL,
        customer_address TEXT NOT NULL,
        items_json TEXT NOT NULL,
        total_amount INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'Confirmée',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS client_sessions (
        visitor_id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        display_name TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT 'visitor',
        current_page TEXT NOT NULL DEFAULT 'Boutique',
        connected_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS media_assets (
        id TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        data_base64 TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const exec = await makeSqliteExecutor();
    await syncEnvAdmin(exec);
    await seedInitialCatalog(exec);
  }
}

async function syncEnvAdmin(exec: DbExecutor): Promise<void> {
  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envPassword = process.env.ADMIN_PASSWORD;
  if (!envEmail || !envPassword) {
    return;
  }

  const hash = bcrypt.hashSync(envPassword, 12);
  const existing = await exec.get<{ id: number }>(
    'SELECT id FROM users WHERE LOWER(email) = LOWER(?)',
    [envEmail]
  );
  if (existing) {
    await exec.run('UPDATE users SET password_hash = ?, role = ? WHERE id = ?', [
      hash,
      'admin',
      existing.id,
    ]);
  } else {
    await exec.run(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      ['Anne-Marie Tezou', envEmail, hash, 'admin']
    );
  }
}

async function seedInitialCatalog(exec: DbExecutor): Promise<void> {
  const row = await exec.get<{ count: number | string }>('SELECT COUNT(*) as count FROM products');
  if (Number(row?.count ?? 0) > 0) {
    return;
  }

  const initialProducts = [
    {
      name: 'Sac Structuré Chrisbella Bleu Nuit',
      category: 'Sacs à main',
      price: 48000,
      stock: 8,
      description:
        'Cuir grainé souple avec anse chaîne dorée entrelacée de ruban satiné et bandoulière amovible. Compartiment central zippé et finitions dorées brossées.',
      adminComment:
        'Notre pièce signature de la saison : tenue impeccable du matin au soir avec son ruban de soie tressé.',
      imageUrl: '/assets/aistudio/image_d91a8ac8.png',
      featured: 1,
    },
    {
      name: 'Escarpins Satin Noir & Chaîne Dorée',
      category: 'Chaussures',
      price: 42000,
      stock: 12,
      description:
        'Bout pointu affiné en satin noir doublé cuir véritable, bride cheville ajustable ou maillons dorés sculptés. Talon aiguille 9,5 cm équilibré.',
      adminComment:
        'Modèle ultra confortable malgré la hauteur du talon — parfait pour les cérémonies et soirées habillées.',
      imageUrl: '/src/assets/images/shoes_stiletto_editorial_1796167768688.jpg',
      featured: 1,
    },
    {
      name: 'Mocassins Cuir Cognac Mors Doré',
      category: 'Chaussures',
      price: 55000,
      stock: 6,
      description:
        'Cuir de veau patiné à la main teinte cognac chaleureuse, mors en laiton brossé et semelle cuir cousue avec talon architectural.',
      adminComment:
        'Le cuir s’assouplit dès le premier port ; je recommande votre pointure habituelle.',
      imageUrl: '/src/assets/images/shoes_mocassin_collection_1796167770024.jpg',
      featured: 1,
    },
    {
      name: 'Sac Matelassé Paris & Foulard Soie',
      category: 'Sacs à main',
      price: 52000,
      stock: 5,
      description:
        'Rabat matelassé losange en cuir bleu marine, fermoir architectural doré et chaîne coulissante. Livré avec son carré de soie imprimé assorti.',
      adminComment:
        'Nouez le foulard sur la anse ou au poignet pour signer votre silhouette.',
      imageUrl: '/src/assets/images/accessories_luxury_edit_1796167769186.jpg',
      featured: 1,
    },
    {
      name: 'Cabas Atelier Bordeaux & Anse Or',
      category: 'Sacs à main',
      price: 64000,
      stock: 4,
      description:
        'Format trapèze structuré en cuir pleine fleur bordeaux profond, poignée hexagonale en laiton doré et pied de sac protecteur.',
      adminComment:
        'Série limitée TezoBoutique — pensé pour accueillir tablette, agenda et essentiels avec élégance.',
      imageUrl: '/src/assets/images/hero_tezou_boutique_1796167767944.jpg',
      featured: 0,
    },
    {
      name: 'Manchette Laiton Brossé Sculptée',
      category: 'Accessoires',
      price: 22000,
      stock: 15,
      description:
        'Bracelet manchette ouvert en laiton doré martelé à la main, finition satinée résistante à l’oxydation.',
      adminComment:
        'Léger et ajustable, il illumine instantanément une robe noire ou une chemise blanche.',
      imageUrl: '/src/assets/images/accessories_luxury_edit_1796167769186.jpg',
      featured: 0,
    },
  ];

  for (const item of initialProducts) {
    await exec.run(
      `INSERT INTO products (name, category, price, currency, stock, description, admin_comment, image_url, featured)
       VALUES (?, ?, ?, 'FCFA', ?, ?, ?, ?, ?)`,
      [
        item.name,
        item.category,
        item.price,
        item.stock,
        item.description,
        item.adminComment,
        item.imageUrl,
        item.featured,
      ]
    );
  }
}

export async function hasAnyAdmin(): Promise<boolean> {
  const row = await dbGet<{ count: number | string }>(
    "SELECT COUNT(*) as count FROM users WHERE role = 'admin'"
  );
  return Number(row?.count ?? 0) > 0;
}
