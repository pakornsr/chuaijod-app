import type { Category, MerchantRule, ParsedSlipResult, TransactionType } from '../src/types/index.js';
import { classifySlipPrecise } from '../src/lib/thaiSlipParser.js';

const THAI_BOT_BANKS: Record<string, string> = {
  '002': 'กรุงเทพ (BBL)',
  '004': 'กสิกรไทย (K PLUS)',
  '006': 'กรุงไทย (Krungthai NEXT)',
  '011': 'ทีทีบี (ttb)',
  '014': 'ไทยพาณิชย์ (SCB)',
  '017': 'ซิตี้แบงก์ (Citi)',
  '020': 'สแตนดาร์ดชาร์เตอร์ด',
  '022': 'ซีไอเอ็มบี (CIMB)',
  '024': 'ยูโอบี (UOB)',
  '025': 'กรุงศรี (KMA)',
  '030': 'ออมสิน (MyMo)',
  '033': 'ธอส. (GHB)',
  '034': 'ธ.ก.ส. (BAAC)',
  '066': 'อิสลาม (iBank)',
  '067': 'ทิสโก้ (TISCO)',
  '069': 'เกียรตินาคินภัทร (KKP)',
  '070': 'ไอซีบีซี (ICBC)',
  '071': 'ไทยเครดิต',
  '073': 'แลนด์ แอนด์ เฮ้าส์ (LH Bank)',
};

const THAI_MONTHS: Record<string, number> = {
  'ม.ค.': 1, 'มค': 1, 'มกราคม': 1,
  'ก.พ.': 2, 'กพ': 2, 'กุมภาพันธ์': 2,
  'มี.ค.': 3, 'มีค': 3, 'มีนาคม': 3,
  'เม.ย.': 4, 'เมย': 4, 'เมษายน': 4,
  'พ.ค.': 5, 'พค': 5, 'พฤษภาคม': 5,
  'มิ.ย.': 6, 'มิย': 6, 'มิถุนายน': 6,
  'ก.ค.': 7, 'กค': 7, 'กรกฎาคม': 7,
  'ส.ค.': 8, 'สค': 8, 'สิงหาคม': 8,
  'ก.ย.': 9, 'กย': 9, 'กันยายน': 9,
  'ต.ค.': 10, 'ตค': 10, 'ตุลาคม': 10,
  'พ.ย.': 11, 'พย': 11, 'พฤศจิกายน': 11,
  'ธ.ค.': 12, 'ธค': 12, 'ธันวาคม': 12,
};

const ENG_MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function getTodayBangkokISO(): string {
  const now = new Date();
  const bkk = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return bkk.toISOString().slice(0, 10);
}

function getNowBangkokTime(): string {
  const now = new Date();
  const bkk = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return bkk.toISOString().slice(11, 16);
}

function thaiDigitsToArabic(text: string): string {
  const map: Record<string, string> = {
    '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4',
    '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9',
  };
  return text.replace(/[๐-๙]/g, (d) => map[d] || d);
}

/**
 * Parses Thai Bank Mini-QR (EMVCo TLV) payload found on KBank/SCB/KTB/BBL/ttb/BAY slips.
 * Example payload: 0041000600000101030040220014209121549999999995102TH9104XXXX
 */
export function parseThaiSlipQr(qrRaw: string | null | undefined): {
  bank?: string;
  bankCode?: string;
  referenceId?: string;
  raw?: string;
} | null {
  if (!qrRaw || qrRaw.length < 16) return null;
  const raw = qrRaw.trim();

  const parseTlv = (str: string): Record<string, string> => {
    const out: Record<string, string> = {};
    let idx = 0;
    while (idx + 4 <= str.length) {
      const tag = str.slice(idx, idx + 2);
      const len = Number.parseInt(str.slice(idx + 2, idx + 4), 10);
      if (Number.isNaN(len) || len < 0 || idx + 4 + len > str.length) break;
      out[tag] = str.slice(idx + 4, idx + 4 + len);
      idx += 4 + len;
    }
    return out;
  };

  const top = parseTlv(raw);
  if (top['00']) {
    const sub = parseTlv(top['00']);
    const bankCode = sub['01'];
    const ref = sub['02'];
    if (bankCode && ref) {
      return {
        bankCode,
        bank: THAI_BOT_BANKS[bankCode] || `ธนาคารรหัส ${bankCode}`,
        referenceId: ref,
        raw,
      };
    }
  }
  return { raw };
}

