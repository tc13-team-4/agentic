"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { DoxaLogo } from "@/components/brand/DoxaLogo";
import { doxaApi } from "@/lib/api/doxa-api";
import { useDoxaDemo } from "@/lib/workspace/demo-store";
import { fromAccountRole } from "@/lib/workspace/roles";

export function LoginScreen() {
  const router = useRouter();
  const { setApiSession, clearApiSession, setActiveRole } = useDoxaDemo();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const response = await doxaApi.login({
        email: trimmedEmail,
        password,
      });
      const roleMeta = fromAccountRole(response.role);
      setApiSession(response, roleMeta.id);
      router.push(roleMeta.defaultRoute);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} — or use Offline Demo Mode below.`
          : "Login failed. Use Offline Demo Mode below to preview."
      );
    } finally {
      setLoading(false);
    }
  }

  function handleOfflineDemo() {
    clearApiSession();
    const roleMeta = fromAccountRole("hr_director");
    setActiveRole(roleMeta.id);
    router.push(roleMeta.defaultRoute);
  }

  function handleForgotPassword() {
    setError(null);
    setNotice(
      "Password reset is handled by your HR administrator. Contact Samira B. if needed."
    );
  }

  return (
    <main
      className="relative flex h-dvh w-full items-center justify-center overflow-hidden bg-[#FDFDFD]"
      data-node-id="3:109"
      data-name="login"
    >
      {/* Right-half Rose decorative backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 hidden w-1/2 overflow-hidden bg-[#BB8E9B]/55 lg:block"
      >
        <svg
          viewBox="0 0 720 1024"
          fill="none"
          preserveAspectRatio="none"
          className="h-full w-full"
        >
          <path
            d="M0 0H720V860C620 820 510 880 420 960C330 1040 160 1024 0 1024V0Z"
            fill="#BB8E9B"
            fillOpacity="0.45"
          />
          <circle cx="620" cy="960" r="180" fill="#FDFDFD" />
        </svg>
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-[1440px] flex-col items-center justify-between gap-6 px-6 py-4 lg:flex-row lg:gap-12 lg:px-16">
        {/* Left column: Doxa logo + tagline */}
        <div className="flex w-full max-w-[540px] flex-col items-center gap-4 text-center lg:items-start lg:text-left">
          <DoxaLogo size="lg" />
          <p className="font-serif text-[18px] leading-relaxed text-[#002150]/85 sm:text-[22px] lg:text-[24px]">
            One place for every recruitment decision: need, search, interviews,
            final choice.
          </p>
        </div>

        {/* Right column: Floating login card sized to fit viewport without scroll */}
        <section
          aria-label="Login"
          className="relative h-[560px] w-full max-w-[411px] overflow-hidden rounded-[30px] bg-[#FDFDFD] shadow-[10px_10px_40px_0px_rgba(0,33,80,0.22)] sm:h-[580px]"
          data-node-id="3:113"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 411 580"
            fill="none"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {/* Top wave: kept strictly above the form inputs */}
            <path
              d="M0 0H411V135C330 95 245 115 160 142C85 166 35 162 0 148V0Z"
              fill="#7A1F3D"
            />
            <path
              d="M0 138C70 154 155 122 245 96C320 74 375 82 411 104V185C360 156 280 156 190 165C105 174 45 168 0 156V138Z"
              fill="#BB8E9B"
            />
            {/* Bottom wave: kept strictly below messages, framing only the submit button */}
            <path
              d="M0 508C95 526 190 486 285 470C340 461 382 468 411 482V580H0V508Z"
              fill="#7A1F3D"
            />
          </svg>

          <form
            onSubmit={handleSubmit}
            noValidate
            className="relative z-10 flex h-full flex-col justify-between px-[28px] pb-[18px] pt-[178px] sm:pt-[186px]"
          >
            <div>
              <h1 className="mb-3 text-[30px] font-bold leading-tight text-[#7A1F3D]">
                Login
              </h1>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="login-email"
                    className="mb-1 block text-[13px] font-semibold text-[#7A1F3D]"
                  >
                    Email
                  </label>
                  <input
                    id="login-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="samira@doxa.dz"
                    className="h-[40px] w-full rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-3 text-[14px] text-[#002150] placeholder:text-[#BB8E9B] outline-none transition focus:ring-2 focus:ring-[#7A1F3D]/25"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="mb-1 block text-[13px] font-semibold text-[#7A1F3D]"
                  >
                    Password
                  </label>
                  <input
                    id="login-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-[40px] w-full rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-3 text-[14px] text-[#002150] placeholder:text-[#BB8E9B] outline-none transition focus:ring-2 focus:ring-[#7A1F3D]/25"
                  />
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <button
                    type="button"
                    onClick={handleOfflineDemo}
                    className="cursor-pointer rounded bg-[#FDFDFD] px-1 py-0.5 text-[12px] font-bold text-[#002150] underline hover:text-[#7A1F3D]"
                  >
                    Offline demo mode →
                  </button>
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="cursor-pointer rounded bg-[#FDFDFD] px-1 py-0.5 text-[13px] font-bold text-[#7A1F3D] hover:underline"
                  >
                    Forgot Password?
                  </button>
                </div>
              </div>

              <div className="mt-2 min-h-[40px]">
                {error && (
                  <p
                    role="alert"
                    className="rounded-[8px] border border-[#7A1F3D]/30 bg-[#F1E4E7]/70 px-2.5 py-1.5 text-xs font-semibold text-[#7A1F3D]"
                  >
                    {error}
                  </p>
                )}
                {notice && (
                  <p
                    role="status"
                    className="rounded-[8px] border border-[#002150]/20 bg-[#FDFDFD] px-2.5 py-1.5 text-xs font-medium text-[#002150] shadow-xs"
                  >
                    {notice}
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={loading}
                className="h-[48px] w-[136px] cursor-pointer rounded-[10px] border border-[#FDFDFD] bg-[#7A1F3D] text-center text-[20px] font-semibold text-[#FDFDFD] shadow-[0px_4px_6px_rgba(0,33,80,0.25)] transition hover:bg-[#641831] active:translate-y-px disabled:opacity-60"
              >
                {loading ? "..." : "Login"}
              </button>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
