import type {
  AlbumSyncConfig,
  AppSettings,
  Category,
  CategoryBreakdownItem,
  DailySeriesPoint,
  DashboardSummary,
  MerchantRule,
  ScanEngine,
  Transaction,
  TransactionType,
} from '../types';
import { DEFAULT_CATEGORIES } from './defaultCategories';
import { getTodayBangkokISO } from './format';
import { classifySlipPrecise, detectSelfTransfer, normalizeAccountDigits } from './thaiSlipParser';

const KEYS = {
  TRANSACTIONS: 'slipnote_v1_transactions',
  CATEGORIES: 'slipnote_v1_categories',
  RULES: 'slipnote_v1_rules',
  SETTINGS: 'slipnote_v1_settings',
  ALBUM_CONFIG: 'slipnote_v1_album_config',
  SCANNED_MEDIA: 'slipnote_v1_scanned_media',
  NEXT_TX_ID: 'slipnote_v1_next_tx_id',
  NEXT_RULE_ID: 'slipnote_v1_next_rule_id',
  RECAT_MIGRATION_V2: 'slipnote_v2_recat_bills_fix',
};

interface StoredSettings {
  account_names: string[];
  own_account_numbers: string[];
  gemini_api_key: string;
  preferred_engine: ScanEngine;
  monthly_budget: number | null;
}

export type ScannedMediaOutcome =
  | 'saved'
  | 'skipped_not_slip'
  | 'skipped_duplicate'
  | 'skipped_self_transfer'
  | 'dismissed';

export interface ScannedMediaRecord {
  mediaId: string;
  outcome: ScannedMediaOutcome;
  scannedAt: string;
  transactionId?: number;
}

// --- IndexedDB for slip image blobs (avoids 5MB localStorage limit on Android) ---
const IDB_NAME = 'slipnote_media_db';
const IDB_STORE = 'slips';

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSlipDataUrlToIdb(id: string, dataUrl: string): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(dataUrl, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // non-fatal
  }
}

export async function getSlipDataUrlFromIdb(id: string): Promise<string | null> {
  try {
    const db = await openMediaDb();
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteSlipDataUrlFromIdb(id: string): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function compressFileToDataUrl(file: File, maxDim = 960, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas unavailable'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value));
}

function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 10) return '••••••••';
  return `${key.slice(0, 6)}••••••${key.slice(-4)}`;
}

// --- Album Sync Config & Scanned Media Tracking (used on both Android & Web) ---
export function getAlbumSyncConfig(): AlbumSyncConfig {
  const defaults: AlbumSyncConfig = {
    watchedBucketIds: [],
    autoScanOnOpen: true,
    autoSaveHighConfidence: false,
    skipSelfTransfers: true,
    lookbackDays: 0,
    lastSyncAt: null,
  };
  return { ...defaults, ...readJson<Partial<AlbumSyncConfig>>(KEYS.ALBUM_CONFIG, {}) };
}

export function saveAlbumSyncConfig(patch: Partial<AlbumSyncConfig>): AlbumSyncConfig {
  const next = { ...getAlbumSyncConfig(), ...patch };
  writeJson(KEYS.ALBUM_CONFIG, next);
  return next;
}

export function getScannedMediaMap(): Record<string, ScannedMediaRecord> {
  return readJson<Record<string, ScannedMediaRecord>>(KEYS.SCANNED_MEDIA, {});
}

export function markMediaScanned(
  mediaId: string,
  outcome: ScannedMediaOutcome,
  transactionId?: number
): void {
  const map = getScannedMediaMap();
  map[mediaId] = {
    mediaId,
    outcome,
    scannedAt: new Date().toISOString(),
    transactionId,
  };
  writeJson(KEYS.SCANNED_MEDIA, map);
}

export function clearScannedMediaHistory(): void {
  localStorage.removeItem(KEYS.SCANNED_MEDIA);
}

