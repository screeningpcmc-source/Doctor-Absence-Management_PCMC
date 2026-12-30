import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { User } from 'firebase/auth';
import {
  initAuth,
  googleSignIn,
  googleLogout,
} from './services/auth';
import {
  syncEventToGoogleCalendar,
  deleteGoogleCalendarEvent,
  createOrGetAbsenceSpreadsheet,
  getSavedGASUrl,
  syncAllToGAS,
  saveAbsenceToGAS,
  deleteAbsenceFromGAS,
  getShareableLink,
  saveQueueToGAS,
  saveWalkInToGAS,
  saveCustomHolidayToGAS,
  deleteCustomHolidayFromGAS,
} from './services/googleWorkspace';
import {
  DbProvider,
  subscribeToDatabase,
  saveAbsenceRecord,
  deleteAbsenceRecord,
  saveQueueRecord,
  deleteQueueRecord,
  deleteMatchingQueues,
  saveWalkInRecord,
  seedIfEmptyOnce,
  subscribeToBroadcast,
  saveCustomHolidayRecord,
  deleteCustomHolidayRecord,
} from './services/databaseSync';
import {
  AbsenceRecord,
  Department,
  QueueRecord,
  WalkInCountRecord,
  HolidayItem,
} from './types';
import {
  INITIAL_DEPARTMENTS,
  DEFAULT_REASONS,
  getInitialAbsenceRecords,
  getInitialQueues,
  getInitialWalkInCounts,
  getHolidays,
  ADMIN_PIN,
  getSavedPinUsers,
  savePinUsersToLocalStorage,
  normalizePinUsersMap,
} from './services/dataStorage';
import { subscribeToPinUsers, savePinUsersToFirestore } from './services/firestoreSync';
import {
  syncGoogleCalendarHolidays,
  getCustomHolidaysFromLocalStorage,
  saveCustomHolidaysToLocalStorage,
  mergeAllHolidays,
} from './services/holidaysService';
import {
  getOperationalToday,
  deductQueueQuota,
  restoreQueueQuota,
  adjustAdminQueue,
  normalizeDoctorName,
  findConflictingDoctorAbsences,
  findDuplicateAbsenceGroups,
  deduplicateAbsenceRecords,
  type DuplicateAbsenceGroup,
  ALL_OPD_DEPT_ID,
  OPD_CLOSED_REASON,
  isOpdClosedRecord,
  canManageOpdClosure,
  findConflictingOpdClosures,
  getRegularDailyDeptQuota,
} from './utils/absence-logic';
import { Header } from './components/Header';
import { CalendarView } from './components/CalendarView';
import { ListView } from './components/ListView';
import { DashboardView } from './components/DashboardView';
import { AdminSettingsView } from './components/AdminSettingsView';
import { AbsenceFormModal } from './components/AbsenceFormModal';
import { EventDetailModal } from './components/EventDetailModal';
import { PinLoginModal } from './components/PinLoginModal';
import { GoogleConnectModal } from './components/GoogleConnectModal';
import { DuplicateResolverModal } from './components/DuplicateResolverModal';

