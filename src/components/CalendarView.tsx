import React, { useMemo, useState, useEffect, useRef } from 'react';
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
  Upload,
  LayoutGrid,
  Columns2,
  Eye,
} from 'lucide-react';
import { AbsenceRecord, Department, QueueRecord, HolidayItem } from '../types';
import {
  normalizeTimeType,
  normalizeDoctorName,
  getOperationalToday,
  matchesTimeFilter,
  getDefaultTimeShiftFilter,
  TIME_SHIFT_FILTER_OPTIONS,
  type TimeShiftFilter,
  isOpdClosedRecord,
  getEffectiveOpdClosuresForDate,
  getOpdClosureShiftLabel,
  REGULAR_DAILY_DEPT_QUOTAS,
  getRegularDailyDeptQuota,
  isRegularDeptWalkInActiveOnDate,
  shouldHideFromAbsentDoctorList,
} from '../utils/absence-logic';

interface CalendarViewProps {
  events: AbsenceRecord[];
  departments: Department[];
  deptMap: Map<string, Department>;
  queues: QueueRecord[];
  holidays: HolidayItem[];
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  selectedDeptFilter: string;
  onSelectDeptFilter: (deptId: string) => void;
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
  duplicateGroupCount?: number;
  duplicateRecordCount?: number;
  duplicateEventIds?: Set<string>;
  onOpenDuplicateResolver?: () => void;
  onOpenOpdClosureModal?: () => void;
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
  selectedDeptFilter,
  onSelectDeptFilter,
  onOpenEventDetail,
  onEditEvent,
  onOpenAddModal,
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
  duplicateGroupCount = 0,
  duplicateRecordCount = 0,
  duplicateEventIds,
  onOpenDuplicateResolver,
  onOpenOpdClosureModal,
}) => {
  // Mobile / Tablet Tab view mode: defaults to 'agenda-quota' so daily agenda & quotas appear FIRST
  const [mobileTab, setMobileTab] = useState<'agenda-quota' | 'calendar'>('agenda-quota');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);

  // Desktop Main Calendar Layout Mode: 'split' (current) vs 'fullmonth' (full-screen monthly calendar)
  const [layoutMode, setLayoutMode] = useState<'split' | 'fullmonth'>(() => {
    try {
      const saved = localStorage.getItem('app_calendar_layout_mode');
      return saved === 'fullmonth' ? 'fullmonth' : 'split';
    } catch {
      return 'split';
    }
  });
  const [isDayDrawerOpen, setIsDayDrawerOpen] = useState<boolean>(false);

  const handleChangeLayoutMode = (mode: 'split' | 'fullmonth') => {
    setLayoutMode(mode);
    setIsDayDrawerOpen(false);
    try {
      localStorage.setItem('app_calendar_layout_mode', mode);
    } catch {}
  };

  // Shared live search query & time-shift filter (defaults to current Bangkok time/weekend/holiday)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const hasManualTimeFilterRef = useRef<boolean>(false);
  const [selectedTimeFilter, setSelectedTimeFilter] = useState<TimeShiftFilter>(() =>
    getDefaultTimeShiftFilter(Date.now(), holidays)
  );

  // Sync default filter if holidays load asynchronously before manual user selection
  useEffect(() => {
    if (!hasManualTimeFilterRef.current) {
      setSelectedTimeFilter(getDefaultTimeShiftFilter(Date.now(), holidays));
    }
  }, [holidays]);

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

  // 6-Day Date Tab Strip centered around selectedDate (1 day before + selectedDate + 4 days after)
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
    for (let offset = -1; offset <= 4; offset++) {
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

  // Active quotas ONLY for selectedDate (deterministically sorted so cards NEVER shift on -1/+1)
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
        const isStandingDeptQueue =
          (!q.DoctorName || q.DoctorName === '-') &&
          Boolean(getRegularDailyDeptQuota(q.DepartmentId));
        const matchesViaEvent = matchingEvts.some((evt) => matchesTimeFilter(evt, selectedTimeFilter));
        const matchesViaStandingRule =
          isStandingDeptQueue &&
          selectedTimeFilter === 'in' &&
          matchingEvts.length === 0 &&
          isRegularDeptWalkInActiveOnDate(q.DepartmentId, q.Date, events, holidays);
        if (!matchesViaEvent && !matchesViaStandingRule) {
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

    // Inject standing daily in-hours department walk-in quotas (obs: 10/day, gyn: 15/day)
    // automatically on eligible working weekdays when not already overridden/closed.
    if (selectedTimeFilter === 'all' || selectedTimeFilter === 'in') {
      for (const rule of REGULAR_DAILY_DEPT_QUOTAS) {
        if (selectedDeptFilter !== 'all' && selectedDeptFilter !== rule.departmentId) continue;
        if (!isRegularDeptWalkInActiveOnDate(rule.departmentId, selectedDate, events, holidays)) {
          continue;
        }
        const key = `${selectedDate}_${rule.departmentId}_-`;
        if (!map.has(key)) {
          map.set(key, {
            KeyDateDeptDoc: key,
            Date: selectedDate,
            DepartmentId: rule.departmentId,
            DoctorName: '-',
            MaxQuota: rule.defaultMaxQuota,
            CurrentQuota: rule.defaultMaxQuota,
            LastUpdatedBy: 'โควตาประจำวันอัตโนมัติ',
          });
        }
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
  }, [queues, selectedDate, selectedDeptFilter, selectedTimeFilter, events, holidays, deptMap, normalizedQuery]);

  // Effective OPD closures for the selected date (explicit DB overrides win over recurring defaults)
  const activeOpdClosures = useMemo(() => {
    const closures = getEffectiveOpdClosuresForDate(selectedDate, events);
    return closures.filter((c) => matchesTimeFilter(c, selectedTimeFilter));
  }, [selectedDate, events, selectedTimeFilter]);

  // Daily agenda events filtered by selectedDate, department, time shift, and live search query
  // (excludes full-OPD closure banners so they appear prominently at the top instead of inside a single dept)
  const agendaEvents = useMemo(() => {
    return events
      .filter((e) => {
        if (isOpdClosedRecord(e)) return false;
        if (shouldHideFromAbsentDoctorList(e)) return false;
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
        const deptCmp = a.DepartmentId.localeCompare(b.DepartmentId, 'th');
        if (deptCmp !== 0) return deptCmp;
        const docCmp = (a.DoctorName || '').localeCompare(b.DoctorName || '', 'th');
        if (docCmp !== 0) return docCmp;
        return (a.Specialty || '').localeCompare(b.Specialty || '', 'th');
      });
  }, [events, selectedDate, selectedDeptFilter, selectedTimeFilter, normalizedQuery, deptMap]);

  // Group daily absence records by main DepartmentId so doctors in the same department appear together.
  // Department-level walk-in quota cards (no specific doctor) ALWAYS appear at the very bottom.
  const groupedAgendaEvents = useMemo(() => {
    const isDeptLevelWalkIn = (evt: AbsenceRecord): boolean => {
      const isWalkIn =
        evt.Reason === 'จำกัดเคส walk-in' ||
        evt.Reason === 'ระบบโควตา Walk-in' ||
        Boolean(evt.WalkInQuota && Number(evt.WalkInQuota) > 0);
      const hasDoctor = Boolean(
        evt.DoctorName && evt.DoctorName.trim() !== '' && evt.DoctorName.trim() !== '-'
      );
      return isWalkIn && !hasDoctor;
    };

    const groupsMap = new Map<string, { department: Department; items: AbsenceRecord[] }>();

    for (const evt of agendaEvents) {
      const dept = deptMap.get(evt.DepartmentId) || {
        id: evt.DepartmentId,
        name: evt.DepartmentId,
        color: '#64748b',
        bg: '#f8fafc',
        text: '#334155',
        order: 999,
      };
      let group = groupsMap.get(evt.DepartmentId);
      if (!group) {
        group = { department: dept, items: [] };
        groupsMap.set(evt.DepartmentId, group);
      }
      group.items.push(evt);
    }

    const groups = Array.from(groupsMap.values()).map((group) => ({
      ...group,
      items: [...group.items].sort((a, b) => {
        const aDeptWalkIn = isDeptLevelWalkIn(a) ? 1 : 0;
        const bDeptWalkIn = isDeptLevelWalkIn(b) ? 1 : 0;
        return aDeptWalkIn - bDeptWalkIn;
      }),
    }));

    return groups.sort((a, b) => {
      const aOnlyDeptWalkIn = a.items.every(isDeptLevelWalkIn) ? 1 : 0;
      const bOnlyDeptWalkIn = b.items.every(isDeptLevelWalkIn) ? 1 : 0;
      if (aOnlyDeptWalkIn !== bOnlyDeptWalkIn) return aOnlyDeptWalkIn - bOnlyDeptWalkIn;

      const orderA = a.department.order ?? 999;
      const orderB = b.department.order ?? 999;
      if (orderA !== orderB) return orderA - orderB;
      return a.department.name.localeCompare(b.department.name, 'th');
    });
  }, [agendaEvents, deptMap]);

  // Year options for Buddhist Era dropdown
  const yearOptions = useMemo(() => {
    const baseYear = new Date().getFullYear();
    const years: number[] = [];
    for (let y = baseYear - 2; y <= baseYear + 3; y++) {
      years.push(y);
    }
    return years;
  }, []);

  // Reusable Mini Calendar Card (Left Sidebar on PC, Tab 2 on Mobile/Tablet)
  const renderCalendarCard = (compact: boolean) => (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
          <CalendarDays className="w-4 h-4 text-[#0d5c54]" />
          <span>ปฏิทินเลือกวัน</span>
        </div>
        {holidaysByDate.get(selectedDate) && (
          <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md truncate max-w-[125px]">
            {holidaysByDate.get(selectedDate)!.isCustom ? '🏥 วันหยุด รพ.' : '🎌 วันหยุด'}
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
          const opdClosures = getEffectiveOpdClosuresForDate(cell.dateStr, events).filter((c) =>
            matchesTimeFilter(c, selectedTimeFilter)
          );
          const isOpdDayClosed = opdClosures.length > 0;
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
                isOpdDayClosed
                  ? `${formatThaiDate(cell.dateStr)} — OPD ปิดให้บริการ (${getOpdClosureShiftLabel(opdClosures[0])})`
                  : holiday
                  ? `${formatThaiDate(cell.dateStr)} — ${holiday.title}`
                  : `${formatThaiDate(cell.dateStr)}${dayEvents.length > 0 ? ` (${dayEvents.length} รายการ)` : ''}`
              }
              className={`relative flex flex-col items-center justify-center rounded-lg transition-all cursor-pointer tabular-nums ${
                compact ? 'h-8 text-xs' : 'h-11 sm:h-12 text-xs sm:text-sm'
              } ${
                isSelected
                  ? isOpdDayClosed
                    ? 'bg-rose-700 text-white font-bold shadow-xs'
                    : 'bg-[#0d5c54] text-white font-bold shadow-xs'
                  : isOpdDayClosed
                  ? 'bg-rose-100/90 text-rose-800 font-bold ring-1 ring-rose-300 hover:bg-rose-200/80'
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
              {(dayEvents.length > 0 || isOpdDayClosed) && (
                <span
                  className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                    isSelected
                      ? 'bg-white'
                      : isOpdDayClosed
                      ? 'bg-rose-600'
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
      <div className="flex items-center justify-between gap-2 pt-2.5 mt-2.5 border-t border-slate-100">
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

  // Reusable Compact Quota Card with vivid department color coding (small footprint, crisp readability)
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

    const matchingEvt = events.find((e) => {
      const inRange = e.DateStart <= q.Date && (e.DateEnd || e.DateStart) >= q.Date;
      const sameDept = e.DepartmentId === q.DepartmentId;
      const sameDoc =
        !q.DoctorName ||
        q.DoctorName === '-' ||
        normalizeDoctorName(e.DoctorName) === normalizeDoctorName(q.DoctorName);
      return inRange && sameDept && sameDoc;
    });

    const specText =
      matchingEvt?.Specialty &&
      matchingEvt.Specialty !== 'ทั่วไป' &&
      matchingEvt.Specialty !== '-'
        ? matchingEvt.Specialty.trim()
        : '';

    const docName =
      q.DoctorName && q.DoctorName.trim() !== '' && q.DoctorName !== '-'
        ? q.DoctorName.trim()
        : '';
    const docDisplay = docName
      ? specText
        ? `${docName} (${specText})`
        : docName
      : specText
      ? `ระดับแผนก (${specText})`
      : getRegularDailyDeptQuota(q.DepartmentId)
      ? 'โควตาประจำวัน'
      : 'โควตาระดับแผนก';

    return (
      <div
        key={q.KeyDateDeptDoc}
        className={`rounded-xl border overflow-hidden transition-colors select-none flex flex-col justify-between ${
          isFull ? 'border-rose-300 bg-rose-50/70' : 'bg-white hover:shadow-xs'
        }`}
        style={isFull ? undefined : { borderColor: `${dpt.color}45` }}
      >
        {/* Solid Department Color Top Accent Line */}
        <div
          className="h-1 w-full shrink-0"
          style={{ backgroundColor: isFull ? '#e11d48' : dpt.color }}
        />

        {/* Compact Header: Left (Dept + Doctor Name) | Right (Large Remaining Quota Number Filling Space) */}
        <div
          onClick={() => matchingEvt && onOpenEventDetail(matchingEvt)}
          className={`px-2.5 py-1.5 border-b flex items-center justify-between gap-2 min-w-0 ${
            matchingEvt ? 'cursor-pointer hover:opacity-90' : ''
          }`}
          style={{
            backgroundColor: isFull ? '#ffe4e6' : dpt.bg,
            borderBottomColor: isFull ? '#fecdd3' : `${dpt.color}25`,
          }}
          title={
            matchingEvt
              ? `${dpt.name} / ${docDisplay} — คลิกเพื่อดูรายละเอียด`
              : `${dpt.name} / ${docDisplay}`
          }
        >
          <div className="min-w-0 flex-1 flex flex-col justify-center">
            <div className="flex items-center gap-1 min-w-0">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: isFull ? '#e11d48' : dpt.color }}
              />
              <span
                className="text-[11px] font-bold truncate leading-tight"
                style={{ color: isFull ? '#9f1239' : dpt.text }}
              >
                {dpt.name}
              </span>
            </div>
            <div className="text-[13.5px] font-normal text-slate-900 truncate leading-tight mt-0.5">
              {docDisplay}
            </div>
          </div>

          <div className="flex items-baseline gap-0.5 shrink-0 tabular-nums pl-1">
            <span
              className="text-[32px] font-extrabold leading-none tracking-tight"
              style={{ color: isFull ? '#e11d48' : dpt.text }}
            >
              {currentQ}
            </span>
            <span
              className={`text-xs font-bold leading-none ${
                isFull ? 'text-rose-700' : 'text-slate-600'
              }`}
            >
              /{maxQ}
            </span>
            {isFull && (
              <span className="ml-0.5 text-[10px] font-bold text-rose-700 leading-none">
                เต็ม
              </span>
            )}
          </div>
        </div>

        {/* Compact Inline Control Row: [-] [Thin Progress Bar] [+] */}
        <div className="px-2 py-1.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onDeductQueue(q.Date, q.DepartmentId, q.DoctorName)}
            className={`w-6 h-6 flex items-center justify-center rounded-md border font-bold active:scale-95 transition-all cursor-pointer shrink-0 ${
              isFull
                ? 'border-rose-200 bg-white text-rose-400 hover:bg-rose-50'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
            title="ตัดคิว (-1 เคส)"
          >
            <Minus className="w-3 h-3" />
          </button>

          <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/70">
            <div
              className="h-full transition-all duration-200 rounded-full"
              style={{
                width: `${isFull ? 100 : fillPercent}%`,
                backgroundColor: isFull ? '#e11d48' : dpt.color,
              }}
            />
          </div>

          <button
            type="button"
            onClick={() => onRestoreQueue(q.Date, q.DepartmentId, q.DoctorName)}
            className={`w-6 h-6 flex items-center justify-center rounded-md border font-bold active:scale-95 transition-all cursor-pointer shrink-0 ${
              isFull
                ? 'border-rose-600 bg-rose-600 text-white hover:bg-rose-700'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
            title="คืนคิว (+1 เคส)"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  // Reusable Compact Doctor Absence Row (high-density, clear non-bold Sarabun doctor name, specialty after name)
  const renderDoctorAbsenceRow = (evt: AbsenceRecord, dpt: Department, isTwoCol: boolean = false) => {
    const specText =
      evt.Specialty && evt.Specialty !== 'ทั่วไป' && evt.Specialty !== '-'
        ? evt.Specialty.trim()
        : '';

    const shift = normalizeTimeType(evt);
    const shiftLabel =
      shift === 'out'
        ? 'นอกเวลา'
        : shift === 'out_weekend'
        ? 'นอกเวลา-ส.อา.'
        : shift === 'both'
        ? 'ใน/นอกเวลา'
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
      ? evt.DoctorName.trim()
      : `โควตา Walk-in แผนก${dpt.name}`;

    const isFemaleDoc = doctorTitle.startsWith('พญ.') || doctorTitle.startsWith('ทญ.');

    return (
      <div
        key={evt.ID}
        onClick={() => onOpenEventDetail(evt)}
        className={`px-2.5 py-1.5 hover:bg-slate-50 transition-colors cursor-pointer select-none flex flex-col gap-1 ${
          isTwoCol ? 'border-b border-slate-100 md:odd:border-r md:odd:border-r-slate-100' : ''
        }`}
      >
        {/* Line 1: Mini Icon + Non-bold Readable Doctor Name + Specialty + Shift + Quick Actions */}
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <div
              className={`w-6 h-6 mt-0.5 rounded-full flex items-center justify-center shrink-0 border ${
                isClinicClosed
                  ? 'bg-rose-50 border-rose-200 text-rose-600'
                  : isFemaleDoc
                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                  : 'bg-sky-50 border-sky-200 text-sky-700'
              }`}
            >
              {isClinicClosed ? (
                <Building2 className="w-3.5 h-3.5" />
              ) : (
                <UserRound className="w-3.5 h-3.5" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap leading-snug">
                <span className="text-[15.5px] sm:text-[16px] font-normal text-slate-900 break-words">
                  {doctorTitle}
                </span>
                {specText && (
                  <span
                    className="text-[11px] font-medium px-1.5 py-0 rounded border whitespace-nowrap shrink-0"
                    style={{
                      backgroundColor: dpt.bg,
                      color: dpt.text,
                      borderColor: `${dpt.color}30`,
                    }}
                  >
                    {specText}
                  </span>
                )}
                {duplicateEventIds?.has(evt.ID) && (
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDuplicateResolver?.();
                    }}
                    className="inline-flex items-center gap-0.5 text-[10.5px] font-bold px-1.5 py-0 rounded bg-amber-100 text-amber-800 border border-amber-300 whitespace-nowrap shrink-0 cursor-pointer hover:bg-amber-200"
                    title="ตรวจพบชื่อแพทย์ซ้ำในวันและเวลาเดียวกัน คลิกเพื่อรวม/แก้ไข"
                  >
                    <AlertTriangle className="w-2.5 h-2.5" />
                    <span>ซ้ำ</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span
              title={shiftHoursTooltip}
              className={`inline-flex items-center gap-0.5 text-[10.5px] font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap shrink-0 ${shiftBadgeClass}`}
            >
              <Clock className="w-2.5 h-2.5 opacity-75 shrink-0" />
              <span>{shiftLabel}</span>
            </span>

            {onEditEvent && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditEvent(evt);
                }}
                title="แก้ไขรายการ"
                className="w-6 h-6 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <Edit3 className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenEventDetail(evt);
              }}
              title="ดูรายละเอียด / ตรวจสอบ"
              className={`w-6 h-6 rounded border flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                isWalkIn
                  ? 'border-[#9ed0c6] bg-[#e6f4f1] hover:bg-[#d6ede8] text-[#0d5c54]'
                  : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600'
              }`}
            >
              <Eye className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Line 2: Compact Metadata Strip (Reason · Quota · Affected · Replacement · Note) */}
        <div className="pl-8 flex items-center gap-1.5 flex-wrap text-[11.5px] leading-tight min-w-0">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap shrink-0 ${
              isUrgentOrStop
                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                : isWalkIn
                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                : 'bg-slate-100 text-slate-700 border border-slate-200'
            }`}
          >
            {isUrgentOrStop ? (
              <Ban className="w-2.5 h-2.5 shrink-0" />
            ) : isWalkIn ? (
              <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
            ) : (
              <AlertCircle className="w-2.5 h-2.5 shrink-0" />
            )}
            <span>{evt.Reason}</span>
          </span>

          {Boolean(evt.WalkInQuota && Number(evt.WalkInQuota) > 0) && (
            <span className="font-semibold text-[#0d5c54] whitespace-nowrap tabular-nums">
              จำกัด {evt.WalkInQuota} เคส
            </span>
          )}

          {Number(evt.AffectedPatients) > 0 && (
            <span className="text-slate-500 whitespace-nowrap tabular-nums">
              · กระทบ {evt.AffectedPatients} ราย
            </span>
          )}

          {evt.ReplacementDoc && evt.ReplacementDoc !== 'ไม่มี' && (
            <span className="text-slate-600 truncate max-w-[180px]">
              · แทน: {evt.ReplacementDoc}
            </span>
          )}

          {evt.Note && (
            <span className="text-slate-500 flex items-center gap-0.5 min-w-0 truncate max-w-full">
              <FileText className="w-3 h-3 text-slate-400 shrink-0" />
              <span className="truncate">{evt.Note}</span>
            </span>
          )}
        </div>
      </div>
    );
  };

  // Reusable OPD Closure Banner (shown prominently when OPD is closed on selectedDate)
  const renderOpdClosureBanner = () => {
    if (activeOpdClosures.length === 0) return null;
    return (
      <div className="space-y-1.5 mb-2">
        {activeOpdClosures.map((closure) => {
          const isBuiltIn = closure.ID.startsWith('OPD-BUILTIN-');
          return (
            <div
              key={closure.ID}
              className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-2xs"
              style={{ borderLeftWidth: '5px', borderLeftColor: '#e11d48' }}
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <div className="w-7 h-7 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Ban className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-extrabold text-rose-900">
                      OPD ปิดให้บริการ
                    </span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-600 text-white whitespace-nowrap">
                      {getOpdClosureShiftLabel(closure)}
                    </span>
                    {isBuiltIn && (
                      <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-white border border-rose-200 text-rose-700 whitespace-nowrap">
                        กำหนดการประจำ
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-rose-800 mt-0.5 leading-snug">
                    {closure.Note || `ปิดให้บริการทุกแผนกตั้งแต่วันที่ ${formatThaiDate(closure.DateStart)} ถึง ${formatThaiDate(closure.DateEnd || closure.DateStart)}`}
                  </div>
                </div>
              </div>

              {onEditEvent && (
                <button
                  type="button"
                  onClick={() => onEditEvent(closure)}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-100 border border-rose-300 text-rose-800 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{isBuiltIn ? 'ปรับเปลี่ยน' : 'แก้ไข'}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  // Reusable Grouped Department Absence List:
  // - Single-doctor departments sit side-by-side (2-col on xl+) so MANY more departments fit at once
  // - Multi-doctor departments (> 1 doctor on the same day) span across and split into 2 left/right columns
  const renderGroupedAgendaList = (forceSingleCol = false) => (
    <div className="space-y-2">
      {renderOpdClosureBanner()}
      {duplicateGroupCount > 0 && onOpenDuplicateResolver && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-300/90 text-amber-900 shadow-2xs">
          <div className="flex items-center gap-2 min-w-0 text-xs font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="truncate">
              ตรวจพบรายชื่อแพทย์ซ้ำในวันและเวลาเดียวกัน <strong>{duplicateGroupCount} กลุ่ม</strong> ({duplicateRecordCount} รายการซ้ำ)
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenDuplicateResolver}
            className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer shadow-2xs transition-colors"
          >
            ตรวจสอบและรวมข้อมูลซ้ำ
          </button>
        </div>
      )}

      <div
        className={
          forceSingleCol
            ? 'space-y-2'
            : 'grid grid-cols-1 xl:grid-cols-2 gap-2 items-start'
        }
      >
      {groupedAgendaEvents.map((group) => {
        const useTwoDoctorColumns = !forceSingleCol && group.items.length > 1;
        return (
          <div
            key={group.department.id}
            className={`rounded-xl border border-slate-200/90 bg-white overflow-hidden shadow-2xs ${
              useTwoDoctorColumns ? 'xl:col-span-2' : ''
            }`}
            style={{ borderLeftWidth: '4px', borderLeftColor: group.department.color }}
          >
            {/* Compact Department Group Header */}
            <div
              className="px-2.5 py-1 border-b border-slate-100 flex items-center justify-between gap-2"
              style={{ backgroundColor: group.department.bg }}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: group.department.color }}
                />
                <h4
                  className="text-[13px] font-bold truncate"
                  style={{ color: group.department.text }}
                >
                  แผนก{group.department.name}
                </h4>
              </div>
              <span
                className="text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0 px-1.5 py-0.5 rounded bg-white/80"
                style={{ color: group.department.text }}
              >
                {group.items.length} รายการ
              </span>
            </div>

            {/* Doctors in this Department (2 columns left-right when > 1 doctor on same day) */}
            <div
              className={
                useTwoDoctorColumns
                  ? 'grid grid-cols-1 md:grid-cols-2'
                  : 'divide-y divide-slate-100'
              }
            >
              {group.items.map((evt) =>
                renderDoctorAbsenceRow(evt, group.department, useTwoDoctorColumns)
              )}
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );

  // Reusable Empty State for Daily Agenda
  const renderEmptyAgenda = () => {
    const holiday = holidaysByDate.get(selectedDate);
    const hasActiveFilters =
      Boolean(normalizedQuery) || selectedDeptFilter !== 'all' || selectedTimeFilter !== 'all';
    const activeTimeLabel =
      TIME_SHIFT_FILTER_OPTIONS.find((opt) => opt.value === selectedTimeFilter)?.label || '';

    return (
      <div className="space-y-2">
        {renderOpdClosureBanner()}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-slate-400 flex flex-col items-center justify-center">
        {holiday && !hasActiveFilters ? (
          <>
            <div className="text-3xl mb-2">{holiday.isCustom ? '🏥' : '🎌'}</div>
            <p className="text-xs font-bold text-rose-700">
              {holiday.isCustom
                ? 'วันหยุดพิเศษที่โรงพยาบาลกำหนด'
                : 'วันหยุดนักขัตฤกษ์ (Google Calendar ไทย)'}
            </p>
            <p className="text-base font-bold text-rose-900 mt-1">{holiday.title}</p>
            {holiday.note && (
              <p className="text-xs text-rose-700 mt-1 max-w-[300px]">{holiday.note}</p>
            )}
            <p className="text-[11px] text-slate-500 mt-1 max-w-[280px]">
              {holiday.isCustom
                ? 'วันหยุดพิเศษตามประกาศโรงพยาบาล / เปิดให้บริการตามเวรวันหยุด'
                : 'วันหยุดราชการตามปฏิทิน Google Calendar / แผนกเปิดตรวจตามเวรวันหยุด'}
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
                    onSelectDeptFilter('all');
                    hasManualTimeFilterRef.current = true;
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
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden w-full h-full bg-[#f4f7f6]">
      {/* =========================================================================
          📱 TABLET & MOBILE VIEW (< lg: 0px - 1023px)
          Defaults to 'รายการประจำวัน & โควตา' FIRST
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
                aria-label="เมนูลัดและตั้งค่าระบบ"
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

          {/* Collapsible Mobile/Tablet Quick Navigation & Cloud Drawer */}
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
                  <span className="truncate">คลาวด์ / นำเข้า-ออก</span>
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
                placeholder="ค้นหาชื่อแพทย์ / แผนก / สาเหตุ..."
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
                onChange={(e) => onSelectDeptFilter(e.target.value)}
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
                  onClick={() => {
                    hasManualTimeFilterRef.current = true;
                    setSelectedTimeFilter(opt.value);
                  }}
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

        {/* Public / Custom Hospital Holiday Banner */}
        {holidaysByDate.get(selectedDate) && (
          <div className="bg-rose-50 border-b border-rose-200 px-3 py-1.5 flex items-center justify-center gap-1.5 text-xs text-rose-800 font-bold shrink-0">
            <span>{holidaysByDate.get(selectedDate)!.isCustom ? '🏥' : '🎌'}</span>
            <span className="truncate">
              {holidaysByDate.get(selectedDate)!.title}
              {holidaysByDate.get(selectedDate)!.note ? ` — ${holidaysByDate.get(selectedDate)!.note}` : ''}
            </span>
          </div>
        )}

        {/* TAB 1: QUOTAS (ACTIVE ONLY) + GROUPED DAILY ABSENCE LIST (Default on Mobile & Tablet) */}
        {mobileTab === 'agenda-quota' && (
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3.5">
            {/* Section 1: Active Walk-in Quotas */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2 min-w-0">
                  <BarChart2 className="w-4 h-4 text-[#0d5c54] shrink-0" />
                  <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                    โควตาคิวแพทย์ / หน่วย - แสดงเฉพาะแผนกที่มีจำกัดคิว
                  </h3>
                </div>
                <span className="text-xs font-bold text-[#0d5c54] tabular-nums shrink-0">
                  {activeQueues.length} คิว
                </span>
              </div>

              {activeQueues.length === 0 ? (
                <div className="bg-slate-50 rounded-xl border border-slate-200/70 px-3 py-2.5 text-center text-xs text-slate-600">
                  {selectedTimeFilter !== 'all'
                    ? 'ไม่มีรายการจำกัดโควตาในช่วงเวลาที่เลือก'
                    : 'ไม่มีรายการจำกัดโควตาในวันนี้ · ทุกแผนกเปิดรับ Walk-in ปกติ'}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {activeQueues.map((q) => renderQuotaCard(q))}
                </div>
              )}
            </div>

            {/* Section 2: Grouped Daily Absence List */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Ban className="w-4 h-4 text-rose-600 shrink-0" />
                    <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                      รายชื่อแพทย์ที่งดออกตรวจ (แบ่งตามแผนก) - {formatThaiDate(selectedDate)}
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
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#0d5c54] hover:bg-[#094740] text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>เพิ่มรายการ</span>
                  </button>
                )}
              </div>

              {agendaEvents.length === 0 ? renderEmptyAgenda() : renderGroupedAgendaList()}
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
          Supports 2 selectable layouts:
          1. 'split' (แบบปัจจุบัน): Mini calendar sidebar + compact quota strip + multi-department list
          2. 'fullmonth' (ปฏิทินเต็มเดือน): Full-screen monthly grid showing all days of the month
          ========================================================================= */}
      {layoutMode === 'split' ? (
        <div className="hidden lg:flex flex-1 overflow-hidden w-full h-full p-3 gap-3">
          {/* LEFT SIDEBAR: MINI CALENDAR + QUICK SHORTCUTS */}
          <aside className="w-[258px] xl:w-[272px] shrink-0 flex flex-col gap-2.5 overflow-y-auto pr-0.5">
            {renderCalendarCard(true)}

            {/* เมนูลัดการใช้งาน */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-2.5 space-y-1 shadow-2xs">
              <div className="px-2.5 pt-0.5 pb-1.5 text-xs font-extrabold text-slate-900 border-b border-slate-100 mb-1">
                เมนูลัดการใช้งาน
              </div>

              {authPin === '4217' && onSelectView && (
                <button
                  type="button"
                  onClick={() => onSelectView('admin-settings')}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold text-amber-800 hover:bg-amber-50 cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Settings className="w-4 h-4 text-amber-600" />
                    <span>ตั้งค่าระบบแอดมิน</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-amber-400" />
                </button>
              )}

              {onOpenGoogleModal && (
                <>
                  <button
                    type="button"
                    onClick={onOpenGoogleModal}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#0d5c54] cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <Settings className="w-4 h-4 text-slate-400" />
                      <span>ตั้งค่าระบบ &amp; คลาวด์</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                  </button>

                  <button
                    type="button"
                    onClick={onOpenGoogleModal}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#0d5c54] cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <Upload className="w-4 h-4 text-slate-400" />
                      <span>นำเข้า / ส่งออกข้อมูล</span>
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
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold text-[#0d5c54] hover:bg-[#e6f4f1]/60 cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>ซิงค์ Google Sheets</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-[#0d5c54]/50" />
                </button>
              )}

              {onShareLink && (
                <button
                  type="button"
                  onClick={onShareLink}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#0d5c54] cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Share2 className="w-4 h-4 text-slate-400" />
                    <span>คัดลอกลิงก์ซิงค์เครื่องอื่น</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                </button>
              )}

              {onSelectView && (
                <>
                  <div className="border-t border-slate-100 my-1" />
                  <button
                    type="button"
                    onClick={() => onSelectView('list')}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-[#0d5c54] cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <List className="w-4 h-4 text-slate-400" />
                      <span>รายการทั้งหมด</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectView('walkin-counter')}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-[#0d5c54] cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <ClipboardList className="w-4 h-4 text-slate-400" />
                      <span>นับ walk-in ประจำวัน</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                  </button>
                </>
              )}
            </div>
          </aside>

          {/* RIGHT MAIN WORKSPACE */}
          <div className="flex-1 min-w-0 flex flex-col gap-2.5 overflow-hidden">
            {/* ROW 1: 6-DAY DATE TABS + TIME-SHIFT FILTER + LAYOUT MODE TOGGLE */}
            <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 shrink-0">
              {/* 6-Day Date Tabs */}
              <div className="flex items-center bg-white rounded-2xl border border-slate-200/90 p-1 shadow-2xs overflow-x-auto scrollbar-none flex-1 min-w-0">
                {weekStripDays.map((day) => (
                  <button
                    key={day.dateStr}
                    type="button"
                    onClick={() => onSelectDate(day.dateStr)}
                    className={`flex-1 min-h-[32px] px-2.5 py-1 rounded-xl text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer tabular-nums ${
                      day.isSelected
                        ? 'bg-[#0d5c54] text-white font-bold shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-semibold'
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
                      <span
                        className={`ml-1 text-[11px] font-extrabold ${
                          day.isSelected ? 'text-emerald-200' : 'text-[#0d5c54]'
                        }`}
                      >
                        (วันนี้)
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* Time-Shift Segmented Filter */}
              <div
                role="group"
                aria-label="กรองตามช่วงเวลา"
                className="flex items-center gap-0.5 bg-white border border-slate-200/90 rounded-2xl p-1 shadow-2xs shrink-0"
              >
                <Clock className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-0.5 shrink-0" />
                {TIME_SHIFT_FILTER_OPTIONS.map((opt) => {
                  const isActive = selectedTimeFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        hasManualTimeFilterRef.current = true;
                        setSelectedTimeFilter(opt.value);
                      }}
                      className={`min-h-[32px] px-2 py-1 rounded-xl text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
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

              {/* 2-Mode Calendar Layout Switcher */}
              <div
                role="group"
                aria-label="สลับรูปแบบหน้าปฏิทิน"
                className="flex items-center gap-0.5 bg-white border border-slate-200/90 rounded-2xl p-1 shadow-2xs shrink-0"
              >
                <button
                  type="button"
                  onClick={() => handleChangeLayoutMode('split')}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-bold flex items-center gap-1 bg-[#0d5c54] text-white shadow-2xs cursor-pointer whitespace-nowrap"
                  title="มุมมองปัจจุบัน (แยกซ้าย-ขวา)"
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  <span>แบบปัจจุบัน</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeLayoutMode('fullmonth')}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-semibold flex items-center gap-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer whitespace-nowrap transition-colors"
                  title="ปฏิทินขนาดใหญ่เต็มหน้าจอ เห็นครบทุกวันทั้งเดือน"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>ปฏิทินเต็มเดือน</span>
                </button>
              </div>
            </div>

            {/* ROW 2: COMPACT HORIZONTAL QUOTA STRIP */}
            <section className="bg-white rounded-2xl border border-slate-200/90 px-3 py-2 shadow-2xs shrink-0">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <BarChart2 className="w-3.5 h-3.5 text-[#0d5c54] shrink-0" />
                  <h2 className="text-xs font-extrabold text-slate-900 truncate">
                    โควตาคิวแพทย์ / หน่วย {selectedDate === operationalToday ? '(วันนี้)' : `(${formatThaiDate(selectedDate)})`} - แสดงเฉพาะแผนกที่มีจำกัดคิว
                  </h2>
                </div>
                <span className="text-[11px] font-bold text-[#0d5c54] tabular-nums shrink-0">
                  {activeQueues.length} รายการ
                </span>
              </div>

              {activeQueues.length === 0 ? (
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-1.5 text-center text-xs text-slate-600">
                  {selectedTimeFilter !== 'all'
                    ? 'ไม่มีรายการจำกัดโควตาในช่วงเวลาที่เลือก'
                    : 'ไม่มีรายการจำกัดโควตาในวันนี้ · ทุกแผนกเปิดรับผู้ป่วย Walk-in ตามปกติ'}
                </div>
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2 max-h-[168px] overflow-y-auto pr-0.5">
                  {activeQueues.map((q) => renderQuotaCard(q))}
                </div>
              )}
            </section>

            {/* ROW 3: GROUPED DAILY ABSENCE LIST (HIGH DENSITY, MULTI-DEPARTMENT) */}
            <section className="flex-1 min-h-0 bg-white rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col overflow-hidden">
              <div className="px-3.5 py-2 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Ban className="w-4 h-4 text-rose-600 shrink-0" />
                  <h2 className="text-sm font-extrabold text-slate-900 truncate">
                    รายชื่อแพทย์ที่งดออกตรวจ{selectedDate === operationalToday ? 'วันนี้' : ''} (แบ่งตามแผนก) - {formatThaiDate(selectedDate)}
                  </h2>
                  <span className="text-xs text-slate-500 font-medium whitespace-nowrap tabular-nums">
                    · {getThaiDayOfWeek(selectedDate)} · {groupedAgendaEvents.length} แผนก / {agendaEvents.length} รายการ
                  </span>
                  {holidaysByDate.get(selectedDate) && (
                    <span className="bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold px-2 py-0.5 rounded-lg truncate max-w-[190px]">
                      {holidaysByDate.get(selectedDate)!.isCustom ? '🏥 ' : '🎌 '}
                      {holidaysByDate.get(selectedDate)!.title}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative w-[200px] xl:w-[230px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="ค้นหาแพทย์ / แผนก / สาเหตุ..."
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-7 py-1 text-xs font-medium text-slate-800 placeholder:text-slate-400 outline-none focus:bg-white focus:border-[#0d5c54] transition-colors"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {onOpenOpdClosureModal && (
                    <button
                      type="button"
                      onClick={onOpenOpdClosureModal}
                      className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                      title="แจ้งวัน OPD ปิดให้บริการเพิ่มเติม"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>แจ้ง OPD ปิด</span>
                    </button>
                  )}

                  {onOpenAddModal && (
                    <button
                      type="button"
                      onClick={onOpenAddModal}
                      className="px-3 py-1.5 rounded-xl bg-[#0d5c54] hover:bg-[#094740] text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer shadow-2xs active:scale-[0.98] transition-all"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>เพิ่มรายการประจำวัน</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 bg-slate-50/40">
                {agendaEvents.length === 0 ? renderEmptyAgenda() : renderGroupedAgendaList(false)}
              </div>
            </section>
          </div>
        </div>
      ) : (
        /* =========================================================================
           🗓️ DESKTOP FULL-SCREEN MONTHLY CALENDAR MODE ('fullmonth')
           Shows EVERY day of the entire month spanning the full viewport height
           ========================================================================= */
        <div className="hidden lg:flex flex-1 flex-col overflow-hidden w-full h-full p-2.5 gap-2 relative">
          {/* Top Full-Month Control Bar */}
          <div className="bg-white rounded-2xl border border-slate-200/90 px-3 py-2 shadow-2xs flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 shrink-0">
            {/* Month / Buddhist Year Navigation */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="w-8 h-8 flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                title="เดือนก่อนหน้า"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={month}
                onChange={(e) => setCurrentMonthDate(new Date(year, Number(e.target.value), 1))}
                className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-sm font-bold text-slate-900 outline-none focus:border-[#0d5c54] cursor-pointer"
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
                className="bg-[#e6f4f1] border border-[#b7dfd7] rounded-xl px-2.5 py-1.5 text-sm font-bold text-[#0d5c54] outline-none cursor-pointer tabular-nums"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    พ.ศ. {y + 543}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleNextMonth}
                className="w-8 h-8 flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                title="เดือนถัดไป"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleTodayClick}
                className="px-2.5 py-1.5 rounded-xl bg-[#e6f4f1] hover:bg-[#d6ede8] border border-[#b7dfd7] text-[#0d5c54] text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                วันนี้
              </button>
            </div>

            {/* Filters + Search */}
            <div className="flex items-center gap-2 flex-1 justify-center min-w-0 flex-wrap">
              <div
                role="group"
                aria-label="กรองตามช่วงเวลา"
                className="flex items-center gap-0.5 bg-slate-100 rounded-xl p-0.5 shrink-0"
              >
                {TIME_SHIFT_FILTER_OPTIONS.map((opt) => {
                  const isActive = selectedTimeFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        hasManualTimeFilterRef.current = true;
                        setSelectedTimeFilter(opt.value);
                      }}
                      className={`px-2 py-1 rounded-lg text-xs whitespace-nowrap cursor-pointer transition-colors ${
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

              <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 shrink-0">
                <Filter className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={selectedDeptFilter}
                  onChange={(e) => onSelectDeptFilter(e.target.value)}
                  className="text-xs font-bold bg-transparent text-slate-700 outline-none max-w-[140px] truncate cursor-pointer"
                >
                  <option value="all">ทุกแผนก</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative w-[170px] xl:w-[210px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาแพทย์ / แผนก..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-6 py-1 text-xs font-medium text-slate-800 placeholder:text-slate-400 outline-none focus:bg-white focus:border-[#0d5c54]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Right: Layout Mode Toggle + Add Button */}
            <div className="flex items-center gap-2 shrink-0">
              {onOpenAddModal && (
                <button
                  type="button"
                  onClick={onOpenAddModal}
                  className="px-3 py-1.5 rounded-xl bg-[#0d5c54] hover:bg-[#094740] text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>เพิ่มรายการ</span>
                </button>
              )}

              <div
                role="group"
                aria-label="สลับรูปแบบหน้าปฏิทิน"
                className="flex items-center gap-0.5 bg-slate-100 border border-slate-200 rounded-xl p-0.5 shrink-0"
              >
                <button
                  type="button"
                  onClick={() => handleChangeLayoutMode('split')}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 text-slate-600 hover:bg-white hover:text-slate-900 cursor-pointer whitespace-nowrap transition-colors"
                  title="มุมมองปัจจุบัน (แยกซ้าย-ขวา)"
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  <span>แบบปัจจุบัน</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeLayoutMode('fullmonth')}
                  className="px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 bg-[#0d5c54] text-white shadow-2xs cursor-pointer whitespace-nowrap"
                  title="ปฏิทินขนาดใหญ่เต็มหน้าจอ เห็นครบทุกวันทั้งเดือน"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>ปฏิทินเต็มเดือน</span>
                </button>
              </div>
            </div>
          </div>

          {/* Full-Viewport Monthly Grid Card */}
          <div className="flex-1 min-h-0 bg-white rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col overflow-hidden">
            {/* Weekday Header Row */}
            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 shrink-0 text-center text-xs font-bold">
              {FULL_DAYS_THAI.map((dayName, idx) => (
                <div
                  key={dayName}
                  className={`py-2 border-r last:border-r-0 border-slate-200/70 ${
                    idx === 0
                      ? 'text-rose-600 bg-rose-50/40'
                      : idx === 6
                      ? 'text-indigo-600 bg-indigo-50/40'
                      : 'text-slate-700'
                  }`}
                >
                  {dayName}
                </div>
              ))}
            </div>

            {/* Equal-height Week Rows filling 100% of remaining viewport */}
            <div
              className={`flex-1 min-h-0 grid grid-cols-7 auto-rows-fr ${
                calendarDays.length > 35 ? 'grid-rows-6' : 'grid-rows-5'
              }`}
            >
              {calendarDays.map((cell, idx) => {
                const rawDayEvents = (eventsByDate.get(cell.dateStr) || []).filter(
                  (e) => !isOpdClosedRecord(e) && !shouldHideFromAbsentDoctorList(e)
                );
                const dayEvents = normalizedQuery
                  ? rawDayEvents.filter((e) => {
                      const dptName = deptMap.get(e.DepartmentId)?.name || e.DepartmentId;
                      return `${e.DoctorName} ${dptName} ${e.Specialty || ''} ${e.Reason}`
                        .toLowerCase()
                        .includes(normalizedQuery);
                    })
                  : rawDayEvents;
                const holiday = holidaysByDate.get(cell.dateStr);
                const cellOpdClosures = getEffectiveOpdClosuresForDate(cell.dateStr, events).filter((c) =>
                  matchesTimeFilter(c, selectedTimeFilter)
                );
                const isOpdDayClosed = cellOpdClosures.length > 0;
                const isSelected = cell.dateStr === selectedDate;
                const isToday = cell.dateStr === operationalToday;
                const maxChips = (calendarDays.length > 35 ? 3 : 4) - (isOpdDayClosed ? 1 : 0);
                const visibleEvents = dayEvents.slice(0, Math.max(1, maxChips));
                const overflowCount = dayEvents.length - visibleEvents.length;

                return (
                  <div
                    key={cell.dateStr}
                    onClick={() => {
                      onSelectDate(cell.dateStr);
                      setIsDayDrawerOpen(true);
                    }}
                    className={`min-w-0 min-h-0 p-1.5 border-b border-r border-slate-200/70 flex flex-col gap-1 overflow-hidden cursor-pointer transition-colors ${
                      idx % 7 === 6 ? 'border-r-0' : ''
                    } ${
                      isSelected
                        ? 'bg-[#e6f4f1]/60 ring-2 ring-inset ring-[#0d5c54]'
                        : isOpdDayClosed
                        ? 'bg-rose-100/65 hover:bg-rose-100/90'
                        : !cell.isCurrentMonth
                        ? 'bg-slate-50/70 text-slate-400'
                        : holiday
                        ? 'bg-rose-50/60 hover:bg-rose-50'
                        : cell.isSun
                        ? 'bg-rose-50/20 hover:bg-slate-50'
                        : cell.isSat
                        ? 'bg-indigo-50/20 hover:bg-slate-50'
                        : 'bg-white hover:bg-slate-50/90'
                    }`}
                  >
                    {/* Date Number + Holiday Tag + Count */}
                    <div className="flex items-center justify-between gap-1 shrink-0">
                      <span
                        className={`inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-lg text-xs tabular-nums ${
                          isToday
                            ? 'bg-[#0d5c54] text-white font-bold shadow-2xs'
                            : isSelected
                            ? 'bg-white text-[#0d5c54] font-extrabold border border-[#0d5c54]/40'
                            : !cell.isCurrentMonth
                            ? 'text-slate-400 font-normal'
                            : isOpdDayClosed || holiday || cell.isSun
                            ? 'text-rose-700 font-bold'
                            : cell.isSat
                            ? 'text-indigo-600 font-bold'
                            : 'text-slate-800 font-bold'
                        }`}
                      >
                        {cell.dayNumber}
                      </span>

                      {dayEvents.length > 0 && (
                        <span className="text-[10px] font-bold px-1.5 py-0 rounded-md bg-slate-100 text-slate-600 tabular-nums shrink-0">
                          {dayEvents.length}
                        </span>
                      )}
                    </div>

                    {isOpdDayClosed && (
                      <div
                        title={cellOpdClosures[0].Note || 'OPD ปิดให้บริการ'}
                        className="text-[10px] font-extrabold text-white bg-rose-600 rounded px-1.5 py-0.5 truncate shrink-0 flex items-center gap-1"
                      >
                        <Ban className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">
                          OPD ปิด
                          {normalizeTimeType(cellOpdClosures[0]) === 'both'
                            ? 'ทั้งหมด'
                            : normalizeTimeType(cellOpdClosures[0]) === 'in'
                            ? ' (ในเวลา)'
                            : normalizeTimeType(cellOpdClosures[0]) === 'out'
                            ? ' (นอกเวลา)'
                            : ' (ส-อา)'}
                        </span>
                      </div>
                    )}

                    {holiday && (
                      <div
                        title={holiday.title}
                        className="text-[10px] font-bold text-rose-700 bg-rose-100/80 border border-rose-200/70 rounded px-1 py-0.2 truncate shrink-0"
                      >
                        {holiday.isCustom ? '🏥 ' : '🎌 '}
                        {holiday.title}
                      </div>
                    )}

                    {/* Event Chips inside Month Cell */}
                    <div className="flex-1 min-h-0 flex flex-col gap-0.5 overflow-hidden">
                      {visibleEvents.map((evt) => {
                        const dpt = deptMap.get(evt.DepartmentId) || {
                          name: evt.DepartmentId,
                          color: '#0d5c54',
                          bg: '#e6f4f1',
                          text: '#0d5c54',
                        };
                        const isWalkIn =
                          evt.Reason === 'จำกัดเคส walk-in' ||
                          evt.Reason === 'ระบบโควตา Walk-in' ||
                          Boolean(evt.WalkInQuota && Number(evt.WalkInQuota) > 0);
                        const label =
                          evt.Reason === 'คลินิกปิดให้บริการ'
                            ? `${dpt.name}: ปิดคลินิก`
                            : evt.DoctorName && evt.DoctorName !== '-'
                            ? evt.DoctorName
                            : `${dpt.name} (โควตา)`;

                        return (
                          <button
                            key={`${cell.dateStr}_${evt.ID}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectDate(cell.dateStr);
                              onOpenEventDetail(evt);
                            }}
                            title={`${dpt.name} — ${label}${evt.Specialty ? ` (${evt.Specialty})` : ''} · ${evt.Reason}`}
                            className="w-full text-left px-1.5 py-0.5 rounded-md border flex items-center gap-1 min-w-0 cursor-pointer hover:opacity-85 transition-opacity shrink-0"
                            style={{
                              backgroundColor: dpt.bg,
                              borderColor: `${dpt.color}40`,
                              borderLeftWidth: '3px',
                              borderLeftColor: dpt.color,
                            }}
                          >
                            <span className="text-[11px] font-normal text-slate-900 truncate flex-1 leading-tight">
                              {label}
                            </span>
                            {isWalkIn && evt.WalkInQuota ? (
                              <span
                                className="text-[9.5px] font-bold tabular-nums shrink-0"
                                style={{ color: dpt.text }}
                              >
                                {evt.WalkInQuota}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}

                      {overflowCount > 0 && (
                        <div className="text-[10.5px] font-bold text-[#0d5c54] px-1 leading-tight shrink-0 tabular-nums">
                          + อีก {overflowCount} รายการ
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Slide-Over Drawer for Selected Day Details in Full-Month Mode */}
          {isDayDrawerOpen && (
            <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/25 backdrop-blur-[1px]">
              <div
                className="flex-1"
                onClick={() => setIsDayDrawerOpen(false)}
              />
              <aside className="w-full max-w-[460px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden">
                <div className="px-4 py-3 bg-[#0d5c54] text-white flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate">
                      {formatThaiDate(selectedDate)} ({getThaiDayOfWeek(selectedDate)})
                    </div>
                    <div className="text-[11px] text-emerald-100 tabular-nums">
                      {groupedAgendaEvents.length} แผนก · {agendaEvents.length} รายการงดตรวจ · {activeQueues.length} โควตาคิว
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleChangeLayoutMode('split')}
                      className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      เปิดแบบปัจจุบัน
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDayDrawerOpen(false)}
                      className="p-1.5 rounded-lg hover:bg-white/20 text-white cursor-pointer"
                      aria-label="ปิดรายละเอียดวัน"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-slate-50/50">
                  {holidaysByDate.get(selectedDate) && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 text-xs text-rose-800 font-bold flex items-center gap-2">
                      <span>{holidaysByDate.get(selectedDate)!.isCustom ? '🏥' : '🎌'}</span>
                      <span className="truncate">
                        {holidaysByDate.get(selectedDate)!.title}
                        {holidaysByDate.get(selectedDate)!.note
                          ? ` — ${holidaysByDate.get(selectedDate)!.note}`
                          : ''}
                      </span>
                    </div>
                  )}

                  {/* Active Quotas in Drawer */}
                  {activeQueues.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between px-0.5">
                        <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                          <BarChart2 className="w-3.5 h-3.5 text-[#0d5c54]" />
                          โควตาคิวแพทย์ ({activeQueues.length})
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {activeQueues.map((q) => renderQuotaCard(q))}
                      </div>
                    </div>
                  )}

                  {/* Absent Doctors Grouped List in Drawer */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between px-0.5">
                      <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                        <Ban className="w-3.5 h-3.5 text-rose-600" />
                        รายชื่อแพทย์ที่งดออกตรวจ ({agendaEvents.length})
                      </span>
                      {onOpenAddModal && (
                        <button
                          type="button"
                          onClick={onOpenAddModal}
                          className="px-2.5 py-1 rounded-lg bg-[#0d5c54] hover:bg-[#094740] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>เพิ่มรายการ</span>
                        </button>
                      )}
                    </div>

                    {agendaEvents.length === 0
                      ? renderEmptyAgenda()
                      : renderGroupedAgendaList(true)}
                  </div>
                </div>
              </aside>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
