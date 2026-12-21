"use client";
import { Wordmark } from "@doxa/ui";
import { PanelLeft, Menu, X } from "lucide-react";
import { useState, useRef } from "react";

export default function Sidebar({ children }: { children: React.ReactNode }) {
  const [compact, setCompact] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  return (
    <>
      <aside className={"sidebar" + (compact ? " compact" : "")}>
        <div>
          <Wordmark />
          <button
            aria-label="Toggle sidebar"
            aria-expanded={!compact}
            onClick={() => setCompact(!compact)}
          >
            <PanelLeft size={18} />
          </button>
        </div>
        {children}
      </aside>
      <header className="mobile">
        <button
          aria-label="Open navigation"
          onClick={() => drawer.current?.showModal()}
        >
          <Menu size={20} />
        </button>
        <Wordmark />
      </header>
      <dialog className="nav-drawer" ref={drawer}>
        <div>
          <Wordmark />
          <button
            aria-label="Close navigation"
            onClick={() => drawer.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </dialog>
    </>
  );
}
