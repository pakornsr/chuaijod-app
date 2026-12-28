import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type {
  AppSettings,
  Category,
  DashboardSummary,
  MerchantRule,
  ParsedSlipResult,
  ScanEngine,
  Transaction,
  TransactionType,
} from '../types';
import { compressFileToDataUrl, localStore } from './localStore';
import { parseSlipDirectWithGemini } from './geminiClient';
import { parseThaiSlipClient, parseThaiSlipQr, type OcrBoundingLine } from './thaiSlipParser';
import { isAndroidAlbumSupported, scanSlipOnAndroid } from './albumBridge';

export const IS_NATIVE = Capacitor.isNativePlatform();

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    const errMsg = (data as { error?: string } | null)?.error || `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export const api = {
  isNativeAndroid: () => IS_NATIVE,

  getSettings: async (): Promise<AppSettings> => {
    if (IS_NATIVE) return localStore.getSettings();
    return request<AppSettings>('/api/settings');
  },

  updateSettings: async (payload: {
    account_names?: string[];
    own_account_numbers?: string[];
    gemini_api_key?: string;
    clear_gemini_key?: boolean;
    preferred_engine?: ScanEngine;
    monthly_budget?: number | null;
  }): Promise<AppSettings> => {
    if (IS_NATIVE) return localStore.updateSettings(payload);
    return request<AppSettings>('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  getCategories: async (): Promise<Category[]> => {
    if (IS_NATIVE) return localStore.getCategories();
    return request<Category[]>('/api/categories');
  },

  createCategory: async (payload: {
    name: string;
    type: TransactionType;
    icon: string;
    color: string;
    keywords: string[];
  }): Promise<Category> => {
    if (IS_NATIVE) return localStore.createCategory(payload);
    return request<Category>('/api/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  deleteCategory: async (id: string) => {
    if (IS_NATIVE) {
      localStore.deleteCategory(id);
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/categories/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  getRules: async (): Promise<MerchantRule[]> => {
    if (IS_NATIVE) return localStore.getRules();
    return request<MerchantRule[]>('/api/rules');
  },

  createRule: async (payload: { pattern: string; category_id: string; type: TransactionType }) => {
    if (IS_NATIVE) return localStore.createRule(payload);
    return request<MerchantRule>('/api/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  deleteRule: async (id: number) => {
    if (IS_NATIVE) {
      localStore.deleteRule(id);
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/rules/${id}`, { method: 'DELETE' });
  },

  getDashboard: async (period: string, month?: string): Promise<DashboardSummary> => {
    if (IS_NATIVE) return localStore.getDashboard(period, month);
    const qs = new URLSearchParams({ period });
    if (month) qs.set('month', month);
    return request<DashboardSummary>(`/api/dashboard?${qs.toString()}`);
  },

  getTransactions: async (filters?: {
    type?: string;
    category_id?: string;
    q?: string;
    start_date?: string;
    end_date?: string;
    has_slip?: boolean;
    limit?: number;
  }): Promise<Transaction[]> => {
    if (IS_NATIVE) return localStore.getTransactions(filters);
    const qs = new URLSearchParams();
    if (filters?.type && filters.type !== 'all') qs.set('type', filters.type);
    if (filters?.category_id && filters.category_id !== 'all') qs.set('category_id', filters.category_id);
    if (filters?.q) qs.set('q', filters.q);
    if (filters?.start_date) qs.set('start_date', filters.start_date);
    if (filters?.end_date) qs.set('end_date', filters.end_date);
    if (filters?.has_slip) qs.set('has_slip', 'true');
    if (filters?.limit) qs.set('limit', String(filters.limit));
    return request<Transaction[]>(`/api/transactions?${qs.toString()}`);
  },

  createTransaction: async (payload: {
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
  }): Promise<Transaction> => {
    if (IS_NATIVE) return localStore.createTransaction(payload);
    return request<Transaction>('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  updateTransaction: async (
    id: number,
    payload: Partial<Transaction> & { remember_rule?: boolean | string }
  ): Promise<Transaction> => {
    if (IS_NATIVE) return localStore.updateTransaction(id, payload);
    return request<Transaction>(`/api/transactions/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  deleteTransaction: async (id: number) => {
    if (IS_NATIVE) {
      await localStore.deleteTransaction(id);
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/transactions/${id}`, { method: 'DELETE' });
  },

  /**
   * High-reliability native Android slip scanner (directly from MediaStore mediaId OR File).
   * Uses Google ML Kit Barcode + ML Kit Text + Bundled Native Thai Tesseract,
   * and upgrades automatically to Gemini Vision when the user adds a Gemini API key.
   */
  scanNativeAndroidSlip: async (params: {
    mediaId?: string;
    file?: File;
    albumHint?: string;
    fallbackTimestampMs?: number;
    forceEngine?: ScanEngine;
  }): Promise<ParsedSlipResult> => {
    const rawSettings = localStore.getRawSettings();
    const categories = localStore.getCategories();
    const merchantRules = localStore.getRules();
    const engineChoice = params.forceEngine || rawSettings.preferred_engine;
    const hasGemini = Boolean(rawSettings.gemini_api_key.trim());
    const useGemini = hasGemini && engineChoice !== 'offline';

    const inputBase64 = !params.mediaId && params.file ? await fileToBase64(params.file) : undefined;

    // Run native on-device scan (ML Kit Barcode + ML Kit Text + Bundled Thai Tesseract)
    const nativeRes = await scanSlipOnAndroid({
      mediaId: params.mediaId,
      base64: inputBase64,
      runThaiOcr: !useGemini, // Skip heavy Thai pass when Gemini will read the image directly; fallback runs if Gemini fails
      includeFullImage: useGemini,
    });

    const qrHint = parseThaiSlipQr(nativeRes.qrRaw);

    let core: Omit<ParsedSlipResult, 'slip_image_url' | 'duplicate_of'>;

    if (useGemini && nativeRes.imageBase64) {
      try {
        core = await parseSlipDirectWithGemini({
          apiKey: rawSettings.gemini_api_key.trim(),
          imageBase64: nativeRes.imageBase64,
          mimeType: 'image/jpeg',
          categories,
          merchantRules,
          accountNames: rawSettings.account_names,
          ownAccountNumbers: rawSettings.own_account_numbers,
          qrHint,
        });
      } catch (err) {
        // Fallback smoothly to native bundled Thai OCR + ML Kit!
        const fallbackScan = await scanSlipOnAndroid({
          mediaId: params.mediaId,
          base64: inputBase64,
          runThaiOcr: true,
          includeFullImage: false,
        });
        core = parseThaiSlipClient({
          rawText: fallbackScan.thaiOcrText,
          mlkitText: fallbackScan.mlkitText,
          mlkitLines: fallbackScan.mlkitLines,
          qrRaw: fallbackScan.qrRaw,
          albumHint: params.albumHint,
          fallbackTimestampMs: params.fallbackTimestampMs,
          categories,
          merchantRules,
          accountNames: rawSettings.account_names,
          ownAccountNumbers: rawSettings.own_account_numbers,
        });
        const msg = err instanceof Error ? err.message : 'เชื่อมต่อ Gemini ไม่ได้';
        core.reasoning = `สแกนออฟไลน์ในเครื่อง (${msg}): ${core.reasoning}`;
      }
    } else {
      core = parseThaiSlipClient({
        rawText: nativeRes.thaiOcrText,
        mlkitText: nativeRes.mlkitText,
        mlkitLines: nativeRes.mlkitLines,
        qrRaw: nativeRes.qrRaw,
        albumHint: params.albumHint,
        fallbackTimestampMs: params.fallbackTimestampMs,
        categories,
        merchantRules,
        accountNames: rawSettings.account_names,
        ownAccountNumbers: rawSettings.own_account_numbers,
      });
    }

    const duplicate = localStore.findDuplicate({
      reference_id: core.reference_id,
      amount: core.amount,
      transaction_date: core.transaction_date,
      transaction_time: core.transaction_time,
    });

    return {
      ...core,
      slip_image_url: nativeRes.previewDataUrl,
      duplicate_of: duplicate,
    };
  },

  parseSlip: async (params: {
    file: File;
    ocrText?: string;
    mlkitText?: string;
    mlkitLines?: OcrBoundingLine[];
    qrRaw?: string | null;
    albumHint?: string;
    engine?: ScanEngine;
  }): Promise<ParsedSlipResult> => {
    if (isAndroidAlbumSupported()) {
      return api.scanNativeAndroidSlip({
        file: params.file,
        albumHint: params.albumHint,
        fallbackTimestampMs: params.file.lastModified,
        forceEngine: params.engine,
      });
    }

    if (IS_NATIVE) {
      const rawSettings = localStore.getRawSettings();
      const categories = localStore.getCategories();
      const merchantRules = localStore.getRules();
      const qrHint = parseThaiSlipQr(params.qrRaw);
      const dataUrl = await compressFileToDataUrl(params.file);
      const engineChoice = params.engine || rawSettings.preferred_engine;
      const shouldUseGemini = Boolean(rawSettings.gemini_api_key.trim()) && engineChoice !== 'offline';

      let core: Omit<ParsedSlipResult, 'slip_image_url' | 'duplicate_of'>;
      if (shouldUseGemini) {
        const b64 = await fileToBase64(params.file);
        core = await parseSlipDirectWithGemini({
          apiKey: rawSettings.gemini_api_key.trim(),
          imageBase64: b64,
          mimeType: params.file.type || 'image/jpeg',
          categories,
          merchantRules,
          accountNames: rawSettings.account_names,
          ownAccountNumbers: rawSettings.own_account_numbers,
          qrHint,
        });
      } else {
        core = parseThaiSlipClient({
          rawText: params.ocrText || '',
          mlkitText: params.mlkitText,
          mlkitLines: params.mlkitLines,
          qrRaw: params.qrRaw,
          albumHint: params.albumHint,
          fallbackTimestampMs: params.file.lastModified,
          categories,
          merchantRules,
          accountNames: rawSettings.account_names,
          ownAccountNumbers: rawSettings.own_account_numbers,
        });
      }

      const duplicate = localStore.findDuplicate({
        reference_id: core.reference_id,
        amount: core.amount,
        transaction_date: core.transaction_date,
        transaction_time: core.transaction_time,
      });

      return {
        ...core,
        slip_image_url: dataUrl,
        duplicate_of: duplicate,
      };
    }

    const form = new FormData();
    form.append('slip', params.file);
    if (params.ocrText) form.append('ocr_text', params.ocrText);
    if (params.qrRaw) form.append('qr_raw', params.qrRaw);
    if (params.engine) form.append('engine', params.engine);

    const res = await fetch('/api/slips/parse', {
      method: 'POST',
      body: form,
    });
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data?.error || 'ไม่สามารถอ่านสลิปได้') as Error & {
        slip_image_url?: string;
        fallback_available?: boolean;
      };
      err.slip_image_url = data?.slip_image_url;
      err.fallback_available = data?.fallback_available;
      throw err;
    }
    return data as ParsedSlipResult;
  },

  parseSlipText: async (payload: {
    ocr_text: string;
    qr_raw?: string | null;
    slip_image_url?: string | null;
  }): Promise<ParsedSlipResult> => {
    if (IS_NATIVE) {
      const rawSettings = localStore.getRawSettings();
      const core = parseThaiSlipClient({
        rawText: payload.ocr_text,
        qrRaw: payload.qr_raw,
        categories: localStore.getCategories(),
        merchantRules: localStore.getRules(),
        accountNames: rawSettings.account_names,
        ownAccountNumbers: rawSettings.own_account_numbers,
      });
      const duplicate = localStore.findDuplicate({
        reference_id: core.reference_id,
        amount: core.amount,
        transaction_date: core.transaction_date,
        transaction_time: core.transaction_time,
      });
      return {
        ...core,
        slip_image_url: payload.slip_image_url || null,
        duplicate_of: duplicate,
      };
    }
    return request<ParsedSlipResult>('/api/slips/parse-text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  reclassifySelfTransfers: async (): Promise<{ updated: number }> => {
    if (IS_NATIVE) {
      return { updated: localStore.reclassifySelfTransfers() };
    }
    return request<{ updated: number }>('/api/transactions/reclassify-self-transfers', {
      method: 'POST',
    });
  },

  recategorizeSlips: async (): Promise<{ updated: number }> => {
    if (IS_NATIVE) {
      return { updated: localStore.recategorizeSlips(false) };
    }
    return request<{ updated: number }>('/api/transactions/recategorize-slips', {
      method: 'POST',
    });
  },

  seedDemo: async () => {
    if (IS_NATIVE) {
      const inserted = await localStore.seedDemo();
      return { ok: true, inserted };
    }
    return request<{ ok: boolean; inserted: number }>('/api/demo/seed', { method: 'POST' });
  },

  clearAll: async () => {
    if (IS_NATIVE) {
      localStore.clearAll();
      return { ok: true };
    }
    return request<{ ok: boolean }>('/api/demo/clear', { method: 'DELETE' });
  },

  exportCsv: async () => {
    if (IS_NATIVE) {
      const csv = localStore.buildCsvContent();
      const filename = `chuaijod-${new Date().toISOString().slice(0, 10)}.csv`;
      const written = await Filesystem.writeFile({
        path: filename,
        data: csv,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      await Share.share({
        title: 'ช่วยจด รายการรับ-จ่าย CSV',
        url: written.uri,
        dialogTitle: 'บันทึกหรือแชร์ไฟล์ CSV',
      });
      return;
    }
    const a = document.createElement('a');
    a.href = '/api/export/csv';
    a.download = 'slipnote-ledger.csv';
    a.click();
  },
};
