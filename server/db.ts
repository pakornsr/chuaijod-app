import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Category, MerchantRule, Transaction, AppSettings, ScanEngine } from '../src/types/index.js';
import { DEFAULT_CATEGORIES } from './categories.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, '../data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'slip-ledger.db');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('income', 'expense', 'transfer')),
    icon TEXT NOT NULL DEFAULT 'tag',
    color TEXT NOT NULL DEFAULT '#64748B',
    keywords TEXT NOT NULL DEFAULT '[]',
    is_default INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 100
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK(type IN ('income', 'expense', 'transfer')),
    amount REAL NOT NULL,
    title TEXT NOT NULL,
    category_id TEXT NOT NULL,
    transaction_date TEXT NOT NULL,
    transaction_time TEXT NOT NULL DEFAULT '00:00',
    bank TEXT NOT NULL DEFAULT '',
    sender TEXT NOT NULL DEFAULT '',
    recipient TEXT NOT NULL DEFAULT '',
    reference_id TEXT NOT NULL DEFAULT '',
    memo TEXT NOT NULL DEFAULT '',
    slip_image_url TEXT,
    source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('slip_ai', 'slip_ocr', 'manual')),
    confidence REAL,
    category_reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(transaction_date DESC, transaction_time DESC);
  CREATE INDEX IF NOT EXISTS idx_tx_ref ON transactions(reference_id);
  CREATE INDEX IF NOT EXISTS idx_tx_cat ON transactions(category_id);

  CREATE TABLE IF NOT EXISTS merchant_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pattern TEXT NOT NULL UNIQUE,
    category_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('income', 'expense', 'transfer')),
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

function migrateTablesForTransferType() {
  const needsUpgrade = (table: string) => {
    const row = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table) as { sql?: string } | undefined;
    return Boolean(row?.sql && !row.sql.includes("'transfer'"));
  };

  if (needsUpgrade('categories')) {
    db.exec(`
      BEGIN TRANSACTION;
      ALTER TABLE categories RENAME TO categories_old;
      CREATE TABLE categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL CHECK(type IN ('income', 'expense', 'transfer')),
        icon TEXT NOT NULL DEFAULT 'tag',
        color TEXT NOT NULL DEFAULT '#64748B',
        keywords TEXT NOT NULL DEFAULT '[]',
        is_default INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 100
      );
      INSERT INTO categories SELECT * FROM categories_old;
      DROP TABLE categories_old;
      COMMIT;
    `);
  }

  if (needsUpgrade('transactions')) {
    db.exec(`
      BEGIN TRANSACTION;
      ALTER TABLE transactions RENAME TO transactions_old;
      CREATE TABLE transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL CHECK(type IN ('income', 'expense', 'transfer')),
        amount REAL NOT NULL,
        title TEXT NOT NULL,
        category_id TEXT NOT NULL,
        transaction_date TEXT NOT NULL,
        transaction_time TEXT NOT NULL DEFAULT '00:00',
        bank TEXT NOT NULL DEFAULT '',
        sender TEXT NOT NULL DEFAULT '',
        recipient TEXT NOT NULL DEFAULT '',
        reference_id TEXT NOT NULL DEFAULT '',
        memo TEXT NOT NULL DEFAULT '',
        slip_image_url TEXT,
        source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('slip_ai', 'slip_ocr', 'manual')),
        confidence REAL,
        category_reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );
      INSERT INTO transactions SELECT * FROM transactions_old;
      DROP TABLE transactions_old;
      CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(transaction_date DESC, transaction_time DESC);
      CREATE INDEX IF NOT EXISTS idx_tx_ref ON transactions(reference_id);
      CREATE INDEX IF NOT EXISTS idx_tx_cat ON transactions(category_id);
      COMMIT;
    `);
  }

  if (needsUpgrade('merchant_rules')) {
    db.exec(`
      BEGIN TRANSACTION;
      ALTER TABLE merchant_rules RENAME TO merchant_rules_old;
      CREATE TABLE merchant_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pattern TEXT NOT NULL UNIQUE,
        category_id TEXT NOT NULL,
        type TEXT NOT NULL CHECK(type IN ('income', 'expense', 'transfer')),
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );
      INSERT INTO merchant_rules SELECT * FROM merchant_rules_old;
      DROP TABLE merchant_rules_old;
      COMMIT;
    `);
  }
}

migrateTablesForTransferType();

function seedDefaultCategories() {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO categories (id, name, type, icon, color, keywords, is_default, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const cat of DEFAULT_CATEGORIES) {
    insert.run(
      cat.id,
      cat.name,
      cat.type,
      cat.icon,
      cat.color,
      JSON.stringify(cat.keywords),
      cat.is_default ? 1 : 0,
      cat.sort_order
    );
  }
}

seedDefaultCategories();

