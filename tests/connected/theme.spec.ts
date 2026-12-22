import { test as base, expect, type Page } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";

// Contrast is measured on the colors the browser resolves, not on copied values.
const text = 4.5;
const boundary = 3;
const pairs: [string, string[], number][] = [
  ["--ink", ["--page", "--surface", "--wash", "--hover", "--badge"], text],
  ["--muted", ["--page", "--surface", "--wash", "--badge"], text],
  ["--placeholder", ["--page", "--surface"], text],
  [
    "--accent",
    ["--page", "--surface", "--wash", "--badge", "--accent-wash"],
    text,
  ],
  ["--on-accent", ["--accent", "--accent-hover"], text],
  ["--on-selected", ["--selected"], text],
  ["--on-badge", ["--badge", "--badge-hover"], text],
  ["--danger", ["--page", "--surface", "--wash", "--badge"], text],
  ["--danger-strong", ["--danger-wash", "--page", "--surface"], text],
  ["--warning", ["--warning-wash"], text],
  [
    "--focus",
    ["--page", "--surface", "--wash", "--badge", "--warning-wash"],
    boundary,
  ],
  ["--accent", ["--page", "--surface"], boundary],
  ["--control", ["--page", "--surface"], boundary],
  ["--control-hover", ["--page", "--surface"], boundary],
  ["--danger-strong", ["--page", "--surface"], boundary],
];

const test = base.extend<{ account: { role: string } }>({
  account: async ({ context, baseURL }, use) => {
    const account = { role: "manager" };
    const api = createServer((req, res) => {
      if (
        req.url === "/v1/inbox" &&
        req.headers.authorization === "Bearer demo" &&
        account.role !== "candidate" &&
        account.role !== "denied"
      )
        return res.end(JSON.stringify({ viewer: "synthetic", items: [] }));
      if (req.url !== "/v1/me" || req.headers.authorization !== "Bearer demo")
        return res.writeHead(401).end();
      if (account.role === "denied") return res.writeHead(403).end();
      res.end(
        JSON.stringify({
          id: "synthetic",
          display_name: "Nassim",
          department: account.role === "manager" ? "Sales" : null,
          role: account.role,
        }),
      );
    });
    try {
      await once(api.listen(8080, "127.0.0.1"), "listening");
      await context.addCookies([
        { name: "doxa-session", value: "demo", url: baseURL! },
      ]);
      await use(account);
    } finally {
      api.close();
    }
  },
});

const picker = (page: Page) => page.getByRole("combobox", { name: "Theme" });
const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const white = "rgb(255, 255, 255)";
const dark = "rgb(19, 20, 27)";

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

// Lists visible text, placeholders and field borders below WCAG AA.
function lowContrast(page: Page) {
  return page.evaluate(
    async ({ text, boundary }) => {
      // Hover and theme transitions must not be measured halfway through.
      document.getAnimations().forEach((animation) => animation.finish());
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      const paint = (colors: string[]) => {
        for (const color of colors) {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
        }
        return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      };
      const luminance = (rgb: number[]) =>
        rgb
          .map((value) => value / 255)
          .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
          .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (color: string, layers: string[]) => {
        const [low, high] = [paint([...layers, color]), paint(layers)]
          .map(luminance)
          .sort((a, b) => a - b);
        return (high + 0.05) / (low + 0.05);
      };
      const layersBehind = (element: Element | null) => {
        const layers: string[] = [];
        for (; element; element = element.parentElement) {
          layers.unshift(getComputedStyle(element).backgroundColor);
          if (element.matches("dialog:modal")) break;
        }
        return ["white", ...layers];
      };
      const failures: string[] = [];
      let checked = 0;
      const check = (
        element: Element,
        label: string,
        color: string,
        layers: string[],
        minimum: number,
      ) => {
        checked++;
        const value = ratio(color, layers);
        if (value < minimum)
          failures.push(
            `${label} ${value.toFixed(2)} on <${element.tagName.toLowerCase()} class="${element.getAttribute("class") ?? ""}">`,
          );
      };
      for (const element of document.querySelectorAll("body *")) {
        const style = getComputedStyle(element);
        // WCAG exempts disabled controls. Hidden selects sit under an icon.
        if (
          !element.checkVisibility({ opacityProperty: true }) ||
          style.visibility === "hidden" ||
          element.closest(":disabled, script, style, option")
        )
          continue;
        const layers = layersBehind(element);
        const own = [...element.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent!.trim())
          .join("");
        const field = element.matches("input, textarea, select");
        if (own || field)
          check(
            element,
            own.slice(0, 40) || "field text",
            style.color,
            layers,
            text,
          );
        if (field && element.getAttribute("placeholder"))
          check(
            element,
            "placeholder",
            getComputedStyle(element, "::placeholder").color,
            layers,
            text,
          );
        if (
          element.matches("input, textarea") &&
          parseFloat(style.borderTopWidth)
        )
          check(
            element,
            "field border",
            style.borderTopColor,
            layersBehind(element.parentElement),
            boundary,
          );
      }
      return { checked, failures };
    },
    { text, boundary },
  );
}

