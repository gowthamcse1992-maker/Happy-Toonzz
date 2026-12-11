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
  file_key TEXT,
  file_name TEXT,
  file_size INTEGER,
  file_type TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS products_active_order
  ON products (active, sort_order, created_at DESC);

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
  download_token_hash TEXT UNIQUE,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  fulfilled_at TEXT
);

CREATE INDEX IF NOT EXISTS orders_status_created
  ON orders (status, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS admin_sessions_expiry
  ON admin_sessions (expires_at);

CREATE TABLE IF NOT EXISTS admin_login_attempts (
  key_hash TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_started_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO products
  (id, name, category, price, description, badge, artwork, symbol, format, active, sort_order, created_at, updated_at)
VALUES
  ('studio-kit', 'AI Video Creator Field Guide', 'PDF Guides', 1499, 'A practical ebook for planning, generating and polishing your first AI videos.', 'START HERE', 'studio', '▶', 'PDF ebook', 1, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('type-foundry', 'AI Video Prompt Vault', 'Prompt Packs', 899, 'Reusable prompt frameworks for scenes, styles, camera moves, lighting and story.', 'PROMPT PACK', 'type', '✎', 'PDF prompt library', 1, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('daily-pages', 'AI Video Production Planner', 'Templates', 599, 'Planning pages for concepts, shots, generation passes and editing notes.', '', 'planner', '▤', 'Editable documents', 1, 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('field-notes', 'AI Video Workflow Playbook', 'PDF Guides', 749, 'A step-by-step reference for taking an AI video idea from brief to final cut.', 'CREATOR PICK', 'color', '↗', 'PDF guide', 1, 3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('social-canvas', 'Short-Form Video Script Vault', 'ZIP Bundles', 1099, 'Hooks, script structures and shot-list documents for short-form video projects.', '', 'social', '▧', 'ZIP · scripts & docs', 1, 4, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('tiny-business', 'AI Video Creator Skills Pack', 'ZIP Bundles', 1299, 'A compressed collection of creator skill files, checklists and reusable workflows.', '', 'business', '✳', 'ZIP · skills & resources', 1, 5, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
