"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  DOXA_ROLES,
  SHARED_NAV_LINKS,
  getRoleMeta,
  type DoxaRoleId,
} from "@/lib/workspace/roles";
import { useDoxaDemo } from "@/lib/workspace/demo-store";
import { DoxaLogo } from "@/components/brand/DoxaLogo";
import { CommandBarModal } from "./CommandBarModal";

interface DoxaShellProps {
  children: ReactNode;
  defaultRole?: DoxaRoleId;
  activeRole?: DoxaRoleId;
  onRoleChange?: (role: DoxaRoleId) => void;
}

export function DoxaShell({
  children,
  defaultRole = "hrd",
  activeRole,
  onRoleChange,
}: DoxaShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { state, clearApiSession, resetDemo } = useDoxaDemo();
  const [internalRole, setInternalRole] = useState<DoxaRoleId>(defaultRole);
  const [commandOpen, setCommandOpen] = useState(false);

  const role = activeRole ?? internalRole;
  const roleMeta = getRoleMeta(role);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setCommandOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleSelectRole(nextRole: DoxaRoleId) {
    if (onRoleChange) {
      onRoleChange(nextRole);
    } else {
      setInternalRole(nextRole);
      const nextMeta = getRoleMeta(nextRole);
      router.push(nextMeta.defaultRoute);
    }
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-[#FDFDFD] text-[#002150] lg:flex-row">
      {/* Sidebar */}
      <aside className="flex w-full shrink-0 flex-col justify-between gap-4 border-r border-[#F1E4E7] bg-[#FDFDFD] p-[16px] shadow-[0px_4px_16px_0px_rgba(0,33,80,0.06)] lg:w-[232px]">
        <div className="flex flex-col gap-[12px]">
          <nav aria-label="Shared navigation" className="flex flex-col gap-[4px]">
            {SHARED_NAV_LINKS.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-[10px] px-[12px] py-[7px] text-[13px] transition ${
                    isActive
                      ? "bg-[#F1E4E7] font-bold text-[#7A1F3D]"
                      : "font-medium text-[#002150] hover:bg-[#F1E4E7]/45"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-[#F1E4E7] pt-3">
            <p className="mb-1.5 px-[12px] text-[11px] font-bold uppercase tracking-wide text-[#BB8E9B]">
              {roleMeta.label}
            </p>
            <nav aria-label="Role navigation" className="flex flex-col gap-[4px]">
              {roleMeta.links.map((item) => {
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`rounded-[10px] px-[12px] py-[7px] text-[13px] transition ${
                      isActive
                        ? "bg-[#F1E4E7] font-bold text-[#7A1F3D]"
                        : "font-medium text-[#002150] hover:bg-[#F1E4E7]/45"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          {role !== "candidate" && (
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="mt-1 flex cursor-pointer items-center justify-between rounded-[10px] bg-[#7A1F3D] px-[12px] py-[9px] text-[12px] font-bold text-[#FDFDFD] transition hover:bg-[#641831]"
            >
              <span>⌘K Ask AI</span>
              <span className="rounded bg-[#FDFDFD]/20 px-1.5 py-0.5 text-[10px]">
                Cmd+K
              </span>
            </button>
          )}
        </div>

        <div className="flex flex-col gap-[10px]">
          <div className="rounded-[14px] border border-dashed border-[#BB8E9B] bg-[#FDFDFD] p-[10px] shadow-[0px_4px_12px_0px_rgba(0,33,80,0.06)]">
            <div className="flex items-center justify-between">
              <label
                htmlFor="role-switcher"
                className="text-[11px] font-semibold text-[#7A1F3D]"
              >
                {state.session ? "Live API" : "Demo mode"}
              </label>
              <span
                className={`h-2 w-2 rounded-full ${
                  state.session ? "bg-emerald-600" : "bg-[#BB8E9B]"
                }`}
              />
            </div>
            <select
              id="role-switcher"
              value={role}
              onChange={(e) => handleSelectRole(e.target.value as DoxaRoleId)}
              className="mt-1 w-full cursor-pointer bg-transparent text-[13px] font-bold text-[#002150] outline-none"
            >
              {DOXA_ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={resetDemo}
              className="mt-2 w-full cursor-pointer rounded-[8px] border border-[#F1E4E7] bg-[#F1E4E7]/50 py-1 text-[11px] font-bold text-[#7A1F3D] hover:bg-[#F1E4E7]"
            >
              Reset demo data
            </button>
          </div>

          <div className="flex items-center justify-between text-[12px] text-[#BB8E9B]">
            <span className="font-semibold text-[#7A1F3D]">
              {state.session ? state.session.name : roleMeta.actorName}
            </span>
            <Link
              href="/login"
              onClick={() => clearApiSession()}
              className="font-semibold text-[#7A1F3D] hover:underline"
            >
              Sign out
            </Link>
          </div>

          <Link href="/pipeline" className="block w-fit">
            <DoxaLogo size="sm" />
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto bg-[#FDFDFD] p-[24px]">
        {children}
      </main>

      <CommandBarModal
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        role={role}
      />
    </div>
  );
}
