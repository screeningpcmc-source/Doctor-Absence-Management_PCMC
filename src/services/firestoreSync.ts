import {
  getFirestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  getDoc,
  query,
  where,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import { initializeApp, getApps, getApp } from 'firebase/app';
import firebaseConfig from '../../firebase-applet-config.json';
import { AbsenceRecord, QueueRecord, WalkInCountRecord, HolidayItem } from '../types';
import { normalizeDoctorName } from '../utils/absence-logic';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const db = firebaseConfig.firestoreDatabaseId
  ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
  : getFirestore(app);

const COLLECTION_ABSENCES = 'absence_records';
const COLLECTION_QUEUES = 'walk_in_quotas';
const COLLECTION_WALKINS = 'daily_walk_in_counts';
const COLLECTION_CUSTOM_HOLIDAYS = 'custom_holidays';
const COLLECTION_SETTINGS = 'app_settings';
const DOC_PIN_USERS = 'pin_users';

// BroadcastChannel for instant zero-latency cross-tab synchronization on the same device
const BROADCAST_CHANNEL_NAME = 'pcmc_doctor_absence_channel';
let hospitalChannel: BroadcastChannel | null = null;
try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    hospitalChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
  }
} catch (e) {
  console.warn('BroadcastChannel not supported, falling back to storage/Firestore');
}

export const broadcastHospitalEvent = (type: string, data?: any) => {
  try {
    if (hospitalChannel) {
      hospitalChannel.postMessage({ type, data, timestamp: Date.now() });
    }
  } catch (e) {
    // Ignore error
  }
};

export const subscribeToBroadcast = (onEvent: (type: string, data?: any) => void): (() => void) => {
  if (!hospitalChannel) return () => {};
  const handler = (e: MessageEvent) => {
    if (e.data && e.data.type) {
      onEvent(e.data.type, e.data.data);
    }
  };
  hospitalChannel.addEventListener('message', handler);
  return () => {
    hospitalChannel?.removeEventListener('message', handler);
  };
};

/**
 * Check if Firestore is reachable and test read/write
 */
export const checkFirestoreStatus = async (): Promise<{
  success: boolean;
  count: number;
  error?: string;
}> => {
  try {
    const snap = await getDocs(collection(db, COLLECTION_ABSENCES));
    return { success: true, count: snap.docs.length };
  } catch (err: any) {
    return { success: false, count: 0, error: err.message || 'Firestore unreachable' };
  }
};

/**
 * Subscribe to real-time changes of Absence Records across all hospital devices.
 * Fires immediately with existing records, then whenever any machine saves/updates/deletes.
 */
export const subscribeToAbsences = (
  onUpdate: (records: AbsenceRecord[], meta?: { fromCache: boolean; isInitial: boolean }) => void,
  onError?: (err: Error) => void
): Unsubscribe => {
  let isInitial = true;
  try {
    const colRef = collection(db, COLLECTION_ABSENCES);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const records: AbsenceRecord[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          records.push({
            ID: data.id || docSnap.id,
            DepartmentId: data.departmentId || '',
            DoctorName: data.doctorName || '',
            AllDay: Boolean(data.allDay),
            DateStart: data.dateStart || '',
            TimeStart: data.timeStart || '',
            DateEnd: data.dateEnd || data.dateStart || '',
            TimeEnd: data.timeEnd || '',
            Reason: data.reason || '',
            Note: data.note || '',
            CreatedAt: data.createdAt || '',
            CalendarEventId: data.calendarEventId || '',
            TimeType: data.timeType || 'all_day',
            UpdatedBy: data.updatedBy || '',
            WalkInQuota:
              data.walkInQuota !== undefined && data.walkInQuota !== '' && data.walkInQuota !== 0
                ? Number(data.walkInQuota)
                : '',
            AffectedPatients: Number(data.affectedPatients) || 0,
            ReplacementDoc: data.replacementDoc || '',
            PatientManagement: data.patientManagement || '',
            NotificationStatus: data.notificationStatus || 'ปกติ',
            Specialty: data.specialty || '',
          });
        });

        // Always deliver server snapshots (including empty []) and subsequent snapshots so deletions propagate cleanly
        if (records.length > 0 || !snapshot.metadata.fromCache || !isInitial) {
          onUpdate(records, { fromCache: snapshot.metadata.fromCache, isInitial });
        }
        isInitial = false;
      },
      (error) => {
        console.warn('Firestore absences listener note:', error.message);
        if (onError) onError(error);
      }
    );
  } catch (err: any) {
    console.warn('Failed to attach Firestore absences listener:', err.message);
    return () => {};
  }
};

