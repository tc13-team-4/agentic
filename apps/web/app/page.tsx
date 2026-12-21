import { Wordmark } from "@doxa/ui";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { cookieName, demoEnabled } from "./session";
import { roles } from "./roles";
import { signIn } from "./actions";
import Submit from "./submit";
import { ThemeToggle } from "./theme-toggle";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  if (!error && (await cookies()).has(cookieName)) redirect("/workspace");
  return (
    <main className="entry">
      <ThemeToggle />
      <div className="signin">
        <Wordmark />
        <h1>Sign in</h1>
        <p>Use the email linked to your Doxa account.</p>
        <form action={signIn} className="credentials">
          <label>
            Email address
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="name@company.com"
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
            />
          </label>
          {error && (
            <p role="alert">
              {error === "expired"
                ? "Your session expired. Sign in again."
                : error === "invalid"
                  ? "Check your email and password and try again."
                  : "Sign-in is unavailable. Please try again shortly."}
            </p>
          )}
          <Submit>Sign in</Submit>
        </form>
      </div>
      {demoEnabled() && (
        <aside className="directory">
          <h2>Demo accounts</h2>
          <p>Choose a role to explore its workspace.</p>
          <form action={signIn}>
            {Object.entries(roles).map(([id, { label, Icon }]) => (
              <Submit key={id} role={id}>
                <Icon size={19} strokeWidth={1.65} />
                <span>{label}</span>
              </Submit>
            ))}
          </form>
        </aside>
      )}
    </main>
  );
}
