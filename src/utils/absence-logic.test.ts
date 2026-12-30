import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deductQueueQuota,
  restoreQueueQuota,
  adjustAdminQueue,
  normalizeTimeType,
  matchesTimeFilter,
  getDefaultTimeShiftFilter,
  getReasonCategory,
  isCriticalEvent,
  calculateNurseProductivity,
  getOperationalToday,
  isDuplicateDoctorAbsence,
  findConflictingDoctorAbsences,
  findDuplicateAbsenceGroups,
  deduplicateAbsenceRecords,
  getBuiltInOpdClosureForDate,
  getEffectiveOpdClosuresForDate,
  findConflictingOpdClosures,
  OPD_CLOSED_REASON,
  ALL_OPD_DEPT_ID,
  getRegularDailyDeptQuota,
  isRegularDeptWalkInActiveOnDate,
  shouldHideFromAbsentDoctorList,
  canManageOpdClosure,
  doesQueueMatchEvent,
  shouldShowQueueForShift,
  AbsenceRecord,
} from './absence-logic.ts';

test('deductQueueQuota decrements quota when available', () => {
  const res = deductQueueQuota(5, 10);
  assert.equal(res.success, true);
  assert.equal(res.newQuota, 4);
});

test('deductQueueQuota prevents deducting below 0', () => {
  const res = deductQueueQuota(0, 10);
  assert.equal(res.success, false);
  assert.equal(res.newQuota, 0);
  assert.match(res.error || '', /คิวเต็มแล้ว/);
});

test('restoreQueueQuota increments quota when below max', () => {
  const res = restoreQueueQuota(3, 5);
  assert.equal(res.success, true);
  assert.equal(res.newQuota, 4);
});

test('restoreQueueQuota prevents incrementing beyond max', () => {
  const res = restoreQueueQuota(5, 5);
  assert.equal(res.success, false);
  assert.equal(res.newQuota, 5);
  assert.match(res.error || '', /คิวเต็มตามจำนวนสูงสุดแล้ว/);
});

test('adjustAdminQueue resets quota to max', () => {
  const res = adjustAdminQueue(2, 8, 'reset');
  assert.equal(res.success, true);
  assert.equal(res.newQuota, 8);
});

test('adjustAdminQueue increments quota safely', () => {
  const res = adjustAdminQueue(2, 8, 'increment');
  assert.equal(res.success, true);
  assert.equal(res.newQuota, 3);
});

test('normalizeTimeType returns correct shifts', () => {
  assert.equal(normalizeTimeType({ TimeType: 'out' }), 'out');
  assert.equal(normalizeTimeType({ AllDay: true }), 'in');
  assert.equal(normalizeTimeType({ TimeStart: '16:00:00', TimeEnd: '20:00:00' }), 'out');
  assert.equal(normalizeTimeType({ TimeStart: '08:00:00', TimeEnd: '12:00:00' }), 'out_weekend');
  assert.equal(normalizeTimeType({ TimeStart: '08:00:00', TimeEnd: '20:00:00' }), 'both');
});

test('matchesTimeFilter filters shifts accurately including both', () => {
  const inShift = { TimeType: 'in' };
  const outShift = { TimeType: 'out' };
  const weekendShift = { TimeType: 'out_weekend' };
  const bothShift = { TimeType: 'both' };

  assert.equal(matchesTimeFilter(inShift, 'all'), true);
  assert.equal(matchesTimeFilter(outShift, 'all'), true);
  assert.equal(matchesTimeFilter(weekendShift, 'all'), true);

  assert.equal(matchesTimeFilter(inShift, 'in'), true);
  assert.equal(matchesTimeFilter(bothShift, 'in'), true);
  assert.equal(matchesTimeFilter(outShift, 'in'), false);
  assert.equal(matchesTimeFilter(weekendShift, 'in'), false);

  assert.equal(matchesTimeFilter(outShift, 'out'), true);
  assert.equal(matchesTimeFilter(bothShift, 'out'), true);
  assert.equal(matchesTimeFilter(inShift, 'out'), false);
  assert.equal(matchesTimeFilter(weekendShift, 'out'), false);

  assert.equal(matchesTimeFilter(weekendShift, 'out_weekend'), true);
  assert.equal(matchesTimeFilter(inShift, 'out_weekend'), false);
  assert.equal(matchesTimeFilter(outShift, 'out_weekend'), false);
  assert.equal(matchesTimeFilter(bothShift, 'out_weekend'), false);
});

