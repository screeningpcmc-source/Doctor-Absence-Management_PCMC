import { AbsenceRecord, QueueRecord, WalkInCountRecord, HolidayItem } from '../types';
import {
  subscribeToAbsences,
  subscribeToQueues,
  subscribeToWalkIns,
  subscribeToCustomHolidays,
  saveAbsenceToFirestore,
  deleteAbsenceFromFirestore,
  saveQueueToFirestore,
  deleteQueueFromFirestore,
  deleteMatchingQueuesFromFirestore,
  saveWalkInToFirestore,
  saveCustomHolidayToFirestore,
  deleteCustomHolidayFromFirestore,
  seedFirestoreIfEmptyOnce,
  broadcastHospitalEvent,
  subscribeToBroadcast,
  checkFirestoreStatus,
} from './firestoreSync';

export type DbProvider = 'supabase' | 'firestore';

export interface DbStatusResponse {
  provider: DbProvider;
  supabaseConfigured: boolean;
  connected: boolean;
  counts?: {
    events: number;
    queues: number;
    walkInCounts: number;
    customHolidays: number;
  };
  message?: string;
  error?: string;
}

export interface DatabaseStateSnapshot {
  events: AbsenceRecord[];
  queues: QueueRecord[];
  walkInCounts: WalkInCountRecord[];
  customHolidays: HolidayItem[];
}

export interface DatabaseCallbacks {
  onProviderChange?: (provider: DbProvider) => void;
  onAbsences: (records: AbsenceRecord[], meta?: { fromCache: boolean; isInitial: boolean }) => void;
  onQueues: (queues: QueueRecord[]) => void;
  onWalkIns: (walkIns: WalkInCountRecord[]) => void;
  onCustomHolidays: (holidays: HolidayItem[]) => void;
  onRealtimeEvent?: (type: string, data: any) => void;
}

let activeProvider: DbProvider = 'firestore';
let cachedStatus: DbStatusResponse | null = null;
let statusPromise: Promise<DbStatusResponse> | null = null;

export function getActiveDbProvider(): DbProvider {
  return activeProvider;
}

/**
 * Query server /api/db/status to determine whether Supabase is configured & reachable.
 * Never exposes Supabase credentials to the client.
 */
