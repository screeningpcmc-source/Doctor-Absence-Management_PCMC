-- ==============================================================================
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
