'use client';

import React from 'react';
import Link from 'next/link';
import { ChevronDown, Search } from 'lucide-react';
import { User } from '@/lib/auth';

interface WorkstationHeaderProps {
  user: User | null;
  isAuthenticated: boolean;
  userDropdownOpen: boolean;
  setUserDropdownOpen: (open: boolean) => void;
  hasArea: boolean;
  offline: boolean;
  savedCount: number;
  alertCount: number;
  onSearch: () => void;
  onOpenSaved: () => void;
  onOpenMonitor: () => void;
  onSave: () => void;
  onShare: () => void;
  onLogout: () => void;
}

export function WorkstationHeader({
  user, isAuthenticated, userDropdownOpen, setUserDropdownOpen, hasArea, offline, savedCount, alertCount,
  onSearch, onOpenSaved, onOpenMonitor, onSave, onShare, onLogout,
}: WorkstationHeaderProps) {
  return (
    <header className="topbar">
      <Link href="/" prefetch={false} className="flex items-center gap-2.5 w-fit" title="Back to the GeoClass home page">
        {/* Same survey-ring mark as the landing and methods pages */}
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="flex-shrink-0">
          <circle cx="12" cy="12" r="10.25" stroke="#16201B" strokeWidth="1.5" />
          <circle cx="12" cy="12" r="6" stroke="#16201B" strokeWidth="1.5" strokeOpacity="0.7" />
          <circle cx="14.2" cy="10" r="2.4" fill="#1E5A43" />
        </svg>
        <span className="font-display text-[18px] font-medium tracking-[-0.02em] text-[#16201B]">GeoClass</span>
      </Link>

      <button type="button" className="topbar-search" onClick={onSearch} data-tour="search" aria-label="Search places, layers and tools">
        <Search aria-hidden="true" />
        <span>Search places, layers, tools</span>
        <kbd>⌘K</kbd>
      </button>

      <div className="topbar-actions">
        {offline && <span className="topbar-offline" role="status">Server offline</span>}
        <button type="button" className="topbar-link max-md:hidden" onClick={onOpenSaved}>Saved{savedCount > 0 && ` (${savedCount})`}</button>
        <button type="button" className="topbar-link" onClick={onOpenMonitor} data-alert={alertCount > 0 || undefined}>
          Watch{alertCount > 0 && <b aria-label={`${alertCount} new ${alertCount === 1 ? 'alert' : 'alerts'}`}>{alertCount}</b>}
        </button>
        <button type="button" className="topbar-link max-sm:hidden" onClick={onSave} disabled={!hasArea} title={hasArea ? undefined : 'Draw an area first'}>Save</button>
        <button type="button" className="gc-btn gc-btn-sm" onClick={onShare} disabled={!hasArea} title={hasArea ? undefined : 'Draw an area first'}>Share</button>
        {isAuthenticated && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setUserDropdownOpen(!userDropdownOpen)}
              className="flex items-center gap-2 pl-2 cursor-pointer select-none group"
            >
              <div className="w-7 h-7 rounded-full bg-[#2D4A34] text-[#B7E89F] border border-[#306840] flex items-center justify-center text-[11px] font-bold">
                {user?.fullName 
                  ? user.fullName.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase()
                  : 'OP'}
              </div>
              <span className="text-xs font-semibold text-[#16201B] hidden md:inline">
                {user?.fullName || 'Operator'}
              </span>
              <ChevronDown className={`w-3.5 h-3.5 text-[#5E6963] transition-transform ${userDropdownOpen ? 'rotate-180' : ''}`} />
            </button>

            {userDropdownOpen && (
              <div className="absolute right-0 mt-2 w-64 bg-[#FFFFFF] border border-[#D9DDD8] rounded-[6px] shadow-xl p-3 space-y-2 z-50 text-xs">
                <div className="border-b border-[#E1E5E0] pb-2">
                  <div className="font-semibold text-[#16201B]">
                    {user?.fullName || 'Operator'}
                  </div>
                  <div className="text-[11px] text-[#676E7D] truncate">
                    {user?.email || 'analyst@organization.org'}
                  </div>
                  <div className="inline-block mt-1.5 font-mono text-[11.5px] px-1.5 py-0.5 rounded bg-[#E6EFE9] text-[#2D4A34] font-medium">
                    {user?.role?.replace(/_/g, ' ') || 'Remote Sensing Analyst'}
                  </div>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[4px] text-xs font-medium text-[#A84E42] hover:bg-[#FCECE4] transition cursor-pointer"
                  >
                    <span>Sign out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