/**
 * Subscribe to Walk-in quotas in real-time
 */
const toSafeDocId = (key: string): string => key.replace(/\//g, '__slash__');
const fromSafeDocId = (id: string): string => id.replace(/__slash__/g, '/');

export const subscribeToQueues = (
  onUpdate: (queues: QueueRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe => {
  let isInitial = true;
  try {
    const colRef = collection(db, COLLECTION_QUEUES);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const queues: QueueRecord[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const maxQ = Number(data.maxQuota) || 0;
          const currQ = data.currentQuota !== undefined && data.currentQuota !== null ? Number(data.currentQuota) : maxQ;
          queues.push({
            KeyDateDeptDoc: data.keyDateDeptDoc || fromSafeDocId(docSnap.id),
            Date: data.date || '',
            DepartmentId: data.departmentId || '',
            DoctorName: data.doctorName || '',
            MaxQuota: maxQ,
            CurrentQuota: currQ,
            LastUpdatedBy: data.lastUpdatedBy || '',
          });
        });

        if (queues.length > 0 || !snapshot.metadata.fromCache || !isInitial) {
          onUpdate(queues);
        }
        isInitial = false;
      },
      (error) => {
        console.warn('Firestore queues listener note:', error.message);
        if (onError) onError(error);
      }
    );
  } catch (err: any) {
    return () => {};
  }
};

/**
 * Subscribe to Daily Walk-in counts in real-time
 */
export const subscribeToWalkIns = (
  onUpdate: (walkIns: WalkInCountRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe => {
  let isInitial = true;
  try {
    const colRef = collection(db, COLLECTION_WALKINS);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const counts: WalkInCountRecord[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          counts.push({
            KeyDateDept: data.keyDateDept || docSnap.id,
            Date: data.date || '',
            DepartmentId: data.departmentId || '',
            DepartmentName: data.departmentName || '',
            Count: Number(data.count) || 0,
            NurseName: data.nurseName || '',
            LastUpdated: data.lastUpdated || '',
            UpdatedBy: data.updatedBy || '',
          });
        });

        if (counts.length > 0 || !snapshot.metadata.fromCache || !isInitial) {
          onUpdate(counts);
        }
        isInitial = false;
      },
      (error) => {
        console.warn('Firestore walkin counts listener note:', error.message);
        if (onError) onError(error);
      }
    );
  } catch (err: any) {
    return () => {};
  }
};

/**
 * Save single Absence Record to Firestore cloud
 */
export const saveAbsenceToFirestore = async (record: AbsenceRecord): Promise<void> => {
  try {
    const docRef = doc(db, COLLECTION_ABSENCES, String(record.ID));
    await setDoc(docRef, {
      id: String(record.ID),
      departmentId: String(record.DepartmentId || ''),
      doctorName: String(record.DoctorName || '-'),
      allDay: Boolean(record.AllDay),
      dateStart: String(record.DateStart || ''),
      timeStart: String(record.TimeStart || ''),
      dateEnd: String(record.DateEnd || record.DateStart || ''),
      timeEnd: String(record.TimeEnd || ''),
      reason: String(record.Reason || ''),
      note: String(record.Note || ''),
      createdAt: String(record.CreatedAt || new Date().toISOString()),
      calendarEventId: String(record.CalendarEventId || ''),
      timeType: String(record.TimeType || 'all_day'),
      updatedBy: String(record.UpdatedBy || ''),
      walkInQuota: record.WalkInQuota ? Number(record.WalkInQuota) : 0,
      affectedPatients: Number(record.AffectedPatients) || 0,
      replacementDoc: String(record.ReplacementDoc || ''),
      patientManagement: String(record.PatientManagement || ''),
      notificationStatus: String(record.NotificationStatus || 'ปกติ'),
      specialty: String(record.Specialty || ''),
      _lastModified: new Date().toISOString(),
    });
    broadcastHospitalEvent('ABSENCE_SAVED', record);
  } catch (err: any) {
    console.warn('Could not save absence to Firestore:', err.message);
  }
};

/**
 * Delete Absence Record from Firestore cloud
 */
export const deleteAbsenceFromFirestore = async (id: string): Promise<void> => {
  try {
    const docRef = doc(db, COLLECTION_ABSENCES, String(id));
    await deleteDoc(docRef);
    broadcastHospitalEvent('ABSENCE_DELETED', { id });
  } catch (err: any) {
    console.warn('Could not delete absence from Firestore:', err.message);
  }
};

