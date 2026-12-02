import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const rawDbName = process.env.DB_NAME || 'tezouB';
const safeDbName = rawDbName.replace(/[^a-zA-Z0-9_-]/g, '') || 'tezouB';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const dbPath = path.join(dataDir, `${safeDbName}.db`);
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function initDatabase(): void {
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
  `);

  syncEnvAdmin();
  seedInitialCatalog();
}

function syncEnvAdmin(): void {
  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envPassword = process.env.ADMIN_PASSWORD;
  if (!envEmail || !envPassword) {
    return;
  }

  const hash = bcrypt.hashSync(envPassword, 12);
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(envEmail) as { id: number } | undefined;
  if (existing) {
    db.prepare('UPDATE users SET password_hash = ?, role = ? WHERE id = ?').run(hash, 'admin', existing.id);
  } else {
    db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)').run(
      'Anne-Marie Tezou',
      envEmail,
      hash,
      'admin'
    );
  }
}

function seedInitialCatalog(): void {
  const row = db.prepare('SELECT COUNT(*) as count FROM products').get() as { count: number };
  if (row.count > 0) {
    return;
  }

  const insertProduct = db.prepare(`
    INSERT INTO products (name, category, price, currency, stock, description, admin_comment, image_url, featured)
    VALUES (?, ?, ?, 'FCFA', ?, ?, ?, ?, ?)
  `);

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
    insertProduct.run(
      item.name,
      item.category,
      item.price,
      item.stock,
      item.description,
      item.adminComment,
      item.imageUrl,
      item.featured
    );
  }
}

export function hasAnyAdmin(): boolean {
  const row = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get() as { count: number };
  return row.count > 0;
}
