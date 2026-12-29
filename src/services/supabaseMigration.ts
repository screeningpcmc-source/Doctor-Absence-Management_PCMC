import { AbsenceRecord, QueueRecord, WalkInCountRecord, HolidayItem } from '../types';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Schema DDL matching /supabase/schema.sql so users can download or copy it
 * straight from the database migration panel in the UI.
 */
export const SUPABASE_SCHEMA_SQL = `-- ==============================================================================
-- PCMC Doctor Absence & Walk-in Queue Management System
-- Supabase PostgreSQL Schema (Migration from Firebase Firestore)
-- ==============================================================================
-- วิธีใช้งาน:
-- 1. เปิด Supabase Dashboard > SQL Editor > New query
-- 2. วางโค้ด SQL นี้ทั้งหมดแล้วกด Run
-- 3. (ถ้าต้องการนำเข้าข้อมูลเดิม) รันไฟล์ supabase_data_migration.sql ที่ดาวน์โหลดจากระบบ
-- 4. ตั้งค่า SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY ใน AI Studio Secrets
-- ==============================================================================

-- 1. ตารางรายการแพทย์งดออกตรวจ (absence_records)
CREATE TABLE IF NOT EXISTS public.absence_records (
  id TEXT PRIMARY KEY,
  department_id TEXT NOT NULL,
  doctor_name TEXT NOT NULL DEFAULT '-',
  all_day BOOLEAN NOT NULL DEFAULT FALSE,
  date_start DATE NOT NULL,
  time_start TEXT NOT NULL DEFAULT '',
  date_end DATE NOT NULL,
  time_end TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  calendar_event_id TEXT NOT NULL DEFAULT '',
  time_type TEXT NOT NULL DEFAULT 'in',
  updated_by TEXT NOT NULL DEFAULT '',
  walk_in_quota INTEGER NOT NULL DEFAULT 0 CHECK (walk_in_quota >= 0),
  affected_patients INTEGER NOT NULL DEFAULT 0 CHECK (affected_patients >= 0),
  replacement_doc TEXT NOT NULL DEFAULT '',
  patient_management TEXT NOT NULL DEFAULT '',
  notification_status TEXT NOT NULL DEFAULT 'ปกติ',
  specialty TEXT NOT NULL DEFAULT '',
  last_modified TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_absence_records_date_range
  ON public.absence_records (date_start, date_end);
CREATE INDEX IF NOT EXISTS idx_absence_records_department
  ON public.absence_records (department_id);

-- 2. ตารางโควตาคิว Walk-in รายแพทย์ (walk_in_quotas)
CREATE TABLE IF NOT EXISTS public.walk_in_quotas (
  key_date_dept_doc TEXT PRIMARY KEY,
  date DATE NOT NULL,
  department_id TEXT NOT NULL,
  doctor_name TEXT NOT NULL DEFAULT '-',
  max_quota INTEGER NOT NULL DEFAULT 0 CHECK (max_quota >= 0),
  current_quota INTEGER NOT NULL DEFAULT 0 CHECK (current_quota >= 0),
  last_updated_by TEXT NOT NULL DEFAULT '',
  last_modified TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_walk_in_quotas_date
  ON public.walk_in_quotas (date);
CREATE INDEX IF NOT EXISTS idx_walk_in_quotas_dept_date
  ON public.walk_in_quotas (department_id, date);

-- 3. ตารางนับยอดผู้ป่วย Walk-in ประจำวัน (daily_walk_in_counts)
CREATE TABLE IF NOT EXISTS public.daily_walk_in_counts (
  key_date_dept TEXT PRIMARY KEY,
  date DATE NOT NULL,
  department_id TEXT NOT NULL,
  department_name TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  nurse_name TEXT NOT NULL DEFAULT '',
  last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_daily_walk_in_counts_date
  ON public.daily_walk_in_counts (date);

-- 4. ตารางวันหยุดพิเศษที่โรงพยาบาลกำหนดเอง (custom_holidays)
CREATE TABLE IF NOT EXISTS public.custom_holidays (
  id TEXT PRIMARY KEY CHECK (char_length(id) > 0 AND char_length(id) <= 100),
  title TEXT NOT NULL CHECK (char_length(title) > 0 AND char_length(title) <= 160),
  start DATE NOT NULL,
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 400),
  is_custom BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT NOT NULL DEFAULT '' CHECK (char_length(created_by) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_custom_holidays_start
  ON public.custom_holidays (start);

-- 5. เปิด Row Level Security (RLS) เพื่อความปลอดภัย
-- หมายเหตุ: Backend (server.ts) ใช้ SUPABASE_SERVICE_ROLE_KEY ซึ่งทำงานฝั่งเซิร์ฟเวอร์เท่านั้น
-- ดังนั้นไม่จำเป็นต้องเปิดสิทธิ์เขียนแบบสาธารณะให้ anon key
ALTER TABLE public.absence_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.walk_in_quotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_walk_in_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_holidays ENABLE ROW LEVEL SECURITY;

-- 6. เปิด Realtime Publication สำหรับซิงค์แบบเรียลไทม์ผ่าน server.ts
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.absence_records;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.walk_in_quotas;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.daily_walk_in_counts;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.custom_holidays;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
`;