export default function App() {
  const [currentView, setCurrentView] = useState<string>('calendar');
  const [selectedDate, setSelectedDate] = useState<string>(() => getOperationalToday());
  const [selectedDeptFilter, setSelectedDeptFilter] = useState<string>('all');

  // In-memory application state with LocalStorage persistence
  const [events, setEvents] = useState<AbsenceRecord[]>(() => {
    try {
      const saved = localStorage.getItem('app_absence_events');
      return saved ? JSON.parse(saved) : getInitialAbsenceRecords();
    } catch {
      return getInitialAbsenceRecords();
    }
  });

  const [departments, setDepartments] = useState<Department[]>(() => {
    try {
      const saved = localStorage.getItem('app_departments');
      if (!saved) return INITIAL_DEPARTMENTS;
      const parsed: Department[] = JSON.parse(saved);
      if (localStorage.getItem('app_dept_palette_v') !== 'v2') {
        const defaultMap = new Map(INITIAL_DEPARTMENTS.map((d) => [d.id, d]));
        const paletteIds = new Set(['internal', 'surgery', 'ortho', 'rehab', 'pediatric', 'obs', 'gyn']);
        const migrated = parsed.map((d) => {
          if (paletteIds.has(d.id)) {
            const def = defaultMap.get(d.id);
            if (def) {
              return { ...d, color: def.color, bg: def.bg, text: def.text };
            }
          }
          return d;
        });
        try {
          localStorage.setItem('app_departments', JSON.stringify(migrated));
          localStorage.setItem('app_dept_palette_v', 'v2');
        } catch {}
        return migrated;
      }
      return parsed;
    } catch {
      return INITIAL_DEPARTMENTS;
    }
  });

  const [queues, setQueues] = useState<QueueRecord[]>(() => {
    try {
      const saved = localStorage.getItem('app_queues');
      return saved ? JSON.parse(saved) : getInitialQueues();
    } catch {
      return getInitialQueues();
    }
  });

  const [walkInCounts, setWalkInCounts] = useState<WalkInCountRecord[]>(() => {
    try {
      const saved = localStorage.getItem('app_walkin_counts');
      return saved ? JSON.parse(saved) : getInitialWalkInCounts();
    } catch {
      return getInitialWalkInCounts();
    }
  });

  const [reasons, setReasons] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('app_reasons');
      const list: string[] = saved ? JSON.parse(saved) : DEFAULT_REASONS;
      if (!list.includes(OPD_CLOSED_REASON)) {
        return [OPD_CLOSED_REASON, ...list];
      }
      return list;
    } catch {
      return DEFAULT_REASONS;
    }
  });

  const [officialHolidays, setOfficialHolidays] = useState<HolidayItem[]>(() => getHolidays([]));
  const [customHolidays, setCustomHolidays] = useState<HolidayItem[]>(() =>
    getCustomHolidaysFromLocalStorage()
  );

  const holidays = useMemo(
    () => mergeAllHolidays(officialHolidays, customHolidays),
    [officialHolidays, customHolidays]
  );

  // Background sync for Google Calendar Thailand holidays
  useEffect(() => {
    syncGoogleCalendarHolidays().then((res) => {
      if (res && res.success && res.holidays && res.holidays.length > 0) {
        setOfficialHolidays(res.holidays);
      }
    });
  }, []);

  // Authentication State with persistent session to prevent hanging/losing login on refresh
  const [authPin, setAuthPin] = useState<string>(() => {
    try {
      return localStorage.getItem('app_auth_pin') || '';
    } catch {
      return '';
    }
  });
  const [authName, setAuthName] = useState<string>(() => {
    try {
      return localStorage.getItem('app_auth_name') || '';
    } catch {
      return '';
    }
  });
  const [pinUsers, setPinUsers] = useState<Record<string, string>>(() => getSavedPinUsers());

  const authPinRef = useRef(authPin);
  authPinRef.current = authPin;
  const authNameRef = useRef(authName);
  authNameRef.current = authName;
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const queuesRef = useRef(queues);
  queuesRef.current = queues;
  const walkInCountsRef = useRef(walkInCounts);
  walkInCountsRef.current = walkInCounts;
  const lastOperationalTodayRef = useRef(getOperationalToday());
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [spreadsheetUrl, setSpreadsheetUrl] = useState<string | null>(() => {
    const savedId = localStorage.getItem('google_spreadsheet_id');
    return savedId ? `https://docs.google.com/spreadsheets/d/${savedId}` : null;
  });

  // Active database provider (Supabase when configured & connected, otherwise Firestore)
  const [dbProvider, setDbProvider] = useState<DbProvider>('firestore');
  // GAS and Toast notification states
  const [gasUrl, setGasUrl] = useState<string>(() => getSavedGASUrl());
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  }, []);

  // Modal states
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<AbsenceRecord | null>(null);
  const [presetFormOptions, setPresetFormOptions] = useState<{
    departmentId?: string;
    reason?: string;
  } | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [inspectingEvent, setInspectingEvent] = useState<AbsenceRecord | null>(null);
  const [isGoogleModalOpen, setIsGoogleModalOpen] = useState(false);
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false);

  // Detect any existing duplicate doctor absence records (same dept, doctor, overlapping date & shift)
  const duplicateGroups = useMemo(() => findDuplicateAbsenceGroups(events), [events]);
  const duplicateRecordCount = useMemo(
    () => duplicateGroups.reduce((sum, g) => sum + g.removedIds.length, 0),
    [duplicateGroups]
  );
  const duplicateEventIds = useMemo(() => {
    const ids = new Set<string>();
    for (const g of duplicateGroups) {
      for (const rec of g.records) {
        ids.add(rec.ID);
      }
    }
    return ids;
  }, [duplicateGroups]);

  // O(1) Department Map for constant-time lookups across views (including virtual all_opd for OPD closures)
  const deptMap = useMemo(() => {
    const map = new Map<string, Department>();
    map.set(ALL_OPD_DEPT_ID, {
      id: ALL_OPD_DEPT_ID,
      name: 'ทุกแผนก (OPD)',
      color: '#e11d48',
      bg: '#fff1f2',
      text: '#9f1239',
      order: 0,
    });
    for (const d of departments) {
      map.set(d.id, d);
    }
    return map;
  }, [departments]);

  // Persist state changes with debounce
  useEffect(() => {
    const timer = setTimeout(() => {
      localStorage.setItem('app_absence_events', JSON.stringify(events));
      localStorage.setItem('app_departments', JSON.stringify(departments));
      localStorage.setItem('app_queues', JSON.stringify(queues));
      localStorage.setItem('app_walkin_counts', JSON.stringify(walkInCounts));
      localStorage.setItem('app_reasons', JSON.stringify(reasons));
    }, 250);
    return () => clearTimeout(timer);
  }, [events, departments, queues, walkInCounts, reasons]);

  // Initialize Google Auth state
  useEffect(() => {
    const unsubscribe = initAuth(
      (user) => setGoogleUser(user),
      () => setGoogleUser(null)
    );
    return () => unsubscribe();
  }, []);

  // Operational Date Rollover Watcher (only on tab visibility change & genuine day rollover; never overrides a user-selected date)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const newToday = getOperationalToday();
        const prevToday = lastOperationalTodayRef.current;
        if (newToday !== prevToday) {
          lastOperationalTodayRef.current = newToday;
          setSelectedDate((prev) => (prev === prevToday ? newToday : prev));
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Real-time Cross-Device & Cross-Tab Synchronization (Zero scheduled polling)
  useEffect(() => {
    let hasAttemptedInitialSeed = false;

    const applyRealtimeEvent = (type: string, data: any) => {
      if (type === 'ABSENCE_SAVED' && data) {
        setEvents((prev) => {
          const idx = prev.findIndex((e) => e.ID === data.ID);
          const next = idx !== -1 ? prev.map((e) => (e.ID === data.ID ? data : e)) : [data, ...prev];
          try {
            localStorage.setItem('app_absence_events', JSON.stringify(next));
          } catch {}
          return next;
        });
      } else if (type === 'ABSENCE_DELETED' && data) {
        setEvents((prev) => {
          const next = prev.filter((e) => e.ID !== data.id);
          try {
            localStorage.setItem('app_absence_events', JSON.stringify(next));
          } catch {}
          return next;
        });
      } else if (type === 'QUEUE_SAVED' && data) {
        setQueues((prev) => {
          const key = data.KeyDateDeptDoc || `${data.Date}_${data.DepartmentId}_${data.DoctorName}`;
          const normDoc = normalizeDoctorName(data.DoctorName);
          const matchIdx = prev.findIndex(
            (q) =>
              q.KeyDateDeptDoc === key ||
              (q.Date === data.Date &&
                q.DepartmentId === data.DepartmentId &&
                normalizeDoctorName(q.DoctorName) === normDoc)
          );
          const next =
            matchIdx !== -1 ? prev.map((q, i) => (i === matchIdx ? data : q)) : [...prev, data];
          try {
            localStorage.setItem('app_queues', JSON.stringify(next));
          } catch {}
          return next;
        });
      } else if (type === 'QUEUE_DELETED' && data) {
        setQueues((prev) => {
          const datesSet = Array.isArray(data.dates) ? new Set<string>(data.dates) : null;
          const normTargetDoc = data.doctorName ? normalizeDoctorName(data.doctorName) : null;
          const keysSet = Array.isArray(data.keys) ? new Set<string>(data.keys) : null;
          const next = prev.filter((q) => {
            if (data.keyDateDeptDoc && q.KeyDateDeptDoc === data.keyDateDeptDoc) return false;
            if (keysSet && keysSet.has(q.KeyDateDeptDoc)) return false;
            if (
              datesSet &&
              data.departmentId &&
              normTargetDoc &&
              datesSet.has(q.Date) &&
              q.DepartmentId === data.departmentId &&
              normalizeDoctorName(q.DoctorName) === normTargetDoc
            ) {
              return false;
            }
            return true;
          });
          try {
            localStorage.setItem('app_queues', JSON.stringify(next));
          } catch {}
          return next;
        });
      } else if (type === 'WALKIN_SAVED' && data) {
        setWalkInCounts((prev) => {
          const key = data.KeyDateDept || `${data.Date}_${data.DepartmentId}`;
          const idx = prev.findIndex((w) => w.KeyDateDept === key);
          const next = idx !== -1 ? prev.map((w) => (w.KeyDateDept === key ? data : w)) : [...prev, data];
          try {
            localStorage.setItem('app_walkin_counts', JSON.stringify(next));
          } catch {}
          return next;
        });
      } else if (type === 'CUSTOM_HOLIDAY_SAVED' && data) {
        setCustomHolidays((prev) => {
          const idx = prev.findIndex((h) => h.id === data.id || h.start === data.start);
          const next =
            idx !== -1
              ? prev.map((h, i) => (i === idx ? { ...data, isCustom: true } : h))
              : [...prev, { ...data, isCustom: true }];
          next.sort((a, b) => a.start.localeCompare(b.start));
          saveCustomHolidaysToLocalStorage(next);
          return next;
        });
      } else if (type === 'CUSTOM_HOLIDAY_DELETED' && data) {
        setCustomHolidays((prev) => {
          const next = prev.filter((h) => h.id !== data.id);
          saveCustomHolidaysToLocalStorage(next);
          return next;
        });
      } else if (type === 'PIN_USERS_SAVED' && data) {
        const normalized = savePinUsersToLocalStorage(data);
        setPinUsers(normalized);
      }
    };

    const unsubDb = subscribeToDatabase({
      onProviderChange: (provider) => {
        setDbProvider(provider);
      },
      onAbsences: (records, meta) => {
        if (!records) return;
        if (!hasAttemptedInitialSeed && meta && !meta.fromCache) {
          hasAttemptedInitialSeed = true;
          if (records.length === 0 && eventsRef.current.length > 0) {
            seedIfEmptyOnce(
              eventsRef.current,
              queuesRef.current,
              walkInCountsRef.current
            ).catch(() => {});
          }
        }
        try {
          localStorage.setItem('app_absence_events', JSON.stringify(records));
        } catch {}
        setEvents(records);
      },
      onQueues: (qList) => {
        if (!qList) return;
        // Automatic deduplication by Date + Dept + normalizeDoctorName
        const dedupedMap = new Map<string, QueueRecord>();
        const dupKeysToDelete: string[] = [];

        for (const q of qList) {
          const normKey = `${q.Date}_${q.DepartmentId}_${normalizeDoctorName(q.DoctorName)}`;
          if (!dedupedMap.has(normKey)) {
            dedupedMap.set(normKey, q);
          } else {
            const existing = dedupedMap.get(normKey)!;
            if (q.CurrentQuota < existing.CurrentQuota) {
              dupKeysToDelete.push(existing.KeyDateDeptDoc);
              dedupedMap.set(normKey, q);
            } else if (existing.CurrentQuota < q.CurrentQuota) {
              dupKeysToDelete.push(q.KeyDateDeptDoc);
            } else if (q.MaxQuota >= existing.MaxQuota) {
              dupKeysToDelete.push(existing.KeyDateDeptDoc);
              dedupedMap.set(normKey, q);
            } else {
              dupKeysToDelete.push(q.KeyDateDeptDoc);
            }
          }
        }

        dupKeysToDelete.forEach((k) => {
          if (k) deleteQueueRecord(k).catch(() => {});
        });

        const dedupedQueues = Array.from(dedupedMap.values());
        try {
          localStorage.setItem('app_queues', JSON.stringify(dedupedQueues));
        } catch {}
        setQueues(dedupedQueues);
      },
      onWalkIns: (wList) => {
        if (!wList) return;
        try {
          localStorage.setItem('app_walkin_counts', JSON.stringify(wList));
        } catch {}
        setWalkInCounts(wList);
      },
      onCustomHolidays: (hList) => {
        if (!hList) return;
        saveCustomHolidaysToLocalStorage(hList);
        setCustomHolidays(hList);
      },
      onRealtimeEvent: applyRealtimeEvent,
    });

    // Real-time PIN users directory sync (edited by admin 4217)
    const unsubPinUsers = subscribeToPinUsers((remoteUsers) => {
      const normalized = savePinUsersToLocalStorage(remoteUsers);
      setPinUsers(normalized);
      const currentPin = authPinRef.current;
      if (currentPin && normalized[currentPin] && normalized[currentPin] !== authNameRef.current) {
        setAuthName(normalized[currentPin]);
        try {
          localStorage.setItem('app_auth_name', normalized[currentPin]);
        } catch {}
      }
    });

    // Cross-tab broadcast listener on same machine (0ms latency between tabs/windows)
    const unsubBroadcast = subscribeToBroadcast(applyRealtimeEvent);

    return () => {
      unsubDb();
      unsubPinUsers();
      unsubBroadcast();
    };
  }, []);

  const handleSavePinUsers = useCallback(
    (nextUsers: Record<string, string>) => {
      if (authPinRef.current !== ADMIN_PIN) {
        showToast('เฉพาะแอดมินรหัส 4217 เท่านั้นที่มีสิทธิ์แก้ไขรหัสผู้ใช้งาน', 'error');
        return;
      }
      const normalized = normalizePinUsersMap(nextUsers);
      savePinUsersToLocalStorage(normalized);
      setPinUsers(normalized);
      const currentAdminName = normalized[ADMIN_PIN];
      if (currentAdminName && currentAdminName !== authNameRef.current) {
        setAuthName(currentAdminName);
        authNameRef.current = currentAdminName;
        try {
          localStorage.setItem('app_auth_name', currentAdminName);
        } catch {}
      }
      savePinUsersToFirestore(normalized, authNameRef.current || 'หัวหน้าหน่วย (แอดมิน)').catch(() => {});
    },
    [showToast]
  );

  // Action authorization helper
  const requirePin = useCallback((action: () => void) => {
    const activePin = authPinRef.current;
    const activeName = authNameRef.current;
    if (activePin && activeName) {
      action();
    } else {
      setPendingAction(() => action);
      setIsPinModalOpen(true);
    }
  }, []);

  const handlePinSuccess = (pin: string, userName: string) => {
    setAuthPin(pin);
    setAuthName(userName);
    authPinRef.current = pin;
    authNameRef.current = userName;
    try {
      localStorage.setItem('app_auth_pin', pin);
      localStorage.setItem('app_auth_name', userName);
    } catch {}
    setIsPinModalOpen(false);
    showToast(`เข้าสู่ระบบสำเร็จ: ${userName}`, 'success');

    if (pendingAction) {
      const act = pendingAction;
      setPendingAction(null);
      // Execute pending action smoothly with newly authenticated user
      setTimeout(() => {
        try {
          act();
        } catch (e) {
          console.error('Error executing authorized action:', e);
        }
      }, 50);
    }
  };

  const handlePinLogout = () => {
    setAuthPin('');
    setAuthName('');
    authPinRef.current = '';
    authNameRef.current = '';
    try {
      localStorage.removeItem('app_auth_pin');
      localStorage.removeItem('app_auth_name');
    } catch {}
    showToast('ออกจากระบบ PIN เรียบร้อย', 'info');
  };

  // Google Sign-in flow
  const handleGoogleSignIn = async () => {
    try {
      const res = await googleSignIn();
      if (res) {
        setGoogleUser(res.user);
        setIsGoogleModalOpen(false);
        showToast(`เข้าสู่ระบบ Google สำเร็จ: ${res.user.displayName || res.user.email}`, 'success');
      }
    } catch (err: any) {
      if (err.message && err.message.includes('auth/unauthorized-domain')) {
        setIsGoogleModalOpen(true);
      } else {
        showToast(`การเชื่อมต่อ Google: ${err.message}`, 'error');
      }
      throw err;
    }
  };

  const handleGoogleSignOut = async () => {
    await googleLogout();
    setGoogleUser(null);
    showToast('ออกจากระบบ Google เรียบร้อย', 'info');
  };

  // Google Workspace / Apps Script Sync Action
  const handleSyncWorkspace = async () => {
    const currentGasUrl = getSavedGASUrl();
    if (currentGasUrl) {
      setIsSyncing(true);
      showToast('กำลังซิงค์ข้อมูลลง Google Sheets ผ่าน Google Apps Script...', 'info');
      try {
        const res = await syncAllToGAS(currentGasUrl, events, queues, walkInCounts, customHolidays);
        if (res.success) {
          showToast(res.message || 'ซิงค์ข้อมูลลง Google Sheets เรียบร้อย 100%!', 'success');
          if (res.spreadsheetUrl) {
            setSpreadsheetUrl(res.spreadsheetUrl);
          }
        } else {
          showToast(`ซิงค์ขัดข้อง: ${res.error}`, 'error');
        }
      } catch (err: any) {
        showToast(`เกิดข้อผิดพลาดในการซิงค์: ${err.message}`, 'error');
      } finally {
        setIsSyncing(false);
      }
      return;
    }

    if (!googleUser) {
      setIsGoogleModalOpen(true);
      return;
    }

    setIsSyncing(true);
    showToast('กำลังซิงค์ข้อมูลกับ Google Sheets & Google Calendar...', 'info');
    try {
      const sheetResult = await createOrGetAbsenceSpreadsheet();
      if (sheetResult) {
        setSpreadsheetUrl(sheetResult.url);
      }

      // Sync active events to Google Calendar
      for (const evt of events) {
        if (!evt.CalendarEventId) {
          const calId = await syncEventToGoogleCalendar(evt);
          if (calId) {
            evt.CalendarEventId = calId;
          }
        }
      }
      setEvents([...events]);
      showToast('ซิงค์ข้อมูลกับ Google Sheets และ Google Calendar เรียบร้อย!', 'success');
    } catch (err: any) {
      showToast(`การซิงค์มีข้อผิดพลาด: ${err.message}`, 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleImportData = useCallback(
    (imported: {
      events?: AbsenceRecord[];
      queues?: QueueRecord[];
      walkInCounts?: WalkInCountRecord[];
      customHolidays?: HolidayItem[];
    }) => {
      let removedDupCount = 0;
      if (imported.events && imported.events.length > 0) {
        const deduped = deduplicateAbsenceRecords(imported.events);
        removedDupCount = deduped.removedCount;
        setEvents(deduped.records);
        localStorage.setItem('app_absence_events', JSON.stringify(deduped.records));
      }
      if (imported.queues && imported.queues.length > 0) {
        setQueues(imported.queues);
        localStorage.setItem('app_queues', JSON.stringify(imported.queues));
      }
      if (imported.walkInCounts && imported.walkInCounts.length > 0) {
        setWalkInCounts(imported.walkInCounts);
        localStorage.setItem('app_walkin_counts', JSON.stringify(imported.walkInCounts));
      }
      if (imported.customHolidays && imported.customHolidays.length > 0) {
        const normalized = imported.customHolidays
          .filter((h) => h && h.start && h.title)
          .map((h) => ({ ...h, id: h.id || `hosp_hol_${h.start}`, isCustom: true }))
          .sort((a, b) => a.start.localeCompare(b.start));
        setCustomHolidays(normalized);
        saveCustomHolidaysToLocalStorage(normalized);
      }
      showToast(
        removedDupCount > 0
          ? `นำเข้าข้อมูลสำเร็จ (รวมและตัดรายชื่อแพทย์ซ้ำอัตโนมัติ ${removedDupCount} รายการ)`
          : 'นำเข้าข้อมูลสำเร็จเรียบร้อย',
        'success'
      );
    },
    [showToast]
  );

  // Queue Operations with 0ms Optimistic UI updates
  const handleDeductQueue = useCallback((date: string, deptId: string, doctorName: string) => {
    const activePin = authPinRef.current;
    const activeName = authNameRef.current;
    if (!activePin || !activeName) {
      requirePin(() => handleDeductQueue(date, deptId, doctorName));
      return;
    }

    setQueues((prev) => {
      const normDoc = normalizeDoctorName(doctorName);
      let idx = prev.findIndex(
        (q) => q.Date === date && q.DepartmentId === deptId && normalizeDoctorName(q.DoctorName) === normDoc
      );

      let target: QueueRecord;
      const next = [...prev];

      if (idx === -1) {
        // Find corresponding event to initialize queue record
        const matchingEvt = eventsRef.current.find((e) => {
          const inRange = e.DateStart <= date && (e.DateEnd || e.DateStart) >= date;
          return inRange && e.DepartmentId === deptId && normalizeDoctorName(e.DoctorName) === normDoc;
        });
        const defaultRule = normDoc === '-' ? getRegularDailyDeptQuota(deptId) : undefined;
        const maxQ =
          matchingEvt?.WalkInQuota && Number(matchingEvt.WalkInQuota) > 0
            ? Number(matchingEvt.WalkInQuota)
            : defaultRule
            ? defaultRule.defaultMaxQuota
            : 8;
        target = {
          KeyDateDeptDoc: `${date}_${deptId}_${normDoc}`,
          Date: date,
          DepartmentId: deptId,
          DoctorName: doctorName || '-',
          MaxQuota: maxQ,
          CurrentQuota: maxQ,
          LastUpdatedBy: activeName || 'เจ้าหน้าที่',
        };
        next.push(target);
        idx = next.length - 1;
      } else {
        target = prev[idx];
      }

      const result = deductQueueQuota(target.CurrentQuota, target.MaxQuota);
      if (!result.success) {
        showToast(result.error || 'คิวเต็มแล้ว ไม่สามารถตัดหักสิทธิ์เพิ่มเติมได้', 'error');
        return prev;
      }

      const updatedQueue = {
        ...target,
        CurrentQuota: result.newQuota,
        LastUpdatedBy: activeName || 'เจ้าหน้าที่',
      };
      next[idx] = updatedQueue;

      try {
        localStorage.setItem('app_queues', JSON.stringify(next));
      } catch {}
      saveQueueRecord(updatedQueue).catch(() => {});
      if (gasUrl) {
        saveQueueToGAS(gasUrl, updatedQueue).catch(() => {});
      }
      return next;
    });
  }, [requirePin, gasUrl, showToast]);

  const handleRestoreQueue = useCallback((date: string, deptId: string, doctorName: string) => {
    const activePin = authPinRef.current;
    const activeName = authNameRef.current;
    if (!activePin || !activeName) {
      requirePin(() => handleRestoreQueue(date, deptId, doctorName));
      return;
    }

    setQueues((prev) => {
      const normDoc = normalizeDoctorName(doctorName);
      let idx = prev.findIndex(
        (q) => q.Date === date && q.DepartmentId === deptId && normalizeDoctorName(q.DoctorName) === normDoc
      );

      let target: QueueRecord;
      const next = [...prev];

      if (idx === -1) {
        const matchingEvt = eventsRef.current.find((e) => {
          const inRange = e.DateStart <= date && (e.DateEnd || e.DateStart) >= date;
          return inRange && e.DepartmentId === deptId && normalizeDoctorName(e.DoctorName) === normDoc;
        });
        const defaultRule = normDoc === '-' ? getRegularDailyDeptQuota(deptId) : undefined;
        const maxQ =
          matchingEvt?.WalkInQuota && Number(matchingEvt.WalkInQuota) > 0
            ? Number(matchingEvt.WalkInQuota)
            : defaultRule
            ? defaultRule.defaultMaxQuota
            : 8;
        target = {
          KeyDateDeptDoc: `${date}_${deptId}_${normDoc}`,
          Date: date,
          DepartmentId: deptId,
          DoctorName: doctorName || '-',
          MaxQuota: maxQ,
          CurrentQuota: maxQ,
          LastUpdatedBy: activeName || 'เจ้าหน้าที่',
        };
        next.push(target);
        idx = next.length - 1;
      } else {
        target = prev[idx];
      }

      const result = restoreQueueQuota(target.CurrentQuota, target.MaxQuota);
      if (!result.success) {
        showToast(result.error || 'ไม่สามารถคืนคิวได้เนื่องจากคิวเต็มตามจำนวนสูงสุดแล้ว', 'error');
        return prev;
      }

      const updatedQueue = {
        ...target,
        CurrentQuota: result.newQuota,
        LastUpdatedBy: activeName || 'เจ้าหน้าที่',
      };
      next[idx] = updatedQueue;

      try {
        localStorage.setItem('app_queues', JSON.stringify(next));
      } catch {}
      saveQueueRecord(updatedQueue).catch(() => {});
      if (gasUrl) {
        saveQueueToGAS(gasUrl, updatedQueue).catch(() => {});
      }
      return next;
    });
  }, [requirePin, gasUrl, showToast]);

  const handleSetDeptDailyQuota = useCallback(
    (date: string, deptId: string, newMaxQuota: number) => {
      const activePin = authPinRef.current;
      const activeName = authNameRef.current;
      if (!activePin || !activeName) {
        requirePin(() => handleSetDeptDailyQuota(date, deptId, newMaxQuota));
        return;
      }

      const safeMax = Math.max(0, Math.min(999, Math.round(Number(newMaxQuota) || 0)));
      const key = `${date}_${deptId}_-`;

      setQueues((prev) => {
        const idx = prev.findIndex(
          (q) =>
            q.Date === date &&
            q.DepartmentId === deptId &&
            normalizeDoctorName(q.DoctorName) === '-'
        );
        const existing = idx !== -1 ? prev[idx] : undefined;
        const used = existing ? Math.max(0, existing.MaxQuota - existing.CurrentQuota) : 0;
        const updatedQueue: QueueRecord = {
          KeyDateDeptDoc: key,
          Date: date,
          DepartmentId: deptId,
          DoctorName: '-',
          MaxQuota: safeMax,
          CurrentQuota: Math.max(0, safeMax - used),
          LastUpdatedBy: activeName || 'แอดมิน',
        };
        const next = idx !== -1 ? prev.map((q, i) => (i === idx ? updatedQueue : q)) : [...prev, updatedQueue];
        try {
          localStorage.setItem('app_queues', JSON.stringify(next));
        } catch {}
        saveQueueRecord(updatedQueue).catch(() => {});
        if (gasUrl) {
          saveQueueToGAS(gasUrl, updatedQueue).catch(() => {});
        }
        return next;
      });

      const dptLabel = deptMap.get(deptId)?.name || deptId;
      showToast(`ปรับโควตา Walk-in แผนก${dptLabel} วันที่ ${date} เป็น ${safeMax} คิวแล้ว`, 'success');
    },
    [requirePin, gasUrl, deptMap, showToast]
  );

  const handleResetDeptDailyQuota = useCallback(
    (date: string, deptId: string) => {
      const rule = getRegularDailyDeptQuota(deptId);
      if (!rule) return;
      handleSetDeptDailyQuota(date, deptId, rule.defaultMaxQuota);
    },
    [handleSetDeptDailyQuota]
  );

  const handleAdjustAdminQueue = useCallback(
    (date: string, deptId: string, doctorName: string, action: 'increment' | 'reset') => {
      const activePin = authPinRef.current;
      const activeName = authNameRef.current;
      if (activePin !== '4217') {
        showToast('เฉพาะหัวหน้าหน่วย (PIN แอดมิน 4217) เท่านั้นที่มีสิทธิ์ทำรายการนี้', 'error');
        return;
      }

      setQueues((prev) => {
        const normDoc = normalizeDoctorName(doctorName);
        const idx = prev.findIndex(
          (q) => q.Date === date && q.DepartmentId === deptId && normalizeDoctorName(q.DoctorName) === normDoc
        );
        if (idx === -1) return prev;
        const target = prev[idx];
        const res = adjustAdminQueue(target.CurrentQuota, target.MaxQuota, action);
        if (!res.success) {
          showToast(res.error || 'ไม่สามารถปรับปรุงคิวได้', 'error');
          return prev;
        }
        const next = [...prev];
        const updatedQueue = {
          ...target,
          CurrentQuota: res.newQuota,
          LastUpdatedBy: activeName || 'แอดมิน',
        };
        next[idx] = updatedQueue;
        try {
          localStorage.setItem('app_queues', JSON.stringify(next));
        } catch {}
        saveQueueRecord(updatedQueue).catch(() => {});
        if (gasUrl) {
          saveQueueToGAS(gasUrl, updatedQueue).catch(() => {});
        }
        return next;
      });
    },
    [gasUrl, showToast]
  );

  // Walk-in Count Update with 0ms Latency
  const handleUpdateWalkInCount = useCallback(
    (deptId: string, delta: number, nurse: string) => {
      setWalkInCounts((prev) => {
        const key = `${selectedDate}_${deptId}`;
        const idx = prev.findIndex((w) => w.KeyDateDept === key);
        const next = [...prev];

        let updated: WalkInCountRecord;
        if (idx !== -1) {
          const newCount = Math.max(0, prev[idx].Count + delta);
          updated = {
            ...prev[idx],
            Count: newCount,
            NurseName: nurse,
            LastUpdated: new Date().toISOString(),
            UpdatedBy: authName || 'คัดกรอง',
          };
          next[idx] = updated;
        } else {
          const dpt = deptMap.get(deptId);
          updated = {
            KeyDateDept: key,
            Date: selectedDate,
            DepartmentId: deptId,
            DepartmentName: dpt?.name || deptId,
            Count: Math.max(0, delta),
            NurseName: nurse,
            LastUpdated: new Date().toISOString(),
            UpdatedBy: authName || 'คัดกรอง',
          };
          next.push(updated);
        }
        try {
          localStorage.setItem('app_walkin_counts', JSON.stringify(next));
        } catch {}
        saveWalkInRecord(updated).catch(() => {});
        if (gasUrl) {
          saveWalkInToGAS(gasUrl, updated).catch(() => {});
        }
        return next;
      });
    },
    [selectedDate, deptMap, authName, gasUrl]
  );

  const handleResetWalkInCount = useCallback(
    (deptId: string, nurse: string) => {
      setWalkInCounts((prev) => {
        const key = `${selectedDate}_${deptId}`;
        const idx = prev.findIndex((w) => w.KeyDateDept === key);
        if (idx === -1) return prev;
        const next = [...prev];
        const updated = {
          ...prev[idx],
          Count: 0,
          NurseName: nurse,
          LastUpdated: new Date().toISOString(),
          UpdatedBy: authName || 'คัดกรอง',
        };
        next[idx] = updated;
        try {
          localStorage.setItem('app_walkin_counts', JSON.stringify(next));
        } catch {}
        saveWalkInRecord(updated).catch(() => {});
        if (gasUrl) {
          saveWalkInToGAS(gasUrl, updated).catch(() => {});
        }
        return next;
      });
    },
    [selectedDate, authName, gasUrl]
  );

  const getDateRangeList = (dateStart: string, dateEnd?: string): string[] => {
    const start = dateStart;
    const end = dateEnd && dateEnd >= dateStart ? dateEnd : dateStart;
    const dates: string[] = [];
    const [sy, sm, sd] = start.split('-').map(Number);
    const [ey, em, ed] = end.split('-').map(Number);
    const cur = new Date(Date.UTC(sy, sm - 1, sd));
    const stop = new Date(Date.UTC(ey, em - 1, ed));
    while (cur <= stop) {
      const y = cur.getUTCFullYear();
      const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
      const d = String(cur.getUTCDate()).padStart(2, '0');
      dates.push(`${y}-${m}-${d}`);
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return dates;
  };

  // Save Absence Event (Create or Update with synchronized Walk-in Quota)
  const handleSaveEvent = async (record: AbsenceRecord) => {
    const activePin = authPinRef.current;
    const activeName = authNameRef.current;
    if (!activePin || !activeName) {
      requirePin(() => handleSaveEvent(record));
      return;
    }

    // 1. Identify prior record if this was an edit
    const prevRecord = editingEvent || eventsRef.current.find((e) => e.ID === record.ID);

    // 1.5 Prevent duplicate doctor entries or duplicate OPD closures on overlapping date & shift
    if (isOpdClosedRecord(record)) {
      if (!canManageOpdClosure(activePin)) {
        showToast(
          'เฉพาะผู้ใช้งานรหัส 4217 และ 4000 เท่านั้นที่มีสิทธิ์แจ้งหรือแก้ไข OPD ปิดให้บริการ',
          'error'
        );
        return;
      }
      const opdConflicts = findConflictingOpdClosures(record, eventsRef.current, record.ID);
      if (opdConflicts.length > 0) {
        showToast(
          'ไม่สามารถบันทึกซ้ำได้: มีการแจ้ง OPD ปิดให้บริการช่วงวันที่และเวลาเดียวกันอยู่แล้ว',
          'error'
        );
        return;
      }
    } else {
      const conflicts = findConflictingDoctorAbsences(record, eventsRef.current, record.ID);
      if (conflicts.length > 0) {
        const existing = conflicts[0];
        showToast(
          `ไม่สามารถบันทึกซ้ำได้: พบ "${existing.DoctorName}" ในแผนก วัน และช่วงเวลาเดียวกันแล้ว กรุณาแก้ไขรายการเดิมแทน`,
          'error'
        );
        return;
      }
    }

    // 2. Save/update events state & persist immediately
    const eventsSnapshot = eventsRef.current;
    const queuesSnapshot = queuesRef.current;
    setEvents((prev) => {
      const idx = prev.findIndex((e) => e.ID === record.ID);
      const next = idx !== -1 ? prev.map((e, i) => (i === idx ? record : e)) : [record, ...prev];
      try {
        localStorage.setItem('app_absence_events', JSON.stringify(next));
      } catch {}
      return next;
    });

    // 3. Walk-in quota synchronization and duplicate prevention
    const hasWalkInQuota = Boolean(
      (record.WalkInQuota && Number(record.WalkInQuota) > 0) ||
      record.Reason === 'จำกัดเคส walk-in' ||
      record.Reason === 'ระบบโควตา Walk-in'
    );
    const quotaNum = Number(record.WalkInQuota) > 0 ? Number(record.WalkInQuota) : 8;
    const normNewDoc = normalizeDoctorName(record.DoctorName);
    const targetDates = getDateRangeList(record.DateStart, record.DateEnd);
    const prevDates = prevRecord ? getDateRangeList(prevRecord.DateStart, prevRecord.DateEnd) : [];
    const oldNormDoc = prevRecord ? normalizeDoctorName(prevRecord.DoctorName) : null;

    if (hasWalkInQuota) {
      // Clean up any stale dates/dept/doc from previous version of this edited record
      if (prevRecord && oldNormDoc) {
        const isIdentityChanged =
          prevRecord.DepartmentId !== record.DepartmentId || oldNormDoc !== normNewDoc;
        const staleOldDates = isIdentityChanged
          ? prevDates
          : prevDates.filter((d) => !targetDates.includes(d));

        if (staleOldDates.length > 0) {
          deleteMatchingQueues(
            staleOldDates,
            prevRecord.DepartmentId,
            prevRecord.DoctorName
          ).catch(() => {});
        }
      }

      setQueues((prev) => {
        let currentQueues = [...prev];

        // Remove stale dates/identity queues from local state
        if (prevRecord && oldNormDoc) {
          const isIdentityChanged =
            prevRecord.DepartmentId !== record.DepartmentId || oldNormDoc !== normNewDoc;
          const staleOldDates = isIdentityChanged
            ? prevDates
            : prevDates.filter((d) => !targetDates.includes(d));

          if (staleOldDates.length > 0) {
            const staleSet = new Set(staleOldDates);
            currentQueues = currentQueues.filter(
              (q) =>
                !(
                  staleSet.has(q.Date) &&
                  q.DepartmentId === prevRecord.DepartmentId &&
                  normalizeDoctorName(q.DoctorName) === oldNormDoc
                )
            );
          }
        }

        for (const dateStr of targetDates) {
          const newKey = `${dateStr}_${record.DepartmentId}_${normNewDoc}`;
          const oldKey =
            prevRecord && oldNormDoc
              ? `${dateStr}_${prevRecord.DepartmentId}_${oldNormDoc}`
              : null;
          const oldRawKey = prevRecord
            ? `${dateStr}_${prevRecord.DepartmentId}_${prevRecord.DoctorName}`
            : null;

          if (oldKey && oldKey !== newKey) {
            deleteQueueRecord(oldKey).catch(() => {});
            if (oldRawKey && oldRawKey !== oldKey) {
              deleteQueueRecord(oldRawKey).catch(() => {});
            }
          }

          // Check existing queue to preserve deduction & in-place position
          const existingIdx = currentQueues.findIndex(
            (q) =>
              q.KeyDateDeptDoc === newKey ||
              (q.Date === dateStr &&
                q.DepartmentId === record.DepartmentId &&
                normalizeDoctorName(q.DoctorName) === normNewDoc) ||
              (oldKey && (q.KeyDateDeptDoc === oldKey || q.KeyDateDeptDoc === oldRawKey))
          );
          const existingQueue = existingIdx !== -1 ? currentQueues[existingIdx] : undefined;

          let finalCurrentQuota = quotaNum;
          if (existingQueue) {
            const used = Math.max(0, existingQueue.MaxQuota - existingQueue.CurrentQuota);
            if (existingQueue.MaxQuota === quotaNum) {
              finalCurrentQuota = existingQueue.CurrentQuota;
            } else {
              finalCurrentQuota = Math.max(0, quotaNum - used);
            }
          }

          const newQueueRecord: QueueRecord = {
            KeyDateDeptDoc: newKey,
            Date: dateStr,
            DepartmentId: record.DepartmentId,
            DoctorName: record.DoctorName,
            MaxQuota: quotaNum,
            CurrentQuota: finalCurrentQuota,
            LastUpdatedBy: activeName || 'เจ้าหน้าที่',
          };

          saveQueueRecord(newQueueRecord).catch(() => {});
          if (existingIdx !== -1) {
            currentQueues[existingIdx] = newQueueRecord;
            // Also deduplicate any extra entries matching same norm key
            currentQueues = currentQueues.filter(
              (q, idx) =>
                idx === existingIdx ||
                !(
                  q.Date === dateStr &&
                  q.DepartmentId === record.DepartmentId &&
                  normalizeDoctorName(q.DoctorName) === normNewDoc
                )
            );
          } else {
            currentQueues.push(newQueueRecord);
          }
        }

        try {
          localStorage.setItem('app_queues', JSON.stringify(currentQueues));
        } catch {}
        return currentQueues;
      });
    } else {
      // Walk-in quota was removed or edited to a non-walk-in reason
      const datesToClear = Array.from(new Set([...targetDates, ...prevDates]));
      const extraKeys: string[] = [];
      queuesRef.current.forEach((q) => {
        const matchNew =
          datesToClear.includes(q.Date) &&
          q.DepartmentId === record.DepartmentId &&
          normalizeDoctorName(q.DoctorName) === normNewDoc;
        const matchOld =
          prevRecord &&
          oldNormDoc &&
          datesToClear.includes(q.Date) &&
          q.DepartmentId === prevRecord.DepartmentId &&
          normalizeDoctorName(q.DoctorName) === oldNormDoc;
        if (matchNew || matchOld) {
          extraKeys.push(q.KeyDateDeptDoc);
        }
      });

      deleteMatchingQueues(datesToClear, record.DepartmentId, record.DoctorName, extraKeys).catch(() => {});
      if (prevRecord && oldNormDoc && (prevRecord.DepartmentId !== record.DepartmentId || oldNormDoc !== normNewDoc)) {
        deleteMatchingQueues(datesToClear, prevRecord.DepartmentId, prevRecord.DoctorName, extraKeys).catch(() => {});
      }

      setQueues((prev) => {
        const filtered = prev.filter((q) => {
          const matchNew =
            datesToClear.includes(q.Date) &&
            q.DepartmentId === record.DepartmentId &&
            normalizeDoctorName(q.DoctorName) === normNewDoc;
          const matchOld =
            prevRecord &&
            oldNormDoc &&
            datesToClear.includes(q.Date) &&
            q.DepartmentId === prevRecord.DepartmentId &&
            normalizeDoctorName(q.DoctorName) === oldNormDoc;
          return !(matchNew || matchOld);
        });
        try {
          localStorage.setItem('app_queues', JSON.stringify(filtered));
        } catch {}
        return filtered;
      });
    }

    setIsFormModalOpen(false);
    setEditingEvent(null);
    showToast('บันทึกข้อมูลเรียบร้อยแล้ว (อัปเดตโควตาและปฏิทินสัมพันธ์กันทันที)', 'success');

    // Save to primary database (Supabase or Firestore) for instant cross-device sync
    const saveRes = await saveAbsenceRecord(record);
    if (!saveRes.ok && saveRes.conflict) {
      setEvents(eventsSnapshot);
      setQueues(queuesSnapshot);
      try {
        localStorage.setItem('app_absence_events', JSON.stringify(eventsSnapshot));
        localStorage.setItem('app_queues', JSON.stringify(queuesSnapshot));
      } catch {}
      showToast(
        saveRes.error || 'พบชื่อแพทย์ซ้ำในวันและช่วงเวลาเดียวกัน (ข้อมูลถูกบันทึกจากเครื่องอื่นแล้ว)',
        'error'
      );
      return;
    }

    // Asynchronously sync with Google Calendar / Apps Script in background
    const currentGasUrl = getSavedGASUrl();
    if (currentGasUrl) {
      saveAbsenceToGAS(currentGasUrl, record).then((res) => {
        if (res.calendarEventId) {
          setEvents((curr) =>
            curr.map((e) => (e.ID === record.ID ? { ...e, CalendarEventId: res.calendarEventId } : e))
          );
        }
      });
    } else if (googleUser) {
      syncEventToGoogleCalendar(record).then((calId) => {
        if (calId) {
          setEvents((curr) =>
            curr.map((e) => (e.ID === record.ID ? { ...e, CalendarEventId: calId } : e))
          );
        }
      });
    }
  };

  // Delete Absence Event with Correlated Quota Deletion (Both Parts Cancelled Together)
  const handleDeleteEvent = async (id: string) => {
    const activePin = authPinRef.current;
    const activeName = authNameRef.current;
    if (!activePin || !activeName) {
      requirePin(() => handleDeleteEvent(id));
      return;
    }

    const target = eventsRef.current.find((e) => e.ID === id);
    if (!target) return;

    if (isOpdClosedRecord(target) && !canManageOpdClosure(activePin)) {
      showToast(
        'เฉพาะผู้ใช้งานรหัส 4217 และ 4000 เท่านั้นที่มีสิทธิ์ยกเลิกรายการ OPD ปิดให้บริการ',
        'error'
      );
      return;
    }

    // 1. Remove from events state & persist immediately
    const remainingEvents = eventsRef.current.filter((e) => e.ID !== id);
    setEvents(remainingEvents);
    try {
      localStorage.setItem('app_absence_events', JSON.stringify(remainingEvents));
    } catch {}

    // 2. Determine affected dates where NO other walk-in quota event exists for the same doctor & department
    const targetDates = getDateRangeList(target.DateStart, target.DateEnd);
    const normTargetDoc = normalizeDoctorName(target.DoctorName);

    const datesToDeleteQueue = targetDates.filter((dStr) => {
      const stillHasOtherWalkInEvent = remainingEvents.some((e) => {
        const inRange = e.DateStart <= dStr && (e.DateEnd || e.DateStart) >= dStr;
        if (!inRange) return false;
        if (e.DepartmentId !== target.DepartmentId) return false;
        if (normalizeDoctorName(e.DoctorName) !== normTargetDoc) return false;
        return (
          e.Reason === 'จำกัดเคส walk-in' ||
          e.Reason === 'ระบบโควตา Walk-in' ||
          Boolean(e.WalkInQuota && Number(e.WalkInQuota) > 0)
        );
      });
      return !stillHasOtherWalkInEvent;
    });

    // Collect exact existing queue keys before removing them from local state
    const matchedQueueKeys: string[] = [];
    const nextQueues = queuesRef.current.filter((q) => {
      const isDateMatch = datesToDeleteQueue.includes(q.Date);
      const isDeptMatch = q.DepartmentId === target.DepartmentId;
      const isDocMatch =
        !target.DoctorName || target.DoctorName === '-'
          ? !q.DoctorName || q.DoctorName === '-' || normalizeDoctorName(q.DoctorName) === '-'
          : normalizeDoctorName(q.DoctorName) === normTargetDoc;
      if (isDateMatch && isDeptMatch && isDocMatch) {
        if (q.KeyDateDeptDoc) matchedQueueKeys.push(q.KeyDateDeptDoc);
        return false;
      }
      return true;
    });

    setQueues(nextQueues);
    try {
      localStorage.setItem('app_queues', JSON.stringify(nextQueues));
    } catch {}

    setIsFormModalOpen(false);
    setEditingEvent(null);
    setIsDetailModalOpen(false);
    setInspectingEvent(null);
    showToast('ยกเลิกรายการงดออกตรวจและโควตาคิวที่สัมพันธ์กันทั้ง 2 ฝั่งเรียบร้อยแล้ว', 'info');

    // 3. Delete from primary database for both absence and ALL matching walk-in quota records
    deleteAbsenceRecord(id).catch(() => {});
    if (datesToDeleteQueue.length > 0) {
      deleteMatchingQueues(
        datesToDeleteQueue,
        target.DepartmentId,
        target.DoctorName,
        matchedQueueKeys
      ).catch(() => {});
    }

    // Delete calendar event in background if synced
    const currentGasUrl = getSavedGASUrl();
    if (currentGasUrl) {
      deleteAbsenceFromGAS(currentGasUrl, id, target.CalendarEventId);
    } else if (googleUser && target.CalendarEventId) {
      deleteGoogleCalendarEvent(target.CalendarEventId);
    }
  };

  // Cancel Quota from Left Sidebar (Both Parts Cancelled Together)
  const handleCancelQueue = useCallback(
    (date: string, deptId: string, doctorName: string) => {
      const activePin = authPinRef.current;
      const activeName = authNameRef.current;
      if (!activePin || !activeName) {
        requirePin(() => handleCancelQueue(date, deptId, doctorName));
        return;
      }

      const normDoc = normalizeDoctorName(doctorName);
      const matchedKeys: string[] = [];

      // 1. Remove from queues state & persist immediately
      setQueues((prev) => {
        const next = prev.filter((q) => {
          const isMatch =
            q.Date === date &&
            q.DepartmentId === deptId &&
            normalizeDoctorName(q.DoctorName) === normDoc;
          if (isMatch && q.KeyDateDeptDoc) {
            matchedKeys.push(q.KeyDateDeptDoc);
          }
          return !isMatch;
        });
        try {
          localStorage.setItem('app_queues', JSON.stringify(next));
        } catch {}
        return next;
      });

      // 2. Find matching events on that date and remove them too
      const matchingEvents = eventsRef.current.filter((e) => {
        const inRange = e.DateStart <= date && (e.DateEnd || e.DateStart) >= date;
        const sameDept = e.DepartmentId === deptId;
        const sameDoc = normalizeDoctorName(e.DoctorName) === normDoc;
        return inRange && sameDept && sameDoc;
      });

      if (matchingEvents.length > 0) {
        const matchingIds = matchingEvents.map((e) => e.ID);
        setEvents((prev) => {
          const next = prev.filter((e) => !matchingIds.includes(e.ID));
          try {
            localStorage.setItem('app_absence_events', JSON.stringify(next));
          } catch {}
          return next;
        });
        matchingIds.forEach((mId) => {
          deleteAbsenceRecord(mId).catch(() => {});
        });
      }

      // 3. Delete all matching queue records from primary database & broadcast
      deleteMatchingQueues([date], deptId, doctorName, matchedKeys).catch(() => {});
      showToast('ยกเลิกโควตาและรายการในปฏิทินที่สัมพันธ์กันเรียบร้อยแล้ว', 'info');
    },
    [requirePin, showToast]
  );

  const handleSaveCustomHolidays = useCallback(
    async (items: HolidayItem[]) => {
      if (!items.length) return;
      const stamped = items.map((item) => ({
        ...item,
        id: item.id || `hosp_hol_${item.start}`,
        isCustom: true,
        createdBy: item.createdBy || authNameRef.current || 'หัวหน้าหน่วย (แอดมิน)',
        createdAt: item.createdAt || new Date().toISOString(),
      }));

      setCustomHolidays((prev) => {
        const map = new Map<string, HolidayItem>();
        for (const existing of prev) {
          map.set(existing.start, existing);
        }
        for (const item of stamped) {
          map.set(item.start, item);
        }
        const next = Array.from(map.values()).sort((a, b) => a.start.localeCompare(b.start));
        saveCustomHolidaysToLocalStorage(next);
        return next;
      });

      Promise.all(stamped.map((item) => saveCustomHolidayRecord(item))).catch(() => {});
      const currentGasUrl = getSavedGASUrl();
      if (currentGasUrl) {
        Promise.all(stamped.map((item) => saveCustomHolidayToGAS(currentGasUrl, item))).catch(() => {});
      }
      showToast(
        stamped.length > 1
          ? `เพิ่มวันหยุดพิเศษโรงพยาบาล ${stamped.length} วันลงปฏิทินเรียบร้อยแล้ว`
          : `เพิ่มวันหยุดพิเศษ "${stamped[0].title}" ลงปฏิทินเรียบร้อยแล้ว`,
        'success'
      );
    },
    [showToast]
  );

  const handleDeleteCustomHoliday = useCallback(
    async (id: string) => {
      setCustomHolidays((prev) => {
        const next = prev.filter((h) => h.id !== id);
        saveCustomHolidaysToLocalStorage(next);
        return next;
      });
      deleteCustomHolidayRecord(id).catch(() => {});
      const currentGasUrl = getSavedGASUrl();
      if (currentGasUrl) {
        deleteCustomHolidayFromGAS(currentGasUrl, id).catch(() => {});
      }
      showToast('ลบวันหยุดพิเศษโรงพยาบาลออกจากปฏิทินแล้ว', 'info');
    },
    [showToast]
  );

  const handleResolveDuplicateGroups = useCallback(
    async (groupsToResolve: DuplicateAbsenceGroup[]) => {
      if (!groupsToResolve.length) return;
      const activePin = authPinRef.current;
      const activeName = authNameRef.current;
      if (!activePin || !activeName) {
        requirePin(() => handleResolveDuplicateGroups(groupsToResolve));
        return;
      }

      const mergedById = new Map<string, AbsenceRecord>();
      const removedIds = new Set<string>();
      const removedRecords: AbsenceRecord[] = [];

      for (const group of groupsToResolve) {
        mergedById.set(group.mergedRecord.ID, group.mergedRecord);
        for (const rId of group.removedIds) {
          removedIds.add(rId);
          const found = group.records.find((r) => r.ID === rId);
          if (found) removedRecords.push(found);
        }
      }

      // 1. Update local state immediately
      setEvents((prev) => {
        const next: AbsenceRecord[] = [];
        for (const rec of prev) {
          if (removedIds.has(rec.ID)) continue;
          next.push(mergedById.get(rec.ID) || rec);
        }
        try {
          localStorage.setItem('app_absence_events', JSON.stringify(next));
        } catch {}
        return next;
      });

      // 2. Persist merged keeper records and remove duplicate records in primary database
      const saveTasks = Array.from(mergedById.values()).map((rec) =>
        saveAbsenceRecord(rec).catch(() => ({ ok: false }))
      );
      const deleteTasks = Array.from(removedIds).map((id) =>
        deleteAbsenceRecord(id).catch(() => {})
      );
      await Promise.all([...saveTasks, ...deleteTasks]);

      // 3. Sync merged & deleted records to Google Sheets / GAS in background if configured
      const currentGasUrl = getSavedGASUrl();
      if (currentGasUrl) {
        Array.from(mergedById.values()).forEach((rec) => {
          saveAbsenceToGAS(currentGasUrl, rec).catch(() => {});
        });
        removedRecords.forEach((rec) => {
          deleteAbsenceFromGAS(currentGasUrl, rec.ID, rec.CalendarEventId);
        });
      }

      if (removedIds.size >= duplicateRecordCount) {
        setIsDuplicateModalOpen(false);
      }

      showToast(
        `รวมข้อมูลและลบรายการแพทย์ซ้ำเรียบร้อยแล้ว ${removedIds.size} รายการ`,
        'success'
      );
    },
    [requirePin, showToast, duplicateRecordCount]
  );

  const handleShareLink = () => {
    const shareUrl = getShareableLink(gasUrl);
    navigator.clipboard.writeText(shareUrl);
    showToast('คัดลอกลิงก์สำหรับส่งให้คอมพิวเตอร์เครื่องอื่นเรียบร้อยแล้ว! (ปฏิทินจะซิงค์ตรงกันทันที)', 'success');
  };

  const handleOpenEdit = (record: AbsenceRecord) => {
    requirePin(() => {
      if (isOpdClosedRecord(record) && !canManageOpdClosure(authPinRef.current)) {
        showToast(
          'เฉพาะผู้ใช้งานรหัส 4217 และ 4000 เท่านั้นที่มีสิทธิ์แก้ไขการแจ้ง OPD ปิดให้บริการ',
          'error'
        );
        return;
      }
      setPresetFormOptions(null);
      setEditingEvent(record);
      setIsFormModalOpen(true);
    });
  };

  const handleOpenAdd = (preset?: { departmentId?: string; reason?: string }) => {
    requirePin(() => {
      const presetIsOpd =
        preset?.reason === OPD_CLOSED_REASON || preset?.departmentId === ALL_OPD_DEPT_ID;
      if (presetIsOpd && !canManageOpdClosure(authPinRef.current)) {
        showToast(
          'เฉพาะผู้ใช้งานรหัส 4217 และ 4000 เท่านั้นที่มีสิทธิ์แจ้ง OPD ปิดให้บริการ',
          'error'
        );
        return;
      }
      setEditingEvent(null);
      setPresetFormOptions(preset || null);
      setIsFormModalOpen(true);
    });
  };

  const handleOpenDetail = (record: AbsenceRecord) => {
    setInspectingEvent(record);
    setIsDetailModalOpen(true);
  };

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden text-slate-800 bg-[#f4f7f6] font-sans">
      <Header
        currentView={currentView}
        onSelectView={setCurrentView}
        authPin={authPin}
        authName={authName}
        onOpenPinLogin={() => setIsPinModalOpen(true)}
        onPinLogout={handlePinLogout}
        onOpenAddModal={() => handleOpenAdd()}
        googleUser={googleUser}
        onOpenGoogleModal={() => setIsGoogleModalOpen(true)}
        onGoogleSignIn={handleGoogleSignIn}
        onGoogleSignOut={handleGoogleSignOut}
        isSyncing={isSyncing}
        onSyncWorkspace={handleSyncWorkspace}
        spreadsheetUrl={spreadsheetUrl}
        hasGASConfigured={Boolean(gasUrl)}
        onShareLink={handleShareLink}
        departments={departments}
        selectedDeptFilter={selectedDeptFilter}
        onSelectDeptFilter={setSelectedDeptFilter}
      />

      <main className="flex-1 flex flex-col overflow-hidden relative">
        {currentView === 'calendar' && (
          <CalendarView
            events={events}
            departments={departments}
            deptMap={deptMap}
            queues={queues}
            holidays={holidays}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            selectedDeptFilter={selectedDeptFilter}
            onSelectDeptFilter={setSelectedDeptFilter}
            onOpenEventDetail={handleOpenDetail}
            onEditEvent={handleOpenEdit}
            onOpenAddModal={() => handleOpenAdd()}
            onOpenQuotaModal={(deptId) =>
              handleOpenAdd({ departmentId: deptId, reason: 'จำกัดเคส walk-in' })
            }
            onDeductQueue={handleDeductQueue}
            onRestoreQueue={handleRestoreQueue}
            onCancelQueue={handleCancelQueue}
            onSelectView={setCurrentView}
            onOpenGoogleModal={() => setIsGoogleModalOpen(true)}
            onShareLink={handleShareLink}
            authPin={authPin}
            authName={authName}
            onOpenPinLogin={() => setIsPinModalOpen(true)}
            onPinLogout={handlePinLogout}
            onSyncWorkspace={handleSyncWorkspace}
            isSyncing={isSyncing}
            hasCloudSync={Boolean(gasUrl || googleUser)}
            duplicateGroupCount={duplicateGroups.length}
            duplicateRecordCount={duplicateRecordCount}
            duplicateEventIds={duplicateEventIds}
            onOpenDuplicateResolver={() => setIsDuplicateModalOpen(true)}
            onOpenOpdClosureModal={() =>
              handleOpenAdd({ departmentId: ALL_OPD_DEPT_ID, reason: OPD_CLOSED_REASON })
            }
          />
        )}

        {currentView === 'list' && (
          <ListView
            events={events}
            departments={departments}
            deptMap={deptMap}
            holidays={holidays}
            onEditEvent={handleOpenEdit}
            onOpenEventDetail={handleOpenDetail}
          />
        )}

        {currentView === 'dashboard' && (
          <DashboardView
            events={events}
            departments={departments}
            deptMap={deptMap}
            onOpenEventDetail={handleOpenDetail}
          />
        )}

        {currentView === 'admin-settings' && (
          <AdminSettingsView
            queues={queues}
            selectedDate={selectedDate}
            onAdjustQueue={handleAdjustAdminQueue}
            reasons={reasons}
            onSaveReasons={setReasons}
            departments={departments}
            deptMap={deptMap}
            onSaveDepartments={setDepartments}
            customHolidays={customHolidays}
            onSaveCustomHolidays={handleSaveCustomHolidays}
            onDeleteCustomHoliday={handleDeleteCustomHoliday}
            authPin={authPin}
            authName={authName}
            duplicateGroupCount={duplicateGroups.length}
            duplicateRecordCount={duplicateRecordCount}
            onOpenDuplicateResolver={() => setIsDuplicateModalOpen(true)}
            events={events}
            onOpenOpdClosureModal={() =>
              handleOpenAdd({ departmentId: ALL_OPD_DEPT_ID, reason: OPD_CLOSED_REASON })
            }
            onEditEvent={handleOpenEdit}
            onDeleteEvent={handleDeleteEvent}
            onSetDeptDailyQuota={handleSetDeptDailyQuota}
            onResetDeptDailyQuota={handleResetDeptDailyQuota}
            pinUsers={pinUsers}
            onSavePinUsers={handleSavePinUsers}
          />
        )}
      </main>

      {/* Modal Dialogs */}
      <PinLoginModal
        isOpen={isPinModalOpen}
        onClose={() => {
          setIsPinModalOpen(false);
          setPendingAction(null);
        }}
        onSuccess={handlePinSuccess}
        pinUsers={pinUsers}
      />

      <AbsenceFormModal
        isOpen={isFormModalOpen}
        onClose={() => {
          setIsFormModalOpen(false);
          setEditingEvent(null);
          setPresetFormOptions(null);
        }}
        onSave={handleSaveEvent}
        onDelete={handleDeleteEvent}
        onSwitchToEdit={(existingRecord) => {
          setPresetFormOptions(null);
          setEditingEvent(existingRecord);
        }}
        initialData={editingEvent}
        presetOptions={presetFormOptions}
        departments={departments}
        reasons={reasons}
        existingEvents={events}
        selectedDate={selectedDate}
        authName={authName}
        authPin={authPin}
      />

      <EventDetailModal
        isOpen={isDetailModalOpen}
        onClose={() => {
          setIsDetailModalOpen(false);
          setInspectingEvent(null);
        }}
        event={inspectingEvent}
        deptMap={deptMap}
        holidays={holidays}
        authName={authName}
        authPin={authPin}
        onRequirePin={requirePin}
        onEdit={(evt) => {
          setIsDetailModalOpen(false);
          handleOpenEdit(evt);
        }}
        onDelete={handleDeleteEvent}
      />

      <GoogleConnectModal
        isOpen={isGoogleModalOpen}
        onClose={() => {
          setIsGoogleModalOpen(false);
          setGasUrl(getSavedGASUrl());
        }}
        googleUser={googleUser}
        onGoogleSignIn={handleGoogleSignIn}
        onGoogleSignOut={handleGoogleSignOut}
        onSyncWorkspace={handleSyncWorkspace}
        isSyncing={isSyncing}
        spreadsheetUrl={spreadsheetUrl}
        events={events}
        queues={queues}
        walkInCounts={walkInCounts}
        customHolidays={customHolidays}
        dbProvider={dbProvider}
        onImportData={handleImportData}
      />

      <DuplicateResolverModal
        isOpen={isDuplicateModalOpen}
        onClose={() => setIsDuplicateModalOpen(false)}
        groups={duplicateGroups}
        deptMap={deptMap}
        onResolveGroup={(group) => handleResolveDuplicateGroups([group])}
        onResolveAll={handleResolveDuplicateGroups}
        onEditRecord={(rec) => {
          setIsDuplicateModalOpen(false);
          handleOpenEdit(rec);
        }}
      />

      {/* Floating Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl text-xs font-semibold animate-in fade-in slide-in-from-bottom-3 duration-200 border border-slate-700 bg-slate-900/95 backdrop-blur-xs text-white max-w-sm">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              toast.type === 'success'
                ? 'bg-emerald-400 ring-2 ring-emerald-400/30'
                : toast.type === 'error'
                ? 'bg-rose-400 ring-2 ring-rose-400/30'
                : 'bg-teal-400 ring-2 ring-teal-400/30'
            }`}
          />
          <span className="leading-snug">{toast.message}</span>
        </div>
      )}
    </div>
  );
}
