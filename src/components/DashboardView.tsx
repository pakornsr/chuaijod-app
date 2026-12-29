import { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Images,
  PenLine,
  ScanLine,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AppSettings, Category, DashboardSummary, Transaction } from '../types';
import { formatTHB, formatThaiDate, formatThaiMonthYear, shiftMonth } from '../lib/format';
import { CategoryIcon } from './CategoryIcon';
import { BankBadge } from './BankBadge';

interface DashboardViewProps {
  summary: DashboardSummary | null;
  loading: boolean;
  period: string;
  month: string;
  categories: Category[];
  settings: AppSettings | null;
  onPeriodChange: (period: string) => void;
  onMonthChange: (month: string) => void;
  onGoToAlbums: () => void;
  onGoToScan: (initialMode?: 'slip' | 'manual') => void;
  onGoToLedger: (categoryId?: string) => void;
  onSelectTransaction: (tx: Transaction) => void;
  onSeedDemo: () => Promise<void>;
}

const PERIOD_OPTIONS = [
  { id: 'week', label: '7 วัน' },
  { id: 'month', label: 'เดือนนี้' },
  { id: 'year', label: 'ปี' },
  { id: 'all', label: 'ทั้งหมด' },
];

export function DashboardView({
  summary,
  loading,
  period,
  month,
  categories,
  settings,
  onPeriodChange,
  onMonthChange,
  onGoToAlbums,
  onGoToScan,
  onGoToLedger,
  onSelectTransaction,
  onSeedDemo,
}: DashboardViewProps) {
  const [breakdownTab, setBreakdownTab] = useState<'expense' | 'income'>('expense');
  const [seeding, setSeeding] = useState(false);

  const catMap = new Map(categories.map((c) => [c.id, c]));

  const breakdownList =
    breakdownTab === 'expense'
      ? summary?.by_category_expense || []
      : summary?.by_category_income || [];
  const breakdownTotal =
    breakdownTab === 'expense' ? summary?.total_expense || 0 : summary?.total_income || 0;

  const isCompletelyEmpty =
    !loading &&
    summary &&
    summary.transaction_count === 0 &&
    period === 'month' &&
    summary.prev_income === 0 &&
    summary.prev_expense === 0;

  const budget = settings?.monthly_budget || null;
  const budgetPct =
    period === 'month' && budget && summary
      ? Math.min(100, Math.round((summary.total_expense / budget) * 100))
      : null;

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await onSeedDemo();
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Calm Minimalist Hero Balance Card */}
      <section className="card-sheet p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {period === 'month' ? (
            <div className="inline-flex items-center gap-0.5 text-[13px] font-medium text-[#F3F2EE]">
              <button
                onClick={() => onMonthChange(shiftMonth(month, -1))}
                className="-ml-1.5 rounded-full p-1.5 text-[#8E8C85] transition hover:bg-white/[0.06] hover:text-[#F3F2EE]"
                aria-label="เดือนก่อนหน้า"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[92px] text-center">{formatThaiMonthYear(month)}</span>
              <button
                onClick={() => onMonthChange(shiftMonth(month, 1))}
                className="rounded-full p-1.5 text-[#8E8C85] transition hover:bg-white/[0.06] hover:text-[#F3F2EE]"
                aria-label="เดือนถัดไป"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <span className="text-[13px] font-medium text-[#C5C2BA]">
              {PERIOD_OPTIONS.find((p) => p.id === period)?.label}
            </span>
          )}

          <div className="inline-flex rounded-full bg-white/[0.04] p-0.5 text-[11px]">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => onPeriodChange(opt.id)}
                className={`rounded-full px-2.5 py-1 font-medium transition ${
                  period === opt.id
                    ? 'bg-[#282A28] text-[#F3F2EE]'
                    : 'text-[#7D7B74] hover:text-[#F3F2EE]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Hero Net Balance */}
        <div className="mt-6">
          <div className="flex items-center gap-2 text-[12px] text-[#8E8C85]">
            <span>คงเหลือสุทธิ</span>
            {summary && summary.total_income > 0 && (
              <span
                className={`tabular-nums font-medium ${
                  summary.savings_rate >= 0 ? 'text-[#4CC38A]' : 'text-[#E87166]'
                }`}
              >
                · ออม {summary.savings_rate}%
              </span>
            )}
          </div>
          <p className="mt-1.5 text-[36px] font-bold leading-none tracking-[-0.03em] text-[#F3F2EE] tabular-nums sm:text-[42px]">
            {loading && !summary
              ? '—'
              : formatTHB(summary?.net_balance || 0, { showSign: true })}
          </p>
        </div>

        {/* Clean Hairline-Divided Income / Expense Row (No Nested Boxes) */}
        <div className="mt-6 grid grid-cols-2 border-t border-white/[0.06] pt-4">
          <div className="pr-4">
            <div className="flex items-center gap-1.5 text-[11.5px] text-[#8E8C85]">
              <ArrowDownLeft className="h-3.5 w-3.5 text-[#4CC38A]" strokeWidth={2.2} />
              <span>รายรับ</span>
            </div>
            <p className="mt-1.5 text-[19px] font-semibold tracking-[-0.02em] text-[#4CC38A] tabular-nums sm:text-[21px]">
              {loading && !summary ? '—' : formatTHB(summary?.total_income || 0)}
            </p>
          </div>

          <div className="border-l border-white/[0.06] pl-4">
            <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#8E8C85]">
              <span className="inline-flex items-center gap-1.5">
                <ArrowUpRight className="h-3.5 w-3.5 text-[#E87166]" strokeWidth={2.2} />
                รายจ่าย
              </span>
              {budgetPct != null && (
                <span className="font-mono-num text-[10.5px] text-[#7D7B74]">{budgetPct}%</span>
              )}
            </div>
            <p className="mt-1.5 text-[19px] font-semibold tracking-[-0.02em] text-[#F3F2EE] tabular-nums sm:text-[21px]">
              {loading && !summary ? '—' : formatTHB(summary?.total_expense || 0)}
            </p>
            {budgetPct != null && (
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className={`h-full rounded-full ${budgetPct >= 90 ? 'bg-[#E87166]' : 'bg-[#D9A74A]'}`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Clean Symmetric 3-Button Action Row */}
      <section className="grid grid-cols-3 gap-2.5">
        <button
          onClick={onGoToAlbums}
          className="flex flex-col items-center justify-center gap-2 rounded-[18px] bg-[#F3F2EE] px-3 py-3.5 text-[#0D0E0D] transition hover:bg-white active:scale-[0.98]"
        >
          <Images className="h-[18px] w-[18px]" strokeWidth={2} />
          <span className="text-[12.5px] font-semibold">ดึงอัลบั้ม</span>
        </button>

        <button
          onClick={() => onGoToScan('slip')}
          className="card-sheet flex flex-col items-center justify-center gap-2 px-3 py-3.5 text-[#F3F2EE] transition hover:bg-[#1B1D1B] active:scale-[0.98]"
        >
          <ScanLine className="h-[18px] w-[18px] text-[#C5C2BA]" strokeWidth={1.85} />
          <span className="text-[12.5px] font-medium">สแกนสลิป</span>
        </button>

        <button
          onClick={() => onGoToScan('manual')}
          className="card-sheet flex flex-col items-center justify-center gap-2 px-3 py-3.5 text-[#F3F2EE] transition hover:bg-[#1B1D1B] active:scale-[0.98]"
        >
          <PenLine className="h-[18px] w-[18px] text-[#C5C2BA]" strokeWidth={1.85} />
          <span className="text-[12.5px] font-medium">จดเอง</span>
        </button>
      </section>

      {/* Empty Welcome Card */}
      {isCompletelyEmpty && (
        <div className="card-sheet flex flex-col items-center justify-between gap-3.5 p-5 text-center sm:flex-row sm:text-left">
          <div>
            <h2 className="text-[14.5px] font-semibold text-[#F3F2EE]">พร้อมเริ่มจดสลิปแรกแล้ว</h2>
            <p className="mt-0.5 text-[12px] text-[#8E8C85]">
              แตะ “ดึงอัลบั้ม” เพื่อสแกนสลิปในเครื่อง หรือลองใส่ข้อมูลตัวอย่างเพื่อดูภาพรวม
            </p>
          </div>
          <button
            onClick={handleSeed}
            disabled={seeding}
            className="shrink-0 rounded-xl border border-white/10 bg-[#1F211F] px-3.5 py-2 text-[12px] font-medium text-[#F3F2EE] transition hover:bg-[#282A28] disabled:opacity-50"
          >
            {seeding ? 'กำลังโหลด...' : 'ใส่ข้อมูลตัวอย่าง'}
          </button>
        </div>
      )}

      {/* Charts Grid */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Clean Deduplicated Category Breakdown */}
        <div className="card-sheet p-5 lg:col-span-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[14.5px] font-semibold text-[#F3F2EE]">หมวดหมู่</h2>
            <div className="inline-flex rounded-full bg-white/[0.04] p-0.5 text-[11px]">
              <button
                onClick={() => setBreakdownTab('expense')}
                className={`rounded-full px-2.5 py-1 font-medium transition ${
                  breakdownTab === 'expense'
                    ? 'bg-[#282A28] text-[#F3F2EE]'
                    : 'text-[#7D7B74] hover:text-[#F3F2EE]'
                }`}
              >
                รายจ่าย
              </button>
              <button
                onClick={() => setBreakdownTab('income')}
                className={`rounded-full px-2.5 py-1 font-medium transition ${
                  breakdownTab === 'income'
                    ? 'bg-[#282A28] text-[#4CC38A]'
                    : 'text-[#7D7B74] hover:text-[#F3F2EE]'
                }`}
              >
                รายรับ
              </button>
            </div>
          </div>

          {breakdownList.length > 0 ? (
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <div className="relative mx-auto h-36 w-36 shrink-0 sm:mx-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={breakdownList}
                      dataKey="amount"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={47}
                      outerRadius={60}
                      paddingAngle={2.5}
                      cornerRadius={5}
                      stroke="none"
                      isAnimationActive={false}
                    >
                      {breakdownList.map((item) => (
                        <Cell key={item.category_id} fill={item.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.[0]) return null;
                        const d = payload[0].payload;
                        return (
                          <div className="rounded-xl border border-white/10 bg-[#1F211F] px-3 py-1.5 text-[11.5px] text-[#F3F2EE] shadow-xl">
                            <p className="font-semibold">{d.name}</p>
                            <p className="tabular-nums text-[#8E8C85]">
                              {formatTHB(d.amount)} ({d.percentage}%)
                            </p>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] text-[#7D7B74]">
                    {breakdownTab === 'expense' ? 'รวมจ่าย' : 'รวมรับ'}
                  </span>
                  <span className="mt-0.5 text-[13.5px] font-semibold text-[#F3F2EE] tabular-nums">
                    {formatTHB(breakdownTotal, { compact: breakdownTotal >= 100000 })}
                  </span>
                </div>
              </div>

              {/* Single Scannable Top-Category List */}
              <div className="min-w-0 flex-1 space-y-2.5">
                {breakdownList.slice(0, 5).map((item) => (
                  <button
                    key={item.category_id}
                    onClick={() => onGoToLedger(item.category_id)}
                    className="group flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition hover:bg-white/[0.04]"
                  >
                    <CategoryIcon icon={item.icon} color={item.color} size="xs" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[12.5px] font-medium text-[#E5E4DF]">
                          {item.name}
                        </span>
                        <span className="shrink-0 text-[12.5px] font-semibold text-[#F3F2EE] tabular-nums">
                          {formatTHB(item.amount)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(item.percentage, 3)}%`,
                              backgroundColor: item.color,
                            }}
                          />
                        </div>
                        <span className="w-8 text-right font-mono-num text-[10.5px] text-[#7D7B74]">
                          {item.percentage}%
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex h-44 items-center justify-center text-[12.5px] text-[#5D5B55]">
              ยังไม่มีรายการ{breakdownTab === 'expense' ? 'รายจ่าย' : 'รายรับ'}ในช่วงนี้
            </div>
          )}
        </div>

        {/* Clean Cashflow Bar Chart */}
        <div className="card-sheet p-5 lg:col-span-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[14.5px] font-semibold text-[#F3F2EE]">กระแสเงินสด</h2>
            <div className="flex items-center gap-3 text-[11px] text-[#8E8C85]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#4CC38A]" />
                รับ
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#E87166]" />
                จ่าย
              </span>
            </div>
          </div>

          <div className="h-52 w-full">
            {summary &&
            summary.daily_series.length > 0 &&
            (summary.total_income > 0 || summary.total_expense > 0) ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.daily_series}
                  margin={{ top: 6, right: 2, left: -20, bottom: 0 }}
                  barGap={2}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.04)" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10.5, fill: '#6C6A64' }}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10.5, fill: '#6C6A64' }}
                    tickFormatter={(v) =>
                      v === 0 ? '0' : v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`
                    }
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                    content={({ active, payload, label }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const inc = Number(payload.find((p) => p.dataKey === 'income')?.value || 0);
                      const exp = Number(payload.find((p) => p.dataKey === 'expense')?.value || 0);
                      return (
                        <div className="rounded-xl border border-white/10 bg-[#1F211F] px-3 py-2 text-[11.5px] text-[#F3F2EE] shadow-xl">
                          <p className="mb-1 text-[10.5px] text-[#8E8C85]">{label}</p>
                          <div className="space-y-0.5 tabular-nums">
                            {inc > 0 && (
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-[#4CC38A]">รับ</span>
                                <span className="font-semibold">{formatTHB(inc)}</span>
                              </div>
                            )}
                            {exp > 0 && (
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-[#E87166]">จ่าย</span>
                                <span className="font-semibold">{formatTHB(exp)}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="income" fill="#4CC38A" radius={[4, 4, 0, 0]} maxBarSize={14} isAnimationActive={false} />
                  <Bar dataKey="expense" fill="#E87166" radius={[4, 4, 0, 0]} maxBarSize={14} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-[12.5px] text-[#5D5B55]">
                ยังไม่มีความเคลื่อนไหวในช่วงนี้
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Clean Recent Activity List */}
      <section className="card-sheet overflow-hidden">
        <div className="flex items-center justify-between px-5 pb-2 pt-4">
          <div className="flex items-baseline gap-2">
            <h2 className="text-[14.5px] font-semibold text-[#F3F2EE]">รายการล่าสุด</h2>
            <span className="text-[11.5px] text-[#7D7B74] tabular-nums">
              {summary?.transaction_count || 0} รายการ
              {(summary?.self_transfer_count || 0) > 0 && (
                <span> · ย้ายบัญชี {summary?.self_transfer_count}</span>
              )}
            </span>
          </div>
          <button
            onClick={() => onGoToLedger()}
            className="inline-flex items-center gap-0.5 text-[12px] font-medium text-[#8E8C85] transition hover:text-[#F3F2EE]"
          >
            ทั้งหมด
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {summary && summary.recent_transactions.length > 0 ? (
          <div className="divide-y divide-white/[0.04] px-2 pb-2">
            {summary.recent_transactions.map((tx) => {
              const cat = catMap.get(tx.category_id);
              return (
                <button
                  key={tx.id}
                  onClick={() => onSelectTransaction(tx)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl px-3 py-3 text-left transition hover:bg-white/[0.03]"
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
                        <span>·</span>
                        <span>{formatThaiDate(tx.transaction_date)}</span>
                        {tx.bank && <BankBadge bank={tx.bank} size="xs" />}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    {tx.slip_image_url && (
                      <img
                        src={tx.slip_image_url}
                        alt="slip"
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
        ) : (
          <div className="px-5 py-10 text-center text-[12.5px] text-[#5D5B55]">
            ยังไม่มีรายการในช่วงเวลานี้
          </div>
        )}
      </section>
    </div>
  );
}
