import { defineConfig } from "@playwright/test";
export default defineConfig({
  // Each spec serves its own identity API on the port the web app calls.
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3095",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: "pnpm --filter @doxa/web start -p 3095",
    cwd: process.cwd(),
    url: "http://127.0.0.1:3095",
    env: {
      DEMO_MODE: "true",
      DEMO_PASSWORD: "synthetic",
      DOXA_GUIDE_TOKEN: "test-only",
      DOXA_ASSISTANT_TOKEN: "test-only",
    },
  },
});
