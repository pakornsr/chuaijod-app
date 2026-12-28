import { GoogleGenAI } from '@google/genai';
import type { Category, MerchantRule, ParsedSlipResult, TransactionType } from '../types';
import { getNowBangkokTime, getTodayBangkokISO } from './format';
import { detectSelfTransfer } from './thaiSlipParser';

export interface ClientGeminiParseInput {
  apiKey: string;
  imageBase64: string;
  mimeType: string;
  categories: Category[];
  merchantRules: MerchantRule[];
  accountNames: string[];
  ownAccountNumbers?: string[];
  qrHint?: { bank?: string; referenceId?: string } | null;
}

export async function parseSlipDirectWithGemini(
  input: ClientGeminiParseInput
): Promise<Omit<ParsedSlipResult, 'slip_image_url' | 'duplicate_of'>> {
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
      ? `\nกฎที่ผู้ใช้ตั้งไว้:\n${input.merchantRules
          .map((r) => `  - คำว่า "${r.pattern}" -> type="${r.type}", category_id="${r.category_id}"`)
          .join('\n')}`
      : '';

  const accountGuide =
    input.accountNames.length > 0
      ? `\nชื่อบัญชีของผู้ใช้: ${input.accountNames.map((n) => `"${n}"`).join(', ')}
- หากทั้งผู้โอนและผู้รับโอนเป็นชื่อผู้ใช้คนเดียวกัน (ย้ายเงินระหว่างบัญชีตัวเอง เช่น โอนจาก K PLUS เข้า SCB ของชื่อเดียวกัน แม้บางตัวอักษรถูกปิดบังด้วย *) -> ตั้ง type="transfer", is_self_transfer=true, category_id="self_transfer"
- หากตรงเฉพาะฝั่งผู้รับโอน = income, ตรงเฉพาะฝั่งผู้โอน = expense`
      : `\nหากผู้โอน (From/จาก) และผู้รับโอน (To/ไปยัง) เป็นบุคคลชื่อเดียวกัน (เช่น นายสมชาย ก*** โอนไปยัง สมชาย ก*** หรือมีบันทึกว่าโอนเข้าบัญชีตัวเอง/ย้ายบัญชี) -> ตั้ง type="transfer", is_self_transfer=true, category_id="self_transfer"
หากเป็นสลิปจ่ายเงิน/ร้านค้า/จ่ายบิล ให้เป็น expense แต่หากมีคำว่า เงินเดือน, ค่าจ้าง, ปันผล, คืนเงิน หรือโอนเข้า ให้เป็น income`;

  const qrContext =
    input.qrHint?.referenceId || input.qrHint?.bank
      ? `\nข้อมูลจาก Mini-QR บนสลิป: ธนาคาร=${input.qrHint.bank || '-'}, รหัสอ้างอิง=${input.qrHint.referenceId || '-'}`
      : '';

  const today = getTodayBangkokISO();

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction: `คุณคือผู้เชี่ยวชาญอ่านสลิปโอนเงินและใบเสร็จของธนาคารไทย (K PLUS, SCB EASY, Krungthai NEXT, BBL, ttb, KMA, MyMo, TrueMoney, PromptPay)
1. ก่อนอื่นให้ตรวจสอบว่าภาพนี้คือสลิปโอนเงิน/ใบเสร็จรับเงินจริงหรือไม่ หากเป็นรูปถ่ายทั่วไปหรือภาพหน้าจอแชทที่ไม่ใช่สลิปให้ตั้ง is_slip=false
2. แปลงปี พ.ศ. เป็น ค.ศ. เสมอ (เช่น 2569 -> 2026, 69 -> 2026) รูปแบบ YYYY-MM-DD (ถ้าไม่พบใช้วันนี้ ${today})
3. ดึงยอดเงินจริง ไม่เอาค่าธรรมเนียม (0.00)
4. เลือก category_id จากรายการที่ให้และสอดคล้องกับ type
5. ห้ามเดามั่วเป็นหมวด "bills" (บิล ค่าน้ำ ค่าไฟ เน็ต) เพียงเพราะหัวสลิปเขียนว่า "จ่ายบิลสำเร็จ" — ใช้ "bills" เฉพาะเมื่อเห็นชื่อค่าน้ำ ค่าไฟ ค่าเน็ต ค่ามือถือ บัตรเครดิต หรือประกันชัดเจนเท่านั้น หากไม่มั่นใจว่าเป็นหมวดใด (เช่น ชื่อร้านไม่ชัดเจน หรือโอนให้บุคคลทั่วไปโดยไม่มีบันทึกช่วยจำ) ให้จัดเป็น "other_expense" (รายจ่ายอื่นๆ) หรือ "other_income" (รายรับอื่นๆ) ไว้ก่อนเสมอ`,
    input: [
      {
        type: 'text',
        text: `อ่านสลิปในรูปนี้และตอบเป็น JSON\n\n${categoryGuide}${accountGuide}${rulesGuide}${qrContext}`,
      },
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
          is_slip: { type: 'boolean', description: 'True if the image is a payment slip or receipt' },
          is_self_transfer: {
            type: 'boolean',
            description: 'True if this slip is a transfer between the user own accounts (sender and recipient are the same person)',
          },
          type: { type: 'string', enum: ['income', 'expense', 'transfer'] },
          amount: { type: 'number' },
          title: { type: 'string' },
          category_id: { type: 'string', enum: input.categories.map((c) => c.id) },
          transaction_date: { type: 'string' },
          transaction_time: { type: 'string' },
          bank: { type: 'string' },
          sender: { type: 'string' },
          recipient: { type: 'string' },
          reference_id: { type: 'string' },
          memo: { type: 'string' },
          confidence: { type: 'number' },
          reasoning: { type: 'string' },
          raw_text: { type: 'string' },
        },
        required: [
          'is_slip',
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
  if (!text) throw new Error('Gemini ไม่ได้ส่งข้อมูลตอบกลับ');

  const parsed = JSON.parse(text) as Partial<ParsedSlipResult>;
  const sender = (parsed.sender || '').trim();
  const recipient = (parsed.recipient || '').trim();
  const memo = (parsed.memo || '').trim();
  const rawText = (parsed.raw_text || '').trim();

  // Cross-check self-transfer deterministically as well so Gemini + rule engine both protect the user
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

  const validCat = input.categories.find((c) => c.id === parsed.category_id && c.type === txType);
  const fallbackCatId =
    txType === 'transfer' ? 'self_transfer' : txType === 'income' ? 'other_income' : 'other_expense';

  let txDate =
    typeof parsed.transaction_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.transaction_date)
      ? parsed.transaction_date
      : today;
  const yr = Number(txDate.slice(0, 4));
  if (yr > 2400) txDate = `${yr - 543}${txDate.slice(4)}`;

  const txTime =
    typeof parsed.transaction_time === 'string' && /^\d{2}:\d{2}$/.test(parsed.transaction_time)
      ? parsed.transaction_time
      : getNowBangkokTime();

  return {
    is_slip: parsed.is_slip !== false,
    is_self_transfer: isSelfTransfer,
    type: txType,
    amount:
      typeof parsed.amount === 'number' && Number.isFinite(parsed.amount) && parsed.amount > 0
        ? Math.round(parsed.amount * 100) / 100
        : null,
    title: isSelfTransfer
      ? (parsed.title || 'ย้ายเงินระหว่างบัญชีตัวเอง').trim()
      : (parsed.title || recipient || memo || 'รายการจากสลิป').trim(),
    category_id: validCat ? validCat.id : fallbackCatId,
    transaction_date: txDate,
    transaction_time: txTime,
    bank: (parsed.bank || input.qrHint?.bank || '').trim(),
    sender,
    recipient,
    reference_id: (parsed.reference_id || input.qrHint?.referenceId || '').trim(),
    memo,
    confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0.92,
    reasoning: isSelfTransfer
      ? localSelf.reason || (parsed.reasoning || 'ย้ายเงินระหว่างบัญชีตัวเอง (ไม่นับยอด)').trim()
      : (parsed.reasoning || 'วิเคราะห์ด้วย Gemini').trim(),
    engine: 'gemini',
    raw_text: rawText,
  };
}