test('getDefaultTimeShiftFilter defaults by Bangkok date/time and holidays', () => {
  // 2026-12-01 is Tuesday (weekday)
  const tuesday0801Bkk = Date.parse('2026-12-01T08:01:00+07:00');
  const tuesday1705Bkk = Date.parse('2026-12-01T17:05:00+07:00');
  // 2026-12-05 is Saturday
  const saturday1000Bkk = Date.parse('2026-12-05T10:00:00+07:00');
  // 2026-12-06 is Sunday
  const sunday1500Bkk = Date.parse('2026-12-06T15:00:00+07:00');

  assert.equal(getDefaultTimeShiftFilter(tuesday0801Bkk, []), 'in');
  assert.equal(getDefaultTimeShiftFilter(tuesday1705Bkk, []), 'out');
  assert.equal(getDefaultTimeShiftFilter(saturday1000Bkk, []), 'out_weekend');
  assert.equal(getDefaultTimeShiftFilter(sunday1500Bkk, []), 'out_weekend');
  assert.equal(getDefaultTimeShiftFilter(tuesday0801Bkk, [{ start: '2026-12-01' }]), 'out_weekend');
});

test('getReasonCategory maps correctly', () => {
  assert.equal(getReasonCategory('ลาป่วย'), 'emergency');
  assert.equal(getReasonCategory('ไปประชุม/อบรม'), 'academic');
  assert.equal(getReasonCategory('ลาพักผ่อนส่วนตัว'), 'planned');
});

test('isCriticalEvent identifies service-limiting events', () => {
  assert.equal(isCriticalEvent({ Reason: 'คลินิกปิดให้บริการ' }), true);
  assert.equal(isCriticalEvent({ Reason: 'จำกัดเคส walk-in' }), true);
  assert.equal(isCriticalEvent({ Reason: 'ลาป่วย' }), false);
});

test('calculateNurseProductivity aggregates total patients, averages, and shares', () => {
  const records = [
    { KeyDateDept: 'k1', Date: '2026-10-01', DepartmentId: 'd1', DepartmentName: 'อายุรกรรม', Count: 10, NurseName: 'Nurse A', LastUpdated: '', UpdatedBy: '' },
    { KeyDateDept: 'k2', Date: '2026-10-02', DepartmentId: 'd2', DepartmentName: 'ศัลยกรรม', Count: 20, NurseName: 'Nurse A', LastUpdated: '', UpdatedBy: '' },
    { KeyDateDept: 'k3', Date: '2026-10-01', DepartmentId: 'd1', DepartmentName: 'อายุรกรรม', Count: 10, NurseName: 'Nurse B', LastUpdated: '', UpdatedBy: '' },
  ];
  const summary = calculateNurseProductivity(records);
  assert.equal(summary.totalPatients, 40);
  assert.equal(summary.topNurse, 'Nurse A');
  assert.equal(summary.topNurseCount, 30);
  assert.equal(summary.topNurseShare, 75);
  assert.equal(summary.rows.length, 2);
  assert.equal(summary.rows[0].average, 15); // 30 across 2 days
  assert.equal(summary.rows[1].average, 10); // 10 across 1 day
});

test('getOperationalToday returns valid YYYY-MM-DD', () => {
  const todayStr = getOperationalToday();
  assert.match(todayStr, /^\d{4}-\d{2}-\d{2}$/);
});

function makeRec(overrides: Partial<AbsenceRecord>): AbsenceRecord {
  return {
    ID: 'ABS-1',
    DepartmentId: 'surgery',
    DoctorName: 'นพ.กรรณกริช',
    AllDay: true,
    DateStart: '2026-12-29',
    TimeStart: '08:00',
    DateEnd: '2026-12-29',
    TimeEnd: '20:00',
    Reason: 'อื่นๆโปรดระบุ',
    Note: '',
    CreatedAt: '2026-12-29T01:00:00.000Z',
    TimeType: 'both',
    UpdatedBy: 'ศัลยกรรม',
    Specialty: 'ทั่วไป',
    ...overrides,
  };
}

