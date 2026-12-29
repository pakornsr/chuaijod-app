import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  ChevronLeft,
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
import {
  hasActiveBackHandler,
  runTopBackHandler,
  subscribeBackStack,
  type BackResult,
} from './lib/backNav';
import { DashboardView } from './components/DashboardView';
import { ScanLogView } from './components/ScanLogView';
import { AlbumSyncView } from './components/AlbumSyncView';
import { LedgerView } from './components/LedgerView';
import { TransactionDetailModal } from './components/TransactionDetailModal';
import { SettingsModal } from './components/SettingsModal';

type NavTab = 'dashboard' | 'albums' | 'scan' | 'ledger';

const TAB_TITLES: Record<NavTab, string> = {
  dashboard: 'ช่วยจด',
  albums: 'อัลบั้มสลิป',
  scan: 'จดสลิป',
  ledger: 'รายการ',
};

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

  // Back navigation refs (always fresh for Android MainActivity & Web popstate)
  const activeTabRef = useRef<NavTab>('dashboard');
  const tabHistoryRef = useRef<NavTab[]>(['dashboard']);
  const lastBackPressRef = useRef<number>(0);
  const webGuardArmedRef = useRef<boolean>(false);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  const switchTab = useCallback((next: NavTab) => {
    if (next === 'dashboard') {
      tabHistoryRef.current = ['dashboard'];
    } else {
      const stack = tabHistoryRef.current;
      if (stack[stack.length - 1] !== next) {
        const deduped = stack.filter((t) => t !== next);
        if (deduped.length === 0 || deduped[0] !== 'dashboard') {
          deduped.unshift('dashboard');
        }
        deduped.push(next);
        tabHistoryRef.current = deduped.slice(-8);
      }
    }
    lastBackPressRef.current = 0;
    setActiveTab(next);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const notify = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now();
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 2600);
  }, []);

  /**
   * Unified Back-button handler used by:
   * 1) Android hardware Back / gesture Back (via MainActivity OnBackPressedCallback)
   * 2) In-app top-left Back button on sub-pages
   * 3) Web browser Back button (popstate)
   */
  const handleBackAction = useCallback((): BackResult => {
    // Priority 1: Fullscreen zoom overlays, modals, and open sub-panels
    if (runTopBackHandler()) {
      lastBackPressRef.current = 0;
      return 'handled';
    }

    // Priority 2: Pop tab navigation history back toward Dashboard
    const stack = tabHistoryRef.current;
    if (stack.length > 1) {
      stack.pop();
      const prevTab = stack[stack.length - 1] || 'dashboard';
      activeTabRef.current = prevTab;
      setActiveTab(prevTab);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      lastBackPressRef.current = 0;
      return 'handled';
    }

    if (activeTabRef.current !== 'dashboard') {
      tabHistoryRef.current = ['dashboard'];
      activeTabRef.current = 'dashboard';
      setActiveTab('dashboard');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      lastBackPressRef.current = 0;
      return 'handled';
    }

    // Priority 3: On Dashboard home — require double-back within 2.2s to exit
    const now = Date.now();
    if (now - lastBackPressRef.current < 2200) {
      lastBackPressRef.current = 0;
      return 'exit';
    }

    lastBackPressRef.current = now;
    notify('กดย้อนกลับอีกครั้งเพื่อออกจากแอพ', 'info');
    return 'confirm_exit';
  }, [notify]);

  // Register global Android bridge hook + Escape key handler
  useEffect(() => {
    window.__chuaijodHandleBack = handleBackAction;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && hasActiveBackHandler()) {
        e.preventDefault();
        runTopBackHandler();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      delete window.__chuaijodHandleBack;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleBackAction]);

  // Web browser Back support (disabled inside native Android WebView where OnBackPressedCallback handles it)
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;

    const ensureGuard = () => {
      const needsGuard = activeTabRef.current !== 'dashboard' || hasActiveBackHandler();
      if (needsGuard && !webGuardArmedRef.current) {
        window.history.pushState({ chuaijodGuard: true }, '');
        webGuardArmedRef.current = true;
      }
    };

    ensureGuard();
    const unsub = subscribeBackStack(ensureGuard);

    const onPopState = () => {
      if (!webGuardArmedRef.current) return;
      webGuardArmedRef.current = false;
      const res = handleBackAction();
      if (res === 'handled') {
        const stillNeedsGuard = activeTabRef.current !== 'dashboard' || hasActiveBackHandler();
        if (stillNeedsGuard) {
          window.history.pushState({ chuaijodGuard: true }, '');
          webGuardArmedRef.current = true;
        }
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      unsub();
      window.removeEventListener('popstate', onPopState);
    };
  }, [activeTab, handleBackAction]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      StatusBar.setBackgroundColor({ color: '#0D0E0D' }).catch(() => {});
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
    { id: 'albums', label: 'อัลบั้ม', icon: Images },
    { id: 'scan', label: 'จดสลิป', icon: ScanLine },
    { id: 'ledger', label: 'รายการ', icon: List },
  ];

  const isGeminiActive = Boolean(settings?.has_gemini_key && settings?.preferred_engine !== 'offline');

  return (
    <div className="flex min-h-screen bg-[#0D0E0D] text-[#F3F2EE]">
      {/* Desktop Minimal Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col justify-between border-r border-white/[0.05] bg-[#111211] px-3.5 py-6 md:flex">
        <div className="space-y-6">
          <button
            onClick={() => switchTab('dashboard')}
            className="flex items-center gap-2.5 px-2 text-left"
          >
            <img
              src="/app-icon.png"
              alt="ช่วยจด"
              className="h-8 w-8 rounded-xl object-cover ring-1 ring-white/10"
            />
            <div className="leading-tight">
              <span className="block text-[15px] font-bold tracking-[-0.02em] text-[#F3F2EE]">
                ช่วยจด
              </span>
              <span className="block text-[11px] text-[#7D7B74]">สมุดสลิปอัตโนมัติ</span>
            </div>
          </button>

          <button
            onClick={() => handleGoToScan('slip')}
            className="flex w-full items-center justify-between rounded-xl bg-[#F3F2EE] px-3.5 py-2.5 text-[13px] font-semibold text-[#0D0E0D] transition hover:bg-white"
          >
            <span className="inline-flex items-center gap-2">
              <Plus className="h-4 w-4" />
              สแกนสลิปใหม่
            </span>
            <span className="font-mono-num text-[10px] text-[#0D0E0D]/50">⌘V</span>
          </button>

          <nav className="space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => switchTab(item.id)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] transition ${
                    active
                      ? 'bg-white/[0.07] font-semibold text-[#F3F2EE]'
                      : 'text-[#8E8C85] hover:bg-white/[0.03] hover:text-[#F3F2EE]'
                  }`}
                >
                  <Icon className="h-[17px] w-[17px]" strokeWidth={active ? 2 : 1.65} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2.5 border-t border-white/[0.05] pt-4">
          {dashboard && (
            <div className="px-2.5 py-1">
              <p className="text-[11px] text-[#7D7B74]">คงเหลือสุทธิ</p>
              <p
                className={`mt-0.5 text-[15.5px] font-semibold tabular-nums ${
                  dashboard.net_balance < 0 ? 'text-[#E87166]' : 'text-[#F3F2EE]'
                }`}
              >
                {formatTHB(dashboard.net_balance, { showSign: true })}
              </p>
            </div>
          )}

          <button
            onClick={() => setSettingsOpen(true)}
            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[13px] font-medium text-[#8E8C85] transition hover:bg-white/[0.04] hover:text-[#F3F2EE]"
          >
            <span className="inline-flex items-center gap-2">
              <Settings className="h-4 w-4" />
              ตั้งค่า
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#7D7B74]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isGeminiActive ? 'bg-[#4CC38A]' : 'bg-[#D9A74A]'
                }`}
              />
              {isGeminiActive ? 'Gemini' : 'OCR'}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 md:pb-10">
        {/* Clean Minimal Mobile Header with Native Back Button on Sub-Pages */}
        <header className="safe-top sticky top-0 z-30 flex items-center justify-between bg-[#0D0E0D]/92 px-4 pb-2.5 backdrop-blur-md md:hidden">
          {activeTab === 'dashboard' ? (
            <div className="flex items-center gap-2.5">
              <img
                src="/app-icon.png"
                alt="ช่วยจด"
                className="h-7 w-7 rounded-[10px] object-cover ring-1 ring-white/10"
              />
              <span className="text-[16px] font-bold tracking-[-0.02em] text-[#F3F2EE]">ช่วยจด</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => handleBackAction()}
              aria-label="ย้อนกลับ"
              className="-ml-2 inline-flex h-9 items-center gap-1 rounded-full pl-1.5 pr-3 text-[#F3F2EE] transition active:bg-white/[0.08]"
            >
              <ChevronLeft className="h-5 w-5 text-[#C5C2BA]" strokeWidth={2.2} />
              <span className="text-[16px] font-semibold tracking-[-0.015em]">
                {TAB_TITLES[activeTab]}
              </span>
            </button>
          )}

          <button
            onClick={() => setSettingsOpen(true)}
            aria-label="ตั้งค่า"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#8E8C85] transition hover:bg-white/[0.06] hover:text-[#F3F2EE] active:bg-white/[0.08]"
          >
            <Settings className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </button>
        </header>

        <main className="mx-auto w-full max-w-[920px] flex-1 px-4 py-2 sm:px-7 sm:py-7">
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

      {/* Minimal Monochrome Bottom Navigation */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.06] bg-[#0D0E0D]/95 px-2 pt-1 backdrop-blur-md md:hidden">
        <div className="grid grid-cols-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => switchTab(item.id)}
                className={`relative flex flex-col items-center gap-1 py-2 text-[10.5px] transition ${
                  active ? 'font-semibold text-[#F3F2EE]' : 'font-medium text-[#686660]'
                }`}
              >
                {active && (
                  <span className="absolute top-0 h-[2px] w-5 rounded-full bg-[#F3F2EE]" />
                )}
                <Icon className="h-[19px] w-[19px]" strokeWidth={active ? 2.1 : 1.65} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global Drag Overlay */}
      {globalDragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#0D0E0D]/90 backdrop-blur-xs">
          <div className="card-sheet px-10 py-9 text-center">
            <Upload className="mx-auto h-7 w-7 text-[#F3F2EE]" />
            <p className="mt-3 text-[15px] font-semibold text-[#F3F2EE]">ปล่อยรูปสลิปเพื่ออ่านทันที</p>
            <p className="mt-1 text-[12px] text-[#8E8C85]">รองรับการวางหลายใบพร้อมกัน</p>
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

      {/* Centered Native-Style Floating Toast */}
      {toast && (
        <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 -translate-x-1/2 md:bottom-6">
          <div className="flex items-center gap-2 whitespace-nowrap rounded-full border border-white/10 bg-[#1F211F]/95 px-4 py-2.5 text-[12.5px] font-medium text-[#F3F2EE] shadow-xl backdrop-blur-md">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                toast.tone === 'success'
                  ? 'bg-[#4CC38A]'
                  : toast.tone === 'error'
                    ? 'bg-[#E87166]'
                    : 'bg-[#D9A74A]'
              }`}
            />
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
