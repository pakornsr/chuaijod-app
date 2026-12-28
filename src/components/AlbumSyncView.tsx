import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AlbumImageItem,
  AlbumInfo,
  AlbumSyncConfig,
  AppSettings,
  Category,
  ParsedSlipResult,
  Transaction,
  TransactionType,
} from '../types';
import { api } from '../lib/api';
import {
  buildAlbumsFromWebFiles,
  checkAlbumPermission,
  fetchAlbumImages,
  fetchDeviceAlbums,
  isAndroidAlbumSupported,
  loadAlbumImageAsFile,
  requestAlbumPermission,
  type PhotoPermissionState,
} from '../lib/albumBridge';
import {
  clearScannedMediaHistory,
  getAlbumSyncConfig,
  getScannedMediaMap,
  markMediaScanned,
  saveAlbumSyncConfig,
} from '../lib/localStore';
import { runOfflineOcr, scanQrFromFile } from '../lib/ocr';
import { SAMPLE_SLIP_PRESETS, generateSampleSlipFile } from '../lib/sampleSlips';
import { detectSelfTransfer, isLikelySlipSignal, normalizeAccountDigits, parseThaiSlipQr } from '../lib/thaiSlipParser';
import { formatTHB, formatThaiDate, formatThaiMonthYear, formatThaiShortMonthYear } from '../lib/format';
import { BankBadge, BankLogoStack } from './BankBadge';
import { CategoryIcon } from './CategoryIcon';

interface PendingSlipItem {
  mediaId: string;
  albumName: string;
  previewUrl: string;
  parsed: ParsedSlipResult;
  type: TransactionType;
  amount: string;
  title: string;
  category_id: string;
}

interface SkippedSlipItem {
  mediaId: string;
  albumName: string;
  displayName: string;
  previewUrl: string;
  reason: string;
  isSelfTransfer?: boolean;
  rawText?: string;
  parsed?: ParsedSlipResult;
}

interface ScanStats {
  totalChecked: number;
  alreadyScanned: number;
  autoSaved: number;
  pendingReview: number;
  skippedDuplicate: number;
  skippedSelfTransfer: number;
  skippedNotSlip: number;
}

interface AlbumSyncViewProps {
  categories: Category[];
  settings: AppSettings | null;
  onTransactionsChanged: () => void;
  onSettingsUpdated?: (s: AppSettings) => void;
  onOpenSettings?: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  autoTriggerToken?: number;
}