async function expectReadable(page: Page) {
  const { checked, failures } = await lowContrast(page);
  expect(checked).toBeGreaterThan(3);
  expect(failures).toEqual([]);
}

for (const theme of ["light", "dark"] as const)
  test(`${theme} token pairs meet WCAG AA`, async ({ page }) => {
    await page.goto("/");
    await picker(page).selectOption(theme);
    const measured = await page.evaluate((pairs) => {
      const probe = document.body.appendChild(document.createElement("i"));
      const context = document.createElement("canvas").getContext("2d")!;
      const luminance = (token: string) => {
        if (!getComputedStyle(probe).getPropertyValue(token))
          throw Error("Missing token " + token);
        probe.style.color = `var(${token})`;
        context.fillStyle = getComputedStyle(probe).color;
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
          .map((value) => value / 255)
          .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
          .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
      };
      return pairs.flatMap(([front, backs, minimum]) =>
        backs.map((back) => {
          const [low, high] = [luminance(front), luminance(back)].sort(
            (a, b) => a - b,
          );
          return {
            pair: `${front} on ${back}`,
            minimum,
            ratio: Number(((high + 0.05) / (low + 0.05)).toFixed(2)),
          };
        }),
      );
    }, pairs);
    test.info().annotations.push({
      type: "contrast",
      description: JSON.stringify(measured),
    });
    expect(measured.filter((m) => m.ratio < m.minimum)).toEqual([]);
  });

test("the system theme applies until the user chooses, and the choice survives reload and sign-in", async ({
  page,
  context,
  account,
}) => {
  const errors = watchErrors(page);
  await context.clearCookies();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(picker(page)).toHaveValue("system");
  expect(await background(page)).toBe(dark);
  await page.emulateMedia({ colorScheme: "light" });
  expect(await background(page)).toBe(white);

  await picker(page).selectOption("dark");
  expect(await background(page)).toBe(dark);
  await page.reload();
  await expect(picker(page)).toHaveValue("dark");
  expect(await background(page)).toBe(dark);

  account.role = "hr";
  await context.addCookies([
    { name: "doxa-session", value: "demo", url: page.url() },
  ]);
  await page.goto("/workspace");
  await expect(
    page.getByRole("heading", { name: "Approval center" }),
  ).toBeVisible();
  await expect(picker(page)).toHaveValue("dark");

  // Other open tabs follow, including a return to the system setting.
  const other = await context.newPage();
  await other.goto("/workspace");
  await expect(picker(other)).toHaveValue("dark");
  await picker(other).selectOption("light");
  await expect(picker(page)).toHaveValue("light");
  await picker(other).selectOption("system");
  await expect(picker(page)).toHaveValue("system");
  expect(errors).toEqual([]);
});

test("a saved theme is set before the page is painted", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => {
    localStorage.setItem("doxa-theme", "dark");
    new MutationObserver((_, observer) => {
      if (!document.body) return;
      observer.disconnect();
      document.documentElement.dataset.atBody =
        document.documentElement.dataset.theme ?? "missing";
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-at-body", "dark");
});

test("an invalid saved theme falls back to the system and can be replaced", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await page.evaluate(() =>
    localStorage.setItem("doxa-theme", '"><script>sepia'),
  );
  await page.reload();
  await expect(picker(page)).toHaveValue("system");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  expect(await background(page)).toBe(dark);
  await picker(page).selectOption("light");
  await page.reload();
  expect(await background(page)).toBe(white);
  expect(errors).toEqual([]);
});

test("blocked storage keeps the choice for the open page without errors", async ({
  page,
  account,
}) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  account.role = "manager";
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/workspace");
  await expect(picker(page)).toHaveValue("system");
  await picker(page).selectOption("dark");
  expect(await background(page)).toBe(dark);
  await page.getByRole("button", { name: "New request" }).click();
  await expect(page.getByLabel("Job title")).toBeVisible();
  expect(await background(page)).toBe(dark);
  await page.reload();
  await expect(picker(page)).toHaveValue("system");
  expect(await background(page)).toBe(white);
  expect(errors).toEqual([]);
});

