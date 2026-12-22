"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  sendAssistantTurn,
  type AssistantMessage,
  type ChatReply,
} from "@/lib/api/assistant-client";
import { getRoleMeta, type DoxaRoleId } from "@/lib/workspace/roles";
import { useDoxaDemo } from "@/lib/workspace/demo-store";

interface AssistantPanelProps {
  open: boolean;
  onClose: () => void;
  role: DoxaRoleId;
}

const DEFAULT_PROMPTS: Record<DoxaRoleId, string[]> = {
  hrd: [
    "Comment s'est déroulé le recrutement de l'analyste de données en juin ?",
    "Explain the SQL disagreement on Candidate A",
  ],
  manager: [
    "We need two backend developers in Algiers with Rust and PostgreSQL",
    "What is the status of Account Managers ×3?",
  ],
  recruiter: [
    "Which CVs mention Power BI and banking?",
    "Write a job posting for Data Analyst",
  ],
  internal_evaluator: [
    "Mehdi is unavailable Tuesday afternoon, reschedule his interviews",
  ],
  external_evaluator: [
    "Summarize Candidate A's CV for Software architecture",
  ],
  candidate: [],
};

export function AssistantPanel({ open, onClose, role }: AssistantPanelProps) {
  const { state } = useDoxaDemo();
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [latestReply, setLatestReply] = useState<ChatReply | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  if (!open || role === "candidate") return null;

  const roleMeta = getRoleMeta(role);
  const quickPrompts = DEFAULT_PROMPTS[role];

  async function submitMessage(text: string, choiceValue?: string) {
    const trimmed = text.trim();
    if (!trimmed) return;

    const nextMessages: AssistantMessage[] = [
      ...messages,
      { role: "user", content: trimmed },
    ];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const reply = await sendAssistantTurn(
        role,
        { messages: nextMessages.slice(-12), choice: choiceValue ?? null },
        state.session?.accessToken
      );
      setLatestReply(reply);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: reply.message },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void submitMessage(input);
  }

  return (
    <aside
      aria-label="Contextual AI Assistant"
      className="flex w-full shrink-0 flex-col justify-between border-l border-[#F1E4E7] bg-[#FDFDFD] p-4 shadow-[-4px_0_16px_rgba(0,33,80,0.06)] lg:w-[350px]"
    >
      <div className="flex flex-col gap-3 overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#F1E4E7] pb-2.5">
          <div>
            <p className="text-[14px] font-bold text-[#7A1F3D]">
              Doxa AI Assistant
            </p>
            <p className="text-[11px] font-semibold text-[#BB8E9B]">
              Scoped to {roleMeta.label}
              {role === "external_evaluator" ? " · Read-only" : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-[8px] px-2 py-1 text-[12px] font-bold text-[#BB8E9B] hover:bg-[#F1E4E7]/50 hover:text-[#7A1F3D]"
          >
            Close
          </button>
        </div>

        {/* Starter prompts */}
        {messages.length === 0 && quickPrompts.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-[11px] font-bold uppercase text-[#BB8E9B]">
              Try asking
            </p>
            {quickPrompts.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => void submitMessage(p)}
                className="cursor-pointer rounded-[10px] border border-[#F1E4E7] bg-[#F1E4E7]/35 p-2.5 text-left text-[12px] font-semibold text-[#002150] hover:border-[#7A1F3D]"
              >
                {p}
              </button>
            ))}
          </div>
        )}

        {/* Conversation history */}
        <div className="flex flex-col gap-2.5">
          {messages.map((m, idx) => (
            <div
              key={`${m.role}-${idx}`}
              className={`rounded-[12px] p-2.5 text-[12px] ${
                m.role === "user"
                  ? "ml-6 bg-[#7A1F3D] text-[#FDFDFD]"
                  : "mr-2 border border-[#F1E4E7] bg-[#F1E4E7]/35 text-[#002150]"
              }`}
            >
              {m.content}
            </div>
          ))}
        </div>

        {/* Structured blocks rendered as clean UI cards */}
        {latestReply?.blocks.map((block, idx) => (
          <div
            key={`${block.kind}-${idx}`}
            className="rounded-[12px] border border-dashed border-[#BB8E9B] bg-[#FDFDFD] p-3 text-[12px] text-[#002150] shadow-[0px_2px_10px_rgba(0,33,80,0.05)]"
          >
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[#7A1F3D]">
              {block.kind.replace(/_/g, " ")}
            </p>
            <div className="flex flex-col gap-1">
              {Object.entries(block.data).map(([key, val]) => (
                <div key={key} className="text-[12px]">
                  <span className="font-semibold capitalize text-[#002150]">
                    {key}:{" "}
                  </span>
                  {Array.isArray(val) ? (
                    <ul className="mt-1 space-y-1 pl-3">
                      {val.map((item, i) => (
                        <li key={i} className="text-[#7A1F3D]">
                          • {String(item)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-[#7A1F3D]">{String(val)}</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}

        {/* Clickable choices */}
        {latestReply && latestReply.choices.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {latestReply.choices.map((ch) => (
              <button
                key={ch.value}
                type="button"
                onClick={() =>
                  void submitMessage(`Selected option ${ch.label}`, ch.value)
                }
                className="cursor-pointer rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-3 py-2 text-left text-[12px] font-bold text-[#7A1F3D] hover:bg-[#F1E4E7]/50"
              >
                <span>{ch.label}</span>
                {ch.detail && (
                  <span className="block text-[11px] font-normal text-[#BB8E9B]">
                    {ch.detail}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Action links */}
        {latestReply && latestReply.links.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {latestReply.links.map((lnk) => (
              <Link
                key={lnk.href}
                href={lnk.href}
                className="rounded-[8px] bg-[#F1E4E7] px-2.5 py-1 text-[11px] font-bold text-[#7A1F3D] hover:underline"
              >
                {lnk.label} →
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Input form */}
      <form onSubmit={handleFormSubmit} className="mt-3 flex gap-2 pt-2 border-t border-[#F1E4E7]">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Doxa AI..."
          className="h-[36px] flex-1 rounded-[10px] border border-[#BB8E9B] bg-[#FDFDFD] px-3 text-[12px] text-[#002150] outline-none focus:border-[#7A1F3D]"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="cursor-pointer rounded-[10px] bg-[#7A1F3D] px-3 text-[12px] font-bold text-[#FDFDFD] disabled:opacity-50"
        >
          {loading ? "..." : "Send"}
        </button>
      </form>
    </aside>
  );
}
