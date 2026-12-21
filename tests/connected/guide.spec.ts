import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";

test("the connected guide checks the manager on every turn and preserves unsent edits on fallback", async ({
  page,
  context,
  baseURL,
}) => {
  let role = "manager";
  let calls = 0;
  const api = createServer((req, res) => {
    if (req.url !== "/v1/me" || req.headers.authorization !== "Bearer demo")
      return res.writeHead(401).end();
    res.end(
      JSON.stringify({
        id: "synthetic",
        display_name: "Nassim",
        department: "Sales",
        role,
      }),
    );
  });
  const ai = createServer((req, res) => {
    if (
      req.url !== "/staffing/guide" ||
      req.headers.authorization !== "Bearer test-only"
    )
      return res.writeHead(403).end();
    calls++;
    if (calls > 1) return res.writeHead(502).end();
    res.end(
      JSON.stringify({
        message: "Quel problème souhaitez-vous résoudre ?",
        proposals: [],
      }),
    );
  });
  try {
    await once(api.listen(8080, "127.0.0.1"), "listening");
    await once(ai.listen(8000, "127.0.0.1"), "listening");
    await context.addCookies([
      { name: "doxa-session", value: "demo", url: baseURL! },
    ]);
    await page.goto("/workspace");
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("New request");
    await click("Ask Doxa");
    const mode = page.getByLabel("Guide mode");
    await mode.selectOption("online");
    const reply = page.getByLabel("Reply to Doxa");
    await reply.fill("Je cherche un commercial");
    await click("Help me decide");
    await expect(
      page.getByText("Quel problème souhaitez-vous résoudre ?"),
    ).toBeVisible();
    await expect(reply).toHaveValue("Je cherche un commercial");
    role = "hr";
    await click("Send reply");
    await expect(page.getByText(/Check your manager access/)).toBeVisible();
    expect(calls).toBe(1);
    role = "manager";
    await mode.selectOption("online");
    await click("Send reply");
    await expect(page.getByText(/Qwen is unavailable/)).toBeVisible();
    await expect(mode).toHaveValue("local");
    await expect(reply).toHaveValue("Je cherche un commercial");
    expect(calls).toBe(2);
  } finally {
    api.close();
    ai.close();
  }
});
