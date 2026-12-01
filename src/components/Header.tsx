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
  Share2,
  Building2,
  Cloud,
} from 'lucide-react';
import { User } from 'firebase/auth';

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
  onShareLink,
}) => {
  const isAdmin = authPin === '4217';

  const navItems = [
    { id: 'calendar', label: 'ปฏิทินหลัก', icon: Calendar },
    { id: 'list', label: 'รายการทั้งหมด', icon: List },
    { id: 'dashboard', label: 'แดชบอร์ด', icon: BarChart2 },
    { id: 'walkin-counter', label: 'นับ walk-in', icon: ClipboardList },
  ];

  return (
    <header className="bg-white border-b border-slate-200/80 px-3 sm:px-5 py-2.5 flex flex-col lg:flex-row justify-between items-stretch lg:items-center z-20 shrink-0 gap-2 lg:gap-4">
      {/* Row 1 (Mobile/Tablet) & Left Zone (Desktop): Brand + Primary CTA */}
      <div className="flex items-center justify-between gap-3">
        <div
          onClick={() => onSelectView('calendar')}
          className="flex items-center gap-3 cursor-pointer select-none min-w-0"
        >
          <div className="w-10 h-10 rounded-full bg-[#e6f4f1] border border-[#b7dfd7] flex items-center justify-center shrink-0 text-[#0d5c54]">
            <Stethoscope className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-bold text-base sm:text-lg leading-tight text-slate-900 tracking-tight truncate">
              ลงทะเบียนแพทย์งดออกตรวจ
            </h1>
            <p className="text-[11px] text-slate-500 font-normal truncate">
              Doctor Absence &amp; Walk-in Queue System
            </p>
          </div>
        </div>

        {/* Mobile/Tablet Quick Actions */}
        <div className="flex lg:hidden items-center gap-1.5 shrink-0">
          {authName ? (
            <button
              onClick={onPinLogout}
              className="min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              title={`เข้าสู่ระบบ: ${authName} (คลิกเพื่อเปลี่ยน)`}
            >
              <Building2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="max-w-[90px] truncate">{authName}</span>
            </button>
          ) : (
            <button
              onClick={onOpenPinLogin}
              className="min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs bg-slate-50 text-slate-700 border border-slate-200 font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              title="เข้าสู่ระบบด้วยรหัส PIN"
            >
              <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>เข้าสู่ระบบ</span>
            </button>
          )}

          <button
            onClick={onOpenAddModal}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#0d5c54] hover:bg-[#094740] text-white text-xs font-semibold flex items-center gap-1 shadow-2xs whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.98] transition-transform"
          >
            <Plus className="w-4 h-4" />
            <span>เพิ่มการงด</span>
          </button>
        </div>
      </div>

      {/* Row 2 (Mobile/Tablet) & Right Zone (Desktop): Nav Links + Auth + Sync */}
      <div className="flex items-center justify-between lg:justify-end gap-2 lg:gap-4 overflow-x-auto scrollbar-none pb-0.5 lg:pb-0">
        {/* Desktop Primary CTA */}
        <button
          onClick={onOpenAddModal}
          className="hidden lg:inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs xl:text-sm text-white bg-[#0d5c54] hover:bg-[#094740] font-semibold shadow-2xs whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.98] transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>เพิ่มการงด</span>
        </button>

        {/* Navigation Links */}
        <nav className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectView(item.id)}
                className={`min-h-[38px] lg:min-h-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs sm:text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[#e6f4f1] text-[#0d5c54] font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-[#0d5c54]' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}

          {isAdmin && (
            <button
              onClick={() => onSelectView('admin-settings')}
              className={`min-h-[38px] lg:min-h-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs sm:text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                currentView === 'admin-settings'
                  ? 'bg-amber-50 text-amber-800 font-bold border border-amber-200'
                  : 'text-amber-700 hover:bg-amber-50 font-medium'
              }`}
            >
              <Settings className="w-4 h-4 text-amber-600" />
              <span>ตั้งค่าแอดมิน</span>
            </button>
          )}
        </nav>

        {/* Desktop Auth & Cloud Controls */}
        <div className="flex items-center gap-1.5 shrink-0 pl-1 border-l border-slate-200">
          <div className="hidden lg:block">
            {authName ? (
              <button
                onClick={onPinLogout}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200 font-semibold whitespace-nowrap cursor-pointer transition-colors"
                title={`เข้าสู่ระบบแล้ว: ${authName} — คลิกเพื่อเปลี่ยนแผนก`}
              >
                <Building2 className="w-3.5 h-3.5 text-[#0d5c54] shrink-0" />
                <span className="max-w-[120px] truncate">{authName}</span>
              </button>
            ) : (
              <button
                onClick={onOpenPinLogin}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 whitespace-nowrap font-semibold cursor-pointer transition-colors"
                title="เข้าสู่ระบบด้วยรหัส PIN ประจำแผนก"
              >
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                <span>เข้าสู่ระบบ PIN</span>
              </button>
            )}
          </div>

          {onShareLink && (
            <button
              onClick={onShareLink}
              className="min-h-[38px] lg:min-h-0 flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="คัดลอกลิงก์สำหรับเปิดซิงค์บนเครื่องอื่น"
            >
              <Share2 className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden xl:inline">แชร์ลิงก์</span>
            </button>
          )}

          {hasGASConfigured || googleUser ? (
            <div className="flex items-center gap-1">
              <button
                onClick={onSyncWorkspace}
                disabled={isSyncing}
                className="min-h-[38px] lg:min-h-0 flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs bg-[#e6f4f1] text-[#0d5c54] border border-[#b7dfd7] font-semibold hover:bg-[#d6ede8] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                title="ซิงค์ข้อมูลกับ Google Sheets & Google Calendar"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span className="hidden xl:inline">ซิงค์ Sheets</span>
              </button>
              <button
                onClick={onOpenGoogleModal}
                className="min-h-[38px] lg:min-h-0 flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                title="ตั้งค่าคลาวด์ & Google Sheets"
              >
                <Cloud className="w-3.5 h-3.5 text-[#0d5c54]" />
                <span className="hidden xl:inline">คลาวด์</span>
              </button>
            </div>
          ) : (
            <button
              onClick={onOpenGoogleModal}
              className="min-h-[38px] lg:min-h-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              title="เชื่อมต่อคลาวด์ & Google Sheets"
            >
              <Cloud className="w-3.5 h-3.5 text-[#0d5c54]" />
              <span className="hidden xl:inline">คลาวด์ / Sheets</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
