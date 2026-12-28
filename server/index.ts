import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  db,
  UPLOADS_DIR,
  listCategories,
  listMerchantRules,
  upsertMerchantRule,
  deleteMerchantRule,
  getAppSettings,
  getEffectiveGeminiKey,
  setSettingRaw,
  deleteSettingRaw,
  findDuplicateTransaction,
  mapTransactionRow,
} from './db.js';
import { parseSlipWithGemini } from './gemini.js';
import { parseSlipFromText, parseThaiSlipQr } from './slipParser.js';
import { classifySlipPrecise, detectSelfTransfer } from '../src/lib/thaiSlipParser.js';
import { seedDemoTransactions } from './demoData.js';
import type {
  CategoryBreakdownItem,
  DailySeriesPoint,
  DashboardSummary,
  ParsedSlipResult,
  Transaction,
} from '../src/types/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3456);

app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
    const safeExt = ['.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif'].includes(ext) ? ext : '.png';
    cb(null, `slip_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 12 * 1024 * 1024 },
});

function getBangkokDateParts(dateObj = new Date()) {
  const bkk = new Date(dateObj.getTime() + 7 * 60 * 60 * 1000);
  return {
    year: bkk.getUTCFullYear(),
    month: bkk.getUTCMonth() + 1,
    day: bkk.getUTCDate(),
    iso: bkk.toISOString().slice(0, 10),
  };
}

function computePeriodRange(period: string, monthParam?: string): {
  start: string;
  end: string;
  prevStart: string;
  prevEnd: string;
} {
  const today = getBangkokDateParts();
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const formatUTC = (d: Date) => d.toISOString().slice(0, 10);

  if (period === 'today') {
    const cur = new Date(`${today.iso}T00:00:00Z`);
    const prev = new Date(cur);
    prev.setUTCDate(prev.getUTCDate() - 1);
    return { start: today.iso, end: today.iso, prevStart: formatUTC(prev), prevEnd: formatUTC(prev) };
  }

  if (period === 'week') {
    const end = new Date(`${today.iso}T00:00:00Z`);
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - 6);
    const prevEnd = new Date(start);
    prevEnd.setUTCDate(prevEnd.getUTCDate() - 1);
    const prevStart = new Date(prevEnd);
    prevStart.setUTCDate(prevStart.getUTCDate() - 6);
    return {
      start: formatUTC(start),
      end: formatUTC(end),
      prevStart: formatUTC(prevStart),
      prevEnd: formatUTC(prevEnd),
    };
  }

  if (period === 'year') {
    const y = monthParam && /^\d{4}/.test(monthParam) ? Number(monthParam.slice(0, 4)) : today.year;
    return {
      start: `${y}-01-01`,
      end: `${y}-12-31`,
      prevStart: `${y - 1}-01-01`,
      prevEnd: `${y - 1}-12-31`,
    };
  }

  if (period === 'all') {
    return {
      start: '2000-01-01',
      end: '2099-12-31',
      prevStart: '1900-01-01',
      prevEnd: '1999-12-31',
    };
  }

  // Default: month (YYYY-MM)
  let year = today.year;
  let month = today.month;
  if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
    year = Number(monthParam.slice(0, 4));
    month = Number(monthParam.slice(5, 7));
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const prevDate = new Date(Date.UTC(year, month - 2, 1));
  const prevYear = prevDate.getUTCFullYear();
  const prevMonth = prevDate.getUTCMonth() + 1;
  const prevLastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();

  return {
    start: `${year}-${pad2(month)}-01`,
    end: `${year}-${pad2(month)}-${pad2(lastDay)}`,
    prevStart: `${prevYear}-${pad2(prevMonth)}-01`,
    prevEnd: `${prevYear}-${pad2(prevMonth)}-${pad2(prevLastDay)}`,
  };
}

// --- Health ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, settings: getAppSettings() });
});

// --- Settings ---
app.get('/api/settings', (_req, res) => {
  res.json(getAppSettings());
});

app.put('/api/settings', (req, res) => {
  const {
    account_names,
    own_account_numbers,
    gemini_api_key,
    clear_gemini_key,
    preferred_engine,
    monthly_budget,
  } = req.body ?? {};

  if (Array.isArray(account_names)) {
    const cleaned = account_names.map((s: unknown) => String(s ?? '').trim()).filter(Boolean);
    setSettingRaw('account_names', JSON.stringify(cleaned));
  }

  if (Array.isArray(own_account_numbers)) {
    const cleanedNums = Array.from(
      new Set(
        own_account_numbers
          .map((s: unknown) => String(s ?? '').replace(/[^0-9]/g, ''))
          .filter((d) => d.length >= 3)
      )
    );
    setSettingRaw('own_account_numbers', JSON.stringify(cleanedNums));
  }

  if (clear_gemini_key === true) {
    deleteSettingRaw('gemini_api_key');
  } else if (typeof gemini_api_key === 'string' && gemini_api_key.trim().length > 0) {
    setSettingRaw('gemini_api_key', gemini_api_key.trim());
  }

  if (preferred_engine && ['auto', 'gemini', 'offline'].includes(preferred_engine)) {
    setSettingRaw('preferred_engine', preferred_engine);
  }

  if (monthly_budget !== undefined) {
    if (monthly_budget === null || monthly_budget === '' || Number(monthly_budget) <= 0) {
      deleteSettingRaw('monthly_budget');
    } else if (Number.isFinite(Number(monthly_budget))) {
      setSettingRaw('monthly_budget', String(Number(monthly_budget)));
    }
  }

  res.json(getAppSettings());
});

// --- Categories ---
app.get('/api/categories', (_req, res) => {
  res.json(listCategories());
});

app.post('/api/categories', (req, res) => {
  const { name, type, icon, color, keywords } = req.body ?? {};
  if (!name || !String(name).trim() || !['income', 'expense', 'transfer'].includes(type)) {
    res.status(400).json({ error: 'กรุณาระบุชื่อหมวดหมู่และประเภท (income/expense/transfer)' });
    return;
  }
  const id = `custom_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const kwList = Array.isArray(keywords)
    ? keywords.map((k: unknown) => String(k).trim()).filter(Boolean)
    : typeof keywords === 'string'
      ? keywords.split(',').map((k) => k.trim()).filter(Boolean)
      : [];

  db.prepare(`
    INSERT INTO categories (id, name, type, icon, color, keywords, is_default, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, 0, 99)
  `).run(id, String(name).trim(), type, icon || 'tag', color || '#64748B', JSON.stringify(kwList));

  res.status(201).json(listCategories().find((c) => c.id === id));
});

