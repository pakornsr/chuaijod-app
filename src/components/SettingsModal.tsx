import { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, Download, Plus, Trash2, X } from 'lucide-react';
import type { AppSettings, Category, MerchantRule, ScanEngine, TransactionType } from '../types';
import { api } from '../lib/api';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings | null;
  categories: Category[];
  rules: MerchantRule[];
  onClose: () => void;
  onSettingsUpdated: (s: AppSettings) => void;
  onCategoriesChanged: () => void;
  onRulesChanged: () => void;
  onDataChanged: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const COLOR_PRESETS = [
  '#4CC38A',
  '#3B82F6',
  '#D97706',
  '#DB2777',
  '#7C3AED',
  '#E87166',
  '#0891B2',
  '#6366F1',
  '#8F8C84',
];

export function SettingsModal({
  open,
  settings,
  categories,
  rules,
  onClose,
  onSettingsUpdated,
  onCategoriesChanged,
  onRulesChanged,
  onDataChanged,
  onNotify,
}: SettingsModalProps) {
  const [tab, setTab] = useState<'general' | 'categories' | 'data'>('general');
  const [accountNames, setAccountNames] = useState<string[]>([]);
  const [nameDraft, setNameDraft] = useState('');
  const [ownAccountNums, setOwnAccountNums] = useState<string[]>([]);
  const [accNumDraft, setAccNumDraft] = useState('');
  const [geminiKeyDraft, setGeminiKeyDraft] = useState('');
  const [engine, setEngine] = useState<ScanEngine>('auto');
  const [budgetDraft, setBudgetDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [reclassifying, setReclassifying] = useState(false);
  const [recategorizing, setRecategorizing] = useState(false);

  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<TransactionType>('expense');
  const [catColor, setCatColor] = useState('#3B82F6');
  const [catKeywords, setCatKeywords] = useState('');

  const [rulePattern, setRulePattern] = useState('');
  const [ruleType, setRuleType] = useState<TransactionType>('expense');
  const [ruleCatId, setRuleCatId] = useState('food');

  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!open || !settings) return;
    setAccountNames(settings.account_names || []);
    setOwnAccountNums(settings.own_account_numbers || []);
    setEngine(settings.preferred_engine || 'auto');
    setBudgetDraft(settings.monthly_budget ? String(settings.monthly_budget) : '');
    setGeminiKeyDraft('');
    setConfirmClear(false);
  }, [open, settings]);

  if (!open) return null;

  const addAccountName = () => {
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    if (!accountNames.includes(trimmed)) {
      setAccountNames([...accountNames, trimmed]);
    }
    setNameDraft('');
  };

  const addAccountNum = () => {
    const digits = accNumDraft.replace(/[^0-9]/g, '');
    if (digits.length < 3) return;
    const normalized = digits.slice(-4);
    if (!ownAccountNums.includes(normalized)) {
      setOwnAccountNums([...ownAccountNums, normalized]);
    }
    setAccNumDraft('');
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const nextNames =
        nameDraft.trim() && !accountNames.includes(nameDraft.trim())
          ? [...accountNames, nameDraft.trim()]
          : accountNames;
      if (nextNames !== accountNames) {
        setAccountNames(nextNames);
        setNameDraft('');
      }
      const draftDigits = accNumDraft.replace(/[^0-9]/g, '').slice(-4);
      const nextNums =
        draftDigits.length >= 3 && !ownAccountNums.includes(draftDigits)
          ? [...ownAccountNums, draftDigits]
          : ownAccountNums;
      if (nextNums !== ownAccountNums) {
        setOwnAccountNums(nextNums);
        setAccNumDraft('');
      }
      const updated = await api.updateSettings({
        account_names: nextNames,
        own_account_numbers: nextNums,
        preferred_engine: engine,
        monthly_budget: budgetDraft.trim() ? Number(budgetDraft) : null,
        ...(geminiKeyDraft.trim() ? { gemini_api_key: geminiKeyDraft.trim() } : {}),
      });
      onSettingsUpdated(updated);
      setGeminiKeyDraft('');
      const reclass = await api.reclassifySelfTransfers();
      if (reclass.updated > 0) {
        onDataChanged();
        onNotify(`บันทึกการตั้งค่าแล้ว · แยกย้ายบัญชีจากรายการเดิม ${reclass.updated} รายการ`, 'success');
      } else {
        onNotify('บันทึกการตั้งค่าแล้ว', 'success');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReclassifyExisting = async () => {
    setReclassifying(true);
    try {
      const res = await api.reclassifySelfTransfers();
      if (res.updated > 0) {
        onDataChanged();
        onNotify(`แยกย้ายบัญชีตัวเองออกจากรายการเดิม ${res.updated} รายการแล้ว`, 'success');
      } else {
        onNotify('ไม่พบรายการย้ายบัญชีตัวเองที่ค้างอยู่ในสมุดรายการ', 'info');
      }
    } finally {
      setReclassifying(false);
    }
  };

  const handleRecategorizeAll = async () => {
    setRecategorizing(true);
    try {
      const res = await api.recategorizeSlips();
      if (res.updated > 0) {
        onDataChanged();
        onNotify(`จัดหมวดหมู่รายการสลิปเดิมใหม่ ${res.updated} รายการแล้ว`, 'success');
      } else {
        onNotify('หมวดหมู่รายการเดิมทั้งหมดเป็นเวอร์ชันล่าสุดแล้ว', 'info');
      }
    } finally {
      setRecategorizing(false);
    }
  };

  const handleClearKey = async () => {
    const updated = await api.updateSettings({ clear_gemini_key: true });
    onSettingsUpdated(updated);
    onNotify('ลบ Gemini API Key แล้ว', 'info');
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    try {
      await api.createCategory({
        name: catName.trim(),
        type: catType,
        icon: 'tag',
        color: catColor,
        keywords: catKeywords
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean),
      });
      setCatName('');
      setCatKeywords('');
      onCategoriesChanged();
      onNotify('เพิ่มหมวดหมู่ใหม่แล้ว', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'เพิ่มหมวดหมู่ไม่สำเร็จ', 'error');
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rulePattern.trim()) return;
    try {
      await api.createRule({
        pattern: rulePattern.trim(),
        category_id: ruleCatId,
        type: ruleType,
      });
      setRulePattern('');
      onRulesChanged();
      onNotify('เพิ่มกฎจำแนกอัตโนมัติแล้ว', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'เพิ่มกฎไม่สำเร็จ', 'error');
    }
  };

  const catMap = new Map(categories.map((c) => [c.id, c]));

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="ตั้งค่า ช่วยจด"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[26px] border border-white/10 bg-[#1A1B1A] text-[#F2F1ED] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
          <h3 className="text-[15px] font-bold text-[#F2F1ED]">ตั้งค่า</h3>
          <button
            onClick={onClose}
            aria-label="ปิดการตั้งค่า"
            className="rounded-full p-1.5 text-[#8F8C84] transition hover:bg-white/[0.08] hover:text-[#F2F1ED]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Hairline Tabs */}
        <div className="flex gap-6 border-b border-white/[0.06] px-5">
          {(
            [
              ['general', 'บัญชีและการอ่านสลิป'],
              ['categories', 'หมวดหมู่และกฎ'],
              ['data', 'จัดการข้อมูล'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`relative py-3 text-[12.5px] transition ${
                tab === id
                  ? 'font-semibold text-[#F2F1ED]'
                  : 'text-[#8F8C84] hover:text-[#F2F1ED]'
              }`}
            >
              {label}
              {tab === id && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#F2F1ED]" />}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {tab === 'general' && (
            <form onSubmit={handleSaveGeneral} className="space-y-6">
              {/* Account Names — income/expense + self-transfer exclusion */}
              <div className="rounded-2xl border border-white/[0.06] bg-[#222422] p-4">
                <h4 className="text-[13.5px] font-semibold text-[#F2F1ED]">
                  ชื่อบัญชีของคุณ (แยกรายรับ และไม่นับย้ายบัญชีตัวเอง)
                </h4>
                <p className="mt-1 text-[12px] leading-relaxed text-[#9E9B93]">
                  • ถ้าชื่อตรงทั้งฝั่งผู้โอนและผู้รับ → ตัดเป็น<span className="font-semibold text-[#F2F1ED]">ย้ายบัญชีตัวเอง (ไม่นับยอด)</span>
                  <br />• ถ้าชื่อตรงเฉพาะฝั่งผู้รับ → จัดเป็น<span className="font-semibold text-[#4CC38A]">รายรับ</span>อัตโนมัติ
                </p>
                <div className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addAccountName();
                      }
                    }}
                    placeholder="ใส่ชื่อจริงไทย/อังกฤษ เช่น สมชาย, Somchai"
                    className="flex-1 rounded-xl border border-white/[0.08] bg-[#161716] px-3 py-2 text-[12.5px] text-[#F2F1ED] outline-none placeholder:text-[#6C6A64] focus:border-white/30"
                  />
                  <button
                    type="button"
                    onClick={addAccountName}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#2E302E] px-3.5 py-2 text-[12px] font-semibold text-[#F2F1ED] hover:bg-[#3A3C3A]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    เพิ่ม
                  </button>
                </div>
                {accountNames.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {accountNames.map((n) => (
                      <span
                        key={n}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#161716] px-3 py-1 text-[12px] font-medium text-[#F2F1ED]"
                      >
                        {n}
                        <button
                          type="button"
                          onClick={() => setAccountNames(accountNames.filter((x) => x !== n))}
                          className="text-[#8F8C84] hover:text-[#E87166]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {/* Own Account Last 4 Digits */}
                <div className="mt-4 border-t border-white/[0.06] pt-4">
                  <h5 className="text-[12.5px] font-semibold text-[#F2F1ED]">
                    เลขท้ายบัญชีของฉัน (3–4 หลักบนสลิป)
                  </h5>
                  <p className="mt-0.5 text-[11.5px] text-[#8F8C84]">
                    เช่น <span className="font-mono-num text-[#C5C2BA]">1234</span> จาก{' '}
                    <span className="font-mono-num">XXX-X-XX123-4</span> หรือ{' '}
                    <span className="font-mono-num text-[#C5C2BA]">5678</span> จาก{' '}
                    <span className="font-mono-num">xxx-x-x5678-x</span> (หรือกดปุ่ม “⇄ ย้ายบัญชี” บนการ์ดสลิปให้จำอัตโนมัติ)
                  </p>
                  <div className="mt-2.5 flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={accNumDraft}
                      onChange={(e) => setAccNumDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addAccountNum();
                        }
                      }}
                      placeholder="เลขท้าย 4 หลัก เช่น 1234, 5678"
                      className="flex-1 rounded-xl border border-white/[0.08] bg-[#161716] px-3 py-2 font-mono-num text-[12.5px] text-[#F2F1ED] outline-none placeholder:text-[#6C6A64] focus:border-white/30"
                    />
                    <button
                      type="button"
                      onClick={addAccountNum}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#2E302E] px-3.5 py-2 text-[12px] font-semibold text-[#F2F1ED] hover:bg-[#3A3C3A]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      เพิ่ม
                    </button>
                  </div>
                  {ownAccountNums.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {ownAccountNums.map((num) => (
                        <span
                          key={num}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#161716] px-3 py-1 font-mono-num text-[12px] font-medium text-[#F2F1ED]"
                        >
                          ••••{num}
                          <button
                            type="button"
                            onClick={() => setOwnAccountNums(ownAccountNums.filter((x) => x !== num))}
                            className="text-[#8F8C84] hover:text-[#E87166]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Gemini API Key */}
              <div className="border-t border-white/[0.06] pt-5">
                <div className="flex items-baseline justify-between">
                  <h4 className="text-[13px] font-semibold text-[#F2F1ED]">Google Gemini API Key</h4>
                  {settings?.has_gemini_key && (
                    <span className="font-mono-num text-[11px] text-[#4CC38A]">
                      เชื่อมต่อแล้ว ({settings.gemini_key_masked})
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[12px] text-[#8F8C84]">
                  ใส่ API Key เพื่อช่วยอ่านสลิปภาษาไทยแม่นยำขึ้น หากไม่ใส่ ระบบจะอ่านด้วย ML Kit + Thai OCR บนเครื่อง 100% ออฟไลน์
                </p>
                <div className="mt-2.5 flex gap-2">
                  <input
                    type="password"
                    value={geminiKeyDraft}
                    onChange={(e) => setGeminiKeyDraft(e.target.value)}
                    placeholder={
                      settings?.has_gemini_key ? 'ใส่ Key ใหม่เพื่อแทนที่...' : 'วาง AIza... API Key ที่นี่'
                    }
                    className="flex-1 rounded-xl border border-white/[0.08] bg-[#222422] px-3 py-2 text-[12.5px] text-[#F2F1ED] outline-none placeholder:text-[#6C6A64] focus:border-white/30"
                  />
                  {settings?.gemini_key_source === 'settings' && (
                    <button
                      type="button"
                      onClick={handleClearKey}
                      className="rounded-xl border border-[#E87166]/30 bg-[#3A1F1F] px-3 py-2 text-[12px] font-semibold text-[#E87166]"
                    >
                      ลบ Key
                    </button>
                  )}
                </div>
              </div>

              {/* Engine & Monthly Budget */}
              <div className="grid grid-cols-1 gap-4 border-t border-white/[0.06] pt-5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-[12px] font-semibold text-[#C5C2BA]">
                    โหมดการอ่านสลิป
                  </label>
                  <select
                    value={engine}
                    onChange={(e) => setEngine(e.target.value as ScanEngine)}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#222422] px-3 py-2 text-[12.5px] text-[#F2F1ED] outline-none focus:border-white/30"
                  >
                    <option value="auto">อัตโนมัติ (ใช้ Gemini ถ้ามี Key)</option>
                    <option value="gemini">ใช้ Gemini เสมอ</option>
                    <option value="offline">ใช้ OCR บนเครื่องเท่านั้น</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-[12px] font-semibold text-[#C5C2BA]">
                    งบรายจ่ายต่อเดือน (บาท)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={budgetDraft}
                    onChange={(e) => setBudgetDraft(e.target.value)}
                    placeholder="ไม่บังคับ เช่น 25000"
                    className="w-full rounded-xl border border-white/[0.08] bg-[#222422] px-3 py-2 text-[12.5px] text-[#F2F1ED] tabular-nums outline-none placeholder:text-[#6C6A64] focus:border-white/30"
                  />
                </div>
              </div>

              <div className="flex justify-end border-t border-white/[0.06] pt-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-[#F2F1ED] px-5 py-2.5 text-[13px] font-bold text-[#111211] hover:bg-white disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  บันทึกการตั้งค่า
                </button>
              </div>
            </form>
          )}

          {tab === 'categories' && (
            <div className="space-y-6">
              <form
                onSubmit={handleAddCategory}
                className="space-y-3 rounded-2xl border border-white/[0.06] bg-[#222422] p-4"
              >
                <h4 className="text-[12.5px] font-semibold text-[#F2F1ED]">เพิ่มหมวดหมู่ใหม่</h4>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="ชื่อหมวดหมู่ เช่น สัตว์เลี้ยง"
                    className="rounded-xl border border-white/[0.08] bg-[#161716] px-3 py-2 text-[12.5px] text-[#F2F1ED] outline-none placeholder:text-[#6C6A64] focus:border-white/30 sm:col-span-2"
                  />
                  <select
                    value={catType}
                    onChange={(e) => setCatType(e.target.value as TransactionType)}
                    className="rounded-xl border border-white/[0.08] bg-[#161716] px-2.5 py-2 text-[12.5px] text-[#F2F1ED] outline-none"
                  >
                    <option value="expense">รายจ่าย</option>
                    <option value="income">รายรับ</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={catKeywords}
                  onChange={(e) => setCatKeywords(e.target.value)}
                  placeholder="คีย์เวิร์ดช่วยจำแนก (คั่นด้วยจุลภาค) เช่น pet, แมว, อาหารหมา"
                  className="w-full rounded-xl border border-white/[0.08] bg-[#161716] px-3 py-2 text-[12.5px] text-[#F2F1ED] outline-none placeholder:text-[#6C6A64] focus:border-white/30"
                />
                <div className="flex items-center justify-between pt-1">
                  <div className="flex items-center gap-2">
                    {COLOR_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCatColor(c)}
                        className={`h-4 w-4 rounded-full ${
                          catColor === c ? 'ring-2 ring-[#F2F1ED] ring-offset-2 ring-offset-[#222422]' : ''
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                  <button
                    type="submit"
                    className="rounded-xl bg-[#F2F1ED] px-3.5 py-1.5 text-[12px] font-bold text-[#111211] hover:bg-white"
                  >
                    เพิ่มหมวดหมู่
                  </button>
                </div>
              </form>

              {categories.some((c) => !c.is_default) && (
                <div>
                  <h4 className="mb-2 text-[12px] font-semibold text-[#9E9B93]">หมวดหมู่ที่สร้างเอง</h4>
                  <div className="flex flex-wrap gap-2">
                    {categories
                      .filter((c) => !c.is_default)
                      .map((c) => (
                        <span
                          key={c.id}
                          className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#222422] px-3 py-1 text-[12px] text-[#F2F1ED]"
                        >
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.color }} />
                          {c.name}
                          <button
                            onClick={async () => {
                              await api.deleteCategory(c.id);
                              onCategoriesChanged();
                            }}
                            className="text-[#8F8C84] hover:text-[#E87166]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                  </div>
                </div>
              )}

              <div className="border-t border-white/[0.06] pt-5">
                <h4 className="text-[13px] font-semibold text-[#F2F1ED]">กฎจำแนกร้านค้าและผู้โอน</h4>
                <p className="mt-0.5 text-[12px] text-[#8F8C84]">
                  เมื่อสลิปมีคำที่ตั้งไว้ ระบบจะจัดลงหมวดหมู่ที่กำหนดให้ทันที (เลือก “ย้ายบัญชี” เพื่อตัดออกจากยอดได้)
                </p>

                <form onSubmit={handleAddRule} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <input
                    type="text"
                    required
                    value={rulePattern}
                    onChange={(e) => setRulePattern(e.target.value)}
                    placeholder="คำที่พบบนสลิป เช่น starbucks, dime"
                    className="rounded-xl border border-white/[0.08] bg-[#222422] px-3 py-2 text-[12.5px] text-[#F2F1ED] outline-none placeholder:text-[#6C6A64] focus:border-white/30 sm:col-span-5"
                  />
                  <select
                    value={ruleType}
                    onChange={(e) => {
                      const t = e.target.value as TransactionType;
                      setRuleType(t);
                      const first = categories.find((c) => c.type === t);
                      if (first) setRuleCatId(first.id);
                    }}
                    className="rounded-xl border border-white/[0.08] bg-[#222422] px-2 py-2 text-[12px] text-[#F2F1ED] sm:col-span-2"
                  >
                    <option value="expense">รายจ่าย</option>
                    <option value="income">รายรับ</option>
                    <option value="transfer">ย้ายบัญชี</option>
                  </select>
                  <select
                    value={ruleCatId}
                    onChange={(e) => setRuleCatId(e.target.value)}
                    className="rounded-xl border border-white/[0.08] bg-[#222422] px-2 py-2 text-[12px] text-[#F2F1ED] sm:col-span-3"
                  >
                    {categories
                      .filter((c) => c.type === ruleType)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                  <button
                    type="submit"
                    className="rounded-xl bg-[#F2F1ED] px-3 py-2 text-[12px] font-bold text-[#111211] hover:bg-white sm:col-span-2"
                  >
                    เพิ่มกฎ
                  </button>
                </form>

                {rules.length > 0 ? (
                  <div className="mt-3 divide-y divide-white/[0.06] border-y border-white/[0.06]">
                    {rules.map((r) => {
                      const cat = catMap.get(r.category_id);
                      return (
                        <div key={r.id} className="flex items-center justify-between py-2.5 text-[12.5px]">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num text-[#F2F1ED]">{r.pattern}</span>
                            <span className="text-[#6C6A64]">→</span>
                            <span className="text-[#9E9B93]">{cat?.name || r.category_id}</span>
                          </div>
                          <button
                            onClick={async () => {
                              await api.deleteRule(r.id);
                              onRulesChanged();
                            }}
                            className="text-[#6C6A64] hover:text-[#E87166]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-3 text-[12px] text-[#6C6A64]">ยังไม่มีกฎที่บันทึกไว้</p>
                )}
              </div>
            </div>
          )}

          {tab === 'data' && (
            <div className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-[13px] font-semibold text-[#F2F1ED]">
                    ตรวจและแยกย้ายบัญชีตัวเองจากรายการเดิม
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#8F8C84]">
                    สแกนรายการที่บันทึกไว้แล้ว เพื่อปรับรายการโอนระหว่างบัญชีของฉันให้ไม่นับยอดอัตโนมัติ
                  </p>
                </div>
                <button
                  type="button"
                  disabled={reclassifying}
                  onClick={handleReclassifyExisting}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-[#242624] px-3.5 py-2 text-[12px] font-semibold text-[#F2F1ED] hover:bg-[#2F312F] disabled:opacity-50"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  {reclassifying ? 'กำลังตรวจ...' : 'ตรวจรายการเดิม'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-[13px] font-semibold text-[#F2F1ED]">
                    จัดหมวดรายการสลิปเดิมใหม่ให้แม่นขึ้น
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#8F8C84]">
                    แก้รายการที่เคยถูกจัดเป็นค่าน้ำค่าไฟผิดพลาด โดยรายการที่ไม่แน่ใจจะจัดไว้ที่ “รายจ่ายอื่นๆ”
                  </p>
                </div>
                <button
                  type="button"
                  disabled={recategorizing}
                  onClick={handleRecategorizeAll}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-[#242624] px-3.5 py-2 text-[12px] font-semibold text-[#F2F1ED] hover:bg-[#2F312F] disabled:opacity-50"
                >
                  {recategorizing ? 'กำลังจัดหมวด...' : 'จัดหมวดใหม่'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-[13px] font-semibold text-[#F2F1ED]">ส่งออกข้อมูลเป็นไฟล์ CSV</p>
                  <p className="mt-0.5 text-[12px] text-[#8F8C84]">
                    รองรับภาษาไทย เปิดได้ทันทีใน Excel และ Google Sheets
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => api.exportCsv()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-[#242624] px-3.5 py-2 text-[12px] font-semibold text-[#F2F1ED] hover:bg-[#2F312F]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-[13px] font-semibold text-[#F2F1ED]">ใส่ข้อมูลตัวอย่าง (14 รายการ)</p>
                  <p className="mt-0.5 text-[12px] text-[#8F8C84]">
                    สร้างรายการตัวอย่างเพื่อทดลองดูกราฟและการจัดหมวดหมู่
                  </p>
                </div>
                <button
                  onClick={async () => {
                    const res = await api.seedDemo();
                    onDataChanged();
                    onNotify(`เพิ่มข้อมูลตัวอย่าง ${res.inserted} รายการแล้ว`, 'success');
                  }}
                  className="shrink-0 rounded-xl border border-white/10 bg-[#242624] px-3.5 py-2 text-[12px] font-semibold text-[#F2F1ED] hover:bg-[#2F312F]"
                >
                  โหลดตัวอย่าง
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-[13px] font-semibold text-[#E87166]">ล้างข้อมูลรายการทั้งหมด</p>
                  <p className="mt-0.5 text-[12px] text-[#8F8C84]">
                    ลบรายการทั้งหมดในฐานข้อมูลเพื่อเริ่มจดใหม่ตั้งแต่ต้น
                  </p>
                </div>
                {!confirmClear ? (
                  <button
                    onClick={() => setConfirmClear(true)}
                    className="shrink-0 rounded-xl border border-[#E87166]/30 bg-[#3A1F1F] px-3.5 py-2 text-[12px] font-semibold text-[#E87166]"
                  >
                    ล้างข้อมูล
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={async () => {
                        await api.clearAll();
                        setConfirmClear(false);
                        onDataChanged();
                        onNotify('ล้างข้อมูลทั้งหมดแล้ว', 'info');
                      }}
                      className="rounded-xl bg-[#E87166] px-3.5 py-2 text-[12px] font-bold text-[#111211]"
                    >
                      ยืนยันลบทั้งหมด
                    </button>
                    <button
                      onClick={() => setConfirmClear(false)}
                      className="text-[12px] text-[#9E9B93]"
                    >
                      ยกเลิก
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
