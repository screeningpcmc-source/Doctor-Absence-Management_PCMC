/**
 * Pure domain logic for Doctor Absence & Walk-In Queue Management
 * Decoupled from UI for high-speed calculation, zero memory leaks, and testability.
 */

export interface AbsenceRecord {
  ID: string;
  DepartmentId: string;
  DoctorName: string;
  AllDay: boolean;
  DateStart: string;
  TimeStart: string;
  DateEnd: string;
  TimeEnd: string;
  Reason: string;
  Note: string;
  CreatedAt: string;
  CalendarEventId?: string;
  TimeType: 'in' | 'out' | 'out_weekend' | 'both' | string;
  UpdatedBy: string;
  WalkInQuota?: string | number;
  AffectedPatients?: string | number;
  ReplacementDoc?: string;
  PatientManagement?: string;
  NotificationStatus?: string;
  Specialty?: string;
}

/**
 * Normalizes doctor name for robust cross-matching, eliminating spacing differences,
 * prefixes with/without spaces (e.g., 'พญ. นลินรัตน์ ศรีสวัสดิ์' vs 'พญ.นลินรัตน์ ศรีสวัสดิ์'),
 * and redundant prefixes.
 */
export function normalizeDoctorName(name?: string): string {
  if (!name || name === '-' || name.trim() === '') return '-';
  return name
    .trim()
    .replace(/^(นพ\.|พญ\.|ทพ\.|ทญ\.)\s*/, '$1')
    .replace(/\s+/g, ' ');
}

/**
 * Format canonical doctor name with prefix (consistent without spurious space)
 */
export function formatCanonicalDoctorName(prefix: string, name: string): string {
  const cleanPrefix = (prefix || '').trim();
  let cleanName = (name || '').trim();
  if (!cleanName || cleanName === '-') return '-';
  // Remove prefix if already typed in name input
  cleanName = cleanName.replace(/^(นพ\.|พญ\.|ทพ\.|ทญ\.)\s*/, '');
  return `${cleanPrefix}${cleanName}`;
}

/**
 * Normalize a doctor name strictly for duplicate detection.
 * Removes prefix spacing, collapses whitespace, lowercases, and strips trailing
 * parenthesized specialty/notes (e.g. 'นพ.สิงหา (Breast)' -> 'นพ.สิงหา').
 */