app.delete('/api/categories/:id', (req, res) => {
  const { id } = req.params;
  const cat = db.prepare('SELECT is_default, type FROM categories WHERE id = ?').get(id) as
    | { is_default: number; type: 'income' | 'expense' | 'transfer' }
    | undefined;
  if (!cat) {
    res.status(404).json({ error: 'ไม่พบหมวดหมู่' });
    return;
  }
  if (cat.is_default === 1) {
    res.status(400).json({ error: 'ไม่สามารถลบหมวดหมู่เริ่มต้นได้' });
    return;
  }
  const fallback =
    cat.type === 'income' ? 'other_income' : cat.type === 'transfer' ? 'self_transfer' : 'other_expense';
  db.prepare('UPDATE transactions SET category_id = ? WHERE category_id = ?').run(fallback, id);
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  res.json({ ok: true });
});

// --- Merchant Rules ---
app.get('/api/rules', (_req, res) => {
  res.json(listMerchantRules());
});

app.post('/api/rules', (req, res) => {
  const { pattern, category_id, type } = req.body ?? {};
  if (!pattern || !String(pattern).trim() || !category_id || !['income', 'expense', 'transfer'].includes(type)) {
    res.status(400).json({ error: 'ข้อมูลกฎไม่ครบถ้วน' });
    return;
  }
  const rule = upsertMerchantRule(String(pattern), String(category_id), type);
  res.status(201).json(rule);
});

app.delete('/api/rules/:id', (req, res) => {
  deleteMerchantRule(Number(req.params.id));
  res.json({ ok: true });
});

