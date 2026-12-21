"use client";
import { useFormStatus } from "react-dom";
import { ArrowRight, LoaderCircle } from "lucide-react";
export default function Submit({
  children,
  role,
}: {
  children: React.ReactNode;
  role?: string;
}) {
  const { pending, data } = useFormStatus();
  const busy = pending && (data?.get("demo") ?? undefined) === role;
  return (
    <button
      className={role ? "demo-row" : "primary"}
      type="submit"
      name={role ? "demo" : undefined}
      value={role}
      disabled={pending}
      aria-busy={busy}
    >
      {children}
      {busy ? (
        <LoaderCircle className="animate-spin" size={17} />
      ) : (
        <ArrowRight size={17} />
      )}
    </button>
  );
}
