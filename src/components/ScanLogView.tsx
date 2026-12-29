import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  PenLine,
  RefreshCw,
  ScanLine,
  Trash2,
  X,
} from 'lucide-react';
import type { AppSettings, Category, ParsedSlipResult, Transaction, TransactionType } from '../types';
import { api } from '../lib/api';
import { isAndroidAlbumSupported } from '../lib/albumBridge';
import { runOfflineOcr, scanQrFromFile } from '../lib/ocr';
import { SAMPLE_SLIP_PRESETS, generateSampleSlipFile } from '../lib/sampleSlips';
import { formatTHB, getNowBangkokTime, getTodayBangkokISO } from '../lib/format';
import { BACK_PRIORITY, useBackHandler } from '../lib/backNav';
import { BankBadge } from './BankBadge';
import { CategoryIcon } from './CategoryIcon';

interface ScanQueueItem {
  uid: string;
  file: File;
  previewUrl: string;
  status: 'scanning' | 'ready' | 'saved' | 'error';
  progressPct: number;
  progressLabel: string;
  errorMsg?: string;
  parsed?: ParsedSlipResult;
}

interface FormState {
  type: TransactionType;
  amount: string;
  title: string;
  category_id: string;
  transaction_date: string;
  transaction_time: string;
  bank: string;
  sender: string;
  recipient: string;
  reference_id: string;
  memo: string;
  remember_rule: boolean;
}