// --- Slip Upload & Parsing ---
app.post('/api/slips/parse', upload.single('slip'), async (req, res) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'กรุณาแนบรูปภาพสลิป' });
      return;
    }

    const slipUrl = `/uploads/${file.filename}`;
    const ocrText = typeof req.body.ocr_text === 'string' ? req.body.ocr_text : '';
    const qrRaw = typeof req.body.qr_raw === 'string' ? req.body.qr_raw : '';
    const requestedEngine = typeof req.body.engine === 'string' ? req.body.engine : '';

    const settings = getAppSettings();
    const { key: geminiKey } = getEffectiveGeminiKey();
    const categories = listCategories();
    const merchantRules = listMerchantRules();
    const qrHint = parseThaiSlipQr(qrRaw);

    const engineChoice = requestedEngine || settings.preferred_engine;
    const shouldUseGemini = Boolean(geminiKey) && engineChoice !== 'offline';

    let parsedCore: Omit<ParsedSlipResult, 'slip_image_url' | 'duplicate_of'>;

    if (shouldUseGemini && geminiKey) {
      try {
        const buffer = fs.readFileSync(file.path);
        const imageBase64 = buffer.toString('base64');
        const mimeType = file.mimetype && file.mimetype.startsWith('image/') ? file.mimetype : 'image/png';

        parsedCore = await parseSlipWithGemini({
          apiKey: geminiKey,
          imageBase64,
          mimeType,
          categories,
          merchantRules,
          accountNames: settings.account_names,
          ownAccountNumbers: settings.own_account_numbers,
          qrHint,
        });
      } catch (err) {
        console.error('[Gemini Slip Parse Error]', err);
        // Graceful fallback to offline OCR text parser if OCR text was provided
        if (ocrText.trim() || qrHint) {
          parsedCore = parseSlipFromText({
            rawText: ocrText,
            qrRaw,
            categories,
            merchantRules,
            accountNames: settings.account_names,
            ownAccountNumbers: settings.own_account_numbers,
          });
          parsedCore.reasoning = `Gemini API ขัดข้อง จึงสลับมาอ่านด้วย OCR ออฟไลน์: ${parsedCore.reasoning}`;
        } else {
          const msg = err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อ Gemini API ได้';
          res.status(502).json({
            error: `อ่านสลิปด้วย Gemini ไม่สำเร็จ (${msg})`,
            slip_image_url: slipUrl,
            fallback_available: true,
          });
          return;
        }
      }
    } else {
      parsedCore = parseSlipFromText({
        rawText: ocrText,
        qrRaw,
        categories,
        merchantRules,
        accountNames: settings.account_names,
        ownAccountNumbers: settings.own_account_numbers,
      });
    }

    const duplicate = findDuplicateTransaction({
      reference_id: parsedCore.reference_id,
      amount: parsedCore.amount,
      transaction_date: parsedCore.transaction_date,
      transaction_time: parsedCore.transaction_time,
      recipient: parsedCore.recipient,
    });

    const result: ParsedSlipResult = {
      ...parsedCore,
      slip_image_url: slipUrl,
      duplicate_of: duplicate,
    };

    res.json(result);
  } catch (err) {
    console.error('[Slip Parse Error]', err);
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในการประมวลผลรูปสลิป' });
  }
});

// Parse text-only (when image was already uploaded or offline re-parse)
app.post('/api/slips/parse-text', (req, res) => {
  const { ocr_text, qr_raw, slip_image_url } = req.body ?? {};
  const settings = getAppSettings();
  const categories = listCategories();
  const merchantRules = listMerchantRules();

  const parsedCore = parseSlipFromText({
    rawText: String(ocr_text || ''),
    qrRaw: typeof qr_raw === 'string' ? qr_raw : '',
    categories,
    merchantRules,
    accountNames: settings.account_names,
    ownAccountNumbers: settings.own_account_numbers,
  });

  const duplicate = findDuplicateTransaction({
    reference_id: parsedCore.reference_id,
    amount: parsedCore.amount,
    transaction_date: parsedCore.transaction_date,
    transaction_time: parsedCore.transaction_time,
    recipient: parsedCore.recipient,
  });

  res.json({
    ...parsedCore,
    slip_image_url: slip_image_url || null,
    duplicate_of: duplicate,
  });
});

