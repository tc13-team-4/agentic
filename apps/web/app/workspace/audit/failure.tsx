import { EmptyState } from "@doxa/ui";
import { failures } from "./format";

export function Failure({ status }: { status: number }) {
  const [title, note] = failures[status] ?? failures[503];
  return (
    <div role="status">
      <EmptyState title={title}>{note}</EmptyState>
    </div>
  );
}
