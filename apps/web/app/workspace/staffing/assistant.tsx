import { askDoxa } from "./ask";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check, ChevronRight, MessagesSquare, X } from "lucide-react";
import { Suggestions, useProposals } from "./suggestions";
import { type StaffingRequest, uncovered } from "./schema";
import {
  type Topic,
  type Turn,
  topics,
  promptFor,
  exampleFor,
  focusSkill,
  localReply,
} from "./guide";
import { steps, checklist } from "./steps";

export function Assistant({
  connected,
  r,
  step,
  visible,
  close,
  go,
}: {
  connected: boolean;
  r: StaffingRequest;
  step: number;
  visible: boolean;
  close: () => void;
  go: (i: number) => void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const [online, setOnline] = useState(false);
  const [loading, setLoading] = useState(false);
  const generation = useRef(0);
  const [follow, setFollow] = useState<{
    topic: Topic;
    prior: string;
    text: string;
  }>();
  const [chosenSkill, setChosenSkill] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [answer, setAnswer] = useState("");
  const [selected, select] = useState<Topic | null>(null);
  const [skipped, skip] = useState<Topic[]>([]);
  const { batch, setBatch } = useProposals();
  const checks = checklist(r);
  const groups = checks.map((check) => check.pending);
  const order = [...new Set([...(groups[step] ?? []), ...groups.flat()])];
  const missingSkills = uncovered(r);
  const needsGridEdit =
    order.includes("criteria") &&
    r.essential.length > 0 &&
    !missingSkills.length;
  // A new criterion cannot repair scoring guidance or an orphaned skill link.
  const questions = order
    .filter((field) => field !== "criteria" || !needsGridEdit)
    .map((field) =>
      field === "criteria" && !r.essential.length ? "essential" : field,
    );
  const activeFollow =
    follow && JSON.stringify(r[follow.topic]) === follow.prior
      ? follow
      : undefined;
  const topic =
    selected ??
    activeFollow?.topic ??
    questions.find((t) => !skipped.includes(t));
  const skills = [...r.essential, ...r.preferred];
  const skill = skills.includes(chosenSkill) ? chosenSkill : focusSkill(r);
  const followUp = activeFollow?.topic === topic ? activeFollow?.text : "";
  const prompt = topic
    ? promptFor(topic, r, skill)
    : needsGridEdit
      ? "Review the flagged criteria in your grid. You can also choose a topic to add more."
      : order.length
        ? "You’ve skipped the remaining questions. Choose a topic to revisit or end the chat."
        : "All required information is covered. Review the request or choose a topic to add more.";
  const example = topic && exampleFor(topic, r, skill);
  const [help, setHelp] = useState("");
  useEffect(() => {
    const dialog = panel.current!;
    if (!visible) {
      dialog.close();
      return;
    }
    const media = window.matchMedia("(max-width: 1050px)");
    function show() {
      dialog.close();
      if (media.matches) dialog.showModal();
      else dialog.show();
    }
    show();
    media.addEventListener("change", show);
    return () => media.removeEventListener("change", show);
  }, [visible]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns, visible, prompt, help, batch]);
  async function send(value: string) {
    if (!topic || !value.trim() || loading || batch) return;
    if (
      !online &&
      /^(i (don['’]?t know|am not sure)|i['’]?m not sure|not sure|unsure|no idea)[.!?]*$/i.test(
        value.trim(),
      )
    ) {
      setHelp(
        topic === "jobTitle" || topic === "justification"
          ? "What problem should this person solve? Start with the business need and come back to the title."
          : "Think about a typical workday and one task the team cannot handle today. You can skip this question and return later.",
      );
      if (topic === "jobTitle") select("justification");
      if (value === answer) setAnswer("");
      return;
    }
    const messages: Turn[] = [
      ...turns,
      { role: "assistant", content: followUp || prompt },
      { role: "user", content: value },
    ];
    const id = ++generation.current;
    setLoading(true);
    const result = online
      ? await askDoxa({
          topic,
          request: r,
          messages: messages.slice(-12),
        }).catch(() => null)
      : localReply(topic, value.trim(), r, skill);
    if (id !== generation.current) return;
    setLoading(false);
    if (!result || "error" in result) {
      setOnline(false);
      setFollow(undefined);
      setHelp(
        result?.error ??
          "Qwen is unavailable. Your reply is still here. Check it against the local question before resending.",
      );
      return;
    }
    const more = !result.proposals.length;
    setFollow(
      more
        ? { topic, prior: JSON.stringify(r[topic]), text: result.message }
        : undefined,
    );
    setTurns(
      more || !online
        ? messages
        : [...messages, { role: "assistant", content: result.message }],
    );
    if (value === answer || result.proposals.length) select(null);
    setBatch(
      result.proposals.length ? { base: r, items: result.proposals } : null,
    );
    setHelp("");
    if (value === answer) setAnswer("");
    if (result.proposals.length) setChosenSkill("");
  }
  function choose(value: Topic | null) {
    select(value);
    setChosenSkill("");
    setFollow(undefined);
    setHelp("");
    skip([]);
  }
  return (
    <dialog
      ref={panel}
      className="guide"
      aria-label="Doxa assistant"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 border-b border-(--line) px-5 py-4">
          <MessagesSquare size={18} color="var(--accent)" />
          <strong className="text-base">Doxa assistant</strong>
          <button
            className="quiet ml-auto size-9"
            aria-label="Close chat"
            onClick={close}
          >
            <X size={18} />
          </button>
        </div>
        <details className="checklist border-b border-(--line) px-5 py-3">
          <summary className="cursor-pointer font-medium">
            Request checklist · {8 - order.length} of 8 complete
          </summary>
          <progress
            className="mt-2 block h-1 w-full accent-(--accent)"
            max="8"
            value={8 - order.length}
            aria-label="Request completeness"
          />
          {steps.map(({ id, title }, i) => (
            <button
              className="quiet w-full justify-start"
              key={title}
              onClick={() => {
                go(i);
                choose(null);
                if (panel.current?.matches(":modal")) close();
              }}
            >
              {checks[i].pending.length ? (
                <ChevronRight size={14} />
              ) : (
                <Check size={14} />
              )}
              {title}
              {id === "grid" &&
                ` · ${r.essential.length - missingSkills.length}/${r.essential.length} skills`}
            </button>
          ))}
        </details>
        <div
          ref={log}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 wrap-anywhere"
          aria-live="polite"
        >
          {turns.map((turn, i) => (
            <div
              key={i}
              className={
                turn.role === "user"
                  ? "ml-auto w-fit max-w-[92%] rounded-lg bg-(--badge) px-3 py-2"
                  : "leading-relaxed"
              }
            >
              {turn.content}
            </div>
          ))}
          {batch ? (
            <>
              <div className="text-sm font-medium">Review suggestions</div>
              <Suggestions />
            </>
          ) : (
            <>
              {topic === "criteria" && skills.length > 0 && (
                <label className="block">
                  Skill to evaluate
                  <select
                    value={skill}
                    className="mt-1 block w-full rounded-md border border-(--line) p-2"
                    disabled={loading}
                    onChange={(e) => {
                      setChosenSkill(e.target.value);
                      setFollow(undefined);
                      setHelp("");
                    }}
                  >
                    {skills.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              )}
              <div className="font-medium leading-relaxed">
                {followUp || prompt}
              </div>
              {!topic && needsGridEdit && (
                <button
                  className="choice"
                  onClick={() => {
                    go(steps.findIndex(({ id }) => id === "grid"));
                    close();
                  }}
                >
                  Fix evaluation grid
                </button>
              )}
              {help && <div>{help}</div>}
              {topic && !loading && (
                <div className="flex flex-wrap gap-2">
                  {!online && help && example && (
                    <button
                      className="choice"
                      onClick={() => setAnswer(example)}
                    >
                      Use example
                    </button>
                  )}
                  <button
                    className="choice"
                    onClick={() =>
                      online
                        ? send("Give me examples")
                        : setHelp("For example, “" + example + "”")
                    }
                  >
                    Give me examples
                  </button>
                  <button
                    className="choice"
                    onClick={() =>
                      online
                        ? send("Help me decide")
                        : setHelp(
                            topic === "criteria"
                              ? "Think of one task that distinguishes strong performance from a guess."
                              : topic === "essential"
                                ? "Would a strong hire succeed after a few weeks of coaching? If so, classify the skill as trainable."
                                : "Start with the problem your team faces. What should be different after three months?",
                          )
                    }
                  >
                    Help me decide
                  </button>
                  <button
                    className="choice"
                    onClick={() => send("I’m not sure")}
                  >
                    I’m not sure
                  </button>
                  <button
                    className="choice"
                    onClick={() => {
                      setFollow(undefined);
                      skip([...skipped, topic]);
                      select(null);
                      setHelp("");
                      setAnswer("");
                    }}
                  >
                    Skip for now
                  </button>
                </div>
              )}
            </>
          )}
        </div>
        <div className="border-t border-(--line) p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <select
              aria-label="Discuss a topic"
              className="min-w-0 max-w-[62%] font-medium"
              disabled={loading || !!batch}
              value={topic ?? ""}
              onChange={(e) => choose(e.target.value as Topic)}
            >
              <option disabled value="">
                Add more…
              </option>
              {Object.entries(topics).map(([id, label]) => (
                <option
                  key={id}
                  value={id}
                  disabled={id === "criteria" && !skills.length}
                >
                  {label}
                </option>
              ))}
            </select>
            {connected ? (
              <select
                className="text-xs"
                disabled={loading || !!batch}
                aria-label="Guide mode"
                value={online ? "online" : "local"}
                onChange={(e) => {
                  setOnline(e.target.value === "online");
                  choose(topic ?? null);
                }}
              >
                <option value="local">Local guide</option>
                <option value="online">Qwen demo</option>
              </select>
            ) : (
              <span className="text-xs text-(--muted)">Local guide</span>
            )}
          </div>
          {online && (
            <p className="mb-2 text-xs">
              Synthetic data only. Sending shares this request and recent chat
              with Qwen.
            </p>
          )}
          {loading && <p role="status">Preparing suggestions…</p>}
          <form
            className="flex items-end gap-2 rounded-lg border border-(--control) p-2 focus-within:border-(--accent)"
            onSubmit={(e) => {
              e.preventDefault();
              send(answer);
            }}
          >
            <textarea
              className="min-w-0 flex-1 resize-none p-1 text-base outline-none sm:text-sm"
              aria-label="Reply to Doxa"
              maxLength={1200}
              placeholder={
                batch ? "Review suggestions first" : "Write a reply…"
              }
              disabled={loading || !!batch || !topic}
              rows={2}
              value={answer}
              onChange={(e) => {
                if (topic) select(topic);
                setAnswer(e.target.value);
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  send(answer);
                }
              }}
            />
            <button
              className="grid size-9 place-items-center rounded-md bg-(--accent) text-(--on-accent) disabled:opacity-45"
              disabled={loading || !!batch || !answer.trim() || !topic}
              aria-label="Send reply"
            >
              <ArrowUp size={18} />
            </button>
          </form>
          <button
            className="quiet mt-1"
            onClick={() => {
              generation.current++;
              setLoading(false);
              setOnline(false);
              setBatch(null);
              setTurns([]);
              setAnswer("");
              choose(null);
              close();
            }}
          >
            End chat
          </button>
        </div>
      </div>
    </dialog>
  );
}
