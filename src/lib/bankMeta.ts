export interface BankVisual {
  short: string;
  label: string;
  color: string;
  bg: string;
  textColor: string;
}

const BANK_RULES: Array<[RegExp, BankVisual]> = [
  [
    /k\s*plus|kplus|กสิกร|kasikorn/i,
    { short: 'K+', label: 'K PLUS', color: '#22C55E', bg: '#132A1B', textColor: '#5EE28B' },
  ],
  [
    /make\s*by|make/i,
    { short: 'MK', label: 'MAKE', color: '#22C55E', bg: '#132A1B', textColor: '#5EE28B' },
  ],
  [
    /scb|ไทยพาณิชย์/i,
    { short: 'SCB', label: 'SCB', color: '#9B6EE8', bg: '#251B36', textColor: '#C4A5F7' },
  ],
  [
    /krungthai|กรุงไทย|ktb|เป๋าตัง|paotang/i,
    { short: 'KTB', label: 'กรุงไทย', color: '#2BB4F0', bg: '#102735', textColor: '#67CCF8' },
  ],
  [
    /bualuang|กรุงเทพ|bangkok\s*bank|\bbbl\b/i,
    { short: 'BBL', label: 'กรุงเทพ', color: '#5685EC', bg: '#15223B', textColor: '#8FB0F7' },
  ],
  [
    /\bttb\b|ทีทีบี|ทหารไทย/i,
    { short: 'ttb', label: 'ttb', color: '#4E8EFF', bg: '#142440', textColor: '#85B3FF' },
  ],
  [
    /krungsri|กรุงศรี|\bkma\b/i,
    { short: 'KMA', label: 'กรุงศรี', color: '#E5B23A', bg: '#2E2511', textColor: '#F3C969' },
  ],
  [
    /mymo|ออมสิน|\bgsb\b/i,
    { short: 'GSB', label: 'ออมสิน', color: '#EC5BA3', bg: '#311726', textColor: '#F58CC0' },
  ],
  [
    /truemoney|ทรูมันนี่/i,
    { short: 'TMN', label: 'TrueMoney', color: '#F08C3A', bg: '#301E11', textColor: '#F7AD70' },
  ],
  [
    /line\s*bk/i,
    { short: 'LBK', label: 'LINE BK', color: '#27D16A', bg: '#132B1D', textColor: '#63E496' },
  ],
  [
    /shopeepay|ช้อปปี้/i,
    { short: 'SPP', label: 'ShopeePay', color: '#F06A4E', bg: '#321915', textColor: '#F89883' },
  ],
  [
    /promptpay|พร้อมเพย์/i,
    { short: 'PP', label: 'PromptPay', color: '#6999D4', bg: '#162333', textColor: '#98BCE8' },
  ],
  [
    /uob|ยูโอบี/i,
    { short: 'UOB', label: 'UOB', color: '#5A8BE8', bg: '#16233A', textColor: '#92B5F5' },
  ],
  [
    /kkp|เกียรตินาคิน/i,
    { short: 'KKP', label: 'KKP', color: '#9D8ED6', bg: '#211D30', textColor: '#C2B7EA' },
  ],
];

export function getBankVisual(bankName: string | null | undefined): BankVisual | null {
  if (!bankName || !bankName.trim()) return null;
  for (const [re, visual] of BANK_RULES) {
    if (re.test(bankName)) return visual;
  }
  return {
    short: bankName.trim().slice(0, 3).toUpperCase(),
    label: bankName.trim(),
    color: '#9E9B93',
    bg: '#252624',
    textColor: '#D4D2CB',
  };
}
