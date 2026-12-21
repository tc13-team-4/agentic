"use server";

import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cookieName, demoEnabled } from "./session";
import { isRole } from "./roles";

function provider() {
  return createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  ).auth;
}

export async function signIn(form: FormData) {
  const role = form.get("demo");
  if (
    role !== null &&
    (!demoEnabled() || typeof role !== "string" || !isRole(role))
  )
    redirect("/?error=invalid");
  const email = role
    ? `${role}@demo.doxa.test`
    : String(form.get("email") ?? "").trim();
  const password = role
    ? process.env.DEMO_PASSWORD!
    : String(form.get("password") ?? "");
  if (!email || !password) redirect("/?error=invalid");
  const { data, error } = await provider().signInWithPassword({
    email,
    password,
  });
  if (error || !data.session)
    redirect(error?.status === 400 ? "/?error=invalid" : "/?error=unavailable");
  const jar = await cookies();
  jar.set(cookieName, data.session.access_token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: data.session.expires_in,
  });
  redirect("/workspace");
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  jar.delete(cookieName);
  if (token)
    await provider()
      .admin.signOut(token, "local")
      .catch(() => {});
  redirect("/");
}
