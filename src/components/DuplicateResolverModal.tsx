import React, { useMemo } from 'react';
import { X, AlertTriangle, CheckCircle2, Trash2, Edit3, GitMerge } from 'lucide-react';
import { AbsenceRecord, Department } from '../types';
import {
  DuplicateAbsenceGroup,
  normalizeTimeType,
} from '../utils/absence-logic';

interface DuplicateResolverModalProps {
  isOpen: boolean;
  onClose: () => void;
  groups: DuplicateAbsenceGroup[];
  deptMap: Map<string, Department>;
  onResolveGroup: (group: DuplicateAbsenceGroup) => void;
  onResolveAll: (groups: DuplicateAbsenceGroup[]) => void;
  onEditRecord?: (record: AbsenceRecord) => void;
}

const getShiftLabel = (evt: Partial<AbsenceRecord>): string => {
  const shift = normalizeTimeType(evt);
  if (shift === 'out') return 'นอกเวลา';
  if (shift === 'out_weekend') return 'นอกเวลา-เสาร์อาทิตย์';
  if (shift === 'both') return 'ใน/นอกเวลา';
  return 'ในเวลา';
};

const formatDateSpan = (start: string, end?: string): string => {
  const stop = end && end >= start ? end : start;
  return start === stop ? start : `${start} ถึง ${stop}`;
};

export const DuplicateResolverModal: React.FC<DuplicateResolverModalProps> = ({
  isOpen,
  onClose,
  groups,
  deptMap,
  onResolveGroup,
  onResolveAll,
  onEditRecord,
}) => {
  const totalDuplicatesToRemove = useMemo(
    () => groups.reduce((sum, g) => sum + g.removedIds.length, 0),
    [groups]
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl overflow-hidden my-6 border border-slate-200 flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="bg-amber-600 px-5 py-3.5 flex items-center justify-between text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 text-amber-100 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-bold text-base truncate">
                ตรวจสอบและรวมรายชื่อแพทย์ที่ซ้ำกัน
              </h3>
              <p className="text-[11px] text-amber-100 truncate">
                ระบบจะเก็บรายการที่ข้อมูลครบถ้วนที่สุด (เช่น มีความเฉพาะทางหรือหมายเหตุ) และรวมข้อมูลจากรายการซ้ำให้อัตโนมัติ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-white/20 rounded-lg text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1 bg-slate-50/70">
          {groups.length === 0 ? (
            <div className="bg-white border border-emerald-200 rounded-xl p-8 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
              <p className="text-sm font-bold text-emerald-800">ไม่พบรายชื่อแพทย์ซ้ำในระบบแล้ว</p>
              <p className="text-xs text-slate-500 mt-1">ข้อมูลทั้งหมดสะอาดและไม่ซ้ำซ้อนในวันและเวลาเดียวกัน</p>
            </div>
          ) : (
            groups.map((group) => {
              const dpt = deptMap.get(group.departmentId) || {
                id: group.departmentId,
                name: group.departmentId,
                color: '#64748b',
                bg: '#f1f5f9',
                text: '#334155',
              };
              const keeperId = group.mergedRecord.ID;
              const keeperSpec =
                group.mergedRecord.Specialty && group.mergedRecord.Specialty !== 'ทั่วไป'
                  ? group.mergedRecord.Specialty
                  : '';

              return (
                <div
                  key={group.key}
                  className="bg-white rounded-xl border border-amber-200 shadow-2xs overflow-hidden"
                  style={{ borderLeftWidth: '4px', borderLeftColor: dpt.color }}
                >
                  <div className="px-3.5 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-amber-50/50">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <span
                        className="text-[11px] font-bold px-2 py-0.5 rounded border"
                        style={{
                          backgroundColor: dpt.bg,
                          color: dpt.text,
                          borderColor: `${dpt.color}40`,
                        }}
                      >
                        แผนก{dpt.name}
                      </span>
                      <span className="text-[15px] font-normal text-slate-900">
                        {group.doctorName}
                      </span>
                      {keeperSpec && (
                        <span
                          className="text-[11px] font-medium px-1.5 py-0 rounded border"
                          style={{
                            backgroundColor: dpt.bg,
                            color: dpt.text,
                            borderColor: `${dpt.color}30`,
                          }}
                        >
                          {keeperSpec}
                        </span>
                      )}
                      <span className="text-xs text-slate-500 tabular-nums">
                        · {formatDateSpan(group.dateStart, group.dateEnd)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onResolveGroup(group)}
                      className="px-3 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                    >
                      <GitMerge className="w-3.5 h-3.5" />
                      <span>รวมรายการนี้</span>
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {group.records.map((rec) => {
                      const isKeeper = rec.ID === keeperId;
                      const spec = rec.Specialty && rec.Specialty !== 'ทั่วไป' ? rec.Specialty : '';
                      return (
                        <div
                          key={rec.ID}
                          className={`px-3.5 py-2 flex items-start justify-between gap-3 text-xs ${
                            isKeeper ? 'bg-emerald-50/40' : 'bg-rose-50/30'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {isKeeper ? (
                                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  <CheckCircle2 className="w-3 h-3" /> เก็บไว้เป็นหลัก
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200">
                                  <Trash2 className="w-3 h-3" /> ลบออก (ซ้ำ)
                                </span>
                              )}
                              <span className="text-[14px] font-normal text-slate-900">
                                {rec.DoctorName}
                              </span>
                              {spec && (
                                <span className="text-[11px] font-medium px-1.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                  {spec}
                                </span>
                              )}
                              <span className="text-[11px] text-slate-600 bg-white border border-slate-200 px-1.5 rounded">
                                {getShiftLabel(rec)}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                · {rec.Reason}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-2 gap-y-0.5">
                              <span>รหัส: {rec.ID}</span>
                              <span>วันที่: {formatDateSpan(rec.DateStart, rec.DateEnd)}</span>
                              {rec.Note && <span>หมายเหตุ: {rec.Note}</span>}
                              {Number(rec.WalkInQuota) > 0 && (
                                <span>โควตา: {rec.WalkInQuota} เคส</span>
                              )}
                            </div>
                          </div>

                          {onEditRecord && (
                            <button
                              type="button"
                              onClick={() => onEditRecord(rec)}
                              className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                              title="เปิดแก้ไขรายการนี้ด้วยตนเอง"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>แก้ไข</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-xs text-slate-600">
            {groups.length > 0 ? (
              <span>
                พบ <strong className="text-amber-700">{groups.length} กลุ่ม</strong> (รายการซ้ำที่จะถูกลบ{' '}
                <strong className="text-rose-700">{totalDuplicatesToRemove} รายการ</strong>)
              </span>
            ) : (
              <span>สถานะข้อมูล: ไม่มีรายการซ้ำ</span>
            )}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 rounded-lg text-xs font-bold text-slate-600 bg-white hover:bg-slate-50 cursor-pointer"
            >
              ปิด
            </button>
            {groups.length > 0 && (
              <button
                type="button"
                onClick={() => onResolveAll(groups)}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <GitMerge className="w-3.5 h-3.5" />
                <span>รวมและลบข้อมูลซ้ำทั้งหมด ({totalDuplicatesToRemove} รายการ)</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