test('isDuplicateDoctorAbsence matches spacing, trailing specialty, overlapping date and shift', () => {
  const a = makeRec({ ID: '1', DoctorName: 'นพ.กรรณกริช', Specialty: 'Vascular', TimeType: 'both' });
  const b = makeRec({ ID: '2', DoctorName: 'นพ. กรรณกริช', Specialty: 'Vascular', TimeType: 'both' });
  assert.equal(isDuplicateDoctorAbsence(a, b), true);

  // Overlapping 'both' vs 'out'
  const c = makeRec({ ID: '3', DoctorName: 'นพ.สิงหา', TimeType: 'out' });
  const d = makeRec({ ID: '4', DoctorName: 'นพ.สิงหา (Breast)', TimeType: 'both' });
  assert.equal(isDuplicateDoctorAbsence(c, d), true);

  // Non-overlapping shifts ('in' vs 'out') are allowed
  const morning = makeRec({ ID: '5', DoctorName: 'นพ.สิงหา', TimeType: 'in' });
  const evening = makeRec({ ID: '6', DoctorName: 'นพ.สิงหา', TimeType: 'out' });
  assert.equal(isDuplicateDoctorAbsence(morning, evening), false);

  // Department-level unnamed records ('-') are NOT flagged as duplicate doctor names
  const deptA = makeRec({ ID: '7', DoctorName: '-', Reason: 'จำกัดเคส walk-in' });
  const deptB = makeRec({ ID: '8', DoctorName: '-', Reason: 'คลินิกปิดให้บริการ' });
  assert.equal(isDuplicateDoctorAbsence(deptA, deptB), false);

  // Different departments are NOT duplicates
  const diffDept = makeRec({ ID: '9', DepartmentId: 'internal', DoctorName: 'นพ.กรรณกริช' });
  assert.equal(isDuplicateDoctorAbsence(a, diffDept), false);
});

test('findConflictingDoctorAbsences excludes the record being edited', () => {
  const existing = [
    makeRec({ ID: 'ABS-10', DoctorName: 'นพ.กรรณกริช', TimeType: 'both' }),
    makeRec({ ID: 'ABS-11', DoctorName: 'นพ.สิงหา', TimeType: 'out' }),
  ];
  assert.equal(findConflictingDoctorAbsences(existing[0], existing, 'ABS-10').length, 0);
  assert.equal(findConflictingDoctorAbsences(makeRec({ ID: 'NEW', DoctorName: 'นพ.กรรณกริช', TimeType: 'in' }), existing).length, 1);
});

test('findDuplicateAbsenceGroups & deduplicateAbsenceRecords preserve most complete record', () => {
  const records: AbsenceRecord[] = [
    makeRec({ ID: 'K1', DoctorName: 'นพ.กรรณกริช', Specialty: 'Vascular', TimeType: 'both', CreatedAt: '2026-12-29T01:00:00Z' }),
    makeRec({ ID: 'K2', DoctorName: 'นพ.กรรณกริช', Specialty: 'Vascular', TimeType: 'both', Note: 'ประชุม', CreatedAt: '2026-12-29T02:00:00Z' }),
    makeRec({ ID: 'S1', DoctorName: 'นพ.สิงหา', Specialty: 'ทั่วไป', TimeType: 'out', Note: 'ลาทำธุระ', CreatedAt: '2026-12-29T01:00:00Z' }),
    makeRec({ ID: 'S2', DoctorName: 'นพ.สิงหา', Specialty: 'Breast', TimeType: 'out', CreatedAt: '2026-12-29T02:00:00Z' }),
    makeRec({ ID: 'OK', DoctorName: 'พญ.สมหญิง', Specialty: 'GI', TimeType: 'in' }),
  ];

  const groups = findDuplicateAbsenceGroups(records);
  assert.equal(groups.length, 2);

  const singhaGroup = groups.find((g) => g.doctorName.includes('สิงหา'));
  assert.ok(singhaGroup);
  assert.equal(singhaGroup.mergedRecord.ID, 'S2'); // Keeps S2 (has Breast specialty)
  assert.equal(singhaGroup.mergedRecord.Specialty, 'Breast');
  assert.equal(singhaGroup.mergedRecord.Note, 'ลาทำธุระ'); // Enriched note from S1
  assert.deepEqual(singhaGroup.removedIds, ['S1']);

  const deduped = deduplicateAbsenceRecords(records);
  assert.equal(deduped.removedCount, 2);
  assert.equal(deduped.records.length, 3);
});

