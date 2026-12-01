import React, { useMemo, useState, useEffect } from 'react';
import {
  CalendarDays,
  Clock,
  AlertCircle,
  FileText,
  ChevronLeft,
  ChevronRight,
  Plus,
  Minus,
  Smile,
  Filter,
  Calendar,
  ClipboardList,
  Search,
  Edit3,
  ShieldCheck,
  SlidersHorizontal,
  BarChart2,
  List,
  Settings,
  Share2,
  UserRound,
  Building2,
  Ban,
  AlertTriangle,
  X,
  Lock,
  RefreshCw,
  Menu,
  Cloud,
} from 'lucide-react';
import { AbsenceRecord, Department, QueueRecord, HolidayItem } from '../types';
import {
  normalizeTimeType,
  normalizeDoctorName,
  getOperationalToday,
  matchesTimeFilter,
  TIME_SHIFT_FILTER_OPTIONS,
  type TimeShiftFilter,
} from '../utils/absence-logic';

interface CalendarViewProps {
  events: AbsenceRecord[];
  departments: Department[];
  deptMap: Map<string, Department>;
  queues: QueueRecord[];
  holidays: HolidayItem[];
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  onOpenEventDetail: (event: AbsenceRecord) => void;
  onEditEvent?: (event: AbsenceRecord) => void;
  onOpenAddModal?: () => void;
  onOpenQuotaModal?: (deptId: string) => void;
  onDeductQueue: (date: string, deptId: string, doctorName: string) => void;
  onRestoreQueue: (date: string, deptId: string, doctorName: string) => void;
  onCancelQueue?: (date: string, deptId: string, doctorName: string) => void;
  onSelectView?: (view: string) => void;
  onOpenGoogleModal?: () => void;
  onShareLink?: () => void;
  authPin: string;
  authName?: string;
  onOpenPinLogin?: () => void;
  onPinLogout?: () => void;
  onSyncWorkspace?: () => void;
  isSyncing?: boolean;
  hasCloudSync?: boolean;
}