export function getDoctorComparisonKey(name?: string): string {
  const norm = normalizeDoctorName(name);
  if (norm === '-') return '-';
  return norm
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Check whether two YYYY-MM-DD date ranges overlap (inclusive).
 */
export function doDateRangesOverlap(
  aStart: string,
  aEnd: string | undefined,
  bStart: string,
  bEnd: string | undefined
): boolean {
  if (!aStart || !bStart) return false;
  const aStop = aEnd && aEnd >= aStart ? aEnd : aStart;
  const bStop = bEnd && bEnd >= bStart ? bEnd : bStart;
  return aStart <= bStop && bStart <= aStop;
}

/**
 * Check whether two absence time shifts overlap.
 * Note: 'both' (08:00-20:00) overlaps with 'in', 'out', and 'both'.
 */
export function doTimeShiftsOverlap(
  a: Partial<AbsenceRecord>,
  b: Partial<AbsenceRecord>
): boolean {
  const shiftA = normalizeTimeType(a);
  const shiftB = normalizeTimeType(b);
  if (shiftA === shiftB) return true;
  if (shiftA === 'both' && (shiftB === 'in' || shiftB === 'out')) return true;
  if (shiftB === 'both' && (shiftA === 'in' || shiftA === 'out')) return true;
  return false;
}

export const ALL_OPD_DEPT_ID = 'all_opd';
export const OPD_CLOSED_REASON = 'OPD ปิดให้บริการ';
export const OPD_CLOSURE_ALLOWED_PINS: ReadonlyArray<string> = ['4217', '4000'];

export function canManageOpdClosure(pin?: string | null): boolean {
  if (!pin) return false;
  return OPD_CLOSURE_ALLOWED_PINS.includes(String(pin).trim());
}

export function isOpdClosedRecord(evt: Partial<AbsenceRecord>): boolean {
  return evt.Reason === OPD_CLOSED_REASON || evt.DepartmentId === ALL_OPD_DEPT_ID;
}

export function getOpdClosureShiftLabel(shiftOrEvt: string | Partial<AbsenceRecord>): string {
  const shift = typeof shiftOrEvt === 'string' ? shiftOrEvt : normalizeTimeType(shiftOrEvt);
  if (shift === 'in') return 'ในเวลาราชการ';
  if (shift === 'out') return 'นอกเวลาราชการ';
  if (shift === 'out_weekend') return 'นอกเวลา-เสาร์อาทิตย์';
  if (shift === 'both') return 'ในและนอกเวลาราชการทั้งหมด';
  return 'ในเวลาราชการ';
}

export const BUILT_IN_SPECIAL_OPD_CLOSURES: ReadonlyArray<{
  id: string;
  title: string;
  dateStart: string;
  dateEnd: string;
  timeType: 'in' | 'out' | 'out_weekend' | 'both';
  note: string;
}> = [
  {
    id: 'OPD-BUILTIN-NY-2026-2027',
    title: 'ปิดให้บริการช่วงเทศกาลขึ้นปีใหม่ 2569–2570',
    dateStart: '2026-12-31',
    dateEnd: '2027-01-03',
    timeType: 'both',
    note: 'ปิดให้บริการในและนอกเวลาราชการทั้งหมด ตั้งแต่วันที่ 31 ธันวาคม 2569 ถึงวันที่ 3 มกราคม 2570',
  },
];

export const RECURRING_OPD_CLOSURE_RULES: ReadonlyArray<{
  key: string;
  title: string;
  dateLabel: string;
  timeType: 'both';
}> = [
  {
    key: 'new_year',
    title: 'เทศกาลขึ้นปีใหม่ (ประจำปี)',
    dateLabel: '31 ธันวาคม – 2 มกราคม ของทุกปี',
    timeType: 'both',
  },
  {
    key: 'songkran',
    title: 'เทศกาลสงกรานต์ (ประจำปี)',
    dateLabel: '13 – 15 เมษายน ของทุกปี',
    timeType: 'both',
  },
];

function buildBuiltInClosureRecord(params: {
  id: string;
  dateStart: string;
  dateEnd: string;
  timeType: 'in' | 'out' | 'out_weekend' | 'both';
  note: string;
}): AbsenceRecord {
  const isAll = params.timeType === 'both' || params.timeType === 'in';
  return {
    ID: params.id,
    DepartmentId: ALL_OPD_DEPT_ID,
    DoctorName: '-',
    AllDay: isAll,
    DateStart: params.dateStart,
    TimeStart: params.timeType === 'out' ? '16:00' : '08:00',
    DateEnd: params.dateEnd,
    TimeEnd: params.timeType === 'out' || params.timeType === 'both' ? '20:00' : params.timeType === 'out_weekend' ? '12:00' : '15:59',
    Reason: OPD_CLOSED_REASON,
    Note: params.note,
    CreatedAt: '2026-01-01T00:00:00.000Z',
    TimeType: params.timeType,
    UpdatedBy: 'ตารางปิดประจำปีอัตโนมัติ',
    Specialty: 'OPD ทั้งหมด',
  };
}

/**
 * Resolve built-in OPD closure (special year override first, then annual recurring New Year & Songkran).
 */
export function getBuiltInOpdClosureForDate(dateStr: string): AbsenceRecord | null {
  if (!dateStr || dateStr.length < 10) return null;

  for (const sp of BUILT_IN_SPECIAL_OPD_CLOSURES) {
    if (dateStr >= sp.dateStart && dateStr <= sp.dateEnd) {
      return buildBuiltInClosureRecord({
        id: sp.id,
        dateStart: sp.dateStart,
        dateEnd: sp.dateEnd,
        timeType: sp.timeType,
        note: sp.note,
      });
    }
  }

  const year = Number(dateStr.slice(0, 4));
  const mmdd = dateStr.slice(5, 10);

  if (mmdd === '12-31') {
    return buildBuiltInClosureRecord({
      id: `OPD-BUILTIN-NY-${year}-${year + 1}`,
      dateStart: `${year}-12-31`,
      dateEnd: `${year + 1}-01-02`,
      timeType: 'both',
      note: `ปิดให้บริการประจำปีช่วงเทศกาลขึ้นปีใหม่ (31 ธ.ค. ${year + 543} – 2 ม.ค. ${year + 1 + 543})`,
    });
  }

  if (mmdd === '01-01' || mmdd === '01-02') {
    return buildBuiltInClosureRecord({
      id: `OPD-BUILTIN-NY-${year - 1}-${year}`,
      dateStart: `${year - 1}-12-31`,
      dateEnd: `${year}-01-02`,
      timeType: 'both',
      note: `ปิดให้บริการประจำปีช่วงเทศกาลขึ้นปีใหม่ (31 ธ.ค. ${year - 1 + 543} – 2 ม.ค. ${year + 543})`,
    });
  }

  if (mmdd === '04-13' || mmdd === '04-14' || mmdd === '04-15') {
    return buildBuiltInClosureRecord({
      id: `OPD-BUILTIN-SONGKRAN-${year}`,
      dateStart: `${year}-04-13`,
      dateEnd: `${year}-04-15`,
      timeType: 'both',
      note: `ปิดให้บริการประจำปีช่วงเทศกาลสงกรานต์ (13 – 15 เม.ย. ${year + 543})`,
    });
  }

  return null;
}

/**
 * Effective OPD closure records for a given date.
 * Explicit saved DB records override built-in recurring defaults on that date.
 */
export function getEffectiveOpdClosuresForDate(
  dateStr: string,
  events: ReadonlyArray<AbsenceRecord>
): AbsenceRecord[] {
  const custom = events.filter(
    (e) =>
      isOpdClosedRecord(e) &&
      e.DateStart <= dateStr &&
      (e.DateEnd || e.DateStart) >= dateStr
  );
  if (custom.length > 0) return custom;
  const builtIn = getBuiltInOpdClosureForDate(dateStr);
  return builtIn ? [builtIn] : [];
}

export interface RegularDailyDeptQuotaRule {
  departmentId: string;
  defaultMaxQuota: number;
  timeType: 'in';
  label: string;
  hideFromAbsenceList: boolean;
}

/**
 * Standing daily in-hours Walk-in quota rules (used automatically unless overridden on a specific date
 * or the clinic/OPD is closed or on weekends/holidays).
 */
export const REGULAR_DAILY_DEPT_QUOTAS: ReadonlyArray<RegularDailyDeptQuotaRule> = [
  {
    departmentId: 'obs',
    defaultMaxQuota: 10,
    timeType: 'in',
    label: 'แผนกสูติกรรม',
    hideFromAbsenceList: true,
  },
  {
    departmentId: 'gyn',
    defaultMaxQuota: 15,
    timeType: 'in',
    label: 'แผนกนรีเวชกรรม',
    hideFromAbsenceList: true,
  },
];

export function getRegularDailyDeptQuota(
  departmentId: string
): RegularDailyDeptQuotaRule | undefined {
  return REGULAR_DAILY_DEPT_QUOTAS.find((r) => r.departmentId === departmentId);
}

/**
 * Check whether a YYYY-MM-DD date is a regular working weekday eligible for in-hours standing quotas
 * (Mon-Fri, not a public/hospital holiday, and OPD is not closed in-hours).
 */
export function isWorkingWeekdayForInHoursQuota(
  dateStr: string,
  events: ReadonlyArray<AbsenceRecord>,
  holidays: ReadonlyArray<{ start: string }> = []
): boolean {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  if (holidays.some((h) => h.start === dateStr)) return false;
  const opdClosures = getEffectiveOpdClosuresForDate(dateStr, events);
  if (opdClosures.some((c) => matchesTimeFilter(c, 'in'))) return false;
  return true;
}

/**
 * Check if a regular standing daily quota applies for a department on a given date
 * (respecting weekends, holidays, full OPD closures, and explicit dept-level clinic closures / no-walk-in events).
 */
export function isRegularDeptWalkInActiveOnDate(
  departmentId: string,
  dateStr: string,
  events: ReadonlyArray<AbsenceRecord>,
  holidays: ReadonlyArray<{ start: string }> = []
): boolean {
  const rule = getRegularDailyDeptQuota(departmentId);
  if (!rule) return false;
  if (!isWorkingWeekdayForInHoursQuota(dateStr, events, holidays)) return false;

  const isBlocked = events.some((e) => {
    if (e.DepartmentId !== departmentId) return false;
    const inRange = e.DateStart <= dateStr && (e.DateEnd || e.DateStart) >= dateStr;
    if (!inRange) return false;
    const normDoc = normalizeDoctorName(e.DoctorName);
    if (normDoc !== '-') return false;
    if (!matchesTimeFilter(e, 'in')) return false;
    return e.Reason === 'คลินิกปิดให้บริการ' || e.Reason === 'งดรับ walk-in';
  });

  return !isBlocked;
}

/**
 * Hide department-level walk-in quota records belonging to standing daily quota departments
 * (obs, gyn) from the "รายชื่อแพทย์ที่งดออกตรวจ" list so they appear ONLY in the quota card bar.
 */
export function isWalkInQuotaEvent(evt: Partial<AbsenceRecord>): boolean {
  return (
    evt.Reason === 'จำกัดเคส walk-in' ||
    evt.Reason === 'ระบบโควตา Walk-in' ||
    Boolean(evt.WalkInQuota && Number(evt.WalkInQuota) > 0)
  );
}

/**
 * Strictly match a QueueRecord to an AbsenceRecord by date range, department,
 * and normalized doctor name (keeping dept-level '-' separate from named doctors).
 */
export function doesQueueMatchEvent(
  q: { Date: string; DepartmentId: string; DoctorName?: string },
  evt: Partial<AbsenceRecord>
): boolean {
  if (!evt.DateStart || evt.DepartmentId !== q.DepartmentId) return false;
  const dateEnd = evt.DateEnd || evt.DateStart;
  if (evt.DateStart > q.Date || dateEnd < q.Date) return false;
  return normalizeDoctorName(evt.DoctorName) === normalizeDoctorName(q.DoctorName);
}

/**
 * Determine whether a saved QueueRecord should appear under the active shift filter.
 * - Matches ONLY walk-in quota events with the exact same doctor/dept scope (never unrelated absences).
 * - Standing daily in-hours dept quotas (obs: 10, gyn: 15) apply ONLY to 'all' or 'in' on eligible weekdays,
 *   unless an explicit dept-level walk-in quota event exists for another shift.
 */
export function shouldShowQueueForShift(
  q: { Date: string; DepartmentId: string; DoctorName?: string },
  shiftFilter: TimeShiftFilter,
  events: ReadonlyArray<AbsenceRecord>,
  holidays: ReadonlyArray<{ start: string }> = []
): boolean {
  const matchingWalkInEvts = events.filter(
    (evt) => isWalkInQuotaEvent(evt) && doesQueueMatchEvent(q, evt)
  );

  if (matchingWalkInEvts.length > 0) {
    if (shiftFilter === 'all') return true;
    return matchingWalkInEvts.some((evt) => matchesTimeFilter(evt, shiftFilter));
  }

  const isStandingDeptQueue =
    normalizeDoctorName(q.DoctorName) === '-' &&
    Boolean(getRegularDailyDeptQuota(q.DepartmentId));

  if (isStandingDeptQueue) {
    if (shiftFilter !== 'all' && shiftFilter !== 'in') return false;
    return isRegularDeptWalkInActiveOnDate(q.DepartmentId, q.Date, events, holidays);
  }

  return shiftFilter === 'all';
}

export function shouldHideFromAbsentDoctorList(evt: Partial<AbsenceRecord>): boolean {
  const rule = getRegularDailyDeptQuota(evt.DepartmentId || '');
  if (!rule || !rule.hideFromAbsenceList) return false;
  const normDoc = normalizeDoctorName(evt.DoctorName);
  if (normDoc !== '-') return false;
  if (!isWalkInQuotaEvent(evt)) return false;
  return normalizeTimeType(evt) === 'in';
}

/**
 * Check if a candidate OPD closure overlaps with existing saved OPD closure records on date & shift.
 */
export function findConflictingOpdClosures(
  candidate: Partial<AbsenceRecord>,
  existingRecords: ReadonlyArray<AbsenceRecord>,
  excludeId?: string
): AbsenceRecord[] {
  if (!isOpdClosedRecord(candidate) || !candidate.DateStart) return [];
  return existingRecords.filter((rec) => {
    if (excludeId && rec.ID === excludeId) return false;
    if (!isOpdClosedRecord(rec)) return false;
    if (!doDateRangesOverlap(candidate.DateStart || '', candidate.DateEnd, rec.DateStart || '', rec.DateEnd)) {
      return false;
    }
    return doTimeShiftsOverlap(candidate, rec);
  });
}

/**
 * Check if two absence records represent the same doctor in the same department
 * on overlapping date(s) and overlapping shift(s).
 * Department-level / clinic-closed / OPD-closed records are excluded.
 */
export function isDuplicateDoctorAbsence(
  a: Partial<AbsenceRecord>,
  b: Partial<AbsenceRecord>
): boolean {
  if (isOpdClosedRecord(a) || isOpdClosedRecord(b)) return false;
  if (!a.DepartmentId || !b.DepartmentId || a.DepartmentId !== b.DepartmentId) return false;
  const keyA = getDoctorComparisonKey(a.DoctorName);
  const keyB = getDoctorComparisonKey(b.DoctorName);
  if (keyA === '-' || keyB === '-' || keyA !== keyB) return false;
  if (!doDateRangesOverlap(a.DateStart || '', a.DateEnd, b.DateStart || '', b.DateEnd)) return false;
  return doTimeShiftsOverlap(a, b);
}

/**
 * Find all existing records that conflict with a candidate absence record.
 */
export function findConflictingDoctorAbsences(
  candidate: Partial<AbsenceRecord>,
  existingRecords: ReadonlyArray<AbsenceRecord>,
  excludeId?: string
): AbsenceRecord[] {
  const key = getDoctorComparisonKey(candidate.DoctorName);
  if (!candidate.DepartmentId || key === '-' || !candidate.DateStart) return [];
  return existingRecords.filter((rec) => {
    if (excludeId && rec.ID === excludeId) return false;
    return isDuplicateDoctorAbsence(candidate, rec);
  });
}

function scoreAbsenceCompleteness(rec: AbsenceRecord): number {
  let score = 0;
  const spec = (rec.Specialty || '').trim();
  if (spec && spec !== 'ทั่วไป' && spec !== '-') score += 10;
  if (Number(rec.WalkInQuota) > 0) score += 5;
  if ((rec.Note || '').trim()) score += 4;
  if ((rec.ReplacementDoc || '').trim() && rec.ReplacementDoc !== 'ไม่มี') score += 3;
  if (rec.Reason && rec.Reason !== 'อื่นๆโปรดระบุ') score += 3;
  if (Number(rec.AffectedPatients) > 0) score += 2;
  if ((rec.CalendarEventId || '').trim()) score += 2;
  if (normalizeTimeType(rec) === 'both') score += 1;
  return score;
}

export interface DuplicateAbsenceGroup {
  key: string;
  departmentId: string;
  doctorName: string;
  dateStart: string;
  dateEnd: string;
  records: AbsenceRecord[];
  mergedRecord: AbsenceRecord;
  removedIds: string[];
}

/**
 * Merge a cluster of duplicate absence records into the single most complete record.
 * Preserves the highest-scoring record's ID and enriches any blank fields from duplicates.
 */
export function mergeDuplicateGroup(records: ReadonlyArray<AbsenceRecord>): {
  mergedRecord: AbsenceRecord;
  removedIds: string[];
} {
  const sorted = [...records].sort((a, b) => {
    const scoreDiff = scoreAbsenceCompleteness(b) - scoreAbsenceCompleteness(a);
    if (scoreDiff !== 0) return scoreDiff;
    const tA = Date.parse(a.CreatedAt || '') || 0;
    const tB = Date.parse(b.CreatedAt || '') || 0;
    if (tA !== tB) return tB - tA;
    return String(a.ID).localeCompare(String(b.ID));
  });

  const base = sorted[0];
  const others = sorted.slice(1);
  let merged: AbsenceRecord = { ...base };

  for (const dup of others) {
    const currSpec = (merged.Specialty || '').trim();
    const dupSpec = (dup.Specialty || '').trim();
    if ((!currSpec || currSpec === 'ทั่วไป' || currSpec === '-') && dupSpec && dupSpec !== 'ทั่วไป' && dupSpec !== '-') {
      merged.Specialty = dupSpec;
    }

    if ((!merged.Reason || merged.Reason === 'อื่นๆโปรดระบุ') && dup.Reason && dup.Reason !== 'อื่นๆโปรดระบุ') {
      merged.Reason = dup.Reason;
    }

    const currNote = (merged.Note || '').trim();
    const dupNote = (dup.Note || '').trim();
    if (!currNote && dupNote) {
      merged.Note = dupNote;
    } else if (currNote && dupNote && !currNote.includes(dupNote)) {
      merged.Note = `${currNote} | ${dupNote}`;
    }

    if (!merged.ReplacementDoc && dup.ReplacementDoc && dup.ReplacementDoc !== 'ไม่มี') {
      merged.ReplacementDoc = dup.ReplacementDoc;
    }

    const currQuota = Number(merged.WalkInQuota) || 0;
    const dupQuota = Number(dup.WalkInQuota) || 0;
    if (currQuota <= 0 && dupQuota > 0) {
      merged.WalkInQuota = dupQuota;
    }

    const currAffected = Number(merged.AffectedPatients) || 0;
    const dupAffected = Number(dup.AffectedPatients) || 0;
    if (dupAffected > currAffected) {
      merged.AffectedPatients = dupAffected;
    }

    if (!merged.CalendarEventId && dup.CalendarEventId) {
      merged.CalendarEventId = dup.CalendarEventId;
    }

    if (dup.DateStart && (!merged.DateStart || dup.DateStart < merged.DateStart)) {
      merged.DateStart = dup.DateStart;
    }
    const mergedEnd = merged.DateEnd && merged.DateEnd >= merged.DateStart ? merged.DateEnd : merged.DateStart;
    const dupEnd = dup.DateEnd && dup.DateEnd >= dup.DateStart ? dup.DateEnd : dup.DateStart;
    if (dupEnd && dupEnd > mergedEnd) {
      merged.DateEnd = dupEnd;
    }

    const sM = normalizeTimeType(merged);
    const sD = normalizeTimeType(dup);
    if ((sM === 'in' && sD === 'out') || (sM === 'out' && sD === 'in') || sD === 'both') {
      merged.TimeType = 'both';
      merged.AllDay = true;
      merged.TimeStart = '08:00';
      merged.TimeEnd = '20:00';
    }
  }

  // Canonicalize DoctorName spacing on the merged record (strip trailing parenthesized specialty if Specialty is set)
  const cleanDoctor = normalizeDoctorName(merged.DoctorName);
  merged.DoctorName = cleanDoctor;

  return {
    mergedRecord: merged,
    removedIds: others.map((o) => o.ID),
  };
}

/**
 * Find all duplicate doctor absence groups across a list of records using connected components.
 */
export function findDuplicateAbsenceGroups(
  records: ReadonlyArray<AbsenceRecord>
): DuplicateAbsenceGroup[] {
  const n = records.length;
  if (n < 2) return [];

  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < n; i++) {
    const a = records[i];
    if (getDoctorComparisonKey(a.DoctorName) === '-') continue;
    for (let j = i + 1; j < n; j++) {
      if (isDuplicateDoctorAbsence(a, records[j])) {
        union(i, j);
      }
    }
  }

  const buckets = new Map<number, AbsenceRecord[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const list = buckets.get(r) || [];
    list.push(records[i]);
    buckets.set(r, list);
  }

  const groups: DuplicateAbsenceGroup[] = [];
  buckets.forEach((groupRecords) => {
    if (groupRecords.length < 2) return;
    const { mergedRecord, removedIds } = mergeDuplicateGroup(groupRecords);
    const docKey = getDoctorComparisonKey(mergedRecord.DoctorName);
    groups.push({
      key: `${mergedRecord.DepartmentId}_${docKey}_${mergedRecord.DateStart}_${mergedRecord.ID}`,
      departmentId: mergedRecord.DepartmentId,
      doctorName: mergedRecord.DoctorName,
      dateStart: mergedRecord.DateStart,
      dateEnd: mergedRecord.DateEnd || mergedRecord.DateStart,
      records: groupRecords,
      mergedRecord,
      removedIds,
    });
  });

  groups.sort((a, b) => a.dateStart.localeCompare(b.dateStart) || a.doctorName.localeCompare(b.doctorName, 'th'));
  return groups;
}