export async function getDbStatus(forceRefresh = false): Promise<DbStatusResponse> {
  if (!forceRefresh && cachedStatus) return cachedStatus;
  if (!forceRefresh && statusPromise) return statusPromise;

  const task = (async (): Promise<DbStatusResponse> => {
    try {
      const res = await fetch('/api/db/status', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (json && (json.provider === 'supabase' || json.provider === 'firestore')) {
        const status: DbStatusResponse = {
          provider: json.provider,
          supabaseConfigured: Boolean(json.supabaseConfigured),
          connected: Boolean(json.connected),
          counts: json.counts,
          message: json.message,
          error: json.error,
        };
        // Only activate Supabase client routing when configured AND reachable
        activeProvider =
          status.provider === 'supabase' && status.supabaseConfigured && status.connected
            ? 'supabase'
            : 'firestore';
        cachedStatus = status;
        return status;
      }
    } catch {
      // Static preview or unreachable server — seamlessly remain on Firestore
    }
    const fallback: DbStatusResponse = {
      provider: 'firestore',
      supabaseConfigured: false,
      connected: true,
      message: 'ใช้ฐานข้อมูลคลาวด์ Firebase Firestore (Real-time)',
    };
    activeProvider = 'firestore';
    cachedStatus = fallback;
    return fallback;
  })();

  statusPromise = task;
  try {
    return await task;
  } finally {
    statusPromise = null;
  }
}

async function fetchSupabaseState(): Promise<DatabaseStateSnapshot | null> {
  try {
    const res = await fetch('/api/db/state', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      events: Array.isArray(data.events) ? data.events : [],
      queues: Array.isArray(data.queues) ? data.queues : [],
      walkInCounts: Array.isArray(data.walkInCounts) ? data.walkInCounts : [],
      customHolidays: Array.isArray(data.customHolidays) ? data.customHolidays : [],
    };
  } catch (err) {
    console.warn('Could not fetch Supabase state:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/**
 * Subscribe to the active database (Supabase via /api/db/state + SSE when configured
 * and connected, or Firebase Firestore onSnapshot otherwise).
 */
export function subscribeToDatabase(callbacks: DatabaseCallbacks): () => void {
  let cancelled = false;
  const cleanups: Array<() => void> = [];

  const attachFirestore = () => {
    activeProvider = 'firestore';
    callbacks.onProviderChange?.('firestore');
    cleanups.push(subscribeToAbsences(callbacks.onAbsences));
    cleanups.push(subscribeToQueues(callbacks.onQueues));
    cleanups.push(subscribeToWalkIns(callbacks.onWalkIns));
    cleanups.push(subscribeToCustomHolidays(callbacks.onCustomHolidays));
  };

  getDbStatus(true).then(async (status) => {
    if (cancelled) return;

    if (status.provider === 'supabase' && status.supabaseConfigured && status.connected) {
      const initial = await fetchSupabaseState();
      if (cancelled) return;

      if (!initial) {
        attachFirestore();
        return;
      }

      activeProvider = 'supabase';
      callbacks.onProviderChange?.('supabase');
      callbacks.onAbsences(initial.events, { fromCache: false, isInitial: true });
      callbacks.onQueues(initial.queues);
      callbacks.onWalkIns(initial.walkInCounts);
      callbacks.onCustomHolidays(initial.customHolidays);

      try {
        const es = new EventSource('/api/db/events');
        let hasOpenedOnce = false;

        es.onopen = () => {
          if (hasOpenedOnce) {
            fetchSupabaseState().then((fresh) => {
              if (!cancelled && fresh) {
                callbacks.onAbsences(fresh.events, { fromCache: false, isInitial: false });
                callbacks.onQueues(fresh.queues);
                callbacks.onWalkIns(fresh.walkInCounts);
                callbacks.onCustomHolidays(fresh.customHolidays);
              }
            });
          }
          hasOpenedOnce = true;
        };

        es.onmessage = (evt) => {
          if (cancelled || !evt.data) return;
          try {
            const payload = JSON.parse(evt.data);
            if (!payload?.type) return;
            if (payload.type === 'FULL_STATE_REFRESH') {
              fetchSupabaseState().then((fresh) => {
                if (!cancelled && fresh) {
                  callbacks.onAbsences(fresh.events, { fromCache: false, isInitial: false });
                  callbacks.onQueues(fresh.queues);
                  callbacks.onWalkIns(fresh.walkInCounts);
                  callbacks.onCustomHolidays(fresh.customHolidays);
                }
              });
              return;
            }
            callbacks.onRealtimeEvent?.(payload.type, payload.data);
          } catch {
            // ignore malformed keep-alive frame
          }
        };

        cleanups.push(() => es.close());
      } catch (err) {
        console.warn('SSE unavailable, using cross-tab BroadcastChannel:', err);
      }
      return;
    }

    attachFirestore();
  });

  return () => {
    cancelled = true;
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      try {
        fn?.();
      } catch {}
    }
  };
}

async function postJson(url: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch (err) {
    console.warn(`DB request failed (${url}):`, err instanceof Error ? err.message : String(err));
    return false;
  }
}

async function deleteJson(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'DELETE' });
    return res.ok;
  } catch (err) {
    console.warn(`DB delete failed (${url}):`, err instanceof Error ? err.message : String(err));
    return false;
  }
}

export interface SaveAbsenceResult {
  ok: boolean;
  conflict?: boolean;
  error?: string;
}

export async function saveAbsenceRecord(record: AbsenceRecord): Promise<SaveAbsenceResult> {
  if (activeProvider === 'supabase') {
    try {
      const res = await fetch('/api/db/absences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record),
      });
      if (res.status === 409) {
        const json = await res.json().catch(() => ({}));
        return {
          ok: false,
          conflict: true,
          error: json.error || 'พบชื่อแพทย์ซ้ำในวันและช่วงเวลาเดียวกัน',
        };
      }
      if (!res.ok) {
        return { ok: false, error: 'บันทึกข้อมูลไม่สำเร็จ' };
      }
      broadcastHospitalEvent('ABSENCE_SAVED', record);
      return { ok: true };
    } catch (err) {
      console.warn('DB request failed (/api/db/absences):', err instanceof Error ? err.message : String(err));
      return { ok: false, error: 'ไม่สามารถติดต่อเซิร์ฟเวอร์ได้' };
    }
  }
  await saveAbsenceToFirestore(record);
  return { ok: true };
}

