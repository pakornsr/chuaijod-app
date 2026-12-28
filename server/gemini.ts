import { GoogleGenAI } from '@google/genai';
import type { Category, MerchantRule, ParsedSlipResult, TransactionType } from '../src/types/index.js';
import { detectSelfTransfer } from '../src/lib/thaiSlipParser.js';

export interface GeminiParseInput {
  apiKey: string;
  imageBase64: string;
  mimeType: string;
  categories: Category[];
  merchantRules: MerchantRule[];
  accountNames: string[];
  ownAccountNumbers?: string[];
  qrHint?: { bank?: string; referenceId?: string; raw?: string } | null;
}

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

export async function parseSlipWithGemini(input: GeminiParseInput): Promise<Omit<ParsedSlipResult, 'slip_image_url' | 'duplicate_of'>> {
  const ai = new GoogleGenAI({ apiKey: input.apiKey });

  const expenseCats = input.categories.filter((c) => c.type === 'expense');
  const incomeCats = input.categories.filter((c) => c.type === 'income');
  const transferCats = input.categories.filter((c) => c.type === 'transfer');

  const categoryGuide = [
    'หมวดหมู่รายจ่าย (expense):',
    ...expenseCats.map((c) => `  - "${c.id}": ${c.name}`),
    'หมวดหมู่รายรับ (income):',
    ...incomeCats.map((c) => `  - "${c.id}": ${c.name}`),
    'หมวดหมู่ย้ายบัญชีตัวเอง (transfer — ไม่นับเป็นรายรับหรือรายจ่าย):',
    ...transferCats.map((c) => `  - "${c.id}": ${c.name}`),
  ].join('\n');

  const rulesGuide =
    input.merchantRules.length > 0
      ? `\nกฎที่ผู้ใช้ตั้งไว้ (ให้ยึดตามกฎนี้ก่อนเสมอหากชื่อผู้รับ/ผู้โอน/บันทึกตรงกัน):\n${input.merchantRules
          .map((r) => `  - หากพบคำว่า "${r.pattern}" -> type="${r.type}", category_id="${r.category_id}"`)
          .join('\n')}`
      : '';

  const accountGuide =
    input.accountNames.length > 0
      ? `\nชื่อบัญชีของผู้ใช้เอง: ${input.accountNames.map((n) => `"${n}"`).join(', ')}
  - หาก "ทั้งผู้โอนและผู้รับโอน" ตรงหรือเป็นชื่อของบุคคลเดียวกัน (โอนย้ายเงินระหว่างบัญชีของตัวเอง เช่น K PLUS ไป SCB ชื่อเดียวกัน แม้บางตัวอักษรถูกปิดบังด้วย *) -> ตั้ง type="transfer", is_self_transfer=true, category_id="self_transfer" (จะไม่ถูกนับเป็นรายรับหรือรายจ่าย)
  - หาก "ผู้รับโอน (To/ไปยัง)" ตรงชื่อบัญชีของผู้ใช้ฝั่งเดียว -> เป็น "income" (รายรับ)
  - หาก "ผู้โอน (From/จาก)" ตรงชื่อบัญชีของผู้ใช้ฝั่งเดียว -> เป็น "expense" (รายจ่าย)`
      : `\nยังไม่ได้ตั้งชื่อบัญชีผู้ใช้:
  - หาก "ผู้โอน (From/จาก)" และ "ผู้รับโอน (To/ไปยัง)" เป็นชื่อบุคคลเดียวกัน (เช่น นายสมชาย ก*** โอนไปยัง สมชาย ก*** หรือมีข้อความว่าโอนเข้าบัญชีตัวเอง/ย้ายบัญชี) -> ตั้ง type="transfer", is_self_transfer=true, category_id="self_transfer" (ไม่นับเป็นรายรับหรือรายจ่าย)
  - โดยปกติสลิปโอนเงินหรือจ่ายบิล/ร้านค้า/PromptPay ที่ผู้ใช้เป็นคนสแกนจ่ายจะเป็น "expense" (รายจ่าย)
  - แต่หากเห็นข้อความชัดเจนว่าเป็นการรับเงินเข้า เช่น "เงินเดือน", "Salary", "ค่าจ้าง", "โอนเข้า", "รับเงิน", "คืนเงิน", "เงินปันผล" หรือผู้โอนเป็นบริษัท/ลูกค้าโอนค่าจ้าง -> ให้จัดเป็น "income" (รายรับ)`;

  const qrContext = input.qrHint?.referenceId || input.qrHint?.bank
    ? `\nข้อมูลเพิ่มเติมจาก Mini-QR บนสลิป: ธนาคาร=${input.qrHint.bank || '-'}, รหัสอ้างอิง=${input.qrHint.referenceId || '-'}`
    : '';

  const today = getTodayBangkokISO();

  const systemInstruction = `คุณเป็นผู้เชี่ยวชาญด้านการอ่านสลิปโอนเงินและใบเสร็จของธนาคารในประเทศไทย (K PLUS กสิกรไทย, SCB EASY ไทยพาณิชย์, Krungthai NEXT กรุงไทย, Bangkok Bank กรุงเทพ, ttb touch ทีทีบี, KMA กรุงศรี, MyMo ออมสิน, TrueMoney, PromptPay, ใบเสร็จร้านค้า/POS)
งานของคุณคืออ่านข้อมูลจากรูปสลิปอย่างแม่นยำ 100% และจำแนกประเภท (รายรับ/รายจ่าย) พร้อมหมวดหมู่ที่เหมาะสมที่สุด

ข้อควรระวังสำคัญ:
1. ปี พ.ศ. (เช่น 2569, 2568, 69, 68) ต้องแปลงเป็น ค.ศ. เสมอ (พ.ศ. - 543 เช่น 2569 -> 2026, 69 -> 2026) ในรูปแบบ YYYY-MM-DD หากหาไม่พบให้ใช้วันที่วันนี้คือ ${today}
2. จำนวนเงิน (amount) ต้องเป็นยอดโอน/ยอดชำระจริง ไม่ใช่ค่าธรรมเนียม (0.00) และไม่ใส่เครื่องหมายจุลภาค
3. ชื่อรายการ (title) เขียนสั้น กระชับ อ่านง่ายเป็นภาษาไทย เช่น "กาแฟ Cafe Amazon", "ค่าไฟฟ้า กฟน.", "อาหาร GrabFood", "เงินเดือนเข้า", "โอนให้ นายสมชาย"
4. category_id ต้องเลือกจากรายการที่กำหนดให้เท่านั้น และต้องสอดคล้องกับ type (income ใช้หมวด income, expense ใช้หมวด expense)
5. ห้ามเดามั่วเป็น "bills" เพียงเพราะหัวสลิปเขียนว่า "จ่ายบิลสำเร็จ" — ใช้ "bills" เฉพาะค่าน้ำ ค่าไฟ ค่าเน็ต ค่ามือถือ บัตรเครดิต หรือประกันที่ชัดเจนเท่านั้น หากไม่มั่นใจว่าเป็นหมวดใด หรือเป็นชื่อบุคคลทั่วไปที่ไม่มีบันทึกช่วยจำ ให้จัดเป็น "other_expense" (รายจ่ายอื่นๆ) หรือ "other_income" (รายรับอื่นๆ) ไว้ก่อนเสมอ
6. reasoning อธิบายสั้นๆ 1 ประโยคภาษาไทยว่าจำแนกจากหลักฐานอะไรบนสลิป`;

  const userPrompt = `ช่วยอ่านสลิปในรูปนี้และส่งคืนผลลัพธ์เป็น JSON ตามโครงสร้างที่กำหนด

${categoryGuide}
${accountGuide}
${rulesGuide}
${qrContext}`;

  const allCategoryIds = input.categories.map((c) => c.id);

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction: systemInstruction,
    input: [
      { type: 'text', text: userPrompt },
      {
        type: 'image',
        data: input.imageBase64,
        mime_type: input.mimeType,
        resolution: 'high',
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          is_self_transfer: {
            type: 'boolean',
            description: 'True if sender and recipient are the same person transferring between their own accounts',
          },
          type: {
            type: 'string',
            enum: ['income', 'expense', 'transfer'],
            description: 'Transaction direction: income (รายรับ), expense (รายจ่าย), or transfer (ย้ายบัญชีตัวเอง ไม่นับยอด)',
          },
          amount: {
            type: 'number',
            description: 'Transfer or payment amount in THB',
          },
          title: {
            type: 'string',
            description: 'Short clean Thai description for the ledger',
          },
          category_id: {
            type: 'string',
            enum: allCategoryIds,
            description: 'Matching category id from the allowed list',
          },
          transaction_date: {
            type: 'string',
            description: 'Gregorian date in YYYY-MM-DD format (convert Thai Buddhist Era to AD)',
          },
          transaction_time: {
            type: 'string',
            description: '24-hour time in HH:mm format',
          },
          bank: {
            type: 'string',
            description: 'Bank or e-wallet name in Thai/short format, e.g. กสิกรไทย (K PLUS), ไทยพาณิชย์ (SCB)',
          },
          sender: {
            type: 'string',
            description: 'Sender name or account on the slip',
          },
          recipient: {
            type: 'string',
            description: 'Recipient name, merchant, or biller on the slip',
          },
          reference_id: {
            type: 'string',
            description: 'Transaction reference number / เลขที่รายการ',
          },
          memo: {
            type: 'string',
            description: 'Memo / บันทึกช่วยจำ on the slip if present',
          },
          confidence: {
            type: 'number',
            description: 'Confidence score from 0.0 to 1.0',
          },
          reasoning: {
            type: 'string',
            description: 'Short Thai explanation of why this type and category were chosen',
          },
          raw_text: {
            type: 'string',
            description: 'Brief summary of key text read from the slip',
          },
        },
        required: [
          'type',
          'amount',
          'title',
          'category_id',
          'transaction_date',
          'transaction_time',
          'bank',
          'sender',
          'recipient',
          'reference_id',
          'memo',
          'confidence',
          'reasoning',
        ],
      },
    },
  });

  const text = interaction.output_text;
  if (!text) {
    throw new Error('Gemini ไม่ได้ส่งข้อความตอบกลับ');
  }

  const parsed = JSON.parse(text) as Partial<ParsedSlipResult>;
  const sender = (parsed.sender || '').trim();
  const recipient = (parsed.recipient || '').trim();
  const memo = (parsed.memo || '').trim();
  const rawText = (parsed.raw_text || '').trim();

  const localSelf = detectSelfTransfer({
    sender,
    recipient,
    memo,
    rawText,
    accountNames: input.accountNames,
    ownAccountNumbers: input.ownAccountNumbers,
  });
  const isSelfTransfer = Boolean(parsed.is_self_transfer || parsed.type === 'transfer' || localSelf.isSelfTransfer);
  const txType: TransactionType = isSelfTransfer
    ? 'transfer'
    : parsed.type === 'income'
      ? 'income'
      : 'expense';

  // Ensure category_id matches type
  const validCat = input.categories.find((c) => c.id === parsed.category_id && c.type === txType);
  const fallbackCatId =
    txType === 'transfer' ? 'self_transfer' : txType === 'income' ? 'other_income' : 'other_expense';

  // Validate YYYY-MM-DD date & auto-fix BE year if model accidentally returned > 2400
  let txDate = typeof parsed.transaction_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.transaction_date)
    ? parsed.transaction_date
    : today;
  const yearNum = Number(txDate.slice(0, 4));
  if (yearNum > 2400) {
    txDate = `${yearNum - 543}${txDate.slice(4)}`;
  }

  const txTime = typeof parsed.transaction_time === 'string' && /^\d{2}:\d{2}$/.test(parsed.transaction_time)
    ? parsed.transaction_time
    : getNowBangkokTime();

  return {
    is_self_transfer: isSelfTransfer,
    type: txType,
    amount: typeof parsed.amount === 'number' && Number.isFinite(parsed.amount) && parsed.amount > 0 ? Math.round(parsed.amount * 100) / 100 : null,
    title: isSelfTransfer
      ? (parsed.title || 'ย้ายเงินระหว่างบัญชีตัวเอง').trim()
      : (parsed.title || '').trim() || (recipient || memo || 'รายการจากสลิป').trim(),
    category_id: validCat ? validCat.id : fallbackCatId,
    transaction_date: txDate,
    transaction_time: txTime,
    bank: (parsed.bank || input.qrHint?.bank || '').trim(),
    sender,
    recipient,
    reference_id: (parsed.reference_id || input.qrHint?.referenceId || '').trim(),
    memo,
    confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0.9,
    reasoning: isSelfTransfer
      ? localSelf.reason || (parsed.reasoning || 'ย้ายเงินระหว่างบัญชีตัวเอง (ไม่นับยอด)').trim()
      : (parsed.reasoning || 'วิเคราะห์อัตโนมัติด้วย Gemini AI').trim(),
    engine: 'gemini',
    raw_text: rawText,
  };
}