/**
 * Deduplicate an array of absence records (used on batch imports).
 */
export function deduplicateAbsenceRecords(records: ReadonlyArray<AbsenceRecord>): {
  records: AbsenceRecord[];
  removedCount: number;
} {
  const groups = findDuplicateAbsenceGroups(records);
  if (groups.length === 0) return { records: [...records], removedCount: 0 };

  const mergedById = new Map<string, AbsenceRecord>();
  const removedIds = new Set<string>();
  for (const g of groups) {
    mergedById.set(g.mergedRecord.ID, g.mergedRecord);
    for (const rid of g.removedIds) {
      removedIds.add(rid);
    }
  }

  const result: AbsenceRecord[] = [];
  for (const rec of records) {
    if (removedIds.has(rec.ID)) continue;
    result.push(mergedById.get(rec.ID) || rec);
  }
  return { records: result, removedCount: removedIds.size };
}

export interface QueueRecord {
  KeyDateDeptDoc: string;
  Date: string;
  DepartmentId: string;
  DoctorName: string;
  MaxQuota: number;
  CurrentQuota: number;
  LastUpdatedBy: string;
}

export interface WalkInCountRecord {
  KeyDateDept: string;
  Date: string;
  DepartmentId: string;
  DepartmentName: string;
  Count: number;
  NurseName: string;
  LastUpdated: string;
  UpdatedBy: string;
}

