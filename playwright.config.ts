import { defineConfig } from "@playwright/test";
import { loadEnvFile } from "node:process";

if (!process.env.PREVIEW_ONLY) loadEnvFile(".env");
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 90000,
  expect: { timeout: 15000 },
  use: {
    baseURL: "http://localhost:3000",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
});
