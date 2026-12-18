// Idempotent schema. Runs once per cold start under an advisory lock.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS orgs (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  sector text NOT NULL DEFAULT 'Avtomobil ehtiyat hissələri',
  legal_name text NOT NULL DEFAULT '',
  voen text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  receipt_note text NOT NULL DEFAULT '',
  low_stock_default int NOT NULL DEFAULT 5,
  tz text NOT NULL DEFAULT 'Asia/Baku',
  next_receipt_no bigint NOT NULL DEFAULT 1,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  name text NOT NULL,
  password_hash text NOT NULL,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users (lower(email));
CREATE TABLE IF NOT EXISTS memberships (
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','manager','cashier')),
  store_ids uuid[],
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE TABLE IF NOT EXISTS invites (
  id uuid PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('manager','cashier')),
  store_ids uuid[],
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS stores (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name text NOT NULL,
  brand text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stores_org_idx ON stores (org_id);
CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name text NOT NULL,
  sector text NOT NULL DEFAULT '',
  cat text NOT NULL DEFAULT '',
  brand text NOT NULL DEFAULT '',
  sku text NOT NULL DEFAULT '',
  barcode text NOT NULL DEFAULT '',
  oem text NOT NULL DEFAULT '',
  fit text NOT NULL DEFAULT '',
  bin text NOT NULL DEFAULT '',
  cost numeric(14,2) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  price numeric(14,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  stock int NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock int CHECK (min_stock IS NULL OR min_stock >= 0),
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS products_store_idx ON products (org_id, store_id);
CREATE INDEX IF NOT EXISTS products_barcode_idx ON products (org_id, barcode) WHERE barcode <> '';
CREATE INDEX IF NOT EXISTS products_sku_idx ON products (org_id, lower(sku)) WHERE sku <> '';
CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customers_org_idx ON customers (org_id);
CREATE TABLE IF NOT EXISTS sales (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  receipt_no bigint NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  subtotal numeric(14,2) NOT NULL,
  discount numeric(14,2) NOT NULL DEFAULT 0,
  total numeric(14,2) NOT NULL,
  cost numeric(14,2) NOT NULL,
  returned_total numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','partially_returned','returned'))
);
CREATE INDEX IF NOT EXISTS sales_org_at_idx ON sales (org_id, at DESC);
CREATE INDEX IF NOT EXISTS sales_store_at_idx ON sales (store_id, at DESC);
CREATE TABLE IF NOT EXISTS sale_items (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  org_id uuid NOT NULL,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  name text NOT NULL,
  brand text NOT NULL DEFAULT '',
  sku text NOT NULL DEFAULT '',
  qty int NOT NULL CHECK (qty > 0),
  price numeric(14,2) NOT NULL,
  discount numeric(14,2) NOT NULL DEFAULT 0,
  total numeric(14,2) NOT NULL,
  cost numeric(14,2) NOT NULL,
  returned_qty int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sale_items_sale_idx ON sale_items (sale_id);
CREATE TABLE IF NOT EXISTS sale_payments (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  org_id uuid NOT NULL,
  method text NOT NULL CHECK (method IN ('cash','card','credit')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0)
);
CREATE INDEX IF NOT EXISTS sale_payments_sale_idx ON sale_payments (sale_id);
CREATE TABLE IF NOT EXISTS returns (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  total numeric(14,2) NOT NULL,
  cost numeric(14,2) NOT NULL,
  refund_method text NOT NULL CHECK (refund_method IN ('cash','card','credit')),
  note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS returns_org_at_idx ON returns (org_id, at DESC);
CREATE TABLE IF NOT EXISTS return_items (
  id uuid PRIMARY KEY,
  return_id uuid NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
  org_id uuid NOT NULL,
  sale_item_id uuid NOT NULL REFERENCES sale_items(id) ON DELETE CASCADE,
  product_id uuid,
  brand text NOT NULL DEFAULT '',
  qty int NOT NULL CHECK (qty > 0),
  amount numeric(14,2) NOT NULL,
  cost numeric(14,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS return_items_return_idx ON return_items (return_id);
CREATE TABLE IF NOT EXISTS customer_ledger (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  store_id uuid REFERENCES stores(id) ON DELETE SET NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  type text NOT NULL CHECK (type IN ('sale','payment','return')),
  amount numeric(14,2) NOT NULL,
  method text NOT NULL DEFAULT '',
  sale_id uuid,
  note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS customer_ledger_idx ON customer_ledger (org_id, customer_id, at DESC);
CREATE TABLE IF NOT EXISTS suppliers (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS purchases (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  doc_no text NOT NULL DEFAULT '',
  total numeric(14,2) NOT NULL,
  paid numeric(14,2) NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS purchases_org_at_idx ON purchases (org_id, at DESC);
CREATE TABLE IF NOT EXISTS purchase_items (
  id uuid PRIMARY KEY,
  purchase_id uuid NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  org_id uuid NOT NULL,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  name text NOT NULL,
  qty int NOT NULL CHECK (qty > 0),
  cost numeric(14,2) NOT NULL
);
CREATE TABLE IF NOT EXISTS supplier_ledger (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  type text NOT NULL CHECK (type IN ('purchase','payment')),
  amount numeric(14,2) NOT NULL,
  method text NOT NULL DEFAULT '',
  purchase_id uuid,
  note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS supplier_ledger_idx ON supplier_ledger (org_id, supplier_id, at DESC);
CREATE TABLE IF NOT EXISTS moves (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL,
  type text NOT NULL,
  delta int NOT NULL,
  stock_after int NOT NULL,
  note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS moves_org_at_idx ON moves (org_id, at DESC);
CREATE TABLE IF NOT EXISTS expenses (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  category text NOT NULL,
  note text NOT NULL DEFAULT '',
  amount numeric(14,2) NOT NULL CHECK (amount > 0)
);
CREATE INDEX IF NOT EXISTS expenses_org_at_idx ON expenses (org_id, at DESC);
CREATE TABLE IF NOT EXISTS imports (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  file text NOT NULL,
  added int NOT NULL,
  updated int NOT NULL,
  skipped int NOT NULL
);
CREATE TABLE IF NOT EXISTS import_mappings (
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  signature text NOT NULL,
  mapping jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, signature)
);
CREATE TABLE IF NOT EXISTS catalog_parts (
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  key text NOT NULL,
  data jsonb NOT NULL,
  PRIMARY KEY (org_id, key)
);
CREATE TABLE IF NOT EXISTS rate_limits (
  key text PRIMARY KEY,
  count int NOT NULL,
  window_start timestamptz NOT NULL
);
`;
