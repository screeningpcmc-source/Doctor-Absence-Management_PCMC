import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const THAILAND_HOLIDAY_ICS_URL =
  'https://calendar.google.com/calendar/ical/th.th%23holiday%40group.v.calendar.google.com/public/basic.ics';

function getSupabaseConfig(): { url: string; key: string } | null {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return null;
    }
  } catch {
    return null;
  }
  return { url, key };
}

let cachedSupabase: SupabaseClient | null = null;
let realtimeAttached = false;

function getSupabaseClient(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  if (!cachedSupabase) {
    cachedSupabase = createClient(cfg.url, cfg.key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return cachedSupabase;
}

function normalizeDoctorName(name?: string): string {
  if (!name || name === '-' || name.trim() === '') return '-';
  return name
    .trim()
    .replace(/^(นพ\.|พญ\.|ทพ\.|ทญ\.)\s*/, '$1')
    .replace(/\s+/g, ' ');
}

function cleanStr(val: unknown, maxLen: number, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  return String(val).replace(/\0/g, '').trim().slice(0, maxLen);
}

function cleanDate(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().slice(0, 10);
  return DATE_RE.test(trimmed) ? trimmed : null;
}

function cleanNonNegInt(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100000, Math.round(n)));
}

function cleanIsoTimestamp(val: unknown): string {
  if (typeof val === 'string' && val.trim()) {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return new Date().toISOString();
}

// Row mappers (snake_case DB <-> PascalCase/camelCase app types)
function mapAbsenceRow(row: Record<string, unknown>) {
  const walkIn = Number(row.walk_in_quota);
  return {
    ID: String(row.id || ''),
    DepartmentId: String(row.department_id || ''),
    DoctorName: String(row.doctor_name || '-'),
    AllDay: Boolean(row.all_day),
    DateStart: String(row.date_start || ''),
    TimeStart: String(row.time_start || ''),
    DateEnd: String(row.date_end || row.date_start || ''),
    TimeEnd: String(row.time_end || ''),
    Reason: String(row.reason || ''),
    Note: String(row.note || ''),
    CreatedAt: String(row.created_at || ''),
    CalendarEventId: String(row.calendar_event_id || ''),
    TimeType: String(row.time_type || 'in'),
    UpdatedBy: String(row.updated_by || ''),
    WalkInQuota: Number.isFinite(walkIn) && walkIn > 0 ? walkIn : '',
    AffectedPatients: Number(row.affected_patients) || 0,
    ReplacementDoc: String(row.replacement_doc || ''),
    PatientManagement: String(row.patient_management || ''),
    NotificationStatus: String(row.notification_status || 'ปกติ'),
    Specialty: String(row.specialty || ''),
  };
}

function toAbsenceDbRow(input: Record<string, unknown>) {
  const id = cleanStr(input.ID ?? input.id, 120);
  const departmentId = cleanStr(input.DepartmentId ?? input.departmentId, 120);
  const dateStart = cleanDate(input.DateStart ?? input.dateStart);
  const dateEnd = cleanDate(input.DateEnd ?? input.dateEnd) || dateStart;
  const reason = cleanStr(input.Reason ?? input.reason, 200);
  if (!id || !departmentId || !dateStart || !dateEnd || !reason) {
    return null;
  }
  const timeTypeRaw = cleanStr(input.TimeType ?? input.timeType, 32, 'in');
  const timeType = ['in', 'out', 'out_weekend', 'both', 'all_day'].includes(timeTypeRaw)
    ? timeTypeRaw
    : 'in';

  return {
    id,
    department_id: departmentId,
    doctor_name: cleanStr(input.DoctorName ?? input.doctorName, 160, '-'),
    all_day: Boolean(input.AllDay ?? input.allDay),
    date_start: dateStart,
    time_start: cleanStr(input.TimeStart ?? input.timeStart, 16),
    date_end: dateEnd,
    time_end: cleanStr(input.TimeEnd ?? input.timeEnd, 16),
    reason,
    note: cleanStr(input.Note ?? input.note, 1000),
    created_at: cleanIsoTimestamp(input.CreatedAt ?? input.createdAt),
    calendar_event_id: cleanStr(input.CalendarEventId ?? input.calendarEventId, 240),
    time_type: timeType,
    updated_by: cleanStr(input.UpdatedBy ?? input.updatedBy, 160),
    walk_in_quota: cleanNonNegInt(input.WalkInQuota ?? input.walkInQuota, 0),
    affected_patients: cleanNonNegInt(input.AffectedPatients ?? input.affectedPatients, 0),
    replacement_doc: cleanStr(input.ReplacementDoc ?? input.replacementDoc, 160),
    patient_management: cleanStr(input.PatientManagement ?? input.patientManagement, 300),
    notification_status: cleanStr(input.NotificationStatus ?? input.notificationStatus, 60, 'ปกติ'),
    specialty: cleanStr(input.Specialty ?? input.specialty, 120),
    last_modified: new Date().toISOString(),
  };
}

function mapQueueRow(row: Record<string, unknown>) {
  const maxQ = Number(row.max_quota) || 0;
  const currQ = row.current_quota !== null && row.current_quota !== undefined ? Number(row.current_quota) : maxQ;
  return {
    KeyDateDeptDoc: String(row.key_date_dept_doc || ''),
    Date: String(row.date || ''),
    DepartmentId: String(row.department_id || ''),
    DoctorName: String(row.doctor_name || '-'),
    MaxQuota: maxQ,
    CurrentQuota: currQ,
    LastUpdatedBy: String(row.last_updated_by || ''),
  };
}

function toQueueDbRow(input: Record<string, unknown>) {
  const date = cleanDate(input.Date ?? input.date);
  const departmentId = cleanStr(input.DepartmentId ?? input.departmentId, 120);
  const doctorName = cleanStr(input.DoctorName ?? input.doctorName, 160, '-');
  if (!date || !departmentId) return null;
  const rawKey = cleanStr(
    input.KeyDateDeptDoc ?? input.keyDateDeptDoc,
    360,
    `${date}_${departmentId}_${normalizeDoctorName(doctorName)}`
  );
  if (!rawKey) return null;
  return {
    key_date_dept_doc: rawKey,
    date,
    department_id: departmentId,
    doctor_name: doctorName,
    max_quota: cleanNonNegInt(input.MaxQuota ?? input.maxQuota, 0),
    current_quota: cleanNonNegInt(input.CurrentQuota ?? input.currentQuota, 0),
    last_updated_by: cleanStr(input.LastUpdatedBy ?? input.lastUpdatedBy, 160),
    last_modified: new Date().toISOString(),
  };
}

function mapWalkInRow(row: Record<string, unknown>) {
  return {
    KeyDateDept: String(row.key_date_dept || ''),
    Date: String(row.date || ''),
    DepartmentId: String(row.department_id || ''),
    DepartmentName: String(row.department_name || ''),
    Count: Number(row.count) || 0,
    NurseName: String(row.nurse_name || ''),
    LastUpdated: String(row.last_updated || ''),
    UpdatedBy: String(row.updated_by || ''),
  };
}

function toWalkInDbRow(input: Record<string, unknown>) {
  const date = cleanDate(input.Date ?? input.date);
  const departmentId = cleanStr(input.DepartmentId ?? input.departmentId, 120);
  if (!date || !departmentId) return null;
  const key = cleanStr(input.KeyDateDept ?? input.keyDateDept, 260, `${date}_${departmentId}`);
  if (!key) return null;
  return {
    key_date_dept: key,
    date,
    department_id: departmentId,
    department_name: cleanStr(input.DepartmentName ?? input.departmentName, 160),
    count: cleanNonNegInt(input.Count ?? input.count, 0),
    nurse_name: cleanStr(input.NurseName ?? input.nurseName, 160),
    last_updated: cleanIsoTimestamp(input.LastUpdated ?? input.lastUpdated),
    updated_by: cleanStr(input.UpdatedBy ?? input.updatedBy, 160),
  };
}

function mapHolidayRow(row: Record<string, unknown>) {
  return {
    id: String(row.id || ''),
    title: String(row.title || ''),
    start: String(row.start || ''),
    note: row.note ? String(row.note) : '',
    isCustom: true,
    createdBy: row.created_by ? String(row.created_by) : '',
    createdAt: row.created_at ? String(row.created_at) : '',
  };
}

function toHolidayDbRow(input: Record<string, unknown>) {
  const start = cleanDate(input.start);
  const title = cleanStr(input.title, 160);
  if (!start || !title) return null;
  const id = cleanStr(input.id, 100, `hosp_hol_${start}`);
  if (!id) return null;
  return {
    id,
    title,
    start,
    note: cleanStr(input.note, 400),
    is_custom: true,
    created_by: cleanStr(input.createdBy ?? input.created_by, 120),
    created_at: cleanIsoTimestamp(input.createdAt ?? input.created_at),
  };
}

// SSE client registry for real-time cross-device updates when Supabase is active
const sseClients = new Set<Response>();

function broadcastSSE(eventType: string, payload: unknown) {
  if (sseClients.size === 0) return;
  const msg = `data: ${JSON.stringify({ type: eventType, data: payload, ts: Date.now() })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(msg);
    } catch {
      sseClients.delete(res);
    }
  }
}

function ensureSupabaseRealtime(supabase: SupabaseClient) {
  if (realtimeAttached) return;
  realtimeAttached = true;
  try {
    supabase
      .channel('pcmc-db-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'absence_records' }, (payload) => {
        if (payload.eventType === 'DELETE') {
          const oldId = (payload.old as Record<string, unknown>)?.id;
          if (oldId) broadcastSSE('ABSENCE_DELETED', { id: String(oldId) });
        } else if (payload.new) {
          broadcastSSE('ABSENCE_SAVED', mapAbsenceRow(payload.new as Record<string, unknown>));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'walk_in_quotas' }, (payload) => {
        if (payload.eventType === 'DELETE') {
          const oldKey = (payload.old as Record<string, unknown>)?.key_date_dept_doc;
          if (oldKey) broadcastSSE('QUEUE_DELETED', { keyDateDeptDoc: String(oldKey) });
        } else if (payload.new) {
          broadcastSSE('QUEUE_SAVED', mapQueueRow(payload.new as Record<string, unknown>));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_walk_in_counts' }, (payload) => {
        if (payload.new) {
          broadcastSSE('WALKIN_SAVED', mapWalkInRow(payload.new as Record<string, unknown>));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'custom_holidays' }, (payload) => {
        if (payload.eventType === 'DELETE') {
          const oldId = (payload.old as Record<string, unknown>)?.id;
          if (oldId) broadcastSSE('CUSTOM_HOLIDAY_DELETED', { id: String(oldId) });
        } else if (payload.new) {
          broadcastSSE('CUSTOM_HOLIDAY_SAVED', mapHolidayRow(payload.new as Record<string, unknown>));
        }
      })
      .subscribe();
  } catch (err) {
    realtimeAttached = false;
    console.warn('Supabase Realtime channel warning:', err instanceof Error ? err.message : String(err));
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  // Proxy Google Calendar Thailand public holidays (fixed allowlisted upstream URL)
  app.get('/api/gcal-holidays', async (_req: Request, res: Response) => {
    try {
      const upstream = await fetch(THAILAND_HOLIDAY_ICS_URL);
      if (!upstream.ok) {
        return res.status(upstream.status).send('Failed to fetch calendar feed');
      }
      const text = await upstream.text();
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(text);
    } catch {
      return res.status(502).send('Upstream calendar unavailable');
    }
  });

  // Database provider status check (never exposes credentials or URLs)
  app.get('/api/db/status', async (_req: Request, res: Response) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return res.json({
        provider: 'firestore',
        supabaseConfigured: false,
        connected: true,
        message: 'Supabase environment variables are not configured; using active cloud Firestore.',
      });
    }

    try {
      const [absRes, qRes, wRes, hRes] = await Promise.all([
        supabase.from('absence_records').select('*', { count: 'exact', head: true }),
        supabase.from('walk_in_quotas').select('*', { count: 'exact', head: true }),
        supabase.from('daily_walk_in_counts').select('*', { count: 'exact', head: true }),
        supabase.from('custom_holidays').select('*', { count: 'exact', head: true }),
      ]);

      const firstErr = absRes.error || qRes.error || wRes.error || hRes.error;
      if (firstErr) {
        console.error('Supabase status error:', firstErr.message);
        return res.status(503).json({
          provider: 'supabase',
          supabaseConfigured: true,
          connected: false,
          error: 'ไม่สามารถเข้าถึงตารางใน Supabase ได้ กรุณารันไฟล์ supabase/schema.sql ใน SQL Editor',
        });
      }

      return res.json({
        provider: 'supabase',
        supabaseConfigured: true,
        connected: true,
        counts: {
          events: absRes.count ?? 0,
          queues: qRes.count ?? 0,
          walkInCounts: wRes.count ?? 0,
          customHolidays: hRes.count ?? 0,
        },
      });
    } catch (err) {
      console.error('Supabase connection exception:', err instanceof Error ? err.message : String(err));
      return res.status(503).json({
        provider: 'supabase',
        supabaseConfigured: true,
        connected: false,
        error: 'การเชื่อมต่อกับ Supabase ขัดข้องชั่วคราว',
      });
    }
  });

  // SSE stream for real-time updates when Supabase is active
  app.get('/api/db/events', (req: Request, res: Response) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return res.status(204).end();
    }
    ensureSupabaseRealtime(supabase);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(': connected\n\n');

    sseClients.add(res);
    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  // Middleware to ensure Supabase is configured on /api/db/* data routes
  const requireSupabase = (req: Request, res: Response): SupabaseClient | null => {
    const client = getSupabaseClient();
    if (!client) {
      res.status(503).json({ error: 'Supabase is not configured on this server.' });
      return null;
    }
    ensureSupabaseRealtime(client);
    return client;
  };

  // Batch read all 4 tables from Supabase
  app.get('/api/db/state', async (req: Request, res: Response) => {
    const supabase = requireSupabase(req, res);
    if (!supabase) return;

    try {
      const [absRes, qRes, wRes, hRes] = await Promise.all([
        supabase.from('absence_records').select('*').order('date_start', { ascending: false }).limit(5000),
        supabase.from('walk_in_quotas').select('*').order('date', { ascending: false }).limit(5000),
        supabase.from('daily_walk_in_counts').select('*').order('date', { ascending: false }).limit(5000),
        supabase.from('custom_holidays').select('*').order('start', { ascending: true }).limit(1000),
      ]);

      const err = absRes.error || qRes.error || wRes.error || hRes.error;
      if (err) {
        console.error('Supabase state read error:', err.message);
        return res.status(500).json({ error: 'Failed to load database state' });
      }

      return res.json({
        events: (absRes.data || []).map((r) => mapAbsenceRow(r as Record<string, unknown>)),
        queues: (qRes.data || []).map((r) => mapQueueRow(r as Record<string, unknown>)),
        walkInCounts: (wRes.data || []).map((r) => mapWalkInRow(r as Record<string, unknown>)),
        customHolidays: (hRes.data || []).map((r) => mapHolidayRow(r as Record<string, unknown>)),
      });
    } catch (err) {
      console.error('Supabase state exception:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({ error: 'Database query failed' });
    }
  });

  // Upsert absence record
  const getDoctorComparisonKeyServer = (name?: string): string => {
    const norm = normalizeDoctorName(name);
    if (norm === '-') return '-';
    return norm.replace(/\s*\([^)]*\)\s*$/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  };

  const normalizeShiftServer = (timeType: string, allDay: boolean, timeStart: string, timeEnd: string): string => {
    if (['in', 'out', 'out_weekend', 'both'].includes(timeType)) return timeType;
    if (allDay) return 'in';
    const st = timeStart.substring(0, 5);
    const et = timeEnd.substring(0, 5);
    if (st === '16:00' && et === '20:00') return 'out';
    if (st === '08:00' && et === '12:00') return 'out_weekend';
    if (st === '08:00' && et === '20:00') return 'both';
    return 'in';
  };

  const shiftsOverlapServer = (a: string, b: string): boolean => {
    if (a === b) return true;
    if (a === 'both' && (b === 'in' || b === 'out')) return true;
    if (b === 'both' && (a === 'in' || a === 'out')) return true;
    return false;
  };

  app.post('/api/db/absences', async (req: Request, res: Response) => {
    const supabase = requireSupabase(req, res);
    if (!supabase) return;

    const row = toAbsenceDbRow((req.body || {}) as Record<string, unknown>);
    if (!row) {
      return res.status(400).json({ error: 'Invalid absence record payload' });
    }

    try {
      const targetDocKey = getDoctorComparisonKeyServer(row.doctor_name);
      if (targetDocKey !== '-') {
        const { data: candidates, error: dupErr } = await supabase
          .from('absence_records')
          .select('id, doctor_name, date_start, date_end, time_type, all_day, time_start, time_end, specialty, reason')
          .eq('department_id', row.department_id)
          .neq('id', row.id)
          .lte('date_start', row.date_end)
          .gte('date_end', row.date_start);

        if (!dupErr && Array.isArray(candidates)) {
          const newShift = normalizeShiftServer(row.time_type, row.all_day, row.time_start, row.time_end);
          const conflict = candidates.find((c) => {
            const cRec = c as Record<string, unknown>;
            if (getDoctorComparisonKeyServer(String(cRec.doctor_name || '')) !== targetDocKey) return false;
            const cShift = normalizeShiftServer(
              String(cRec.time_type || ''),
              Boolean(cRec.all_day),
              String(cRec.time_start || ''),
              String(cRec.time_end || '')
            );
            return shiftsOverlapServer(newShift, cShift);
          });
          if (conflict) {
            return res.status(409).json({
              error: `พบชื่อแพทย์ซ้ำ (${row.doctor_name}) ในแผนก วัน และช่วงเวลาเดียวกันแล้ว กรุณาแก้ไขรายการเดิมแทน`,
              conflictId: (conflict as Record<string, unknown>).id,
            });
          }
        }
      }

      const { error } = await supabase.from('absence_records').upsert(row, { onConflict: 'id' });
      if (error) {
        console.error('Supabase absence upsert error:', error.message);
        return res.status(500).json({ error: 'Failed to save absence record' });
      }
      const mapped = mapAbsenceRow(row);
      broadcastSSE('ABSENCE_SAVED', mapped);
      return res.json({ success: true, record: mapped });
    } catch (err) {
      console.error('Supabase absence upsert exception:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({ error: 'Failed to save absence record' });
    }
  });

  // Delete absence record
  app.delete('/api/db/absences/:id', async (req: Request, res: Response) => {
    const supabase = requireSupabase(req, res);
    if (!supabase) return;

    const id = cleanStr(req.params.id, 120);
    if (!id) {
      return res.status(400).json({ error: 'Invalid absence ID' });
    }

    try {
      const { error } = await supabase.from('absence_records').delete().eq('id', id);
      if (error) {
        console.error('Supabase absence delete error:', error.message);
        return res.status(500).json({ error: 'Failed to delete absence record' });
      }
      broadcastSSE('ABSENCE_DELETED', { id });
      return res.json({ success: true, id });
    } catch (err) {
      console.error('Supabase absence delete exception:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({ error: 'Failed to delete absence record' });
    }
  });

  // Upsert walk-in quota
  app.post('/api/db/queues', async (req: Request, res: Response) => {
    const supabase = requireSupabase(req, res);
    if (!supabase) return;

    const row = toQueueDbRow((req.body || {}) as Record<string, unknown>);
    if (!row) {
      return res.status(400).json({ error: 'Invalid queue payload' });
    }

    try {
      const { error } = await supabase
        .from('walk_in_quotas')
        .upsert(row, { onConflict: 'key_date_dept_doc' });
      if (error) {
        console.error('Supabase queue upsert error:', error.message);
        return res.status(500).json({ error: 'Failed to save queue record' });
      }
      const mapped = mapQueueRow(row);
      broadcastSSE('QUEUE_SAVED', mapped);
      return res.json({ success: true, record: mapped });
    } catch (err) {
      console.error('Supabase queue upsert exception:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({ error: 'Failed to save queue record' });
    }
  });

  // Delete single walk-in quota by key
  app.post('/api/db/queues/delete', async (req: Request, res: Response) => {
    const supabase = requireSupabase(req, res);
    if (!supabase) return;

    const key = cleanStr(req.body?.keyDateDeptDoc, 360);
    if (!key) {
      return res.status(400).json({ error: 'Invalid queue key' });
    }

    try {
      const { error } = await supabase.from('walk_in_quotas').delete().eq('key_date_dept_doc', key);
      if (error) {
        console.error('Supabase queue delete error:', error.message);
        return res.status(500).json({ error: 'Failed to delete queue record' });
      }
      broadcastSSE('QUEUE_DELETED', { keyDateDeptDoc: key });
      return res.json({ success: true, keyDateDeptDoc: key });
    } catch (err) {
      console.error('Supabase queue delete exception:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({ error: 'Failed to delete queue record' });
    }
  });

  // Delete matching walk-in quotas across date range + department + doctor
  app.post('/api/db/queues/delete-matching', async (req: Request, res: Response) => {
    const supabase = requireSupabase(req, res);
    if (!supabase) return;

    const datesRaw = Array.isArray(req.body?.dates) ? req.body.dates : [];
    const dates = datesRaw.map((d: unknown) => cleanDate(d)).filter((d: string | null): d is string => Boolean(d));
    const departmentId = cleanStr(req.body?.departmentId, 120);
    const doctorName = cleanStr(req.body?.doctorName, 160, '-');
    const extraKeysRaw = Array.isArray(req.body?.extraKeys) ? req.body.extraKeys : [];
    const extraKeys = extraKeysRaw.map((k: unknown) => cleanStr(k, 360)).filter(Boolean);

    if (dates.length === 0 || !departmentId) {
      return res.status(400).json({ error: 'Invalid delete-matching parameters' });
    }

    const normTargetDoc = normalizeDoctorName(doctorName);

    try {
      const { data: existingRows, error: fetchErr } = await supabase
        .from('walk_in_quotas')
        .select('key_date_dept_doc, date, doctor_name')
        .eq('department_id', departmentId)
        .in('date', dates);

      if (fetchErr) {
        console.error('Supabase queue match lookup error:', fetchErr.message);
        return res.status(500).json({ error: 'Failed to locate matching queues' });
      }

      const keysToDelete = new Set<string>(extraKeys);
      for (const row of existingRows || []) {
        const docNorm = normalizeDoctorName(String((row as Record<string, unknown>).doctor_name || ''));
        if (docNorm === normTargetDoc) {
          keysToDelete.add(String((row as Record<string, unknown>).key_date_dept_doc || ''));
        }
      }

      const keyList = Array.from(keysToDelete).filter(Boolean);
      if (keyList.length > 0) {
        const { error: delErr } = await supabase
          .from('walk_in_quotas')
          .delete()
          .in('key_date_dept_doc', keyList);
        if (delErr) {
          console.error('Supabase queue match delete error:', delErr.message);
          return res.status(500).json({ error: 'Failed to delete matching queues' });
        }
      }

      broadcastSSE('QUEUE_DELETED', {
        dates,
        departmentId,
        doctorName,
        keys: keyList,
        keyDateDeptDoc: `${dates[0]}_${departmentId}_${normTargetDoc}`,
      });
      return res.json({ success: true, deletedKeys: keyList });
    } catch (err) {
      console.error('Supabase queue delete-matching exception:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({ error: 'Failed to delete matching queues' });
    }
  });

  // Upsert walk-in count
  app.post('/api/db/walkins', async (req: Request, res: Response) => {
    const supabase = requireSupabase(req, res);
    if (!supabase) return;

    const row = toWalkInDbRow((req.body || {}) as Record<string, unknown>);
    if (!row) {
      return res.status(400).json({ error: 'Invalid walk-in payload' });
    }

    try {
      const { error } = await supabase
        .from('daily_walk_in_counts')
        .upsert(row, { onConflict: 'key_date_dept' });
      if (error) {
        console.error('Supabase walk-in upsert error:', error.message);
        return res.status(500).json({ error: 'Failed to save walk-in count' });
      }
      const mapped = mapWalkInRow(row);
      broadcastSSE('WALKIN_SAVED', mapped);
      return res.json({ success: true, record: mapped });
    } catch (err) {
      console.error('Supabase walk-in upsert exception:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({ error: 'Failed to save walk-in count' });
    }
  });

  // Upsert custom hospital holiday
  app.post('/api/db/custom-holidays', async (req: Request, res: Response) => {
    const supabase = requireSupabase(req, res);
    if (!supabase) return;

    const row = toHolidayDbRow((req.body || {}) as Record<string, unknown>);
    if (!row) {
      return res.status(400).json({ error: 'Invalid holiday payload' });
    }

    try {
      const { error } = await supabase.from('custom_holidays').upsert(row, { onConflict: 'id' });
      if (error) {
        console.error('Supabase holiday upsert error:', error.message);
        return res.status(500).json({ error: 'Failed to save custom holiday' });
      }
      const mapped = mapHolidayRow(row);
      broadcastSSE('CUSTOM_HOLIDAY_SAVED', mapped);
      return res.json({ success: true, record: mapped });
    } catch (err) {
      console.error('Supabase holiday upsert exception:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({ error: 'Failed to save custom holiday' });
    }
  });

  // Delete custom hospital holiday
  app.delete('/api/db/custom-holidays/:id', async (req: Request, res: Response) => {
    const supabase = requireSupabase(req, res);
    if (!supabase) return;

    const id = cleanStr(req.params.id, 100);
    if (!id) {
      return res.status(400).json({ error: 'Invalid holiday ID' });
    }

    try {
      const { error } = await supabase.from('custom_holidays').delete().eq('id', id);
      if (error) {
        console.error('Supabase holiday delete error:', error.message);
        return res.status(500).json({ error: 'Failed to delete custom holiday' });
      }
      broadcastSSE('CUSTOM_HOLIDAY_DELETED', { id });
      return res.json({ success: true, id });
    } catch (err) {
      console.error('Supabase holiday delete exception:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({ error: 'Failed to delete custom holiday' });
    }
  });

  // 1-Click batch migration import into Supabase
  app.post('/api/db/import-batch', async (req: Request, res: Response) => {
    const supabase = requireSupabase(req, res);
    if (!supabase) return;

    const eventsRaw = Array.isArray(req.body?.events) ? req.body.events : [];
    const queuesRaw = Array.isArray(req.body?.queues) ? req.body.queues : [];
    const walkInsRaw = Array.isArray(req.body?.walkInCounts) ? req.body.walkInCounts : [];
    const holidaysRaw = Array.isArray(req.body?.customHolidays) ? req.body.customHolidays : [];

    const eventRows = eventsRaw
      .map((r: unknown) => toAbsenceDbRow((r || {}) as Record<string, unknown>))
      .filter((r: ReturnType<typeof toAbsenceDbRow>): r is NonNullable<ReturnType<typeof toAbsenceDbRow>> => Boolean(r));
    const queueRows = queuesRaw
      .map((r: unknown) => toQueueDbRow((r || {}) as Record<string, unknown>))
      .filter((r: ReturnType<typeof toQueueDbRow>): r is NonNullable<ReturnType<typeof toQueueDbRow>> => Boolean(r));
    const walkInRows = walkInsRaw
      .map((r: unknown) => toWalkInDbRow((r || {}) as Record<string, unknown>))
      .filter((r: ReturnType<typeof toWalkInDbRow>): r is NonNullable<ReturnType<typeof toWalkInDbRow>> => Boolean(r));
    const holidayRows = holidaysRaw
      .map((r: unknown) => toHolidayDbRow((r || {}) as Record<string, unknown>))
      .filter((r: ReturnType<typeof toHolidayDbRow>): r is NonNullable<ReturnType<typeof toHolidayDbRow>> => Boolean(r));

    try {
      if (eventRows.length > 0) {
        const { error } = await supabase.from('absence_records').upsert(eventRows, { onConflict: 'id' });
        if (error) throw new Error(`absence_records: ${error.message}`);
      }
      if (queueRows.length > 0) {
        const { error } = await supabase
          .from('walk_in_quotas')
          .upsert(queueRows, { onConflict: 'key_date_dept_doc' });
        if (error) throw new Error(`walk_in_quotas: ${error.message}`);
      }
      if (walkInRows.length > 0) {
        const { error } = await supabase
          .from('daily_walk_in_counts')
          .upsert(walkInRows, { onConflict: 'key_date_dept' });
        if (error) throw new Error(`daily_walk_in_counts: ${error.message}`);
      }
      if (holidayRows.length > 0) {
        const { error } = await supabase.from('custom_holidays').upsert(holidayRows, { onConflict: 'id' });
        if (error) throw new Error(`custom_holidays: ${error.message}`);
      }

      broadcastSSE('FULL_STATE_REFRESH', {
        events: eventRows.length,
        queues: queueRows.length,
        walkInCounts: walkInRows.length,
        customHolidays: holidayRows.length,
      });

      return res.json({
        success: true,
        imported: {
          events: eventRows.length,
          queues: queueRows.length,
          walkInCounts: walkInRows.length,
          customHolidays: holidayRows.length,
        },
      });
    } catch (err) {
      console.error('Supabase batch import error:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({ error: 'นำเข้าข้อมูลไปยัง Supabase ไม่สำเร็จ กรุณาตรวจสอบว่าได้สร้างตารางจาก schema.sql แล้ว' });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