export interface DepartmentInfo {
  id: string;
  name: string;
  color: string;
  bg: string;
  text: string;
  order?: number;
}

export interface ProductivitySummary {
  nurse: string;
  total: number;
  days: number;
  average: number;
  share: number;
}

/**
 * Normalizes timeType with memoization friendly pure function
 */
export function normalizeTimeType(evt: Partial<AbsenceRecord>): 'in' | 'out' | 'out_weekend' | 'both' {
  const timeType = (evt.TimeType || '').trim();
  if (['in', 'out', 'out_weekend', 'both'].includes(timeType)) {
    return timeType as 'in' | 'out' | 'out_weekend' | 'both';
  }
  const allDay = evt.AllDay === true || String(evt.AllDay).toLowerCase() === 'true' || (evt.AllDay as unknown as string) === 'ทั้งวัน';
  if (allDay) return 'in';
  const startTime = (evt.TimeStart || '').substring(0, 5);
  const endTime = (evt.TimeEnd || '').substring(0, 5);
  if (startTime === '16:00' && endTime === '20:00') return 'out';
  if (startTime === '08:00' && endTime === '12:00') return 'out_weekend';
  if (startTime === '08:00' && endTime === '20:00') return 'both';
  return 'in';
}

export type TimeShiftFilter = 'all' | 'in' | 'out' | 'out_weekend';

