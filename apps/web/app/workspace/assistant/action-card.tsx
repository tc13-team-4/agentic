import { ArrowRight } from "lucide-react";
import { useId } from "react";

/** Without `before`, the card shows only the new value. */
export type Change = { label: string; before?: string; after: string };

/**
 * A proposed change that waits for the user. Dismissing only closes the preview.
 * An action that cancels a real record must say so in `confirmLabel`.
 */
export function ActionCard({
  title,
  affected,
  recipients,
  changes,
  notes,
  confirmLabel,
  busy,
  blocked,
  onConfirm,
  onDismiss,
  inputs,
  children,
}: {
  title: string;
  affected: string;
  recipients: string;
  changes: Change[];
  notes: string[];
  confirmLabel: string;
  busy: boolean;
  /** Why the user cannot confirm yet. */
  blocked?: string;
  onConfirm: () => void;
  onDismiss: () => void;
  /** Details that only the user can decide, asked before confirming. */
  inputs?: React.ReactNode;
  /** Replaces the buttons, for example once the user has answered. */
  children?: React.ReactNode;
}) {
  const id = useId();
  return (
    <section className="action-card" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      <dl className="action-facts">
        <div>
          <dt>Affected record</dt>
          <dd>{affected}</dd>
        </div>
        <div>
          <dt>Notified</dt>
          <dd>{recipients}</dd>
        </div>
      </dl>
      <ul aria-label="Changes">
        {changes.map(({ label, before, after }) => (
          <li key={label}>
            <strong>{label}</strong>
            {before === undefined ? (
              <div className="whitespace-pre-line">{after}</div>
            ) : (
              <div className="action-values">
                <span className="action-before">
                  <span className="sr-only">Before: </span>
                  {before || "Empty"}
                </span>
                <ArrowRight size={14} aria-hidden />
                <span>
                  <span className="sr-only">After: </span>
                  {after || "Empty"}
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {inputs}
      {[...notes, ...(blocked ? [blocked] : [])].map((note) => (
        <p key={note} className="action-note">
          {note}
        </p>
      ))}
      {children ?? (
        <div className="action-buttons">
          <button
            type="button"
            className="request-action"
            disabled={busy || !!blocked}
            onClick={onConfirm}
          >
            {busy ? "Saving…" : confirmLabel}
          </button>
          <button
            type="button"
            className="choice"
            disabled={busy}
            onClick={onDismiss}
          >
            Dismiss preview
          </button>
        </div>
      )}
    </section>
  );
}
