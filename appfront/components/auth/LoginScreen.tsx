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
    setActiveRole("hrd");
    router.push("/pipeline");
  }

  function handleForgotPassword() {
    setError(null);
    setNotice(
      "Password reset is handled by your HR administrator. Contact Samira B. if needed."
    );
  }

  return (
    <main
      className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#FDFDFD]"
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

      <div className="relative z-10 mx-auto flex w-full max-w-[1440px] flex-col items-center justify-between gap-12 px-6 py-10 lg:flex-row lg:px-16">
        {/* Left column: Doxa logo + tagline */}
        <div className="flex w-full max-w-[560px] flex-col items-center gap-6 text-center lg:items-start lg:text-left">
          <DoxaLogo size="lg" />
          <p className="font-serif text-[22px] leading-relaxed text-[#002150]/85 sm:text-[26px]">
            One place for every recruitment decision: need, search, interviews,
            final choice.
          </p>
        </div>

        {/* Right column: Floating login card */}
        <section
          aria-label="Login"
          className="relative h-[780px] w-full max-w-[411px] overflow-hidden rounded-[30px] bg-[#FDFDFD] shadow-[10px_10px_40px_0px_rgba(0,33,80,0.22)] sm:h-[823px]"
          data-node-id="3:113"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 411 823"
            fill="none"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {/* Top waves kept above y=280 */}
            <path
              d="M0 0H411V200C330 145 245 170 160 210C85 245 35 240 0 225V0Z"
              fill="#7A1F3D"
            />
            <path
              d="M0 205C70 230 155 180 245 140C320 105 375 118 411 150V275C360 235 280 235 190 250C105 264 45 255 0 238V205Z"
              fill="#BB8E9B"
            />
            {/* Bottom wave lowered below y=725 so form controls & messages sit on clean white */}
            <path
              d="M0 760C105 780 210 740 305 726C355 718 388 722 411 730V823H0V760Z"
              fill="#7A1F3D"
            />
          </svg>

          <form
            onSubmit={handleSubmit}
            noValidate
            className="relative z-10 flex h-full flex-col px-[28px] pb-[22px] pt-[295px] sm:pt-[315px]"
          >
            <h1 className="mb-4 text-[34px] font-bold leading-normal text-[#7A1F3D]">
              Login
            </h1>

            <div className="space-y-4">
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
                  className="h-[42px] w-full rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-3 text-[14px] text-[#002150] placeholder:text-[#BB8E9B] outline-none transition focus:ring-2 focus:ring-[#7A1F3D]/25"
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
                  className="h-[42px] w-full rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-3 text-[14px] text-[#002150] placeholder:text-[#BB8E9B] outline-none transition focus:ring-2 focus:ring-[#7A1F3D]/25"
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={handleOfflineDemo}
                  className="cursor-pointer text-[12px] font-bold text-[#002150] underline hover:text-[#7A1F3D]"
                >
                  Offline demo mode →
                </button>
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className="cursor-pointer text-[13px] font-bold text-[#7A1F3D] hover:underline"
                >
                  Forgot Password?
                </button>
              </div>
            </div>

            {/* Feedback message area on clean white background well above the bottom wave */}
            <div className="mt-4 min-h-[44px]">
              {error && (
                <p
                  role="alert"
                  className="rounded-[10px] border border-[#7A1F3D]/30 bg-[#F1E4E7] px-3 py-2 text-xs font-semibold text-[#7A1F3D]"
                >
                  {error}
                </p>
              )}
              {notice && (
                <p
                  role="status"
                  className="rounded-[10px] border border-[#BB8E9B]/50 bg-[#F1E4E7]/70 px-3 py-2 text-xs font-semibold text-[#002150]"
                >
                  {notice}
                </p>
              )}
            </div>

            <div className="mt-auto flex justify-end pt-3">
              <button
                type="submit"
                disabled={loading}
                className="h-[54px] w-[144px] cursor-pointer rounded-[10px] border border-[#FDFDFD] bg-[#7A1F3D] text-center text-[20px] font-semibold text-[#FDFDFD] shadow-[0px_4px_10px_rgba(0,33,80,0.22)] transition hover:bg-[#641831] active:translate-y-px disabled:opacity-60"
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