/**
 * Save single Walk-in Quota to Firestore cloud
 */
export const saveQueueToFirestore = async (queue: QueueRecord): Promise<void> => {
  try {
    const rawKey = queue.KeyDateDeptDoc || `${queue.Date}_${queue.DepartmentId}_${queue.DoctorName}`;
    const safeKey = toSafeDocId(rawKey);
    const docRef = doc(db, COLLECTION_QUEUES, safeKey);
    await setDoc(docRef, {
      keyDateDeptDoc: rawKey,
      date: String(queue.Date || ''),
      departmentId: String(queue.DepartmentId || ''),
      doctorName: String(queue.DoctorName || ''),
      maxQuota: Number(queue.MaxQuota) || 0,
      currentQuota: Number(queue.CurrentQuota),
      lastUpdatedBy: String(queue.LastUpdatedBy || ''),
      _lastModified: new Date().toISOString(),
    });
    broadcastHospitalEvent('QUEUE_SAVED', queue);
  } catch (err: any) {
    console.warn('Could not save queue to Firestore:', err.message);
  }
};

/**
 * Delete single Walk-in Quota from Firestore cloud
 */
export const deleteQueueFromFirestore = async (keyDateDeptDoc: string): Promise<void> => {
  try {
    const safeKey = toSafeDocId(keyDateDeptDoc);
    await deleteDoc(doc(db, COLLECTION_QUEUES, safeKey));
    if (safeKey !== keyDateDeptDoc) {
      await deleteDoc(doc(db, COLLECTION_QUEUES, keyDateDeptDoc)).catch(() => {});
    }
    broadcastHospitalEvent('QUEUE_DELETED', { keyDateDeptDoc });
  } catch (err: any) {
    console.warn('Could not delete queue from Firestore:', err.message);
  }
};

/**
 * Query and delete all matching Walk-in Quota documents across a date range for a department/doctor
 */
export const deleteMatchingQueuesFromFirestore = async (
  dates: string[],
  departmentId: string,
  doctorName: string,
  extraKeys: string[] = []
): Promise<void> => {
  if (!dates.length || !departmentId) return;
  const normTargetDoc = normalizeDoctorName(doctorName);
  const targetDateSet = new Set(dates);

  const deleteTasks: Promise<void>[] = [];
  const seenDocIds = new Set<string>();

  const enqueueDocIdDelete = (rawId: string) => {
    if (!rawId) return;
    for (const candidate of [toSafeDocId(rawId), rawId]) {
      if (!seenDocIds.has(candidate)) {
        seenDocIds.add(candidate);
        deleteTasks.push(deleteDoc(doc(db, COLLECTION_QUEUES, candidate)).catch(() => {}));
      }
    }
  };

  for (const k of extraKeys) {
    enqueueDocIdDelete(k);
  }

  for (const d of dates) {
    enqueueDocIdDelete(`${d}_${departmentId}_${doctorName || '-'}`);
    enqueueDocIdDelete(`${d}_${departmentId}_${normTargetDoc}`);
  }

  try {
    const qRef = query(
      collection(db, COLLECTION_QUEUES),
      where('departmentId', '==', departmentId)
    );
    const snap = await getDocs(qRef);
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const docDate = String(data.date || '');
      const docNormName = normalizeDoctorName(String(data.doctorName || ''));
      if (targetDateSet.has(docDate) && docNormName === normTargetDoc) {
        if (!seenDocIds.has(docSnap.id)) {
          seenDocIds.add(docSnap.id);
          deleteTasks.push(deleteDoc(docSnap.ref).catch(() => {}));
        }
      }
    });
  } catch (err: any) {
    console.warn('Could not query matching queues for deletion:', err.message);
  }

  await Promise.all(deleteTasks);
  broadcastHospitalEvent('QUEUE_DELETED', {
    dates,
    departmentId,
    doctorName,
    keys: Array.from(seenDocIds),
    keyDateDeptDoc: `${dates[0]}_${departmentId}_${normTargetDoc}`,
  });
};

/**
 * Save single Daily Walk-in count to Firestore cloud
 */
