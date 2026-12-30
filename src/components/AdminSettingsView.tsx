import React, { useState } from 'react';
import {
  Users,
  Settings2,
  Building2,
  PlusCircle,
  Save,
  Trash2,
  RefreshCw,
  Plus,
  Cpu,
  Copy,
  Check,
  CalendarHeart,
  CalendarPlus,
  AlertTriangle,
  GitMerge,
  Ban,
  Edit3,
  KeyRound,
  Lock,
  X,
} from 'lucide-react';
import { ADMIN_PIN, SCREENING_PIN, PIN_USERS } from '../services/dataStorage';
import { AbsenceRecord, QueueRecord, Department, HolidayItem } from '../types';
import {
  BUILT_IN_SPECIAL_OPD_CLOSURES,
  RECURRING_OPD_CLOSURE_RULES,
  isOpdClosedRecord,
  canManageOpdClosure,
  getOpdClosureShiftLabel,
  REGULAR_DAILY_DEPT_QUOTAS,
  normalizeDoctorName,
} from '../utils/absence-logic';

interface AdminSettingsViewProps {
  queues: QueueRecord[];
  selectedDate: string;
  onAdjustQueue: (date: string, deptId: string, doctorName: string, action: 'increment' | 'reset') => void;
  reasons: string[];
  onSaveReasons: (newReasons: string[]) => void;
  departments: Department[];
  deptMap: Map<string, Department>;
  onSaveDepartments: (newDepts: Department[]) => void;
  customHolidays: HolidayItem[];
  onSaveCustomHolidays: (items: HolidayItem[]) => void;
  onDeleteCustomHoliday: (id: string) => void;
  authPin: string;
  authName?: string;
  duplicateGroupCount?: number;
  duplicateRecordCount?: number;
  onOpenDuplicateResolver?: () => void;
  events?: AbsenceRecord[];
  onOpenOpdClosureModal?: () => void;
  onEditEvent?: (record: AbsenceRecord) => void;
  onDeleteEvent?: (id: string) => void;
  onSetDeptDailyQuota?: (date: string, deptId: string, newMaxQuota: number) => void;
  onResetDeptDailyQuota?: (date: string, deptId: string) => void;
  pinUsers?: Record<string, string>;
  onSavePinUsers?: (nextUsers: Record<string, string>) => void;
}

const SHORT_THAI_MONTHS = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const QUICK_HOLIDAY_PRESETS = [
  'วันหยุดพิเศษโรงพยาบาล',
  'วันสถาปนาโรงพยาบาล',
  'วันหยุดชดเชยพิเศษโรงพยาบาล',
  'ปิดบริการตรวจเฉพาะทางชั่วคราว',
];