function detectBankFromText(text: string): string {
  const lower = text.toLowerCase();
  const checks: Array<[RegExp, string]> = [
    [/k\s*plus|kplus|กสิกร|kasikorn|make by kbank/i, 'กสิกรไทย (K PLUS)'],
    [/scb|ไทยพาณิชย์|siam commercial|easy\s*app/i, 'ไทยพาณิชย์ (SCB)'],
    [/krungthai|กรุงไทย|ktb|เป๋าตัง|paotang/i, 'กรุงไทย (Krungthai NEXT)'],
    [/bualuang|กรุงเทพ|bangkok bank|\bbbl\b/i, 'กรุงเทพ (BBL)'],
    [/\bttb\b|ทีทีบี|ทหารไทยธนชาต|tmbthanachart/i, 'ทีทีบี (ttb)'],
    [/krungsri|กรุงศรี|\bkma\b|ayudhya/i, 'กรุงศรี (KMA)'],
    [/mymo|ออมสิน|government savings|\bgsb\b/i, 'ออมสิน (MyMo)'],
    [/truemoney|ทรูมันนี่/i, 'TrueMoney Wallet'],
    [/shopeepay|ช้อปปี้เพย์/i, 'ShopeePay'],
    [/line\s*bk/i, 'LINE BK'],
    [/uob|ยูโอบี/i, 'ยูโอบี (UOB)'],
    [/kkp|เกียรตินาคิน/i, 'เกียรตินาคินภัทร (KKP)'],
    [/ธ\.ก\.ส\.|baac/i, 'ธ.ก.ส. (BAAC)'],
    [/promptpay|พร้อมเพย์/i, 'PromptPay'],
  ];
  for (const [re, name] of checks) {
    if (re.test(lower) || re.test(text)) return name;
  }
  return '';
}