export const saveWalkInToFirestore = async (walkIn: WalkInCountRecord): Promise<void> => {
  try {
    const key = walkIn.KeyDateDept || `${walkIn.Date}_${walkIn.DepartmentId}`;
    const docRef = doc(db, COLLECTION_WALKINS, key);
    await setDoc(docRef, {
      keyDateDept: key,
      date: String(walkIn.Date || ''),
      departmentId: String(walkIn.DepartmentId || ''),
      departmentName: String(walkIn.DepartmentName || ''),
      count: Number(walkIn.Count) || 0,
      nurseName: String(walkIn.NurseName || ''),
      lastUpdated: String(walkIn.LastUpdated || new Date().toISOString()),
      updatedBy: String(walkIn.UpdatedBy || ''),
      _lastModified: new Date().toISOString(),
    });
    broadcastHospitalEvent('WALKIN_SAVED', walkIn);
  } catch (err: any) {
    console.warn('Could not save walk-in count to Firestore:', err.message);
  }
};

/**
 * Batch push initial/existing data to Firestore
 */
export const pushBatchToFirestore = async (
  events: AbsenceRecord[],
  queues: QueueRecord[],
  walkInCounts: WalkInCountRecord[]
): Promise<{ success: boolean; count: number }> => {
  try {
    const batch = writeBatch(db);
    let count = 0;

    for (const rec of events) {
      if (!rec.ID) continue;
      const ref = doc(db, COLLECTION_ABSENCES, String(rec.ID));
      batch.set(ref, {
        id: String(rec.ID),
        departmentId: String(rec.DepartmentId || ''),
        doctorName: String(rec.DoctorName || '-'),
        allDay: Boolean(rec.AllDay),
        dateStart: String(rec.DateStart || ''),
        timeStart: String(rec.TimeStart || ''),
        dateEnd: String(rec.DateEnd || rec.DateStart || ''),
        timeEnd: String(rec.TimeEnd || ''),
        reason: String(rec.Reason || ''),
        note: String(rec.Note || ''),
        createdAt: String(rec.CreatedAt || new Date().toISOString()),
        calendarEventId: String(rec.CalendarEventId || ''),
        timeType: String(rec.TimeType || 'all_day'),
        updatedBy: String(rec.UpdatedBy || ''),
        walkInQuota: rec.WalkInQuota ? Number(rec.WalkInQuota) : 0,
        affectedPatients: Number(rec.AffectedPatients) || 0,
        replacementDoc: String(rec.ReplacementDoc || ''),
        patientManagement: String(rec.PatientManagement || ''),
        notificationStatus: String(rec.NotificationStatus || 'ปกติ'),
        specialty: String(rec.Specialty || ''),
        _lastModified: new Date().toISOString(),
      });
      count++;
    }

    for (const q of queues) {
      const key = q.KeyDateDeptDoc || `${q.Date}_${q.DepartmentId}_${q.DoctorName}`;
      const ref = doc(db, COLLECTION_QUEUES, toSafeDocId(key));
      batch.set(ref, {
        keyDateDeptDoc: key,
        date: String(q.Date || ''),
        departmentId: String(q.DepartmentId || ''),
        doctorName: String(q.DoctorName || ''),
        maxQuota: Number(q.MaxQuota) || 0,
        currentQuota: Number(q.CurrentQuota) || 0,
        lastUpdatedBy: String(q.LastUpdatedBy || ''),
        _lastModified: new Date().toISOString(),
      });
      count++;
    }

    for (const w of walkInCounts) {
      const key = w.KeyDateDept || `${w.Date}_${w.DepartmentId}`;
      const ref = doc(db, COLLECTION_WALKINS, key);
      batch.set(ref, {
        keyDateDept: key,
        date: String(w.Date || ''),
        departmentId: String(w.DepartmentId || ''),
        departmentName: String(w.DepartmentName || ''),
        count: Number(w.Count) || 0,
        nurseName: String(w.NurseName || ''),
        lastUpdated: String(w.LastUpdated || new Date().toISOString()),
        updatedBy: String(w.UpdatedBy || ''),
        _lastModified: new Date().toISOString(),
      });
      count++;
    }

    await batch.commit();
    return { success: true, count };
  } catch (err: any) {
    console.warn('Batch push to Firestore failed:', err.message);
    return { success: false, count: 0 };
  }
};

/**
 * Seed Firestore strictly once when the database is completely brand new.
 * Never overwrites or resurrects records once initialized.
 */