// --- Standalone On-Device Store (Android Native Mode) ---
export const localStore = {
  getRawSettings(): StoredSettings {
    const raw = readJson<Partial<StoredSettings>>(KEYS.SETTINGS, {});
    return {
      account_names: Array.isArray(raw.account_names) ? raw.account_names : [],
      own_account_numbers: Array.isArray(raw.own_account_numbers) ? raw.own_account_numbers : [],
      gemini_api_key: typeof raw.gemini_api_key === 'string' ? raw.gemini_api_key : '',
      preferred_engine: raw.preferred_engine || 'auto',
      monthly_budget: raw.monthly_budget ?? null,
    };
  },

  getSettings(): AppSettings {
    const s = this.getRawSettings();
    const key = s.gemini_api_key.trim();
    return {
      account_names: s.account_names || [],
      own_account_numbers: s.own_account_numbers || [],
      has_gemini_key: Boolean(key),
      gemini_key_masked: maskKey(key),
      gemini_key_source: key ? 'settings' : 'none',
      preferred_engine: s.preferred_engine || 'auto',
      monthly_budget: s.monthly_budget ?? null,
    };
  },

  updateSettings(payload: {
    account_names?: string[];
    own_account_numbers?: string[];
    gemini_api_key?: string;
    clear_gemini_key?: boolean;
    preferred_engine?: ScanEngine;
    monthly_budget?: number | null;
  }): AppSettings {
    const cur = this.getRawSettings();
    if (Array.isArray(payload.account_names)) cur.account_names = payload.account_names;
    if (Array.isArray(payload.own_account_numbers)) {
      cur.own_account_numbers = Array.from(
        new Set(payload.own_account_numbers.map(normalizeAccountDigits).filter((d) => d.length >= 3))
      );
    }
    if (payload.clear_gemini_key) cur.gemini_api_key = '';
    else if (typeof payload.gemini_api_key === 'string' && payload.gemini_api_key.trim()) {
      cur.gemini_api_key = payload.gemini_api_key.trim();
    }
    if (payload.preferred_engine) cur.preferred_engine = payload.preferred_engine;
    if (payload.monthly_budget !== undefined) {
      cur.monthly_budget =
        payload.monthly_budget && payload.monthly_budget > 0 ? Number(payload.monthly_budget) : null;
    }
    writeJson(KEYS.SETTINGS, cur);
    return this.getSettings();
  },

  reclassifySelfTransfers(): number {
    const settings = this.getRawSettings();
    const list = this.getTransactionsRaw();
    let changed = 0;
    const next = list.map((tx) => {
      if (tx.type === 'transfer') return tx;
      const check = detectSelfTransfer({
        sender: tx.sender,
        recipient: tx.recipient,
        memo: tx.memo,
        rawText: `${tx.title} ${tx.memo}`,
        accountNames: settings.account_names,
        ownAccountNumbers: settings.own_account_numbers,
      });
      if (check.isSelfTransfer) {
        changed += 1;
        return {
          ...tx,
          type: 'transfer' as TransactionType,
          category_id: 'self_transfer',
          category_reason: check.reason,
          updated_at: new Date().toISOString(),
        };
      }
      return tx;
    });
    if (changed > 0) writeJson(KEYS.TRANSACTIONS, next);
    return changed;
  },

  getCategories(): Category[] {
    const stored = readJson<Category[] | null>(KEYS.CATEGORIES, null);
    if (!stored || stored.length === 0) {
      writeJson(KEYS.CATEGORIES, DEFAULT_CATEGORIES);
      return [...DEFAULT_CATEGORIES];
    }
    // Auto-migrate: add new default categories & refresh default category keywords on upgrades
    let mutated = false;
    const defMap = new Map(DEFAULT_CATEGORIES.map((d) => [d.id, d]));
    const next = stored.map((c) => {
      const def = c.is_default ? defMap.get(c.id) : undefined;
      if (def && JSON.stringify(c.keywords) !== JSON.stringify(def.keywords)) {
        mutated = true;
        return { ...c, keywords: def.keywords, icon: def.icon };
      }
      return c;
    });
    for (const def of DEFAULT_CATEGORIES) {
      if (!next.some((c) => c.id === def.id)) {
        next.push(def);
        mutated = true;
      }
    }
    if (mutated) writeJson(KEYS.CATEGORIES, next);
    return next;
  },

  createCategory(payload: {
    name: string;
    type: TransactionType;
    icon: string;
    color: string;
    keywords: string[];
  }): Category {
    const list = this.getCategories();
    const created: Category = {
      id: `custom_${Date.now().toString(36)}`,
      name: payload.name.trim(),
      type: payload.type,
      icon: payload.icon || 'tag',
      color: payload.color || '#64748B',
      keywords: payload.keywords,
      is_default: false,
      sort_order: 99,
    };
    writeJson(KEYS.CATEGORIES, [...list, created]);
    return created;
  },

  deleteCategory(id: string): void {
    const list = this.getCategories();
    const target = list.find((c) => c.id === id);
    if (!target || target.is_default) return;
    const fallback =
      target.type === 'income'
        ? 'other_income'
        : target.type === 'transfer'
          ? 'self_transfer'
          : 'other_expense';
    const txs = this.getTransactionsRaw().map((t) =>
      t.category_id === id ? { ...t, category_id: fallback } : t
    );
    writeJson(KEYS.TRANSACTIONS, txs);
    writeJson(
      KEYS.CATEGORIES,
      list.filter((c) => c.id !== id)
    );
  },

  getRules(): MerchantRule[] {
    return readJson<MerchantRule[]>(KEYS.RULES, []);
  },

  createRule(payload: { pattern: string; category_id: string; type: TransactionType }): MerchantRule {
    const normalized = payload.pattern.trim().toLowerCase();
    const rules = this.getRules();
    const existing = rules.find((r) => r.pattern === normalized);
    if (existing) {
      existing.category_id = payload.category_id;
      existing.type = payload.type;
      writeJson(KEYS.RULES, rules);
      return existing;
    }
    const nextId = readJson<number>(KEYS.NEXT_RULE_ID, 1);
    writeJson(KEYS.NEXT_RULE_ID, nextId + 1);
    const created: MerchantRule = {
      id: nextId,
      pattern: normalized,
      category_id: payload.category_id,
      type: payload.type,
      created_at: new Date().toISOString(),
    };
    writeJson(KEYS.RULES, [created, ...rules]);
    return created;
  },

  deleteRule(id: number): void {
    writeJson(
      KEYS.RULES,
      this.getRules().filter((r) => r.id !== id)
    );
  },

  recategorizeSlips(onlyLegacyBuggy = false): number {
    const settings = this.getRawSettings();
    const categories = this.getCategories();
    const rules = this.getRules();
    const list = readJson<Transaction[]>(KEYS.TRANSACTIONS, []);
    const legacyBuggyRe =
      /(พบ\s*"(?:บิล|or|nt|ot|สอบ|วัด|วิน|ชา|หมอ|bar|mk|true|uob|sso|tot|ais|mea|pea|aia|tungngern|ถุงเงิน)"|พบคำว่า\s*"จ่ายบิล")/i;

    let changed = 0;
    const next = list.map((tx) => {
      if (tx.source === 'manual') return tx;
      if (onlyLegacyBuggy && !legacyBuggyRe.test(tx.category_reason || '')) return tx;

      const classified = classifySlipPrecise({
        sender: tx.sender,
        recipient: tx.recipient || tx.title,
        memo: tx.memo,
        rawText: '',
        bank: tx.bank,
        categories,
        merchantRules: rules,
        accountNames: settings.account_names,
        ownAccountNumbers: settings.own_account_numbers,
      });

      const nextType = tx.type === 'transfer' ? 'transfer' : classified.type;
      const nextCatId =
        nextType === 'transfer'
          ? 'self_transfer'
          : classified.type === nextType
            ? classified.category_id
            : nextType === 'income'
              ? 'other_income'
              : 'other_expense';

      if (tx.category_id !== nextCatId || tx.type !== nextType || onlyLegacyBuggy) {
        changed += 1;
        return {
          ...tx,
          type: nextType,
          category_id: nextCatId,
          category_reason: classified.reasoning,
          updated_at: new Date().toISOString(),
        };
      }
      return tx;
    });

    if (changed > 0) writeJson(KEYS.TRANSACTIONS, next);
    return changed;
  },

  getTransactionsRaw(): Transaction[] {
    // One-time safe migration: automatically repair old transactions misclassified by legacy broad keywords (e.g. "จ่ายบิล" -> bills)
    if (!localStorage.getItem(KEYS.RECAT_MIGRATION_V2)) {
      localStorage.setItem(KEYS.RECAT_MIGRATION_V2, '1');
      try {
        this.recategorizeSlips(true);
      } catch {
        // non-fatal
      }
    }
    return readJson<Transaction[]>(KEYS.TRANSACTIONS, []);
  },

  async resolveSlipImageUrl(tx: Transaction): Promise<Transaction> {
    if (tx.slip_image_url && tx.slip_image_url.startsWith('idb://')) {
      const key = tx.slip_image_url.slice(6);
      const dataUrl = await getSlipDataUrlFromIdb(key);
      return { ...tx, slip_image_url: dataUrl };
    }
    return tx;
  },

  async getTransactions(filters?: {
    type?: string;
    category_id?: string;
    q?: string;
    start_date?: string;
    end_date?: string;
    has_slip?: boolean;
    limit?: number;
  }): Promise<Transaction[]> {
    let list = this.getTransactionsRaw();
    if (filters?.type === 'income' || filters?.type === 'expense' || filters?.type === 'transfer') {
      list = list.filter((t) => t.type === filters.type);
    }
    if (filters?.category_id && filters.category_id !== 'all') {
      list = list.filter((t) => t.category_id === filters.category_id);
    }
    if (filters?.start_date) {
      list = list.filter((t) => t.transaction_date >= filters.start_date!);
    }
    if (filters?.end_date) {
      list = list.filter((t) => t.transaction_date <= filters.end_date!);
    }
    if (filters?.has_slip) {
      list = list.filter((t) => Boolean(t.slip_image_url));
    }
    if (filters?.q?.trim()) {
      const q = filters.q.trim().toLowerCase();
      list = list.filter((t) =>
        `${t.title} ${t.recipient} ${t.sender} ${t.memo} ${t.bank} ${t.reference_id}`
          .toLowerCase()
          .includes(q)
      );
    }
    list.sort((a, b) => {
      const d = b.transaction_date.localeCompare(a.transaction_date);
      if (d !== 0) return d;
      const tm = b.transaction_time.localeCompare(a.transaction_time);
      if (tm !== 0) return tm;
      return b.id - a.id;
    });
    const sliced = list.slice(0, filters?.limit || 500);
    return Promise.all(sliced.map((t) => this.resolveSlipImageUrl(t)));
  },

  findDuplicate(params: {
    reference_id?: string;
    amount?: number | null;
    transaction_date?: string;
    transaction_time?: string;
  }): Transaction | null {
    const list = this.getTransactionsRaw();
    const ref = (params.reference_id || '').trim();
    if (ref.length >= 6) {
      const byRef = list.find((t) => t.reference_id === ref);
      if (byRef) return byRef;
    }
    if (
      params.amount != null &&
      params.amount > 0 &&
      params.transaction_date &&
      params.transaction_time &&
      params.transaction_time !== '00:00'
    ) {
      const byFp = list.find(
        (t) =>
          Math.abs(t.amount - params.amount!) < 0.01 &&
          t.transaction_date === params.transaction_date &&
          t.transaction_time === params.transaction_time
      );
      if (byFp) return byFp;
    }
    return null;
  },

  async createTransaction(payload: {
    type: TransactionType;
    amount: number;
    title: string;
    category_id: string;
    transaction_date: string;
    transaction_time: string;
    bank?: string;
    sender?: string;
    recipient?: string;
    reference_id?: string;
    memo?: string;
    slip_image_url?: string | null;
    source?: 'slip_ai' | 'slip_ocr' | 'manual';
    confidence?: number | null;
    category_reason?: string;
    remember_rule?: boolean | string;
  }): Promise<Transaction> {
    const nextId = readJson<number>(KEYS.NEXT_TX_ID, 1);
    writeJson(KEYS.NEXT_TX_ID, nextId + 1);

    let storedSlipRef: string | null = payload.slip_image_url || null;
    if (storedSlipRef && storedSlipRef.startsWith('data:image/')) {
      const idbKey = `slip_${nextId}_${Date.now()}`;
      await saveSlipDataUrlToIdb(idbKey, storedSlipRef);
      storedSlipRef = `idb://${idbKey}`;
    }

    const nowIso = new Date().toISOString();
    const created: Transaction = {
      id: nextId,
      type: payload.type,
      amount: Math.round(Number(payload.amount) * 100) / 100,
      title: payload.title.trim() || 'รายการ',
      category_id: payload.category_id,
      transaction_date: payload.transaction_date || getTodayBangkokISO(),
      transaction_time: payload.transaction_time || '00:00',
      bank: (payload.bank || '').trim(),
      sender: (payload.sender || '').trim(),
      recipient: (payload.recipient || '').trim(),
      reference_id: (payload.reference_id || '').trim(),
      memo: (payload.memo || '').trim(),
      slip_image_url: storedSlipRef,
      source: payload.source || 'manual',
      confidence: payload.confidence ?? null,
      category_reason: (payload.category_reason || '').trim(),
      created_at: nowIso,
      updated_at: nowIso,
    };

    const list = this.getTransactionsRaw();
    writeJson(KEYS.TRANSACTIONS, [created, ...list]);

    if (payload.remember_rule) {
      const pat =
        typeof payload.remember_rule === 'string'
          ? payload.remember_rule
          : created.type === 'income'
            ? created.sender || created.title
            : created.recipient || created.title;
      if (pat.trim().length >= 2) {
        this.createRule({ pattern: pat, category_id: created.category_id, type: created.type });
      }
    }

    return this.resolveSlipImageUrl(created);
  },

  async updateTransaction(
    id: number,
    payload: Partial<Transaction> & { remember_rule?: boolean | string }
  ): Promise<Transaction> {
    const list = this.getTransactionsRaw();
    const idx = list.findIndex((t) => t.id === id);
    if (idx === -1) throw new Error('ไม่พบรายการ');
    const cur = list[idx];
    const updated: Transaction = {
      ...cur,
      ...payload,
      slip_image_url: cur.slip_image_url,
      updated_at: new Date().toISOString(),
    };
    list[idx] = updated;
    writeJson(KEYS.TRANSACTIONS, list);

    if (payload.remember_rule) {
      const pat =
        typeof payload.remember_rule === 'string'
          ? payload.remember_rule
          : updated.type === 'income'
            ? updated.sender || updated.title
            : updated.recipient || updated.title;
      if (pat.trim().length >= 2) {
        this.createRule({ pattern: pat, category_id: updated.category_id, type: updated.type });
      }
    }
    return this.resolveSlipImageUrl(updated);
  },

  async deleteTransaction(id: number): Promise<void> {
    const list = this.getTransactionsRaw();
    const target = list.find((t) => t.id === id);
    if (target?.slip_image_url?.startsWith('idb://')) {
      await deleteSlipDataUrlFromIdb(target.slip_image_url.slice(6));
    }
    writeJson(
      KEYS.TRANSACTIONS,
      list.filter((t) => t.id !== id)
    );
  },

  async getDashboard(period: string, monthParam?: string): Promise<DashboardSummary> {
    const todayIso = getTodayBangkokISO();
    const [todayY, todayM] = todayIso.split('-').map(Number);
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const fmt = (d: Date) => d.toISOString().slice(0, 10);

    let start = todayIso;
    let end = todayIso;
    let prevStart = todayIso;
    let prevEnd = todayIso;

    if (period === 'today') {
      const d = new Date(`${todayIso}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      prevStart = fmt(d);
      prevEnd = fmt(d);
    } else if (period === 'week') {
      const e = new Date(`${todayIso}T00:00:00Z`);
      const s = new Date(e);
      s.setUTCDate(s.getUTCDate() - 6);
      const pe = new Date(s);
      pe.setUTCDate(pe.getUTCDate() - 1);
      const ps = new Date(pe);
      ps.setUTCDate(ps.getUTCDate() - 6);
      start = fmt(s);
      end = fmt(e);
      prevStart = fmt(ps);
      prevEnd = fmt(pe);
    } else if (period === 'year') {
      const y = monthParam && /^\d{4}/.test(monthParam) ? Number(monthParam.slice(0, 4)) : todayY;
      start = `${y}-01-01`;
      end = `${y}-12-31`;
      prevStart = `${y - 1}-01-01`;
      prevEnd = `${y - 1}-12-31`;
    } else if (period === 'all') {
      start = '2000-01-01';
      end = '2099-12-31';
      prevStart = '1900-01-01';
      prevEnd = '1999-12-31';
    } else {
      let y = todayY;
      let m = todayM;
      if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
        y = Number(monthParam.slice(0, 4));
        m = Number(monthParam.slice(5, 7));
      }
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const pd = new Date(Date.UTC(y, m - 2, 1));
      const py = pd.getUTCFullYear();
      const pm = pd.getUTCMonth() + 1;
      const pLast = new Date(Date.UTC(py, pm, 0)).getUTCDate();
      start = `${y}-${pad2(m)}-01`;
      end = `${y}-${pad2(m)}-${pad2(lastDay)}`;
      prevStart = `${py}-${pad2(pm)}-01`;
      prevEnd = `${py}-${pad2(pm)}-${pad2(pLast)}`;
    }

    const all = this.getTransactionsRaw();
    const txs = all
      .filter((t) => t.transaction_date >= start && t.transaction_date <= end)
      .sort((a, b) =>
        b.transaction_date.localeCompare(a.transaction_date) ||
        b.transaction_time.localeCompare(a.transaction_time) ||
        b.id - a.id
      );
    const prevTxs = all.filter((t) => t.transaction_date >= prevStart && t.transaction_date <= prevEnd);

    const prev_income = prevTxs.filter((t) => t.type === 'income').reduce((a, b) => a + b.amount, 0);
    const prev_expense = prevTxs.filter((t) => t.type === 'expense').reduce((a, b) => a + b.amount, 0);

    let total_income = 0;
    let total_expense = 0;
    let total_transfer = 0;
    let self_transfer_count = 0;
    let counted_tx_count = 0;
    let slip_count = 0;
    const catMap = new Map(this.getCategories().map((c) => [c.id, c]));
    const expByCat = new Map<string, { amount: number; count: number }>();
    const incByCat = new Map<string, { amount: number; count: number }>();
    const bucketMap = new Map<string, { income: number; expense: number }>();
    const useMonthly = period === 'year' || period === 'all';

    for (const tx of txs) {
      if (tx.type === 'transfer') {
        // Self-transfers between own accounts are NEVER counted in income/expense/net totals!
        self_transfer_count += 1;
        total_transfer += tx.amount;
        continue;
      }
      counted_tx_count += 1;
      if (tx.slip_image_url || tx.source !== 'manual') slip_count += 1;
      if (tx.type === 'income') {
        total_income += tx.amount;
        const e = incByCat.get(tx.category_id) || { amount: 0, count: 0 };
        e.amount += tx.amount;
        e.count += 1;
        incByCat.set(tx.category_id, e);
      } else {
        total_expense += tx.amount;
        const e = expByCat.get(tx.category_id) || { amount: 0, count: 0 };
        e.amount += tx.amount;
        e.count += 1;
        expByCat.set(tx.category_id, e);
      }
      const key = useMonthly ? tx.transaction_date.slice(0, 7) : tx.transaction_date;
      const b = bucketMap.get(key) || { income: 0, expense: 0 };
      if (tx.type === 'income') b.income += tx.amount;
      else b.expense += tx.amount;
      bucketMap.set(key, b);
    }

    const buildBreakdown = (m: Map<string, { amount: number; count: number }>, tot: number): CategoryBreakdownItem[] =>
      Array.from(m.entries())
        .map(([catId, data]) => {
          const meta = catMap.get(catId);
          return {
            category_id: catId,
            name: meta?.name || catId,
            color: meta?.color || '#94A3B8',
            icon: meta?.icon || 'tag',
            amount: Math.round(data.amount * 100) / 100,
            count: data.count,
            percentage: tot > 0 ? Math.round((data.amount / tot) * 1000) / 10 : 0,
          };
        })
        .sort((a, b) => b.amount - a.amount);

    const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const daily_series: DailySeriesPoint[] = [];

    if (period === 'week' || period === 'month') {
      const sd = new Date(`${start}T00:00:00Z`);
      const ed = new Date(`${end}T00:00:00Z`);
      for (let d = new Date(sd); d <= ed; d.setUTCDate(d.getUTCDate() + 1)) {
        const iso = fmt(d);
        const b = bucketMap.get(iso) || { income: 0, expense: 0 };
        daily_series.push({
          date: iso,
          label: period === 'week' ? `${d.getUTCDate()} ${THAI_MONTHS[d.getUTCMonth()]}` : `${d.getUTCDate()}`,
          income: Math.round(b.income * 100) / 100,
          expense: Math.round(b.expense * 100) / 100,
          net: Math.round((b.income - b.expense) * 100) / 100,
        });
      }
    } else if (period === 'year') {
      const y = start.slice(0, 4);
      for (let m = 1; m <= 12; m++) {
        const b = bucketMap.get(`${y}-${pad2(m)}`) || { income: 0, expense: 0 };
        daily_series.push({
          date: `${y}-${pad2(m)}`,
          label: THAI_MONTHS[m - 1],
          income: Math.round(b.income * 100) / 100,
          expense: Math.round(b.expense * 100) / 100,
          net: Math.round((b.income - b.expense) * 100) / 100,
        });
      }
    } else {
      for (const k of Array.from(bucketMap.keys()).sort()) {
        const b = bucketMap.get(k)!;
        daily_series.push({
          date: k,
          label: k.length === 7 ? `${THAI_MONTHS[Number(k.slice(5, 7)) - 1]} ${String((Number(k.slice(0, 4)) + 543) % 100)}` : k.slice(5),
          income: Math.round(b.income * 100) / 100,
          expense: Math.round(b.expense * 100) / 100,
          net: Math.round((b.income - b.expense) * 100) / 100,
        });
      }
    }

    const recent = await Promise.all(txs.slice(0, 8).map((t) => this.resolveSlipImageUrl(t)));
    const net_balance = Math.round((total_income - total_expense) * 100) / 100;
    const savings_rate = total_income > 0 ? Math.round(((total_income - total_expense) / total_income) * 1000) / 10 : 0;
    const pct = (c: number, p: number) => (p > 0 ? Math.round(((c - p) / p) * 1000) / 10 : null);

    return {
      period,
      start_date: start,
      end_date: end,
      total_income: Math.round(total_income * 100) / 100,
      total_expense: Math.round(total_expense * 100) / 100,
      net_balance,
      savings_rate,
      transaction_count: counted_tx_count,
      slip_count,
      self_transfer_count,
      total_transfer: Math.round(total_transfer * 100) / 100,
      prev_income,
      prev_expense,
      income_change_pct: pct(total_income, prev_income),
      expense_change_pct: pct(total_expense, prev_expense),
      by_category_expense: buildBreakdown(expByCat, total_expense),
      by_category_income: buildBreakdown(incByCat, total_income),
      daily_series,
      recent_transactions: recent,
    };
  },

  async seedDemo(): Promise<number> {
    const offset = (daysAgo: number) => {
      const d = new Date(`${getTodayBangkokISO()}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - daysAgo);
      return d.toISOString().slice(0, 10);
    };
    const samples: Array<Parameters<typeof this.createTransaction>[0]> = [
      { type: 'income', amount: 48500, title: 'เงินเดือนประจำเดือน', category_id: 'salary', transaction_date: offset(18), transaction_time: '09:02', bank: 'กสิกรไทย (K PLUS)', sender: 'บจก. นอร์ดิก สตูดิโอ', recipient: 'บัญชีของฉัน', reference_id: 'DEMO2026SAL001', memo: 'เงินเดือน', source: 'slip_ai', confidence: 0.99 },
      { type: 'income', amount: 12500, title: 'ค่าออกแบบ UI แอปมือถือ', category_id: 'freelance', transaction_date: offset(8), transaction_time: '15:40', bank: 'กรุงไทย (Krungthai NEXT)', sender: 'คุณณัฐพล วงศ์สุวรรณ', recipient: 'บัญชีของฉัน', reference_id: 'DEMO2026FRL002', memo: 'ค่าจ้างออกแบบ UI', source: 'slip_ai', confidence: 0.96 },
      { type: 'income', amount: 1850, title: 'เงินปันผลกองทุน ETF', category_id: 'investment', transaction_date: offset(4), transaction_time: '10:15', bank: 'ไทยพาณิชย์ (SCB)', sender: 'SCB Dividend', recipient: 'บัญชีของฉัน', reference_id: 'DEMO2026DIV003', memo: 'Dividend Q4', source: 'slip_ai', confidence: 0.95 },
      { type: 'expense', amount: 11500, title: 'ค่าเช่าคอนโดประจำเดือน', category_id: 'housing', transaction_date: offset(16), transaction_time: '10:05', bank: 'กสิกรไทย (K PLUS)', sender: 'บัญชีของฉัน', recipient: 'คุณวิภาดา เจริญสุข', reference_id: 'DEMO2026HSG004', memo: 'ค่าเช่าห้อง 1408', source: 'slip_ai', confidence: 0.98 },
      { type: 'expense', amount: 1842.5, title: 'ค่าไฟฟ้า กฟน. (MEA)', category_id: 'bills', transaction_date: offset(14), transaction_time: '18:22', bank: 'ไทยพาณิชย์ (SCB)', sender: 'บัญชีของฉัน', recipient: 'การไฟฟ้านครหลวง MEA', reference_id: 'DEMO2026BIL005', memo: 'ค่าไฟฟ้าประจำเดือน', source: 'slip_ai', confidence: 0.99 },
      { type: 'expense', amount: 640.93, title: 'ค่าเน็ตบ้าน AIS Fibre', category_id: 'bills', transaction_date: offset(12), transaction_time: '11:30', bank: 'กสิกรไทย (K PLUS)', sender: 'บัญชีของฉัน', recipient: 'AIS FIBRE', reference_id: 'DEMO2026BIL006', memo: 'อินเทอร์เน็ตบ้าน', source: 'slip_ocr', confidence: 0.92 },
      { type: 'expense', amount: 145, title: 'กาแฟ Cafe Amazon', category_id: 'food', transaction_date: offset(10), transaction_time: '08:48', bank: 'กสิกรไทย (K PLUS)', sender: 'บัญชีของฉัน', recipient: 'CAFE AMAZON', reference_id: 'DEMO2026FOD007', memo: 'ลาเต้เย็น', source: 'slip_ai', confidence: 0.97 },
      { type: 'expense', amount: 1290, title: 'เติมน้ำมัน ปตท. PTT Station', category_id: 'transport', transaction_date: offset(9), transaction_time: '17:15', bank: 'ทีทีบี (ttb)', sender: 'บัญชีของฉัน', recipient: 'PTT OR STATION', reference_id: 'DEMO2026TRN008', memo: 'แก๊สโซฮอล์ 95', source: 'slip_ai', confidence: 0.96 },
      { type: 'expense', amount: 685, title: 'มื้อเย็น Suki Teenoi', category_id: 'food', transaction_date: offset(6), transaction_time: '20:14', bank: 'ไทยพาณิชย์ (SCB)', sender: 'บัญชีของฉัน', recipient: 'SUKI TEENOI', reference_id: 'DEMO2026FOD009', memo: 'ชาบูกับเพื่อน', source: 'slip_ai', confidence: 0.95 },
      { type: 'expense', amount: 2190, title: 'เสื้อเชิ้ต Uniqlo', category_id: 'shopping', transaction_date: offset(5), transaction_time: '14:32', bank: 'กสิกรไทย (K PLUS)', sender: 'บัญชีของฉัน', recipient: 'UNIQLO THAILAND', reference_id: 'DEMO2026SHP010', memo: 'เสื้อผ้าทำงาน', source: 'slip_ai', confidence: 0.97 },
      { type: 'expense', amount: 419, title: 'Netflix + Spotify', category_id: 'entertainment', transaction_date: offset(3), transaction_time: '07:00', bank: 'TrueMoney Wallet', sender: 'บัญชีของฉัน', recipient: 'NETFLIX.COM', reference_id: 'DEMO2026ENT011', memo: 'รายเดือน', source: 'manual', confidence: null },
      { type: 'expense', amount: 245, title: 'อาหารกลางวัน GrabFood', category_id: 'food', transaction_date: offset(1), transaction_time: '12:18', bank: 'กสิกรไทย (K PLUS)', sender: 'บัญชีของฉัน', recipient: 'GRABFOOD THAILAND', reference_id: 'DEMO2026FOD012', memo: 'ข้าวมันไก่', source: 'slip_ai', confidence: 0.98 },
      { type: 'expense', amount: 160, title: 'เติมบัตร BTS Rabbit', category_id: 'transport', transaction_date: offset(0), transaction_time: '08:35', bank: 'กสิกรไทย (K PLUS)', sender: 'บัญชีของฉัน', recipient: 'RABBIT LINE PAY BTS', reference_id: 'DEMO2026TRN013', memo: 'ค่าเดินทาง', source: 'slip_ocr', confidence: 0.91 },
      { type: 'expense', amount: 95, title: 'อเมริกาโน่เย็น % Arabica', category_id: 'food', transaction_date: offset(0), transaction_time: '10:05', bank: 'ไทยพาณิชย์ (SCB)', sender: 'บัญชีของฉัน', recipient: 'ARABICA COFFEE', reference_id: 'DEMO2026FOD014', memo: 'กาแฟเช้า', source: 'slip_ai', confidence: 0.95 },
    ];
    let inserted = 0;
    const existingRefs = new Set(this.getTransactionsRaw().map((t) => t.reference_id));
    for (const s of samples) {
      if (s.reference_id && existingRefs.has(s.reference_id)) continue;
      await this.createTransaction(s);
      inserted += 1;
    }
    return inserted;
  },

  clearAll(): void {
    writeJson(KEYS.TRANSACTIONS, []);
  },

  buildCsvContent(): string {
    const txs = this.getTransactionsRaw();
    const catMap = new Map(this.getCategories().map((c) => [c.id, c.name]));
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['วันที่', 'เวลา', 'ประเภท', 'รายการ', 'หมวดหมู่', 'จำนวนเงิน (บาท)', 'ธนาคาร', 'ผู้โอน', 'ผู้รับโอน', 'บันทึกช่วยจำ', 'รหัสอ้างอิง'];
    const lines = [
      headers.map(esc).join(','),
      ...txs.map((t) =>
        [
          t.transaction_date,
          t.transaction_time,
          t.type === 'income' ? 'รายรับ' : t.type === 'transfer' ? 'ย้ายบัญชีตัวเอง (ไม่นับยอด)' : 'รายจ่าย',
          t.title,
          catMap.get(t.category_id) || t.category_id,
          t.type === 'income'
            ? t.amount.toFixed(2)
            : t.type === 'transfer'
              ? t.amount.toFixed(2)
              : (-t.amount).toFixed(2),
          t.bank,
          t.sender,
          t.recipient,
          t.memo,
          t.reference_id,
        ]
          .map(esc)
          .join(',')
      ),
    ];
    return '\uFEFF' + lines.join('\r\n');
  },
};