test('OPD built-in closures cover annual New Year/Songkran and extended 2569-2570 New Year', () => {
  // Extended 2026-12-31 to 2027-01-03 (including Sat 2 Jan & Sun 3 Jan)
  const ny2027Jan3 = getBuiltInOpdClosureForDate('2027-01-03');
  assert.ok(ny2027Jan3);
  assert.equal(ny2027Jan3.Reason, OPD_CLOSED_REASON);
  assert.equal(ny2027Jan3.DateStart, '2026-12-31');
  assert.equal(ny2027Jan3.DateEnd, '2027-01-03');
  assert.equal(ny2027Jan3.TimeType, 'both');
  // Full OPD closure matches ALL shift filters including out_weekend
  assert.equal(matchesTimeFilter(ny2027Jan3, 'in'), true);
  assert.equal(matchesTimeFilter(ny2027Jan3, 'out'), true);
  assert.equal(matchesTimeFilter(ny2027Jan3, 'out_weekend'), true);
  assert.equal(matchesTimeFilter(ny2027Jan3, 'all'), true);

  // Regular annual New Year in another year (e.g., 2027-12-31 to 2028-01-02)
  const ny2028 = getBuiltInOpdClosureForDate('2028-01-02');
  assert.ok(ny2028);
  assert.equal(ny2028.DateStart, '2027-12-31');
  assert.equal(ny2028.DateEnd, '2028-01-02');
  assert.equal(getBuiltInOpdClosureForDate('2028-01-03'), null);

  // Regular annual Songkran (13-15 April every year)
  const songkran = getBuiltInOpdClosureForDate('2027-04-14');
  assert.ok(songkran);
  assert.equal(songkran.DateStart, '2027-04-13');
  assert.equal(songkran.DateEnd, '2027-04-15');
  assert.equal(getBuiltInOpdClosureForDate('2027-04-16'), null);

  // Custom saved DB record overrides built-in default
  const customOverride = makeRec({
    ID: 'OPD-CUSTOM-1',
    DepartmentId: ALL_OPD_DEPT_ID,
    DoctorName: '-',
    Reason: OPD_CLOSED_REASON,
    DateStart: '2027-04-14',
    DateEnd: '2027-04-14',
    TimeType: 'in',
    Note: 'ปิดเฉพาะในเวลา',
  });
  const effective = getEffectiveOpdClosuresForDate('2027-04-14', [customOverride]);
  assert.equal(effective.length, 1);
  assert.equal(effective[0].ID, 'OPD-CUSTOM-1');
  assert.equal(effective[0].TimeType, 'in');

  // Overlapping OPD closure conflict check
  assert.equal(
    findConflictingOpdClosures(
      { ...customOverride, ID: 'OPD-CUSTOM-2', TimeType: 'both' },
      [customOverride]
    ).length,
    1
  );
  assert.equal(
    findConflictingOpdClosures(
      { ...customOverride, ID: 'OPD-CUSTOM-3', TimeType: 'out' },
      [customOverride]
    ).length,
    0
  );
});

test('Regular daily in-hours walk-in quotas apply to obs (10) and gyn (15) and stay hidden from absent list', () => {
  assert.equal(getRegularDailyDeptQuota('obs')?.defaultMaxQuota, 10);
  assert.equal(getRegularDailyDeptQuota('gyn')?.defaultMaxQuota, 15);
  assert.equal(getRegularDailyDeptQuota('surgery'), undefined);

  // Regular weekday Tue 2026-12-29 is active
  assert.equal(isRegularDeptWalkInActiveOnDate('obs', '2026-12-29', [], []), true);
  assert.equal(isRegularDeptWalkInActiveOnDate('gyn', '2026-12-29', [], []), true);

  // Weekend Sat 2026-12-26 is NOT active
  assert.equal(isRegularDeptWalkInActiveOnDate('obs', '2026-12-26', [], []), false);

  // Holiday is NOT active
  assert.equal(isRegularDeptWalkInActiveOnDate('gyn', '2026-12-29', [], [{ start: '2026-12-29' }]), false);

  // OPD closure day 2026-12-31 is NOT active
  assert.equal(isRegularDeptWalkInActiveOnDate('obs', '2026-12-31', [], []), false);

  // Explicit clinic closure blocks the standing quota
  const clinicClosedObs = makeRec({
    ID: 'OBS-CLOSE',
    DepartmentId: 'obs',
    DoctorName: '-',
    Reason: 'คลินิกปิดให้บริการ',
    DateStart: '2026-12-29',
    DateEnd: '2026-12-29',
    TimeType: 'in',
  });
  assert.equal(isRegularDeptWalkInActiveOnDate('obs', '2026-12-29', [clinicClosedObs], []), false);

  // Standing dept-level walk-in records for obs & gyn are hidden from absent doctor list
  const obsDeptWalkIn = makeRec({
    ID: 'OBS-W',
    DepartmentId: 'obs',
    DoctorName: '-',
    Reason: 'จำกัดเคส walk-in',
    WalkInQuota: 10,
    TimeType: 'in',
  });
  const gynDeptWalkIn = makeRec({
    ID: 'GYN-W',
    DepartmentId: 'gyn',
    DoctorName: '-',
    Reason: 'จำกัดเคส walk-in',
    WalkInQuota: 15,
    TimeType: 'in',
  });
  const obsDocWalkIn = makeRec({
    ID: 'OBS-DOC',
    DepartmentId: 'obs',
    DoctorName: 'พญ.สมหญิง',
    Reason: 'จำกัดเคส walk-in',
    WalkInQuota: 5,
    TimeType: 'in',
  });
  const surgeryDeptWalkIn = makeRec({
    ID: 'SURG-W',
    DepartmentId: 'surgery',
    DoctorName: '-',
    Reason: 'จำกัดเคส walk-in',
    WalkInQuota: 8,
    TimeType: 'in',
  });

  assert.equal(shouldHideFromAbsentDoctorList(obsDeptWalkIn), true);
  assert.equal(shouldHideFromAbsentDoctorList(gynDeptWalkIn), true);
  assert.equal(shouldHideFromAbsentDoctorList(obsDocWalkIn), false); // specific doctor stays visible
  assert.equal(shouldHideFromAbsentDoctorList(surgeryDeptWalkIn), false); // non-standing dept stays visible
});