export const seedFirestoreIfEmptyOnce = async (
  events: AbsenceRecord[],
  queues: QueueRecord[],
  walkInCounts: WalkInCountRecord[]
): Promise<void> => {
  try {
    const metaRef = doc(db, 'app_meta', 'seeded');
    const metaSnap = await getDoc(metaRef);
    if (metaSnap.exists()) return;

    const absSnap = await getDocs(collection(db, COLLECTION_ABSENCES));
    if (absSnap.empty && events.length > 0) {
      await pushBatchToFirestore(events, queues, walkInCounts);
    }
    await setDoc(metaRef, { seededAt: new Date().toISOString() });
  } catch (err: any) {
    console.warn('One-time Firestore seed note:', err.message);
  }
};

/**
 * Subscribe to real-time custom hospital holidays across all stations
 */
export const subscribeToCustomHolidays = (
  onUpdate: (holidays: HolidayItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe => {
  let isInitial = true;
  try {
    const colRef = collection(db, COLLECTION_CUSTOM_HOLIDAYS);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const list: HolidayItem[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (data.start && data.title) {
            list.push({
              id: String(data.id || docSnap.id),
              title: String(data.title),
              start: String(data.start),
              isCustom: true,
              note: data.note ? String(data.note) : '',
              createdBy: data.createdBy ? String(data.createdBy) : '',
              createdAt: data.createdAt ? String(data.createdAt) : '',
            });
          }
        });
        if (list.length > 0 || !snapshot.metadata.fromCache || !isInitial) {
          list.sort((a, b) => a.start.localeCompare(b.start));
          onUpdate(list);
        }
        isInitial = false;
      },
      (error) => {
        console.warn('Firestore custom holidays listener note:', error.message);
        if (onError) onError(error);
      }
    );
  } catch (err: any) {
    return () => {};
  }
};

/**
 * Save a hospital custom holiday to Firestore & broadcast to same-device tabs
 */
export const saveCustomHolidayToFirestore = async (holiday: HolidayItem): Promise<void> => {
  try {
    const safeId = String(holiday.id || `hosp_hol_${holiday.start}`);
    const payload: HolidayItem = {
      id: safeId,
      title: String(holiday.title || '').slice(0, 160),
      start: String(holiday.start || ''),
      isCustom: true,
      note: String(holiday.note || '').slice(0, 400),
      createdBy: String(holiday.createdBy || 'หัวหน้าหน่วย (แอดมิน)').slice(0, 120),
      createdAt: String(holiday.createdAt || new Date().toISOString()),
    };
    await setDoc(doc(db, COLLECTION_CUSTOM_HOLIDAYS, safeId), payload);
    broadcastHospitalEvent('CUSTOM_HOLIDAY_SAVED', payload);
  } catch (err: any) {
    console.warn('Could not save custom holiday to Firestore:', err.message);
  }
};

/**
 * Delete a hospital custom holiday from Firestore & broadcast
 */
export const deleteCustomHolidayFromFirestore = async (id: string): Promise<void> => {
  try {
    await deleteDoc(doc(db, COLLECTION_CUSTOM_HOLIDAYS, String(id)));
    broadcastHospitalEvent('CUSTOM_HOLIDAY_DELETED', { id });
  } catch (err: any) {
    console.warn('Could not delete custom holiday from Firestore:', err.message);
  }
};

/**
 * Subscribe to real-time updates of department PIN user accounts across all hospital terminals.
 */
export const subscribeToPinUsers = (
  onUpdate: (users: Record<string, string>) => void,
  onError?: (err: Error) => void
): Unsubscribe => {
  try {
    const docRef = doc(db, COLLECTION_SETTINGS, DOC_PIN_USERS);
    return onSnapshot(
      docRef,
      (docSnap) => {
        if (!docSnap.exists()) return;
        const data = docSnap.data();
        if (data && data.users && typeof data.users === 'object') {
          onUpdate(data.users as Record<string, string>);
        }
      },
      (error) => {
        console.warn('Firestore pin_users listener note:', error.message);
        if (onError) onError(error);
      }
    );
  } catch (err: any) {
    return () => {};
  }
};

/**
 * Persist updated department PIN user accounts to Firestore & broadcast to same-device tabs.
 */
export const savePinUsersToFirestore = async (
  users: Record<string, string>,
  updatedBy = 'หัวหน้าหน่วย (แอดมิน)'
): Promise<void> => {
  try {
    const payload = {
      users,
      updatedBy: String(updatedBy).slice(0, 120),
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, COLLECTION_SETTINGS, DOC_PIN_USERS), payload);
    broadcastHospitalEvent('PIN_USERS_SAVED', users);
  } catch (err: any) {
    console.warn('Could not save pin_users to Firestore:', err.message);
  }
};
