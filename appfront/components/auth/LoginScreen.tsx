"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { DoxaLogo } from "@/components/brand/DoxaLogo";
import { doxaApi, type AccountRole } from "@/lib/api/doxa-api";
import { useDoxaDemo } from "@/lib/workspace/demo-store";
import { DOXA_ROLES, fromAccountRole } from "@/lib/workspace/roles";

export function LoginScreen() {
  const router = useRouter();
  const { setApiSession, clearApiSession, setActiveRole } = useDoxaDemo();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<AccountRole>("hr_director");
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
        role,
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
    const roleMeta = fromAccountRole(role);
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
            <path
              d="M0 0H411V230C330 165 245 195 160 240C85 280 35 275 0 255V0Z"
              fill="#7A1F3D"
            />
            <path
              d="M0 235C70 260 155 205 245 160C320 122 375 135 411 170V320C360 270 280 270 190 285C105 299 45 290 0 270V235Z"
              fill="#BB8E9B"
            />
            <path
              d="M0 725C90 755 180 690 275 645C340 614 385 620 411 635V823H0V725Z"
              fill="#7A1F3D"
            />
          </svg>

          <form
            onSubmit={handleSubmit}
            noValidate
            className="relative z-10 flex h-full flex-col justify-end px-[28px] pb-[24px] pt-[290px] sm:pt-[325px]"
          >
            <h1 className="mb-3 text-[34px] font-bold leading-normal text-[#7A1F3D]">
              Login
            </h1>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="login-role"
                  className="mb-1 block text-[13px] font-semibold text-[#7A1F3D]"
                >
                  Workspace role
                </label>
                <select
                  id="login-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as AccountRole)}
                  className="h-[40px] w-full rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-3 text-[13px] font-bold text-[#002150] outline-none"
                >
                  {DOXA_ROLES.map((r) => (
                    <option key={r.id} value={r.apiRole}>
                      {r.label} ({r.actorName})
                    </option>
                  ))}
                </select>
              </div>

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

              <div className="flex items-center justify-between">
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

            <div className="mt-2 min-h-[28px]">
              {error && (
                <p role="alert" className="text-xs font-semibold text-[#7A1F3D]">
                  {error}
                </p>
              )}
              {notice && (
                <p className="text-xs font-medium text-[#002150]">{notice}</p>
              )}
            </div>

            <div className="mt-auto flex justify-end pt-4">
              <button
                type="submit"
                disabled={loading}
                className="h-[56px] w-[144px] cursor-pointer rounded-[10px] border border-[#FDFDFD] bg-transparent text-center text-[22px] font-semibold text-[#FDFDFD] shadow-[0px_4px_6px_rgba(0,33,80,0.25)] transition hover:bg-[#FDFDFD]/15 active:translate-y-px disabled:opacity-60"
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