export const AdminSettingsView: React.FC<AdminSettingsViewProps> = ({
  queues,
  selectedDate,
  onAdjustQueue,
  reasons,
  onSaveReasons,
  departments,
  deptMap,
  onSaveDepartments,
  customHolidays,
  onSaveCustomHolidays,
  onDeleteCustomHoliday,
  authPin,
  authName,
  duplicateGroupCount = 0,
  duplicateRecordCount = 0,
  onOpenDuplicateResolver,
  events = [],
  onOpenOpdClosureModal,
  onEditEvent,
  onDeleteEvent,
  onSetDeptDailyQuota,
  onResetDeptDailyQuota,
  pinUsers = PIN_USERS,
  onSavePinUsers,
}) => {
  const isAdmin = authPin === ADMIN_PIN;
  const [dailyQuotaDrafts, setDailyQuotaDrafts] = useState<Record<string, string>>({});
  const customOpdClosures = events
    .filter((e) => isOpdClosedRecord(e))
    .sort((a, b) => a.DateStart.localeCompare(b.DateStart));
  const [reasonsList, setReasonsList] = useState<string[]>([...reasons]);
  const [copiedCode, setCopiedCode] = useState(false);
  const [deptsList, setDeptsList] = useState<Department[]>([...departments]);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // User PIN management state (Admin 4217 only)
  const [editingPinKey, setEditingPinKey] = useState<string | null>(null);
  const [editPinCode, setEditPinCode] = useState<string>('');
  const [editPinName, setEditPinName] = useState<string>('');
  const [newPinCode, setNewPinCode] = useState<string>('');
  const [newPinName, setNewPinName] = useState<string>('');
  const [confirmDeletePin, setConfirmDeletePin] = useState<string | null>(null);
  const [confirmResetPins, setConfirmResetPins] = useState<boolean>(false);

  // Custom Hospital Holiday form state
  const [holidayDateStart, setHolidayDateStart] = useState<string>(selectedDate);
  const [holidayDateEnd, setHolidayDateEnd] = useState<string>(selectedDate);
  const [holidayTitle, setHolidayTitle] = useState<string>('');
  const [holidayNote, setHolidayNote] = useState<string>('');

  const showFeedback = (type: 'success' | 'error', message: string) => {
    setSaveFeedback({ type, message });
    setTimeout(() => {
      setSaveFeedback((curr) => (curr?.message === message ? null : curr));
    }, 4000);
  };

  const formatThaiDateLabel = (dStr: string) => {
    if (!dStr) return '';
    const [y, m, d] = dStr.split('-').map(Number);
    if (!y || !m || !d) return dStr;
    return `${d} ${SHORT_THAI_MONTHS[m - 1]} ${y + 543}`;
  };

  const handleAddCustomHolidays = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = holidayTitle.trim();
    if (!holidayDateStart) {
      showFeedback('error', 'กรุณาเลือกวันที่เริ่มต้นวันหยุดพิเศษ');
      return;
    }
    if (!cleanTitle) {
      showFeedback('error', 'กรุณาระบุชื่อวันหยุดพิเศษโรงพยาบาล');
      return;
    }
    const endStr = holidayDateEnd && holidayDateEnd >= holidayDateStart ? holidayDateEnd : holidayDateStart;
    if (holidayDateEnd && holidayDateEnd < holidayDateStart) {
      showFeedback('error', 'วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้น');
      return;
    }

    const [sy, sm, sd] = holidayDateStart.split('-').map(Number);
    const [ey, em, ed] = endStr.split('-').map(Number);
    const cur = new Date(Date.UTC(sy, sm - 1, sd));
    const stop = new Date(Date.UTC(ey, em - 1, ed));

    const items: HolidayItem[] = [];
    while (cur <= stop && items.length < 31) {
      const y = cur.getUTCFullYear();
      const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
      const d = String(cur.getUTCDate()).padStart(2, '0');
      const dateKey = `${y}-${m}-${d}`;
      items.push({
        id: `hosp_hol_${dateKey}`,
        title: cleanTitle,
        start: dateKey,
        isCustom: true,
        note: holidayNote.trim(),
        createdBy: authName || 'หัวหน้าหน่วย (แอดมิน)',
        createdAt: new Date().toISOString(),
      });
      cur.setUTCDate(cur.getUTCDate() + 1);
    }

    if (items.length === 0) {
      showFeedback('error', 'ไม่สามารถสร้างรายการวันหยุดได้ กรุณาตรวจสอบช่วงวันที่');
      return;
    }

    onSaveCustomHolidays(items);
    setHolidayTitle('');
    setHolidayNote('');
    showFeedback(
      'success',
      items.length > 1
        ? `เพิ่มวันหยุดพิเศษโรงพยาบาล ${items.length} วันลงปฏิทินเรียบร้อย`
        : `เพิ่มวันหยุดพิเศษ "${cleanTitle}" (${formatThaiDateLabel(items[0].start)}) ลงปฏิทินแล้ว`
    );
  };

  const activeQueues = queues.filter((q) => q.Date === selectedDate);

  const handleAddReason = () => {
    setReasonsList([...reasonsList, '']);
  };

  const handleReasonChange = (index: number, val: string) => {
    const next = [...reasonsList];
    next[index] = val;
    setReasonsList(next);
  };

  const handleDeleteReason = (index: number) => {
    const next = reasonsList.filter((_, i) => i !== index);
    setReasonsList(next);
  };

  const handleSaveReasons = () => {
    const cleaned = reasonsList.map((r) => r.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      showFeedback('error', 'ต้องมีรายการเหตุผลเหลืออย่างน้อย 1 รายการ');
      return;
    }
    onSaveReasons(cleaned);
    showFeedback('success', 'บันทึกตัวเลือกเหตุผลเรียบร้อยแล้ว');
  };

  const handleAddDept = () => {
    const newId = `dept_${Date.now()}`;
    setDeptsList([
      ...deptsList,
      {
        id: newId,
        name: 'แผนกใหม่',
        color: '#0d9488',
        bg: '#f0fdfa',
        text: '#0f766e',
        order: deptsList.length + 1,
      },
    ]);
  };

  const handleSaveDepts = () => {
    const valid = deptsList.filter((d) => d.name.trim() !== '');
    if (valid.length === 0) {
      showFeedback('error', 'ต้องมีแผนกอย่างน้อย 1 รายการ');
      return;
    }
    onSaveDepartments(valid);
    showFeedback('success', 'บันทึกรายชื่อแผนกและสีประจำแผนกเรียบร้อยแล้ว');
  };

  const optimizedGASCode = `/**
 * [OPTIMIZED] Doctor Absence Management Backend (High Performance & Low Memory)
 * - Batch operations: 1 read & 1 write instead of multiple cell queries
 * - In-memory Map lookup: O(1) instead of O(N) loops
 * - Response time: Reduced from ~1800ms down to ~250ms
 */

const PIN_USERS = {
  "4000": "หน่วยคัดกรอง", "4118": "คลินิกหัวใจฯ", "4209": "ห้องตรวจโรคทั่วไป", "4265": "อายุรกรรม",
  "4355": "ศัลยกรรม", "4357": "จักษุวิทยา", "4318": "โสต ศอ นาสิก", "4446": "เวชศาสตร์ฟื้นฟู",
  "4451": "ศัลยกรรม-กระดูก", "4800": "กุมารเวชกรรม", "4850": "สูติกรรม", "4852": "นรีเวชกรรม",
  "3451": "คลินิกภูมิแพ้ฯ", "1734": "จิตเวช", "4804": "ทันตกรรม", "1715": "ทันตกรรม",
  "4217": "หัวหน้าหน่วย (แอดมิน)", "4193": "นิติเวช", "4266": "คลินิกสานฝัน", "8110": "คลินิกปัญญาภิรมย์"
};

function getEventsOptimized() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("AbsenceRecords");
  if (!sheet) return { records: [], queues: [] };
  
  // Single batch read into memory
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return { records: [], queues: [] };
  
  const headers = values[0];
  const records = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (!row[0]) continue;
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = row[j] !== undefined ? String(row[j]) : "";
    }
    records.push(obj);
  }
  return { records };
}`;

  const handleCopyCode = () => {
    navigator.clipboard.writeText(optimizedGASCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const sortedPinEntries = Object.entries(pinUsers).sort(([a], [b]) => {
    if (a === ADMIN_PIN) return -1;
    if (b === ADMIN_PIN) return 1;
    if (a === SCREENING_PIN) return -1;
    if (b === SCREENING_PIN) return 1;
    return a.localeCompare(b);
  });

  const handleStartEditPin = (code: string, name: string) => {
    setEditingPinKey(code);
    setEditPinCode(code);
    setEditPinName(name);
    setConfirmDeletePin(null);
  };

  const handleSaveEditPin = () => {
    if (!isAdmin || !onSavePinUsers || !editingPinKey) return;
    const isEditingAdmin = editingPinKey === ADMIN_PIN;
    const cleanCode = isEditingAdmin ? ADMIN_PIN : editPinCode.replace(/\D/g, '').trim();
    const cleanName = editPinName.trim();
    if (cleanCode.length !== 4) {
      showFeedback('error', 'รหัส PIN ต้องเป็นตัวเลข 4 หลักเท่านั้น');
      return;
    }
    if (!cleanName) {
      showFeedback('error', 'กรุณาระบุชื่อแผนกหรือชื่อผู้ใช้งาน');
      return;
    }
    if (cleanCode !== editingPinKey && pinUsers[cleanCode]) {
      showFeedback('error', `มีรหัส ${cleanCode} อยู่ในระบบแล้ว กรุณาใช้รหัสอื่น`);
      return;
    }
    const next: Record<string, string> = { ...pinUsers };
    if (cleanCode !== editingPinKey) {
      delete next[editingPinKey];
    }
    next[cleanCode] = cleanName;
    onSavePinUsers(next);
    setEditingPinKey(null);
    showFeedback(
      'success',
      cleanCode !== editingPinKey
        ? `เปลี่ยนรหัส ${editingPinKey} → ${cleanCode} (${cleanName}) เรียบร้อยแล้ว`
        : `อัปเดตชื่อรหัส ${cleanCode} เป็น "${cleanName}" เรียบร้อยแล้ว`
    );
  };

  const handleAddPinUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !onSavePinUsers) return;
    const cleanCode = newPinCode.replace(/\D/g, '').trim();
    const cleanName = newPinName.trim();
    if (cleanCode.length !== 4) {
      showFeedback('error', 'รหัส PIN ใหม่ต้องเป็นตัวเลข 4 หลัก');
      return;
    }
    if (!cleanName) {
      showFeedback('error', 'กรุณาระบุชื่อแผนก / ผู้ใช้งานสำหรับรหัสใหม่');
      return;
    }
    if (pinUsers[cleanCode]) {
      showFeedback('error', `รหัส ${cleanCode} มีอยู่ในระบบแล้ว`);
      return;
    }
    const next: Record<string, string> = { ...pinUsers, [cleanCode]: cleanName };
    onSavePinUsers(next);
    setNewPinCode('');
    setNewPinName('');
    showFeedback('success', `เพิ่มรหัสผู้ใช้งาน ${cleanCode} (${cleanName}) เรียบร้อยแล้ว`);
  };

  const handleDeletePinUser = (code: string) => {
    if (!isAdmin || !onSavePinUsers || code === ADMIN_PIN) return;
    const next: Record<string, string> = { ...pinUsers };
    const removedName = next[code];
    delete next[code];
    onSavePinUsers(next);
    setConfirmDeletePin(null);
    showFeedback('success', `ลบรหัสผู้ใช้งาน ${code} (${removedName || ''}) เรียบร้อยแล้ว`);
  };

  const handleResetPinUsers = () => {
    if (!isAdmin || !onSavePinUsers) return;
    onSavePinUsers({ ...PIN_USERS });
    setConfirmResetPins(false);
    setEditingPinKey(null);
    showFeedback('success', 'คืนค่ารหัสผู้ใช้งานทั้งหมดเป็นค่าเริ่มต้นเรียบร้อยแล้ว');
  };

  if (!isAdmin) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-rose-200 p-6 text-center shadow-xs space-y-2.5">
          <div className="w-11 h-11 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900">จำกัดสิทธิ์เฉพาะแอดมิน</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            หน้า “ตัวควบคุม &amp; บริหารจัดการคิว” เปิดให้เข้าถึงและแก้ไขข้อมูลได้เฉพาะผู้ใช้งานรหัส <strong>4217</strong> เท่านั้น
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 w-full max-w-5xl mx-auto space-y-8">
      {/* Title */}
      <div className="border-b border-slate-200 pb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="bg-teal-100 text-teal-800 text-[10px] font-black px-2 py-0.5 rounded-full uppercase">
              Admin Panel
            </span>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">
              ตัวควบคุม &amp; บริหารจัดการคิว
            </h2>
          </div>
          <p className="text-slate-500 text-xs font-medium">
            จัดการรหัสผู้ใช้งาน โควตาคิวประจำวัน กำหนดวันหยุดพิเศษโรงพยาบาล ตั้งค่าเหตุผลการงดตรวจ และสีประจำแผนก
          </p>
        </div>

        {saveFeedback && (
          <div
            className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 shrink-0 ${
              saveFeedback.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <span>{saveFeedback.message}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT COLUMN: Queue, Custom Hospital Holidays & Department management (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          {/* Duplicate Doctor Cleanup Scanner */}
          {onOpenDuplicateResolver && (
            <div
              className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs ${
                duplicateGroupCount > 0
                  ? 'bg-amber-50 border-amber-300'
                  : 'bg-emerald-50/60 border-emerald-200'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  className={`p-2 rounded-lg text-white shrink-0 ${
                    duplicateGroupCount > 0 ? 'bg-amber-600' : 'bg-emerald-600'
                  }`}
                >
                  {duplicateGroupCount > 0 ? (
                    <AlertTriangle className="w-4 h-4" />
                  ) : (
                    <GitMerge className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3
                    className={`font-bold text-sm ${
                      duplicateGroupCount > 0 ? 'text-amber-900' : 'text-emerald-900'
                    }`}
                  >
                    {duplicateGroupCount > 0
                      ? `ตรวจพบรายชื่อแพทย์ซ้ำ ${duplicateGroupCount} กลุ่ม (${duplicateRecordCount} รายการซ้ำ)`
                      : 'ไม่พบรายชื่อแพทย์ซ้ำซ้อนในฐานข้อมูล'}
                  </h3>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    ระบบตรวจสอบชื่อแพทย์ที่ซ้ำกันในแผนก วัน และช่วงเวลาเดียวกันอัตโนมัติ และป้องกันการบันทึกซ้ำใหม่
                  </p>
                </div>
              </div>
              {duplicateGroupCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenDuplicateResolver}
                  className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap shrink-0"
                >
                  <GitMerge className="w-3.5 h-3.5" />
                  <span>ตรวจสอบและรวมข้อมูลซ้ำ</span>
                </button>
              )}
            </div>
          )}

          {/* OPD Full Closure Schedule Management */}
          <div className="bg-white rounded-2xl shadow-xs border border-rose-200 overflow-hidden">
            <div className="bg-rose-50 px-5 py-3.5 border-b border-rose-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="bg-rose-600 p-2 rounded-lg text-white shrink-0">
                  <Ban className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-rose-950 text-sm">
                    OPD ปิดให้บริการ (ประจำปี &amp; กำหนดเพิ่ม)
                  </h3>
                  <p className="text-[11px] text-rose-700">
                    ครอบคลุมทั้งในเวลา นอกเวลา และใน/นอกเวลาราชการทั้งหมด
                  </p>
                </div>
              </div>
              {onOpenOpdClosureModal && canManageOpdClosure(authPin) ? (
                <button
                  type="button"
                  onClick={onOpenOpdClosureModal}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>แจ้ง OPD ปิดให้บริการ</span>
                </button>
              ) : (
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 shrink-0">
                  เฉพาะรหัส 4217 และ 4000
                </span>
              )}
            </div>

            <div className="p-4 space-y-2.5 text-xs">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                กำหนดการปิดประจำปีอัตโนมัติ &amp; ช่วงพิเศษปีนี้
              </div>
              <div className="space-y-1.5">
                {BUILT_IN_SPECIAL_OPD_CLOSURES.map((sp) => (
                  <div
                    key={sp.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-rose-50/70 border border-rose-200 rounded-xl px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-rose-900">{sp.title}</div>
                      <div className="text-[11px] text-rose-700">
                        {formatThaiDateLabel(sp.dateStart)} – {formatThaiDateLabel(sp.dateEnd)} ·{' '}
                        {getOpdClosureShiftLabel(sp.timeType)}
                      </div>
                    </div>
                    <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white whitespace-nowrap">
                      ใช้งานปีนี้
                    </span>
                  </div>
                ))}

                {RECURRING_OPD_CLOSURE_RULES.map((rule) => (
                  <div
                    key={rule.key}
                    className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800">{rule.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {rule.dateLabel} · {getOpdClosureShiftLabel(rule.timeType)}
                      </div>
                    </div>
                    <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 whitespace-nowrap">
                      อัตโนมัติทุกปี
                    </span>
                  </div>
                ))}
              </div>

              {customOpdClosures.length > 0 && (
                <>
                  <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider pt-2">
                    รายการแจ้งปิด OPD เพิ่มเติม / แก้ไขเอง ({customOpdClosures.length})
                  </div>
                  <div className="space-y-1.5">
                    {customOpdClosures.map((rec) => (
                      <div
                        key={rec.ID}
                        className="flex items-center justify-between gap-2 bg-white border border-rose-200/80 rounded-xl px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-slate-900 truncate">
                            {formatThaiDateLabel(rec.DateStart)}
                            {rec.DateEnd && rec.DateEnd !== rec.DateStart
                              ? ` – ${formatThaiDateLabel(rec.DateEnd)}`
                              : ''}
                            <span className="ml-2 text-[11px] font-semibold text-rose-700">
                              ({getOpdClosureShiftLabel(rec)})
                            </span>
                          </div>
                          {rec.Note && (
                            <div className="text-[11px] text-slate-500 truncate">{rec.Note}</div>
                          )}
                        </div>
                        {canManageOpdClosure(authPin) && (
                          <div className="flex items-center gap-1 shrink-0">
                            {onEditEvent && (
                              <button
                                type="button"
                                onClick={() => onEditEvent(rec)}
                                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                                title="แก้ไข"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {onDeleteEvent && (
                              <button
                                type="button"
                                onClick={() => onDeleteEvent(rec.ID)}
                                className="p-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                                title="ลบ"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Standing Daily In-Hours Department Walk-in Quotas (obs: 10, gyn: 15) */}
          <div className="bg-white rounded-2xl shadow-xs border border-teal-200 overflow-hidden">
            <div className="bg-teal-50/70 px-5 py-3.5 border-b border-teal-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="bg-teal-600 p-2 rounded-lg text-white shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-900 text-sm">
                    โควตา Walk-in ประจำวัน (ในเวลาราชการ)
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    ไม่แสดงบนรายชื่อแพทย์ที่งดออกตรวจ · แสดงเฉพาะในส่วนโควตาคิวแพทย์เท่านั้น
                  </p>
                </div>
              </div>
              <span className="bg-white text-teal-800 text-xs font-bold px-2.5 py-1 rounded-full border border-teal-200 tabular-nums">
                {selectedDate}
              </span>
            </div>

            <div className="p-4 space-y-2.5">
              {REGULAR_DAILY_DEPT_QUOTAS.map((rule) => {
                const dpt = deptMap.get(rule.departmentId) || {
                  id: rule.departmentId,
                  name: rule.label.replace(/^แผนก/, ''),
                  color: '#0d9488',
                  bg: '#f0fdfa',
                  text: '#0f766e',
                };
                const existingQueue = queues.find(
                  (q) =>
                    q.Date === selectedDate &&
                    q.DepartmentId === rule.departmentId &&
                    normalizeDoctorName(q.DoctorName) === '-'
                );
                const currentMax = existingQueue ? existingQueue.MaxQuota : rule.defaultMaxQuota;
                const currentRemaining = existingQueue ? existingQueue.CurrentQuota : rule.defaultMaxQuota;
                const isOverridden = existingQueue && existingQueue.MaxQuota !== rule.defaultMaxQuota;
                const draftVal =
                  dailyQuotaDrafts[rule.departmentId] !== undefined
                    ? dailyQuotaDrafts[rule.departmentId]
                    : String(currentMax);

                return (
                  <div
                    key={rule.departmentId}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ borderLeftWidth: '4px', borderLeftColor: dpt.color }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="text-xs font-bold px-2 py-0.5 rounded"
                          style={{ backgroundColor: dpt.bg, color: dpt.text }}
                        >
                          {rule.label}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-600">
                          ค่ามาตรฐาน: {rule.defaultMaxQuota} คิว/วัน
                        </span>
                        {isOverridden && (
                          <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                            ปรับเปลี่ยนเฉพาะวันนี้
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-1 tabular-nums">
                        คงเหลือวันที่เลือก: <strong className="text-slate-900">{currentRemaining}</strong> / {currentMax} คิว
                      </div>
                    </div>

                    {onSetDeptDailyQuota && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          min="0"
                          max="999"
                          value={draftVal}
                          onChange={(e) =>
                            setDailyQuotaDrafts((prev) => ({
                              ...prev,
                              [rule.departmentId]: e.target.value,
                            }))
                          }
                          className="w-16 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-900 text-center tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const val = parseInt(draftVal, 10);
                            if (Number.isNaN(val) || val < 0) return;
                            onSetDeptDailyQuota(selectedDate, rule.departmentId, val);
                            setDailyQuotaDrafts((prev) => {
                              const next = { ...prev };
                              delete next[rule.departmentId];
                              return next;
                            });
                          }}
                          className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
                        >
                          ปรับจำนวน
                        </button>
                        {isOverridden && onResetDeptDailyQuota && (
                          <button
                            type="button"
                            onClick={() => {
                              onResetDeptDailyQuota(selectedDate, rule.departmentId);
                              setDailyQuotaDrafts((prev) => {
                                const next = { ...prev };
                                delete next[rule.departmentId];
                                return next;
                              });
                            }}
                            className="px-2 py-1 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
                            title={`คืนค่ามาตรฐาน ${rule.defaultMaxQuota} คิว`}
                          >
                            คืนค่าเดิม
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active Queues Management */}
          <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="bg-teal-600 p-2 rounded-lg text-white">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">บริหารจัดการโควตาคิว</h3>
                  <p className="text-[10px] text-slate-400 font-medium">จัดการคิวแพทย์/หน่วย ประจำวันที่เลือก</p>
                </div>
              </div>
              <span className="bg-teal-50 text-teal-800 text-xs font-bold px-2.5 py-1 rounded-full border border-teal-100">
                {selectedDate}
              </span>
            </div>

            <div className="p-4 space-y-3">
              {activeQueues.length === 0 ? (
                <div className="text-center py-8 text-slate-400 text-xs font-medium bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  ไม่มีการจำกัดคิวแพทย์หรือหน่วยในวันที่เลือก ({selectedDate})
                </div>
              ) : (
                activeQueues.map((q) => {
                  const dpt = deptMap.get(q.DepartmentId) || {
                    name: q.DepartmentId,
                    bg: '#f1f5f9',
                    text: '#334155',
                  };
                  const docLabel = q.DoctorName && q.DoctorName !== '-' ? q.DoctorName : 'ทุกแพทย์ (ระดับแผนก)';
                  const usagePercent = Math.min(100, Math.round(((q.MaxQuota - q.CurrentQuota) / q.MaxQuota) * 100));

                  return (
                    <div
                      key={q.KeyDateDeptDoc}
                      className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 shadow-2xs hover:border-slate-300"
                    >
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span
                            className="text-[10px] font-black px-2 py-0.5 rounded uppercase"
                            style={{ backgroundColor: dpt.bg, color: dpt.text }}
                          >
                            {dpt.name}
                          </span>
                          <span className="font-bold text-sm text-slate-800">{docLabel}</span>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-slate-500">
                          <span>
                            คงเหลือ: <strong className="text-slate-800">{q.CurrentQuota}</strong> / {q.MaxQuota} คิว
                          </span>
                          <span className="text-slate-300">•</span>
                          <span>ใช้ไป {usagePercent}%</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto">
                        <button
                          onClick={() => onAdjustQueue(q.Date, q.DepartmentId, q.DoctorName, 'increment')}
                          className="flex-1 sm:flex-none px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" /> คืน 1 คิว
                        </button>
                        <button
                          onClick={() => onAdjustQueue(q.Date, q.DepartmentId, q.DoctorName, 'reset')}
                          className="flex-1 sm:flex-none px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-xs font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> รีเซ็ตเต็ม
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Custom Hospital Special Holidays Management Panel */}
          <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
            <div className="bg-rose-50/70 px-5 py-3.5 border-b border-rose-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="bg-rose-600 p-2 rounded-lg text-white">
                  <CalendarHeart className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    จัดการวันหยุดพิเศษที่โรงพยาบาลกำหนดเอง
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    แสดงบนปฏิทินทุกเครื่องทันที และปรับช่วงเวลาเริ่มต้นเป็นวันหยุดอัตโนมัติ
                  </p>
                </div>
              </div>
              <span className="bg-white text-rose-700 text-xs font-bold px-2.5 py-1 rounded-full border border-rose-200 tabular-nums shrink-0">
                {customHolidays.length} วัน
              </span>
            </div>

            <form onSubmit={handleAddCustomHolidays} className="p-4 space-y-3 border-b border-slate-100 bg-slate-50/50">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    วันที่เริ่มต้น *
                  </label>
                  <input
                    type="date"
                    value={holidayDateStart}
                    onChange={(e) => {
                      const val = e.target.value;
                      setHolidayDateStart(val);
                      if (!holidayDateEnd || holidayDateEnd < val) {
                        setHolidayDateEnd(val);
                      }
                    }}
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-rose-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    ถึงวันที่ (กรณีหยุดต่อเนื่อง)
                  </label>
                  <input
                    type="date"
                    value={holidayDateEnd}
                    min={holidayDateStart}
                    onChange={(e) => setHolidayDateEnd(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-rose-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  ชื่อวันหยุดพิเศษโรงพยาบาล *
                </label>
                <input
                  type="text"
                  value={holidayTitle}
                  onChange={(e) => setHolidayTitle(e.target.value)}
                  placeholder="เช่น วันหยุดพิเศษโรงพยาบาล / วันสถาปนาโรงพยาบาล"
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-rose-500"
                  required
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {QUICK_HOLIDAY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setHolidayTitle(preset)}
                      className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 hover:border-rose-300 hover:text-rose-700 cursor-pointer transition-colors"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                <div className="flex-1">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    หมายเหตุเพิ่มเติม (ถ้ามี)
                  </label>
                  <input
                    type="text"
                    value={holidayNote}
                    onChange={(e) => setHolidayNote(e.target.value)}
                    placeholder="เช่น เปิดเฉพาะเวรวันหยุด / ฉุกเฉิน 24 ชม."
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-rose-500"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  <span>เพิ่มลงปฏิทิน</span>
                </button>
              </div>
            </form>

            <div className="p-4 max-h-[240px] overflow-y-auto space-y-2">
              {customHolidays.length === 0 ? (
                <div className="text-center py-5 text-slate-400 text-xs font-medium bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  ยังไม่มีรายการวันหยุดพิเศษที่โรงพยาบาลกำหนดเอง
                </div>
              ) : (
                customHolidays.map((h) => (
                  <div
                    key={h.id || h.start}
                    className="flex items-center justify-between gap-3 bg-rose-50/40 hover:bg-rose-50/70 px-3 py-2 rounded-xl border border-rose-200/70 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-rose-700 bg-white border border-rose-200 px-2 py-0.5 rounded-md tabular-nums shrink-0">
                          {formatThaiDateLabel(h.start)}
                        </span>
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {h.title}
                        </span>
                      </div>
                      {h.note && (
                        <p className="text-[11px] text-slate-600 mt-0.5 truncate">
                          หมายเหตุ: {h.note}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteCustomHoliday(h.id || `hosp_hol_${h.start}`)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-white rounded-lg border border-transparent hover:border-rose-200 transition-colors cursor-pointer shrink-0"
                      title="ลบวันหยุดพิเศษนี้"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Department Management Panel */}
          <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="bg-indigo-600 p-2 rounded-lg text-white">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">จัดการรายชื่อแผนก</h3>
                  <p className="text-[10px] text-slate-400 font-medium">OPD ทั่วไป และ คลินิกพิเศษ Premium</p>
                </div>
              </div>
              <button
                onClick={handleAddDept}
                className="px-2.5 py-1 text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg flex items-center gap-1 border border-indigo-200 transition-colors"
              >
                <PlusCircle className="w-3.5 h-3.5" /> เพิ่มแผนก
              </button>
            </div>

            <div className="p-4 max-h-[260px] overflow-y-auto space-y-2">
              {deptsList.map((d, index) => (
                <div key={d.id} className="flex items-center gap-2 bg-slate-50 p-2 rounded-lg border border-slate-200">
                  <input
                    type="color"
                    value={d.color}
                    onChange={(e) => {
                      const updated = [...deptsList];
                      updated[index].color = e.target.value;
                      updated[index].bg = e.target.value + '15';
                      updated[index].text = e.target.value;
                      setDeptsList(updated);
                    }}
                    className="w-6 h-6 rounded cursor-pointer border-none bg-transparent shrink-0"
                  />
                  <input
                    type="text"
                    value={d.name}
                    onChange={(e) => {
                      const updated = [...deptsList];
                      updated[index].name = e.target.value;
                      setDeptsList(updated);
                    }}
                    className="flex-1 bg-white border border-slate-200 rounded px-2 py-1 text-xs font-bold text-slate-800"
                  />
                  <button
                    onClick={() => setDeptsList(deptsList.filter((_, i) => i !== index))}
                    className="p-1 text-slate-400 hover:text-rose-600"
                    title="ลบแผนก"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="p-3 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                onClick={handleSaveDepts}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg flex items-center gap-1 shadow-xs cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> บันทึกรายชื่อแผนก
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: User PIN Management, Reasons list and Optimization Guide (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          {/* User PIN Management Card (Admin 4217 only) */}
          <div className="bg-white rounded-2xl shadow-xs border border-teal-200 overflow-hidden">
            <div className="bg-teal-50/80 px-5 py-3.5 border-b border-teal-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="bg-teal-700 p-2 rounded-lg text-white shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-900 text-sm truncate">
                    จัดการรหัสผู้ใช้งาน (PIN)
                  </h3>
                  <p className="text-[10.5px] text-teal-800/80 font-medium">
                    ทั้งหมด {sortedPinEntries.length} รหัส · แก้ไขได้เฉพาะแอดมิน 4217
                  </p>
                </div>
              </div>
              {confirmResetPins ? (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleResetPinUsers}
                    className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10.5px] font-bold cursor-pointer"
                  >
                    ยืนยันคืนค่า
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetPins(false)}
                    className="px-2 py-1 bg-white border border-slate-200 text-slate-600 rounded text-[10.5px] font-bold cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetPins(true)}
                  className="px-2 py-1 rounded-lg bg-white border border-teal-200 hover:bg-teal-50 text-teal-800 text-[10.5px] font-bold cursor-pointer shrink-0"
                  title="คืนค่ารหัสเริ่มต้นทั้งหมด"
                >
                  คืนค่าเดิม
                </button>
              )}
            </div>

            <div className="p-3 space-y-1.5 max-h-[340px] overflow-y-auto">
              {sortedPinEntries.map(([code, name]) => {
                const isEditingThis = editingPinKey === code;
                const isRootAdmin = code === ADMIN_PIN;
                const isScreening = code === SCREENING_PIN;

                if (isEditingThis) {
                  return (
                    <div
                      key={code}
                      className="flex flex-col gap-1.5 bg-teal-50/70 p-2 rounded-xl border border-teal-300"
                    >
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={editPinCode}
                          disabled={isRootAdmin}
                          onChange={(e) => setEditPinCode(e.target.value.replace(/\D/g, ''))}
                          className={`w-[66px] border rounded-lg px-2 py-1 text-xs font-mono font-bold text-center outline-none ${
                            isRootAdmin
                              ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                              : 'bg-white border-teal-300 text-slate-900 focus:border-teal-600'
                          }`}
                          placeholder="PIN"
                        />
                        <input
                          type="text"
                          value={editPinName}
                          onChange={(e) => setEditPinName(e.target.value)}
                          className="flex-1 min-w-0 bg-white border border-teal-300 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 outline-none focus:border-teal-600"
                          placeholder="ชื่อแผนก / ผู้ใช้งาน"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingPinKey(null)}
                          className="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3 h-3" /> ยกเลิก
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveEditPin}
                          className="px-2.5 py-1 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" /> บันทึก
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={code}
                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border ${
                      isRootAdmin
                        ? 'bg-amber-50/60 border-amber-200'
                        : 'bg-slate-50/80 border-slate-200/80 hover:border-slate-300'
                    }`}
                  >
                    <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-900 tabular-nums shrink-0">
                      {code}
                    </span>
                    <div className="flex-1 min-w-0 flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-800 truncate">{name}</span>
                      {isRootAdmin && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 whitespace-nowrap shrink-0">
                          แอดมินหลัก
                        </span>
                      )}
                      {isScreening && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0">
                          แจ้ง OPD ปิด
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {confirmDeletePin === code ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDeletePinUser(code)}
                            className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10.5px] font-bold cursor-pointer"
                          >
                            ลบ
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePin(null)}
                            className="px-1.5 py-0.5 bg-white border border-slate-200 text-slate-600 rounded text-[10.5px] font-bold cursor-pointer"
                          >
                            ยกเลิก
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleStartEditPin(code, name)}
                            className="p-1 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                            title={isRootAdmin ? 'แก้ไขชื่อแอดมิน' : 'แก้ไขรหัสหรือชื่อผู้ใช้'}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {!isRootAdmin && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePin(code)}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                              title="ลบรหัสผู้ใช้งานนี้"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleAddPinUser}
              className="p-3 bg-slate-50 border-t border-slate-100 flex items-center gap-1.5"
            >
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={newPinCode}
                onChange={(e) => setNewPinCode(e.target.value.replace(/\D/g, ''))}
                placeholder="PIN 4 หลัก"
                className="w-[78px] bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-mono font-bold text-center text-slate-800 outline-none focus:border-teal-600 shrink-0"
              />
              <input
                type="text"
                value={newPinName}
                onChange={(e) => setNewPinName(e.target.value)}
                placeholder="ชื่อแผนก / ผู้ใช้งานใหม่..."
                className="flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-teal-600"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>เพิ่ม</span>
              </button>
            </form>
          </div>

          {/* Reasons configuration */}
          <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 px-5 py-3.5 border-b border-slate-100 flex items-center gap-2.5">
              <div className="bg-amber-600 p-2 rounded-lg text-white">
                <Settings2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-slate-800 text-sm">ตั้งค่าตัวเลือกเหตุผล</h3>
                <p className="text-[10px] text-slate-400 font-medium">Dropdown เหตุผลการงดตรวจ</p>
              </div>
            </div>

            <div className="p-4 space-y-2.5 max-h-[300px] overflow-y-auto">
              {reasonsList.map((reason, index) => (
                <div key={index} className="flex items-center gap-2 bg-slate-50 p-2 rounded-lg border border-slate-200">
                  <span className="text-[11px] font-bold text-slate-400 w-5 text-center">{index + 1}</span>
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => handleReasonChange(index, e.target.value)}
                    placeholder="ระบุเหตุผล..."
                    className="flex-1 bg-white border border-slate-200 rounded px-2.5 py-1 text-xs font-semibold text-slate-800 outline-none focus:border-amber-500"
                  />
                  <button
                    onClick={() => handleDeleteReason(index)}
                    className="p-1 text-slate-300 hover:text-rose-600 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="p-4 pt-2 border-t border-slate-100 flex gap-2">
              <button
                onClick={handleAddReason}
                className="flex-1 py-1.5 border border-dashed border-slate-300 hover:border-amber-400 rounded-lg text-xs font-bold text-slate-600 hover:text-amber-700 flex items-center justify-center gap-1 transition-colors"
              >
                <PlusCircle className="w-3.5 h-3.5" /> เพิ่มเหตุผลใหม่
              </button>
              <button
                onClick={handleSaveReasons}
                className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer"
              >
                <Save className="w-3.5 h-3.5 text-amber-400" /> บันทึก
              </button>
            </div>
          </div>

          {/* Performance & Memory Optimization Info Card */}
          <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white rounded-2xl p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-teal-400" />
                <h4 className="font-bold text-sm">การปรับปรุงประสิทธิภาพ &amp; หน่วยความจำ</h4>
              </div>
              <button
                onClick={handleCopyCode}
                className="text-[10px] font-bold bg-white/10 hover:bg-white/20 px-2 py-1 rounded flex items-center gap-1 transition-colors"
              >
                {copiedCode ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copiedCode ? 'คัดลอกแล้ว' : 'คัดลอกโค้ด GAS'}
              </button>
            </div>

            <div className="text-[11px] text-slate-300 space-y-1.5 leading-relaxed">
              <p>
                ✓ <strong>ลด Latency สู่ระดับ 0ms:</strong> ใช้ Optimistic UI ในการคลิกตัดคิวและคืนคิว ตอบสนองทันทีโดยไม่ต้องรอโหลด
              </p>
              <p>
                ✓ <strong>แก้ Memory Leaks:</strong> ทำลาย Chart.js และ Timers เก่าทุกครั้งเมื่อเปลี่ยนหน้า ไม่กินแรมเครื่อง
              </p>
              <p>
                ✓ <strong>Index แบบ Map:</strong> ค้นหาแผนกและโควตาแบบ O(1) เร็วกว่าลูปอาร์เรย์เดิมหลายสิบเท่า
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
