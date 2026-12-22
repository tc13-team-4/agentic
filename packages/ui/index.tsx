export function Wordmark() {
  return (
    <span className="wordmark">
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <path
          fill="currentColor"
          fillRule="evenodd"
          d="M2 2h13a14 14 0 0 1 0 28H2v-7h13a7 7 0 0 0 0-14H2zM2 12h13a4 4 0 0 1 0 8H2z"
        />
      </svg>
      Doxa<span>Hire</span>
    </span>
  );
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="empty">
      <h2>{title}</h2>
      <p>{children}</p>
    </section>
  );
}
export { Field, Input, Textarea } from "./field";
