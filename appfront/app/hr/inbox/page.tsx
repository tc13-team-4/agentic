"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";
import { useDoxaDemo } from "@/lib/workspace/demo-store";
import { doxaApi } from "@/lib/api/doxa-api";

type InboxType = "ALL" | "REQUEST" | "PROFILE" | "STRATEGY" | "FINAL DECISION";

const ITEMS: Array<{
  id: string;
  type: Exclude<InboxType, "ALL">;
  title: string;
  waiting: string;
  href: string;
}> = [
  {
    id: "hr-1",
    type: "REQUEST",
    title: "Account Managers ×3 · from Nassim",
    waiting: "Waiting 2 days",
    href: "/hr/requests/review",
  },
  {
    id: "hr-2",
    type: "PROFILE",
    title: "Backend Developer · from Inès",
    waiting: "Waiting 1 day",
    href: "/hr/strategy",
  },
  {
    id: "hr-3",
    type: "STRATEGY",
    title: "Data Analyst · from Inès",
    waiting: "Waiting 3 hours",
    href: "/hr/strategy",
  },
  {
    id: "hr-4",
    type: "FINAL DECISION",
    title: "Full-Stack Developer · Candidate A",
    waiting: "Manager approved · HR pending",
    href: "/decision/compare",
  },
];

const TABS: Array<{ id: InboxType; label: string }> = [
  { id: "ALL", label: "All" },
  { id: "REQUEST", label: "Requests" },
  { id: "PROFILE", label: "Profiles" },
  { id: "STRATEGY", label: "Strategies" },
  { id: "FINAL DECISION", label: "Final decisions" },
];

export default function HrInboxPage() {
  const { state } = useDoxaDemo();
  const [tab, setTab] = useState<InboxType>("ALL");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveItems, setLiveItems] = useState<typeof ITEMS>([]);

  const isLive = Boolean(state.session?.accessToken);

  useEffect(() => {
    const token = state.session?.accessToken;
    if (!token) return;
    let active = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const [requests, advancedApps] = await Promise.all([
          doxaApi.listManagerRequests(token),
          doxaApi.listAdvancedApplications(token).catch(() => []),
        ]);
        if (!active) return;
        const reqItems = requests
          .filter(
            (r) =>
              r.status === "pending" || r.status === "returned_for_clarification"
          )
          .map((r) => ({
            id: r.id,
            type: "REQUEST" as const,
            title: `${r.job_title} ×${r.number_of_positions}`,
            waiting: r.status.replace(/_/g, " "),
            href: `/hr/requests/review?id=${r.id}`,
          }));
        const appItems = advancedApps.map((a) => ({
          id: a.id,
          type: "FINAL DECISION" as const,
          title: `Application ${a.id.slice(0, 8)} · ${a.review_status}`,
          waiting: "Ready for final review",
          href: `/decision/compare?applicationId=${a.id}`,
        }));
        setLiveItems([...reqItems, ...appItems]);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load HR inbox."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [state.session?.accessToken]);

  const sourceItems = isLive ? liveItems : ITEMS;
  const visible = sourceItems.filter((i) => tab === "ALL" || i.type === tab);

  return (
    <DoxaShell defaultRole="hrd">
      <div className="flex flex-col gap-[14px]">
        <h1 className="text-[20px] font-bold text-[#7A1F3D]">
          HR · Approvals inbox
        </h1>

        <div className="flex flex-wrap gap-[8px]">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`cursor-pointer rounded-[10px] px-[14px] py-[9px] text-[13px] font-bold transition ${
                  active
                    ? "bg-[#7A1F3D] text-[#FDFDFD]"
                    : "border border-[#BB8E9B] bg-[#FDFDFD] text-[#002150] hover:bg-[#F1E4E7]/50"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-[8px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[14px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)]">
          {error && (
            <p className="text-[12px] font-semibold text-[#7A1F3D]">{error}</p>
          )}
          {isLive && loading ? (
            <p className="py-6 text-center text-[12px] text-[#BB8E9B]">
              Loading HR inbox...
            </p>
          ) : visible.length === 0 ? (
            <p className="py-6 text-center text-[12px] text-[#BB8E9B]">
              Nothing waiting in this category.
            </p>
          ) : (
            visible.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-[14px] rounded-[14px] border border-[#F1E4E7] bg-[#FDFDFD] p-[10px]"
              >
                <span className="rounded-[14px] border border-[#F1E4E7] bg-[#F1E4E7]/60 px-[8px] py-[3px] text-[11px] font-bold text-[#7A1F3D]">
                  {item.type}
                </span>
                <p className="min-w-[220px] flex-1 text-[13px] font-bold text-[#002150]">
                  {item.title}
                </p>
                <p className="w-[200px] text-[12px] text-[#7A1F3D]">
                  {item.waiting}
                </p>
                <Link
                  href={item.href}
                  className="rounded-[10px] bg-[#7A1F3D] px-[14px] py-[9px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
                >
                  Open
                </Link>
              </div>
            ))
          )}
        </div>
      </div>
    </DoxaShell>
  );
}