export const TIME_SHIFT_FILTER_OPTIONS: ReadonlyArray<{
  value: TimeShiftFilter;
  label: string;
  shortLabel: string;
}> = [
  { value: 'all', label: 'ทุกช่วงเวลา', shortLabel: 'ทั้งหมด' },
  { value: 'in', label: 'ในเวลาราชการ', shortLabel: 'ในเวลา' },
  { value: 'out', label: 'นอกเวลาราชการ', shortLabel: 'นอกเวลา' },
  { value: 'out_weekend', label: 'นอกเวลา-เสาร์อาทิตย์', shortLabel: 'นอกเวลา-เสาร์อาทิตย์' },
];

/**
 * Check whether an absence/quota record belongs to the selected time-shift filter.
 * Note: 'both' (ในและนอกเวลา 08:00-20:00) spans both 'in' and 'out' shifts.
 */
export function matchesTimeFilter(evt: Partial<AbsenceRecord>, filter: TimeShiftFilter): boolean {
  if (filter === 'all') return true;
  const shift = normalizeTimeType(evt);
  // OPD full closure ('both' = ในและนอกเวลาราชการทั้งหมด) covers every shift including weekends/holidays
  if (isOpdClosedRecord(evt) && shift === 'both') return true;
  if (filter === 'in') return shift === 'in' || shift === 'both';
  if (filter === 'out') return shift === 'out' || shift === 'both';
  if (filter === 'out_weekend') return shift === 'out_weekend';
  return true;
}

