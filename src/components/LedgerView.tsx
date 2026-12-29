import { useEffect, useMemo, useState } from 'react';
import { Download, Search, SlidersHorizontal, X } from 'lucide-react';
import type { Category, Transaction } from '../types';
import { api } from '../lib/api';
import {
  formatTHB,
  formatThaiDateGroup,
  formatThaiMonthYear,
  formatThaiShortMonthYear,
} from '../lib/format';
import { BACK_PRIORITY, useBackHandler } from '../lib/backNav';
import { CategoryIcon } from './CategoryIcon';
import { BankBadge } from './BankBadge';

interface LedgerViewProps {
  transactions: Transaction[];
  categories: Category[];
  loading: boolean;
  searchQuery: string;
  typeFilter: 'all' | 'income' | 'expense' | 'transfer';
  categoryFilter: string;
  onlyWithSlip: boolean;
  onSearchChange: (q: string) => void;
  onTypeFilterChange: (t: 'all' | 'income' | 'expense' | 'transfer') => void;
  onCategoryFilterChange: (catId: string) => void;
  onOnlyWithSlipChange: (v: boolean) => void;
  onSelectTransaction: (tx: Transaction) => void;
  onGoToScan: () => void;
}

export function LedgerView({
  transactions,
  categories,
  loading,
  searchQuery,
  typeFilter,
  categoryFilter,
  onlyWithSlip,
  onSearchChange,
  onTypeFilterChange,
  onCategoryFilterChange,
  onOnlyWithSlipChange,
  onSelectTransaction,
  onGoToScan,
}: LedgerViewProps) {
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [showFilters, setShowFilters] = useState(false);

  const hasSecondaryFilter =
    typeFilter !== 'all' || categoryFilter !== 'all' || onlyWithSlip;

  // Auto-open filter drawer if user navigated here with an active category filter (e.g. from Dashboard)
  useEffect(() => {
    if (categoryFilter !== 'all') {
      setShowFilters(true);
    }
  }, [categoryFilter]);

  useBackHandler(showFilters, () => setShowFilters(false), BACK_PRIORITY.PANEL);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const monthOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of transactions) {
      const m = (tx.transaction_date || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(m)) {
        counts.set(m, (counts.get(m) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([monthKey, count]) => ({ monthKey, count }));
  }, [transactions]);

  const effectiveMonth =
    selectedMonth === 'all' || monthOptions.some((m) => m.monthKey === selectedMonth)
      ? selectedMonth
      : 'all';

  const visibleTransactions = useMemo(() => {
    if (effectiveMonth === 'all') return transactions;
    return transactions.filter((tx) => tx.transaction_date.startsWith(effectiveMonth));
  }, [transactions, effectiveMonth]);

  const groupedByMonth = useMemo(() => {
    const monthMap = new Map<
      string,
      {
        monthKey: string;
        income: number;
        expense: number;
        transferCount: number;
        totalCount: number;
        days: Map<string, Transaction[]>;
      }
    >();

    for (const tx of visibleTransactions) {
      const mKey = /^\d{4}-\d{2}/.test(tx.transaction_date)
        ? tx.transaction_date.slice(0, 7)
        : 'unknown';
      let bucket = monthMap.get(mKey);
      if (!bucket) {
        bucket = {
          monthKey: mKey,
          income: 0,
          expense: 0,
          transferCount: 0,
          totalCount: 0,
          days: new Map(),
        };
        monthMap.set(mKey, bucket);
      }
      bucket.totalCount += 1;
      if (tx.type === 'income') bucket.income += tx.amount;
      else if (tx.type === 'expense') bucket.expense += tx.amount;
      else bucket.transferCount += 1;

      const dayList = bucket.days.get(tx.transaction_date) || [];
      dayList.push(tx);
      bucket.days.set(tx.transaction_date, dayList);
    }

    return Array.from(monthMap.values())
      .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
      .map((m) => ({
        ...m,
        net: m.income - m.expense,
        dayEntries: Array.from(m.days.entries()).sort((a, b) => b[0].localeCompare(a[0])),
      }));
  }, [visibleTransactions]);

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    let transferCount = 0;
    for (const tx of visibleTransactions) {
      if (tx.type === 'income') income += tx.amount;
      else if (tx.type === 'expense') expense += tx.amount;
      else transferCount += 1;
    }
    return { income, expense, net: income - expense, transferCount };
  }, [visibleTransactions]);

  const hasActiveFilters =
    searchQuery.trim() !== '' || hasSecondaryFilter || effectiveMonth !== 'all';

  return (
    <div className="space-y-4">
      {/* Compact Header + Search + Collapsible Filters */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div>
            <h1 className="hidden text-[18px] font-bold tracking-[-0.02em] text-[#F3F2EE] md:block">
              รายการทั้งหมด
            </h1>
            <p className="text-[12px] text-[#8E8C85] tabular-nums">
              {visibleTransactions.length} รายการ · รับ{' '}
              <span className="font-medium text-[#4CC38A]">+{formatTHB(totals.income)}</span> · จ่าย{' '}
              <span className="font-medium text-[#F3F2EE]">−{formatTHB(totals.expense)}</span>
              {totals.transferCount > 0 && (
                <span> · ย้ายบัญชี {totals.transferCount}</span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => api.exportCsv()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#151615] px-3 py-1.5 text-[11.5px] font-medium text-[#C5C2BA] transition hover:bg-[#1E201E] hover:text-[#F3F2EE]"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
        </div>

        {/* Single Clean Search Row + Filter Toggle */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#686660]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="ค้นหารายการ ร้านค้า ธนาคาร..."
              className="w-full rounded-2xl border border-white/[0.06] bg-[#151615] py-2.5 pl-10 pr-9 text-[13.5px] text-[#F3F2EE] outline-none transition placeholder:text-[#5D5B55] focus:border-white/20"
            />
            {searchQuery && (
              <button
                onClick={() => onSearchChange('')}
                aria-label="ล้างคำค้นหา"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#686660] hover:text-[#F3F2EE]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-label="ตัวกรอง"
            className={`relative flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-2xl border transition ${
              showFilters || hasSecondaryFilter
                ? 'border-white/20 bg-[#222422] text-[#F3F2EE]'
                : 'border-white/[0.06] bg-[#151615] text-[#8E8C85] hover:text-[#F3F2EE]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            {hasSecondaryFilter && (
              <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[#4CC38A]" />
            )}
          </button>
        </div>

        {/* Clean Horizontal Month Strip */}
        {monthOptions.length > 0 && (
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              onClick={() => setSelectedMonth('all')}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition ${
                effectiveMonth === 'all'
                  ? 'bg-[#F3F2EE] text-[#0D0E0D]'
                  : 'border border-white/[0.06] bg-[#151615] text-[#8E8C85] hover:text-[#F3F2EE]'
              }`}
            >
              ทุกเดือน ({transactions.length})
            </button>
            {monthOptions.map((m) => (
              <button
                key={m.monthKey}
                onClick={() => setSelectedMonth(m.monthKey)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-medium tabular-nums transition ${
                  effectiveMonth === m.monthKey
                    ? 'bg-[#F3F2EE] text-[#0D0E0D]'
                    : 'border border-white/[0.06] bg-[#151615] text-[#8E8C85] hover:text-[#F3F2EE]'
                }`}
              >
                {formatThaiShortMonthYear(m.monthKey)} ({m.count})
              </button>
            ))}
          </div>
        )}

        {/* Collapsible Secondary Filters */}
        {showFilters && (
          <div className="card-sheet flex flex-wrap items-center gap-2 p-3.5">
            <div className="inline-flex rounded-full bg-white/[0.04] p-0.5 text-[11.5px]">
              {(
                [
                  ['all', 'ทั้งหมด'],
                  ['expense', 'รายจ่าย'],
                  ['income', 'รายรับ'],
                  ['transfer', 'ย้ายบัญชี'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => onTypeFilterChange(id)}
                  className={`rounded-full px-2.5 py-1 font-medium transition ${
                    typeFilter === id
                      ? 'bg-[#F3F2EE] text-[#0D0E0D]'
                      : 'text-[#8E8C85] hover:text-[#F3F2EE]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => onCategoryFilterChange(e.target.value)}
              className="rounded-full border border-white/[0.08] bg-[#1C1E1C] px-3 py-1.5 text-[11.5px] font-medium text-[#E5E4DF] outline-none"
            >
              <option value="all">ทุกหมวดหมู่</option>
              <optgroup label="รายจ่าย">
                {categories
                  .filter((c) => c.type === 'expense')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="รายรับ">
                {categories
                  .filter((c) => c.type === 'income')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="ย้ายบัญชี (ไม่นับยอด)">
                {categories
                  .filter((c) => c.type === 'transfer')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </optgroup>
            </select>

            <button
              onClick={() => onOnlyWithSlipChange(!onlyWithSlip)}
              className={`rounded-full px-3 py-1.5 text-[11.5px] font-medium transition ${
                onlyWithSlip
                  ? 'bg-[#F3F2EE] text-[#0D0E0D]'
                  : 'border border-white/[0.08] bg-[#1C1E1C] text-[#8E8C85]'
              }`}
            >
              มีสลิปแนบ
            </button>

            {hasActiveFilters && (
              <button
                onClick={() => {
                  onSearchChange('');
                  onTypeFilterChange('all');
                  onCategoryFilterChange('all');
                  onOnlyWithSlipChange(false);
                  setSelectedMonth('all');
                }}
                className="ml-auto text-[11.5px] font-medium text-[#8E8C85] underline underline-offset-2 hover:text-[#F3F2EE]"
              >
                ล้างทั้งหมด
              </button>
            )}
          </div>
        )}
      </div>

      {/* Month-Separated Sections */}
      {loading ? (
        <div className="card-sheet py-14 text-center text-[12.5px] text-[#5D5B55]">
          กำลังโหลดรายการ...
        </div>
      ) : groupedByMonth.length === 0 ? (
        <div className="card-sheet py-14 text-center">
          <p className="text-[14px] font-medium text-[#F3F2EE]">ไม่พบรายการที่ตรงเงื่อนไข</p>
          <button
            onClick={onGoToScan}
            className="mt-3 rounded-full bg-[#F3F2EE] px-4 py-2 text-[12.5px] font-semibold text-[#0D0E0D]"
          >
            ไปสแกนสลิป
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByMonth.map((monthGroup) => (
            <section key={monthGroup.monthKey} className="space-y-2">
              {/* Minimal Typographic Month Heading */}
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                <div className="flex items-baseline gap-2">
                  <h2 className="text-[14.5px] font-semibold text-[#F3F2EE]">
                    {monthGroup.monthKey === 'unknown'
                      ? 'ไม่ระบุเดือน'
                      : formatThaiMonthYear(monthGroup.monthKey)}
                  </h2>
                  <span className="font-mono-num text-[11px] text-[#686660]">
                    {monthGroup.totalCount}
                  </span>
                </div>

                <div className="flex items-center gap-3 text-[11.5px] font-medium tabular-nums">
                  {monthGroup.income > 0 && (
                    <span className="text-[#4CC38A]">+{formatTHB(monthGroup.income)}</span>
                  )}
                  {monthGroup.expense > 0 && (
                    <span className="text-[#8E8C85]">−{formatTHB(monthGroup.expense)}</span>
                  )}
                  <span
                    className={`font-semibold ${
                      monthGroup.net >= 0 ? 'text-[#4CC38A]' : 'text-[#E87166]'
                    }`}
                  >
                    {formatTHB(monthGroup.net, { showSign: true })}
                  </span>
                </div>
              </div>

              {/* Unified Month Card with Clean Day Dividers */}
              <div className="card-sheet overflow-hidden divide-y divide-white/[0.06]">
                {monthGroup.dayEntries.map(([dateKey, items]) => {
                  const dayNet = items.reduce(
                    (acc, t) =>
                      acc + (t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0),
                    0
                  );
                  const hasCountedItems = items.some((t) => t.type !== 'transfer');
                  return (
                    <div key={dateKey}>
                      <div className="flex items-center justify-between bg-white/[0.02] px-4 py-2 text-[11.5px]">
                        <span className="font-medium text-[#8E8C85]">{formatThaiDateGroup(dateKey)}</span>
                        <span className="font-mono-num text-[#686660]">
                          {hasCountedItems ? formatTHB(dayNet, { showSign: true }) : 'ไม่นับยอด'}
                        </span>
                      </div>

                      <div className="divide-y divide-white/[0.04] px-2 py-0.5">
                        {items.map((tx) => {
                          const cat = catMap.get(tx.category_id);
                          return (
                            <button
                              key={tx.id}
                              onClick={() => onSelectTransaction(tx)}
                              className="flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-3 text-left transition hover:bg-white/[0.03]"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <CategoryIcon icon={cat?.icon || 'tag'} color={cat?.color || '#8E8C85'} size="sm" />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <p className="truncate text-[13.5px] font-medium text-[#F3F2EE]">{tx.title}</p>
                                    {tx.type === 'transfer' && (
                                      <span className="shrink-0 text-[10.5px] text-[#7D7B74]">(ไม่นับยอด)</span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#7D7B74]">
                                    <span>{cat?.name || tx.category_id}</span>
                                    {tx.transaction_time !== '00:00' && (
                                      <span className="font-mono-num">· {tx.transaction_time}</span>
                                    )}
                                    {tx.bank && <BankBadge bank={tx.bank} size="xs" />}
                                  </div>
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-2.5">
                                {tx.slip_image_url && (
                                  <img
                                    src={tx.slip_image_url}
                                    alt="สลิป"
                                    className="h-8 w-6 rounded-md ring-1 ring-white/10 object-cover"
                                  />
                                )}
                                <span
                                  className={`text-[14px] font-semibold tabular-nums ${
                                    tx.type === 'income'
                                      ? 'text-[#4CC38A]'
                                      : tx.type === 'transfer'
                                        ? 'text-[#7D7B74]'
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
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