test('shouldShowQueueForShift prevents in-hours standing obs quota from leaking into after-hours', () => {
  const obsQueue = { Date: '2026-12-30', DepartmentId: 'obs', DoctorName: '-' };
  const afterHoursNonWalkIn = makeRec({
    ID: 'OBS-OUT-1',
    DepartmentId: 'obs',
    DoctorName: 'นพ.กฤตกาล เตลผล',
    Reason: 'อื่นๆโปรดระบุ',
    DateStart: '2026-12-30',
    DateEnd: '2026-12-30',
    TimeType: 'out',
  });
  const afterHoursNoWalkIn = makeRec({
    ID: 'OBS-OUT-2',
    DepartmentId: 'obs',
    DoctorName: 'พญ.กนิษฐา กิจสมบัติ',
    Reason: 'งดรับ walk-in',
    DateStart: '2026-12-30',
    DateEnd: '2026-12-30',
    TimeType: 'out',
  });
  const dayEvents = [afterHoursNonWalkIn, afterHoursNoWalkIn];

  // Dept-level standing queue must NOT match named doctors
  assert.equal(doesQueueMatchEvent(obsQueue, afterHoursNonWalkIn), false);
  assert.equal(doesQueueMatchEvent(obsQueue, afterHoursNoWalkIn), false);

  // Must NOT appear in 'out' or 'out_weekend'
  assert.equal(shouldShowQueueForShift(obsQueue, 'out', dayEvents, []), false);
  assert.equal(shouldShowQueueForShift(obsQueue, 'out_weekend', dayEvents, []), false);

  // Still appears in 'in' and 'all' on a working weekday
  assert.equal(shouldShowQueueForShift(obsQueue, 'in', dayEvents, []), true);
  assert.equal(shouldShowQueueForShift(obsQueue, 'all', dayEvents, []), true);

  // Hidden even in 'all' on a weekend / OPD closure date (2026-12-31)
  const obsQueueOpdClosed = { Date: '2026-12-31', DepartmentId: 'obs', DoctorName: '-' };
  assert.equal(shouldShowQueueForShift(obsQueueOpdClosed, 'all', [], []), false);

  // Explicit after-hours dept-level walk-in quota SHOULD appear in 'out'
  const explicitAfterHoursDeptWalkIn = makeRec({
    ID: 'OBS-OUT-WALKIN',
    DepartmentId: 'obs',
    DoctorName: '-',
    Reason: 'จำกัดเคส walk-in',
    WalkInQuota: 5,
    DateStart: '2026-12-30',
    DateEnd: '2026-12-30',
    TimeType: 'out',
  });
  assert.equal(
    shouldShowQueueForShift(obsQueue, 'out', [...dayEvents, explicitAfterHoursDeptWalkIn], []),
    true
  );
});

test('canManageOpdClosure allows only user codes 4217 and 4000', () => {
  assert.equal(canManageOpdClosure('4217'), true);
  assert.equal(canManageOpdClosure('4000'), true);
  assert.equal(canManageOpdClosure(' 4217 '), true);
  assert.equal(canManageOpdClosure('4265'), false);
  assert.equal(canManageOpdClosure('4118'), false);
  assert.equal(canManageOpdClosure(''), false);
  assert.equal(canManageOpdClosure(undefined), false);
});

