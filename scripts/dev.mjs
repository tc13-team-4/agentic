import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";

const {
  SUPABASE_SERVICE_ROLE_KEY,
  DATABASE_URL,
  DEMO_MODE,
  DEMO_PASSWORD,
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  QWEN_CHAT_URL,
  QWEN_MODEL,
  QWEN_TIMEOUT_SECONDS,
  QWEN_API_KEY,
  DOXA_GUIDE_TOKEN,
  DOXA_ASSISTANT_TOKEN,
  ...base
} = process.env;
if (
  !DATABASE_URL ||
  !SUPABASE_URL ||
  !SUPABASE_PUBLISHABLE_KEY ||
  (DEMO_MODE === "true" && !DEMO_PASSWORD)
) {
  throw Error("Fill in .env using .env.example before starting Doxa Hire.");
}
const auth = { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY };
const guide =
  DEMO_MODE === "true" && QWEN_CHAT_URL && QWEN_MODEL && QWEN_API_KEY
    ? { DOXA_GUIDE_TOKEN: randomUUID() }
    : {};
// Status answers work without Qwen, so this does not depend on its settings.
const assistant =
  DEMO_MODE === "true" ? { DOXA_ASSISTANT_TOKEN: randomUUID() } : {};
const services = [];
function run(command, args, env) {
  const child = spawn(command, args, {
    env: { ...base, ...env },
    stdio: "inherit",
    detached: true,
  });
  services.push(child);
  child.on("error", (err) => {
    console.error(err.message);
    stop(1);
  });
  child.on("exit", (code) => stop(code ?? 1));
}
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of services) {
    if (child.pid && child.exitCode === null && !child.signalCode)
      process.kill(-child.pid, "SIGTERM");
  }
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(0));
if (process.argv.includes("--non-demo")) {
  run("pnpm", ["--filter", "@doxa/web", "start", "-p", "3010"], {
    ...auth,
    DEMO_MODE: "false",
    DEMO_PASSWORD,
  });
} else {
  run("cargo", ["run", "--manifest-path", "services/api/Cargo.toml"], {
    ...auth,
    DATABASE_URL,
  });
  run(
    "uv",
    [
      "run",
      "--directory",
      "services/ai",
      "uvicorn",
      "main:app",
      "--port",
      "8000",
    ],
    {
      ...guide,
      ...assistant,
      QWEN_CHAT_URL,
      QWEN_API_KEY,
      QWEN_MODEL,
      QWEN_TIMEOUT_SECONDS,
    },
  );
  run(
    "pnpm",
    [
      "--filter",
      "@doxa/web",
      process.argv.includes("--production") ? "start" : "dev",
    ],
    { ...auth, ...guide, ...assistant, DEMO_MODE, DEMO_PASSWORD },
  );
}
