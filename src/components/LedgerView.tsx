import { useMemo, useState } from 'react';
import { Calendar, Download, Search, X } from 'lucide-react';
import type { Category, Transaction } from '../types';
import { api } from '../lib/api';
import {
  formatTHB,
  formatThaiDateGroup,
  formatThaiMonthYear,
  formatThaiShortMonthYear,
} from '../lib/format';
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
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  // Distinct months present in the loaded transactions (newest first)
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

  // Group into Months -> Dates (each month has its own income/expense/net summary!)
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
    searchQuery.trim() !== '' ||
    typeFilter !== 'all' ||
    categoryFilter !== 'all' ||
    onlyWithSlip ||
    effectiveMonth !== 'all';

  return (
    <div className="space-y-4">
      {/* Search & Visual Filter Card */}
      <div className="card-sheet space-y-3.5 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-[18px] font-bold tracking-[-0.02em] text-[#F2F1ED]">สมุดรายการ</h1>
            <p className="text-[12px] text-[#8F8C84] tabular-nums">
              {visibleTransactions.length} รายการ · รับ{' '}
              <span className="font-semibold text-[#4CC38A]">+{formatTHB(totals.income)}</span> · จ่าย{' '}
              <span className="font-semibold text-[#F2F1ED]">−{formatTHB(totals.expense)}</span>
              {totals.transferCount > 0 && (
                <span> · ไม่นับย้ายบัญชี {totals.transferCount}</span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => api.exportCsv()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#242624] px-3.5 py-2 text-[12px] font-semibold text-[#F2F1ED] transition hover:bg-[#2F312F]"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
        </div>

        {/* Month Selector Strip */}
        {monthOptions.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              onClick={() => setSelectedMonth('all')}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold transition ${
                effectiveMonth === 'all'
                  ? 'bg-[#F2F1ED] text-[#111211]'
                  : 'bg-[#222422] text-[#9E9B93] hover:text-[#F2F1ED]'
              }`}
            >
              ทุกเดือน ({transactions.length})
            </button>
            {monthOptions.map((m) => (
              <button
                key={m.monthKey}
                onClick={() => setSelectedMonth(m.monthKey)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold tabular-nums transition ${
                  effectiveMonth === m.monthKey
                    ? 'bg-[#4CC38A] text-[#111211]'
                    : 'bg-[#222422] text-[#9E9B93] hover:text-[#F2F1ED]'
                }`}
              >
                {formatThaiShortMonthYear(m.monthKey)} ({m.count})
              </button>
            ))}
          </div>
        )}

        {/* Search Input */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6C6A64]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="ค้นหารายการ, ร้านค้า, ธนาคาร..."
            className="w-full rounded-2xl border border-white/[0.08] bg-[#222422] py-2.5 pl-10 pr-9 text-[13.5px] text-[#F2F1ED] outline-none transition placeholder:text-[#6C6A64] focus:border-white/30"
          />
          {searchQuery && (
            <button
              onClick={() => onSearchChange('')}
              aria-label="ล้างคำค้นหา"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6C6A64] hover:text-[#F2F1ED]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Filter Chips */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full bg-[#222422] p-0.5 text-[12px]">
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
                className={`rounded-full px-3 py-1 font-semibold transition ${
                  typeFilter === id ? 'bg-[#F2F1ED] text-[#111211]' : 'text-[#8F8C84] hover:text-[#F2F1ED]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => onCategoryFilterChange(e.target.value)}
            className="rounded-full bg-[#222422] px-3 py-1.5 text-[12px] font-semibold text-[#D4D2CB] outline-none"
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
            className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition ${
              onlyWithSlip ? 'bg-[#F2F1ED] text-[#111211]' : 'bg-[#222422] text-[#9E9B93]'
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
              className="text-[12px] font-medium text-[#8F8C84] underline underline-offset-2 hover:text-[#F2F1ED]"
            >
              ล้างตัวกรอง
            </button>
          )}
        </div>
      </div>

      {/* Month-Separated Sections -> Day Cards */}
      {loading ? (
        <div className="card-sheet py-14 text-center text-[13px] text-[#6C6A64]">
          กำลังโหลดรายการ...
        </div>
      ) : groupedByMonth.length === 0 ? (
        <div className="card-sheet py-14 text-center">
          <p className="text-[14.5px] font-semibold text-[#F2F1ED]">ไม่พบรายการที่ตรงเงื่อนไข</p>
          <button
            onClick={onGoToScan}
            className="mt-3 rounded-full bg-[#F2F1ED] px-4 py-2 text-[12.5px] font-bold text-[#111211]"
          >
            ไปสแกนสลิป
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByMonth.map((monthGroup) => (
            <section key={monthGroup.monthKey} className="space-y-3">
              {/* Month Summary Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-[#1D2320] px-4 py-3">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-[#9E9B93]" />
                  <h2 className="text-[14.5px] font-bold text-[#F2F1ED]">
                    {monthGroup.monthKey === 'unknown'
                      ? 'ไม่ระบุเดือน'
                      : formatThaiMonthYear(monthGroup.monthKey)}
                  </h2>
                  <span className="rounded-full bg-white/[0.08] px-2 py-0.5 font-mono-num text-[11px] text-[#9E9B93]">
                    {monthGroup.totalCount}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[12px] font-semibold tabular-nums">
                  {monthGroup.income > 0 && (
                    <span className="text-[#4CC38A]">+{formatTHB(monthGroup.income)}</span>
                  )}
                  {monthGroup.expense > 0 && (
                    <span className="text-[#E87166]">−{formatTHB(monthGroup.expense)}</span>
                  )}
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11.5px] ${
                      monthGroup.net >= 0
                        ? 'bg-[#163626] text-[#6EE7B7]'
                        : 'bg-[#3A1F1F] text-[#FCA5A5]'
                    }`}
                  >
                    สุทธิ {formatTHB(monthGroup.net, { showSign: true })}
                  </span>
                </div>
              </div>

              {/* Day Cards Inside This Month */}
              <div className="space-y-3">
                {monthGroup.dayEntries.map(([dateKey, items]) => {
                  const dayNet = items.reduce(
                    (acc, t) =>
                      acc + (t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0),
                    0
                  );
                  const hasCountedItems = items.some((t) => t.type !== 'transfer');
                  return (
                    <div key={dateKey} className="card-sheet overflow-hidden">
                      <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#151615] px-4 py-2.5 text-[12px]">
                        <span className="font-bold text-[#C5C2BA]">{formatThaiDateGroup(dateKey)}</span>
                        <span className="font-mono-num font-semibold text-[#8F8C84]">
                          {hasCountedItems ? formatTHB(dayNet, { showSign: true }) : 'ไม่นับยอด'}
                        </span>
                      </div>

                      <div className="divide-y divide-white/[0.05] px-2 py-1">
                        {items.map((tx) => {
                          const cat = catMap.get(tx.category_id);
                          return (
                            <button
                              key={tx.id}
                              onClick={() => onSelectTransaction(tx)}
                              className="flex w-full items-center justify-between gap-3 rounded-2xl px-2.5 py-3 text-left transition hover:bg-[#222422]"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <CategoryIcon icon={cat?.icon || 'tag'} color={cat?.color || '#9E9B93'} size="md" />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <p className="truncate text-[14px] font-semibold text-[#F2F1ED]">{tx.title}</p>
                                    {tx.type === 'transfer' && (
                                      <span className="shrink-0 rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-medium text-[#9E9B93]">
                                        ไม่นับยอด
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[#8F8C84]">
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
                                    className="h-9 w-7 rounded-lg border border-white/10 object-cover"
                                  />
                                )}
                                <span
                                  className={`text-[14.5px] font-bold tabular-nums ${
                                    tx.type === 'income'
                                      ? 'text-[#4CC38A]'
                                      : tx.type === 'transfer'
                                        ? 'text-[#8F8C84]'
                                        : 'text-[#F2F1ED]'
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