// --- Settings helpers ---
export function getSettingRaw(key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setSettingRaw(key: string, value: string): void {
  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}

export function deleteSettingRaw(key: string): void {
  db.prepare('DELETE FROM settings WHERE key = ?').run(key);
}

export function getEffectiveGeminiKey(): { key: string | null; source: 'env' | 'settings' | 'none' } {
  const savedKey = getSettingRaw('gemini_api_key')?.trim();
  if (savedKey) return { key: savedKey, source: 'settings' };
  const envKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (envKey) return { key: envKey, source: 'env' };
  return { key: null, source: 'none' };
}

function maskKey(key: string | null): string {
  if (!key) return '';
  if (key.length <= 10) return '••••••••';
  return `${key.slice(0, 6)}••••••${key.slice(-4)}`;
}

export function getAppSettings(): AppSettings {
  const namesRaw = getSettingRaw('account_names');
  let account_names: string[] = [];
  if (namesRaw) {
    try {
      const parsed = JSON.parse(namesRaw);
      if (Array.isArray(parsed)) account_names = parsed.filter((s) => typeof s === 'string' && s.trim());
    } catch {
      account_names = [];
    }
  }

  const accNumsRaw = getSettingRaw('own_account_numbers');
  let own_account_numbers: string[] = [];
  if (accNumsRaw) {
    try {
      const parsed = JSON.parse(accNumsRaw);
      if (Array.isArray(parsed)) {
        own_account_numbers = parsed
          .map((s) => String(s ?? '').replace(/[^0-9]/g, ''))
          .filter((d) => d.length >= 3);
      }
    } catch {
      own_account_numbers = [];
    }
  }

  const preferred = (getSettingRaw('preferred_engine') as ScanEngine) || 'auto';
  const budgetRaw = getSettingRaw('monthly_budget');
  const monthly_budget = budgetRaw && !Number.isNaN(Number(budgetRaw)) && Number(budgetRaw) > 0 ? Number(budgetRaw) : null;
  const { key, source } = getEffectiveGeminiKey();

  return {
    account_names,
    own_account_numbers,
    has_gemini_key: Boolean(key),
    gemini_key_masked: maskKey(key),
    gemini_key_source: source,
    preferred_engine: preferred,
    monthly_budget,
  };
}

// --- Categories helpers ---
export function listCategories(): Category[] {
  const rows = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC').all() as Array<{
    id: string;
    name: string;
    type: 'income' | 'expense' | 'transfer';
    icon: string;
    color: string;
    keywords: string;
    is_default: number;
    sort_order: number;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    icon: r.icon,
    color: r.color,
    keywords: (() => {
      try {
        return JSON.parse(r.keywords);
      } catch {
        return [];
      }
    })(),
    is_default: r.is_default === 1,
    sort_order: r.sort_order,
  }));
}

export function listMerchantRules(): MerchantRule[] {
  return db
    .prepare('SELECT id, pattern, category_id, type, created_at FROM merchant_rules ORDER BY id DESC')
    .all() as unknown as MerchantRule[];
}

export function upsertMerchantRule(pattern: string, category_id: string, type: 'income' | 'expense' | 'transfer'): MerchantRule {
  const normalized = pattern.trim().toLowerCase();
  db.prepare(`
    INSERT INTO merchant_rules (pattern, category_id, type)
    VALUES (?, ?, ?)
    ON CONFLICT(pattern) DO UPDATE SET
      category_id = excluded.category_id,
      type = excluded.type
  `).run(normalized, category_id, type);
  return db
    .prepare('SELECT id, pattern, category_id, type, created_at FROM merchant_rules WHERE pattern = ?')
    .get(normalized) as unknown as MerchantRule;
}

export function deleteMerchantRule(id: number): void {
  db.prepare('DELETE FROM merchant_rules WHERE id = ?').run(id);
}

// --- Duplicate detection ---
export function findDuplicateTransaction(params: {
  reference_id?: string;
  amount?: number | null;
  transaction_date?: string;
  transaction_time?: string;
  recipient?: string;
}): Transaction | null {
  const ref = (params.reference_id || '').trim();
  if (ref.length >= 6) {
    const byRef = db
      .prepare('SELECT * FROM transactions WHERE reference_id = ? LIMIT 1')
      .get(ref) as unknown as Transaction | undefined;
    if (byRef) return byRef;
  }

  if (
    params.amount != null &&
    params.amount > 0 &&
    params.transaction_date &&
    params.transaction_time &&
    params.transaction_time !== '00:00'
  ) {
    const byFingerprint = db
      .prepare(
        `SELECT * FROM transactions
         WHERE ABS(amount - ?) < 0.01
           AND transaction_date = ?
           AND transaction_time = ?
         LIMIT 1`
      )
      .get(params.amount, params.transaction_date, params.transaction_time) as unknown as Transaction | undefined;
    if (byFingerprint) return byFingerprint;
  }

  return null;
}

export function mapTransactionRow(row: Record<string, unknown>): Transaction {
  return {
    id: Number(row.id),
    type: row.type as 'income' | 'expense' | 'transfer',
    amount: Number(row.amount),
    title: String(row.title ?? ''),
    category_id: String(row.category_id ?? ''),
    transaction_date: String(row.transaction_date ?? ''),
    transaction_time: String(row.transaction_time ?? '00:00'),
    bank: String(row.bank ?? ''),
    sender: String(row.sender ?? ''),
    recipient: String(row.recipient ?? ''),
    reference_id: String(row.reference_id ?? ''),
    memo: String(row.memo ?? ''),
    slip_image_url: row.slip_image_url ? String(row.slip_image_url) : null,
    source: (row.source as Transaction['source']) || 'manual',
    confidence: row.confidence != null ? Number(row.confidence) : null,
    category_reason: String(row.category_reason ?? ''),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}