function normalizeYear(rawYear: number): number {
  if (rawYear >= 2400) return rawYear - 543;
  if (rawYear >= 1900) return rawYear;
  // 2-digit year: Thai slips usually use 65-75 for BE 2565-2575 (2022-2032), or 20-35 for AD 2020-2035
  if (rawYear >= 50 && rawYear <= 99) return 2500 + rawYear - 543;
  return 2000 + rawYear;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function extractDateAndTime(text: string): { date: string; time: string } {
  const clean = thaiDigitsToArabic(text);
  let date = '';
  let time = '';

  // Time: HH:mm or HH:mm:ss
  const timeMatch = clean.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)(?::[0-5]\d)?\s*(?:น\.?|AM|PM)?/i);
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const min = Number(timeMatch[2]);
    if (/pm/i.test(timeMatch[0]) && hour < 12) hour += 12;
    if (/am/i.test(timeMatch[0]) && hour === 12) hour = 0;
    time = `${pad2(hour)}:${pad2(min)}`;
  }

  // Thai date: e.g. 28 ธ.ค. 69, 28 ธ.ค. 2569, 28 ธันวาคม 2569
  const thaiMonthKeys = Object.keys(THAI_MONTHS)
    .sort((a, b) => b.length - a.length)
    .map((m) => m.replace(/\./g, '\\.?'))
    .join('|');
  const thaiDateRe = new RegExp(`(\\d{1,2})\\s*(${thaiMonthKeys})\\s*(\\d{2,4})`, 'i');
  const thaiMatch = clean.match(thaiDateRe);
  if (thaiMatch) {
    const day = Number(thaiMatch[1]);
    const monthStr = thaiMatch[2].replace(/\s+/g, '');
    const monthKey = Object.keys(THAI_MONTHS).find(
      (k) => k.replace(/\./g, '') === monthStr.replace(/\./g, '')
    );
    const month = monthKey ? THAI_MONTHS[monthKey] : 1;
    const year = normalizeYear(Number(thaiMatch[3]));
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      date = `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  // English date: 28 Dec 2026 or 28 Dec 69
  if (!date) {
    const engMatch = clean.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+(\d{2,4})\b/i);
    if (engMatch) {
      const day = Number(engMatch[1]);
      const month = ENG_MONTHS[engMatch[2].toLowerCase().slice(0, 3)] || 1;
      const year = normalizeYear(Number(engMatch[3]));
      if (day >= 1 && day <= 31) {
        date = `${year}-${pad2(month)}-${pad2(day)}`;
      }
    }
  }

  // Numeric date: DD/MM/YYYY or YYYY-MM-DD
  if (!date) {
    const isoMatch = clean.match(/\b(20\d{2}|25\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
    if (isoMatch) {
      const year = normalizeYear(Number(isoMatch[1]));
      const month = Number(isoMatch[2]);
      const day = Number(isoMatch[3]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        date = `${year}-${pad2(month)}-${pad2(day)}`;
      }
    }
  }

  if (!date) {
    const dmyMatch = clean.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/);
    if (dmyMatch) {
      const day = Number(dmyMatch[1]);
      const month = Number(dmyMatch[2]);
      const year = normalizeYear(Number(dmyMatch[3]));
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        date = `${year}-${pad2(month)}-${pad2(day)}`;
      }
    }
  }

  return {
    date: date || getTodayBangkokISO(),
    time: time || getNowBangkokTime(),
  };
}

function extractAmount(text: string): number | null {
  const clean = thaiDigitsToArabic(text);
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const parseNum = (raw: string): number | null => {
    const cleaned = raw.replace(/,/g, '').trim();
    const val = Number.parseFloat(cleaned);
    if (!Number.isFinite(val) || val <= 0 || val > 50_000_000) return null;
    return Math.round(val * 100) / 100;
  };

  // Pass 1: Lines explicitly mentioning amount / Baht / THB (excluding fee/balance)
  const amountLineKeywords = /(จำนวน|ยอดเงิน|ยอดโอน|ยอดชำระ|รวมทั้งสิ้น|สุทธิ|amount|total|บาท|thb|฿)/i;
  const ignoreKeywords = /(ค่าธรรมเนียม|fee|คงเหลือ|balance|คะแนน|point|ส่วนลด)/i;

  for (const line of lines) {
    if (ignoreKeywords.test(line)) continue;
    if (amountLineKeywords.test(line)) {
      const match = line.match(/(?:฿|THB)?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})|\d+\.\d{2})\s*(?:บาท|THB)?/i);
      if (match) {
        const val = parseNum(match[1]);
        if (val != null) return val;
      }
      // Also allow integer amount with explicit บาท/THB
      const intMatch = line.match(/(?:จำนวน(?:เงิน)?|ยอด(?:โอน|ชำระ)?|amount|total|฿)\s*[:.]?\s*(\d{1,3}(?:,\d{3})*)\s*(?:บาท|THB)?/i);
      if (intMatch) {
        const val = parseNum(intMatch[1]);
        if (val != null) return val;
      }
    }
  }

  // Pass 2: Any decimal currency-formatted number (e.g. 145.00 or 1,250.50) not on fee line
  const candidates: number[] = [];
  for (const line of lines) {
    if (ignoreKeywords.test(line)) continue;
    const matches = line.matchAll(/\b(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})\b/g);
    for (const m of matches) {
      const val = parseNum(m[1]);
      if (val != null) candidates.push(val);
    }
  }
  if (candidates.length > 0) {
    return candidates[0];
  }

  return null;
}

function extractPartiesAndMeta(text: string): {
  sender: string;
  recipient: string;
  referenceId: string;
  memo: string;
} {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let sender = '';
  let recipient = '';
  let referenceId = '';
  let memo = '';

  const hasRealNameChars = (s: string) => {
    const cleaned = s
      .replace(/x{2,}|X{2,}|promptpay|พร้อมเพย์|biller|ref\s*\d*|บัญชี|ออมทรัพย์|กระแสรายวัน|thb|baht|บาท/gi, '')
      .replace(/[*•·"“”'`|_.,()[\]{}/\\:\-\d\s]+/g, '');
    return cleaned.length >= 2;
  };

  const isAccountMaskLine = (s: string) =>
    /^[xX*\d\-\s]{6,}$/.test(s) ||
    (!hasRealNameChars(s) && /x{2,}|X{2,}|\*{2,}/i.test(s)) ||
    /^(?:เลขที่บัญชี|บัญชี|promptpay|พร้อมเพย์|biller|รหัสลูกค้า|ref\s*1|ref\s*2)/i.test(s);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1] || '';

    // Sender (note: do not use \b with Thai unicode chars)
    if (!sender && /^(?:จาก|ผู้โอน|from)(?:\s*[:：-]|\s|$)/i.test(line)) {
      const inline = line.replace(/^(?:จาก|ผู้โอน|from)\s*[:：-]?\s*/i, '').trim();
      if (inline.length >= 2 && !isAccountMaskLine(inline)) {
        sender = inline;
      } else if (next && !isAccountMaskLine(next)) {
        sender = next;
      }
    }

    // Recipient
    if (!recipient && /^(?:ไปยัง|ถึง|ผู้รับ(?:โอน)?|เข้าบัญชี|ร้านค้า|ชำระให้|to|merchant)(?:\s*[:：-]|\s|$)/i.test(line)) {
      const inline = line.replace(/^(?:ไปยัง|ถึง|ผู้รับ(?:โอน)?|เข้าบัญชี|ร้านค้า|ชำระให้|to|merchant)\s*[:：-]?\s*/i, '').trim();
      if (inline.length >= 2 && !isAccountMaskLine(inline)) {
        recipient = inline;
      } else if (next && !isAccountMaskLine(next)) {
        recipient = next;
      }
    }

    // Reference ID
    if (!referenceId && /(?:เลข\s*ที่\s*ราย\s*การ|รหัส\s*อ้าง\s*อิง|เลข\s*ที่\s*อ้าง\s*อิง|transaction\s*id|ref(?:erence)?(?:\s*no\.?|\s*id)?)/i.test(line)) {
      const inline = line.replace(/.*?(?:เลข\s*ที่\s*ราย\s*การ|รหัส\s*อ้าง\s*อิง|เลข\s*ที่\s*อ้าง\s*อิง|transaction\s*id|ref(?:erence)?(?:\s*no\.?|\s*id)?)\s*[:：.#-]?\s*/i, '').trim();
      const token = inline.match(/[A-Za-z0-9]{8,}/)?.[0] || next.match(/^[A-Za-z0-9]{8,}$/)?.[0] || '';
      if (token) referenceId = token;
    }

    // Memo
    if (!memo && /^(?:บันทึก\s*ช่วย\s*จ[ำํา]|บันทึก|หมาย\s*เหตุ|ข้อความ|memo|note)(?:\s*[:：-]|\s|$)/i.test(line)) {
      const inline = line.replace(/^(?:บันทึก\s*ช่วย\s*จ[ำํา]|บันทึก|หมาย\s*เหตุ|ข้อความ|memo|note)\s*[:：-]?\s*/i, '').trim();
      memo = inline || next;
    }
  }

  return { sender, recipient, referenceId, memo };
}

