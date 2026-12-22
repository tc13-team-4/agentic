"use client";

import { useState } from "react";
import Link from "next/link";
import { DoxaShell } from "@/components/layout/DoxaShell";

type NotificationCategory = "all" | "action" | "decisions" | "interviews";

interface NotificationItem {
  id: string;
  title: string;
  meta: string;
  group: "Today" | "Earlier";
  category: Exclude<NotificationCategory, "all">;
  unread: boolean;
  actionLabel: string;
  href: string;
}

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "n1",
    title: "Final decision needed: Candidate A",
    meta: "Manager and evaluator disagree on 2 criteria · 10:24",
    group: "Today",
    category: "decisions",
    unread: true,
    actionLabel: "Open",
    href: "/decision/compare",
  },
  {
    id: "n2",
    title: "Evaluation form submitted",
    meta: "Evaluator 1 · Candidate A · 09:02",
    group: "Today",
    category: "action",
    unread: true,
    actionLabel: "View",
    href: "/evaluator/sheet",
  },
  {
    id: "n3",
    title: "Interview confirmed",
    meta: "Candidate B confirmed Wed 14:00 · yesterday",
    group: "Earlier",
    category: "interviews",
    unread: false,
    actionLabel: "View",
    href: "/candidate/interview",
  },
];

const FILTERS: Array<{ id: NotificationCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "action", label: "Needs action" },
  { id: "decisions", label: "Decisions" },
  { id: "interviews", label: "Interviews" },
];

export default function NotificationsPage() {
  const [filter, setFilter] = useState<NotificationCategory>("all");
  const [items, setItems] = useState<NotificationItem[]>(INITIAL_NOTIFICATIONS);

  const filtered = items.filter(
    (item) => filter === "all" || item.category === filter
  );
  const todayItems = filtered.filter((i) => i.group === "Today");
  const earlierItems = filtered.filter((i) => i.group === "Earlier");

  function markAllRead() {
    setItems((prev) => prev.map((item) => ({ ...item, unread: false })));
  }

  return (
    <DoxaShell>
      <div className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[20px] font-bold text-[#7A1F3D]">Notifications</h1>
          <button
            type="button"
            onClick={markAllRead}
            className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
          >
            Mark all as read
          </button>
        </div>

        <div className="flex flex-wrap gap-[8px]">
          {FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`cursor-pointer rounded-[10px] px-[14px] py-[10px] text-[13px] font-bold transition ${
                  active
                    ? "border-2 border-[#7A1F3D] bg-[#F1E4E7] text-[#7A1F3D]"
                    : "border border-[#BB8E9B] bg-[#FDFDFD] text-[#002150] hover:bg-[#F1E4E7]/50"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {(["Today", "Earlier"] as const).map((groupName) => {
          const groupList = groupName === "Today" ? todayItems : earlierItems;
          if (groupList.length === 0) return null;
          return (
            <section key={groupName} className="flex flex-col gap-[8px]">
              <h2 className="text-[12px] font-bold text-[#7A1F3D]">
                {groupName}
              </h2>
              {groupList.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-center gap-[12px] rounded-[14px] bg-[#FDFDFD] p-[12px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.08)] ${
                    item.unread
                      ? "border-2 border-[#7A1F3D]/40"
                      : "border border-[#F1E4E7]"
                  }`}
                >
                  <div
                    className={`size-[24px] shrink-0 rounded-full ${
                      item.unread ? "bg-[#7A1F3D]" : "bg-[#BB8E9B]"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-[13px] text-[#002150] ${
                        item.unread ? "font-bold" : "font-normal"
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="text-[12px] text-[#7A1F3D]">{item.meta}</p>
                  </div>
                  <Link
                    href={item.href}
                    className="shrink-0 rounded-[10px] bg-[#7A1F3D] px-[14px] py-[10px] text-[13px] font-bold text-[#FDFDFD] hover:bg-[#641831]"
                  >
                    {item.actionLabel}
                  </Link>
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </DoxaShell>
  );
}