const MONTH_NAMES_THAI = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const SHORT_MONTHS_THAI = [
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

const SHORT_DAYS_THAI = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const FULL_DAYS_THAI = ['วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'];

export const CalendarView: React.FC<CalendarViewProps> = ({
  events,
  departments,
  deptMap,
  queues,
  holidays,
  selectedDate,
  onSelectDate,
  onOpenEventDetail,
  onEditEvent,
  onOpenAddModal,
  onOpenQuotaModal,
  onDeductQueue,
  onRestoreQueue,
  onSelectView,
  onOpenGoogleModal,
  onShareLink,
  authPin,
  authName,
  onOpenPinLogin,
  onPinLogout,
  onSyncWorkspace,
  isSyncing,
  hasCloudSync,
}) => {
  // Mobile / Tablet Tab view mode: defaults to 'agenda-quota' so daily agenda & quotas appear FIRST
  const [mobileTab, setMobileTab] = useState<'agenda-quota' | 'calendar'>('agenda-quota');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);

  // Shared live search query, department filter & time-shift filter
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedDeptFilter, setSelectedDeptFilter] = useState<string>('all');
  const [selectedTimeFilter, setSelectedTimeFilter] = useState<TimeShiftFilter>('all');

  // Calendar month navigation state
  const [currentMonthDate, setCurrentMonthDate] = useState<Date>(() => {
    const [y, m] = selectedDate.split('-').map(Number);
    return new Date(y, (m || 1) - 1, 1);
  });

  // Sync displayed calendar month when selectedDate shifts to a different month
  useEffect(() => {
    const [sy, sm] = selectedDate.split('-').map(Number);
    if (sy && sm) {
      setCurrentMonthDate((prev) => {
        if (prev.getFullYear() === sy && prev.getMonth() === sm - 1) return prev;
        return new Date(sy, sm - 1, 1);
      });
    }
  }, [selectedDate]);

  const year = currentMonthDate.getFullYear();
  const month = currentMonthDate.getMonth();
  const operationalToday = getOperationalToday();

  const handlePrevMonth = () => {
    setCurrentMonthDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentMonthDate(new Date(year, month + 1, 1));
  };

  const handleTodayClick = () => {
    const todayStr = getOperationalToday();
    const [ty, tm] = todayStr.split('-').map(Number);
    setCurrentMonthDate(new Date(ty, tm - 1, 1));
    onSelectDate(todayStr);
  };

  // Formatters
  const formatThaiDate = (dStr: string) => {
    if (!dStr) return '';
    const [y, mon, d] = dStr.split('-').map(Number);
    return `${d} ${SHORT_MONTHS_THAI[mon - 1]} ${y + 543}`;
  };

  const formatThaiNumericDate = (dStr: string) => {
    if (!dStr) return '';
    const [y, mon, d] = dStr.split('-').map(Number);
    return `${String(d).padStart(2, '0')}/${String(mon).padStart(2, '0')}/${y + 543}`;
  };

  const getThaiDayOfWeek = (dStr: string) => {
    if (!dStr) return '';
    const [y, mon, d] = dStr.split('-').map(Number);
    const dt = new Date(y, mon - 1, d);
    return FULL_DAYS_THAI[dt.getDay()];
  };

  // 7-Day Week Date Strip centered around selectedDate (2 days before + selectedDate + 4 days after)
  const weekStripDays = useMemo(() => {
    const [sy, sm, sd] = selectedDate.split('-').map(Number);
    const list: Array<{
      dateStr: string;
      shortDay: string;
      dayNum: number;
      shortMonth: string;
      buddhistYear: number;
      isToday: boolean;
      isSelected: boolean;
    }> = [];
    for (let offset = -1; offset <= 5; offset++) {
      const dt = new Date(Date.UTC(sy, sm - 1, sd + offset));
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth() + 1;
      const d = dt.getUTCDate();
      const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      list.push({
        dateStr,
        shortDay: SHORT_DAYS_THAI[dt.getUTCDay()],
        dayNum: d,
        shortMonth: SHORT_MONTHS_THAI[m - 1],
        buddhistYear: y + 543,
        isToday: dateStr === operationalToday,
        isSelected: dateStr === selectedDate,
      });
    }
    return list;
  }, [selectedDate, operationalToday]);

  // Build monthly grid days
  const calendarDays = useMemo(() => {
    const firstDayIndex = new Date(year, month, 1).getDay();
    const lastDate = new Date(year, month + 1, 0).getDate();
    const prevLastDate = new Date(year, month, 0).getDate();

    const days: Array<{
      dateStr: string;
      dayNumber: number;
      isCurrentMonth: boolean;
      isSat: boolean;
      isSun: boolean;
    }> = [];

    const pad = (n: number) => String(n).padStart(2, '0');

    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const d = prevLastDate - i;
      const prevM = month === 0 ? 12 : month;
      const prevY = month === 0 ? year - 1 : year;
      const dateStr = `${prevY}-${pad(prevM)}-${pad(d)}`;
      const dayOfWeek = new Date(prevY, prevM - 1, d).getDay();
      days.push({
        dateStr,
        dayNumber: d,
        isCurrentMonth: false,
        isSat: dayOfWeek === 6,
        isSun: dayOfWeek === 0,
      });
    }

    for (let d = 1; d <= lastDate; d++) {
      const dateStr = `${year}-${pad(month + 1)}-${pad(d)}`;
      const dayOfWeek = new Date(year, month, d).getDay();
      days.push({
        dateStr,
        dayNumber: d,
        isCurrentMonth: true,
        isSat: dayOfWeek === 6,
        isSun: dayOfWeek === 0,
      });
    }

    const remaining = (7 - (days.length % 7)) % 7;
    for (let d = 1; d <= remaining; d++) {
      const nextM = month === 11 ? 1 : month + 2;
      const nextY = month === 11 ? year + 1 : year;
      const dateStr = `${nextY}-${pad(nextM)}-${pad(d)}`;
      const dayOfWeek = new Date(nextY, nextM - 1, d).getDay();
      days.push({
        dateStr,
        dayNumber: d,
        isCurrentMonth: false,
        isSat: dayOfWeek === 6,
        isSun: dayOfWeek === 0,
      });
    }

    return days;
  }, [year, month]);

  // Filtered events for calendar dot indicators
  const filteredEventsForCalendar = useMemo(() => {
    return events.filter((e) => {
      if (selectedDeptFilter !== 'all' && e.DepartmentId !== selectedDeptFilter) return false;
      if (!matchesTimeFilter(e, selectedTimeFilter)) return false;
      return true;
    });
  }, [events, selectedDeptFilter, selectedTimeFilter]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, AbsenceRecord[]>();
    for (const evt of filteredEventsForCalendar) {
      const start = evt.DateStart;
      const end = evt.DateEnd || evt.DateStart;
      const [sy, sm, sd] = start.split('-').map(Number);
      const [ey, em, ed] = end.split('-').map(Number);
      const cur = new Date(Date.UTC(sy, sm - 1, sd));
      const stop = new Date(Date.UTC(ey, em - 1, ed));

      while (cur <= stop) {
        const y = cur.getUTCFullYear();
        const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
        const d = String(cur.getUTCDate()).padStart(2, '0');
        const key = `${y}-${m}-${d}`;
        let list = map.get(key);
        if (!list) {
          list = [];
          map.set(key, list);
        }
        list.push(evt);
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }
    return map;
  }, [filteredEventsForCalendar]);

  const holidaysByDate = useMemo(() => {
    const map = new Map<string, HolidayItem>();
    for (const h of holidays) {
      map.set(h.start, h);
    }
    return map;
  }, [holidays]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  // Active queues for selectedDate (deterministically sorted so cards NEVER shift on -1/+1)
  const activeQueues = useMemo(() => {
    const map = new Map<string, QueueRecord>();

    for (const q of queues) {
      if (q.Date !== selectedDate) continue;
      if (selectedDeptFilter !== 'all' && q.DepartmentId !== selectedDeptFilter) continue;
      if (selectedTimeFilter !== 'all') {
        const matchingEvts = events.filter((e) => {
          const inRange = e.DateStart <= q.Date && (e.DateEnd || e.DateStart) >= q.Date;
          const sameDept = e.DepartmentId === q.DepartmentId;
          const sameDoc =
            !q.DoctorName ||
            q.DoctorName === '-' ||
            normalizeDoctorName(e.DoctorName) === normalizeDoctorName(q.DoctorName);
          return inRange && sameDept && sameDoc;
        });
        if (!matchingEvts.some((evt) => matchesTimeFilter(evt, selectedTimeFilter))) {
          continue;
        }
      }
      const key = `${q.Date}_${q.DepartmentId}_${normalizeDoctorName(q.DoctorName)}`;
      if (!map.has(key)) {
        map.set(key, q);
      } else {
        const existing = map.get(key)!;
        if (q.CurrentQuota < existing.CurrentQuota) {
          map.set(key, q);
        } else if (existing.CurrentQuota < q.CurrentQuota) {
          // preserve counted quota
        } else if (q.MaxQuota > existing.MaxQuota) {
          map.set(key, q);
        }
      }
    }

    for (const evt of events) {
      const inRange = evt.DateStart <= selectedDate && (evt.DateEnd || evt.DateStart) >= selectedDate;
      if (!inRange) continue;
      if (selectedDeptFilter !== 'all' && evt.DepartmentId !== selectedDeptFilter) continue;
      if (!matchesTimeFilter(evt, selectedTimeFilter)) continue;

      const isWalkIn =
        evt.Reason === 'จำกัดเคส walk-in' ||
        evt.Reason === 'ระบบโควตา Walk-in' ||
        Boolean(evt.WalkInQuota && Number(evt.WalkInQuota) > 0);
      if (!isWalkIn) continue;

      const normDoc = normalizeDoctorName(evt.DoctorName);
      const key = `${selectedDate}_${evt.DepartmentId}_${normDoc}`;

      if (!map.has(key)) {
        const quotaLimit =
          evt.WalkInQuota && Number(evt.WalkInQuota) > 0 ? Number(evt.WalkInQuota) : 8;
        map.set(key, {
          KeyDateDeptDoc: key,
          Date: selectedDate,
          DepartmentId: evt.DepartmentId,
          DoctorName: evt.DoctorName || '-',
          MaxQuota: quotaLimit,
          CurrentQuota: quotaLimit,
          LastUpdatedBy: evt.UpdatedBy || 'ระบบโควตา',
        });
      }
    }

    let list = Array.from(map.values()).sort((a, b) => {
      const orderA = deptMap.get(a.DepartmentId)?.order ?? 999;
      const orderB = deptMap.get(b.DepartmentId)?.order ?? 999;
      if (orderA !== orderB) return orderA - orderB;

      const deptCmp = a.DepartmentId.localeCompare(b.DepartmentId, 'th');
      if (deptCmp !== 0) return deptCmp;

      const docA = normalizeDoctorName(a.DoctorName);
      const docB = normalizeDoctorName(b.DoctorName);
      const docCmp = docA.localeCompare(docB, 'th');
      if (docCmp !== 0) return docCmp;

      return a.KeyDateDeptDoc.localeCompare(b.KeyDateDeptDoc, 'th');
    });

    if (normalizedQuery) {
      list = list.filter((q) => {
        const dptName = deptMap.get(q.DepartmentId)?.name || q.DepartmentId;
        return (
          q.DoctorName.toLowerCase().includes(normalizedQuery) ||
          dptName.toLowerCase().includes(normalizedQuery)
        );
      });
    }

    return list;
  }, [queues, selectedDate, selectedDeptFilter, selectedTimeFilter, events, deptMap, normalizedQuery]);

  const defaultTrackedDeptIds = ['internal', 'surgery', 'pediatric', 'obs', 'ortho', 'cardio'];

  const normalTrackedDeptIds = useMemo(() => {
    return defaultTrackedDeptIds.filter((deptId) => {
      if (selectedDeptFilter !== 'all' && deptId !== selectedDeptFilter) return false;
      if (activeQueues.some((q) => q.DepartmentId === deptId)) return false;
      const dpt = deptMap.get(deptId);
      if (!dpt) return false;
      if (normalizedQuery) {
        return dpt.name.toLowerCase().includes(normalizedQuery);
      }
      return true;
    });
  }, [activeQueues, selectedDeptFilter, deptMap, normalizedQuery]);

  // Daily agenda events filtered by selectedDate, department, time shift, and live search query
  const agendaEvents = useMemo(() => {
    return events
      .filter((e) => {
        const inRange = e.DateStart <= selectedDate && (e.DateEnd || e.DateStart) >= selectedDate;
        if (!inRange) return false;
        if (selectedDeptFilter !== 'all' && e.DepartmentId !== selectedDeptFilter) return false;
        if (!matchesTimeFilter(e, selectedTimeFilter)) return false;
        if (normalizedQuery) {
          const dptName = deptMap.get(e.DepartmentId)?.name || e.DepartmentId;
          const haystack = `${e.DoctorName} ${dptName} ${e.Specialty || ''} ${e.Reason} ${e.Note || ''}`.toLowerCase();
          return haystack.includes(normalizedQuery);
        }
        return true;
      })
      .sort((a, b) => {
        const orderA = deptMap.get(a.DepartmentId)?.order ?? 999;
        const orderB = deptMap.get(b.DepartmentId)?.order ?? 999;
        if (orderA !== orderB) return orderA - orderB;
        return (a.DoctorName || '').localeCompare(b.DoctorName || '', 'th');
      });
  }, [events, selectedDate, selectedDeptFilter, selectedTimeFilter, normalizedQuery, deptMap]);

  // Year options for Buddhist Era dropdown
  const yearOptions = useMemo(() => {
    const baseYear = new Date().getFullYear();
    const years: number[] = [];
    for (let y = baseYear - 2; y <= baseYear + 3; y++) {
      years.push(y);
    }
    return years;
  }, []);

  // Reusable Mini Calendar Card (used in PC Left Sidebar & Mobile Tab 2)
  const renderCalendarCard = (compact: boolean) => (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
          <CalendarDays className="w-4 h-4 text-[#0d5c54]" />
          <span>ปฏิทินเลือกวัน</span>
        </div>
        {holidaysByDate.get(selectedDate) && (
          <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md truncate max-w-[115px]">
            🎌 วันหยุด
          </span>
        )}
      </div>

      {/* Month & Buddhist Year Dropdown Selector */}
      <div className="flex items-center justify-between gap-1 mb-3">
        <button
          type="button"
          onClick={handlePrevMonth}
          className="w-8 h-8 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 active:scale-95 cursor-pointer shrink-0"
          title="เดือนก่อนหน้า"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-1.5 min-w-0 flex-1 justify-center">
          <select
            value={month}
            onChange={(e) => setCurrentMonthDate(new Date(year, Number(e.target.value), 1))}
            className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 outline-none focus:border-[#0d5c54] cursor-pointer max-w-[96px] truncate"
          >
            {MONTH_NAMES_THAI.map((mName, idx) => (
              <option key={mName} value={idx}>
                {mName}
              </option>
            ))}
          </select>

          <select
            value={year}
            onChange={(e) => setCurrentMonthDate(new Date(Number(e.target.value), month, 1))}
            className="bg-[#e6f4f1] border border-[#b7dfd7] rounded-lg px-2 py-1 text-xs font-bold text-[#0d5c54] outline-none cursor-pointer tabular-nums"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                พ.ศ. {y + 543}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={handleNextMonth}
          className="w-8 h-8 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 active:scale-95 cursor-pointer shrink-0"
          title="เดือนถัดไป"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Weekday Headers */}
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold py-1.5 border-b border-slate-100">
        <div className="text-rose-500">อา</div>
        <div className="text-slate-500">จ</div>
        <div className="text-slate-500">อ</div>
        <div className="text-slate-500">พ</div>
        <div className="text-slate-500">พฤ</div>
        <div className="text-slate-500">ศ</div>
        <div className="text-indigo-500">ส</div>
      </div>

      {/* Day Grid */}
      <div className={`grid grid-cols-7 gap-1 pt-1.5 ${compact ? '' : 'gap-1.5'}`}>
        {calendarDays.map((cell) => {
          const dayEvents = eventsByDate.get(cell.dateStr) || [];
          const holiday = holidaysByDate.get(cell.dateStr);
          const isSelected = cell.dateStr === selectedDate;
          const isToday = cell.dateStr === operationalToday;
          const hasWalkInEvent = dayEvents.some(
            (e) =>
              e.Reason === 'จำกัดเคส walk-in' ||
              e.Reason === 'ระบบโควตา Walk-in' ||
              Boolean(e.WalkInQuota && Number(e.WalkInQuota) > 0)
          );

          return (
            <button
              key={cell.dateStr}
              type="button"
              onClick={() => onSelectDate(cell.dateStr)}
              title={
                holiday
                  ? `${formatThaiDate(cell.dateStr)} — ${holiday.title}`
                  : `${formatThaiDate(cell.dateStr)}${dayEvents.length > 0 ? ` (${dayEvents.length} รายการ)` : ''}`
              }
              className={`relative flex flex-col items-center justify-center rounded-lg transition-all cursor-pointer tabular-nums ${
                compact ? 'h-9 text-xs' : 'h-11 sm:h-12 text-xs sm:text-sm'
              } ${
                isSelected
                  ? 'bg-[#0d5c54] text-white font-bold shadow-xs'
                  : isToday
                  ? 'bg-[#e6f4f1] text-[#0d5c54] font-bold ring-1 ring-[#0d5c54]/40'
                  : holiday
                  ? 'bg-rose-50 text-rose-700 font-bold hover:bg-rose-100'
                  : cell.isCurrentMonth
                  ? cell.isSun
                    ? 'text-rose-500 font-semibold hover:bg-slate-100'
                    : cell.isSat
                    ? 'text-indigo-600 font-semibold hover:bg-slate-100'
                    : 'text-slate-800 font-semibold hover:bg-slate-100'
                  : 'text-slate-300 font-normal hover:bg-slate-50'
              }`}
            >
              <span>{cell.dayNumber}</span>
              {dayEvents.length > 0 && (
                <span
                  className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                    isSelected
                      ? 'bg-white'
                      : hasWalkInEvent
                      ? 'bg-[#0d5c54]'
                      : 'bg-rose-500'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Footer Today Jump */}
      <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-slate-100">
        <span className="text-[11px] font-medium text-slate-500">ปฏิทินปี พ.ศ.</span>
        <button
          type="button"
          onClick={handleTodayClick}
          className="px-2.5 py-1 rounded-lg bg-[#e6f4f1] hover:bg-[#d6ede8] border border-[#b7dfd7] text-[#0d5c54] text-[11px] font-bold cursor-pointer tabular-nums transition-colors"
        >
          วันนี้ ({formatThaiNumericDate(operationalToday)})
        </button>
      </div>
    </div>
  );

  // Reusable Quota Card matching the attached mockup
  const renderQuotaCard = (q: QueueRecord) => {
    const dpt = deptMap.get(q.DepartmentId) || {
      name: q.DepartmentId,
      color: '#0d5c54',
      bg: '#e6f4f1',
      text: '#0d5c54',
    };
    const currentQ = q.CurrentQuota;
    const maxQ = q.MaxQuota || 1;
    const isFull = currentQ === 0;
    const fillPercent = Math.max(0, Math.min(100, Math.round((currentQ / maxQ) * 100)));

    const docLabel =
      q.DoctorName && q.DoctorName.trim() !== '' && q.DoctorName !== '-'
        ? q.DoctorName
        : `ระดับแผนก`;

    const matchingEvt = events.find((e) => {
      const inRange = e.DateStart <= q.Date && (e.DateEnd || e.DateStart) >= q.Date;
      const sameDept = e.DepartmentId === q.DepartmentId;
      const sameDoc =
        !q.DoctorName ||
        q.DoctorName === '-' ||
        normalizeDoctorName(e.DoctorName) === normalizeDoctorName(q.DoctorName);
      return inRange && sameDept && sameDoc;
    });

    const deptDisplayLabel =
      matchingEvt?.Specialty && matchingEvt.Specialty !== 'ทั่วไป'
        ? `${dpt.name}-${matchingEvt.Specialty}`
        : dpt.name;

    return (
      <div
        key={q.KeyDateDeptDoc}
        className={`rounded-2xl border overflow-hidden transition-colors select-none ${
          isFull
            ? 'border-rose-300 bg-rose-50/40'
            : 'border-slate-200/90 bg-white hover:border-slate-300'
        }`}
      >
        {/* Top Dept & Doctor Header Strip */}
        <div
          onClick={() => matchingEvt && onOpenEventDetail(matchingEvt)}
          className={`px-3.5 py-2 flex items-center justify-between gap-2 ${
            matchingEvt ? 'cursor-pointer' : ''
          } ${isFull ? 'bg-rose-100/80 text-rose-900' : 'bg-slate-100/80 text-slate-800'}`}
          title={matchingEvt ? 'คลิกเพื่อดูรายละเอียดและแก้ไข/ยกเลิกรายการ' : undefined}
        >
          <span className="text-xs font-bold truncate">
            แผนก {deptDisplayLabel}
            {docLabel !== 'ระดับแผนก' ? ` / ${docLabel}` : ''}
          </span>
        </div>

        {/* Body: Big Fraction + [-][+] Touch Buttons + Progress Bar */}
        <div className="p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-1 tabular-nums">
              <span
                className={`text-3xl font-black leading-none tracking-tight ${
                  isFull ? 'text-rose-600' : 'text-[#0d5c54]'
                }`}
              >
                {currentQ}
              </span>
              <span className="text-lg font-bold text-slate-700">/ {maxQ} คิว</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onDeductQueue(q.Date, q.DepartmentId, q.DoctorName)}
                className={`w-10 h-10 flex items-center justify-center rounded-xl border font-bold active:scale-95 transition-all cursor-pointer ${
                  isFull
                    ? 'border-rose-200 bg-white text-rose-400 hover:bg-rose-50'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:border-[#0d5c54]'
                }`}
                title="ตัดคิว (-1 เคส)"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onRestoreQueue(q.Date, q.DepartmentId, q.DoctorName)}
                className={`w-10 h-10 flex items-center justify-center rounded-xl border font-bold active:scale-95 transition-all cursor-pointer ${
                  isFull
                    ? 'border-rose-600 bg-rose-600 text-white hover:bg-rose-700'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-[#e6f4f1] hover:border-[#0d5c54] hover:text-[#0d5c54]'
                }`}
                title="คืนคิว (+1 เคส)"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mt-3">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                isFull ? 'bg-rose-500' : 'bg-[#0d5c54]'
              }`}
              style={{ width: `${isFull ? 100 : fillPercent}%` }}
            />
          </div>

          {/* Footer Meta Row */}
          <div className="flex items-center justify-between gap-2 mt-2 text-[11px] font-medium text-slate-600">
            <span className={isFull ? 'text-rose-700 font-bold' : ''}>
              {isFull ? `จำกัด ${maxQ} คิว (เต็ม)` : `คงเหลือ ${currentQ} จาก ${maxQ} คิว`}
            </span>
            {matchingEvt && (
              <button
                type="button"
                onClick={() => onOpenEventDetail(matchingEvt)}
                className="text-slate-600 hover:text-[#0d5c54] font-semibold cursor-pointer truncate"
              >
                โควตา Walk-in: {maxQ} เคส
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  // Reusable Normal Unlimited Department Card
  const renderNormalDeptCard = (deptId: string) => {
    const dpt = deptMap.get(deptId);
    if (!dpt) return null;
    return (
      <div
        key={deptId}
        className="rounded-2xl border border-emerald-200/80 bg-white overflow-hidden"
      >
        <div className="bg-emerald-50/80 px-3.5 py-1.5 text-xs font-bold text-emerald-950 truncate">
          แผนก {dpt.name}
        </div>
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-bold text-slate-800 leading-tight">เปิดปกติ</div>
            <div className="text-[11px] text-slate-500">(ไม่ต้องจำกัดคิว)</div>
          </div>
          {onOpenQuotaModal && (
            <button
              type="button"
              onClick={() => onOpenQuotaModal(deptId)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-bold text-slate-700 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
              <span>จัดการโควตา</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  // Reusable Daily Agenda Card matching the attached mockup
  const renderAgendaCard = (evt: AbsenceRecord) => {
    const dpt = deptMap.get(evt.DepartmentId) || {
      name: evt.DepartmentId,
      color: '#64748b',
      bg: '#f8fafc',
      text: '#334155',
    };

    const specLabel =
      evt.Specialty && evt.Specialty !== 'ทั่วไป' && evt.Specialty !== '-'
        ? `-${evt.Specialty}`
        : '';
    const deptDisplayName = `${dpt.name}${specLabel}`;

    const shift = normalizeTimeType(evt);
    const shiftLabel =
      shift === 'out'
        ? 'นอกเวลา'
        : shift === 'out_weekend'
        ? 'นอกเวลา-เสาร์อาทิตย์'
        : shift === 'both'
        ? 'ในเวลา / นอกเวลา'
        : 'ในเวลา';
    const shiftHoursTooltip =
      shift === 'out'
        ? 'นอกเวลาราชการ จ.-ศ. (16:00 - 20:00 น.)'
        : shift === 'out_weekend'
        ? 'นอกเวลาราชการ ส.-อา. (08:00 - 12:00 น.)'
        : shift === 'both'
        ? 'ทั้งในและนอกเวลาราชการ (08:00 - 20:00 น.)'
        : 'ในเวลาราชการปกติ (08:00 - 16:00 น.)';
    const shiftBadgeClass =
      shift === 'out_weekend'
        ? 'bg-purple-50 text-purple-800 border-purple-200/80'
        : shift === 'out'
        ? 'bg-indigo-50 text-indigo-800 border-indigo-200/80'
        : shift === 'both'
        ? 'bg-sky-50 text-sky-800 border-sky-200/80'
        : 'bg-slate-100 text-slate-700 border-slate-200/70';

    const isWalkIn =
      evt.Reason === 'จำกัดเคส walk-in' ||
      evt.Reason === 'ระบบโควตา Walk-in' ||
      Boolean(evt.WalkInQuota && Number(evt.WalkInQuota) > 0);
    const isClinicClosed = evt.Reason === 'คลินิกปิดให้บริการ';
    const isUrgentOrStop =
      isClinicClosed ||
      evt.Reason === 'งดรับ walk-in' ||
      evt.Reason === 'ลาป่วย' ||
      evt.Reason === 'เหตุสุดวิสัย';

    const doctorTitle = isClinicClosed
      ? 'คลินิกปิดให้บริการ'
      : evt.DoctorName && evt.DoctorName.trim() !== '' && evt.DoctorName !== '-'
      ? evt.DoctorName
      : `โควตา Walk-in แผนก${dpt.name}`;

    const isFemaleDoc = doctorTitle.startsWith('พญ.') || doctorTitle.startsWith('ทญ.');

    return (
      <div
        key={evt.ID}
        onClick={() => onOpenEventDetail(evt)}
        className={`rounded-2xl border bg-white p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-2.5 select-none ${
          isWalkIn
            ? 'border-sky-300/90 hover:border-sky-400'
            : isUrgentOrStop
            ? 'border-rose-200 hover:border-rose-300'
            : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        {/* Top Row: Avatar + Dept/Doctor + Time */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 border ${
                isClinicClosed
                  ? 'bg-rose-50 border-rose-200 text-rose-600'
                  : isFemaleDoc
                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                  : 'bg-sky-50 border-sky-200 text-sky-700'
              }`}
            >
              {isClinicClosed ? (
                <Building2 className="w-5 h-5" />
              ) : (
                <UserRound className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div
                className="text-xs font-bold truncate"
                style={{ color: dpt.text }}
              >
                {deptDisplayName}
              </div>
              <div className="text-sm font-extrabold text-slate-900 truncate leading-snug">
                {doctorTitle}
              </div>
            </div>
          </div>

          <div
            title={shiftHoursTooltip}
            className={`flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 ${shiftBadgeClass}`}
          >
            <Clock className="w-3 h-3 opacity-75 shrink-0" />
            <span>{shiftLabel}</span>
          </div>
        </div>

        {/* Middle Info Rows */}
        <div className="space-y-1.5 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-400 font-medium shrink-0">สาเหตุ</span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold ${
                isUrgentOrStop
                  ? 'bg-rose-600 text-white'
                  : isWalkIn
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-700 text-white'
              }`}
            >
              {isUrgentOrStop ? (
                <Ban className="w-3 h-3 shrink-0" />
              ) : isWalkIn ? (
                <AlertTriangle className="w-3 h-3 shrink-0" />
              ) : (
                <AlertCircle className="w-3 h-3 shrink-0" />
              )}
              <span>{evt.Reason}</span>
            </span>
            {Boolean(evt.WalkInQuota && Number(evt.WalkInQuota) > 0) && (
              <span className="text-[11px] font-bold text-[#0d5c54] tabular-nums">
                · จำกัด {evt.WalkInQuota} เคส/วัน
              </span>
            )}
          </div>

          {(Number(evt.AffectedPatients) > 0 || (evt.ReplacementDoc && evt.ReplacementDoc !== 'ไม่มี')) && (
            <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
              {Number(evt.AffectedPatients) > 0 && (
                <span className="tabular-nums">กระทบ {evt.AffectedPatients} ราย</span>
              )}
              {Number(evt.AffectedPatients) > 0 && evt.ReplacementDoc && evt.ReplacementDoc !== 'ไม่มี' && (
                <span aria-hidden="true">·</span>
              )}
              {evt.ReplacementDoc && evt.ReplacementDoc !== 'ไม่มี' && (
                <span>แพทย์แทน: {evt.ReplacementDoc}</span>
              )}
            </div>
          )}

          {evt.Note && (
            <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-[11px] text-slate-600 flex items-start gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <span className="line-clamp-2 leading-relaxed">{evt.Note}</span>
            </div>
          )}
        </div>

        {/* Footer Actions: แก้ไข / ตรวจสอบ */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          {onEditEvent && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEditEvent(evt);
              }}
              className="min-h-[34px] px-3 py-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5 text-slate-500" />
              <span>แก้ไข</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenEventDetail(evt);
            }}
            className={`min-h-[34px] px-3 py-1 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
              isWalkIn
                ? 'border-[#9ed0c6] bg-[#e6f4f1] hover:bg-[#d6ede8] text-[#0d5c54]'
                : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>ตรวจสอบ</span>
          </button>
        </div>
      </div>
    );
  };

  // Reusable Empty State for Daily Agenda
  const renderEmptyAgenda = () => {
    const holiday = holidaysByDate.get(selectedDate);
    const hasActiveFilters =
      Boolean(normalizedQuery) || selectedDeptFilter !== 'all' || selectedTimeFilter !== 'all';
    const activeTimeLabel =
      TIME_SHIFT_FILTER_OPTIONS.find((opt) => opt.value === selectedTimeFilter)?.label || '';

    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-slate-400 flex flex-col items-center justify-center">
        {holiday && !hasActiveFilters ? (
          <>
            <div className="text-3xl mb-2">🎌</div>
            <p className="text-xs font-bold text-rose-700">วันหยุดนักขัตฤกษ์ (Google Calendar ไทย)</p>
            <p className="text-sm font-black text-rose-900 mt-1">{holiday.title}</p>
            <p className="text-[11px] text-slate-500 mt-1 max-w-[260px]">
              วันหยุดราชการตามปฏิทิน Google Calendar / แผนกเปิดตรวจตามเวรวันหยุด
            </p>
          </>
        ) : (
          <>
            <Smile className="w-10 h-10 mb-2 text-slate-300" />
            <p className="text-sm font-bold text-slate-700">
              {normalizedQuery
                ? `ไม่พบรายการที่ตรงกับ "${searchQuery}"`
                : selectedTimeFilter !== 'all'
                ? `ไม่มีรายการงดตรวจในช่วง "${activeTimeLabel}"`
                : selectedDeptFilter !== 'all'
                ? `ไม่มีรายงานแพทย์งดออกตรวจของแผนก ${deptMap.get(selectedDeptFilter)?.name || ''}`
                : 'คลินิกเปิดทำการตามปกติ'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {hasActiveFilters
                ? 'ลองเปลี่ยนคำค้นหา หรือล้างตัวกรองแผนกและช่วงเวลา'
                : 'ไม่มีรายงานแพทย์งดออกตรวจในวันที่เลือก'}
            </p>
            <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedDeptFilter('all');
                    setSelectedTimeFilter('all');
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer transition-colors"
                >
                  ล้างตัวกรองทั้งหมด
                </button>
              )}
              {onOpenAddModal && !normalizedQuery && (
                <button
                  type="button"
                  onClick={onOpenAddModal}
                  className="px-4 py-2 rounded-xl bg-[#0d5c54] hover:bg-[#094740] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>เพิ่มรายการงดตรวจ / จำกัดโควตา</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden w-full h-full bg-[#f4f7f6]">
      {/* =========================================================================
          TOP SUB-TOOLBAR STRIP (Shared across PC, Tablet & Mobile)
          - Search Box | 7-Day Week Date Scroller | Time-Shift & Department Filters
          ========================================================================= */}
      <div className="bg-[#f4f7f6] border-b border-slate-200/80 px-3 sm:px-5 py-2 flex flex-col lg:flex-row lg:flex-wrap xl:flex-nowrap items-stretch lg:items-center justify-between gap-2 shrink-0">
        {/* Left: Quick Search (Desktop) */}
        <div className="hidden lg:flex items-center relative w-[205px] 2xl:w-[260px] shrink-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ค้นหาแพทย์ / แผนก / สาเหตุ..."
            className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-8 py-1.5 text-xs font-medium text-slate-800 placeholder:text-slate-400 outline-none focus:border-[#0d5c54] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              title="ล้างคำค้นหา"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Center: Interactive 7-Day Horizontal Date Strip */}
        <div className="flex items-center justify-between lg:justify-center gap-1 overflow-x-auto scrollbar-none flex-1 min-w-0 py-0.5">
          {weekStripDays.map((day) => (
            <button
              key={day.dateStr}
              type="button"
              onClick={() => onSelectDate(day.dateStr)}
              className={`min-h-[36px] px-2 sm:px-2.5 py-1 rounded-xl text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer tabular-nums ${
                day.isSelected
                  ? 'bg-[#d9ede9] text-[#0d5c54] font-bold border border-[#a9d7cd]'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900 font-medium border border-transparent'
              }`}
            >
              <span>
                {day.shortDay} {day.dayNum}
              </span>
              {day.isSelected && (
                <span className="ml-1">
                  {day.shortMonth} {day.buddhistYear}
                </span>
              )}
              {day.isToday && (
                <span className="ml-1 text-[11px] font-extrabold text-[#0d5c54]">(วันนี้)</span>
              )}
            </button>
          ))}
        </div>

        {/* Right: Time-Shift Segmented Filter & Department Filter (Desktop) */}
        <div className="hidden lg:flex items-center justify-end gap-2 shrink-0">
          <div
            role="group"
            aria-label="กรองตามช่วงเวลา"
            className="flex items-center gap-0.5 bg-white border border-slate-200 rounded-xl p-1 shrink-0"
          >
            <Clock className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-1 shrink-0" />
            {TIME_SHIFT_FILTER_OPTIONS.map((opt) => {
              const isActive = selectedTimeFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSelectedTimeFilter(opt.value)}
                  className={`px-2.5 py-1 rounded-lg text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#0d5c54] text-white font-bold shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-semibold'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 shrink-0">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-xs text-slate-500 font-medium whitespace-nowrap">แผนก:</span>
            <select
              value={selectedDeptFilter}
              onChange={(e) => setSelectedDeptFilter(e.target.value)}
              className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer max-w-[130px] 2xl:max-w-[175px] truncate"
            >
              <option value="all">ทั้งหมด ทุกแผนก</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* =========================================================================
          📱 TABLET & MOBILE VIEW (< lg: 0px - 1023px)
          Defaults to 'รายการประจำวัน & โควตา' FIRST (matched to mockup cards)
          ========================================================================= */}
      <div className="flex lg:hidden flex-1 flex-col overflow-hidden w-full h-full">
        {/* Mobile/Tablet Tab Switcher + Compact Search/Filter */}
        <div className="bg-white border-b border-slate-200 px-3 py-2 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex bg-slate-100 p-1 rounded-xl flex-1">
              <button
                type="button"
                onClick={() => setMobileTab('agenda-quota')}
                className={`flex-1 min-h-[38px] py-1.5 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  mobileTab === 'agenda-quota'
                    ? 'bg-white text-[#0d5c54] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5 text-[#0d5c54]" />
                <span>รายการประจำวัน &amp; โควตา</span>
                <span className="text-[11px] font-extrabold text-[#0d5c54] tabular-nums">
                  ({agendaEvents.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('calendar')}
                className={`flex-1 min-h-[38px] py-1.5 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  mobileTab === 'calendar'
                    ? 'bg-white text-[#0d5c54] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Calendar className="w-3.5 h-3.5 text-[#0d5c54]" />
                <span>ปฏิทินเลือกวัน</span>
              </button>
            </div>

            {/* Quick Native Date Picker, Today & Menu button */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="relative">
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) onSelectDate(e.target.value);
                  }}
                  className="w-10 h-10 opacity-0 absolute inset-0 cursor-pointer z-10"
                  title="เลือกวันที่"
                />
                <div className="w-10 h-10 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-[#0d5c54]">
                  <CalendarDays className="w-4 h-4" />
                </div>
              </div>
              <button
                type="button"
                onClick={handleTodayClick}
                className="min-h-[40px] px-2.5 rounded-xl bg-[#e6f4f1] border border-[#b7dfd7] text-[#0d5c54] text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                วันนี้
              </button>
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen((prev) => !prev)}
                aria-label="เมนูระบบและเข้าสู่ระบบ PIN"
                className={`w-10 h-10 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  isMobileMenuOpen
                    ? 'bg-[#0d5c54] text-white border-[#0d5c54]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {isMobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Collapsible Mobile/Tablet Quick Navigation & Auth Drawer */}
          {isMobileMenuOpen && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {authName ? (
                <button
                  type="button"
                  onClick={() => {
                    onPinLogout?.();
                    setIsMobileMenuOpen(false);
                  }}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-1.5 truncate cursor-pointer"
                >
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{authName}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onOpenPinLogin?.();
                    setIsMobileMenuOpen(false);
                  }}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="truncate">เข้าสู่ระบบ PIN</span>
                </button>
              )}

              {onSelectView && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectView('list');
                      setIsMobileMenuOpen(false);
                    }}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <List className="w-3.5 h-3.5 text-[#0d5c54] shrink-0" />
                    <span className="truncate">รายการทั้งหมด</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectView('dashboard');
                      setIsMobileMenuOpen(false);
                    }}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <BarChart2 className="w-3.5 h-3.5 text-[#0d5c54] shrink-0" />
                    <span className="truncate">แดชบอร์ดสรุปผล</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectView('walkin-counter');
                      setIsMobileMenuOpen(false);
                    }}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ClipboardList className="w-3.5 h-3.5 text-[#0d5c54] shrink-0" />
                    <span className="truncate">นับ walk-in</span>
                  </button>
                  {authPin === '4217' && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectView('admin-settings');
                        setIsMobileMenuOpen(false);
                      }}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">ตั้งค่าแอดมิน</span>
                    </button>
                  )}
                </>
              )}

              {hasCloudSync && onSyncWorkspace && (
                <button
                  type="button"
                  onClick={() => {
                    onSyncWorkspace();
                    setIsMobileMenuOpen(false);
                  }}
                  disabled={isSyncing}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#e6f4f1] border border-[#b7dfd7] text-[#0d5c54] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span className="truncate">ซิงค์ Sheets</span>
                </button>
              )}

              {onOpenGoogleModal && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenGoogleModal();
                    setIsMobileMenuOpen(false);
                  }}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Cloud className="w-3.5 h-3.5 text-[#0d5c54] shrink-0" />
                  <span className="truncate">คลาวด์ / Sheets</span>
                </button>
              )}

              {onShareLink && (
                <button
                  type="button"
                  onClick={() => {
                    onShareLink();
                    setIsMobileMenuOpen(false);
                  }}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="truncate">แชร์ลิงก์ซิงค์</span>
                </button>
              )}
            </div>
          )}

          {/* Search & Department Filter Row */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อแพทย์ / แผนก..."
                className="w-full min-h-[38px] bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-7 py-1.5 text-xs font-medium text-slate-800 placeholder:text-slate-400 outline-none focus:border-[#0d5c54]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2.5 min-h-[38px] shrink-0">
              <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={selectedDeptFilter}
                onChange={(e) => setSelectedDeptFilter(e.target.value)}
                className="text-xs font-bold bg-transparent text-slate-700 outline-none max-w-[125px] sm:max-w-[165px] truncate cursor-pointer"
              >
                <option value="all">ทุกแผนก</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Time-Shift Segmented Filter Strip (Mobile & Tablet) */}
          <div
            role="group"
            aria-label="เลือกดูตามช่วงเวลา"
            className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl overflow-x-auto scrollbar-none"
          >
            {TIME_SHIFT_FILTER_OPTIONS.map((opt) => {
              const isActive = selectedTimeFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSelectedTimeFilter(opt.value)}
                  className={`flex-1 min-h-[36px] px-2.5 py-1 rounded-lg text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    isActive
                      ? 'bg-[#0d5c54] text-white font-bold shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 font-semibold'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Public Holiday Banner */}
        {holidaysByDate.get(selectedDate) && (
          <div className="bg-rose-50 border-b border-rose-200 px-3 py-1.5 flex items-center justify-center gap-1.5 text-xs text-rose-800 font-bold shrink-0">
            <span>🎌</span>
            <span className="truncate">{holidaysByDate.get(selectedDate)!.title}</span>
          </div>
        )}

        {/* TAB 1: DAILY AGENDA & QUOTAS FIRST (Default on Mobile & Tablet) */}
        {mobileTab === 'agenda-quota' && (
          <div className="flex-1 overflow-y-auto p-3 sm:p-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 max-w-5xl mx-auto items-start">
              {/* Column 1: โควตาคิวแพทย์ / หน่วย */}
              <div className="md:col-span-5 bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <BarChart2 className="w-4 h-4 text-[#0d5c54]" />
                    <h3 className="text-sm font-extrabold text-slate-900">
                      โควตาคิวแพทย์ / หน่วย
                    </h3>
                  </div>
                  <span className="text-xs font-bold text-[#0d5c54] tabular-nums">
                    {activeQueues.length} คิว
                  </span>
                </div>

                {activeQueues.length === 0 ? (
                  <div className="bg-slate-50 rounded-xl border border-slate-200/70 p-4 text-center text-slate-500">
                    <Smile className="w-7 h-7 mx-auto mb-1 text-slate-300" />
                    <p className="text-xs font-bold text-slate-700">
                      {selectedTimeFilter !== 'all'
                        ? 'ไม่มีรายการจำกัดโควตาในช่วงเวลาที่เลือก'
                        : 'ไม่มีรายการจำกัดโควตาในวันนี้'}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">คลินิกเปิดรับคิว Walk-in ปกติ</p>
                  </div>
                ) : (
                  <div className="space-y-2.5">{activeQueues.map((q) => renderQuotaCard(q))}</div>
                )}

                {normalTrackedDeptIds.length > 0 && (
                  <details className="group pt-1">
                    <summary className="text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer py-1.5 flex items-center justify-between list-none">
                      <span>แผนกที่เปิดปกติ ({normalTrackedDeptIds.length} แผนก)</span>
                      <ChevronRight className="w-4 h-4 text-slate-400 group-open:rotate-90 transition-transform" />
                    </summary>
                    <div className="space-y-2 pt-2">
                      {normalTrackedDeptIds.map((deptId) => renderNormalDeptCard(deptId))}
                    </div>
                  </details>
                )}
              </div>

              {/* Column 2: รายการประจำวัน */}
              <div className="md:col-span-7 bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <CalendarDays className="w-4 h-4 text-[#0d5c54] shrink-0" />
                      <h3 className="text-sm font-extrabold text-slate-900 truncate">
                        รายการประจำวัน ({formatThaiDate(selectedDate)})
                      </h3>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {getThaiDayOfWeek(selectedDate)} · {agendaEvents.length} รายการ
                    </p>
                  </div>

                  {onOpenAddModal && (
                    <button
                      type="button"
                      onClick={onOpenAddModal}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0d5c54] hover:bg-[#094740] text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>เพิ่มรายการประจำวัน</span>
                    </button>
                  )}
                </div>

                {agendaEvents.length === 0 ? (
                  renderEmptyAgenda()
                ) : (
                  <div className="space-y-3">{agendaEvents.map((evt) => renderAgendaCard(evt))}</div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: FULL MONTH CALENDAR PICKER (Mobile & Tablet) */}
        {mobileTab === 'calendar' && (
          <div className="flex-1 overflow-y-auto p-3 sm:p-4">
            <div className="max-w-lg mx-auto space-y-3">
              {renderCalendarCard(false)}

              <div className="bg-white rounded-2xl border border-slate-200 p-3 flex items-center justify-between gap-3 shadow-2xs">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">
                    {formatThaiDate(selectedDate)} ({getThaiDayOfWeek(selectedDate)})
                  </div>
                  <div className="text-[11px] text-[#0d5c54] font-semibold tabular-nums mt-0.5">
                    {agendaEvents.length} รายการงดตรวจ · {activeQueues.length} โควตาคิว
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileTab('agenda-quota')}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0d5c54] hover:bg-[#094740] text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>ดูรายการวันนี้</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* =========================================================================
          🖥️ DESKTOP / PC VIEW (>= lg: 1024px+)
          Matches the attached 3-column layout mockup:
          1. Left: ปฏิทินเลือกวัน (mini-calendar) + Quick Links
          2. Center: โควตาคิวแพทย์ / หน่วย (active quotas + normal depts)
          3. Right: รายการประจำวัน (search, + เพิ่มรายการประจำวัน, 2-col card grid)
          ========================================================================= */}
      <div className="hidden lg:flex flex-1 overflow-hidden w-full h-full p-4 gap-4">
        {/* COLUMN 1: LEFT MINI CALENDAR + QUICK LINKS */}
        <aside className="w-[270px] xl:w-[290px] shrink-0 flex flex-col gap-3 overflow-y-auto pr-0.5">
          {renderCalendarCard(true)}

          {/* Quick Navigation Card below Calendar */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-2 space-y-1 shadow-2xs">
            {/* Auth PIN Login / Active Dept */}
            {authName ? (
              <button
                type="button"
                onClick={() => onPinLogout?.()}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold text-[#0d5c54] bg-[#e6f4f1]/80 hover:bg-[#d6ede8] cursor-pointer transition-colors"
                title="คลิกเพื่อเปลี่ยนแผนกหรือออกจากระบบ PIN"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Building2 className="w-4 h-4 text-[#0d5c54] shrink-0" />
                  <span className="truncate">{authName}</span>
                </span>
                <span className="text-[10px] font-semibold text-[#0d5c54]/80 shrink-0">เปลี่ยน</span>
              </button>
            ) : (
              onOpenPinLogin && (
                <button
                  type="button"
                  onClick={onOpenPinLogin}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-50 hover:bg-slate-100 cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Lock className="w-4 h-4 text-slate-500" />
                    <span>เข้าสู่ระบบ PIN</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )
            )}

            {authPin === '4217' && onSelectView && (
              <button
                type="button"
                onClick={() => onSelectView('admin-settings')}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-amber-800 hover:bg-amber-50 cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Settings className="w-4 h-4 text-amber-600" />
                  <span>ตั้งค่าระบบแอดมิน</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-amber-400" />
              </button>
            )}

            {onSelectView && (
              <>
                <button
                  type="button"
                  onClick={() => onSelectView('list')}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#0d5c54] cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <List className="w-4 h-4 text-slate-400" />
                    <span>รายการทั้งหมด</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                </button>

                <button
                  type="button"
                  onClick={() => onSelectView('dashboard')}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#0d5c54] cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <BarChart2 className="w-4 h-4 text-slate-400" />
                    <span>แดชบอร์ดสรุปผล</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                </button>

                <button
                  type="button"
                  onClick={() => onSelectView('walkin-counter')}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#0d5c54] cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <ClipboardList className="w-4 h-4 text-slate-400" />
                    <span>นับ walk-in ประจำวัน</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                </button>
              </>
            )}

            {hasCloudSync && onSyncWorkspace && (
              <button
                type="button"
                onClick={onSyncWorkspace}
                disabled={isSyncing}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-[#0d5c54] hover:bg-[#e6f4f1]/60 cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>ซิงค์ Google Sheets</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[#0d5c54]/50" />
              </button>
            )}

            {onOpenGoogleModal && (
              <button
                type="button"
                onClick={onOpenGoogleModal}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#0d5c54] cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Cloud className="w-4 h-4 text-slate-400" />
                  <span>ตั้งค่าคลาวด์ &amp; Sheets</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
              </button>
            )}

            {onShareLink && (
              <button
                type="button"
                onClick={onShareLink}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#0d5c54] cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Share2 className="w-4 h-4 text-slate-400" />
                  <span>คัดลอกลิงก์ซิงค์เครื่องอื่น</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
              </button>
            )}
          </div>
        </aside>

        {/* COLUMN 2: CENTER QUOTA COUNTERS */}
        <section className="w-[330px] xl:w-[375px] shrink-0 bg-white rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <BarChart2 className="w-4 h-4 text-[#0d5c54] shrink-0" />
              <h2 className="text-sm font-extrabold text-slate-900 truncate">
                โควตาคิวแพทย์ / หน่วย {selectedDate === operationalToday ? '(วันนี้)' : ''}
              </h2>
            </div>
            <span className="text-xs font-bold text-[#0d5c54] tabular-nums shrink-0">
              {activeQueues.length} คิว
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {activeQueues.length === 0 && (
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-center">
                <Smile className="w-7 h-7 mx-auto mb-1 text-slate-300" />
                <p className="text-xs font-bold text-slate-700">
                  {selectedTimeFilter !== 'all'
                    ? 'ไม่มีรายการจำกัดโควตาในช่วงเวลาที่เลือก'
                    : 'ไม่มีรายการจำกัดโควตาในวันนี้'}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  ทุกแผนกเปิดรับผู้ป่วย Walk-in ตามปกติ
                </p>
              </div>
            )}

            {activeQueues.map((q) => renderQuotaCard(q))}

            {normalTrackedDeptIds.length > 0 && (
              <div className="pt-1 space-y-2.5">
                {normalTrackedDeptIds.map((deptId) => renderNormalDeptCard(deptId))}
              </div>
            )}
          </div>
        </section>

        {/* COLUMN 3: RIGHT DAILY AGENDA PANEL */}
        <section className="flex-1 min-w-0 bg-white rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 space-y-2.5 shrink-0">
            {/* Title & Holiday Notice */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarDays className="w-4 h-4 text-[#0d5c54] shrink-0" />
                <h2 className="text-base font-extrabold text-slate-900 truncate">
                  รายการประจำวัน ({formatThaiDate(selectedDate)})
                </h2>
                <span className="text-xs text-slate-500 font-medium whitespace-nowrap">
                  · {getThaiDayOfWeek(selectedDate)} · {agendaEvents.length} รายการ
                </span>
              </div>

              {holidaysByDate.get(selectedDate) && (
                <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold px-2.5 py-1 rounded-lg flex items-center gap-1.5">
                  <span>🎌</span>
                  <span className="truncate max-w-[240px]">
                    {holidaysByDate.get(selectedDate)!.title}
                  </span>
                </div>
              )}
            </div>

            {/* Search Input + Primary Add Daily Entry CTA */}
            <div className="flex items-center gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาชื่อแพทย์ / แผนก / สาเหตุ..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-xs font-medium text-slate-800 placeholder:text-slate-400 outline-none focus:bg-white focus:border-[#0d5c54] transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {onOpenAddModal && (
                <button
                  type="button"
                  onClick={onOpenAddModal}
                  className="px-4 py-2 rounded-xl bg-[#0d5c54] hover:bg-[#094740] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-2xs active:scale-[0.98] transition-all"
                >
                  <Plus className="w-4 h-4" />
                  <span>เพิ่มรายการประจำวัน</span>
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Cards Grid */}
          <div className="flex-1 overflow-y-auto p-4 bg-slate-50/40">
            {agendaEvents.length === 0 ? (
              renderEmptyAgenda()
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                {agendaEvents.map((evt) => renderAgendaCard(evt))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
