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
