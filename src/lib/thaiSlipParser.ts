import type { Category, MerchantRule, ParsedSlipResult, TransactionType } from '../types';
import { getNowBangkokTime, getTodayBangkokISO } from './format';

export interface OcrBoundingLine {
  text: string;
  top?: number;
  left?: number;
  width?: number;
  height?: number;
}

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
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function thaiDigitsToArabic(text: string): string {
  const map: Record<string, string> = {
    '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4',
    '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9',
  };
  return text.replace(/[๐-๙]/g, (d) => map[d] || d);
}

/**
 * Parses Thai Bank Mini-QR (EMVCo TLV) payload found on KBank/SCB/KTB/BBL/ttb/BAY/GSB slips.
 * Also recognizes PromptPay/Thai QR payloads (`5102TH` / `0041...`).
 */
export function parseThaiSlipQr(qrRaw: string | null | undefined): {
  bank?: string;
  bankCode?: string;
  referenceId?: string;
  isBankSlipQr?: boolean;
  raw?: string;
} | null {
  if (!qrRaw || qrRaw.trim().length < 16) return null;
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
        isBankSlipQr: true,
        raw,
      };
    }
  }
  // Some slips embed 000001 + bankCode in slightly different TLV padding
  const fallbackMatch = raw.match(/00060000010103(\d{3})02(\d{2})([A-Za-z0-9]+)/);
  if (fallbackMatch) {
    const bankCode = fallbackMatch[1];
    const refLen = Number.parseInt(fallbackMatch[2], 10);
    const ref = fallbackMatch[3].slice(0, refLen);
    return {
      bankCode,
      bank: THAI_BOT_BANKS[bankCode] || `ธนาคารรหัส ${bankCode}`,
      referenceId: ref,
      isBankSlipQr: true,
      raw,
    };
  }
  return { raw, isBankSlipQr: false };
}

