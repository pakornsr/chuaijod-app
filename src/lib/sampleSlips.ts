export interface SampleSlipPreset {
  id: string;
  label: string;
  badge: string;
  bankHeader: string;
  bankColor: string;
  statusText: string;
  dateText: string;
  senderName: string;
  senderAcc: string;
  recipientName: string;
  recipientAcc: string;
  amountText: string;
  feeText: string;
  refId: string;
  memo: string;
}

export const SAMPLE_SLIP_PRESETS: SampleSlipPreset[] = [
  {
    id: 'kplus-coffee',
    label: 'K PLUS · Cafe Amazon',
    badge: 'รายจ่าย ฿145',
    bankHeader: 'K PLUS',
    bankColor: '#138F2D',
    statusText: 'โอนเงินสำเร็จ',
    dateText: '28 ธ.ค. 69 09:42 น.',
    senderName: 'นายสมชาย ใจดี',
    senderAcc: 'xxx-x-x4821-x',
    recipientName: 'CAFE AMAZON PTT',
    recipientAcc: 'PromptPay 010-754-xxxx',
    amountText: '145.00 บาท',
    feeText: '0.00 บาท',
    refId: '016362094218APP04921',
    memo: 'ลาเต้เย็น + ขนมปัง',
  },
  {
    id: 'scb-grabfood',
    label: 'SCB · GrabFood',
    badge: 'รายจ่าย ฿268',
    bankHeader: 'SCB EASY',
    bankColor: '#4E2A84',
    statusText: 'ชำระเงินสำเร็จ',
    dateText: '28 ธ.ค. 69 12:15 น.',
    senderName: 'นายสมชาย ใจดี',
    senderAcc: 'xxx-xxx-8842',
    recipientName: 'GRABFOOD THAILAND',
    recipientAcc: 'Biller ID 0105561088',
    amountText: '268.00 บาท',
    feeText: '0.00 บาท',
    refId: '202612281215SCB90821',
    memo: 'ข้าวหน้าเป็ด มื้อเที่ยง',
  },
  {
    id: 'ktb-freelance',
    label: 'กรุงไทย · ค่าจ้างฟรีแลนซ์',
    badge: 'รายรับ ฿8,500',
    bankHeader: 'Krungthai NEXT',
    bankColor: '#00A5E3',
    statusText: 'โอนเงินสำเร็จ',
    dateText: '28 ธ.ค. 69 14:30 น.',
    senderName: 'บจก. ครีเอทีฟ สตูดิโอ',
    senderAcc: 'xxx-x-x1102-x',
    recipientName: 'นายสมชาย ใจดี',
    recipientAcc: 'xxx-x-x4821-x',
    amountText: '8,500.00 บาท',
    feeText: '0.00 บาท',
    refId: 'KTB2026122814308812',
    memo: 'ค่าจ้างออกแบบ UI งวดสุดท้าย',
  },
  {
    id: 'promptpay-mea',
    label: 'PromptPay · ค่าไฟฟ้า MEA',
    badge: 'รายจ่าย ฿1,620.45',
    bankHeader: 'PromptPay',
    bankColor: '#1B365D',
    statusText: 'จ่ายบิลสำเร็จ',
    dateText: '27 ธ.ค. 69 19:05 น.',
    senderName: 'นายสมชาย ใจดี',
    senderAcc: 'xxx-x-x4821-x',
    recipientName: 'การไฟฟ้านครหลวง MEA',
    recipientAcc: 'Ref1 4008192837',
    amountText: '1,620.45 บาท',
    feeText: '0.00 บาท',
    refId: 'PP202612271905MEA774',
    memo: 'ค่าไฟประจำเดือน ธ.ค.',
  },
];

/**
 * Renders a crisp, realistic Thai bank transfer slip PNG File on Canvas
 * so users can test end-to-end image upload, OCR/AI reading, and categorization in 1 click.
 */