export function AlbumSyncView({
  categories,
  settings,
  onTransactionsChanged,
  onSettingsUpdated,
  onOpenSettings,
  onNotify,
  autoTriggerToken = 0,
}: AlbumSyncViewProps) {
  const isAndroid = isAndroidAlbumSupported();
  const [permission, setPermission] = useState<PhotoPermissionState>(isAndroid ? 'prompt' : 'granted');
  const [config, setConfig] = useState<AlbumSyncConfig>(() => getAlbumSyncConfig());
  const [albums, setAlbums] = useState<AlbumInfo[]>([]);
  const [webImagesByBucket, setWebImagesByBucket] = useState<Record<string, AlbumImageItem[]>>({});
  const [loadingAlbums, setLoadingAlbums] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState({ current: 0, total: 0, label: '', currentPreview: '' });
  const [stats, setStats] = useState<ScanStats | null>(null);
  const [pending, setPending] = useState<PendingSlipItem[]>([]);
  const [pendingMonthFilter, setPendingMonthFilter] = useState<string>('all');
  const [skippedList, setSkippedList] = useState<SkippedSlipItem[]>([]);
  const [showSkipped, setShowSkipped] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [zoomImgUrl, setZoomImgUrl] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [scannedCount, setScannedCount] = useState(() => Object.keys(getScannedMediaMap()).length);

  const folderInputRef = useRef<HTMLInputElement>(null);
  const didAutoScanRef = useRef(0);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const updateConfig = useCallback((patch: Partial<AlbumSyncConfig>) => {
    const next = saveAlbumSyncConfig(patch);
    setConfig(next);
  }, []);

  const refreshAndroidAlbums = useCallback(async () => {
    if (!isAndroid) return;
    setLoadingAlbums(true);
    try {
      const perm = await checkAlbumPermission();
      setPermission(perm);
      if (perm === 'granted' || perm === 'limited') {
        const list = await fetchDeviceAlbums();
        setAlbums(list);
        const currentCfg = getAlbumSyncConfig();
        if (currentCfg.watchedBucketIds.length === 0) {
          const likely = list.filter((a) => a.isLikelySlipAlbum).map((a) => a.bucketId);
          if (likely.length > 0) {
            updateConfig({ watchedBucketIds: likely });
          }
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ไม่สามารถอ่านรายการอัลบั้มได้', 'error');
    } finally {
      setLoadingAlbums(false);
    }
  }, [isAndroid, onNotify, updateConfig]);

  useEffect(() => {
    if (isAndroid) refreshAndroidAlbums();
  }, [isAndroid, refreshAndroidAlbums]);

  const handleRequestPermission = async () => {
    try {
      const status = await requestAlbumPermission();
      setPermission(status);
      if (status === 'granted' || status === 'limited') {
        await refreshAndroidAlbums();
        onNotify('อนุญาตเข้าถึงอัลบั้มรูปภาพแล้ว', 'success');
      } else {
        onNotify('ไม่ได้รับสิทธิ์เข้าถึงรูปภาพ กรุณาเปิดในตั้งค่า Android', 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ขอสิทธิ์ไม่สำเร็จ', 'error');
    }
  };

  const toggleWatchAlbum = (bucketId: string) => {
    const exists = config.watchedBucketIds.includes(bucketId);
    const next = exists
      ? config.watchedBucketIds.filter((id) => id !== bucketId)
      : [...config.watchedBucketIds, bucketId];
    updateConfig({ watchedBucketIds: next });
  };

  const handleWebFolderSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const { albums: virtualAlbums, imagesByBucket } = buildAlbumsFromWebFiles(fileList);
    setAlbums(virtualAlbums);
    setWebImagesByBucket(imagesByBucket);
    updateConfig({ watchedBucketIds: virtualAlbums.map((a) => a.bucketId) });
    onNotify(`โหลด ${virtualAlbums.length} อัลบั้ม (${fileList.length} รูป) แล้ว`, 'info');
  };

  const handleSimulateBankAlbum = async () => {
    setLoadingAlbums(true);
    try {
      const files: File[] = [];
      for (const preset of SAMPLE_SLIP_PRESETS) {
        const file = await generateSampleSlipFile(preset);
        Object.defineProperty(file, 'webkitRelativePath', {
          value: `Pictures/${preset.bankHeader}/${file.name}`,
          writable: false,
        });
        files.push(file);
      }
      const { albums: virtualAlbums, imagesByBucket } = buildAlbumsFromWebFiles(files);
      setAlbums(virtualAlbums);
      setWebImagesByBucket(imagesByBucket);
      updateConfig({ watchedBucketIds: virtualAlbums.map((a) => a.bucketId) });
      onNotify('จำลองอัลบั้มธนาคาร 4 อัลบั้มเรียบร้อย แตะสแกนเพื่อทดสอบได้เลย', 'info');
    } finally {
      setLoadingAlbums(false);
    }
  };

  const runAlbumScan = useCallback(async () => {
    const activeCfg = getAlbumSyncConfig();
    if (activeCfg.watchedBucketIds.length === 0) {
      onNotify('กรุณาแตะเลือกอย่างน้อย 1 อัลบั้มก่อนสแกน', 'info');
      return;
    }

    setScanning(true);
    setSkippedList([]);
    setScanProgress({ current: 0, total: 0, label: 'กำลังค้นหารูปใหม่ในอัลบั้ม...', currentPreview: '' });

    const nextStats: ScanStats = {
      totalChecked: 0,
      alreadyScanned: 0,
      autoSaved: 0,
      pendingReview: 0,
      skippedDuplicate: 0,
      skippedSelfTransfer: 0,
      skippedNotSlip: 0,
    };

    try {
      let candidates: AlbumImageItem[] = [];
      if (isAndroid) {
        candidates = await fetchAlbumImages({
          bucketIds: activeCfg.watchedBucketIds,
          lookbackDays: activeCfg.lookbackDays,
          limit: 80,
        });
      } else {
        for (const bid of activeCfg.watchedBucketIds) {
          candidates.push(...(webImagesByBucket[bid] || []));
        }
      }

      const scannedMap = getScannedMediaMap();
      const unread = candidates.filter((img) => !scannedMap[img.mediaId]);
      nextStats.totalChecked = candidates.length;
      nextStats.alreadyScanned = candidates.length - unread.length;

      if (unread.length === 0) {
        setStats(nextStats);
        updateConfig({ lastSyncAt: new Date().toISOString() });
        onNotify('ไม่มีรูปสลิปใหม่ในอัลบั้มที่เลือก', 'info');
        return;
      }

      const useGemini = Boolean(settings?.has_gemini_key && settings?.preferred_engine !== 'offline');
      const newPending: PendingSlipItem[] = [];
      const newSkipped: SkippedSlipItem[] = [];

      for (let i = 0; i < unread.length; i++) {
        const img = unread[i];
        setScanProgress((prev) => ({
          ...prev,
          current: i + 1,
          total: unread.length,
          label: `กำลังสแกน ${i + 1} / ${unread.length} · ${img.bucketName}`,
        }));

        try {
          let parsed: ParsedSlipResult;
          let previewUrl = '';

          if (isAndroid) {
            parsed = await api.scanNativeAndroidSlip({
              mediaId: img.mediaId,
              albumHint: img.bucketName,
              fallbackTimestampMs: img.dateTaken,
            });
            previewUrl = parsed.slip_image_url || '';
          } else {
            const file = await loadAlbumImageAsFile(img);
            previewUrl = URL.createObjectURL(file);
            setScanProgress((prev) => ({ ...prev, currentPreview: previewUrl }));
            const qrRaw = await scanQrFromFile(file);
            if (useGemini) {
              parsed = await api.parseSlip({ file, qrRaw, albumHint: img.bucketName, engine: 'gemini' });
            } else {
              const ocrText = await runOfflineOcr(file);
              parsed = await api.parseSlip({ file, ocrText, qrRaw, albumHint: img.bucketName, engine: 'offline' });
            }
            if (parsed.slip_image_url) previewUrl = parsed.slip_image_url;
          }

          if (previewUrl) {
            setScanProgress((prev) => ({ ...prev, currentPreview: previewUrl }));
          }

          const qrParsed = parseThaiSlipQr(parsed.reference_id);
          const looksLikeSlip =
            parsed.is_slip !== undefined
              ? parsed.is_slip
              : isLikelySlipSignal(
                  parsed.raw_text || '',
                  parsed.bank,
                  parsed.amount,
                  Boolean(qrParsed?.isBankSlipQr),
                  img.bucketName
                );

          if (!looksLikeSlip || parsed.amount == null || parsed.amount <= 0) {
            const fromBankAlbum = /(k\s*plus|kplus|scb|krungthai|ktb|bualuang|bbl|ttb|kma|krungsri|mymo|gsb|truemoney|make|slip|สลิป)/i.test(
              img.bucketName
            );
            if (fromBankAlbum && looksLikeSlip) {
              newPending.push({
                mediaId: img.mediaId,
                albumName: img.bucketName,
                previewUrl,
                parsed,
                type: parsed.type,
                amount: parsed.amount ? String(parsed.amount) : '',
                title: parsed.title,
                category_id: parsed.category_id,
              });
              nextStats.pendingReview += 1;
            } else {
              markMediaScanned(img.mediaId, 'skipped_not_slip');
              nextStats.skippedNotSlip += 1;
              newSkipped.push({
                mediaId: img.mediaId,
                albumName: img.bucketName,
                displayName: img.displayName,
                previewUrl,
                reason: !looksLikeSlip ? 'ไม่พบรูปแบบสลิปโอนเงิน' : 'อ่านยอดเงินไม่พบ',
                rawText: parsed.raw_text,
                parsed,
              });
            }
            continue;
          }

          if (parsed.duplicate_of) {
            markMediaScanned(img.mediaId, 'skipped_duplicate');
            nextStats.skippedDuplicate += 1;
            continue;
          }

          if (parsed.type === 'transfer' || parsed.is_self_transfer) {
            if (activeCfg.skipSelfTransfers !== false) {
              markMediaScanned(img.mediaId, 'skipped_self_transfer');
              nextStats.skippedSelfTransfer += 1;
              newSkipped.push({
                mediaId: img.mediaId,
                albumName: img.bucketName,
                displayName: img.displayName,
                previewUrl,
                reason: parsed.reasoning || 'ย้ายเงินระหว่างบัญชีของฉัน (ไม่นับยอด)',
                isSelfTransfer: true,
                rawText: parsed.raw_text,
                parsed,
              });
              continue;
            }
          }

          if (
            activeCfg.autoSaveHighConfidence &&
            parsed.confidence >= 0.8 &&
            parsed.type !== 'transfer'
          ) {
            const created: Transaction = await api.createTransaction({
              type: parsed.type,
              amount: parsed.amount,
              title: parsed.title,
              category_id: parsed.category_id,
              transaction_date: parsed.transaction_date,
              transaction_time: parsed.transaction_time,
              bank: parsed.bank,
              sender: parsed.sender,
              recipient: parsed.recipient,
              reference_id: parsed.reference_id,
              memo: parsed.memo,
              slip_image_url: parsed.slip_image_url,
              source: parsed.engine === 'gemini' ? 'slip_ai' : 'slip_ocr',
              confidence: parsed.confidence,
              category_reason: parsed.reasoning,
            });
            markMediaScanned(img.mediaId, 'saved', created.id);
            nextStats.autoSaved += 1;
          } else {
            newPending.push({
              mediaId: img.mediaId,
              albumName: img.bucketName,
              previewUrl,
              parsed,
              type: parsed.type,
              amount: String(parsed.amount),
              title: parsed.title,
              category_id: parsed.category_id,
            });
            nextStats.pendingReview += 1;
          }
        } catch (itemErr) {
          nextStats.skippedNotSlip += 1;
          newSkipped.push({
            mediaId: img.mediaId,
            albumName: img.bucketName,
            displayName: img.displayName,
            previewUrl: '',
            reason: itemErr instanceof Error ? itemErr.message : 'เกิดข้อผิดพลาดระหว่างอ่านรูป',
          });
        }
      }

      if (newPending.length > 0) {
        setPending((prev) => {
          const existingIds = new Set(prev.map((p) => p.mediaId));
          return [...newPending.filter((p) => !existingIds.has(p.mediaId)), ...prev];
        });
      }

      setSkippedList(newSkipped);
      if (nextStats.autoSaved > 0) onTransactionsChanged();

      setStats(nextStats);
      setScannedCount(Object.keys(getScannedMediaMap()).length);
      updateConfig({ lastSyncAt: new Date().toISOString() });

      const foundTotal = nextStats.autoSaved + nextStats.pendingReview;
      const selfNote =
        nextStats.skippedSelfTransfer > 0
          ? ` · ข้ามย้ายบัญชีตัวเอง ${nextStats.skippedSelfTransfer} ใบ`
          : '';
      if (foundTotal > 0) {
        onNotify(
          nextStats.autoSaved > 0
            ? `บันทึกอัตโนมัติ ${nextStats.autoSaved} รายการ · รอตรวจ ${nextStats.pendingReview} รายการ${selfNote}`
            : `พบสลิปใหม่ ${nextStats.pendingReview} ใบ พร้อมบันทึกแล้ว${selfNote}`,
          'success'
        );
      } else if (nextStats.skippedSelfTransfer > 0) {
        setShowSkipped(true);
        onNotify(`ข้ามสลิปย้ายบัญชีตัวเอง ${nextStats.skippedSelfTransfer} ใบ (ไม่นับยอด)`, 'info');
      } else if (newSkipped.length > 0) {
        setShowSkipped(true);
        onNotify(`สแกนเสร็จแล้ว ข้าม ${newSkipped.length} รูป`, 'info');
      } else {
        onNotify('สแกนครบแล้ว ไม่มีสลิปใหม่เพิ่มเติม', 'info');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'สแกนอัลบั้มไม่สำเร็จ', 'error');
    } finally {
      setScanning(false);
    }
  }, [isAndroid, onNotify, onTransactionsChanged, settings, updateConfig, webImagesByBucket]);

  // Re-evaluate pending slips whenever the user updates account_names OR own_account_numbers in Settings
  const accountIdentityKey = `${(settings?.account_names || []).join('|')}__${(settings?.own_account_numbers || []).join('|')}`;
  useEffect(() => {
    const names = settings?.account_names || [];
    const ownNums = settings?.own_account_numbers || [];
    if ((names.length === 0 && ownNums.length === 0) || pending.length === 0) return;

    const remaining: PendingSlipItem[] = [];
    const newlySkipped: SkippedSlipItem[] = [];

    for (const item of pending) {
      const check = detectSelfTransfer({
        sender: item.parsed.sender,
        recipient: item.parsed.recipient,
        fromAccount: item.parsed.from_account,
        toAccount: item.parsed.to_account,
        memo: item.parsed.memo,
        rawText: item.parsed.raw_text,
        accountNames: names,
        ownAccountNumbers: ownNums,
      });
      if (check.isSelfTransfer && config.skipSelfTransfers !== false) {
        markMediaScanned(item.mediaId, 'skipped_self_transfer');
        newlySkipped.push({
          mediaId: item.mediaId,
          albumName: item.albumName,
          displayName: item.title,
          previewUrl: item.previewUrl,
          reason: check.reason,
          isSelfTransfer: true,
          rawText: item.parsed.raw_text,
          parsed: { ...item.parsed, type: 'transfer', is_self_transfer: true, category_id: 'self_transfer' },
        });
      } else {
        remaining.push(item);
      }
    }

    if (newlySkipped.length > 0) {
      setPending(remaining);
      setSkippedList((prev) => [...newlySkipped, ...prev]);
      setStats((prev) =>
        prev
          ? {
              ...prev,
              pendingReview: Math.max(0, prev.pendingReview - newlySkipped.length),
              skippedSelfTransfer: prev.skippedSelfTransfer + newlySkipped.length,
            }
          : prev
      );
      onNotify(`ตัดสลิปย้ายบัญชีตัวเองออก ${newlySkipped.length} ใบอัตโนมัติ (ไม่นับยอด)`, 'info');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountIdentityKey]);

  useEffect(() => {
    if (
      autoTriggerToken > 0 &&
      autoTriggerToken !== didAutoScanRef.current &&
      isAndroid &&
      config.autoScanOnOpen &&
      config.watchedBucketIds.length > 0 &&
      (permission === 'granted' || permission === 'limited')
    ) {
      didAutoScanRef.current = autoTriggerToken;
      runAlbumScan();
    }
  }, [autoTriggerToken, config.autoScanOnOpen, config.watchedBucketIds.length, isAndroid, permission, runAlbumScan]);

  const promoteSkippedToPending = (item: SkippedSlipItem) => {
    const baseParsed: ParsedSlipResult = item.parsed || {
      type: 'expense',
      amount: null,
      title: item.albumName,
      category_id: 'other_expense',
      transaction_date: new Date().toISOString().slice(0, 10),
      transaction_time: '00:00',
      bank: item.albumName,
      sender: '',
      recipient: '',
      reference_id: '',
      memo: '',
      confidence: 0.5,
      reasoning: 'นำเข้าเพื่อกรอกยอดเอง',
      engine: 'offline_ocr',
      raw_text: item.rawText || '',
      slip_image_url: item.previewUrl || null,
      duplicate_of: null,
    };
    setPending((prev) => [
      {
        mediaId: item.mediaId,
        albumName: item.albumName,
        previewUrl: item.previewUrl,
        parsed: baseParsed,
        type: baseParsed.type,
        amount: baseParsed.amount ? String(baseParsed.amount) : '',
        title: baseParsed.title || 'รายการจากสลิป',
        category_id: baseParsed.category_id,
      },
      ...prev,
    ]);
    setSkippedList((prev) => prev.filter((s) => s.mediaId !== item.mediaId));
  };

  const handleConfirmPending = async (item: PendingSlipItem) => {
    const amt = Number(item.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify('กรุณากรอกยอดเงินให้ถูกต้อง', 'error');
      return;
    }
    const created = await api.createTransaction({
      type: item.type,
      amount: amt,
      title: item.title.trim() || 'รายการจากสลิป',
      category_id: item.category_id,
      transaction_date: item.parsed.transaction_date,
      transaction_time: item.parsed.transaction_time,
      bank: item.parsed.bank,
      sender: item.parsed.sender,
      recipient: item.parsed.recipient,
      reference_id: item.parsed.reference_id,
      memo: item.parsed.memo,
      slip_image_url: item.parsed.slip_image_url,
      source: item.parsed.engine === 'gemini' ? 'slip_ai' : 'slip_ocr',
      confidence: item.parsed.confidence,
      category_reason: item.parsed.reasoning,
    });
    markMediaScanned(item.mediaId, 'saved', created.id);
    setPending((prev) => prev.filter((p) => p.mediaId !== item.mediaId));
    setScannedCount(Object.keys(getScannedMediaMap()).length);
    onTransactionsChanged();
    onNotify(`บันทึก ${created.title} (${formatTHB(created.amount)}) แล้ว`, 'success');
  };

  const handleDismissPending = (item: PendingSlipItem) => {
    markMediaScanned(item.mediaId, 'dismissed');
    setPending((prev) => prev.filter((p) => p.mediaId !== item.mediaId));
    setScannedCount(Object.keys(getScannedMediaMap()).length);
  };

  /**
   * One-tap "⇄ ย้ายบัญชี":
   * Marks this slip as a self-transfer (excluded from totals), learns both masked account numbers
   * (or recipient rule) into Settings so future scans catch it automatically, and immediately sweeps
   * any other matching self-transfer slips out of the current pending queue!
   */
  const handleMarkSelfTransferAndLearn = async (item: PendingSlipItem) => {
    const curNames = settings?.account_names || [];
    const curNums = settings?.own_account_numbers || [];
    const learnedNums = new Set(curNums.map(normalizeAccountDigits).filter((d) => d.length >= 3));
    const fromD = normalizeAccountDigits(item.parsed.from_account || '');
    const toD = normalizeAccountDigits(item.parsed.to_account || '');
    if (fromD.length >= 3) learnedNums.add(fromD);
    if (toD.length >= 3) learnedNums.add(toD);

    const nextNums = Array.from(learnedNums);
    let updatedSettings = settings;
    if (nextNums.length > curNums.length) {
      updatedSettings = await api.updateSettings({ own_account_numbers: nextNums });
      onSettingsUpdated?.(updatedSettings);
    } else if (!toD && item.parsed.recipient.trim().length >= 3) {
      // Fallback: if no destination account mask digits exist (e.g. e-wallet/pocket), learn a transfer rule
      await api.createRule({
        pattern: item.parsed.recipient.trim(),
        category_id: 'self_transfer',
        type: 'transfer',
      });
    }

    const effectiveNames = updatedSettings?.account_names || curNames;
    const effectiveNums = updatedSettings?.own_account_numbers || nextNums;

    const remaining: PendingSlipItem[] = [];
    const newlySkipped: SkippedSlipItem[] = [];

    for (const p of pending) {
      const isTarget = p.mediaId === item.mediaId;
      const matchesLearned =
        !isTarget &&
        detectSelfTransfer({
          sender: p.parsed.sender,
          recipient: p.parsed.recipient,
          fromAccount: p.parsed.from_account,
          toAccount: p.parsed.to_account,
          memo: p.parsed.memo,
          rawText: p.parsed.raw_text,
          accountNames: effectiveNames,
          ownAccountNumbers: effectiveNums,
        }).isSelfTransfer;

      if (isTarget || matchesLearned) {
        markMediaScanned(p.mediaId, 'skipped_self_transfer');
        newlySkipped.push({
          mediaId: p.mediaId,
          albumName: p.albumName,
          displayName: p.title,
          previewUrl: p.previewUrl,
          reason:
            fromD && toD
              ? `ย้ายบัญชีตัวเอง (...${fromD} → ...${toD}) — ไม่นับยอด`
              : 'ย้ายเงินระหว่างบัญชีของฉัน (ไม่นับยอด)',
          isSelfTransfer: true,
          rawText: p.parsed.raw_text,
          parsed: { ...p.parsed, type: 'transfer', is_self_transfer: true, category_id: 'self_transfer' },
        });
      } else {
        remaining.push(p);
      }
    }

    setPending(remaining);
    setSkippedList((prev) => [...newlySkipped, ...prev]);
    setScannedCount(Object.keys(getScannedMediaMap()).length);
    setStats((prev) =>
      prev
        ? {
            ...prev,
            pendingReview: Math.max(0, prev.pendingReview - newlySkipped.length),
            skippedSelfTransfer: prev.skippedSelfTransfer + newlySkipped.length,
          }
        : prev
    );

    const learnedHint =
      fromD && toD ? ` (จำเลขท้าย ${fromD}, ${toD})` : toD ? ` (จำเลขท้าย ${toD})` : '';
    onNotify(
      newlySkipped.length > 1
        ? `ตัดสลิปย้ายบัญชีตัวเองออก ${newlySkipped.length} ใบ${learnedHint}`
        : `ทำเครื่องหมายย้ายบัญชีตัวเองแล้ว${learnedHint}`,
      'info'
    );
  };

  const handleSaveBatchPending = async (targetItems: PendingSlipItem[]) => {
    if (targetItems.length === 0) return;
    setSavingAll(true);
    let saved = 0;
    const savedIds = new Set<string>();
    try {
      for (const item of targetItems) {
        const amt = Number(item.amount);
        if (!Number.isFinite(amt) || amt <= 0) continue;
        const created = await api.createTransaction({
          type: item.type,
          amount: amt,
          title: item.title.trim() || 'รายการจากสลิป',
          category_id: item.category_id,
          transaction_date: item.parsed.transaction_date,
          transaction_time: item.parsed.transaction_time,
          bank: item.parsed.bank,
          sender: item.parsed.sender,
          recipient: item.parsed.recipient,
          reference_id: item.parsed.reference_id,
          memo: item.parsed.memo,
          slip_image_url: item.parsed.slip_image_url,
          source: item.parsed.engine === 'gemini' ? 'slip_ai' : 'slip_ocr',
          confidence: item.parsed.confidence,
          category_reason: item.parsed.reasoning,
        });
        markMediaScanned(item.mediaId, 'saved', created.id);
        savedIds.add(item.mediaId);
        saved += 1;
      }
      setPending((prev) => prev.filter((p) => !savedIds.has(p.mediaId)));
      setScannedCount(Object.keys(getScannedMediaMap()).length);
      onTransactionsChanged();
      onNotify(`บันทึกสลิป ${saved} รายการเรียบร้อย`, 'success');
    } finally {
      setSavingAll(false);
    }
  };

  const pendingMonthOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of pending) {
      const m = (item.parsed.transaction_date || '').slice(0, 7);
      const key = /^\d{4}-\d{2}$/.test(m) ? m : 'unknown';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([monthKey, count]) => ({ monthKey, count }));
  }, [pending]);

  const effectivePendingMonth =
    pendingMonthFilter === 'all' || pendingMonthOptions.some((m) => m.monthKey === pendingMonthFilter)
      ? pendingMonthFilter
      : 'all';

  const pendingByMonth = useMemo(() => {
    const filtered =
      effectivePendingMonth === 'all'
        ? pending
        : pending.filter((p) => (p.parsed.transaction_date || '').startsWith(effectivePendingMonth));

    const map = new Map<string, PendingSlipItem[]>();
    for (const item of filtered) {
      const m = (item.parsed.transaction_date || '').slice(0, 7);
      const key = /^\d{4}-\d{2}$/.test(m) ? m : 'unknown';
      const arr = map.get(key) || [];
      arr.push(item);
      map.set(key, arr);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([monthKey, items]) => {
        const sorted = [...items].sort(
          (a, b) =>
            b.parsed.transaction_date.localeCompare(a.parsed.transaction_date) ||
            b.parsed.transaction_time.localeCompare(a.parsed.transaction_time)
        );
        const subtotal = sorted.reduce((acc, it) => acc + (Number(it.amount) || 0), 0);
        return { monthKey, items: sorted, subtotal };
      });
  }, [pending, effectivePendingMonth]);

  const watchedCount = config.watchedBucketIds.length;

  return (
    <div className="space-y-4">
      {/* Scanner Header Card */}
      <section className="card-sheet p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <BankLogoStack />
            <div>
              <h1 className="text-[18px] font-bold tracking-[-0.02em] text-[#F2F1ED]">
                ดึงสลิปจากอัลบั้ม
              </h1>
              <p className="text-[12px] text-[#8F8C84]">
                {isAndroid
                  ? 'อ่าน Mini-QR + ภาษาไทยบนเครื่อง 100% ออฟไลน์'
                  : 'รองรับอัลบั้ม K PLUS, SCB, กรุงไทย, กรุงเทพ, ttb, PromptPay'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowOptions((v) => !v)}
              className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border transition ${
                showOptions
                  ? 'border-[#F2F1ED] bg-[#F2F1ED] text-[#111211]'
                  : 'border-white/10 bg-[#222422] text-[#9E9B93] hover:text-[#F2F1ED]'
              }`}
              aria-label="ตั้งค่าการสแกน"
              title="ตั้งค่าการสแกน"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
            <button
              onClick={runAlbumScan}
              disabled={scanning || watchedCount === 0}
              className="inline-flex h-11 flex-1 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-[#F2F1ED] px-5 text-[13.5px] font-bold text-[#111211] transition hover:bg-white active:scale-[0.99] disabled:bg-[#2A2C2A] disabled:text-[#6C6A64] sm:flex-initial"
            >
              {scanning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              <span>{scanning ? 'กำลังสแกน...' : `สแกนสลิปใหม่ (${watchedCount})`}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Sync Options */}
        {showOptions && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-white/[0.06] pt-4 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl bg-[#222422] px-3.5 py-2.5 text-[12.5px]">
              <input
                type="checkbox"
                checked={config.skipSelfTransfers !== false}
                onChange={(e) => updateConfig({ skipSelfTransfers: e.target.checked })}
                className="h-4 w-4 accent-[#4CC38A]"
              />
              <span className="font-medium text-[#F2F1ED]">ข้ามสลิปย้ายบัญชีตัวเองอัตโนมัติ</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl bg-[#222422] px-3.5 py-2.5 text-[12.5px]">
              <input
                type="checkbox"
                checked={config.autoScanOnOpen}
                onChange={(e) => updateConfig({ autoScanOnOpen: e.target.checked })}
                className="h-4 w-4 accent-[#4CC38A]"
              />
              <span className="font-medium text-[#F2F1ED]">สแกนอัตโนมัติเมื่อเปิดแอพ</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl bg-[#222422] px-3.5 py-2.5 text-[12.5px]">
              <input
                type="checkbox"
                checked={config.autoSaveHighConfidence}
                onChange={(e) => updateConfig({ autoSaveHighConfidence: e.target.checked })}
                className="h-4 w-4 accent-[#4CC38A]"
              />
              <span className="font-medium text-[#F2F1ED]">บันทึกอัตโนมัติ (มั่นใจสูง)</span>
            </label>

            <div className="flex items-center justify-between rounded-2xl bg-[#222422] px-3.5 py-2 text-[12.5px]">
              <span className="text-[#9E9B93]">ดึงรูปย้อนหลัง</span>
              <select
                value={config.lookbackDays}
                onChange={(e) => updateConfig({ lookbackDays: Number(e.target.value) })}
                className="rounded-xl bg-[#161716] px-2.5 py-1 text-[12px] font-semibold text-[#F2F1ED] outline-none"
              >
                <option value={0}>ทั้งหมดล่าสุด</option>
                <option value={7}>7 วัน</option>
                <option value={30}>30 วัน</option>
                <option value={90}>90 วัน</option>
              </select>
            </div>
          </div>
        )}
      </section>

      {/* Quiet Account-Name Tip for Self-Transfer Detection */}
      {settings && settings.account_names.length === 0 && onOpenSettings && (
        <div className="card-sheet flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#242624] text-[#9E9B93]">
              <UserCheck className="h-4 w-4" />
            </span>
            <p className="text-[12px] leading-snug text-[#9E9B93]">
              ใส่ชื่อบัญชีของคุณไว้ในตั้งค่า เพื่อให้ตัดสลิป<span className="font-semibold text-[#F2F1ED]">ย้ายเงินระหว่างบัญชีของฉัน</span>และแยกรายรับได้แม่นยำขึ้น
            </p>
          </div>
          <button
            onClick={onOpenSettings}
            className="shrink-0 rounded-xl bg-[#262826] px-3 py-1.5 text-[11.5px] font-semibold text-[#F2F1ED] transition hover:bg-[#323432]"
          >
            ตั้งชื่อบัญชี
          </button>
        </div>
      )}

      {/* Android Photo Permission Banner */}
      {isAndroid && permission !== 'granted' && (
        <div className="card-sheet flex flex-col justify-between gap-4 border-[#4CC38A]/25 bg-[#16261D] p-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#4CC38A] text-[#111211]">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[14px] font-semibold text-[#F2F1ED]">
                {permission === 'limited'
                  ? 'อนุญาตเข้าถึงรูปภาพแบบบางส่วนอยู่'
                  : 'อนุญาตให้ ช่วยจด อ่านอัลบั้มสลิป'}
              </p>
              <p className="mt-0.5 text-[12px] text-[#9EBFAD]">
                แนะนำเลือก “อนุญาตทั้งหมด” เพื่อให้เห็นอัลบั้ม K PLUS, SCB, กรุงไทย โดยอัตโนมัติ
              </p>
            </div>
          </div>
          <button
            onClick={handleRequestPermission}
            className="shrink-0 rounded-2xl bg-[#4CC38A] px-5 py-2.5 text-[13px] font-bold text-[#111211] transition hover:bg-[#5CD49B]"
          >
            อนุญาตเข้าถึงรูปภาพ
          </button>
        </div>
      )}

      {/* Desktop Testing Strip */}
      {!isAndroid && (
        <div className="card-sheet flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#242624] text-[#9E9B93]">
              <FolderOpen className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[13.5px] font-semibold text-[#F2F1ED]">ทดสอบสแกนอัลบั้มบนเบราว์เซอร์</p>
              <p className="text-[11.5px] text-[#8F8C84]">
                เลือกโฟลเดอร์รูปสลิปในเครื่อง หรือลองสลิปจำลอง 4 ธนาคาร
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <input
              ref={folderInputRef}
              type="file"
              webkitdirectory=""
              multiple
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                handleWebFolderSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              onClick={() => folderInputRef.current?.click()}
              className="rounded-xl border border-white/10 bg-[#242624] px-3.5 py-2 text-[12px] font-semibold text-[#F2F1ED] hover:bg-[#2E302E]"
            >
              เลือกโฟลเดอร์
            </button>
            <button
              onClick={handleSimulateBankAlbum}
              disabled={loadingAlbums}
              className="rounded-xl bg-[#F2F1ED] px-3.5 py-2 text-[12px] font-bold text-[#111211] hover:bg-white"
            >
              จำลอง 4 อัลบั้มธนาคาร
            </button>
          </div>
        </div>
      )}

      {/* Live Visual Scanning Progress */}
      {scanning && (
        <div className="card-sheet flex items-center gap-4 p-4">
          <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-xl bg-[#242624]">
            {scanProgress.currentPreview ? (
              <img src={scanProgress.currentPreview} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[#6C6A64]">
                <ImageIcon className="h-5 w-5" />
              </div>
            )}
            <div className="animate-scan-sweep absolute inset-x-0 top-0 h-1 bg-[#4CC38A] shadow-[0_0_8px_#4CC38A]" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[13.5px] font-semibold text-[#F2F1ED]">{scanProgress.label}</p>
              {scanProgress.total > 0 && (
                <span className="font-mono-num text-[12px] font-semibold text-[#4CC38A]">
                  {Math.round((scanProgress.current / scanProgress.total) * 100)}%
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11.5px] text-[#8F8C84]">
              กำลังถอดรหัส Mini-QR, ยอดเงิน และจำแนกหมวดหมู่...
            </p>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-[#4CC38A] transition-all duration-300"
                style={{
                  width:
                    scanProgress.total > 0
                      ? `${Math.max(8, Math.round((scanProgress.current / scanProgress.total) * 100))}%`
                      : '25%',
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Compact Scan Result Tiles */}
      {stats && !scanning && (
        <div
          className={`grid gap-2.5 ${
            stats.skippedSelfTransfer > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
          }`}
        >
          <div className="card-sheet p-3.5 text-center">
            <p className="text-[22px] font-bold text-[#4CC38A] tabular-nums">
              {stats.autoSaved + stats.pendingReview}
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-[#8F8C84]">พบสลิปใหม่</p>
          </div>
          {stats.skippedSelfTransfer > 0 && (
            <div className="card-sheet p-3.5 text-center">
              <p className="text-[22px] font-bold text-[#9E9B93] tabular-nums">
                {stats.skippedSelfTransfer}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-[#8F8C84]">ย้ายบัญชี (ไม่นับ)</p>
            </div>
          )}
          <div className="card-sheet p-3.5 text-center">
            <p className="text-[22px] font-bold text-[#F2F1ED] tabular-nums">
              {stats.alreadyScanned + stats.skippedDuplicate}
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-[#8F8C84]">ซ้ำ / เคยอ่าน</p>
          </div>
          <div className="card-sheet p-3.5 text-center">
            <p className="text-[22px] font-bold text-[#6C6A64] tabular-nums">{stats.skippedNotSlip}</p>
            <p className="mt-0.5 text-[11px] font-medium text-[#8F8C84]">ข้าม (ไม่ใช่สลิป)</p>
          </div>
        </div>
      )}

      {/* Pending Review Receipt Cards — Grouped By Month */}
      {pending.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 className="text-[15px] font-bold text-[#F2F1ED]">
              พบสลิปใหม่ ({pending.length} ใบ)
            </h2>
            <button
              onClick={() => handleSaveBatchPending(pending)}
              disabled={savingAll}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#4CC38A] px-4 py-2 text-[12.5px] font-bold text-[#111211] transition hover:bg-[#5CD49B] active:scale-[0.98] disabled:opacity-50"
            >
              {savingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              บันทึกทั้งหมด ({pending.length})
            </button>
          </div>

          {/* Month filter pills when scanned slips span 2+ months */}
          {pendingMonthOptions.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                onClick={() => setPendingMonthFilter('all')}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold transition ${
                  effectivePendingMonth === 'all'
                    ? 'bg-[#F2F1ED] text-[#111211]'
                    : 'bg-[#1A1B1A] text-[#9E9B93] ring-1 ring-white/[0.08]'
                }`}
              >
                ทุกเดือน ({pending.length})
              </button>
              {pendingMonthOptions.map((m) => (
                <button
                  key={m.monthKey}
                  onClick={() => setPendingMonthFilter(m.monthKey)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold tabular-nums transition ${
                    effectivePendingMonth === m.monthKey
                      ? 'bg-[#4CC38A] text-[#111211]'
                      : 'bg-[#1A1B1A] text-[#9E9B93] ring-1 ring-white/[0.08]'
                  }`}
                >
                  {m.monthKey === 'unknown' ? 'ไม่ระบุ' : formatThaiShortMonthYear(m.monthKey)} ({m.count})
                </button>
              ))}
            </div>
          )}

          <div className="space-y-5">
            {pendingByMonth.map((group) => (
              <div key={group.monthKey} className="space-y-3">
                {/* Month Group Banner */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-[#1D2320] px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-3.5 w-3.5 text-[#9E9B93]" />
                    <span className="text-[13.5px] font-bold text-[#F2F1ED]">
                      {group.monthKey === 'unknown'
                        ? 'ไม่ระบุเดือน'
                        : formatThaiMonthYear(group.monthKey)}
                    </span>
                    <span className="rounded-full bg-white/[0.08] px-2 py-0.5 font-mono-num text-[11px] text-[#9E9B93]">
                      {group.items.length} ใบ
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono-num text-[12px] font-semibold text-[#C5C2BA]">
                      รวม {formatTHB(group.subtotal)}
                    </span>
                    {pendingByMonth.length > 1 && (
                      <button
                        onClick={() => handleSaveBatchPending(group.items)}
                        disabled={savingAll}
                        className="rounded-full bg-[#2A332E] px-3 py-1 text-[11.5px] font-semibold text-[#6EE7B7] hover:bg-[#334039]"
                      >
                        บันทึกเดือนนี้
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  {group.items.map((item) => {
                    const catList = categories.filter((c) => c.type === item.type);
                    const cat = catMap.get(item.category_id);
                    return (
                      <div key={item.mediaId} className="card-sheet p-4">
                        <div className="flex gap-3.5">
                          {item.previewUrl ? (
                            <img
                              src={item.previewUrl}
                              alt={item.title}
                              onClick={() => setZoomImgUrl(item.previewUrl)}
                              className="h-24 w-[68px] shrink-0 cursor-zoom-in rounded-xl border border-white/10 object-cover"
                            />
                          ) : (
                            <div className="flex h-24 w-[68px] shrink-0 items-center justify-center rounded-xl bg-[#242624] text-[#6C6A64]">
                              <ImageIcon className="h-5 w-5" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <BankBadge bank={item.parsed.bank || item.albumName} size="sm" showFullLabel />
                                <span className="font-mono-num text-[11px] text-[#8F8C84]">
                                  {formatThaiDate(item.parsed.transaction_date)} {item.parsed.transaction_time}
                                </span>
                                {(item.parsed.from_account || item.parsed.to_account) && (
                                  <span className="rounded-md bg-[#222422] px-1.5 py-0.5 font-mono-num text-[10px] text-[#8F8C84]">
                                    {item.parsed.from_account ? `•${item.parsed.from_account}` : '?'} →{' '}
                                    {item.parsed.to_account ? `•${item.parsed.to_account}` : '?'}
                                  </span>
                                )}
                              </div>
                              <button
                                onClick={() => handleDismissPending(item)}
                                className="rounded-full p-1 text-[#6C6A64] hover:bg-[#262826] hover:text-[#F2F1ED]"
                                aria-label="ข้ามรูปนี้"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>

                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                              <input
                                type="text"
                                value={item.title}
                                onChange={(e) =>
                                  setPending((prev) =>
                                    prev.map((p) => (p.mediaId === item.mediaId ? { ...p, title: e.target.value } : p))
                                  )
                                }
                                className="min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-[#222422] px-3 py-1.5 text-[13.5px] font-semibold text-[#F2F1ED] outline-none focus:border-white/30"
                              />
                              <div className="relative flex w-full items-center sm:w-36">
                                <span className="pointer-events-none absolute left-3 text-[13px] font-semibold text-[#6C6A64]">
                                  ฿
                                </span>
                                <input
                                  type="number"
                                  step="0.01"
                                  placeholder="0.00"
                                  value={item.amount}
                                  onChange={(e) =>
                                    setPending((prev) =>
                                      prev.map((p) => (p.mediaId === item.mediaId ? { ...p, amount: e.target.value } : p))
                                    )
                                  }
                                  className={`w-full rounded-xl border border-white/[0.08] bg-[#222422] py-1.5 pl-7 pr-3 text-right text-[16px] font-bold tabular-nums outline-none focus:border-white/30 ${
                                    item.type === 'income'
                                      ? 'text-[#4CC38A]'
                                      : item.type === 'transfer'
                                        ? 'text-[#8F8C84]'
                                        : 'text-[#F2F1ED]'
                                  }`}
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <CategoryIcon icon={cat?.icon || 'tag'} color={cat?.color || '#9E9B93'} size="xs" />
                                <select
                                  value={item.type}
                                  onChange={(e) => {
                                    const nextType = e.target.value as TransactionType;
                                    const firstCat = categories.find((c) => c.type === nextType)?.id || item.category_id;
                                    setPending((prev) =>
                                      prev.map((p) =>
                                        p.mediaId === item.mediaId ? { ...p, type: nextType, category_id: firstCat } : p
                                      )
                                    );
                                  }}
                                  className="rounded-xl bg-[#242624] px-2.5 py-1.5 text-[12px] font-semibold text-[#F2F1ED] outline-none"
                                >
                                  <option value="expense">รายจ่าย</option>
                                  <option value="income">รายรับ</option>
                                  <option value="transfer">ย้ายบัญชี (ไม่นับยอด)</option>
                                </select>
                                <select
                                  value={item.category_id}
                                  onChange={(e) =>
                                    setPending((prev) =>
                                      prev.map((p) =>
                                        p.mediaId === item.mediaId ? { ...p, category_id: e.target.value } : p
                                      )
                                    )
                                  }
                                  className="rounded-xl bg-[#242624] px-2.5 py-1.5 text-[12px] font-medium text-[#F2F1ED] outline-none"
                                >
                                  {catList.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleMarkSelfTransferAndLearn(item)}
                                  title="ทำเครื่องหมายว่าย้ายบัญชีตัวเอง (ไม่นับยอดและจำบัญชีนี้ไว้)"
                                  className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#242624] px-3 py-1.5 text-[11.5px] font-semibold text-[#C5C2BA] transition hover:bg-[#303230] hover:text-[#F2F1ED]"
                                >
                                  <ArrowLeftRight className="h-3.5 w-3.5" />
                                  ย้ายบัญชี
                                </button>
                                <button
                                  onClick={() => handleConfirmPending(item)}
                                  className="inline-flex items-center gap-1 rounded-xl bg-[#F2F1ED] px-4 py-1.5 text-[12px] font-bold text-[#111211] transition hover:bg-white"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  บันทึก
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Skipped / Unreadable / Self-Transfer Inspector */}
      {skippedList.length > 0 && (
        <section className="card-sheet overflow-hidden">
          <button
            onClick={() => setShowSkipped((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-left text-[12.5px] font-semibold text-[#9E9B93]"
          >
            <span className="inline-flex items-center gap-2">
              {skippedList.every((s) => s.isSelfTransfer) ? (
                <ArrowLeftRight className="h-4 w-4 text-[#9E9B93]" />
              ) : (
                <AlertCircle className="h-4 w-4 text-[#E5B24C]" />
              )}
              รูปที่ข้ามไว้ ({skippedList.length} รูป)
            </span>
            {showSkipped ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showSkipped && (
            <div className="divide-y divide-white/[0.06] border-t border-white/[0.06] px-4 pb-3">
              {skippedList.map((s) => (
                <div key={s.mediaId} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    {s.previewUrl ? (
                      <img
                        src={s.previewUrl}
                        alt=""
                        onClick={() => setZoomImgUrl(s.previewUrl)}
                        className="h-12 w-9 shrink-0 cursor-zoom-in rounded-lg object-cover"
                      />
                    ) : (
                      <span className="flex h-12 w-9 shrink-0 items-center justify-center rounded-lg bg-[#242624] text-[#6C6A64]">
                        <ImageIcon className="h-4 w-4" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-semibold text-[#F2F1ED]">
                        {s.albumName} · {s.displayName}
                      </p>
                      <p className={`text-[11.5px] ${s.isSelfTransfer ? 'text-[#9E9B93]' : 'text-[#E5B24C]'}`}>
                        {s.reason}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => promoteSkippedToPending(s)}
                    className="shrink-0 rounded-xl bg-[#262826] px-3 py-1.5 text-[11.5px] font-semibold text-[#F2F1ED] hover:bg-[#323432]"
                  >
                    {s.isSelfTransfer ? 'ดู/จดเก็บ' : 'จดเอง'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Visual 2-Column Photo Album Cover Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div>
            <h2 className="text-[15px] font-bold text-[#F2F1ED]">เลือกอัลบั้มสลิปในเครื่อง</h2>
            <p className="text-[11.5px] text-[#8F8C84]">แตะที่ปกอัลบั้มเพื่อเลือกให้อ่านอัตโนมัติ</p>
          </div>
          {isAndroid && (
            <button
              onClick={refreshAndroidAlbums}
              className="rounded-full border border-white/10 bg-[#1A1B1A] px-3 py-1.5 text-[12px] font-semibold text-[#9E9B93] hover:text-[#F2F1ED]"
            >
              รีเฟรช
            </button>
          )}
        </div>

        {loadingAlbums ? (
          <div className="card-sheet py-12 text-center text-[13px] text-[#6C6A64]">
            กำลังโหลดอัลบั้มรูปในเครื่อง...
          </div>
        ) : albums.length === 0 ? (
          <div className="card-sheet px-6 py-12 text-center text-[13px] text-[#6C6A64]">
            {isAndroid
              ? 'ยังไม่พบอัลบั้มรูปภาพ กดปุ่ม “อนุญาตเข้าถึงรูปภาพ” ด้านบนเพื่อเริ่มใช้งาน'
              : 'แตะ “จำลอง 4 อัลบั้มธนาคาร” หรือ “เลือกโฟลเดอร์” ด้านบนเพื่อทดลอง'}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {albums.map((album) => {
              const checked = config.watchedBucketIds.includes(album.bucketId);
              return (
                <button
                  key={album.bucketId}
                  onClick={() => toggleWatchAlbum(album.bucketId)}
                  className={`group relative overflow-hidden rounded-[20px] bg-[#1A1B1A] text-left transition active:scale-[0.98] ${
                    checked ? 'ring-2 ring-[#4CC38A]' : 'ring-1 ring-white/[0.08]'
                  }`}
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#242624]">
                    {album.coverDataUrl ? (
                      <img
                        src={album.coverDataUrl}
                        alt={album.name}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#5C5952]">
                        <ImageIcon className="h-7 w-7" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

                    <div className="absolute left-2.5 top-2.5">
                      {album.isLikelySlipAlbum && (
                        <BankBadge bank={album.name} size="xs" showFullLabel />
                      )}
                    </div>

                    <span
                      className={`absolute right-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full transition ${
                        checked
                          ? 'bg-[#4CC38A] text-[#111211] shadow'
                          : 'border border-white/60 bg-black/40 text-transparent backdrop-blur-[2px]'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={3} />
                    </span>

                    <div className="absolute inset-x-2.5 bottom-2.5 flex items-end justify-between gap-2 text-[#F2F1ED]">
                      <span className="truncate text-[13px] font-bold drop-shadow-xs">
                        {album.name}
                      </span>
                      <span className="shrink-0 rounded-full bg-black/55 px-2 py-0.5 font-mono-num text-[10.5px] font-medium backdrop-blur-[2px]">
                        {album.count}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {scannedCount > 0 && (
          <div className="flex items-center justify-between px-1 pt-1 text-[11.5px] text-[#8F8C84]">
            <span>จดจำรูปที่เคยสแกนแล้ว {scannedCount} รูป</span>
            <button
              onClick={() => {
                clearScannedMediaHistory();
                setScannedCount(0);
                onNotify('ล้างประวัติสแกนแล้ว สามารถสแกนซ้ำได้', 'info');
              }}
              className="font-medium text-[#C5C2BA] underline underline-offset-2 hover:text-[#F2F1ED]"
            >
              รีเซ็ตประวัติ
            </button>
          </div>
        )}
      </section>

      {zoomImgUrl && (
        <div
          onClick={() => setZoomImgUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-5"
        >
          <button
            onClick={() => setZoomImgUrl(null)}
            aria-label="ปิดรูป"
            className="absolute right-5 top-5 rounded-full bg-white/15 p-2 text-white"
          >
            <X className="h-5 w-5" />
          </button>
          <img src={zoomImgUrl} alt="สลิป" className="max-h-[88vh] max-w-[92vw] rounded-2xl object-contain" />
        </div>
      )}
    </div>
  );
}
