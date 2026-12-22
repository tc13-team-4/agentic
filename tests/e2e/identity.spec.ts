import { test, expect, type APIRequestContext } from "@playwright/test";

async function signIn(request: APIRequestContext, role: string) {
  const login = await request.post(
    process.env.SUPABASE_URL + "/auth/v1/token?grant_type=password",
    {
      headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY! },
      data: {
        email: role + "@demo.doxa.test",
        password: process.env.DEMO_PASSWORD,
      },
    },
  );
  expect(login.status()).toBe(200);
  const session = await login.json();
  return {
    id: session.user.id,
    headers: { Authorization: "Bearer " + session.access_token },
  };
}

test("a manager can only read their own identity", async ({ request }) => {
  const manager = await signIn(request, "manager");
  const hr = await signIn(request, "hr");
  const base = "http://127.0.0.1:8080/v1/accounts/";
  const own = await request.get(base + manager.id, {
    headers: manager.headers,
  });
  expect(own.status()).toBe(200);
  expect(await own.json()).toMatchObject({
    id: manager.id,
    role: "manager",
    department: "Sales",
  });
  expect(
    (await request.get(base + hr.id, { headers: manager.headers })).status(),
  ).toBe(403);
});

test("email sign-in is enabled while public registration is disabled", async ({
  request,
}) => {
  const settings = await request.get(
    process.env.SUPABASE_URL + "/auth/v1/settings",
    {
      headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY! },
    },
  );
  expect(settings.status()).toBe(200);
  expect(await settings.json()).toMatchObject({
    disable_signup: true,
    external: { email: true },
  });
});
