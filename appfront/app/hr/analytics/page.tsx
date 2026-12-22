"use client";

import { DoxaShell } from "@/components/layout/DoxaShell";

const FUNNEL = [
  { stage: "Applications received", count: 400, pct: 100 },
  { stage: "Pre-screened & shortlisted", count: 48, pct: 12 },
  { stage: "Evaluated in interviews", count: 18, pct: 4.5 },
  { stage: "Final joint approval", count: 3, pct: 0.75 },
];

const OPEN_VACANCIES = [
  { role: "Account Manager", location: "Oran", open: 2, filled: 0, avgDays: 14 },
  { role: "Account Manager", location: "Tlemcen", open: 1, filled: 0, avgDays: 14 },
  { role: "Full-Stack Developer", location: "Oran", open: 1, filled: 1, avgDays: 29 },
  { role: "Data Analyst", location: "Algiers", open: 1, filled: 0, avgDays: 21 },
];

export default function HrAnalyticsPage() {
  return (
    <DoxaShell defaultRole="hrd">
      <div className="flex flex-col gap-[14px]">
        <h1 className="text-[20px] font-bold text-[#7A1F3D]">
          HR · Recruitment analytics
        </h1>

        <div className="grid gap-[10px] sm:grid-cols-3">
          {[
            { value: "5", label: "Open vacancies (Oran, Tlemcen, Algiers)" },
            { value: "21 days", label: "Median time in Stage 5–9" },
            { value: "400", label: "Authorized CVs in active campaigns" },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]"
            >
              <p className="text-[22px] font-bold text-[#7A1F3D]">{kpi.value}</p>
              <p className="text-[12px] text-[#002150]">{kpi.label}</p>
            </div>
          ))}
        </div>

        <div className="grid gap-[14px] lg:grid-cols-2">
          <section className="flex flex-col gap-[10px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="text-[15px] font-bold text-[#002150]">
              Conversion funnel
            </h2>
            {FUNNEL.map((row) => (
              <div key={row.stage} className="flex flex-col gap-1">
                <div className="flex justify-between text-[12px]">
                  <span className="font-bold text-[#002150]">{row.stage}</span>
                  <span className="font-bold text-[#7A1F3D]">
                    {row.count} ({row.pct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F1E4E7]">
                  <div
                    className="h-full rounded-full bg-[#7A1F3D]"
                    style={{ width: `${Math.max(row.pct, 4)}%` }}
                  />
                </div>
              </div>
            ))}
          </section>

          <section className="rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
            <h2 className="mb-3 text-[15px] font-bold text-[#002150]">
              Vacancies by location
            </h2>
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#F1E4E7] font-bold text-[#7A1F3D]">
                  <th className="py-2">Role</th>
                  <th className="py-2">Location</th>
                  <th className="py-2">Open</th>
                  <th className="py-2">Filled</th>
                  <th className="py-2">Avg age</th>
                </tr>
              </thead>
              <tbody>
                {OPEN_VACANCIES.map((v) => (
                  <tr
                    key={`${v.role}-${v.location}`}
                    className="border-b border-[#F1E4E7]/60 last:border-b-0"
                  >
                    <td className="py-2.5 font-bold text-[#002150]">{v.role}</td>
                    <td className="py-2.5 text-[#002150]">{v.location}</td>
                    <td className="py-2.5 font-bold text-[#7A1F3D]">{v.open}</td>
                    <td className="py-2.5 text-[#002150]">{v.filled}</td>
                    <td className="py-2.5 text-[#BB8E9B]">{v.avgDays}d</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </div>
    </DoxaShell>
  );
}