// --- Transactions CRUD ---
app.get('/api/transactions', (req, res) => {
  const { type, category_id, q, start_date, end_date, has_slip, limit } = req.query;
  const clauses: string[] = [];
  const params: (string | number)[] = [];

  if (type === 'income' || type === 'expense' || type === 'transfer') {
    clauses.push('type = ?');
    params.push(type);
  }
  if (typeof category_id === 'string' && category_id && category_id !== 'all') {
    clauses.push('category_id = ?');
    params.push(category_id);
  }
  if (typeof start_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(start_date)) {
    clauses.push('transaction_date >= ?');
    params.push(start_date);
  }
  if (typeof end_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(end_date)) {
    clauses.push('transaction_date <= ?');
    params.push(end_date);
  }
  if (has_slip === 'true') {
    clauses.push('slip_image_url IS NOT NULL');
  }
  if (typeof q === 'string' && q.trim()) {
    const like = `%${q.trim()}%`;
    clauses.push('(title LIKE ? OR recipient LIKE ? OR sender LIKE ? OR memo LIKE ? OR bank LIKE ? OR reference_id LIKE ?)');
    params.push(like, like, like, like, like, like);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limitVal = Math.min(Math.max(Number(limit) || 500, 1), 2000);
  const rows = db
    .prepare(`SELECT * FROM transactions ${where} ORDER BY transaction_date DESC, transaction_time DESC, id DESC LIMIT ?`)
    .all(...params, limitVal) as Record<string, unknown>[];

  res.json(rows.map(mapTransactionRow));
});

app.post('/api/transactions/reclassify-self-transfers', (_req, res) => {
  const settings = getAppSettings();
  const rows = db.prepare("SELECT * FROM transactions WHERE type != 'transfer'").all() as Record<string, unknown>[];
  const updateStmt = db.prepare(`
    UPDATE transactions
    SET type = 'transfer', category_id = 'self_transfer', category_reason = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `);
  let updated = 0;
  for (const r of rows) {
    const tx = mapTransactionRow(r);
    const check = detectSelfTransfer({
      sender: tx.sender,
      recipient: tx.recipient,
      memo: tx.memo,
      rawText: `${tx.title} ${tx.memo}`,
      accountNames: settings.account_names,
      ownAccountNumbers: settings.own_account_numbers,
    });
    if (check.isSelfTransfer) {
      updateStmt.run(check.reason, tx.id);
      updated += 1;
    }
  }
  res.json({ updated });
});

app.post('/api/transactions/recategorize-slips', (_req, res) => {
  const settings = getAppSettings();
  const categories = listCategories();
  const rules = listMerchantRules();
  const rows = db.prepare("SELECT * FROM transactions WHERE source != 'manual'").all() as Record<string, unknown>[];
  const updateStmt = db.prepare(`
    UPDATE transactions
    SET type = ?, category_id = ?, category_reason = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `);
  let updated = 0;
  for (const r of rows) {
    const tx = mapTransactionRow(r);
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
    if (tx.category_id !== nextCatId || tx.type !== nextType) {
      updateStmt.run(nextType, nextCatId, classified.reasoning, tx.id);
      updated += 1;
    }
  }
  res.json({ updated });
});

app.post('/api/transactions', (req, res) => {
  const {
    type,
    amount,
    title,
    category_id,
    transaction_date,
    transaction_time,
    bank,
    sender,
    recipient,
    reference_id,
    memo,
    slip_image_url,
    source,
    confidence,
    category_reason,
    remember_rule,
  } = req.body ?? {};

  const numAmount = Number(amount);
  if (!['income', 'expense', 'transfer'].includes(type) || !Number.isFinite(numAmount) || numAmount <= 0) {
    res.status(400).json({ error: 'กรุณาระบุประเภทและจำนวนเงินที่ถูกต้อง' });
    return;
  }

  const finalTitle = String(
    title || recipient || memo || (type === 'income' ? 'รายรับ' : type === 'transfer' ? 'ย้ายบัญชีตัวเอง' : 'รายจ่าย')
  ).trim();
  const finalCat = String(
    category_id || (type === 'income' ? 'other_income' : type === 'transfer' ? 'self_transfer' : 'other_expense')
  );
  const finalDate =
    typeof transaction_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(transaction_date)
      ? transaction_date
      : getBangkokDateParts().iso;
  const finalTime =
    typeof transaction_time === 'string' && /^\d{2}:\d{2}$/.test(transaction_time)
      ? transaction_time
      : '00:00';
  const finalSource = ['slip_ai', 'slip_ocr', 'manual'].includes(source) ? source : 'manual';

  const result = db
    .prepare(`
      INSERT INTO transactions (
        type, amount, title, category_id, transaction_date, transaction_time,
        bank, sender, recipient, reference_id, memo, slip_image_url,
        source, confidence, category_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      type,
      Math.round(numAmount * 100) / 100,
      finalTitle,
      finalCat,
      finalDate,
      finalTime,
      String(bank || '').trim(),
      String(sender || '').trim(),
      String(recipient || '').trim(),
      String(reference_id || '').trim(),
      String(memo || '').trim(),
      slip_image_url ? String(slip_image_url) : null,
      finalSource,
      confidence != null && Number.isFinite(Number(confidence)) ? Number(confidence) : null,
      String(category_reason || '').trim()
    );

  // Optional: Save merchant categorization rule for future slips
  if (remember_rule) {
    const rulePattern = String(
      typeof remember_rule === 'string' ? remember_rule : type === 'income' ? sender || title : recipient || title
    ).trim();
    if (rulePattern.length >= 2) {
      upsertMerchantRule(rulePattern, finalCat, type);
    }
  }

  const created = db.prepare('SELECT * FROM transactions WHERE id = ?').get(Number(result.lastInsertRowid)) as Record<
    string,
    unknown
  >;
  res.status(201).json(mapTransactionRow(created));
});

app.put('/api/transactions/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'ไม่พบรายการ' });
    return;
  }

  const cur = mapTransactionRow(existing);
  const body = req.body ?? {};
  const nextType = ['income', 'expense', 'transfer'].includes(body.type) ? body.type : cur.type;
  const nextAmount = body.amount !== undefined && Number(body.amount) > 0 ? Math.round(Number(body.amount) * 100) / 100 : cur.amount;

  db.prepare(`
    UPDATE transactions SET
      type = ?,
      amount = ?,
      title = ?,
      category_id = ?,
      transaction_date = ?,
      transaction_time = ?,
      bank = ?,
      sender = ?,
      recipient = ?,
      reference_id = ?,
      memo = ?,
      updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    nextType,
    nextAmount,
    body.title !== undefined ? String(body.title).trim() : cur.title,
    body.category_id !== undefined ? String(body.category_id) : cur.category_id,
    body.transaction_date !== undefined ? String(body.transaction_date) : cur.transaction_date,
    body.transaction_time !== undefined ? String(body.transaction_time) : cur.transaction_time,
    body.bank !== undefined ? String(body.bank).trim() : cur.bank,
    body.sender !== undefined ? String(body.sender).trim() : cur.sender,
    body.recipient !== undefined ? String(body.recipient).trim() : cur.recipient,
    body.reference_id !== undefined ? String(body.reference_id).trim() : cur.reference_id,
    body.memo !== undefined ? String(body.memo).trim() : cur.memo,
    id
  );

  if (body.remember_rule) {
    const pattern = String(
      typeof body.remember_rule === 'string'
        ? body.remember_rule
        : nextType === 'income'
          ? body.sender || cur.sender || body.title || cur.title
          : body.recipient || cur.recipient || body.title || cur.title
    ).trim();
    if (pattern.length >= 2) {
      upsertMerchantRule(pattern, String(body.category_id || cur.category_id), nextType);
    }
  }

  const updated = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as Record<string, unknown>;
  res.json(mapTransactionRow(updated));
});

app.delete('/api/transactions/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT slip_image_url FROM transactions WHERE id = ?').get(id) as
    | { slip_image_url: string | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'ไม่พบรายการ' });
    return;
  }
  db.prepare('DELETE FROM transactions WHERE id = ?').run(id);

  // Clean up local slip file if unreferenced
  if (existing.slip_image_url && existing.slip_image_url.startsWith('/uploads/')) {
    const count = db
      .prepare('SELECT COUNT(*) as c FROM transactions WHERE slip_image_url = ?')
      .get(existing.slip_image_url) as { c: number };
    if (count.c === 0) {
      const filePath = path.join(UPLOADS_DIR, path.basename(existing.slip_image_url));
      if (fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  }

  res.json({ ok: true });
});

