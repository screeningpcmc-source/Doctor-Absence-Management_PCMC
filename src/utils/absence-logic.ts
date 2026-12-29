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

/**
 * Check if two absence records represent the same doctor in the same department
 * on overlapping date(s) and overlapping shift(s).
 * Department-level / clinic-closed records (DoctorName === '-') are excluded.
 */
export function isDuplicateDoctorAbsence(
  a: Partial<AbsenceRecord>,
  b: Partial<AbsenceRecord>
): boolean {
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
