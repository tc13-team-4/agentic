"use client";

import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { useDoxaDemo } from "@/lib/workspace/demo-store";

export default function AuditLogPage() {
  const { state } = useDoxaDemo();

  return (
    <DoxaShell>
      <div className="flex flex-col gap-[14px]">
        <div className="flex items-center justify-between">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">
            Audit log (append-only)
          </h1>
          <Link
            href="/hr/timeline"
            className="rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD]"
          >
            Open HR Decision Timeline
          </Link>
        </div>
        <div className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          {state.auditLog.map((entry) => (
            <div
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#F1E4E7] px-[12px] py-[10px]"
            >
              <div>
                <p className="text-[13px] font-bold text-[#002150]">
                  {entry.summary}
                </p>
                <p className="text-[12px] text-[#7A1F3D]">
                  {entry.actor} · {entry.date} · {entry.detail}
                </p>
              </div>
              <span className="rounded-[8px] bg-[#F1E4E7] px-2.5 py-1 text-[11px] font-bold text-[#7A1F3D]">
                {entry.version}
              </span>
            </div>
          ))}
        </div>
      </div>
    </DoxaShell>
  );
}