export function detectBankFromText(text: string): string {
  const lower = text.toLowerCase();
  const checks: Array<[RegExp, string]> = [
    [/make\s*by\s*kbank/i, 'MAKE by KBank'],
    [/k\s*plus|kplus|กสิกร|kasikorn/i, 'กสิกรไทย (K PLUS)'],
    [/scb|ไทยพาณิชย์|siam commercial|easy\s*app/i, 'ไทยพาณิชย์ (SCB)'],
    [/krungthai|กรุงไทย|\bktb\b|เป๋าตัง|paotang/i, 'กรุงไทย (Krungthai NEXT)'],
    [/bualuang|กรุงเทพ|bangkok\s*bank|\bbbl\b/i, 'กรุงเทพ (BBL)'],
    [/\bttb\b|ทีทีบี|ทหารไทยธนชาต|tmbthanachart/i, 'ทีทีบี (ttb)'],
    [/krungsri|กรุงศรี|\bkma\b|ayudhya/i, 'กรุงศรี (KMA)'],
    [/mymo|ออมสิน|government savings|\bgsb\b/i, 'ออมสิน (MyMo)'],
    [/truemoney|ทรูมันนี่/i, 'TrueMoney Wallet'],
    [/shopeepay|ช้อปปี้เพย์/i, 'ShopeePay'],
    [/line\s*bk/i, 'LINE BK'],
    [/\buob\b|ยูโอบี/i, 'ยูโอบี (UOB)'],
    [/\bkkp\b|เกียรตินาคิน/i, 'เกียรตินาคินภัทร (KKP)'],
    [/ธ\.ก\.ส\.|\bbaac\b/i, 'ธ.ก.ส. (BAAC)'],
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
  if (rawYear >= 50 && rawYear <= 99) return 2500 + rawYear - 543;
  return 2000 + rawYear;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function extractDateAndTime(text: string, fallbackTimestampMs?: number): { date: string; time: string } {
  const clean = thaiDigitsToArabic(text);
  let date = '';
  let time = '';

  // Time: HH:mm or HH:mm:ss (require colon or explicit น. to avoid confusing decimals like 14.50 Baht!)
  const timeMatch =
    clean.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*(?:น\.?|AM|PM)?/i) ||
    clean.match(/\b([01]?\d|2[0-3])\.([0-5]\d)\s*น\.?/i);
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const min = Number(timeMatch[2]);
    if (/pm/i.test(timeMatch[0]) && hour < 12) hour += 12;
    if (/am/i.test(timeMatch[0]) && hour === 12) hour = 0;
    time = `${pad2(hour)}:${pad2(min)}`;
  }

  // Thai date: 28 ธ.ค. 69 / 28 ธ.ค. 2569 / 28 ธันวาคม 2569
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
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 2018 && year <= 2035) {
      date = `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  // English date: 28 Dec 2026 / 28 Dec 69
  if (!date) {
    const engMatch = clean.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{2,4})\b/i);
    if (engMatch) {
      const day = Number(engMatch[1]);
      const month = ENG_MONTHS[engMatch[2].toLowerCase().slice(0, 3)] || 1;
      const year = normalizeYear(Number(engMatch[3]));
      if (day >= 1 && day <= 31 && year >= 2018 && year <= 2035) {
        date = `${year}-${pad2(month)}-${pad2(day)}`;
      }
    }
  }

  // Numeric date: DD/MM/YYYY or DD-MM-YYYY
  if (!date) {
    const dmyMatch = clean.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/);
    if (dmyMatch) {
      const day = Number(dmyMatch[1]);
      const month = Number(dmyMatch[2]);
      const year = normalizeYear(Number(dmyMatch[3]));
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 2018 && year <= 2035) {
        date = `${year}-${pad2(month)}-${pad2(day)}`;
      }
    }
  }

  // Fallback to photo's actual dateTaken timestamp (accurate for mobile banking slips saved straight to album!)
  if ((!date || !time) && fallbackTimestampMs && fallbackTimestampMs > 1_500_000_000_000) {
    const bkk = new Date(fallbackTimestampMs + 7 * 60 * 60 * 1000);
    if (!date) date = bkk.toISOString().slice(0, 10);
    if (!time) time = bkk.toISOString().slice(11, 16);
  }

  return { date: date || getTodayBangkokISO(), time: time || getNowBangkokTime() };
}

/**
 * Multi-source scored Baht amount extractor built specifically for real Thai mobile banking slips
 * (K PLUS, SCB EASY, Krungthai NEXT, BBL, ttb, KMA, MyMo, MAKE, TrueMoney).
 */
function extractAmountSmart(
  thaiText: string,
  mlkitText: string,
  mlkitLines?: OcrBoundingLine[]
): number | null {
  const ignoreKeywords = /(ค่าธรรมเนียม|fee|คงเหลือ|balance|คะแนน|point|ส่วนลด|อ้างอิง|ref|เลขที่|รหัส|biller|บัญชี|โทร|tel)/i;
  const strongAmountKeywords = /(จำนวน|ยอดเงิน|ยอดโอน|ยอดชำระ|รวมทั้งสิ้น|สุทธิ|amount|total|บาท|thb|฿)/i;

  const parseCurrency = (raw: string): number | null => {
    const cleaned = raw.replace(/,/g, '').replace(/\s+/g, '').trim();
    const val = Number.parseFloat(cleaned);
    if (!Number.isFinite(val) || val <= 0 || val > 50_000_000) return null;
    return Math.round(val * 100) / 100;
  };

  interface AmountCandidate {
    value: number;
    score: number;
  }

  const candidates: AmountCandidate[] = [];

  const scanLines = (lines: OcrBoundingLine[], isMlkit: boolean) => {
    const maxLineHeight = lines.reduce((m, l) => Math.max(m, l.height || 0), 0);

    for (let i = 0; i < lines.length; i++) {
      const line = thaiDigitsToArabic(lines[i].text || '').trim();
      if (!line) continue;
      const prevLine = i > 0 ? thaiDigitsToArabic(lines[i - 1].text || '') : '';
      const nextLine = i + 1 < lines.length ? thaiDigitsToArabic(lines[i + 1].text || '') : '';

      // Skip obvious fee/balance/account lines
      if (ignoreKeywords.test(line)) continue;
      // Skip if previous line was literally "ค่าธรรมเนียม" or "Fee" and this line is tiny/zero
      const prevIsFee = /(ค่าธรรมเนียม|fee)/i.test(prevLine);

      // Look for decimal currency numbers like 145.00, 1,250.50, ฿268.00
      const decimalMatches = line.matchAll(/(?:฿|THB)?\s*(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})\s*(?:บาท|THB|บ\.)?/gi);
      for (const m of decimalMatches) {
        // Avoid times like "13.45 น."
        const after = line.slice((m.index || 0) + m[0].length).trim();
        if (/^น\.?/i.test(after)) continue;

        const val = parseCurrency(m[1]);
        if (val == null || val === 0) continue;

        let score = 50;
        if (isMlkit) score += 35; // ML Kit digits are far cleaner than Tesseract on patterned slip themes!
        if (strongAmountKeywords.test(line)) score += 60;
        else if (strongAmountKeywords.test(prevLine) || strongAmountKeywords.test(nextLine)) score += 35;
        if (/(฿|THB|บาท)/i.test(m[0])) score += 35;
        if (prevIsFee && val < 50) score -= 55;

        // Visual prominence bonus (real bank slips render transfer amount in noticeably larger text!)
        const h = lines[i].height || 0;
        if (isMlkit && maxLineHeight > 0 && h >= maxLineHeight * 0.65) {
          score += 40;
        }

        // Slight preference for amounts appearing in the main body (not footer)
        if (i <= Math.ceil(lines.length * 0.78)) score += 10;

        candidates.push({ value: val, score });
      }

      // Also check integer amounts ONLY when explicitly accompanied by บาท / THB / ฿ / จำนวน
      if (strongAmountKeywords.test(line)) {
        const intMatch = line.match(/(?:จำนวน(?:เงิน)?|ยอด(?:โอน|ชำระ)?|amount|total|฿)\s*[:.]?\s*(\d{1,3}(?:,\d{3})*)\s*(?:บาท|THB)?/i);
        if (intMatch && !line.includes('.')) {
          const val = parseCurrency(intMatch[1]);
          if (val != null && val >= 1 && val !== 2568 && val !== 2569 && val !== 2570 && val !== 2025 && val !== 2026) {
            candidates.push({ value: val, score: isMlkit ? 85 : 65 });
          }
        }
      }
    }
  };

  if (mlkitLines && mlkitLines.length > 0) {
    scanLines(mlkitLines, true);
  } else if (mlkitText.trim()) {
    scanLines(
      mlkitText.split(/\r?\n/).map((t) => ({ text: t })),
      true
    );
  }

  if (thaiText.trim()) {
    scanLines(
      thaiText.split(/\r?\n/).map((t) => ({ text: t })),
      false
    );
  }

  if (candidates.length === 0) return null;

  // Boost amounts agreed on by both ML Kit and Thai OCR!
  const freq = new Map<number, number>();
  for (const c of candidates) {
    freq.set(c.value, (freq.get(c.value) || 0) + 1);
  }
  candidates.sort((a, b) => {
    const scoreA = a.score + ((freq.get(a.value) || 1) > 1 ? 30 : 0);
    const scoreB = b.score + ((freq.get(b.value) || 1) > 1 ? 30 : 0);
    return scoreB - scoreA;
  });

  return candidates[0].value;
}

function extractMaskedAccountDigits(line: string): string {
  // Match masked bank accounts (XXX-X-XX123-4, xxx-x-x5678-x, XXX-1-9012-X, 08X-XXX-5678, 4417-70xx-xxxx-7330)
  const lower = line.toLowerCase();
  if (!/(x{2,}|\*{2,})/.test(lower)) return '';
  if (/(บาท|thb|ค่าธรรมเนียม|จำนวน)/i.test(line)) return '';
  // Ignore lines that are clearly person names with masked surnames like "สมชาย จ***"
  const lettersOnly = line
    .replace(/promptpay|พร้อมเพย์|biller|บัญชี|ออมทรัพย์/gi, '')
    .replace(/[xX]/g, '')
    .replace(/[^ก-๙a-zA-Z]/g, '');
  if (lettersOnly.length >= 3) return '';

  const digits = line.replace(/[^0-9]/g, '');
  if (digits.length >= 3 && digits.length <= 10) {
    return digits.slice(-4);
  }
  return '';
}

function extractPartiesAndMeta(thaiText: string, mlkitText: string) {
  const stripOcrIconPrefix = (s: string) =>
    s
      .replace(/^[|!•·°๐®©»><\[\](){}]+\s*/g, '')
      .replace(/^(?:สู|ลุ|ดุ|ฤ|ป|อ|ด|ร|ว|o|v|a|e|c|q)\|\s*/gi, '')
      .trim();

  const thaiLines = thaiText.split(/\r?\n/).map((l) => stripOcrIconPrefix(l)).filter(Boolean);
  const mlLines = mlkitText.split(/\r?\n/).map((l) => stripOcrIconPrefix(l)).filter(Boolean);
  const combinedLines = [...thaiLines, ...mlLines];

  let sender = '';
  let recipient = '';
  let fromAccount = '';
  let toAccount = '';
  let referenceId = '';
  let memo = '';

  const hasRealNameChars = (s: string) => {
    const cleaned = s
      .replace(/x{2,}|X{2,}|promptpay|พร้อมเพย์|biller|ref\s*\d*|บัญชี|ออมทรัพย์|กระแสรายวัน|thb|baht|บาท/gi, '')
      .replace(/[*•·"“”'`|_.,()[\]{}/\\:\-\d\s]+/g, '');
    return cleaned.length >= 2;
  };

  const isAccountMaskLine = (s: string) =>
    /^[xX*\d\-\s.]{5,}$/.test(s) ||
    (!hasRealNameChars(s) && /x{2,}|X{2,}|\*{2,}/i.test(s)) ||
    /^(?:เลขที่บัญชี|บัญชี|promptpay|พร้อมเพย์|biller|รหัสลูกค้า|ref\s*1|ref\s*2)/i.test(s);

  const isHeaderOrNoiseLine = (s: string) =>
    s.length < 2 ||
    /^(โอนเงินสำเร็จ|ชำระเงินสำเร็จ|จ่ายบิลสำเร็จ|รายการสำเร็จ|เติมเงินสำเร็จ|ทำรายการสำเร็จ|ตรวจสอบสลิป|สแกนตรวจสอบ|โอนเงิน|ชำระเงิน|จ่ายบิล|k\s*plus|scb|scb\s*easy|krungthai|bualuang|ttb|kma|krungsri|mufg|a\s*member\s*of\s*mufg|mymo|promptpay|ธ\.?\s*กสิกร(?:ไทย)?|ธ\.?\s*ไทยพาณิชย์|ธ\.?\s*กรุงไทย|ธ\.?\s*กรุงเทพ|ธ\.?\s*ทีทีบี|ธ\.?\s*กรุงศรี(?:อยุธยา)?|ธ\.?\s*ออมสิน|กสิกรไทย|กรุงไทย|ไทยพาณิชย์|กรุงเทพ|กรุงศรี|ออมสิน|พร้อมเพย์|จาก|ไปยัง|ถึง|ไปที่|จำนวน(?:เงิน)?|ค่าธรรมเนียม|เลขที่รายการ|รหัสอ้างอิง|บันทึกช่วยจำ|วันที่ทำรายการ|ฟรี|บาท|thb)$/i.test(
      s.trim()
    ) ||
    /^(โอนเงินสำเร็จ|ชำระเงินสำเร็จ|จ่ายบิลสำเร็จ|รายการสำเร็จ|เติมเงินสำเร็จ|ทำรายการสำเร็จ|ตรวจสอบสลิป|สแกนตรวจสอบ|k\s*plus|scb\s*easy|krungthai|bualuang|krungsri|mufg|a\s*member\s*of\s*mufg|ธ\.?\s*กสิกร|ธ\.?\s*ไทยพาณิชย์|ธ\.?\s*กรุงไทย|ธ\.?\s*กรุงเทพ|ธ\.?\s*ทีทีบี|ธ\.?\s*กรุงศรี|ธ\.?\s*ออมสิน|จำนวน|ค่าธรรมเนียม|เลขที่รายการ|รหัสอ้างอิง|บันทึกช่วยจำ|วันที่ทำรายการ)/i.test(
      s
    ) ||
    /\bmufg\b|member\s+of\s+mufg/i.test(s) ||
    /^\d{1,2}\s*(ม\.?ค|ก\.?พ|มี\.?ค|เม\.?ย|พ\.?ค|มิ\.?ย|ก\.?ค|ส\.?ค|ก\.?ย|ต\.?ค|พ\.?ย|ธ\.?ค|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(
      s
    ) ||
    /^\d{1,3}(?:,\d{3})*\.\d{2}/.test(s);

  // Extract masked account digits (prefer ML Kit since digits & X are crystal clear!)
  const extractMaskDigitsList = (lines: string[]) => {
    const out: string[] = [];
    for (const l of lines) {
      const d = extractMaskedAccountDigits(l);
      if (d) out.push(d);
    }
    return out;
  };
  const mlAccounts = extractMaskDigitsList(mlLines);
  const thaiAccounts = extractMaskDigitsList(thaiLines);
  const pickedAccounts = mlAccounts.length >= 2 ? mlAccounts : mlAccounts.length > 0 ? mlAccounts : thaiAccounts;
  if (pickedAccounts.length >= 1) fromAccount = pickedAccounts[0];
  if (pickedAccounts.length >= 2) toAccount = pickedAccounts[1];

  // Pass 1: Explicit Thai / English labels (tolerate 1-3 char OCR icon noise before จาก / ไปยัง!)
  for (let i = 0; i < combinedLines.length; i++) {
    const line = combinedLines[i];
    const next = combinedLines[i + 1] || '';

    if (!sender && /^(?:.{0,3}\s)?(?:จาก|ผู้โอน|from)(?:\s*[:：-]|\s|$)/i.test(line)) {
      const inline = line.replace(/^(?:.{0,3}\s)?(?:จาก|ผู้โอน|from)\s*[:：-]?\s*/i, '').trim();
      if (inline.length >= 2 && !isAccountMaskLine(inline) && !isHeaderOrNoiseLine(inline)) sender = inline;
      else if (next && !isAccountMaskLine(next) && !isHeaderOrNoiseLine(next)) sender = next;
    }

    if (
      !recipient &&
      /^(?:.{0,3}\s)?(?:ไปยัง|ไปที่|ถึง|ผู้รับ(?:โอน)?|เข้าบัญชี|ร้านค้า|ชำระให้|to|merchant|biller)(?:\s*[:：-]|\s|$)/i.test(line)
    ) {
      const inline = line
        .replace(/^(?:.{0,3}\s)?(?:ไปยัง|ไปที่|ถึง|ผู้รับ(?:โอน)?|เข้าบัญชี|ร้านค้า|ชำระให้|to|merchant|biller)\s*[:：-]?\s*/i, '')
        .trim();
      if (inline.length >= 2 && !isAccountMaskLine(inline) && !isHeaderOrNoiseLine(inline)) recipient = inline;
      else if (next && !isAccountMaskLine(next) && !isHeaderOrNoiseLine(next)) recipient = next;
    }

    if (
      !referenceId &&
      /(?:เลข\s*ที่\s*ราย\s*การ|รหัส\s*อ้าง\s*อิง|เลข\s*ที่\s*อ้าง\s*อิง|หมาย\s*เลข\s*อ้าง\s*อิง|transaction\s*id|ref(?:erence)?(?:\s*no\.?|\s*id)?)/i.test(
        line
      )
    ) {
      const inline = line
        .replace(
          /.*?(?:เลข\s*ที่\s*ราย\s*การ|รหัส\s*อ้าง\s*อิง|เลข\s*ที่\s*อ้าง\s*อิง|หมาย\s*เลข\s*อ้าง\s*อิง|transaction\s*id|ref(?:erence)?(?:\s*no\.?|\s*id)?)\s*[:：.#-]?\s*/i,
          ''
        )
        .trim();
      const token = inline.match(/[A-Za-z0-9]{8,}/)?.[0] || next.match(/^[A-Za-z0-9]{8,}$/)?.[0] || '';
      if (token) referenceId = token;
    }

    if (!memo && /^(?:บันทึก\s*ช่วย\s*จ[ำํา]|บันทึก|หมาย\s*เหตุ|ข้อความ|memo|note)(?:\s*[:：-]|\s|$)/i.test(line)) {
      const inline = line
        .replace(/^(?:บันทึก\s*ช่วย\s*จ[ำํา]|บันทึก|หมาย\s*เหตุ|ข้อความ|memo|note)\s*[:：-]?\s*/i, '')
        .trim();
      if (inline.length >= 1) memo = inline;
      else if (next && !isHeaderOrNoiseLine(next) && !isAccountMaskLine(next)) memo = next;
    }
  }

  // Pass 2: Positional extraction for K PLUS / Krungsri / SCB / BBL (names sit 1-2 lines above xxx-x-x masks!)
  // IMPORTANT: Do NOT deduplicate candidates — on self-transfers, sender and recipient have the EXACT SAME name!
  const extractPositionalSlots = (lines: string[]): string[] => {
    const slots: string[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cur = lines[i];
      if (!/(x{2,}|X{2,}|xxx-\d|biller|พร้อมเพย์|promptpay)/i.test(cur)) continue;
      // Ignore masked person names like "สมชาย จ***" as anchor; anchor ONLY on account mask lines
      if (!isAccountMaskLine(cur)) continue;

      let picked = '';
      for (let back = 1; back <= 2 && i - back >= 0; back++) {
        const cand = lines[i - back];
        if (!isHeaderOrNoiseLine(cand) && !isAccountMaskLine(cand) && hasRealNameChars(cand) && cand.length >= 2) {
          picked = cand;
          break;
        }
      }
      slots.push(picked);
      if (slots.length >= 2) break;
    }
    return slots;
  };

  if (!sender || !recipient) {
    const thaiSlots = extractPositionalSlots(thaiLines);
    const mlSlots = extractPositionalSlots(mlLines);

    const pickBetterSlot = (tVal?: string, mVal?: string): string => {
      const t = (tVal || '').trim();
      const m = (mVal || '').trim();
      const tHasThai = /[ก-๙]{2,}/.test(t);
      const mHasLatin = /[A-Za-z]{3,}/.test(m);
      // Prefer Thai OCR when it actually contains Thai characters; prefer ML Kit when line is English (e.g. Krungsri SOMCHAI ...)
      if (tHasThai) return t;
      if (mHasLatin) return m;
      return t || m;
    };

    const slot0 = pickBetterSlot(thaiSlots[0], mlSlots[0]);
    const slot1 = pickBetterSlot(thaiSlots[1], mlSlots[1]);

    if (!sender && slot0) sender = slot0;
    if (!recipient && slot1) recipient = slot1;
  }

  // Pass 3: If still no reference ID, pick long alphanumeric slip transaction token from ML Kit
  if (!referenceId) {
    for (const l of mlLines) {
      const m = l.match(/\b([0-9]{8,}[A-Z]{2,}[0-9A-Z]{4,}|[A-Z]{2,}[0-9]{10,}|202\d{13,})\b/);
      if (m) {
        referenceId = m[1];
        break;
      }
    }
  }

  return { sender, recipient, fromAccount, toAccount, referenceId, memo };
}

function buildNiceTitle(recipient: string, memo: string, sender: string, type: TransactionType, catName: string, bank: string) {
  const cleanMemo = memo.trim();
  const cleanRecipient = recipient.trim();
  const cleanSender = sender.trim();
  if (type === 'transfer') {
    if (cleanMemo && cleanMemo.length <= 40) return cleanMemo;
    return bank ? `ย้ายเงินบัญชีตัวเอง (${bank})` : 'ย้ายเงินระหว่างบัญชีตัวเอง';
  }
  if (cleanMemo && cleanMemo.length <= 40) {
    if (cleanRecipient && !cleanMemo.toLowerCase().includes(cleanRecipient.toLowerCase()) && cleanRecipient.length <= 24) {
      return `${cleanMemo} · ${cleanRecipient}`;
    }
    return cleanMemo;
  }
  if (type === 'income') {
    if (cleanSender) return `รับโอนจาก ${cleanSender}`;
    return bank ? `รับโอนผ่าน ${bank}` : catName || 'รายรับจากสลิป';
  }
  if (cleanRecipient) return cleanRecipient;
  if (catName && catName !== 'รายจ่ายอื่นๆ') return catName;
  return bank ? `โอนผ่าน ${bank}` : 'รายการจากสลิป';
}

const GENERIC_PARTY_TOKENS = new Set([
  'บัญชี', 'ธนาคาร', 'พร้อมเพย์', 'promptpay', 'wallet', 'truemoney', 'kbank', 'kplus',
  'scb', 'ktb', 'bbl', 'ttb', 'kma', 'gsb', 'mymo', 'make', 'บริษัท', 'บจก', 'บมจ',
  'หจก', 'ร้าน', 'ร้านค้า', 'shop', 'store', 'company', 'co', 'ltd', 'public', 'bank',
  'account', 'saving', 'savings', 'ออมทรัพย์', 'กระแสรายวัน', 'mr', 'ms', 'mrs', 'miss', 'khun',
]);

function stripThaiMarks(s: string): string {
  // Remove Thai tone marks & thanthakhat (็ ่ ้ ๊ ๋ ์) so minor OCR drops still match
  return s.replace(/[\u0E47-\u0E4E]/g, '');
}

function parsePersonIdentity(raw: string): {
  cleaned: string;
  firstToken: string;
  secondToken: string;
  hasMask: boolean;
} {
  const hasMask = /[*xX]{2,}|[“”"']{2,}/.test(raw);
  const stripped = raw
    .trim()
    .toLowerCase()
    .replace(/^(?:นางสาว|นาย|นาง|น\.?\s*ส\.?|ด\.?\s*ช\.?|ด\.?\s*ญ\.?|คุณ|mr\.?|mrs\.?|ms\.?|miss|khun)\s*/i, '')
    .replace(/[*•·"“”'`|_.,()[\]{}/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const tokens = stripped
    .split(' ')
    .map((t) => stripThaiMarks(t.trim()))
    .filter((t) => t.length >= 1 && !/^[x0-9]+$/.test(t));

  const meaningful = tokens.filter((t) => t.length >= 2 && !GENERIC_PARTY_TOKENS.has(t));
  const firstToken = meaningful[0] || '';
  const secondToken = meaningful[1] || (tokens.length >= 2 && tokens[1] !== firstToken ? tokens[1] : '');

  return { cleaned: stripThaiMarks(stripped), firstToken, secondToken, hasMask };
}

const THAI_CONSONANT_MAP: Record<string, string> = {
  ก: 'k', ข: 'k', ฃ: 'k', ค: 'k', ฅ: 'k', ฆ: 'k',
  ง: 'n',
  จ: 'c', ฉ: 'c', ช: 'c', ซ: 's', ฌ: 'c',
  ญ: 'y',
  ฎ: 'd', ฏ: 't', ฐ: 't', ฑ: 't', ฒ: 't', ณ: 'n',
  ด: 'd', ต: 't', ถ: 't', ท: 't', ธ: 't', น: 'n',
  บ: 'b', ป: 'p', ผ: 'p', ฝ: 'f', พ: 'p', ฟ: 'f', ภ: 'p',
  ม: 'm', ย: 'y', ร: 'r', ล: 'l', ว: 'w',
  ศ: 's', ษ: 's', ส: 's', ห: 'h', ฬ: 'l', อ: '', ฮ: 'h',
};

function getPhoneticSkeletons(token: string): string[] {
  const clean = token.trim().toLowerCase();
  if (!clean) return [];

  if (/[ก-๙]/.test(clean)) {
    const convert = (raw: string) => {
      let out = '';
      for (const ch of raw.replace(/[\u0E30-\u0E3A\u0E40-\u0E4E]/g, '')) {
        if (ch in THAI_CONSONANT_MAP) out += THAI_CONSONANT_MAP[ch];
      }
      return out.replace(/(.)\1+/g, '$1');
    };
    const withSilent = convert(clean);
    const withoutSilent = convert(clean.replace(/[\u0E01-\u0E2E]\u0E4C/g, ''));
    const set = new Set<string>();
    if (withSilent.length >= 3) {
      set.add(withSilent);
      // Thai final ล/ร often romanizes to n or l interchangeably (e.g. ณัฐพล -> Nattapon/Nattapol)
      set.add(withSilent.replace(/[lr]$/, 'n'));
    }
    if (withoutSilent.length >= 3) {
      set.add(withoutSilent);
      set.add(withoutSilent.replace(/[lr]$/, 'n'));
    }
    return Array.from(set);
  }

  if (/[a-z]/.test(clean)) {
    const s = clean
      .replace(/[^a-z]/g, '')
      .replace(/a[iy]\b/g, 'y')
      .replace(/ph/g, 'p')
      .replace(/th/g, 't')
      .replace(/kh/g, 'k')
      .replace(/ch/g, 'c')
      .replace(/ng/g, 'n')
      .replace(/sh/g, 's')
      .replace(/ck/g, 'k')
      .replace(/[aeiou]/g, '')
      .replace(/v/g, 'w')
      .replace(/g/g, 'k')
      .replace(/j/g, 'c')
      .replace(/q/g, 'k')
      .replace(/z/g, 's')
      .replace(/(.)\1+/g, '$1');
    if (s.length < 3) return [];
    const set = new Set<string>([s, s.replace(/[lr]$/, 'n')]);
    return Array.from(set);
  }

  return [];
}

export function tokensMatchSameName(tokenA: string, tokenB: string): boolean {
  if (!tokenA || !tokenB) return false;
  if (tokenA === tokenB) return true;
  if (tokenA.length < 3 || tokenB.length < 3) return false;

  // Cross-language Thai <-> English (e.g. "สมชาย" <-> "somchai", "กานดา" <-> "kanda")
  const aThai = /[ก-๙]/.test(tokenA);
  const bThai = /[ก-๙]/.test(tokenB);
  if (aThai !== bThai) {
    const skA = getPhoneticSkeletons(tokenA);
    const skB = getPhoneticSkeletons(tokenB);
    for (const a of skA) {
      for (const b of skB) {
        if (a === b && a.length >= 3) return true;
      }
    }
  }
  return false;
}

export function normalizeAccountDigits(raw: string): string {
  return raw.replace(/[^0-9]/g, '');
}

function accountDigitsMatch(slipAccountRaw: string | undefined, ownAccountNumbers: string[]): boolean {
  const slipDigits = normalizeAccountDigits(slipAccountRaw || '');
  if (slipDigits.length < 3) return false;
  for (const ownRaw of ownAccountNumbers) {
    const own = normalizeAccountDigits(ownRaw);
    if (own.length < 3) continue;
    if (slipDigits === own || slipDigits.endsWith(own) || own.endsWith(slipDigits)) {
      return true;
    }
  }
  return false;
}

export function partyMatchesAccountName(partyRaw: string, accountNames: string[]): boolean {
  const party = parsePersonIdentity(partyRaw);
  if (!party.cleaned) return false;

  for (const accRaw of accountNames) {
    const acc = parsePersonIdentity(accRaw);
    if (!acc.cleaned || acc.cleaned.length < 2) continue;

    // 1. Direct normalized substring match (e.g. accountName="สมชาย" inside "สมชาย จ***")
    if (party.cleaned.includes(acc.cleaned)) return true;

    // 2. First-name exact OR Thai<->English phonetic match (e.g. accountName="สมชาย" matches "SOMCHAI JAIDEE"!)
    if (acc.firstToken.length >= 3 && tokensMatchSameName(acc.firstToken, party.firstToken)) {
      // If both have unmasked full surnames in the same script that conflict, do NOT false match
      const sameScriptSurname =
        acc.secondToken.length >= 3 &&
        party.secondToken.length >= 3 &&
        /[ก-๙]/.test(acc.secondToken) === /[ก-๙]/.test(party.secondToken);
      if (
        sameScriptSurname &&
        !party.hasMask &&
        !party.secondToken.startsWith(acc.secondToken.slice(0, 2)) &&
        !acc.secondToken.startsWith(party.secondToken.slice(0, 2))
      ) {
        continue;
      }
      return true;
    }
  }
  return false;
}

export function detectSelfTransfer(params: {
  sender: string;
  recipient: string;
  fromAccount?: string;
  toAccount?: string;
  memo: string;
  rawText: string;
  accountNames: string[];
  ownAccountNumbers?: string[];
}): { isSelfTransfer: boolean; reason: string } {
  const memoAndText = `${params.memo} ${params.rawText}`.toLowerCase();

  // 1. Explicit self-transfer memo / slip keywords
  const selfMemoMatch = memoAndText.match(
    /(โอนเข้าบัญชีตัวเอง|เข้าบัญชีตัวเอง|โอนให้ตัวเอง|ย้ายบัญชี|ย้ายเงินระหว่างบัญชี|บัญชีตัวเอง|ออมเงินตัวเอง|self[\s-]*transfer|own\s*account|my\s*account|cloud\s*pocket)/i
  );
  if (selfMemoMatch) {
    return {
      isSelfTransfer: true,
      reason: `พบข้อความ "${selfMemoMatch[1]}" (ย้ายเงินระหว่างบัญชีของฉัน — ไม่นับยอด)`,
    };
  }

  const normalizedAccounts = params.accountNames.map((n) => n.trim()).filter((n) => n.length >= 2);
  const ownNumbers = (params.ownAccountNumbers || []).map(normalizeAccountDigits).filter((d) => d.length >= 3);

  const sendMeByName = normalizedAccounts.length > 0 && partyMatchesAccountName(params.sender, normalizedAccounts);
  const recMeByName = normalizedAccounts.length > 0 && partyMatchesAccountName(params.recipient, normalizedAccounts);
  const sendMeByAcc = ownNumbers.length > 0 && accountDigitsMatch(params.fromAccount, ownNumbers);
  const recMeByAcc = ownNumbers.length > 0 && accountDigitsMatch(params.toAccount, ownNumbers);

  // 2. Both sender side and recipient side match user's own accounts (by name OR account digits!)
  if ((sendMeByName || sendMeByAcc) && (recMeByName || recMeByAcc)) {
    const how =
      sendMeByAcc && recMeByAcc
        ? `เลขท้ายบัญชี (${params.fromAccount} → ${params.toAccount})`
        : 'ชื่อบัญชี/เลขบัญชีของคุณ';
    return {
      isSelfTransfer: true,
      reason: `ทั้งผู้โอนและผู้รับตรงกับ${how} (ย้ายเงินระหว่างบัญชีตัวเอง — ไม่นับยอด)`,
    };
  }

  // 3. Automatic same-person detection (Thai<->Thai AND Thai<->English!) even without Settings!
  // Examples:
  // - "นาย สมชาย จ" -> "สมชาย จ***"
  // - "SOMCHAI JAIDEE" -> "นาย สมชาย ใจดี"
  // - "สมชาย a* **" -> "นายสมชาย จ***"
  if (params.sender.trim() && params.recipient.trim()) {
    const sId = parsePersonIdentity(params.sender);
    const rId = parsePersonIdentity(params.recipient);

    if (sId.firstToken.length >= 3 && rId.firstToken.length >= 3 && tokensMatchSameName(sId.firstToken, rId.firstToken)) {
      const sameScriptFullSurnames =
        sId.secondToken.length >= 3 &&
        rId.secondToken.length >= 3 &&
        !sId.hasMask &&
        !rId.hasMask &&
        /[ก-๙]/.test(sId.secondToken) === /[ก-๙]/.test(rId.secondToken);
      const surnamesConflict =
        sameScriptFullSurnames &&
        !sId.secondToken.startsWith(rId.secondToken.slice(0, 2)) &&
        !rId.secondToken.startsWith(sId.secondToken.slice(0, 2));

      if (!surnamesConflict) {
        return {
          isSelfTransfer: true,
          reason: `ผู้โอนและผู้รับเป็นบุคคลเดียวกัน (${sId.firstToken} ↔ ${rId.firstToken}) — ย้ายบัญชีตัวเอง ไม่นับยอด`,
        };
      }
    }
  }

  return { isSelfTransfer: false, reason: '' };
}

export function isLikelySlipSignal(
  text: string,
  bank: string,
  amount: number | null,
  hasBankQr: boolean,
  albumHint = ''
): boolean {
  if (hasBankQr) return true;
  if (amount == null || amount <= 0) return false;
  if (bank) return true;
  if (albumHint && /(k\s*plus|kplus|kbank|scb|krungthai|ktb|bualuang|bbl|ttb|kma|krungsri|mymo|gsb|truemoney|make|slip|สลิป)/i.test(albumHint)) {
    return true;
  }
  return /(โอนเงินสำเร็จ|ชำระเงินสำเร็จ|จ่ายบิลสำเร็จ|รายการสำเร็จ|เติมเงินสำเร็จ|เลขที่รายการ|รหัสอ้างอิง|ค่าธรรมเนียม|พร้อมเพย์|promptpay|จำนวน\s*[:.]?|บาท|thb|transfer\s*successful|payment\s*successful|e-slip)/i.test(
    text
  );
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * High-precision keyword matcher:
 * - ASCII / English keywords (e.g. "ais", "mea", "pea", "tot", "sso", "bts", "ptt", "cafe")
 *   MUST match on whole word boundaries so "total" never hits "tot", "espresso" never hits "sso",
 *   and "paisan" never hits "ais"!
 * - Thai keywords match cleanly on normalized lowercase text.
 */
export function keywordMatchesText(text: string, keyword: string): boolean {
  const k = keyword.trim().toLowerCase();
  if (!k || !text) return false;
  const hay = text.toLowerCase();

  // Pure ASCII / Latin / digit keyword -> strict word boundaries
  if (/^[a-z0-9\s&.-]+$/i.test(k)) {
    const re = new RegExp(`(?<![a-z0-9])${escapeRegex(k)}(?![a-z0-9])`, 'i');
    return re.test(hay);
  }
  return hay.includes(k);
}

function isPersonalNameOnly(partyRaw: string): boolean {
  const s = partyRaw.trim();
  if (!s) return false;
  return /^(?:นาย|นางสาว|นาง|น\.?\s*ส\.?|ด\.?\s*ช\.?|ด\.?\s*ญ\.?|คุณ|mr\.?|mrs\.?|ms\.?|miss)\s*/i.test(s);
}

export function classifySlipPrecise(params: {
  sender: string;
  recipient: string;
  fromAccount?: string;
  toAccount?: string;
  memo: string;
  rawText: string;
  bank: string;
  hasBankQr?: boolean;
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
  matched_confident: boolean;
} {
  const { sender, recipient, fromAccount, toAccount, memo, rawText, bank } = params;
  const targetText = `${recipient} ${memo}`.trim().toLowerCase();
  const memoLower = memo.trim().toLowerCase();
  const recipientLower = recipient.trim().toLowerCase();

  // Strip slip boilerplate, reference IDs, bank headers, fee lines, and sender before any fallback check
  const strippedRaw = rawText
    .split(/\r?\n/)
    .filter(
      (l) =>
        !/(ค่าธรรมเนียม|fee\s*:|จ่ายบิลสำเร็จ|โอนเงินสำเร็จ|ชำระเงินสำเร็จ|เติมเงินสำเร็จ|รายการสำเร็จ|ตรวจสอบสลิป|สแกนตรวจสอบ|รหัสอ้างอิง|เลขที่รายการ|วันที่ทำรายการ|อ้างอิง\s*\d|mufg|truemoney\s*wallet|k\s*plus|krungthai|bualuang|scb\s*easy)/i.test(
          l
        ) &&
        !/\b[A-Z0-9]{10,}\b/.test(l)
    )
    .join(' ')
    .toLowerCase();

  // 0. Self-transfer check FIRST (excluded from income/expense!)
  const selfCheck = detectSelfTransfer({
    sender,
    recipient,
    fromAccount,
    toAccount,
    memo,
    rawText,
    accountNames: params.accountNames,
    ownAccountNumbers: params.ownAccountNumbers,
  });
  if (selfCheck.isSelfTransfer) {
    const transferCat = params.categories.find((c) => c.id === 'self_transfer' || c.type === 'transfer');
    return {
      type: 'transfer',
      is_self_transfer: true,
      category_id: transferCat ? transferCat.id : 'self_transfer',
      title: buildNiceTitle(recipient, memo, sender, 'transfer', transferCat?.name || 'ย้ายบัญชีตัวเอง', bank),
      reasoning: selfCheck.reason,
      matched_confident: true,
    };
  }

  // 1. Learned user merchant rules (highest priority!)
  for (const rule of params.merchantRules) {
    const pat = rule.pattern.trim().toLowerCase();
    if (pat && (keywordMatchesText(targetText, pat) || keywordMatchesText(strippedRaw, pat))) {
      const cat = params.categories.find((c) => c.id === rule.category_id);
      const fallbackByType =
        rule.type === 'income' ? 'other_income' : rule.type === 'transfer' ? 'self_transfer' : 'other_expense';
      return {
        type: rule.type,
        is_self_transfer: rule.type === 'transfer',
        category_id: cat ? cat.id : fallbackByType,
        title: buildNiceTitle(recipient, memo, sender, rule.type, cat?.name || '', bank),
        reasoning: `ตรงกับกฎที่จำไว้ "${rule.pattern}" → ${cat?.name || rule.category_id}`,
        matched_confident: true,
      };
    }
  }

  // 2. Determine income vs expense using Account Names & Own Account Digits
  let txType: TransactionType | null = null;
  let directionReason = '';
  const normalizedAccounts = params.accountNames.map((n) => n.trim()).filter((n) => n.length >= 2);
  const ownNumbers = (params.ownAccountNumbers || []).map(normalizeAccountDigits).filter((d) => d.length >= 3);
  const recMe =
    (normalizedAccounts.length > 0 && partyMatchesAccountName(recipient, normalizedAccounts)) ||
    (ownNumbers.length > 0 && accountDigitsMatch(toAccount, ownNumbers));
  const sendMe =
    (normalizedAccounts.length > 0 && partyMatchesAccountName(sender, normalizedAccounts)) ||
    (ownNumbers.length > 0 && accountDigitsMatch(fromAccount, ownNumbers));
  if (recMe && !sendMe) {
    txType = 'income';
    directionReason = 'ผู้รับโอนตรงกับบัญชีของคุณ';
  } else if (sendMe && !recMe) {
    txType = 'expense';
    directionReason = 'ผู้โอนตรงกับบัญชีของคุณ';
  }

  // 3. Heuristic income vs expense (check targetText + memo first, never misread "จ่ายบิลสำเร็จ" as a bill!)
  const incomeSignals = [
    'เงินเดือน', 'salary', 'payroll', 'โบนัส', 'bonus', 'ค่าจ้าง', 'ฟรีแลนซ์', 'freelance',
    'ปันผล', 'dividend', 'ดอกเบี้ย', 'คืนเงิน', 'refund', 'โอนคืน', 'รับเงินเข้า', 'ยอดขาย',
    'ลูกค้าโอน', 'มัดจำงาน', 'งวดงาน', 'ค่าสอน', 'ค่าออกแบบ',
  ];

  if (!txType) {
    const matchedIncome = incomeSignals.find(
      (kw) => keywordMatchesText(targetText, kw) || keywordMatchesText(strippedRaw, kw)
    );
    if (matchedIncome) {
      txType = 'income';
      directionReason = `พบคำว่า "${matchedIncome}"`;
    } else {
      txType = 'expense';
      directionReason = 'สลิปชำระเงิน/โอนออก';
    }
  }

  // 4. High-precision category scoring:
  //    - Score ONLY on recipient + memo (targetText)!
  //    - If recipient is a personal name (นาย/นาง/น.ส./คุณ/Mr./Ms.) and memo is empty -> ALWAYS default to "อื่นๆ"!
  //    - Only inspect strippedRaw if BOTH recipient and memo are completely empty!
  const matchingCats = params.categories.filter((c) => c.type === txType);
  let bestCat: Category | null = null;
  let bestScore = 0;
  let matchedKeyword = '';

  const skipRecipientBecausePersonal = isPersonalNameOnly(recipient) && !memoLower;
  const primaryHaystack = skipRecipientBecausePersonal
    ? ''
    : memoLower && isPersonalNameOnly(recipient)
      ? memoLower
      : targetText;

  const allowRawFallback = !recipientLower && !memoLower && strippedRaw.length > 0;

  for (const cat of matchingCats) {
    if (cat.id === 'other_expense' || cat.id === 'other_income') continue;
    for (const kw of cat.keywords) {
      const k = kw.trim().toLowerCase();
      if (!k) continue;
      let score = 0;
      if (primaryHaystack && keywordMatchesText(primaryHaystack, k)) {
        // Prefer memo exact intent slightly over recipient, and longer more specific phrases
        const inMemo = memoLower && keywordMatchesText(memoLower, k);
        score = (inMemo ? 120 : 100) + k.length;
      } else if (allowRawFallback && k.length >= 4 && keywordMatchesText(strippedRaw, k)) {
        // Strict fallback ONLY when both recipient & memo could not be read at all
        score = 50 + k.length;
      }
      if (score > bestScore) {
        bestScore = score;
        bestCat = cat;
        matchedKeyword = kw;
      }
    }
  }

  const fallbackId = txType === 'income' ? 'other_income' : 'other_expense';
  const finalCat = bestCat || matchingCats.find((c) => c.id === fallbackId) || matchingCats[0];
  const matchedConfident = bestScore > 0;
  const finalReason = matchedKeyword
    ? `${directionReason} · พบ "${matchedKeyword}" → ${finalCat?.name}`
    : params.hasBankQr
      ? `ไม่พบคำเฉพาะของหมวดหมู่ → จัดไว้ที่ ${finalCat?.name} ก่อน`
      : `ยังไม่แน่ใจหมวดหมู่ → จัดไว้ที่ ${finalCat?.name} ก่อน`;

  return {
    type: txType,
    is_self_transfer: false,
    category_id: finalCat ? finalCat.id : fallbackId,
    title: buildNiceTitle(recipient, memo, sender, txType, finalCat?.name || '', bank),
    reasoning: finalReason,
    matched_confident: matchedConfident,
  };
}

export function parseThaiSlipClient(params: {
  rawText: string;
  mlkitText?: string;
  mlkitLines?: OcrBoundingLine[];
  qrRaw?: string | null;
  albumHint?: string;
  fallbackTimestampMs?: number;
  categories: Category[];
  merchantRules: MerchantRule[];
  accountNames: string[];
  ownAccountNumbers?: string[];
}): Omit<ParsedSlipResult, 'slip_image_url' | 'duplicate_of'> {
  const qr = parseThaiSlipQr(params.qrRaw);
  const thaiText = (params.rawText || '').trim();
  const mlkitText = (params.mlkitText || '').trim();
  const mergedText = [thaiText, mlkitText].filter(Boolean).join('\n');

  const bank =
    qr?.bank ||
    detectBankFromText(mergedText) ||
    (params.albumHint ? detectBankFromText(params.albumHint) : '');

  const { date, time } = extractDateAndTime(mergedText, params.fallbackTimestampMs);
  const amount = extractAmountSmart(thaiText, mlkitText, params.mlkitLines);
  const { sender, recipient, fromAccount, toAccount, referenceId, memo } = extractPartiesAndMeta(thaiText, mlkitText);
  const finalRef = qr?.referenceId || referenceId;
  const isSlip = isLikelySlipSignal(mergedText, bank, amount, Boolean(qr?.isBankSlipQr), params.albumHint);

  const classified = classifySlipPrecise({
    sender,
    recipient,
    fromAccount,
    toAccount,
    memo,
    rawText: mergedText,
    bank,
    hasBankQr: Boolean(qr?.isBankSlipQr),
    categories: params.categories,
    merchantRules: params.merchantRules,
    accountNames: params.accountNames,
    ownAccountNumbers: params.ownAccountNumbers,
  });

  const conf =
    amount != null
      ? classified.is_self_transfer
        ? 0.94
        : classified.matched_confident
          ? 0.9
          : qr?.isBankSlipQr
            ? 0.8
            : 0.7
      : 0.35;

  return {
    is_slip: isSlip,
    is_self_transfer: classified.is_self_transfer || undefined,
    type: classified.type,
    amount,
    title: classified.title,
    category_id: classified.category_id,
    transaction_date: date,
    transaction_time: time,
    bank,
    sender,
    recipient,
    from_account: fromAccount || undefined,
    to_account: toAccount || undefined,
    reference_id: finalRef,
    memo,
    confidence: conf,
    reasoning: classified.reasoning,
    engine: mergedText.length > 5 ? 'offline_ocr' : 'qr_only',
    raw_text: mergedText,
  };
}
