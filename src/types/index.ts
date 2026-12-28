export type TransactionType = 'income' | 'expense' | 'transfer';

export type ScanEngine = 'auto' | 'gemini' | 'offline';

export interface Category {
  id: string;
  name: string;
  type: TransactionType;
  icon: string;
  color: string;
  keywords: string[];
  is_default: boolean;
  sort_order: number;
}

export interface MerchantRule {
  id: number;
  pattern: string;
  category_id: string;
  type: TransactionType;
  created_at: string;
}

export interface Transaction {
  id: number;
  type: TransactionType;
  amount: number;
  title: string;
  category_id: string;
  transaction_date: string; // YYYY-MM-DD
  transaction_time: string; // HH:mm
  bank: string;
  sender: string;
  recipient: string;
  from_account?: string;
  to_account?: string;
  reference_id: string;
  memo: string;
  slip_image_url: string | null;
  source: 'slip_ai' | 'slip_ocr' | 'manual';
  confidence: number | null;
  category_reason: string;
  created_at: string;
  updated_at: string;
}

export interface ParsedSlipResult {
  is_slip?: boolean;
  is_self_transfer?: boolean;
  type: TransactionType;
  amount: number | null;
  title: string;
  category_id: string;
  transaction_date: string;
  transaction_time: string;
  bank: string;
  sender: string;
  recipient: string;
  from_account?: string;
  to_account?: string;
  reference_id: string;
  memo: string;
  confidence: number;
  reasoning: string;
  engine: 'gemini' | 'offline_ocr' | 'qr_only';
  raw_text: string;
  slip_image_url: string | null;
  duplicate_of: Transaction | null;
}

export interface AppSettings {
  account_names: string[];
  own_account_numbers: string[];
  has_gemini_key: boolean;
  gemini_key_masked: string;
  gemini_key_source: 'env' | 'settings' | 'none';
  preferred_engine: ScanEngine;
  monthly_budget: number | null;
}

export interface DashboardSummary {
  period: string;
  start_date: string;
  end_date: string;
  total_income: number;
  total_expense: number;
  net_balance: number;
  savings_rate: number;
  transaction_count: number;
  slip_count: number;
  self_transfer_count?: number;
  total_transfer?: number;
  prev_income: number;
  prev_expense: number;
  income_change_pct: number | null;
  expense_change_pct: number | null;
  by_category_expense: CategoryBreakdownItem[];
  by_category_income: CategoryBreakdownItem[];
  daily_series: DailySeriesPoint[];
  recent_transactions: Transaction[];
}

export interface CategoryBreakdownItem {
  category_id: string;
  name: string;
  color: string;
  icon: string;
  amount: number;
  count: number;
  percentage: number;
}

export interface DailySeriesPoint {
  date: string;
  label: string;
  income: number;
  expense: number;
  net: number;
}

export interface AlbumInfo {
  bucketId: string;
  name: string;
  relativePath: string;
  count: number;
  latestDateAdded: number;
  coverDataUrl?: string;
  isLikelySlipAlbum: boolean;
}

export interface AlbumImageItem {
  mediaId: string;
  displayName: string;
  bucketId: string;
  bucketName: string;
  dateTaken: number;
  mimeType: string;
  file?: File;
}

export interface AlbumSyncConfig {
  watchedBucketIds: string[];
  autoScanOnOpen: boolean;
  autoSaveHighConfidence: boolean;
  skipSelfTransfers: boolean;
  lookbackDays: number;
  lastSyncAt: string | null;
}
