"use client";
import "./command-palette.css";

import { Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { createPortal } from "react-dom";
import type { Loaded } from "./load";

type Load = () => Promise<Loaded>;

const never = () => () => {};
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);
const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export default function CommandPalette({ load }: { load: Load }) {
  // Each opening has its own number. A dialog reports its close slightly late, and
  // that must not dismiss a palette opened in the meantime.
  const [opening, setOpening] = useState(0);
  const openings = useRef(0);
  const [pending, startTransition] = useTransition();
  const navigated = useRef(false);
  const router = useRouter();
  const mac = useSyncExternalStore(never, isMac, () => false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // Control+K edits text on macOS, so only Command+K opens the palette there.
      const modifier = isMac()
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
      if (
        !modifier ||
        event.altKey ||
        event.shiftKey ||
        event.isComposing ||
        event.defaultPrevented ||
        event.key.toLowerCase() !== "k"
      )
        return;
      event.preventDefault();
      // An open modal, such as a confirmation, must be answered first.
      if (!event.repeat && !document.querySelector("dialog:modal"))
        setOpening(++openings.current);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (pending || !navigated.current) return;
    navigated.current = false;
    // The focused control may have left with the previous view.
    if (document.activeElement !== document.body) return;
    const heading = document.querySelector<HTMLElement>("main h1");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus();
  }, [pending]);

  return (
    <>
      <button
        type="button"
        className="command-trigger"
        aria-label="Find an action"
        aria-haspopup="dialog"
        aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
        aria-busy={pending}
        onClick={() => setOpening(++openings.current)}
      >
        <Search size={16} />
        <span>Find an action</span>
        <kbd>{mac ? "⌘ K" : "Ctrl K"}</kbd>
      </button>
      {opening > 0 &&
        createPortal(
          <Palette
            key={opening}
            load={load}
            onClose={() =>
              setOpening((current) => (current === opening ? 0 : current))
            }
            onSelect={(href) => {
              // Leaving an editor entirely must honor its beforeunload warning.
              // Record pages load fresh, so the server checks access again.
              if (
                href === "/workspace?view=inbox" ||
                /[?&](request|preparation)=/.test(href) ||
                new URL(location.href).searchParams.has("preparation")
              ) {
                window.location.assign(href);
                return;
              }
              navigated.current = true;
              startTransition(() => router.push(href));
            }}
          />,
          document.body,
        )}
    </>
  );
}

function Palette({
  load,
  onClose,
  onSelect,
}: {
  load: Load;
  onClose: () => void;
  onSelect: (href: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<Loaded>();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const refresh = useCallback(() => {
    let current = true;
    load()
      .catch(() => ({ error: "Actions could not be loaded. Try again." }))
      .then((loaded) => {
        if (current) setResult(loaded);
      });
    return () => {
      current = false;
    };
  }, [load]);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    return refresh();
  }, [refresh]);

  const words = fold(query).split(/\s+/);
  const matches =
    result && "commands" in result
      ? result.commands.filter(({ title, hint }) => {
          const text = fold(title + " " + hint);
          return words.every((word) => text.includes(word));
        })
      : [];
  const index = Math.min(active, matches.length - 1);
  const selected = matches[index];
  const error = result && "error" in result ? result.error : undefined;
  const partial =
    result && "recordsFailed" in result && result.recordsFailed
      ? ". Your records could not be loaded."
      : "";

  function choose(href: string) {
    // Closing first returns focus to where the palette was opened.
    dialog.current?.close();
    onSelect(href);
  }

  return (
    <dialog
      ref={dialog}
      className="command-palette"
      aria-label="Find an action"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="command-panel">
        <div className="command-search">
          <Search size={18} aria-hidden />
          <input
            autoFocus
            role="combobox"
            aria-label="Search actions"
            aria-autocomplete="list"
            aria-expanded={matches.length > 0}
            aria-controls="command-list"
            aria-activedescendant={selected && "command-" + selected.id}
            autoComplete="off"
            spellCheck={false}
            placeholder="Search actions"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") {
                event.preventDefault();
                if (selected && !event.repeat) choose(selected.href);
              }
              const move =
                event.key === "ArrowDown"
                  ? 1
                  : event.key === "ArrowUp"
                    ? -1
                    : 0;
              if (!move) return;
              event.preventDefault();
              if (!matches.length) return;
              const next = (index + move + matches.length) % matches.length;
              setActive(next);
              document
                .getElementById("command-" + matches[next].id)
                ?.scrollIntoView({ block: "nearest" });
            }}
          />
          <button
            type="button"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <ul id="command-list" role="listbox" aria-label="Actions">
          {matches.map(({ id, title, hint, href }, i) => (
            <li
              key={id}
              id={"command-" + id}
              role="option"
              aria-selected={i === index}
              onMouseMove={() => setActive(i)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(href)}
            >
              <strong>{title}</strong>
              <span>{hint}</span>
            </li>
          ))}
        </ul>
        {error ? (
          <div className="command-status">
            <p role="alert">{error}</p>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                dialog.current?.querySelector("input")?.focus();
                setResult(undefined);
                refresh();
              }}
            >
              Try again
            </button>
          </div>
        ) : (
          <p
            role="status"
            className={matches.length ? "command-count" : "command-status"}
          >
            {!result
              ? "Loading actions…"
              : (matches.length
                  ? `${matches.length} ${matches.length === 1 ? "action" : "actions"}`
                  : query.trim()
                    ? `No actions match “${query.trim()}”.`
                    : "No actions available.") + partial}
          </p>
        )}
      </div>
    </dialog>
  );
}