// --- Dashboard Analytics ---
app.get('/api/dashboard', (req, res) => {
  const period = typeof req.query.period === 'string' ? req.query.period : 'month';
  const monthParam = typeof req.query.month === 'string' ? req.query.month : undefined;
  const { start, end, prevStart, prevEnd } = computePeriodRange(period, monthParam);

  const rows = db
    .prepare(
      `SELECT * FROM transactions
       WHERE transaction_date >= ? AND transaction_date <= ?
       ORDER BY transaction_date DESC, transaction_time DESC, id DESC`
    )
    .all(start, end) as Record<string, unknown>[];
  const txs = rows.map(mapTransactionRow);

  const prevTotals = db
    .prepare(
      `SELECT type, COALESCE(SUM(amount), 0) as total
       FROM transactions
       WHERE transaction_date >= ? AND transaction_date <= ?
       GROUP BY type`
    )
    .all(prevStart, prevEnd) as Array<{ type: string; total: number }>;

  let prev_income = 0;
  let prev_expense = 0;
  for (const pt of prevTotals) {
    if (pt.type === 'income') prev_income = Number(pt.total);
    if (pt.type === 'expense') prev_expense = Number(pt.total);
  }

  let total_income = 0;
  let total_expense = 0;
  let total_transfer = 0;
  let self_transfer_count = 0;
  let counted_tx_count = 0;
  let slip_count = 0;

  const categories = listCategories();
  const catMap = new Map(categories.map((c) => [c.id, c]));

  const expByCat = new Map<string, { amount: number; count: number }>();
  const incByCat = new Map<string, { amount: number; count: number }>();
  const bucketMap = new Map<string, { income: number; expense: number }>();

  const useMonthlyBuckets = period === 'year' || period === 'all';

  for (const tx of txs) {
    if (tx.type === 'transfer') {
      self_transfer_count += 1;
      total_transfer += tx.amount;
      continue;
    }

    counted_tx_count += 1;
    if (tx.slip_image_url || tx.source !== 'manual') slip_count += 1;

    if (tx.type === 'income') {
      total_income += tx.amount;
      const entry = incByCat.get(tx.category_id) || { amount: 0, count: 0 };
      entry.amount += tx.amount;
      entry.count += 1;
      incByCat.set(tx.category_id, entry);
    } else {
      total_expense += tx.amount;
      const entry = expByCat.get(tx.category_id) || { amount: 0, count: 0 };
      entry.amount += tx.amount;
      entry.count += 1;
      expByCat.set(tx.category_id, entry);
    }

    const bucketKey = useMonthlyBuckets ? tx.transaction_date.slice(0, 7) : tx.transaction_date;
    const b = bucketMap.get(bucketKey) || { income: 0, expense: 0 };
    if (tx.type === 'income') b.income += tx.amount;
    else b.expense += tx.amount;
    bucketMap.set(bucketKey, b);
  }

  const buildBreakdown = (
    map: Map<string, { amount: number; count: number }>,
    total: number
  ): CategoryBreakdownItem[] => {
    return Array.from(map.entries())
      .map(([catId, data]) => {
        const meta = catMap.get(catId);
        return {
          category_id: catId,
          name: meta?.name || catId,
          color: meta?.color || '#94A3B8',
          icon: meta?.icon || 'tag',
          amount: Math.round(data.amount * 100) / 100,
          count: data.count,
          percentage: total > 0 ? Math.round((data.amount / total) * 1000) / 10 : 0,
        };
      })
      .sort((a, b) => b.amount - a.amount);
  };

  // Build clean contiguous time-series buckets for week/month/year
  const daily_series: DailySeriesPoint[] = [];
  const THAI_SHORT_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

  if (period === 'week' || period === 'month') {
    const startD = new Date(`${start}T00:00:00Z`);
    const endD = new Date(`${end}T00:00:00Z`);
    for (let d = new Date(startD); d <= endD; d.setUTCDate(d.getUTCDate() + 1)) {
      const iso = d.toISOString().slice(0, 10);
      const b = bucketMap.get(iso) || { income: 0, expense: 0 };
      const dayNum = d.getUTCDate();
      const monthIdx = d.getUTCMonth();
      daily_series.push({
        date: iso,
        label: period === 'week' ? `${dayNum} ${THAI_SHORT_MONTHS[monthIdx]}` : `${dayNum}`,
        income: Math.round(b.income * 100) / 100,
        expense: Math.round(b.expense * 100) / 100,
        net: Math.round((b.income - b.expense) * 100) / 100,
      });
    }
  } else if (period === 'year') {
    const yearStr = start.slice(0, 4);
    for (let m = 1; m <= 12; m++) {
      const key = `${yearStr}-${String(m).padStart(2, '0')}`;
      const b = bucketMap.get(key) || { income: 0, expense: 0 };
      daily_series.push({
        date: key,
        label: THAI_SHORT_MONTHS[m - 1],
        income: Math.round(b.income * 100) / 100,
        expense: Math.round(b.expense * 100) / 100,
        net: Math.round((b.income - b.expense) * 100) / 100,
      });
    }
  } else {
    const keys = Array.from(bucketMap.keys()).sort();
    for (const key of keys) {
      const b = bucketMap.get(key)!;
      const label =
        key.length === 7
          ? `${THAI_SHORT_MONTHS[Number(key.slice(5, 7)) - 1]} ${String((Number(key.slice(0, 4)) + 543) % 100)}`
          : key.slice(5);
      daily_series.push({
        date: key,
        label,
        income: Math.round(b.income * 100) / 100,
        expense: Math.round(b.expense * 100) / 100,
        net: Math.round((b.income - b.expense) * 100) / 100,
      });
    }
  }

  const net_balance = Math.round((total_income - total_expense) * 100) / 100;
  const savings_rate = total_income > 0 ? Math.round(((total_income - total_expense) / total_income) * 1000) / 10 : 0;
  const pctChange = (cur: number, prev: number) =>
    prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null;

  const summary: DashboardSummary = {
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
    prev_income: Math.round(prev_income * 100) / 100,
    prev_expense: Math.round(prev_expense * 100) / 100,
    income_change_pct: pctChange(total_income, prev_income),
    expense_change_pct: pctChange(total_expense, prev_expense),
    by_category_expense: buildBreakdown(expByCat, total_expense),
    by_category_income: buildBreakdown(incByCat, total_income),
    daily_series,
    recent_transactions: txs.slice(0, 8),
  };

  res.json(summary);
});