export async function generateSampleSlipFile(preset: SampleSlipPreset): Promise<File> {
  const width = 760;
  const height = 1040;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Crisp paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Subtle top accent bar
  ctx.fillStyle = preset.bankColor;
  ctx.fillRect(0, 0, width, 16);

  // Header brand + checkmark
  ctx.fillStyle = preset.bankColor;
  ctx.font = '700 40px "IBM Plex Sans Thai", "Inter", sans-serif';
  ctx.fillText(preset.bankHeader, 56, 92);

  // Status badge
  ctx.fillStyle = '#059669';
  ctx.font = '600 32px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText(preset.statusText, 56, 148);

  // Date & time
  ctx.fillStyle = '#4B5563';
  ctx.font = '400 26px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText(preset.dateText, 56, 192);

  // Divider
  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, 230);
  ctx.lineTo(width - 56, 230);
  ctx.stroke();

  // From
  ctx.fillStyle = '#6B7280';
  ctx.font = '500 24px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('จาก', 56, 282);
  ctx.fillStyle = '#111827';
  ctx.font = '600 30px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText(preset.senderName, 56, 326);
  ctx.fillStyle = '#6B7280';
  ctx.font = '400 24px "Inter", sans-serif';
  ctx.fillText(preset.senderAcc, 56, 362);

  // Arrow indicator
  ctx.fillStyle = '#9CA3AF';
  ctx.font = '500 26px sans-serif';
  ctx.fillText('↓', 66, 408);

  // To
  ctx.fillStyle = '#6B7280';
  ctx.font = '500 24px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('ไปยัง', 56, 456);
  ctx.fillStyle = '#111827';
  ctx.font = '600 30px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText(preset.recipientName, 56, 500);
  ctx.fillStyle = '#6B7280';
  ctx.font = '400 24px "Inter", sans-serif';
  ctx.fillText(preset.recipientAcc, 56, 536);

  // Divider
  ctx.beginPath();
  ctx.moveTo(56, 578);
  ctx.lineTo(width - 56, 578);
  ctx.stroke();

  // Amount row
  ctx.fillStyle = '#6B7280';
  ctx.font = '500 26px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('จำนวน:', 56, 646);
  ctx.fillStyle = '#111827';
  ctx.font = '700 44px "IBM Plex Sans Thai", "Inter", sans-serif';
  ctx.fillText(preset.amountText, 240, 648);

  // Fee row
  ctx.fillStyle = '#6B7280';
  ctx.font = '400 24px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('ค่าธรรมเนียม:', 56, 706);
  ctx.fillStyle = '#374151';
  ctx.font = '500 26px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText(preset.feeText, 240, 706);

  // Ref ID
  ctx.fillStyle = '#6B7280';
  ctx.font = '400 24px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('เลขที่รายการ:', 56, 766);
  ctx.fillStyle = '#1F2937';
  ctx.font = '500 24px "Inter", monospace';
  ctx.fillText(preset.refId, 240, 766);

  // Memo
  ctx.fillStyle = '#6B7280';
  ctx.font = '400 24px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('บันทึกช่วยจำ:', 56, 826);
  ctx.fillStyle = '#111827';
  ctx.font = '500 26px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText(preset.memo, 240, 826);

  // Footer box
  ctx.fillStyle = '#F9FAFB';
  ctx.fillRect(56, 892, width - 112, 92);
  ctx.strokeStyle = '#E5E7EB';
  ctx.strokeRect(56, 892, width - 112, 92);
  ctx.fillStyle = '#6B7280';
  ctx.font = '400 20px "IBM Plex Sans Thai", sans-serif';
  ctx.fillText('สลิปตัวอย่างสำหรับทดสอบระบบอ่านสลิป ช่วยจด', 84, 946);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to create blob'))), 'image/png');
  });

  return new File([blob], `sample-${preset.id}.png`, { type: 'image/png' });
}
