const now = () => new Date().toISOString();
const productFromRow = (row) => row ? { ...row, active: Boolean(row.active) } : null;
const orderFromRow = (row) => row ? { ...row, items: JSON.parse(row.items_json) } : null;

export function createStore(env) {
  const db = env.DB;

  async function findProduct(id) {
    return productFromRow(await db.prepare('SELECT * FROM products WHERE id = ?').bind(id).first());
  }

  async function findOrderByRazorpayId(razorpayOrderId) {
    return orderFromRow(await db.prepare('SELECT * FROM orders WHERE razorpay_order_id = ?').bind(razorpayOrderId).first());
  }

  async function listOrders(status = 'all') {
    const statement = status === 'all'
      ? db.prepare('SELECT * FROM orders ORDER BY created_at DESC')
      : db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC').bind(status);
    const { results = [] } = await statement.all();
    return results.map(orderFromRow);
  }

  return {
    async listProducts({ includeArchived = false } = {}) {
      const statement = includeArchived
        ? db.prepare('SELECT * FROM products ORDER BY sort_order, created_at DESC')
        : db.prepare('SELECT * FROM products WHERE active = 1 ORDER BY sort_order, created_at DESC');
      const { results = [] } = await statement.all();
      return results.map(productFromRow);
    },

    findProduct,

    async createProduct(product) {
      const id = `good-${crypto.randomUUID()}`;
      const createdAt = now();
      const { next = 0 } = await db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM products').first();
      await db.prepare(`
        INSERT INTO products
          (id, name, category, price, description, badge, artwork, symbol, format, active, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      `).bind(
        id,
        product.name,
        product.category,
        product.price,
        product.description,
        product.badge,
        product.artwork,
        product.symbol,
        product.format,
        next,
        createdAt,
        createdAt,
      ).run();
      return findProduct(id);
    },

    async updateProduct(id, product) {
      const result = await db.prepare(`
        UPDATE products SET
          name = ?, category = ?, price = ?, description = ?, badge = ?,
          artwork = ?, symbol = ?, format = ?, active = ?, updated_at = ?
        WHERE id = ?
      `).bind(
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
      ).run();
      return result.meta?.changes ? findProduct(id) : null;
    },

    async attachProductFile(id, { fileKey, fileName, fileSize, fileType }) {
      const result = await db.prepare(`
        UPDATE products SET
          file_key = ?, file_name = ?, file_size = ?, file_type = ?, updated_at = ?
        WHERE id = ?
      `).bind(fileKey, fileName, fileSize, fileType, now(), id).run();
      return result.meta?.changes ? findProduct(id) : null;
    },

    async archiveProduct(id) {
      const result = await db.prepare(
        'UPDATE products SET active = 0, updated_at = ? WHERE id = ? AND active = 1',
      ).bind(now(), id).run();
      return Boolean(result.meta?.changes);
    },

    async createOrder({ razorpayOrderId, amount, currency, customerName, customerEmail, items, downloadTokenHash }) {
      const id = crypto.randomUUID();
      await db.prepare(`
        INSERT INTO orders
          (id, razorpay_order_id, status, amount, currency, customer_name, customer_email, items_json, download_token_hash, created_at)
        VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id,
        razorpayOrderId,
        amount,
        currency,
        customerName,
        customerEmail,
        JSON.stringify(items),
        downloadTokenHash,
        now(),
      ).run();
      return findOrderByRazorpayId(razorpayOrderId);
    },

    findOrderByRazorpayId,

    async findOrderByDownloadToken(tokenHash) {
      return orderFromRow(await db.prepare('SELECT * FROM orders WHERE download_token_hash = ?').bind(tokenHash).first());
    },

    async markOrderPaid(razorpayOrderId, paymentId) {
      await db.prepare(`
        UPDATE orders
        SET status = 'paid', razorpay_payment_id = ?, paid_at = ?
        WHERE razorpay_order_id = ? AND status = 'pending'
      `).bind(paymentId, now(), razorpayOrderId).run();
      return findOrderByRazorpayId(razorpayOrderId);
    },

    listOrders,

    async fulfillOrder(id) {
      const result = await db.prepare(`
        UPDATE orders SET status = 'fulfilled', fulfilled_at = ?
        WHERE id = ? AND status = 'paid'
      `).bind(now(), id).run();
      return Boolean(result.meta?.changes);
    },

    async getDashboard() {
      const metrics = await db.prepare(`
        SELECT
          COUNT(CASE WHEN status IN ('paid', 'fulfilled') THEN 1 END) AS paid_orders,
          COALESCE(SUM(CASE WHEN status IN ('paid', 'fulfilled') THEN amount ELSE 0 END), 0) AS gross_sales,
          COUNT(CASE WHEN status = 'paid' THEN 1 END) AS awaiting_fulfillment,
          COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pending_payments
        FROM orders
      `).first();
      const { count: productCount } = await db.prepare(
        'SELECT COUNT(*) AS count FROM products WHERE active = 1',
      ).first();
      const { results: dailyRows = [] } = await db.prepare(`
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
        recentOrders: (await listOrders()).slice(0, 6),
      };
    },

    async findAdminSession(tokenHash, time) {
      return db.prepare('SELECT * FROM admin_sessions WHERE token_hash = ? AND expires_at > ?')
        .bind(tokenHash, time)
        .first();
    },

    async extendAdminSession(tokenHash, expiresAt) {
      await db.prepare('UPDATE admin_sessions SET expires_at = ? WHERE token_hash = ?')
        .bind(expiresAt, tokenHash)
        .run();
    },

    async createAdminSession(tokenHash, expiresAt) {
      await db.prepare('INSERT INTO admin_sessions (token_hash, expires_at, created_at) VALUES (?, ?, ?)')
        .bind(tokenHash, expiresAt, now())
        .run();
    },

    async deleteAdminSession(tokenHash) {
      await db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(tokenHash).run();
    },

    async findLoginAttempt(keyHash) {
      return db.prepare('SELECT attempts, window_started_at FROM admin_login_attempts WHERE key_hash = ?')
        .bind(keyHash)
        .first();
    },

    async recordLoginFailure(keyHash, timestamp, windowMilliseconds) {
      return db.prepare(`
        INSERT INTO admin_login_attempts (key_hash, attempts, window_started_at)
        VALUES (?, 1, ?)
        ON CONFLICT(key_hash) DO UPDATE SET
          attempts = CASE
            WHEN excluded.window_started_at - admin_login_attempts.window_started_at >= ? THEN 1
            ELSE admin_login_attempts.attempts + 1
          END,
          window_started_at = CASE
            WHEN excluded.window_started_at - admin_login_attempts.window_started_at >= ? THEN excluded.window_started_at
            ELSE admin_login_attempts.window_started_at
          END
        RETURNING attempts, window_started_at
      `).bind(keyHash, timestamp, windowMilliseconds, windowMilliseconds).first();
    },

    async clearLoginAttempt(keyHash) {
      await db.prepare('DELETE FROM admin_login_attempts WHERE key_hash = ?').bind(keyHash).run();
    },
  };
}
