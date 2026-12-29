import { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, ChevronLeft, Loader2, Trash2, X } from 'lucide-react';
import type { Category, Transaction, TransactionType } from '../types';
import { api } from '../lib/api';
import { BACK_PRIORITY, useBackHandler } from '../lib/backNav';

interface TransactionDetailModalProps {
  transaction: Transaction | null;
  categories: Category[];
  onClose: () => void;
  onUpdated: (tx: Transaction) => void;
  onDeleted: (id: number) => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function TransactionDetailModal({
  transaction,
  categories,
  onClose,
  onUpdated,
  onDeleted,
  onNotify,
}: TransactionDetailModalProps) {
  const [type, setType] = useState<TransactionType>('expense');
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [bank, setBank] = useState('');
  const [sender, setSender] = useState('');
  const [recipient, setRecipient] = useState('');
  const [memo, setMemo] = useState('');
  const [referenceId, setReferenceId] = useState('');
  const [rememberRule, setRememberRule] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useBackHandler(Boolean(transaction), onClose, BACK_PRIORITY.MODAL);

  useEffect(() => {
    if (!transaction) return;
    setType(transaction.type);
    setAmount(String(transaction.amount));
    setTitle(transaction.title);
    setCategoryId(transaction.category_id);
    setDate(transaction.transaction_date);
    setTime(transaction.transaction_time);
    setBank(transaction.bank);
    setSender(transaction.sender);
    setRecipient(transaction.recipient);
    setMemo(transaction.memo);
    setReferenceId(transaction.reference_id);
    setRememberRule(false);
    setConfirmDelete(false);
  }, [transaction]);

  if (!transaction) return null;

  const filteredCats = categories.filter((c) => c.type === type);

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    if (!categories.some((c) => c.id === categoryId && c.type === nextType)) {
      const first = categories.find((c) => c.type === nextType);
      if (first) setCategoryId(first.id);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      onNotify('กรุณาระบุจำนวนเงินให้ถูกต้อง', 'error');
      return;
    }
    setSaving(true);
    try {
      const updated = await api.updateTransaction(transaction.id, {
        type,
        amount: num,
        title: title.trim() || transaction.title,
        category_id: categoryId,
        transaction_date: date,
        transaction_time: time,
        bank,
        sender,
        recipient,
        memo,
        reference_id: referenceId,
        remember_rule: rememberRule
          ? type === 'income'
            ? sender || title
            : recipient || title
          : false,
      });
      onUpdated(updated);
      onNotify('บันทึกการแก้ไขแล้ว', 'success');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'แก้ไขไม่สำเร็จ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    try {
      await api.deleteTransaction(transaction.id);
      onDeleted(transaction.id);
      onNotify('ลบรายการแล้ว', 'info');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ลบไม่สำเร็จ', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="รายละเอียดรายการ"
        onClick={(e) => e.stopPropagation()}
        className={`animate-sheet-up safe-bottom flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[24px] border border-white/[0.08] bg-[#151615] text-[#F3F2EE] shadow-2xl sm:max-h-[90vh] sm:rounded-[22px] ${
          transaction.slip_image_url ? 'sm:max-w-4xl' : 'sm:max-w-xl'
        }`}
      >
        {/* Mobile grabber bar */}
        <div className="flex justify-center pt-2.5 sm:hidden">
          <span className="h-1 w-9 rounded-full bg-white/15" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label="ย้อนกลับ"
              className="-ml-1.5 flex h-8 w-8 items-center justify-center rounded-full text-[#9E9B93] hover:bg-white/[0.06] hover:text-[#F3F2EE] sm:hidden"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <h3 className="text-[15px] font-semibold text-[#F3F2EE]">รายละเอียดรายการ</h3>
            {transaction.reference_id && (
              <span className="hidden font-mono-num text-[11px] text-[#686660] sm:inline">
                #{transaction.reference_id}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="hidden rounded-full p-1.5 text-[#8E8C85] transition hover:bg-white/[0.08] hover:text-[#F3F2EE] sm:inline-flex"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto md:grid-cols-12">
          {transaction.slip_image_url && (
            <div className="flex flex-col items-center justify-start border-b border-white/[0.06] bg-[#111211] p-5 md:col-span-5 md:border-b-0 md:border-r">
              <img
                src={transaction.slip_image_url}
                alt="รูปสลิป"
                className="max-h-[420px] rounded-2xl border border-white/10 object-contain"
              />
              {transaction.category_reason && (
                <p className="mt-3 w-full border-t border-white/[0.06] pt-2.5 text-[11.5px] leading-relaxed text-[#7D7B74]">
                  {transaction.category_reason}
                </p>
              )}
            </div>
          )}

          <form
            onSubmit={handleSave}
            className={`space-y-4 p-4 sm:p-6 ${transaction.slip_image_url ? 'md:col-span-7' : 'md:col-span-12'}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="inline-flex rounded-full bg-white/[0.05] p-0.5 text-[12px]">
                <button
                  type="button"
                  onClick={() => handleTypeChange('expense')}
                  className={`rounded-full px-3 py-1.5 font-medium transition ${
                    type === 'expense' ? 'bg-[#E87166] text-[#0D0E0D] font-semibold' : 'text-[#8E8C85]'
                  }`}
                >
                  รายจ่าย
                </button>
                <button
                  type="button"
                  onClick={() => handleTypeChange('income')}
                  className={`rounded-full px-3 py-1.5 font-medium transition ${
                    type === 'income' ? 'bg-[#4CC38A] text-[#0D0E0D] font-semibold' : 'text-[#8E8C85]'
                  }`}
                >
                  รายรับ
                </button>
                <button
                  type="button"
                  onClick={() => handleTypeChange('transfer')}
                  className={`rounded-full px-3 py-1.5 font-medium transition ${
                    type === 'transfer' ? 'bg-[#343634] text-[#F3F2EE] font-semibold' : 'text-[#8E8C85]'
                  }`}
                >
                  ย้ายบัญชี
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="rounded-xl bg-[#1C1E1C] px-2.5 py-1.5 font-mono-num text-[11.5px] text-[#D4D2CB] outline-none"
                />
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="rounded-xl bg-[#1C1E1C] px-2.5 py-1.5 font-mono-num text-[11.5px] text-[#D4D2CB] outline-none"
                />
              </div>
            </div>

            {type === 'transfer' && (
              <div className="flex items-center gap-2 rounded-xl bg-[#1C1E1C] px-3.5 py-2.5 text-[12px] text-[#8E8C85]">
                <ArrowLeftRight className="h-4 w-4 shrink-0" />
                <span>รายการย้ายเงินระหว่างบัญชีตัวเองจะไม่ถูกนำไปรวมในยอด Dashboard</span>
              </div>
            )}

            <div className="rounded-2xl border border-white/[0.06] bg-[#1C1E1C] px-4 py-3">
              <label className="block text-[11px] text-[#7D7B74]">จำนวนเงิน (บาท)</label>
              <div className="mt-0.5 flex items-baseline gap-1.5">
                <span className="text-xl font-semibold text-[#686660]">฿</span>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={`w-full bg-transparent text-3xl font-bold tracking-[-0.02em] tabular-nums outline-none ${
                    type === 'income'
                      ? 'text-[#4CC38A]'
                      : type === 'transfer'
                        ? 'text-[#8E8C85]'
                        : 'text-[#F3F2EE]'
                  }`}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[11.5px] font-medium text-[#8E8C85]">รายการ</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-white/[0.06] bg-[#1C1E1C] px-3.5 py-2.5 text-[13.5px] font-medium text-[#F3F2EE] outline-none focus:border-white/25"
              />
            </div>

            <div>
              <label className="mb-2 block text-[11.5px] font-medium text-[#8E8C85]">หมวดหมู่</label>
              <div className="flex flex-wrap gap-1.5">
                {filteredCats.map((cat) => {
                  const selected = categoryId === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryId(cat.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-medium transition ${
                        selected
                          ? 'bg-[#F3F2EE] text-[#0D0E0D] font-semibold'
                          : 'bg-[#1C1E1C] text-[#C5C2BA] hover:bg-[#242624]'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: selected ? '#0D0E0D' : cat.color }}
                      />
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] text-[#7D7B74]">ธนาคาร / แอพ</label>
                <input
                  type="text"
                  value={bank}
                  onChange={(e) => setBank(e.target.value)}
                  className="w-full rounded-xl border border-white/[0.06] bg-[#1C1E1C] px-3 py-2 text-[12.5px] text-[#F3F2EE] outline-none focus:border-white/25"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#7D7B74]">รหัสอ้างอิง</label>
                <input
                  type="text"
                  value={referenceId}
                  onChange={(e) => setReferenceId(e.target.value)}
                  className="w-full rounded-xl border border-white/[0.06] bg-[#1C1E1C] px-3 py-2 font-mono-num text-[12px] text-[#F3F2EE] outline-none focus:border-white/25"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#7D7B74]">ผู้โอน</label>
                <input
                  type="text"
                  value={sender}
                  onChange={(e) => setSender(e.target.value)}
                  className="w-full rounded-xl border border-white/[0.06] bg-[#1C1E1C] px-3 py-2 text-[12.5px] text-[#F3F2EE] outline-none focus:border-white/25"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#7D7B74]">ผู้รับโอน / ร้านค้า</label>
                <input
                  type="text"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  className="w-full rounded-xl border border-white/[0.06] bg-[#1C1E1C] px-3 py-2 text-[12.5px] text-[#F3F2EE] outline-none focus:border-white/25"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] text-[#7D7B74]">บันทึกช่วยจำ</label>
                <input
                  type="text"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  className="w-full rounded-xl border border-white/[0.06] bg-[#1C1E1C] px-3 py-2 text-[12.5px] text-[#F3F2EE] outline-none focus:border-white/25"
                />
              </div>
            </div>

            {(recipient || sender) && (
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[#8E8C85]">
                <input
                  type="checkbox"
                  checked={rememberRule}
                  onChange={(e) => setRememberRule(e.target.checked)}
                  className="h-4 w-4 accent-[#4CC38A]"
                />
                <span>จำหมวดหมู่นี้สำหรับสลิปครั้งถัดไป</span>
              </label>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] font-medium text-[#E87166] transition hover:bg-[#3A1F1F]/60"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  ลบรายการ
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={saving}
                    className="rounded-xl bg-[#E87166] px-3.5 py-2 text-[12px] font-semibold text-[#0D0E0D]"
                  >
                    ยืนยันลบ
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="text-[12px] text-[#8E8C85] hover:text-[#F3F2EE]"
                  >
                    ยกเลิก
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F3F2EE] px-5 py-2.5 text-[13px] font-semibold text-[#0D0E0D] transition hover:bg-white disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                บันทึก
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
