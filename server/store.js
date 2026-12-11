import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { products as starterProducts } from './catalog.js';

const databasePath = resolve(process.env.DB_PATH || 'data/store.sqlite');
mkdirSync(dirname(databasePath), { recursive: true });

export const database = new DatabaseSync(databasePath);
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price INTEGER NOT NULL,
    description TEXT NOT NULL,
    badge TEXT NOT NULL DEFAULT '',
    artwork TEXT NOT NULL,
    symbol TEXT NOT NULL,
    format TEXT NOT NULL,
    file_path TEXT,
    file_name TEXT,
    file_size INTEGER,
    file_type TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    razorpay_order_id TEXT NOT NULL UNIQUE,
    razorpay_payment_id TEXT UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'fulfilled')),
    amount INTEGER NOT NULL,
    currency TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    items_json TEXT NOT NULL,
    download_token_hash TEXT,
    created_at TEXT NOT NULL,
    paid_at TEXT,
    fulfilled_at TEXT
  );
`);

function addColumnIfMissing(table, column, definition) {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

addColumnIfMissing('products', 'file_path', 'TEXT');
addColumnIfMissing('products', 'file_name', 'TEXT');
addColumnIfMissing('products', 'file_size', 'INTEGER');
addColumnIfMissing('products', 'file_type', 'TEXT');
addColumnIfMissing('orders', 'download_token_hash', 'TEXT');

const now = () => new Date().toISOString();
const productFromRow = (row) => row ? { ...row, active: Boolean(row.active) } : null;
const orderFromRow = (row) => row ? { ...row, items: JSON.parse(row.items_json) } : null;

const seedProduct = database.prepare(`
  INSERT OR IGNORE INTO products
    (id, name, category, price, description, badge, artwork, symbol, format, active, sort_order, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
`);
const migrateSeedProduct = database.prepare(`
  UPDATE products SET
    name = ?, category = ?, price = ?, description = ?, badge = ?,
    artwork = ?, symbol = ?, format = ?, updated_at = ?
  WHERE id = ? AND name = ? AND category = ? AND price = ?
    AND description = ? AND badge = ? AND artwork = ? AND symbol = ? AND format = ?
`);
const previousStarterProducts = [
  { id: 'studio-kit', name: 'The Studio Starter Kit', category: 'Templates', price: 1499, description: 'A thoughtfully designed Notion workspace for your creative business.', badge: 'BESTSELLER', artwork: 'studio', symbol: '✳', format: 'Notion template' },
  { id: 'type-foundry', name: 'Type Foundry Vol. 01', category: 'Design', price: 899, description: 'A playful collection of 24 display lettering presets for your next idea.', badge: 'NEW', artwork: 'type', symbol: 'Aa', format: '24 digital assets' },
  { id: 'daily-pages', name: 'A Softer Kind of Planner', category: 'Templates', price: 599, description: 'Printable daily pages to make a little room for what matters.', badge: '', artwork: 'planner', symbol: '☼', format: 'Printable PDF' },
  { id: 'field-notes', name: 'Field Notes: Color', category: 'Guides', price: 749, description: 'A practical, visual guide to building color palettes with feeling.', badge: 'STAFF PICK', artwork: 'color', symbol: '●', format: 'Digital guide' },
  { id: 'social-canvas', name: 'The Social Canvas Pack', category: 'Design', price: 1099, description: 'Scroll-stopping, easy-to-edit layouts for your little corner online.', badge: '', artwork: 'social', symbol: '▧', format: '60 editable templates' },
  { id: 'tiny-business', name: 'Tiny Business, Big Heart', category: 'Guides', price: 1299, description: 'A no-fluff field guide to getting your independent business moving.', badge: '', artwork: 'business', symbol: '↗', format: 'eBook + worksheets' },
];
const previousStarterById = new Map(previousStarterProducts.map((product) => [product.id, product]));
const timestamp = now();
database.exec('BEGIN');
try {
  starterProducts.forEach((product, index) => {
    seedProduct.run(
      product.id,
      product.name,
      product.category,
      product.price,
      product.description,
      product.badge,
      product.artwork,
      product.symbol,
      product.format,
      index,
      timestamp,
      timestamp,
    );
    const previousProduct = previousStarterById.get(product.id);
    if (previousProduct) {
      migrateSeedProduct.run(
        product.name,
        product.category,
        product.price,
        product.description,
        product.badge,
        product.artwork,
        product.symbol,
        product.format,
        timestamp,
        previousProduct.id,
        previousProduct.name,
        previousProduct.category,
        previousProduct.price,
        previousProduct.description,
        previousProduct.badge,
        previousProduct.artwork,
        previousProduct.symbol,
        previousProduct.format,
      );
    }
  });
  database.exec('COMMIT');
} catch (error) {
  database.exec('ROLLBACK');
  throw error;
}

export function listProducts({ includeArchived = false } = {}) {
  const rows = includeArchived
    ? database.prepare('SELECT * FROM products ORDER BY sort_order, created_at DESC').all()
    : database.prepare('SELECT * FROM products WHERE active = 1 ORDER BY sort_order, created_at DESC').all();
  return rows.map(productFromRow);
}

export function findProduct(id) {
  return productFromRow(database.prepare('SELECT * FROM products WHERE id = ?').get(id));
}

export function createProduct(product) {
  const id = `good-${randomUUID()}`;
  const createdAt = now();
  const nextSort = database.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM products').get().next;
  database.prepare(`
    INSERT INTO products
      (id, name, category, price, description, badge, artwork, symbol, format, active, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).run(
    id,
    product.name,
    product.category,
    product.price,
    product.description,
    product.badge,
    product.artwork,
    product.symbol,
    product.format,
    nextSort,
    createdAt,
    createdAt,
  );
  return findProduct(id);
}

