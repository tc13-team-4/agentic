"use client";
import "../staffing/staffing.css";
import "./assistant.css";

import { ArrowUp, Bot, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { askAssistant } from "./ask";
import { renderers } from "./blocks";
import { useChat, type Turn } from "./provider";

/** Typed text, reply messages and outcomes. Choices, links and blocks stay here. */
function message({ role, content, settled }: Turn) {
  const results = Object.values(settled ?? {}).join(" ");
  return {
    role,
    content: results ? `${content.slice(0, 1400)} ${results}` : content,
  };
}

export function AssistantButton() {
  const { open, setOpen } = useChat();
  return (
    <button
      type="button"
      className="assistant-trigger"
      aria-label="Assistant"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
    >
      <Bot size={17} />
      <span>Assistant</span>
    </button>
  );
}

export function AssistantPanel({
  owner,
  hint,
}: {
  /** Ties the conversation to one account, so another never sees it. */
  owner: string;
  hint: string;
}) {
  const { open, setOpen, conversation, setConversation } = useChat();
  const panel = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const generation = useRef(0);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const turns = conversation.owner === owner ? conversation.turns : [];

  useEffect(() => {
    const dialog = panel.current!;
    if (!open) {
      dialog.close();
      return;
    }
    const media = window.matchMedia("(max-width: 1050px)");
    function show() {
      dialog.close();
      if (media.matches) dialog.showModal();
      else dialog.show();
      input.current?.focus({ preventScroll: true });
    }
    show();
    media.addEventListener("change", show);
    return () => media.removeEventListener("change", show);
  }, [open]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns.length, open, loading, error]);

  function update(change: (turns: Turn[]) => Turn[]) {
    setConversation((current) => ({
      owner,
      turns: change(current.owner === owner ? current.turns : []),
    }));
  }
  async function send(turn: Turn, choice?: string) {
    if (loading) return;
    const id = ++generation.current;
    const history = [...turns, turn];
    update(() => history);
    setLoading(true);
    setError("");
    const result = await askAssistant({
      messages: history.slice(-12).map(message),
      choice,
    }).catch(() => ({ error: "The assistant is unavailable. Try again." }));
    if (id !== generation.current) return;
    setLoading(false);
    if ("error" in result) {
      // Give the message back so the user can send it again.
      update((turns) => turns.filter((item) => item !== turn));
      if (!choice) setText((text) => text || turn.content);
      return setError(result.error);
    }
    const { reply } = result;
    update((turns) => [
      ...turns,
      { role: "assistant", content: reply.message, reply },
    ]);
  }
  function submit() {
    const content = text.trim();
    if (!content || loading) return;
    setText("");
    void send({ role: "user", content });
  }
  function choose(value: string, label: string) {
    const content = "Selected option " + value;
    void send({ role: "user", content, label }, value);
    input.current?.focus();
  }

  return (
    <dialog
      ref={panel}
      className="assistant"
      aria-label="Workspace assistant"
      onCancel={(event) => {
        event.preventDefault();
        setOpen(false);
      }}
    >
      <div className="assistant-panel">
        <div className="assistant-head">
          <Bot size={18} color="var(--accent)" />
          <strong>Workspace assistant</strong>
          {turns.length > 0 && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                generation.current++;
                setLoading(false);
                setError("");
                update(() => []);
                input.current?.focus();
              }}
            >
              Clear
            </button>
          )}
          <button
            type="button"
            className="quiet"
            aria-label="Close assistant"
            onClick={() => setOpen(false)}
          >
            <X size={18} />
          </button>
        </div>
        <div ref={log} className="assistant-log" aria-live="polite">
          {!turns.length && <p>{hint}</p>}
          {turns.map((turn, index) => {
            const latest = index === turns.length - 1 && !loading;
            if (turn.role === "user")
              return (
                <div key={index} className="assistant-user">
                  {turn.label ?? turn.content}
                </div>
              );
            const { choices = [], links = [], blocks = [] } = turn.reply ?? {};
            return (
              <div key={index} className="assistant-reply">
                <div>{turn.content}</div>
                {choices.length > 0 && (
                  <ul className="assistant-options" aria-label="Choices">
                    {choices.map(({ label, detail, value }) => (
                      <li key={value}>
                        <button
                          type="button"
                          className="choice"
                          disabled={!latest}
                          onClick={() =>
                            choose(
                              value,
                              detail ? `${label}, ${detail}` : label,
                            )
                          }
                        >
                          {label}
                          {detail && <span>{detail}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {blocks.map(({ kind, data }, block) => {
                  const Renderer = Object.hasOwn(renderers, kind)
                    ? renderers[kind]
                    : null;
                  if (!Renderer)
                    return (
                      <p key={block} role="alert">
                        This answer could not be shown.
                      </p>
                    );
                  return (
                    <Renderer
                      key={block}
                      data={data}
                      latest={latest}
                      settled={turn.settled?.[block]}
                      settle={(result) =>
                        update((turns) =>
                          turns.map((item) =>
                            item.reply === turn.reply
                              ? {
                                  ...item,
                                  settled: { ...item.settled, [block]: result },
                                }
                              : item,
                          ),
                        )
                      }
                      choose={choose}
                    />
                  );
                })}
                {links.length > 0 && (
                  <ul className="assistant-options" aria-label="Links">
                    {links.map(({ label, href }) => (
                      <li key={href}>
                        <Link
                          className="assistant-link"
                          href={href}
                          prefetch={false}
                          onClick={() => {
                            if (panel.current?.matches(":modal"))
                              setOpen(false);
                          }}
                        >
                          {label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
          {loading && <p role="status">Working on it…</p>}
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="assistant-foot">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <textarea
              ref={input}
              aria-label="Message the assistant"
              placeholder="Ask or request a change…"
              maxLength={1500}
              rows={2}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
            <button
              aria-label="Send message"
              disabled={loading || !text.trim()}
            >
              <ArrowUp size={18} />
            </button>
          </form>
          <p>Synthetic data only. Your messages may be sent to Qwen.</p>
        </div>
      </div>
    </dialog>
  );
}