const sizes = [
  { width: 1280, height: 800 },
  { width: 320, height: 640 },
];
for (const viewport of sizes)
  for (const theme of ["light", "dark"] as const) {
    const suffix = `in ${theme} at ${viewport.width}px`;

    test(`the theme can be set by keyboard on sign-in and in every workspace ${suffix}`, async ({
      page,
      context,
      account,
      baseURL,
    }) => {
      await page.setViewportSize(viewport);
      const visit = async (path: string, role: string) => {
        await page.goto(path);
        const other = theme === "dark" ? "light" : "dark";
        await picker(page).selectOption(other);
        await page.locator("body").press("Tab");
        for (let i = 0; i < 20; i++) {
          if (await picker(page).evaluate((e) => e === document.activeElement))
            break;
          await page.keyboard.press("Tab");
        }
        await expect(picker(page)).toBeFocused();
        const ring = page.locator(".theme-toggle");
        await expect(ring).toHaveCSS("outline-style", "solid");
        await expect(ring).toHaveCSS("outline-width", "3px");
        // Type-ahead selects an option without opening the native menu.
        await page.keyboard.type(theme[0].toUpperCase());
        await expect(picker(page)).toHaveValue(theme);
        const box = (await ring.boundingBox())!;
        const icon = (await ring.locator("svg").boundingBox())!;
        expect(icon.x + icon.width / 2).toBeCloseTo(box.x + box.width / 2, 0);
        expect(icon.y + icon.height / 2).toBeCloseTo(box.y + box.height / 2, 0);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(viewport.width);
        await expectReadable(page);
        await page.screenshot({
          path: test.info().outputPath(role + ".png"),
          fullPage: true,
        });
      };
      for (const role of [
        "manager",
        "hr",
        "recruiter",
        "coordinator",
        "assessor",
        "candidate",
        "denied",
      ]) {
        account.role = role;
        await visit("/workspace", role);
        // The theme changes no permission.
        await expect(
          page.getByRole("button", { name: "New request" }),
        ).toHaveCount(role === "manager" ? 1 : 0);
        await expect(
          page.getByRole("heading", { name: "Workspace unavailable" }),
        ).toHaveCount(role === "denied" ? 1 : 0);
      }
      await context.clearCookies();
      await visit("/?error=invalid", "sign-in");
      await context.addCookies([
        { name: "doxa-session", value: "demo", url: baseURL! },
      ]);
    });

    test(`the staffing form, errors, badges and dialogs stay readable ${suffix}`, async ({
      page,
      account,
    }) => {
      account.role = "manager";
      await page.setViewportSize(viewport);
      await page.addInitScript(
        (theme) => localStorage.setItem("doxa-theme", theme),
        theme,
      );
      const click = (name: string) =>
        page.getByRole("button", { name, exact: true }).click();
      const capture = async (name: string) => {
        await expectReadable(page);
        await page.screenshot({ path: test.info().outputPath(name + ".png") });
      };
      await page.goto("/workspace");
      if (viewport.width < 760) {
        await click("Open navigation");
        await capture("navigation");
        await page.keyboard.press("Escape");
      }
      await click("New request");
      await click("Continue");
      await expect(page.getByText("Enter a job title.")).toBeVisible();
      await expect(page.getByLabel("Job title")).toBeFocused();
      await expect(page.getByLabel("Job title")).toHaveCSS(
        "outline-width",
        "3px",
      );
      await capture("errors");

      await click("Requirements");
      const essential = page.getByLabel("Essential skills", { exact: true });
      await essential.fill("French, English");
      await essential.press("Enter");
      await essential.fill("French");
      await essential.press("Enter");
      await expect(page.getByText(/Skill already listed/)).toBeVisible();
      await capture("badges");

      await click("Evaluation grid");
      await click("Add criterion");
      await capture("editor");
      await page
        .getByLabel("Criterion", { exact: true })
        .fill("Explains renewal terms");
      await click("Apply criterion");
      await expect(page.locator(".notice")).toBeVisible();
      await capture("grid");

      await click("Build with Doxa");
      await click("Help me decide");
      await capture("assistant");
      await click("End chat");
      await click("Review");
      await capture("review");
    });
  }

// Pages rendered by a future PDF viewer keep their own colors.
test("the dark theme applies no filter, blending or opacity to page content", async ({
  page,
}) => {
  await page.goto("/");
  await picker(page).selectOption("dark");
  const altered = await page.evaluate(() => {
    const sheet = document.createElement("canvas");
    const frame = document.createElement("iframe");
    document.querySelector("main")!.append(sheet, frame);
    return [sheet, frame].flatMap((node) => {
      const found: string[] = [];
      for (let e: Element | null = node; e; e = e.parentElement) {
        const { filter, mixBlendMode, opacity } = getComputedStyle(e);
        if (filter !== "none" || mixBlendMode !== "normal" || opacity !== "1")
          found.push(e.tagName);
      }
      return found;
    });
  });
  expect(altered).toEqual([]);
});