export function updateProduct(id, product) {
  const result = database.prepare(`
    UPDATE products SET
      name = ?, category = ?, price = ?, description = ?, badge = ?,
      artwork = ?, symbol = ?, format = ?, active = ?, updated_at = ?
    WHERE id = ?
  `).run(
    product.name,
    product.category,
    product.price,
    product.description,
    product.badge,
    product.artwork,
    product.symbol,
    product.format,
    product.active ? 1 : 0,
    now(),
    id,
  );
  return result.changes ? findProduct(id) : null;
}

export function attachProductFile(id, { filePath, fileName, fileSize, fileType }) {
  const result = database.prepare(`
    UPDATE products SET
      file_path = ?, file_name = ?, file_size = ?, file_type = ?, updated_at = ?
    WHERE id = ?
  `).run(filePath, fileName, fileSize, fileType, now(), id);
  return result.changes ? findProduct(id) : null;
}

export function archiveProduct(id) {
  const result = database.prepare('UPDATE products SET active = 0, updated_at = ? WHERE id = ? AND active = 1').run(now(), id);
  return result.changes > 0;
}

export function createOrder({ razorpayOrderId, amount, customerName, customerEmail, items, downloadTokenHash }) {
  const id = randomUUID();
  database.prepare(`
    INSERT INTO orders
      (id, razorpay_order_id, status, amount, currency, customer_name, customer_email, items_json, download_token_hash, created_at)
    VALUES (?, ?, 'pending', ?, 'INR', ?, ?, ?, ?, ?)
  `).run(id, razorpayOrderId, amount, customerName, customerEmail, JSON.stringify(items), downloadTokenHash, now());
  return findOrderByRazorpayId(razorpayOrderId);
}

export function findOrderByRazorpayId(razorpayOrderId) {
  return orderFromRow(database.prepare('SELECT * FROM orders WHERE razorpay_order_id = ?').get(razorpayOrderId));
}

export function findOrderByDownloadToken(tokenHash) {
  return orderFromRow(database.prepare('SELECT * FROM orders WHERE download_token_hash = ?').get(tokenHash));
}

export function markOrderPaid(razorpayOrderId, paymentId) {
  database.prepare(`
    UPDATE orders
    SET status = 'paid', razorpay_payment_id = ?, paid_at = ?
    WHERE razorpay_order_id = ? AND status = 'pending'
  `).run(paymentId, now(), razorpayOrderId);
  return findOrderByRazorpayId(razorpayOrderId);
}

export function listOrders(status = 'all') {
  const rows = status === 'all'
    ? database.prepare('SELECT * FROM orders ORDER BY created_at DESC').all()
    : database.prepare('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC').all(status);
  return rows.map(orderFromRow);
}

export function fulfillOrder(id) {
  const result = database.prepare(`
    UPDATE orders SET status = 'fulfilled', fulfilled_at = ?
    WHERE id = ? AND status = 'paid'
  `).run(now(), id);
  return result.changes > 0;
}

export function getDashboard() {
  const metrics = database.prepare(`
    SELECT
      COUNT(CASE WHEN status IN ('paid', 'fulfilled') THEN 1 END) AS paid_orders,
      COALESCE(SUM(CASE WHEN status IN ('paid', 'fulfilled') THEN amount ELSE 0 END), 0) AS gross_sales,
      COUNT(CASE WHEN status = 'paid' THEN 1 END) AS awaiting_fulfillment,
      COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pending_payments
    FROM orders
  `).get();
  const productCount = database.prepare('SELECT COUNT(*) AS count FROM products WHERE active = 1').get().count;
  const dailyRows = database.prepare(`
    SELECT date(paid_at) AS day, SUM(amount) AS sales
    FROM orders
    WHERE paid_at >= date('now', '-6 days')
    GROUP BY date(paid_at)
  `).all();
  const salesByDay = new Map(dailyRows.map((row) => [row.day, row.sales]));
  const dailySales = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() - (6 - index));
    const day = date.toISOString().slice(0, 10);
    return { day, sales: salesByDay.get(day) || 0 };
  });
  return {
    metrics: { ...metrics, active_products: productCount },
    dailySales,
    recentOrders: listOrders().slice(0, 6),
  };
}
