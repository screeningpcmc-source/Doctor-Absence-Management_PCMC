import React from 'react';
import {
  Calendar,
  List,
  BarChart2,
  ClipboardList,
  Settings,
  Plus,
  Lock,
  Stethoscope,
  RefreshCw,
  Building2,
  Cloud,
  Filter,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { Department } from '../types';

interface HeaderProps {
  currentView: string;
  onSelectView: (view: string) => void;
  authPin: string;
  authName: string;
  onOpenPinLogin: () => void;
  onPinLogout: () => void;
  onOpenAddModal: () => void;
  googleUser: User | null;
  onOpenGoogleModal: () => void;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  isSyncing: boolean;
  onSyncWorkspace: () => void;
  spreadsheetUrl?: string | null;
  hasGASConfigured?: boolean;
  onShareLink?: () => void;
  departments?: Department[];
  selectedDeptFilter?: string;
  onSelectDeptFilter?: (deptId: string) => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentView,
  onSelectView,
  authPin,
  authName,
  onOpenPinLogin,
  onPinLogout,
  onOpenAddModal,
  googleUser,
  onOpenGoogleModal,
  isSyncing,
  onSyncWorkspace,
  hasGASConfigured,
  departments,
  selectedDeptFilter = 'all',
  onSelectDeptFilter,
}) => {
  const isAdmin = authPin === '4217';

  const navItems = [
    { id: 'calendar', label: 'ปฏิทินหลัก', icon: Calendar },
    { id: 'list', label: 'รายการทั้งหมด', icon: List },
    { id: 'dashboard', label: 'แดชบอร์ด', icon: BarChart2 },
    { id: 'walkin-counter', label: 'นับ walk-in', icon: ClipboardList },
  ];

  return (
    <header className="bg-white border-b border-slate-200/90 px-3 sm:px-5 py-2 flex flex-col lg:flex-row justify-between items-stretch lg:items-center z-20 shrink-0 gap-2 lg:gap-4">
      {/* Left Zone: Brand + Mobile/Tablet Quick Actions */}
      <div className="flex items-center justify-between gap-3">
        <div
          onClick={() => onSelectView('calendar')}
          className="flex items-center gap-2.5 cursor-pointer select-none min-w-0"
        >
          <div className="w-9 h-9 rounded-full bg-[#e6f4f1] border border-[#b7dfd7] flex items-center justify-center shrink-0 text-[#0d5c54]">
            <Stethoscope className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="font-extrabold text-sm sm:text-base leading-tight text-slate-900 tracking-tight truncate">
              ลงทะเบียนแพทย์งดออกตรวจ
            </h1>
            <p className="text-[11px] text-slate-500 font-medium truncate">
              Doctor Absence &amp; Walk-in Queue System
            </p>
          </div>
        </div>

        {/* Mobile/Tablet Quick Actions */}
        <div className="flex lg:hidden items-center gap-1.5 shrink-0">
          {authName ? (
            <button
              type="button"
              onClick={onPinLogout}
              className="min-h-[38px] px-2.5 py-1 rounded-xl text-xs bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              title={`เข้าสู่ระบบ: ${authName} (คลิกเพื่อเปลี่ยน)`}
            >
              <Building2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="max-w-[85px] truncate">{authName}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenPinLogin}
              className="min-h-[38px] px-2.5 py-1 rounded-xl text-xs bg-slate-50 text-slate-700 border border-slate-200 font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              title="เข้าสู่ระบบด้วยรหัส PIN"
            >
              <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>เข้าสู่ระบบ</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAddModal}
            className="min-h-[38px] px-3 py-1 rounded-xl bg-[#0d5c54] hover:bg-[#094740] text-white text-xs font-semibold flex items-center gap-1 shadow-2xs whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.98] transition-transform"
          >
            <Plus className="w-4 h-4" />
            <span>เพิ่มการงด</span>
          </button>
        </div>
      </div>

      {/* Right Zone: Primary CTA + Nav Links + Auth + Dept Filter */}
      <div className="flex items-center justify-between lg:justify-end gap-2 lg:gap-3 overflow-x-auto scrollbar-none pb-0.5 lg:pb-0">
        {/* Desktop Primary CTA */}
        <button
          type="button"
          onClick={onOpenAddModal}
          className="hidden lg:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs text-white bg-[#0d5c54] hover:bg-[#094740] font-bold shadow-2xs whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.98] transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>เพิ่มการงด</span>
        </button>

        {/* Navigation Links */}
        <nav className="flex items-center gap-1 shrink-0">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`min-h-[36px] lg:min-h-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  isActive
                    ? 'border-[#0d5c54] bg-[#e6f4f1]/70 text-[#0d5c54] font-bold'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-[#0d5c54]' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}

          {isAdmin && (
            <button
              type="button"
              onClick={() => onSelectView('admin-settings')}
              className={`min-h-[36px] lg:min-h-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                currentView === 'admin-settings'
                  ? 'border-amber-600 bg-amber-50 text-amber-800 font-bold'
                  : 'border-transparent text-amber-700 hover:bg-amber-50 font-medium'
              }`}
            >
              <Settings className="w-3.5 h-3.5 text-amber-600" />
              <span>ตั้งค่าแอดมิน</span>
            </button>
          )}
        </nav>

        {/* Desktop Auth & Department Filter */}
        <div className="hidden lg:flex items-center gap-2 shrink-0 pl-2 border-l border-slate-200">
          {authName ? (
            <button
              type="button"
              onClick={onPinLogout}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200 font-semibold whitespace-nowrap cursor-pointer transition-colors"
              title={`เข้าสู่ระบบแล้ว: ${authName} — คลิกเพื่อเปลี่ยนแผนก`}
            >
              <Building2 className="w-3.5 h-3.5 text-[#0d5c54] shrink-0" />
              <span className="max-w-[115px] truncate">{authName}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenPinLogin}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 whitespace-nowrap font-semibold cursor-pointer transition-colors"
              title="เข้าสู่ระบบด้วยรหัส PIN ประจำแผนก"
            >
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              <span>เข้าสู่ระบบ PIN</span>
            </button>
          )}

          {currentView === 'calendar' && departments && onSelectDeptFilter ? (
            <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 shrink-0">
              <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-xs text-slate-500 font-medium whitespace-nowrap">แผนก:</span>
              <select
                value={selectedDeptFilter}
                onChange={(e) => onSelectDeptFilter(e.target.value)}
                className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer max-w-[135px] xl:max-w-[170px] truncate"
              >
                <option value="all">ทั้งหมด ทุกแผนก</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              {(hasGASConfigured || googleUser) && (
                <button
                  type="button"
                  onClick={onSyncWorkspace}
                  disabled={isSyncing}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs bg-[#e6f4f1] text-[#0d5c54] border border-[#b7dfd7] font-semibold hover:bg-[#d6ede8] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  title="ซิงค์ข้อมูลกับ Google Sheets & Google Calendar"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span className="hidden xl:inline">ซิงค์ Sheets</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenGoogleModal}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                title="ตั้งค่าคลาวด์ & Google Sheets"
              >
                <Cloud className="w-3.5 h-3.5 text-[#0d5c54]" />
                <span className="hidden xl:inline">คลาวด์</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