/**
 * Determine the default time-shift filter from current Bangkok date/time & holidays:
 * - Saturday, Sunday, or Public/Hospital Holiday -> 'out_weekend'
 * - Weekday Mon-Fri from 16:00 onwards -> 'out'
 * - Weekday Mon-Fri before 16:00 (e.g., 08:01) -> 'in'
 */
export function getDefaultTimeShiftFilter(
  nowMs: number = Date.now(),
  holidays: ReadonlyArray<{ start: string }> = []
): TimeShiftFilter {
  const bangkokDate = new Date(nowMs + 7 * 60 * 60 * 1000);
  const year = bangkokDate.getUTCFullYear();
  const month = String(bangkokDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(bangkokDate.getUTCDate()).padStart(2, '0');
  const todayStr = `${year}-${month}-${day}`;
  const dayOfWeek = bangkokDate.getUTCDay(); // 0 = Sunday, 6 = Saturday
  const hour = bangkokDate.getUTCHours();

  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const isHoliday = holidays.some((h) => h.start === todayStr);

  if (isWeekend || isHoliday) {
    return 'out_weekend';
  }

  if (hour >= 16) {
    return 'out';
  }

  return 'in';
}

/**
 * Deduct a quota safely with boundary checking
 */
export function deductQueueQuota(
  current: number,
  max: number
): { success: boolean; newQuota: number; error?: string } {
  if (current <= 0) {
    return { success: false, newQuota: 0, error: 'คิวเต็มแล้ว ไม่สามารถตัดลดสิทธิ์คนไข้ Walk-in เพิ่มเติมได้' };
  }
  return { success: true, newQuota: current - 1 };
}

/**
 * Restore a quota safely with boundary checking
 */
export function restoreQueueQuota(
  current: number,
  max: number
): { success: boolean; newQuota: number; error?: string } {
  if (current >= max) {
    return { success: false, newQuota: current, error: 'ไม่สามารถคืนคิวได้เนื่องจากคิวเต็มตามจำนวนสูงสุดแล้ว' };
  }
  return { success: true, newQuota: current + 1 };
}

/**
 * Adjust quota with admin actions ('increment' | 'reset')
 */
export function adjustAdminQueue(
  current: number,
  max: number,
  action: 'increment' | 'reset'
): { success: boolean; newQuota: number; error?: string } {
  if (action === 'reset') {
    return { success: true, newQuota: max };
  }
  if (action === 'increment') {
    return restoreQueueQuota(current, max);
  }
  return { success: false, newQuota: current, error: 'คำสั่งปรับปรุงคิวไม่ถูกต้อง' };
}

/**
 * Categorize reasons into strategic executive buckets
 */
export function getReasonCategory(reason: string): 'emergency' | 'planned' | 'academic' {
  if (reason === 'ลาป่วย' || reason === 'เหตุสุดวิสัย' || reason === 'อื่นๆโปรดระบุ') return 'emergency';
  if (reason === 'ไปประชุม/อบรม' || reason === 'ศึกษาดูงาน') return 'academic';
  return 'planned';
}

/**
 * Check if event is critical for service delivery
 */
export function isCriticalEvent(evt: Partial<AbsenceRecord>): boolean {
  return (
    evt.Reason === OPD_CLOSED_REASON ||
    evt.Reason === 'คลินิกปิดให้บริการ' ||
    evt.Reason === 'งดรับ walk-in' ||
    evt.Reason === 'จำกัดเคส walk-in' ||
    evt.Reason === 'ระบบโควตา Walk-in'
  );
}

/**
 * Calculate nurse productivity without creating excess garbage objects
 */
export function calculateNurseProductivity(records: WalkInCountRecord[]): {
  rows: ProductivitySummary[];
  totalPatients: number;
  topNurse: string;
  topNurseCount: number;
  topNurseShare: number;
} {
  const map = new Map<string, { total: number; daysSet: Set<string> }>();
  let totalPatients = 0;

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const nurse = (r.NurseName || '').trim();
    if (!nurse) continue;
    const count = Number(r.Count) || 0;
    totalPatients += count;

    let entry = map.get(nurse);
    if (!entry) {
      entry = { total: 0, daysSet: new Set() };
      map.set(nurse, entry);
    }
    entry.total += count;
    if (r.Date) {
      entry.daysSet.add(r.Date);
    }
  }

  const rows: ProductivitySummary[] = [];
  map.forEach((value, nurse) => {
    const days = value.daysSet.size;
    const average = days > 0 ? Math.round((value.total / days) * 10) / 10 : 0;
    const share = totalPatients > 0 ? Math.round((value.total / totalPatients) * 1000) / 10 : 0;
    rows.push({ nurse, total: value.total, days, average, share });
  });

  rows.sort((a, b) => b.total - a.total);

  const top = rows[0] || { nurse: '-', total: 0, share: 0 };
  return {
    rows,
    totalPatients,
    topNurse: top.nurse,
    topNurseCount: top.total,
    topNurseShare: top.share,
  };
}

/**
 * Bangkok Operational Date Helper
 */
export function getBangkokDateParts(nowMs: number = Date.now()): { dateStr: string; hour: number } {
  const bangkokDate = new Date(nowMs + 7 * 60 * 60 * 1000);
  const year = bangkokDate.getUTCFullYear();
  const month = String(bangkokDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(bangkokDate.getUTCDate()).padStart(2, '0');
  return {
    dateStr: `${year}-${month}-${day}`,
    hour: bangkokDate.getUTCHours(),
  };
}

export function getOperationalToday(nowMs: number = Date.now()): string {
  const { dateStr, hour } = getBangkokDateParts(nowMs);
  if (hour < 1) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dateObj = new Date(Date.UTC(y, m - 1, d));
    dateObj.setUTCDate(dateObj.getUTCDate() - 1);
    const prevY = dateObj.getUTCFullYear();
    const prevM = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
    const prevD = String(dateObj.getUTCDate()).padStart(2, '0');
    return `${prevY}-${prevM}-${prevD}`;
  }
  return dateStr;
}