export async function deleteAbsenceRecord(id: string): Promise<void> {
  if (activeProvider === 'supabase') {
    const ok = await deleteJson(`/api/db/absences/${encodeURIComponent(String(id))}`);
    if (ok) broadcastHospitalEvent('ABSENCE_DELETED', { id });
    return;
  }
  await deleteAbsenceFromFirestore(id);
}

export async function saveQueueRecord(queue: QueueRecord): Promise<void> {
  if (activeProvider === 'supabase') {
    const ok = await postJson('/api/db/queues', queue);
    if (ok) broadcastHospitalEvent('QUEUE_SAVED', queue);
    return;
  }
  await saveQueueToFirestore(queue);
}

export async function deleteQueueRecord(keyDateDeptDoc: string): Promise<void> {
  if (activeProvider === 'supabase') {
    const ok = await postJson('/api/db/queues/delete', { keyDateDeptDoc });
    if (ok) broadcastHospitalEvent('QUEUE_DELETED', { keyDateDeptDoc });
    return;
  }
  await deleteQueueFromFirestore(keyDateDeptDoc);
}

export async function deleteMatchingQueues(
  dates: string[],
  departmentId: string,
  doctorName: string,
  extraKeys: string[] = []
): Promise<void> {
  if (!dates.length || !departmentId) return;
  if (activeProvider === 'supabase') {
    const ok = await postJson('/api/db/queues/delete-matching', {
      dates,
      departmentId,
      doctorName,
      extraKeys,
    });
    if (ok) {
      broadcastHospitalEvent('QUEUE_DELETED', {
        dates,
        departmentId,
        doctorName,
        keys: extraKeys,
      });
    }
    return;
  }
  await deleteMatchingQueuesFromFirestore(dates, departmentId, doctorName, extraKeys);
}

export async function saveWalkInRecord(walkIn: WalkInCountRecord): Promise<void> {
  if (activeProvider === 'supabase') {
    const ok = await postJson('/api/db/walkins', walkIn);
    if (ok) broadcastHospitalEvent('WALKIN_SAVED', walkIn);
    return;
  }
  await saveWalkInToFirestore(walkIn);
}

export async function saveCustomHolidayRecord(holiday: HolidayItem): Promise<void> {
  const safeId = String(holiday.id || `hosp_hol_${holiday.start}`);
  const payload: HolidayItem = {
    ...holiday,
    id: safeId,
    isCustom: true,
    createdAt: holiday.createdAt || new Date().toISOString(),
  };
  if (activeProvider === 'supabase') {
    const ok = await postJson('/api/db/custom-holidays', payload);
    if (ok) broadcastHospitalEvent('CUSTOM_HOLIDAY_SAVED', payload);
    return;
  }
  await saveCustomHolidayToFirestore(payload);
}

export async function deleteCustomHolidayRecord(id: string): Promise<void> {
  if (activeProvider === 'supabase') {
    const ok = await deleteJson(`/api/db/custom-holidays/${encodeURIComponent(String(id))}`);
    if (ok) broadcastHospitalEvent('CUSTOM_HOLIDAY_DELETED', { id });
    return;
  }
  await deleteCustomHolidayFromFirestore(id);
}

export async function seedIfEmptyOnce(
  events: AbsenceRecord[],
  queues: QueueRecord[],
  walkInCounts: WalkInCountRecord[]
): Promise<void> {
  if (activeProvider === 'supabase') return;
  await seedFirestoreIfEmptyOnce(events, queues, walkInCounts);
}

/**
 * 1-click batch push of all current data into Supabase via server-side API route.
 */
export async function importBatchToSupabase(payload: DatabaseStateSnapshot): Promise<{
  success: boolean;
  imported?: {
    events: number;
    queues: number;
    walkInCounts: number;
    customHolidays: number;
  };
  error?: string;
}> {
  try {
    const res = await fetch('/api/db/import-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      return {
        success: false,
        error: json.error || 'นำเข้าข้อมูลไปยัง Supabase ไม่สำเร็จ',
      };
    }
    return {
      success: true,
      imported: json.imported,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'ไม่สามารถติดต่อเซิร์ฟเวอร์ได้',
    };
  }
}

export { broadcastHospitalEvent, subscribeToBroadcast, checkFirestoreStatus };
