import { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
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
import { BankBadge, BankLogoStack } from './BankBadge';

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
  { id: 'year', label: 'รายปี' },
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
      {/* Brushed Dark Olive-Graphite Hero Balance Card (Calm, No Neon) */}
      <section className="overflow-hidden rounded-[26px] border border-white/[0.085] bg-[#1D2320] p-5 text-[#F2F1ED] shadow-[0_10px_30px_rgba(0,0,0,0.45)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {period === 'month' ? (
            <div className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] px-2 py-1 text-[12.5px] font-medium text-[#F2F1ED]">
              <button
                onClick={() => onMonthChange(shiftMonth(month, -1))}
                className="rounded-full p-1 text-[#9E9B93] transition hover:bg-white/10 hover:text-white"
                aria-label="เดือนก่อนหน้า"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[96px] text-center">{formatThaiMonthYear(month)}</span>
              <button
                onClick={() => onMonthChange(shiftMonth(month, 1))}
                className="rounded-full p-1 text-[#9E9B93] transition hover:bg-white/10 hover:text-white"
                aria-label="เดือนถัดไป"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <span className="rounded-full bg-white/[0.07] px-3 py-1.5 text-[12px] font-medium text-[#F2F1ED]">
              {PERIOD_OPTIONS.find((p) => p.id === period)?.label}
            </span>
          )}

          <div className="inline-flex rounded-full bg-black/30 p-0.5 text-[11.5px]">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => onPeriodChange(opt.id)}
                className={`rounded-full px-2.5 py-1 font-semibold transition ${
                  period === opt.id
                    ? 'bg-[#F2F1ED] text-[#111211]'
                    : 'text-[#9E9B93] hover:text-[#F2F1ED]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Hero Net Balance */}
        <div className="mt-6">
          <div className="flex items-center gap-2.5">
            <span className="text-[12.5px] text-[#9E9B93]">ยอดคงเหลือสุทธิ</span>
            {summary && summary.total_income > 0 && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                  summary.savings_rate >= 0
                    ? 'bg-[#1D3B2B] text-[#6EE7B7]'
                    : 'bg-[#3D2020] text-[#FCA5A5]'
                }`}
              >
                ออมได้ {summary.savings_rate}%
              </span>
            )}
          </div>
          <p className="mt-1.5 text-[38px] font-bold leading-none tracking-[-0.03em] text-[#F2F1ED] tabular-nums sm:text-[44px]">
            {loading && !summary
              ? '—'
              : formatTHB(summary?.net_balance || 0, { showSign: true })}
          </p>
        </div>

        {/* Split Income / Expense Tiles */}
        <div className="mt-6 grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl border border-white/[0.05] bg-black/25 p-3.5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#163626] text-[#4CC38A]">
                <ArrowDownLeft className="h-3.5 w-3.5" strokeWidth={2.5} />
              </span>
              <span className="text-[12px] text-[#9E9B93]">รายรับ</span>
            </div>
            <p className="mt-2 text-[20px] font-bold tracking-[-0.02em] text-[#4CC38A] tabular-nums sm:text-[22px]">
              {loading && !summary ? '—' : formatTHB(summary?.total_income || 0)}
            </p>
          </div>

          <div className="rounded-2xl border border-white/[0.05] bg-black/25 p-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#3A1F1F] text-[#E87166]">
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.5} />
                </span>
                <span className="text-[12px] text-[#9E9B93]">รายจ่าย</span>
              </div>
              {budgetPct != null && (
                <span className="font-mono-num text-[10.5px] text-[#9E9B93]">{budgetPct}%</span>
              )}
            </div>
            <p className="mt-2 text-[20px] font-bold tracking-[-0.02em] text-[#F2F1ED] tabular-nums sm:text-[22px]">
              {loading && !summary ? '—' : formatTHB(summary?.total_expense || 0)}
            </p>
            {budgetPct != null && (
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full ${budgetPct >= 90 ? 'bg-[#E87166]' : 'bg-[#D9A74A]'}`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Tactile Quick-Action Strip */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-12">
        <button
          onClick={onGoToAlbums}
          className="card-sheet group col-span-2 flex items-center justify-between gap-3 p-4 text-left transition hover:bg-[#202220] active:scale-[0.99] sm:col-span-6"
        >
          <div className="flex items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F2F1ED] text-[#111211]">
              <Images className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[14px] font-semibold text-[#F2F1ED]">ดึงสลิปจากอัลบั้ม</p>
              <p className="mt-0.5 text-[11.5px] text-[#8F8C84]">อ่านสลิปธนาคารให้อัตโนมัติ</p>
            </div>
          </div>
          <BankLogoStack />
        </button>

        <button
          onClick={() => onGoToScan('slip')}
          className="card-sheet flex items-center gap-3 p-4 text-left transition hover:bg-[#202220] active:scale-[0.99] sm:col-span-3"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#163626] text-[#4CC38A]">
            <ScanLine className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13.5px] font-semibold text-[#F2F1ED]">สแกนสลิป</p>
            <p className="truncate text-[11px] text-[#8F8C84]">เลือกรูปเดี่ยว</p>
          </div>
        </button>

        <button
          onClick={() => onGoToScan('manual')}
          className="card-sheet flex items-center gap-3 p-4 text-left transition hover:bg-[#202220] active:scale-[0.99] sm:col-span-3"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#2E2514] text-[#E5B24C]">
            <PenLine className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13.5px] font-semibold text-[#F2F1ED]">จดเงินสด</p>
            <p className="truncate text-[11px] text-[#8F8C84]">กรอกไวใน 3 วิ</p>
          </div>
        </button>
      </section>

      {/* Empty Welcome Card */}
      {isCompletelyEmpty && (
        <div className="card-sheet flex flex-col items-center justify-between gap-4 p-6 text-center sm:flex-row sm:text-left">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F2F1ED]">พร้อมเริ่มจดสลิปแรกของคุณแล้ว</h2>
            <p className="mt-0.5 text-[12.5px] text-[#8F8C84]">
              แตะ “ดึงสลิปจากอัลบั้ม” เพื่อสแกนสลิปธนาคารในเครื่อง หรือลองใส่ข้อมูลตัวอย่างเพื่อดูกราฟ
            </p>
          </div>
          <button
            onClick={handleSeed}
            disabled={seeding}
            className="shrink-0 rounded-xl border border-white/10 bg-[#242624] px-4 py-2 text-[12.5px] font-semibold text-[#F2F1ED] transition hover:bg-[#2E302E] disabled:opacity-50"
          >
            {seeding ? 'กำลังโหลด...' : 'ลองใส่ข้อมูลตัวอย่าง'}
          </button>
        </div>
      )}

      {/* Visual Charts Grid */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Category Ring + Visual Category Rows */}
        <div className="card-sheet p-5 lg:col-span-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[#F2F1ED]">สัดส่วนตามหมวดหมู่</h2>
            <div className="inline-flex rounded-full bg-[#242624] p-0.5 text-[11.5px]">
              <button
                onClick={() => setBreakdownTab('expense')}
                className={`rounded-full px-3 py-1 font-semibold transition ${
                  breakdownTab === 'expense'
                    ? 'bg-[#F2F1ED] text-[#111211]'
                    : 'text-[#8F8C84] hover:text-[#F2F1ED]'
                }`}
              >
                รายจ่าย
              </button>
              <button
                onClick={() => setBreakdownTab('income')}
                className={`rounded-full px-3 py-1 font-semibold transition ${
                  breakdownTab === 'income'
                    ? 'bg-[#4CC38A] text-[#111211]'
                    : 'text-[#8F8C84] hover:text-[#F2F1ED]'
                }`}
              >
                รายรับ
              </button>
            </div>
          </div>

          {breakdownList.length > 0 ? (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-4 sm:flex-row">
                <div className="relative h-36 w-36 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={breakdownList}
                        dataKey="amount"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={64}
                        paddingAngle={3}
                        cornerRadius={6}
                        stroke="none"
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
                            <div className="rounded-xl border border-white/10 bg-[#252725] px-3 py-1.5 text-[11.5px] text-[#F2F1ED] shadow-xl">
                              <p className="font-semibold">{d.name}</p>
                              <p className="tabular-nums text-[#9E9B93]">
                                {formatTHB(d.amount)} ({d.percentage}%)
                              </p>
                            </div>
                          );
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[10px] text-[#8F8C84]">
                      {breakdownTab === 'expense' ? 'ใช้ไป' : 'รับรวม'}
                    </span>
                    <span className="text-[14px] font-bold text-[#F2F1ED] tabular-nums">
                      {formatTHB(breakdownTotal, { compact: breakdownTotal >= 100000 })}
                    </span>
                  </div>
                </div>

                {/* Top 4 visual tiles */}
                <div className="grid w-full grid-cols-2 gap-2">
                  {breakdownList.slice(0, 4).map((item) => (
                    <button
                      key={item.category_id}
                      onClick={() => onGoToLedger(item.category_id)}
                      className="flex items-center gap-2 rounded-2xl bg-[#222422] p-2.5 text-left transition hover:bg-[#2A2C2A]"
                    >
                      <CategoryIcon icon={item.icon} color={item.color} size="xs" />
                      <div className="min-w-0">
                        <p className="truncate text-[11.5px] font-semibold text-[#F2F1ED]">
                          {item.name}
                        </p>
                        <p className="text-[11px] font-medium text-[#8F8C84] tabular-nums">
                          {item.percentage}%
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Detailed Category Progress Bars */}
              <div className="space-y-2.5 pt-1">
                {breakdownList.slice(0, 6).map((item) => (
                  <button
                    key={item.category_id}
                    onClick={() => onGoToLedger(item.category_id)}
                    className="group flex w-full items-center gap-3 rounded-2xl p-1.5 text-left transition hover:bg-[#222422]"
                  >
                    <CategoryIcon icon={item.icon} color={item.color} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-[#F2F1ED]">
                          {item.name}
                        </span>
                        <span className="shrink-0 text-[13px] font-bold text-[#F2F1ED] tabular-nums">
                          {formatTHB(item.amount)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.max(item.percentage, 4)}%`,
                              backgroundColor: item.color,
                            }}
                          />
                        </div>
                        <span className="w-9 text-right text-[11px] text-[#8F8C84] tabular-nums">
                          {item.percentage}%
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex h-52 items-center justify-center text-[13px] text-[#6C6A64]">
              ยังไม่มีรายการ{breakdownTab === 'expense' ? 'รายจ่าย' : 'รายรับ'}ในช่วงนี้
            </div>
          )}
        </div>

        {/* Cashflow Bar Chart */}
        <div className="card-sheet p-5 lg:col-span-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F2F1ED]">กระแสเงินสด</h2>
              <p className="text-[11.5px] text-[#8F8C84]">เปรียบเทียบรายรับและรายจ่าย</p>
            </div>
            <div className="flex items-center gap-3 text-[11.5px] font-medium text-[#9E9B93]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#4CC38A]" />
                รับ
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#E87166]" />
                จ่าย
              </span>
            </div>
          </div>

          <div className="h-64 w-full">
            {summary &&
            summary.daily_series.length > 0 &&
            (summary.total_income > 0 || summary.total_expense > 0) ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.daily_series}
                  margin={{ top: 8, right: 4, left: -18, bottom: 0 }}
                  barGap={2}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.06)" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#7C7972' }}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#7C7972' }}
                    tickFormatter={(v) =>
                      v === 0 ? '0' : v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`
                    }
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={({ active, payload, label }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const inc = Number(payload.find((p) => p.dataKey === 'income')?.value || 0);
                      const exp = Number(payload.find((p) => p.dataKey === 'expense')?.value || 0);
                      return (
                        <div className="rounded-xl border border-white/10 bg-[#252725] px-3 py-2 text-[12px] text-[#F2F1ED] shadow-xl">
                          <p className="mb-1 text-[11px] text-[#9E9B93]">{label}</p>
                          <div className="space-y-0.5 tabular-nums">
                            {inc > 0 && (
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-[#4CC38A]">รายรับ</span>
                                <span className="font-semibold">{formatTHB(inc)}</span>
                              </div>
                            )}
                            {exp > 0 && (
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-[#E87166]">รายจ่าย</span>
                                <span className="font-semibold">{formatTHB(exp)}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="income" fill="#4CC38A" radius={[5, 5, 0, 0]} maxBarSize={18} />
                  <Bar dataKey="expense" fill="#E87166" radius={[5, 5, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-[13px] text-[#6C6A64]">
                ยังไม่มีความเคลื่อนไหวในช่วงนี้
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Recent Activity Card */}
      <section className="card-sheet overflow-hidden">
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F2F1ED]">รายการล่าสุด</h2>
            <p className="text-[11.5px] text-[#8F8C84]">
              บันทึกแล้ว {summary?.transaction_count || 0} รายการ (จากสลิป {summary?.slip_count || 0})
              {(summary?.self_transfer_count || 0) > 0 && (
                <span> · ไม่นับย้ายบัญชี {summary?.self_transfer_count} รายการ</span>
              )}
            </p>
          </div>
          <button
            onClick={() => onGoToLedger()}
            className="inline-flex items-center gap-1 rounded-full bg-[#242624] px-3 py-1.5 text-[12px] font-semibold text-[#F2F1ED] transition hover:bg-[#2F312F]"
          >
            ทั้งหมด
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {summary && summary.recent_transactions.length > 0 ? (
          <div className="divide-y divide-white/[0.05] px-2 pb-2">
            {summary.recent_transactions.map((tx) => {
              const cat = catMap.get(tx.category_id);
              return (
                <button
                  key={tx.id}
                  onClick={() => onSelectTransaction(tx)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl px-3 py-3 text-left transition hover:bg-[#222422]"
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
        ) : (
          <div className="px-5 py-10 text-center text-[13px] text-[#6C6A64]">
            ยังไม่มีรายการในช่วงเวลานี้
          </div>
        )}
      </section>
    </div>
  );
}