/**
 * Safely escape a PostgreSQL string literal (standard SQL single-quote doubling
 * + NUL byte removal) for generated migration SQL files.
 */
export function escapeSqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return "''";
  const cleaned = String(val).replace(/\0/g, '').replace(/'/g, "''");
  return `'${cleaned}'`;
}

function toSafeDateLiteral(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().slice(0, 10);
  return DATE_RE.test(trimmed) ? `'${trimmed}'` : null;
}

function toSafeTimestampLiteral(val: unknown): string {
  if (typeof val === 'string' && val.trim()) {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) {
      return escapeSqlLiteral(parsed.toISOString());
    }
  }
  return escapeSqlLiteral(new Date().toISOString());
}

function toSafeNonNegInt(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100000, Math.round(n)));
}

export interface SupabaseMigrationPayload {
  events: AbsenceRecord[];
  queues: QueueRecord[];
  walkInCounts: WalkInCountRecord[];
  customHolidays: HolidayItem[];
}

/**
 * Generate an idempotent transactional SQL data migration script containing
 * all current records across all 4 tables.
 */
export function generateSupabaseMigrationSql(payload: SupabaseMigrationPayload): string {
  const lines: string[] = [
    '-- ==============================================================================',
    '-- PCMC Doctor Absence & Walk-in Queue Data Migration (Firestore -> Supabase)',
    `-- Generated: ${new Date().toISOString()}`,
    '-- ==============================================================================',
    '-- วิธีใช้งาน: รัน supabase_schema.sql ก่อน แล้วจึงวางโค้ดนี้ใน Supabase SQL Editor',
    '',
    'BEGIN;',
    '',
  ];

  // 1. absence_records
  lines.push(`-- 1. absence_records (${payload.events.length} rows)`);
  for (const r of payload.events) {
    if (!r.ID || !r.DepartmentId || !r.Reason) continue;
    const dStart = toSafeDateLiteral(r.DateStart);
    const dEnd = toSafeDateLiteral(r.DateEnd || r.DateStart) || dStart;
    if (!dStart || !dEnd) continue;

    const timeType = ['in', 'out', 'out_weekend', 'both', 'all_day'].includes(r.TimeType)
      ? r.TimeType
      : 'in';

    lines.push(
      `INSERT INTO public.absence_records (` +
        `id, department_id, doctor_name, all_day, date_start, time_start, date_end, time_end, ` +
        `reason, note, created_at, calendar_event_id, time_type, updated_by, walk_in_quota, ` +
        `affected_patients, replacement_doc, patient_management, notification_status, specialty, last_modified` +
        `) VALUES (` +
        `${escapeSqlLiteral(r.ID)}, ${escapeSqlLiteral(r.DepartmentId)}, ${escapeSqlLiteral(r.DoctorName || '-')}, ` +
        `${r.AllDay ? 'TRUE' : 'FALSE'}, ${dStart}, ${escapeSqlLiteral(r.TimeStart || '')}, ` +
        `${dEnd}, ${escapeSqlLiteral(r.TimeEnd || '')}, ${escapeSqlLiteral(r.Reason)}, ` +
        `${escapeSqlLiteral(r.Note || '')}, ${toSafeTimestampLiteral(r.CreatedAt)}, ` +
        `${escapeSqlLiteral(r.CalendarEventId || '')}, ${escapeSqlLiteral(timeType)}, ` +
        `${escapeSqlLiteral(r.UpdatedBy || '')}, ${toSafeNonNegInt(r.WalkInQuota)}, ` +
        `${toSafeNonNegInt(r.AffectedPatients)}, ${escapeSqlLiteral(r.ReplacementDoc || '')}, ` +
        `${escapeSqlLiteral(r.PatientManagement || '')}, ${escapeSqlLiteral(r.NotificationStatus || 'ปกติ')}, ` +
        `${escapeSqlLiteral(r.Specialty || '')}, NOW()` +
        `) ON CONFLICT (id) DO UPDATE SET ` +
        `department_id = EXCLUDED.department_id, doctor_name = EXCLUDED.doctor_name, all_day = EXCLUDED.all_day, ` +
        `date_start = EXCLUDED.date_start, time_start = EXCLUDED.time_start, date_end = EXCLUDED.date_end, ` +
        `time_end = EXCLUDED.time_end, reason = EXCLUDED.reason, note = EXCLUDED.note, ` +
        `calendar_event_id = EXCLUDED.calendar_event_id, time_type = EXCLUDED.time_type, ` +
        `updated_by = EXCLUDED.updated_by, walk_in_quota = EXCLUDED.walk_in_quota, ` +
        `affected_patients = EXCLUDED.affected_patients, replacement_doc = EXCLUDED.replacement_doc, ` +
        `patient_management = EXCLUDED.patient_management, notification_status = EXCLUDED.notification_status, ` +
        `specialty = EXCLUDED.specialty, last_modified = NOW();`
    );
  }
  lines.push('');

  // 2. walk_in_quotas
  lines.push(`-- 2. walk_in_quotas (${payload.queues.length} rows)`);
  for (const q of payload.queues) {
    const d = toSafeDateLiteral(q.Date);
    if (!d || !q.DepartmentId) continue;
    const key = q.KeyDateDeptDoc || `${q.Date}_${q.DepartmentId}_${q.DoctorName || '-'}`;
    lines.push(
      `INSERT INTO public.walk_in_quotas (` +
        `key_date_dept_doc, date, department_id, doctor_name, max_quota, current_quota, last_updated_by, last_modified` +
        `) VALUES (` +
        `${escapeSqlLiteral(key)}, ${d}, ${escapeSqlLiteral(q.DepartmentId)}, ${escapeSqlLiteral(q.DoctorName || '-')}, ` +
        `${toSafeNonNegInt(q.MaxQuota)}, ${toSafeNonNegInt(q.CurrentQuota)}, ${escapeSqlLiteral(q.LastUpdatedBy || '')}, NOW()` +
        `) ON CONFLICT (key_date_dept_doc) DO UPDATE SET ` +
        `date = EXCLUDED.date, department_id = EXCLUDED.department_id, doctor_name = EXCLUDED.doctor_name, ` +
        `max_quota = EXCLUDED.max_quota, current_quota = EXCLUDED.current_quota, ` +
        `last_updated_by = EXCLUDED.last_updated_by, last_modified = NOW();`
    );
  }
  lines.push('');

  // 3. daily_walk_in_counts
  lines.push(`-- 3. daily_walk_in_counts (${payload.walkInCounts.length} rows)`);
  for (const w of payload.walkInCounts) {
    const d = toSafeDateLiteral(w.Date);
    if (!d || !w.DepartmentId) continue;
    const key = w.KeyDateDept || `${w.Date}_${w.DepartmentId}`;
    lines.push(
      `INSERT INTO public.daily_walk_in_counts (` +
        `key_date_dept, date, department_id, department_name, count, nurse_name, last_updated, updated_by` +
        `) VALUES (` +
        `${escapeSqlLiteral(key)}, ${d}, ${escapeSqlLiteral(w.DepartmentId)}, ${escapeSqlLiteral(w.DepartmentName || '')}, ` +
        `${toSafeNonNegInt(w.Count)}, ${escapeSqlLiteral(w.NurseName || '')}, ${toSafeTimestampLiteral(w.LastUpdated)}, ` +
        `${escapeSqlLiteral(w.UpdatedBy || '')}` +
        `) ON CONFLICT (key_date_dept) DO UPDATE SET ` +
        `date = EXCLUDED.date, department_id = EXCLUDED.department_id, department_name = EXCLUDED.department_name, ` +
        `count = EXCLUDED.count, nurse_name = EXCLUDED.nurse_name, last_updated = EXCLUDED.last_updated, ` +
        `updated_by = EXCLUDED.updated_by;`
    );
  }
  lines.push('');

  // 4. custom_holidays
  lines.push(`-- 4. custom_holidays (${payload.customHolidays.length} rows)`);
  for (const h of payload.customHolidays) {
    const startDate = toSafeDateLiteral(h.start);
    const title = (h.title || '').trim().slice(0, 160);
    if (!startDate || !title) continue;
    const id = (h.id || `hosp_hol_${h.start}`).trim().slice(0, 100);
    const note = (h.note || '').slice(0, 400);
    const createdBy = (h.createdBy || '').slice(0, 120);
    lines.push(
      `INSERT INTO public.custom_holidays (` +
        `id, title, start, note, is_custom, created_by, created_at` +
        `) VALUES (` +
        `${escapeSqlLiteral(id)}, ${escapeSqlLiteral(title)}, ${startDate}, ${escapeSqlLiteral(note)}, TRUE, ` +
        `${escapeSqlLiteral(createdBy)}, ${toSafeTimestampLiteral(h.createdAt)}` +
        `) ON CONFLICT (id) DO UPDATE SET ` +
        `title = EXCLUDED.title, start = EXCLUDED.start, note = EXCLUDED.note, ` +
        `is_custom = TRUE, created_by = EXCLUDED.created_by;`
    );
  }

  lines.push('');
  lines.push('COMMIT;');
  return lines.join('\n');
}

/**
 * Trigger a browser file download for generated text/SQL/CSV/JSON artifacts.
 */
export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8;'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
