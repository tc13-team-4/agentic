"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { DoxaLogo } from "@/components/brand/DoxaLogo";

export function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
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
    router.push("/pipeline");
  }

  function handleForgotPassword() {
    setError(null);
    setNotice(
      "Password reset is handled by your HR administrator in this local preview."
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
          className="relative h-[740px] w-full max-w-[411px] overflow-hidden rounded-[30px] bg-[#FDFDFD] shadow-[10px_10px_40px_0px_rgba(0,33,80,0.22)] sm:h-[823px]"
          data-node-id="3:113"
        >
          {/* Card top and bottom Burgundy & Rose waves */}
          <svg
            aria-hidden="true"
            viewBox="0 0 411 823"
            fill="none"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <path
              d="M0 0H411V240C330 175 245 205 160 250C85 290 35 285 0 265V0Z"
              fill="#7A1F3D"
            />
            <path
              d="M0 245C70 270 155 215 245 170C320 132 375 145 411 180V335C360 285 280 285 190 300C105 314 45 305 0 285V245Z"
              fill="#BB8E9B"
            />
            <path
              d="M0 715C90 745 180 680 275 635C340 604 385 610 411 625V823H0V715Z"
              fill="#7A1F3D"
            />
          </svg>

          <form
            onSubmit={handleSubmit}
            noValidate
            className="relative z-10 flex h-full flex-col justify-end px-[28px] pb-[28px] pt-[320px] sm:pt-[370px]"
          >
            <h1 className="mb-4 text-[36px] font-bold leading-normal text-[#7A1F3D]">
              Login
            </h1>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="mb-1 block text-[14px] font-semibold text-[#7A1F3D]"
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
                  placeholder="sara.b@doxa.dz"
                  className="h-[42px] w-full rounded-[10px] border border-[#7A1F3D] bg-[#FDFDFD] px-3 text-[14px] text-[#002150] placeholder:text-[#BB8E9B] outline-none transition focus:ring-2 focus:ring-[#7A1F3D]/25"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1 block text-[14px] font-semibold text-[#7A1F3D]"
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

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className="cursor-pointer text-[14px] font-bold text-[#7A1F3D] hover:underline"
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

            <div className="mt-auto flex justify-end pt-6">
              <button
                type="submit"
                className="h-[58px] w-[144px] cursor-pointer rounded-[10px] border border-[#FDFDFD] bg-transparent text-center text-[22px] font-semibold text-[#FDFDFD] shadow-[0px_4px_6px_rgba(0,33,80,0.25)] transition hover:bg-[#FDFDFD]/15 active:translate-y-px"
              >
                Login
              </button>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