interface ScanLogViewProps {
  categories: Category[];
  settings: AppSettings | null;
  todayTransactions: Transaction[];
  incomingFiles: File[];
  initialMode?: 'slip' | 'manual';
  onConsumedIncomingFiles: () => void;
  onTransactionSaved: (tx: Transaction) => void;
  onSelectTransaction: (tx: Transaction) => void;
  onOpenSettings: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

function createEmptyForm(type: TransactionType = 'expense'): FormState {
  return {
    type,
    amount: '',
    title: '',
    category_id: type === 'income' ? 'salary' : type === 'transfer' ? 'self_transfer' : 'food',
    transaction_date: getTodayBangkokISO(),
    transaction_time: getNowBangkokTime(),
    bank: '',
    sender: '',
    recipient: '',
    reference_id: '',
    memo: '',
    remember_rule: false,
  };
}

export function ScanLogView({
  categories,
  settings,
  todayTransactions,
  incomingFiles,
  initialMode = 'slip',
  onConsumedIncomingFiles,
  onTransactionSaved,
  onSelectTransaction,
  onOpenSettings,
  onNotify,
}: ScanLogViewProps) {
  const isAndroid = isAndroidAlbumSupported();
  const [mode, setMode] = useState<'slip' | 'manual'>(initialMode);
  const [queue, setQueue] = useState<ScanQueueItem[]>([]);
  const [activeUid, setActiveUid] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(() => createEmptyForm('expense'));
  const [manualForm, setManualForm] = useState<FormState>(() => createEmptyForm('expense'));
  const [showMetaFields, setShowMetaFields] = useState(false);
  const [showRawOcr, setShowRawOcr] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [zoomSlipUrl, setZoomSlipUrl] = useState<string | null>(null);

  useBackHandler(Boolean(zoomSlipUrl), () => setZoomSlipUrl(null), BACK_PRIORITY.ZOOM);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const activeItem = useMemo(
    () => queue.find((q) => q.uid === activeUid) || null,
    [queue, activeUid]
  );

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const populateFormFromParsed = useCallback((parsed: ParsedSlipResult) => {
    setForm({
      type: parsed.type,
      amount: parsed.amount != null ? String(parsed.amount) : '',
      title: parsed.title || '',
      category_id: parsed.category_id,
      transaction_date: parsed.transaction_date || getTodayBangkokISO(),
      transaction_time: parsed.transaction_time || getNowBangkokTime(),
      bank: parsed.bank || '',
      sender: parsed.sender || '',
      recipient: parsed.recipient || '',
      reference_id: parsed.reference_id || '',
      memo: parsed.memo || '',
      remember_rule: false,
    });
  }, []);

  useEffect(() => {
    if (activeItem?.parsed) {
      populateFormFromParsed(activeItem.parsed);
    }
  }, [activeItem?.uid, activeItem?.parsed, populateFormFromParsed]);

  const updateItem = useCallback((uid: string, patch: Partial<ScanQueueItem>) => {
    setQueue((prev) => prev.map((item) => (item.uid === uid ? { ...item, ...patch } : item)));
  }, []);

  const processSingleSlip = useCallback(
    async (uid: string, file: File, forceEngine?: 'gemini' | 'offline') => {
      try {
        if (isAndroid) {
          updateItem(uid, {
            status: 'scanning',
            progressPct: 35,
            progressLabel: 'กำลังอ่านสลิปด้วย ML Kit & Thai OCR บนเครื่อง...',
            errorMsg: undefined,
          });
          const parsed = await api.scanNativeAndroidSlip({
            file,
            fallbackTimestampMs: file.lastModified,
            forceEngine,
          });
          updateItem(uid, {
            status: 'ready',
            progressPct: 100,
            progressLabel: 'อ่านสลิปสำเร็จ',
            parsed,
          });
          return;
        }

        const useGemini =
          forceEngine === 'gemini' ||
          (forceEngine !== 'offline' &&
            Boolean(settings?.has_gemini_key) &&
            settings?.preferred_engine !== 'offline');

        updateItem(uid, {
          status: 'scanning',
          progressPct: 15,
          progressLabel: 'กำลังอ่านรหัส QR บนสลิป...',
          errorMsg: undefined,
        });

        const qrRaw = await scanQrFromFile(file);

        if (useGemini) {
          updateItem(uid, { progressPct: 50, progressLabel: 'กำลังอ่านสลิปด้วย Gemini...' });
          try {
            const parsed = await api.parseSlip({ file, qrRaw, engine: 'gemini' });
            updateItem(uid, { status: 'ready', progressPct: 100, progressLabel: 'สำเร็จ', parsed });
            return;
          } catch (geminiErr) {
            const errObj = geminiErr as Error & { slip_image_url?: string };
            updateItem(uid, { progressPct: 28, progressLabel: 'สลับใช้ OCR บนเครื่อง...' });
            const ocrText = await runOfflineOcr(file, (pct, label) => {
              updateItem(uid, { progressPct: pct, progressLabel: label });
            });
            const parsed = errObj.slip_image_url
              ? await api.parseSlipText({ ocr_text: ocrText, qr_raw: qrRaw, slip_image_url: errObj.slip_image_url })
              : await api.parseSlip({ file, ocrText, qrRaw, engine: 'offline' });
            updateItem(uid, { status: 'ready', progressPct: 100, progressLabel: 'สำเร็จ', parsed });
            return;
          }
        }

        const ocrText = await runOfflineOcr(file, (pct, label) => {
          updateItem(uid, { progressPct: pct, progressLabel: label });
        });
        const parsed = await api.parseSlip({ file, ocrText, qrRaw, engine: 'offline' });
        updateItem(uid, { status: 'ready', progressPct: 100, progressLabel: 'สำเร็จ', parsed });
      } catch (err) {
        updateItem(uid, {
          status: 'error',
          progressPct: 0,
          progressLabel: '',
          errorMsg: err instanceof Error ? err.message : 'ไม่สามารถอ่านสลิปได้',
        });
      }
    },
    [isAndroid, settings, updateItem]
  );

  const enqueueFiles = useCallback(
    (files: File[]) => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) return;

      setMode('slip');
      const newItems: ScanQueueItem[] = imageFiles.map((file) => ({
        uid: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        status: 'scanning',
        progressPct: 10,
        progressLabel: 'กำลังเตรียมรูปสลิป...',
      }));

      setQueue((prev) => [...newItems, ...prev]);
      setActiveUid(newItems[0].uid);

      (async () => {
        for (const item of newItems) {
          await processSingleSlip(item.uid, item.file);
        }
      })();
    },
    [processSingleSlip]
  );

  useEffect(() => {
    if (incomingFiles.length > 0) {
      enqueueFiles(incomingFiles);
      onConsumedIncomingFiles();
    }
  }, [incomingFiles, enqueueFiles, onConsumedIncomingFiles]);

  const handleSamplePreset = async (preset: (typeof SAMPLE_SLIP_PRESETS)[number]) => {
    const file = await generateSampleSlipFile(preset);
    enqueueFiles([file]);
  };

  const handleTypeSwitch = (nextType: TransactionType, isManual = false) => {
    const firstCat = categories.find((c) => c.type === nextType);
    const fallbackId =
      nextType === 'income' ? 'other_income' : nextType === 'transfer' ? 'self_transfer' : 'other_expense';
    const updater = (prev: FormState): FormState => ({
      ...prev,
      type: nextType,
      category_id: categories.some((c) => c.id === prev.category_id && c.type === nextType)
        ? prev.category_id
        : firstCat?.id || fallbackId,
    });
    if (isManual) setManualForm(updater);
    else setForm(updater);
  };

  const handleSaveSlipTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem) return;
    const amountNum = Number(form.amount.replace(/,/g, ''));
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      onNotify('กรุณากรอกจำนวนเงินให้ถูกต้อง', 'error');
      return;
    }

    setSaving(true);
    try {
      const source =
        activeItem.parsed?.engine === 'gemini'
          ? 'slip_ai'
          : activeItem.parsed
            ? 'slip_ocr'
            : 'manual';

      const created = await api.createTransaction({
        type: form.type,
        amount: amountNum,
        title: form.title.trim() || form.recipient.trim() || 'รายการจากสลิป',
        category_id: form.category_id,
        transaction_date: form.transaction_date,
        transaction_time: form.transaction_time,
        bank: form.bank,
        sender: form.sender,
        recipient: form.recipient,
        reference_id: form.reference_id,
        memo: form.memo,
        slip_image_url: activeItem.parsed?.slip_image_url || null,
        source,
        confidence: activeItem.parsed?.confidence ?? null,
        category_reason: activeItem.parsed?.reasoning || '',
        remember_rule: form.remember_rule
          ? form.type === 'income'
            ? form.sender || form.title
            : form.recipient || form.title
          : false,
      });

      updateItem(activeItem.uid, { status: 'saved' });
      onTransactionSaved(created);
      onNotify(`บันทึก ${created.title} (${formatTHB(created.amount)}) แล้ว`, 'success');

      const nextReady = queue.find((q) => q.uid !== activeItem.uid && q.status !== 'saved');
      if (nextReady) setActiveUid(nextReady.uid);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(manualForm.amount.replace(/,/g, ''));
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      onNotify('กรุณากรอกจำนวนเงินให้ถูกต้อง', 'error');
      return;
    }

    setSaving(true);
    try {
      const cat = catMap.get(manualForm.category_id);
      const created = await api.createTransaction({
        type: manualForm.type,
        amount: amountNum,
        title:
          manualForm.title.trim() ||
          cat?.name ||
          (manualForm.type === 'income'
            ? 'รายรับ'
            : manualForm.type === 'transfer'
              ? 'ย้ายบัญชีตัวเอง'
              : 'รายจ่าย'),
        category_id: manualForm.category_id,
        transaction_date: manualForm.transaction_date,
        transaction_time: manualForm.transaction_time,
        memo: manualForm.memo,
        source: 'manual',
        category_reason: 'จดเอง',
      });
      onTransactionSaved(created);
      onNotify(`บันทึก ${created.title} (${formatTHB(created.amount)}) แล้ว`, 'success');
      setManualForm((prev) => ({ ...createEmptyForm(prev.type), category_id: prev.category_id }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const removeQueueItem = (uid: string) => {
    setQueue((prev) => {
      const target = prev.find((q) => q.uid === uid);
      if (target) URL.revokeObjectURL(target.previewUrl);
      const next = prev.filter((q) => q.uid !== uid);
      if (activeUid === uid) setActiveUid(next[0]?.uid || null);
      return next;
    });
  };

  const slipCategories = categories.filter((c) => c.type === form.type);
  const manualCategories = categories.filter((c) => c.type === manualForm.type);
  const unsavedCount = queue.filter((q) => q.status !== 'saved').length;

  const todayIncome = todayTransactions
    .filter((t) => t.type === 'income')
    .reduce((acc, t) => acc + t.amount, 0);
  const todayExpense = todayTransactions
    .filter((t) => t.type === 'expense')
    .reduce((acc, t) => acc + t.amount, 0);

  return (
    <div className="space-y-4">
      {/* Clean Mode Switcher */}
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-white/[0.06] bg-[#151615] p-1">
          <button
            onClick={() => setMode('slip')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium transition ${
              mode === 'slip' ? 'bg-[#F3F2EE] text-[#0D0E0D] font-semibold' : 'text-[#8E8C85] hover:text-[#F3F2EE]'
            }`}
          >
            <ScanLine className="h-3.5 w-3.5" />
            สแกนสลิป
            {unsavedCount > 0 && (
              <span className="rounded-full bg-black/15 px-1.5 font-mono-num text-[10.5px]">
                {unsavedCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setMode('manual')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium transition ${
              mode === 'manual' ? 'bg-[#F3F2EE] text-[#0D0E0D] font-semibold' : 'text-[#8E8C85] hover:text-[#F3F2EE]'
            }`}
          >
            <PenLine className="h-3.5 w-3.5" />
            จดเอง
          </button>
        </div>

        <button
          onClick={onOpenSettings}
          className="inline-flex items-center gap-1.5 text-[11.5px] text-[#7D7B74] transition hover:text-[#F3F2EE]"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              settings?.has_gemini_key && settings?.preferred_engine !== 'offline'
                ? 'bg-[#4CC38A]'
                : 'bg-[#D9A74A]'
            }`}
          />
          {settings?.has_gemini_key && settings?.preferred_engine !== 'offline'
            ? 'Gemini'
            : isAndroid
              ? 'ML Kit OCR'
              : 'OCR ออฟไลน์'}
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length > 0) enqueueFiles(files);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length > 0) enqueueFiles(files);
          e.target.value = '';
        }}
      />

      {/* SLIP SCAN MODE */}
      {mode === 'slip' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            {!activeItem ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  enqueueFiles(Array.from(e.dataTransfer.files));
                }}
                className={`card-sheet flex flex-col items-center justify-center p-6 text-center transition ${
                  dragActive ? 'ring-2 ring-[#4CC38A]' : ''
                }`}
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.05] text-[#F3F2EE]">
                  <ScanLine className="h-5 w-5" />
                </span>
                <h2 className="mt-3.5 text-[15px] font-semibold text-[#F3F2EE]">
                  เลือกรูปสลิปโอนเงิน
                </h2>
                <p className="mt-1 text-[12px] text-[#7D7B74]">
                  รองรับทุกธนาคารในไทย เลือกได้หลายใบพร้อมกัน
                </p>

                <div className="mt-5 grid w-full grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center justify-center gap-2 rounded-xl bg-[#F3F2EE] py-2.5 text-[13px] font-semibold text-[#0D0E0D] transition hover:bg-white active:scale-[0.98]"
                  >
                    <ImagePlus className="h-4 w-4" />
                    เลือกรูป
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#1C1E1C] py-2.5 text-[13px] font-medium text-[#F3F2EE] transition hover:bg-[#262826] active:scale-[0.98]"
                  >
                    <Camera className="h-4 w-4" />
                    ถ่ายรูป
                  </button>
                </div>

                <div className="mt-5 w-full border-t border-white/[0.05] pt-4 text-left">
                  <p className="mb-2 text-[11px] text-[#686660]">ลองสลิปตัวอย่าง</p>
                  <div className="flex flex-wrap gap-1.5">
                    {SAMPLE_SLIP_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSamplePreset(preset)}
                        className="rounded-lg bg-[#1C1E1C] px-2.5 py-1.5 text-[11px] font-medium text-[#9E9B93] transition hover:bg-[#262826] hover:text-[#F3F2EE]"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="card-sheet overflow-hidden">
                <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    {activeItem.parsed?.bank ? (
                      <BankBadge bank={activeItem.parsed.bank} size="sm" showFullLabel />
                    ) : (
                      <span className="truncate font-mono-num text-[11.5px] text-[#8F8C84]">
                        {activeItem.file.name}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-xl bg-[#1C1E1C] px-2.5 py-1 text-[11.5px] font-semibold text-[#F3F2EE]"
                    >
                      + เพิ่มรูป
                    </button>
                    <button
                      type="button"
                      onClick={() => processSingleSlip(activeItem.uid, activeItem.file)}
                      disabled={activeItem.status === 'scanning'}
                      className="rounded-xl p-1.5 text-[#9E9B93] hover:bg-[#1C1E1C]"
                      aria-label="สแกนใหม่"
                    >
                      <RefreshCw className={`h-4 w-4 ${activeItem.status === 'scanning' ? 'animate-spin' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeQueueItem(activeItem.uid)}
                      className="rounded-xl p-1.5 text-[#8F8C84] hover:bg-[#3A1F1F] hover:text-[#E87166]"
                      aria-label="ลบออก"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="relative bg-[#111211] p-4">
                  <img
                    src={activeItem.previewUrl}
                    alt="สลิป"
                    onClick={() => setZoomSlipUrl(activeItem.previewUrl)}
                    className="mx-auto max-h-[340px] cursor-zoom-in rounded-2xl border border-white/10 object-contain"
                  />

                  {activeItem.status === 'scanning' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#111211]/85 p-6 text-center backdrop-blur-[2px]">
                      <Loader2 className="h-6 w-6 animate-spin text-[#4CC38A]" />
                      <p className="mt-3 text-[13.5px] font-semibold text-[#F3F2EE]">
                        {activeItem.progressLabel}
                      </p>
                      <div className="mt-3 h-1.5 w-44 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-[#4CC38A] transition-all duration-300"
                          style={{ width: `${activeItem.progressPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {activeItem.status === 'saved' && (
                    <span className="absolute left-4 top-4 inline-flex items-center gap-1 rounded-full bg-[#4CC38A] px-3 py-1 text-[11.5px] font-bold text-[#0D0E0D] shadow">
                      <Check className="h-3.5 w-3.5" />
                      บันทึกแล้ว
                    </span>
                  )}
                </div>

                {queue.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto border-t border-white/[0.06] px-4 py-3">
                    {queue.map((item) => (
                      <button
                        key={item.uid}
                        onClick={() => setActiveUid(item.uid)}
                        className={`relative shrink-0 overflow-hidden rounded-xl transition ${
                          item.uid === activeUid
                            ? 'ring-2 ring-[#F2F1ED]'
                            : 'opacity-55 hover:opacity-100'
                        }`}
                      >
                        <img src={item.previewUrl} alt="" className="h-14 w-10 object-cover" />
                        {item.status === 'saved' && (
                          <span className="absolute inset-0 flex items-center justify-center bg-[#4CC38A]/80 text-[#0D0E0D]">
                            <Check className="h-4 w-4" />
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-7">
            {!activeItem ? (
              <div className="card-sheet flex min-h-[260px] flex-col items-center justify-center p-8 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1C1E1C] text-[#9E9B93]">
                  <ScanLine className="h-6 w-6" />
                </span>
                <p className="mt-3 text-[14.5px] font-semibold text-[#F3F2EE]">
                  พร้อมอ่านสลิปและจำแนกหมวดหมู่
                </p>
                <p className="mt-1 max-w-xs text-[12.5px] text-[#8F8C84]">
                  เลือกรูปสลิปเพื่อดูยอดเงิน ธนาคาร และหมวดหมู่ที่ระบบวิเคราะห์ให้แบบอัตโนมัติ
                </p>
              </div>
            ) : activeItem.status === 'error' ? (
              <div className="card-sheet flex flex-col items-center justify-center p-8 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#3A1F1F] text-[#E87166]">
                  <AlertTriangle className="h-6 w-6" />
                </span>
                <p className="mt-3 text-[15px] font-bold text-[#F3F2EE]">อ่านสลิปไม่สำเร็จ</p>
                <p className="mt-1 max-w-sm text-[12.5px] text-[#9E9B93]">{activeItem.errorMsg}</p>
                <button
                  onClick={() => processSingleSlip(activeItem.uid, activeItem.file, 'offline')}
                  className="mt-4 rounded-2xl bg-[#F3F2EE] px-5 py-2.5 text-[13px] font-bold text-[#0D0E0D]"
                >
                  ลองสแกนใหม่อีกครั้ง
                </button>
              </div>
            ) : (
              <form onSubmit={handleSaveSlipTx} className="card-sheet space-y-5 p-5 sm:p-6">
                {activeItem.parsed?.duplicate_of && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-[#E5B24C]/25 bg-[#2B2312] px-4 py-3 text-[12.5px] text-[#F3C969]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <span className="font-bold">พบสลิปคล้ายกันที่เคยบันทึกแล้ว: </span>
                      <span>
                        {activeItem.parsed.duplicate_of.title} ({formatTHB(activeItem.parsed.duplicate_of.amount)})
                      </span>
                    </div>
                  </div>
                )}

                {form.type === 'transfer' && (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#1C1E1C] px-4 py-3 text-[12px] text-[#C5C2BA]">
                    <div className="flex items-start gap-2.5">
                      <ArrowLeftRight className="mt-0.5 h-4 w-4 shrink-0 text-[#9E9B93]" />
                      <div>
                        <p className="font-semibold text-[#F3F2EE]">
                          ย้ายเงินระหว่างบัญชีของฉัน (ไม่นับยอด)
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-[#8F8C84]">
                          จะไม่ถูกนำไปคำนวณในยอดรายรับ-รายจ่ายบน Dashboard
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeQueueItem(activeItem.uid)}
                      className="shrink-0 rounded-xl bg-[#2E302E] px-3 py-1.5 text-[11.5px] font-semibold text-[#F3F2EE] hover:bg-[#3A3C3A]"
                    >
                      ข้ามสลิปนี้
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex rounded-full bg-[#1C1E1C] p-1 text-[12.5px]">
                    <button
                      type="button"
                      onClick={() => handleTypeSwitch('expense')}
                      className={`rounded-full px-3.5 py-1.5 font-semibold transition ${
                        form.type === 'expense'
                          ? 'bg-[#E87166] text-[#0D0E0D]'
                          : 'text-[#8F8C84]'
                      }`}
                    >
                      รายจ่าย
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTypeSwitch('income')}
                      className={`rounded-full px-3.5 py-1.5 font-semibold transition ${
                        form.type === 'income'
                          ? 'bg-[#4CC38A] text-[#0D0E0D]'
                          : 'text-[#8F8C84]'
                      }`}
                    >
                      รายรับ
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTypeSwitch('transfer')}
                      className={`rounded-full px-3.5 py-1.5 font-semibold transition ${
                        form.type === 'transfer'
                          ? 'bg-[#3A3C3A] text-[#F3F2EE]'
                          : 'text-[#8F8C84]'
                      }`}
                    >
                      ย้ายบัญชี
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={form.transaction_date}
                      onChange={(e) => setForm((p) => ({ ...p, transaction_date: e.target.value }))}
                      className="rounded-xl bg-[#1C1E1C] px-2.5 py-1.5 font-mono-num text-[12px] font-medium text-[#D4D2CB] outline-none"
                    />
                    <input
                      type="time"
                      value={form.transaction_time}
                      onChange={(e) => setForm((p) => ({ ...p, transaction_time: e.target.value }))}
                      className="rounded-xl bg-[#1C1E1C] px-2.5 py-1.5 font-mono-num text-[12px] font-medium text-[#D4D2CB] outline-none"
                    />
                  </div>
                </div>

                {/* Big Friendly Amount Box */}
                <div className="rounded-2xl border border-white/[0.06] bg-[#1C1E1C] px-4 py-3.5">
                  <label className="block text-[11px] font-semibold text-[#8F8C84]">จำนวนเงิน</label>
                  <div className="mt-0.5 flex items-baseline gap-2">
                    <span className="text-2xl font-bold text-[#6C6A64]">฿</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      placeholder="0.00"
                      value={form.amount}
                      onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
                      className={`w-full bg-transparent text-[34px] font-bold leading-tight tracking-[-0.03em] tabular-nums outline-none placeholder:text-[#444644] ${
                        form.type === 'income'
                          ? 'text-[#4CC38A]'
                          : form.type === 'transfer'
                            ? 'text-[#9E9B93]'
                            : 'text-[#F3F2EE]'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-[12px] font-semibold text-[#9E9B93]">ชื่อรายการ</label>
                  <input
                    type="text"
                    required
                    placeholder="เช่น กาแฟ Amazon, ค่าไฟฟ้า, เงินเดือน..."
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                    className="w-full rounded-2xl border border-white/[0.08] bg-[#1C1E1C] px-4 py-2.5 text-[14px] font-medium text-[#F3F2EE] outline-none transition focus:border-white/30"
                  />
                </div>

                {/* Visual Category Icon Grid */}
                <div>
                  <div className="mb-2 flex items-baseline justify-between gap-2">
                    <label className="text-[12px] font-semibold text-[#9E9B93]">หมวดหมู่</label>
                    {activeItem.parsed?.reasoning && (
                      <span className="truncate text-[11px] text-[#7C7972]">
                        {activeItem.parsed.reasoning}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {slipCategories.map((cat) => {
                      const selected = form.category_id === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, category_id: cat.id }))}
                          className={`flex flex-col items-center gap-1.5 rounded-2xl p-2.5 text-center transition active:scale-[0.97] ${
                            selected
                              ? 'bg-[#F3F2EE] text-[#0D0E0D]'
                              : 'bg-[#1C1E1C] text-[#C5C2BA] hover:bg-[#2A2C2A]'
                          }`}
                        >
                          <CategoryIcon
                            icon={cat.icon}
                            color={cat.color}
                            size="sm"
                            inverted={selected}
                          />
                          <span className="line-clamp-1 text-[11px] font-semibold">{cat.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Collapsible Slip Metadata */}
                <div className="rounded-2xl bg-[#1C1E1C] px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => setShowMetaFields((v) => !v)}
                    className="flex w-full items-center justify-between text-[12px] font-semibold text-[#9E9B93]"
                  >
                    <span className="truncate">
                      ข้อมูลบนสลิป
                      {[form.bank, form.recipient].filter(Boolean).length > 0 && (
                        <span className="ml-1.5 font-normal text-[#6C6A64]">
                          · {[form.bank, form.recipient].filter(Boolean).join(' / ').slice(0, 40)}
                        </span>
                      )}
                    </span>
                    {showMetaFields ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>

                  {showMetaFields && (
                    <div className="mt-3 space-y-3 border-t border-white/[0.06] pt-3">
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <input
                          type="text"
                          placeholder="ธนาคาร"
                          value={form.bank}
                          onChange={(e) => setForm((p) => ({ ...p, bank: e.target.value }))}
                          className="rounded-xl bg-[#181918] px-3 py-2 text-[12.5px] text-[#F3F2EE] outline-none ring-1 ring-white/[0.08]"
                        />
                        <input
                          type="text"
                          placeholder="รหัสอ้างอิง"
                          value={form.reference_id}
                          onChange={(e) => setForm((p) => ({ ...p, reference_id: e.target.value }))}
                          className="rounded-xl bg-[#181918] px-3 py-2 font-mono-num text-[12px] text-[#F3F2EE] outline-none ring-1 ring-white/[0.08]"
                        />
                        <input
                          type="text"
                          placeholder="ผู้โอน"
                          value={form.sender}
                          onChange={(e) => setForm((p) => ({ ...p, sender: e.target.value }))}
                          className="rounded-xl bg-[#181918] px-3 py-2 text-[12.5px] text-[#F3F2EE] outline-none ring-1 ring-white/[0.08]"
                        />
                        <input
                          type="text"
                          placeholder="ผู้รับโอน / ร้านค้า"
                          value={form.recipient}
                          onChange={(e) => setForm((p) => ({ ...p, recipient: e.target.value }))}
                          className="rounded-xl bg-[#181918] px-3 py-2 text-[12.5px] text-[#F3F2EE] outline-none ring-1 ring-white/[0.08]"
                        />
                        <input
                          type="text"
                          placeholder="บันทึกช่วยจำ"
                          value={form.memo}
                          onChange={(e) => setForm((p) => ({ ...p, memo: e.target.value }))}
                          className="rounded-xl bg-[#181918] px-3 py-2 text-[12.5px] text-[#F3F2EE] outline-none ring-1 ring-white/[0.08] sm:col-span-2"
                        />
                      </div>

                      {activeItem.parsed?.raw_text && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setShowRawOcr((v) => !v)}
                            className="text-[11px] font-medium text-[#8F8C84] underline underline-offset-2"
                          >
                            {showRawOcr ? 'ซ่อนข้อความที่ระบบอ่านได้' : 'ดูข้อความที่ระบบอ่านได้จากสลิป'}
                          </button>
                          {showRawOcr && (
                            <pre className="mt-2 max-h-36 overflow-auto rounded-xl bg-[#111211] p-2.5 font-mono-num text-[11px] whitespace-pre-wrap text-[#9E9B93]">
                              {activeItem.parsed.raw_text}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {(form.recipient || form.sender) && (
                  <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[#9E9B93]">
                    <input
                      type="checkbox"
                      checked={form.remember_rule}
                      onChange={(e) => setForm((p) => ({ ...p, remember_rule: e.target.checked }))}
                      className="h-4 w-4 accent-[#4CC38A]"
                    />
                    <span>
                      จำหมวดหมู่นี้สำหรับ “{form.type === 'income' ? form.sender || form.title : form.recipient || form.title}”
                    </span>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={saving || activeItem.status === 'scanning' || activeItem.status === 'saved'}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#F3F2EE] py-3.5 text-[14px] font-bold text-[#0D0E0D] transition hover:bg-white active:scale-[0.99] disabled:bg-[#2A2C2A] disabled:text-[#6C6A64]"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : activeItem.status === 'saved' ? (
                    <>
                      <Check className="h-4 w-4" />
                      บันทึกเรียบร้อยแล้ว
                    </>
                  ) : unsavedCount > 1 ? (
                    'บันทึกและไปสลิปถัดไป'
                  ) : (
                    'บันทึกรายการ'
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      ) : (
        /* QUICK MANUAL ENTRY */
        <form onSubmit={handleSaveManual} className="card-sheet mx-auto max-w-xl space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-full bg-[#1C1E1C] p-1 text-[12.5px]">
              <button
                type="button"
                onClick={() => handleTypeSwitch('expense', true)}
                className={`rounded-full px-3.5 py-1.5 font-semibold transition ${
                  manualForm.type === 'expense' ? 'bg-[#E87166] text-[#0D0E0D]' : 'text-[#8F8C84]'
                }`}
              >
                รายจ่าย
              </button>
              <button
                type="button"
                onClick={() => handleTypeSwitch('income', true)}
                className={`rounded-full px-3.5 py-1.5 font-semibold transition ${
                  manualForm.type === 'income' ? 'bg-[#4CC38A] text-[#0D0E0D]' : 'text-[#8F8C84]'
                }`}
              >
                รายรับ
              </button>
              <button
                type="button"
                onClick={() => handleTypeSwitch('transfer', true)}
                className={`rounded-full px-3.5 py-1.5 font-semibold transition ${
                  manualForm.type === 'transfer' ? 'bg-[#3A3C3A] text-[#F3F2EE]' : 'text-[#8F8C84]'
                }`}
              >
                ย้ายบัญชี
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="date"
                value={manualForm.transaction_date}
                onChange={(e) => setManualForm((p) => ({ ...p, transaction_date: e.target.value }))}
                className="rounded-xl bg-[#1C1E1C] px-2.5 py-1.5 font-mono-num text-[12px] text-[#D4D2CB] outline-none"
              />
              <input
                type="time"
                value={manualForm.transaction_time}
                onChange={(e) => setManualForm((p) => ({ ...p, transaction_time: e.target.value }))}
                className="rounded-xl bg-[#1C1E1C] px-2.5 py-1.5 font-mono-num text-[12px] text-[#D4D2CB] outline-none"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.06] bg-[#1C1E1C] px-4 py-4">
            <label className="block text-[11px] font-semibold text-[#8F8C84]">จำนวนเงิน</label>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-[#6C6A64]">฿</span>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                autoFocus
                placeholder="0.00"
                value={manualForm.amount}
                onChange={(e) => setManualForm((p) => ({ ...p, amount: e.target.value }))}
                className={`w-full bg-transparent text-[38px] font-bold leading-none tracking-[-0.03em] tabular-nums outline-none placeholder:text-[#444644] ${
                  manualForm.type === 'income'
                    ? 'text-[#4CC38A]'
                    : manualForm.type === 'transfer'
                      ? 'text-[#9E9B93]'
                      : 'text-[#F3F2EE]'
                }`}
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[50, 100, 200, 500, 1000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setManualForm((p) => ({ ...p, amount: String(v) }))}
                  className="rounded-full border border-white/[0.08] bg-[#1A1B1A] px-3 py-1 font-mono-num text-[12px] font-semibold text-[#D4D2CB] hover:bg-[#F3F2EE] hover:text-[#0D0E0D]"
                >
                  ฿{v.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          <input
            type="text"
            placeholder="ชื่อรายการ เช่น ข้าวมันไก่, ค่าวิน, ขายของ..."
            value={manualForm.title}
            onChange={(e) => setManualForm((p) => ({ ...p, title: e.target.value }))}
            className="w-full rounded-2xl border border-white/[0.08] bg-[#1C1E1C] px-4 py-3 text-[14px] font-medium text-[#F3F2EE] outline-none focus:border-white/30"
          />

          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {manualCategories.map((cat) => {
              const selected = manualForm.category_id === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setManualForm((p) => ({ ...p, category_id: cat.id }))}
                  className={`flex flex-col items-center gap-1.5 rounded-2xl p-2.5 text-center transition active:scale-[0.97] ${
                    selected
                      ? 'bg-[#F3F2EE] text-[#0D0E0D]'
                      : 'bg-[#1C1E1C] text-[#C5C2BA] hover:bg-[#2A2C2A]'
                  }`}
                >
                  <CategoryIcon icon={cat.icon} color={cat.color} size="sm" inverted={selected} />
                  <span className="line-clamp-1 text-[11px] font-semibold">{cat.name}</span>
                </button>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#F3F2EE] py-3.5 text-[14px] font-bold text-[#0D0E0D] transition hover:bg-white disabled:bg-[#2A2C2A]"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'บันทึกรายการ'}
          </button>
        </form>
      )}

      {/* Today's Activity Card */}
      <section className="card-sheet overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-3 pt-4">
          <span className="text-[14px] font-bold text-[#F3F2EE]">
            ที่จดวันนี้ ({todayTransactions.length})
          </span>
          <div className="flex items-center gap-3 text-[12px] font-semibold tabular-nums">
            <span className="text-[#4CC38A]">+{formatTHB(todayIncome)}</span>
            <span className="text-[#9E9B93]">−{formatTHB(todayExpense)}</span>
          </div>
        </div>

        {todayTransactions.length > 0 ? (
          <div className="divide-y divide-white/[0.05] px-2 pb-2">
            {todayTransactions.map((tx) => {
              const cat = catMap.get(tx.category_id);
              return (
                <button
                  key={tx.id}
                  onClick={() => onSelectTransaction(tx)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl px-3 py-2.5 text-left transition hover:bg-[#1C1E1C]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <CategoryIcon icon={cat?.icon || 'tag'} color={cat?.color || '#9E9B93'} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-semibold text-[#F3F2EE]">{tx.title}</p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#8F8C84]">
                        <span>{cat?.name || tx.category_id}</span>
                        {tx.bank && <BankBadge bank={tx.bank} size="xs" />}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {tx.slip_image_url && (
                      <img
                        src={tx.slip_image_url}
                        alt=""
                        className="h-8 w-6 rounded-md border border-white/10 object-cover"
                      />
                    )}
                    <span
                      className={`text-[14px] font-bold tabular-nums ${
                        tx.type === 'income'
                          ? 'text-[#4CC38A]'
                          : tx.type === 'transfer'
                            ? 'text-[#8F8C84]'
                            : 'text-[#F3F2EE]'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : tx.type === 'transfer' ? '⇄ ' : '−'}
                      {formatTHB(tx.amount)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="px-5 py-8 text-center text-[12.5px] text-[#6C6A64]">
            ยังไม่มีรายการที่จดวันนี้
          </div>
        )}
      </section>

      {zoomSlipUrl && (
        <div
          onClick={() => setZoomSlipUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-5"
        >
          <button
            onClick={() => setZoomSlipUrl(null)}
            aria-label="ปิดรูป"
            className="safe-top absolute right-4 top-3 rounded-full bg-white/15 p-2 text-white"
          >
            <X className="h-5 w-5" />
          </button>
          <img src={zoomSlipUrl} alt="สลิป" className="max-h-[88vh] max-w-[92vw] rounded-2xl object-contain" />
        </div>
      )}
    </div>
  );
}
