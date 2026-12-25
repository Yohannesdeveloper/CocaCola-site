'use client';

import React from 'react';

export interface LoadingScreenProps {
  progress: number;
  visible: boolean;
  brandName?: string;
  brandTagline?: string;
}

export default function LoadingScreen({
  progress,
  visible,
  brandName = 'Coca-Cola',
  brandTagline = 'Signature Series',
}: LoadingScreenProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      aria-hidden={!visible}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0c0d10] px-6 text-[#f5f5f7] transition-all duration-700 ease-out ${
        visible
          ? 'pointer-events-auto opacity-100'
          : 'pointer-events-none opacity-0'
      }`}
    >
      {/* Subtle radial ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-72 w-72 rounded-full opacity-20 blur-3xl"
        style={{ backgroundColor: 'var(--coca-red)' }}
      />

      <div className="relative flex w-full max-w-xs flex-col items-center gap-6 text-center sm:max-w-sm">
        <div className="flex flex-col items-center gap-2">
          <div className="flex items-center gap-2.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{
                backgroundColor: 'var(--coca-red)',
                boxShadow: 'var(--coca-red-glow)',
              }}
            />
            <span className="font-display text-3xl font-bold tracking-normal text-white sm:text-4xl">
              {brandName}
              <sup className="ml-0.5 font-sans text-xs font-bold text-[#f40009]">®</sup>
            </span>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.3em] text-white/60">
            {brandTagline}
          </span>
        </div>

        {/* Razor-thin progress bar */}
        <div className="w-full space-y-2.5">
          <div className="h-[2px] w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full transition-[width] duration-150 ease-out"
              style={{
                width: `${clamped}%`,
                backgroundColor: 'var(--coca-red)',
                boxShadow: 'var(--coca-red-glow)',
              }}
            />
          </div>

          <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.2em] text-white/55">
            <span>{clamped >= 100 ? 'Ready' : 'Buffering experience'}</span>
            <span className="tabular-nums text-white/85">{clamped}%</span>
          </div>
        </div>
      </div>
    </div>
  );
}