// --- Export CSV (UTF-8 with BOM for Excel Thai support) ---
app.get('/api/export/csv', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM transactions ORDER BY transaction_date DESC, transaction_time DESC, id DESC')
    .all() as Record<string, unknown>[];
  const txs = rows.map(mapTransactionRow);
  const catMap = new Map(listCategories().map((c) => [c.id, c.name]));

  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = [
    'วันที่',
    'เวลา',
    'ประเภท',
    'รายการ',
    'หมวดหมู่',
    'จำนวนเงิน (บาท)',
    'ธนาคาร',
    'ผู้โอน',
    'ผู้รับโอน',
    'บันทึกช่วยจำ',
    'รหัสอ้างอิง',
    'แหล่งที่มา',
  ];

  const lines = [
    headers.map(esc).join(','),
    ...txs.map((t: Transaction) =>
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
        t.source === 'slip_ai' ? 'สลิป (AI)' : t.source === 'slip_ocr' ? 'สลิป (OCR)' : 'จดเอง',
      ]
        .map(esc)
        .join(',')
    ),
  ];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="slipnote-ledger.csv"');
  res.send('\uFEFF' + lines.join('\r\n'));
});

// --- Demo Seed & Clear ---
app.post('/api/demo/seed', (_req, res) => {
  const inserted = seedDemoTransactions();
  res.json({ ok: true, inserted });
});

app.delete('/api/demo/clear', (_req, res) => {
  db.prepare('DELETE FROM transactions').run();
  res.json({ ok: true });
});

// Serve built frontend in production
const distDir = path.resolve(__dirname, '../dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`SlipNote API server listening on http://127.0.0.1:${PORT}`);
});
