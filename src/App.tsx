import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  Images,
  LayoutGrid,
  List,
  Plus,
  ScanLine,
  Settings,
  Upload,
} from 'lucide-react';
import type { AppSettings, Category, DashboardSummary, MerchantRule, Transaction } from './types';
import { api } from './lib/api';
import { getAlbumSyncConfig } from './lib/localStore';
import { isAndroidAlbumSupported } from './lib/albumBridge';
import { formatTHB, getCurrentBangkokMonth, getTodayBangkokISO } from './lib/format';
import { DashboardView } from './components/DashboardView';
import { ScanLogView } from './components/ScanLogView';
import { AlbumSyncView } from './components/AlbumSyncView';
import { LedgerView } from './components/LedgerView';
import { TransactionDetailModal } from './components/TransactionDetailModal';
import { SettingsModal } from './components/SettingsModal';

type NavTab = 'dashboard' | 'albums' | 'scan' | 'ledger';

interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [scanInitialMode, setScanInitialMode] = useState<'slip' | 'manual'>('slip');
  const [period, setPeriod] = useState<string>('month');
  const [month, setMonth] = useState<string>(() => getCurrentBangkokMonth());

  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [rules, setRules] = useState<MerchantRule[]>([]);
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [txLoading, setTxLoading] = useState(false);
  const [todayTxs, setTodayTxs] = useState<Transaction[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [onlyWithSlip, setOnlyWithSlip] = useState(false);

  const [incomingFiles, setIncomingFiles] = useState<File[]>([]);
  const [globalDragOver, setGlobalDragOver] = useState(false);
  const [albumAutoTrigger, setAlbumAutoTrigger] = useState(0);

  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const switchTab = useCallback((next: NavTab) => {
    setActiveTab(next);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const notify = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now();
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 3200);
  }, []);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      StatusBar.setBackgroundColor({ color: '#111211' }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (isAndroidAlbumSupported()) {
      const cfg = getAlbumSyncConfig();
      if (cfg.autoScanOnOpen && cfg.watchedBucketIds.length > 0) {
        setAlbumAutoTrigger((n) => n + 1);
      }
    }
  }, []);

  const loadMetadata = useCallback(async () => {
    const [s, c, r] = await Promise.all([api.getSettings(), api.getCategories(), api.getRules()]);
    setSettings(s);
    setCategories(c);
    setRules(r);
  }, []);

  const loadDashboard = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const data = await api.getDashboard(period, month);
      setDashboard(data);
    } finally {
      setDashboardLoading(false);
    }
  }, [period, month]);

  const loadTodayTransactions = useCallback(async () => {
    const today = getTodayBangkokISO();
    const list = await api.getTransactions({ start_date: today, end_date: today, limit: 100 });
    setTodayTxs(list);
  }, []);

  const loadLedger = useCallback(async () => {
    setTxLoading(true);
    try {
      const list = await api.getTransactions({
        q: searchQuery || undefined,
        type: typeFilter,
        category_id: categoryFilter,
        has_slip: onlyWithSlip || undefined,
        limit: 500,
      });
      setTransactions(list);
    } finally {
      setTxLoading(false);
    }
  }, [searchQuery, typeFilter, categoryFilter, onlyWithSlip]);

  const refreshAllData = useCallback(async () => {
    await Promise.all([loadDashboard(), loadTodayTransactions(), loadLedger()]);
  }, [loadDashboard, loadTodayTransactions, loadLedger]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    loadTodayTransactions();
  }, [loadTodayTransactions]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadLedger();
    }, 120);
    return () => clearTimeout(timer);
  }, [loadLedger]);

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        setIncomingFiles(files);
        setScanInitialMode('slip');
        switchTab('scan');
        notify(`วางสลิป ${files.length} รูป กำลังสแกน...`, 'info');
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [notify, switchTab]);

  useEffect(() => {
    let dragCounter = 0;
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        dragCounter += 1;
        setGlobalDragOver(true);
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
    };
    const onDragLeave = () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) setGlobalDragOver(false);
    };
    const onDrop = (e: DragEvent) => {
      dragCounter = 0;
      setGlobalDragOver(false);
      const files = Array.from(e.dataTransfer?.files || []).filter((f) => f.type.startsWith('image/'));
      if (files.length > 0) {
        e.preventDefault();
        setIncomingFiles(files);
        setScanInitialMode('slip');
        switchTab('scan');
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [switchTab]);

  const handleGoToLedger = (catId?: string) => {
    if (catId) {
      setCategoryFilter(catId);
      setTypeFilter('all');
    }
    switchTab('ledger');
  };

  const handleGoToScan = (mode: 'slip' | 'manual' = 'slip') => {
    setScanInitialMode(mode);
    switchTab('scan');
  };

  const handleSeedDemo = async () => {
    const res = await api.seedDemo();
    await refreshAllData();
    notify(`เพิ่มข้อมูลตัวอย่าง ${res.inserted} รายการแล้ว`, 'success');
  };

  const navItems: Array<{ id: NavTab; label: string; icon: typeof LayoutGrid }> = [
    { id: 'dashboard', label: 'ภาพรวม', icon: LayoutGrid },
    { id: 'albums', label: 'อัลบั้มสลิป', icon: Images },
    { id: 'scan', label: 'จดสลิป', icon: ScanLine },
    { id: 'ledger', label: 'รายการ', icon: List },
  ];

  const isGeminiActive = Boolean(settings?.has_gemini_key && settings?.preferred_engine !== 'offline');

  return (
    <div className="flex min-h-screen bg-[#111211] text-[#F2F1ED]">
      {/* Desktop Warm Obsidian Sidebar Rail */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col justify-between border-r border-white/[0.06] bg-[#151615] px-4 py-6 md:flex">
        <div className="space-y-6">
          <button
            onClick={() => switchTab('dashboard')}
            className="flex items-center gap-2.5 px-2 text-left"
          >
            <img
              src="/app-icon.png"
              alt="ช่วยจด"
              className="h-9 w-9 rounded-2xl object-cover ring-1 ring-white/10"
            />
            <div className="leading-tight">
              <span className="block text-[15.5px] font-bold tracking-[-0.02em] text-[#F2F1ED]">
                ช่วยจด
              </span>
              <span className="block text-[11px] text-[#8F8C84]">สมุดสลิปอัตโนมัติ</span>
            </div>
          </button>

          <button
            onClick={() => handleGoToScan('slip')}
            className="flex w-full items-center justify-between rounded-2xl bg-[#F2F1ED] px-4 py-3 text-[13px] font-bold text-[#111211] transition hover:bg-white"
          >
            <span className="inline-flex items-center gap-2">
              <Plus className="h-4 w-4" />
              สแกนสลิปใหม่
            </span>
            <span className="font-mono-num text-[10.5px] text-[#111211]/55">⌘V</span>
          </button>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => switchTab(item.id)}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[13.5px] transition ${
                    active
                      ? 'bg-[#222422] font-semibold text-[#F2F1ED]'
                      : 'text-[#8F8C84] hover:bg-[#1C1E1C] hover:text-[#F2F1ED]'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.1 : 1.75} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-white/[0.06] pt-4">
          {dashboard && (
            <div className="rounded-2xl border border-white/[0.05] bg-[#1C1E1C] px-3.5 py-3">
              <p className="text-[11px] font-medium text-[#8F8C84]">คงเหลือสุทธิ</p>
              <p
                className={`mt-0.5 text-[16px] font-bold tabular-nums ${
                  dashboard.net_balance < 0 ? 'text-[#E87166]' : 'text-[#F2F1ED]'
                }`}
              >
                {formatTHB(dashboard.net_balance, { showSign: true })}
              </p>
            </div>
          )}

          <button
            onClick={() => setSettingsOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl px-3 py-2 text-[13px] font-medium text-[#9E9B93] transition hover:bg-[#1C1E1C] hover:text-[#F2F1ED]"
          >
            <span className="inline-flex items-center gap-2">
              <Settings className="h-4 w-4" />
              ตั้งค่า
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#222422] px-2 py-0.5 text-[10.5px] font-semibold text-[#C5C2BA]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isGeminiActive ? 'bg-[#4CC38A]' : 'bg-[#E5B24C]'
                }`}
              />
              {isGeminiActive ? 'Gemini' : 'OCR'}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 md:pb-10">
        {/* Clean Mobile App Header */}
        <header className="safe-top sticky top-0 z-30 flex items-center justify-between bg-[#111211]/92 px-4 pb-3 backdrop-blur-md md:hidden">
          <button
            onClick={() => switchTab('dashboard')}
            className="flex items-center gap-2.5 text-left"
          >
            <img
              src="/app-icon.png"
              alt="ช่วยจด"
              className="h-8 w-8 rounded-xl object-cover ring-1 ring-white/10"
            />
            <span className="text-[16.5px] font-bold tracking-[-0.02em] text-[#F2F1ED]">ช่วยจด</span>
          </button>

          <button
            onClick={() => setSettingsOpen(true)}
            aria-label="ตั้งค่า"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1C1E1C] text-[#C5C2BA] ring-1 ring-white/[0.08]"
          >
            <Settings className="h-4 w-4" />
          </button>
        </header>

        <main className="mx-auto w-full max-w-[980px] flex-1 px-4 py-2 sm:px-7 sm:py-7">
          {activeTab === 'dashboard' && (
            <DashboardView
              summary={dashboard}
              loading={dashboardLoading}
              period={period}
              month={month}
              categories={categories}
              settings={settings}
              onPeriodChange={setPeriod}
              onMonthChange={setMonth}
              onGoToAlbums={() => switchTab('albums')}
              onGoToScan={handleGoToScan}
              onGoToLedger={handleGoToLedger}
              onSelectTransaction={setSelectedTx}
              onSeedDemo={handleSeedDemo}
            />
          )}

          {activeTab === 'albums' && (
            <AlbumSyncView
              categories={categories}
              settings={settings}
              onTransactionsChanged={() => refreshAllData()}
              onSettingsUpdated={(s) => setSettings(s)}
              onOpenSettings={() => setSettingsOpen(true)}
              onNotify={notify}
              autoTriggerToken={albumAutoTrigger}
            />
          )}

          {activeTab === 'scan' && (
            <ScanLogView
              categories={categories}
              settings={settings}
              todayTransactions={todayTxs}
              incomingFiles={incomingFiles}
              initialMode={scanInitialMode}
              onConsumedIncomingFiles={() => setIncomingFiles([])}
              onTransactionSaved={() => {
                refreshAllData();
                loadMetadata();
              }}
              onSelectTransaction={setSelectedTx}
              onOpenSettings={() => setSettingsOpen(true)}
              onNotify={notify}
            />
          )}

          {activeTab === 'ledger' && (
            <LedgerView
              transactions={transactions}
              categories={categories}
              loading={txLoading}
              searchQuery={searchQuery}
              typeFilter={typeFilter}
              categoryFilter={categoryFilter}
              onlyWithSlip={onlyWithSlip}
              onSearchChange={setSearchQuery}
              onTypeFilterChange={setTypeFilter}
              onCategoryFilterChange={setCategoryFilter}
              onOnlyWithSlipChange={setOnlyWithSlip}
              onSelectTransaction={setSelectedTx}
              onGoToScan={() => handleGoToScan('slip')}
            />
          )}
        </main>
      </div>

      {/* Tactile Mobile Bottom Navigation Bar */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.07] bg-[#161716]/95 px-2 pt-1.5 backdrop-blur-md md:hidden">
        <div className="grid grid-cols-4 gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => switchTab(item.id)}
                className={`flex flex-col items-center gap-1 rounded-2xl py-2 text-[11px] transition ${
                  active
                    ? 'font-bold text-[#F2F1ED]'
                    : 'font-medium text-[#7C7972]'
                }`}
              >
                <span
                  className={`flex h-7 w-12 items-center justify-center rounded-full transition ${
                    active ? 'bg-[#F2F1ED] text-[#111211]' : 'bg-transparent'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.2 : 1.8} />
                </span>
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global Drag Overlay */}
      {globalDragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#111211]/90 backdrop-blur-xs">
          <div className="card-sheet px-10 py-9 text-center">
            <Upload className="mx-auto h-7 w-7 text-[#F2F1ED]" />
            <p className="mt-3 text-[15px] font-bold text-[#F2F1ED]">ปล่อยรูปสลิปเพื่ออ่านทันที</p>
            <p className="mt-1 text-[12px] text-[#8F8C84]">รองรับการวางหลายใบพร้อมกัน</p>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      <TransactionDetailModal
        transaction={selectedTx}
        categories={categories}
        onClose={() => setSelectedTx(null)}
        onUpdated={() => {
          refreshAllData();
          loadMetadata();
        }}
        onDeleted={() => refreshAllData()}
        onNotify={notify}
      />

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        categories={categories}
        rules={rules}
        onClose={() => setSettingsOpen(false)}
        onSettingsUpdated={(s) => setSettings(s)}
        onCategoriesChanged={() => loadMetadata()}
        onRulesChanged={() => loadMetadata()}
        onDataChanged={() => refreshAllData()}
        onNotify={notify}
      />

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-24 right-4 z-50 md:bottom-6 md:right-6">
          <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-[#252725] px-4 py-3 text-[12.5px] font-semibold text-[#F2F1ED] shadow-2xl">
            <span
              className={`h-2 w-2 rounded-full ${
                toast.tone === 'success'
                  ? 'bg-[#4CC38A]'
                  : toast.tone === 'error'
                    ? 'bg-[#E87166]'
                    : 'bg-[#E5B24C]'
              }`}
            />
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
