import { spawn } from "node:child_process";

const {
  SUPABASE_SERVICE_ROLE_KEY,
  DATABASE_URL,
  DEMO_MODE,
  DEMO_PASSWORD,
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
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
    {},
  );
  run(
    "pnpm",
    [
      "--filter",
      "@doxa/web",
      process.argv.includes("--production") ? "start" : "dev",
    ],
    { ...auth, DEMO_MODE, DEMO_PASSWORD },
  );
}