export function categorizeTransaction(params: {
  rawText: string;
  sender: string;
  recipient: string;
  memo: string;
  categories: Category[];
  merchantRules: MerchantRule[];
  accountNames: string[];
  ownAccountNumbers?: string[];
}): {
  type: TransactionType;
  is_self_transfer: boolean;
  category_id: string;
  title: string;
  reasoning: string;
  confidence: number;
} {
  const res = classifySlipPrecise({
    sender: params.sender,
    recipient: params.recipient,
    memo: params.memo,
    rawText: params.rawText,
    bank: '',
    categories: params.categories,
    merchantRules: params.merchantRules,
    accountNames: params.accountNames,
    ownAccountNumbers: params.ownAccountNumbers,
  });
  return {
    type: res.type,
    is_self_transfer: res.is_self_transfer,
    category_id: res.category_id,
    title: res.title,
    reasoning: res.reasoning,
    confidence: res.is_self_transfer ? 0.94 : res.matched_confident ? 0.88 : 0.65,
  };
}

export function parseSlipFromText(params: {
  rawText: string;
  qrRaw?: string | null;
  categories: Category[];
  merchantRules: MerchantRule[];
  accountNames: string[];
  ownAccountNumbers?: string[];
}): Omit<ParsedSlipResult, 'slip_image_url' | 'duplicate_of'> {
  const qr = parseThaiSlipQr(params.qrRaw);
  const rawText = (params.rawText || '').trim();
  const bank = detectBankFromText(rawText) || qr?.bank || '';
  const { date, time } = extractDateAndTime(rawText);
  const amount = extractAmount(rawText);
  const { sender, recipient, referenceId, memo } = extractPartiesAndMeta(rawText);
  const finalRef = qr?.referenceId || referenceId;

  const catResult = categorizeTransaction({
    rawText,
    sender,
    recipient,
    memo,
    categories: params.categories,
    merchantRules: params.merchantRules,
    accountNames: params.accountNames,
    ownAccountNumbers: params.ownAccountNumbers,
  });

  const engine = rawText.length > 5 ? 'offline_ocr' : 'qr_only';

  return {
    is_self_transfer: catResult.is_self_transfer,
    type: catResult.type,
    amount,
    title: catResult.title,
    category_id: catResult.category_id,
    transaction_date: date,
    transaction_time: time,
    bank,
    sender,
    recipient,
    reference_id: finalRef,
    memo,
    confidence: amount != null ? catResult.confidence : Math.min(0.45, catResult.confidence),
    reasoning: catResult.reasoning,
    engine,
    raw_text: rawText,
  };
}
