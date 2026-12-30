import React, { useState, useEffect } from 'react';
import { X, Edit3, Stethoscope, Trash2, Lock, ShieldCheck } from 'lucide-react';
import { AbsenceRecord, Department, HolidayItem } from '../types';
import { normalizeTimeType, canManageOpdClosure } from '../utils/absence-logic';
import { getHolidayForDate } from '../services/holidaysService';

interface EventDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  event: AbsenceRecord | null;
  deptMap: Map<string, Department>;
  holidays?: HolidayItem[];
  onEdit: (event: AbsenceRecord) => void;
  onDelete?: (id: string) => void;
  authName?: string;
  authPin?: string;
  onRequirePin?: (action: () => void) => void;
}

export const EventDetailModal: React.FC<EventDetailModalProps> = ({
  isOpen,
  onClose,
  event,
  deptMap,
  holidays,
  onEdit,
  onDelete,
  authName,
  authPin,
  onRequirePin,
}) => {
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    setConfirmingDelete(false);
  }, [isOpen, event?.ID]);

  if (!isOpen || !event) return null;

  const isLoggedIn = Boolean(authPin && authName);

  const dpt = deptMap.get(event.DepartmentId) || {
    name: event.DepartmentId,
    color: '#64748b',
    bg: '#f1f5f9',
    text: '#334155',
  };

  const specText =
    event.Specialty && event.Specialty !== 'ทั่วไป' && event.Specialty !== '-'
      ? event.Specialty.trim()
      : '';
  const deptDisplayName = dpt.name;

  const isWalkIn = event.Reason === 'จำกัดเคส walk-in' || event.Reason === 'ระบบโควตา Walk-in';
  const isClinicClosed = event.Reason === 'คลินิกปิดให้บริการ';
  const isOpdClosed = event.Reason === 'OPD ปิดให้บริการ' || event.DepartmentId === 'all_opd';
  const canManageThisEvent = !isOpdClosed || canManageOpdClosure(authPin);

  const baseDoctorTitle = isOpdClosed
    ? 'OPD ปิดให้บริการ (ทุกแผนก)'
    : isClinicClosed
    ? 'คลินิกปิดให้บริการ'
    : isWalkIn && (!event.DoctorName || event.DoctorName === '-')
    ? 'ระบบโควตา Walk-in (ระดับแผนก)'
    : event.DoctorName || '-';
  const doctorTitle = !isOpdClosed && specText ? `${baseDoctorTitle} (${specText})` : baseDoctorTitle;

  const formatThaiDate = (dStr: string) => {
    if (!dStr) return '';
    const m = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const [y, mon, d] = dStr.split('-').map(Number);
    return `${d} ${m[mon - 1]} ${y + 543}`;
  };

  let dateDisplay = formatThaiDate(event.DateStart);
  if (event.DateStart !== event.DateEnd) {
    dateDisplay += ` ถึง ${formatThaiDate(event.DateEnd)}`;
  }

  const shift = normalizeTimeType(event);
  const shiftText =
    shift === 'out'
      ? 'นอกเวลาราชการ จ-ศ (16:00-20:00)'
      : shift === 'out_weekend'
      ? 'นอกเวลาราชการ ส.-อ. (08:00-12:00)'
      : shift === 'both'
      ? 'ทั้งในและนอกเวลาราชการ (08:00-20:00)'
      : 'ในเวลาราชการปกติ (08:00-16:00)';

  const isUnplanned = event.Reason === 'ลาป่วย' || event.Reason === 'เหตุสุดวิสัย';

  const handleDeleteClick = () => {
    if (!isLoggedIn) {
      if (onRequirePin) {
        onRequirePin(() => {
          setConfirmingDelete(true);
        });
      }
      return;
    }
    setConfirmingDelete(true);
  };

  const handleConfirmDelete = () => {
    if (onDelete) {
      onDelete(event.ID);
    }
    setConfirmingDelete(false);
    onClose();
  };

  const handleEditClick = () => {
    if (!isLoggedIn) {
      if (onRequirePin) {
        onRequirePin(() => {
          onClose();
          onEdit(event);
        });
      }
      return;
    }
    onClose();
    onEdit(event);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden my-6 border border-slate-200">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2 min-w-0">
            <Stethoscope className="w-5 h-5 text-teal-600 shrink-0" />
            <h3 className="font-normal text-lg text-slate-900 tracking-tight truncate max-w-[340px]">
              {doctorTitle}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content details */}
        <div className="p-5 space-y-3 text-sm divide-y divide-slate-100">
          <div className="flex items-center justify-between pb-2">
            <span className="font-bold text-slate-400 text-xs">🏥 แผนกตรวจ:</span>
            <span
              className="font-bold px-2.5 py-1 rounded text-xs"
              style={{ backgroundColor: dpt.bg, color: dpt.text }}
            >
              {deptDisplayName}
            </span>
          </div>

          <div className="flex items-center justify-between py-2">
            <span className="font-bold text-slate-400 text-xs">📅 วันที่งดตรวจ:</span>
            <span className="font-bold text-slate-800">{dateDisplay}</span>
          </div>

          {(() => {
            const matchedHoliday = holidays
              ? holidays.find((h) => h.start === event.DateStart) ||
                (event.DateEnd ? holidays.find((h) => h.start === event.DateEnd) : undefined)
              : getHolidayForDate(event.DateStart) ||
                (event.DateEnd ? getHolidayForDate(event.DateEnd) : undefined);
            if (!matchedHoliday) return null;
            return (
              <div className="flex items-center justify-between py-2 bg-rose-50 border border-rose-200 px-3 rounded-lg text-rose-800">
                <span className="font-bold text-xs flex items-center gap-1.5">
                  <span>{matchedHoliday.isCustom ? '🏥' : '🎌'}</span>
                  <span>{matchedHoliday.isCustom ? 'วันหยุดพิเศษโรงพยาบาล:' : 'วันหยุดนักขัตฤกษ์:'}</span>
                </span>
                <span className="font-bold text-xs text-rose-900">{matchedHoliday.title}</span>
              </div>
            );
          })()}

          <div className="flex items-center justify-between py-2">
            <span className="font-bold text-slate-400 text-xs">⏰ ช่วงเวลา:</span>
            <span className="font-semibold text-slate-700 text-xs">{shiftText}</span>
          </div>

          <div className="flex items-center justify-between py-2">
            <span className="font-bold text-slate-400 text-xs">📋 สาเหตุการงด:</span>
            <span
              className={`font-bold px-2 py-0.5 rounded text-xs ${
                isUnplanned ? 'bg-rose-50 text-rose-700' : 'bg-blue-50 text-blue-700'
              }`}
            >
              {event.Reason}
            </span>
          </div>

          {Boolean(event.WalkInQuota && Number(event.WalkInQuota) > 0) && (
            <div className="flex items-center justify-between py-2 bg-teal-50/70 border border-teal-100 px-3 rounded-lg">
              <div>
                <span className="font-bold text-teal-900 text-xs block">🔢 จำกัดโควตาคิว Walk-in:</span>
                <span className="text-[10px] text-teal-600 font-medium">สัมพันธ์กับแถบโควตาคิวแพทย์ด้านซ้าย</span>
              </div>
              <span className="font-black text-teal-800 text-base">{event.WalkInQuota} เคส/วัน</span>
            </div>
          )}

          <div className="flex items-center justify-between py-2">
            <span className="font-bold text-slate-400 text-xs">👥 คนไข้ได้รับผลกระทบ:</span>
            <span className="font-black text-rose-700 text-sm">{event.AffectedPatients || '0'} ราย</span>
          </div>

          <div className="flex items-center justify-between py-2">
            <span className="font-bold text-slate-400 text-xs">🔄 การจัดการคนไข้:</span>
            <span className="font-semibold text-slate-700 text-xs">{event.PatientManagement || '-'}</span>
          </div>

          <div className="flex items-center justify-between py-2">
            <span className="font-bold text-slate-400 text-xs">👨‍⚕️ แพทย์ตรวจแทน:</span>
            <span className="font-semibold text-slate-700 text-xs">{event.ReplacementDoc || 'ไม่มี'}</span>
          </div>

          <div className="flex items-center justify-between py-2">
            <span className="font-bold text-slate-400 text-xs">📢 สถานะแจ้งคนไข้:</span>
            <span className="font-semibold text-slate-700 text-xs">{event.NotificationStatus || '-'}</span>
          </div>

          {event.Note && (
            <div className="pt-2 text-xs">
              <div className="font-bold text-slate-400 mb-1">📝 หมายเหตุ:</div>
              <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100 text-slate-700 font-medium leading-relaxed">
                {event.Note}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-slate-50 px-5 py-3 border-t border-slate-100 flex flex-col gap-2.5">
          {confirmingDelete && onDelete && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="text-xs text-rose-900">
                <span className="font-extrabold block">ยืนยันยกเลิกรายการนี้หรือไม่?</span>
                <span className="text-[11px] text-rose-700 font-medium">
                  ข้อมูลการงดออกตรวจ (ฝั่งขวา) และโควตาคิวแพทย์ (ฝั่งซ้าย) จะถูกยกเลิกพร้อมกันทั้ง 2 ฝั่ง
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 justify-end">
                <button
                  onClick={() => setConfirmingDelete(false)}
                  className="px-3 py-1.5 bg-white border border-slate-200 text-slate-600 rounded-lg text-xs font-bold hover:bg-slate-100 cursor-pointer"
                >
                  ไม่ยกเลิก
                </button>
                <button
                  onClick={handleConfirmDelete}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer"
                >
                  ยืนยันยกเลิกทั้ง 2 ฝั่ง
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              {onDelete && !confirmingDelete && canManageThisEvent && (
                <button
                  onClick={handleDeleteClick}
                  className="px-3 py-1.5 text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
                  title={isLoggedIn ? 'ยกเลิกรายการนี้และโควตาที่สัมพันธ์กัน' : 'ต้องเข้าสู่ระบบ PIN ก่อนยกเลิกรายการ'}
                >
                  {isLoggedIn ? <Trash2 className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5 text-rose-500" />}
                  <span>ยกเลิกรายการ</span>
                </button>
              )}

              {!isLoggedIn ? (
                <span className="text-[10px] text-amber-700 font-bold bg-amber-50 border border-amber-200 px-2 py-0.5 rounded flex items-center gap-1">
                  <Lock className="w-3 h-3 text-amber-500" /> โหมดดูข้อมูล
                </span>
              ) : !canManageThisEvent ? (
                <span className="text-[10px] text-rose-700 font-bold bg-rose-50 border border-rose-200 px-2 py-0.5 rounded flex items-center gap-1">
                  <Lock className="w-3 h-3 text-rose-500" /> เฉพาะรหัส 4217 และ 4000
                </span>
              ) : (
                <span className="text-[10px] text-emerald-800 font-bold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-600" /> {authName}
                </span>
              )}
            </div>

            <div className="flex gap-2 ml-auto w-full sm:w-auto justify-end">
              <button
                onClick={onClose}
                className="px-4 py-1.5 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold hover:bg-slate-100 cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
              {canManageThisEvent && (
                <button
                  onClick={handleEditClick}
                  className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer transition-all active:scale-95"
                  title={isLoggedIn ? 'แก้ไขข้อมูลรายการนี้' : 'ต้องเข้าสู่ระบบ PIN ก่อนแก้ไขข้อมูล'}
                >
                  {isLoggedIn ? <Edit3 className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5 text-teal-200" />}
                  <span>แก้ไขข้อมูล</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
