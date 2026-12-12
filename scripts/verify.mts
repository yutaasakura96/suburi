// Start Suburi on disposable data, drive it like a user, keep the evidence. The
// `verify-suburi` skill (.claude/skills/verify-suburi/) is the guide; this is the part that never
// needs judgment.
//
//   npm run verify -- up [--seed synthetic] [--keep] [--no-build]
//   npm run verify -- doctor
//   npm run verify -- drive <path> [--label before|after|…] [--script <journey.ts>] [--viewport 1440x900] [--allow <regex>]
//   npm run verify -- down
//
// A production build (`next start`) on port 3101, against its own database, `suburi_verify`, on the
// docker-compose Postgres (localhost:5433). Apart from `next dev` (3000) and the e2e build (3100).
// Every secret and key is a placeholder. Audio goes to e2e/mock-s3.ts. Model calls go to a closed
// local port and fail, so nothing reaches OpenAI and nothing is spent. `.env.local` may name Neon,
// which can hold the real CV: none of it reaches this server, and the guard below refuses any
// database but a local `suburi_verify` before anything connects.
//
// Evidence goes to .verify/evidence/<time>-<page>/ (gitignored) and survives `down`.

import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(import.meta.dirname, "..");
const STATE = join(ROOT, ".verify");
const PID_FILE = join(STATE, "server.pid");
const LOG_FILE = join(STATE, "server.log");
const SESSION_FILE = join(STATE, "storage-state.json");
const EVIDENCE = join(STATE, "evidence");

const PORT = 3101;
const ORIGIN = `http://localhost:${PORT}`;
const DATABASE = "suburi_verify";
/** Overridable only to prove the guard; it must still name a local suburi_verify. */
const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? `postgresql://suburi:suburi@localhost:5433/${DATABASE}`;
const MOCK_S3_PORT = 3198; // e2e/database.ts; startMockS3 listens here
/** Nothing listens here: a model call fails at once instead of reaching OpenAI. */
const CLOSED_OPENAI = "http://localhost:3197/v1";
/** Invented. The session hook refuses anyone but ALLOWED_EMAIL, so the server gets this one too. */
const EMAIL = "verify@example.invalid";
const DESKTOP = { width: 1440, height: 900 };

/** The whole environment of the verify server and of every app module this script loads. */
const SERVER_ENV: Record<string, string> = {
  DATABASE_URL,
  DATABASE_URL_UNPOOLED: DATABASE_URL,
  BETTER_AUTH_SECRET: "verify-placeholder-secret-0123456789-abcdefgh",
  BETTER_AUTH_URL: ORIGIN,
  GOOGLE_CLIENT_ID: "verify-not-a-real-client",
  GOOGLE_CLIENT_SECRET: "verify-not-a-real-secret",
  ALLOWED_EMAIL: EMAIL,
  OPENAI_API_KEY: "verify-not-a-real-key",
  OPENAI_BASE_URL: CLOSED_OPENAI,
  AWS_ACCESS_KEY_ID: "verify-not-a-real-id",
  AWS_SECRET_ACCESS_KEY: "verify-not-a-real-secret",
  AWS_REGION: "ap-northeast-1",
  S3_BUCKET: "verify-not-a-real-bucket",
  S3_PREFIX: "dev/",
  S3_ENDPOINT: `http://localhost:${MOCK_S3_PORT}`,
};
// The keys this server must never inherit from the shell or from .env.local.
const STRIPPED = ["SENTRY_DSN", "NEXT_PUBLIC_SENTRY_DSN", "SENTRY_AUTH_TOKEN", "CRON_SECRET", "BACKUP_AWS_ACCESS_KEY_ID", "BACKUP_AWS_SECRET_ACCESS_KEY", "VERCEL", "VERCEL_ENV"];

const [command, ...rest] = process.argv.slice(2);
const { values, positionals } = parseArgs({
  args: rest,
  allowPositionals: true,
  options: {
    seed: { type: "string" },
    keep: { type: "boolean", default: false },
    "no-build": { type: "boolean", default: false },
    label: { type: "string", default: "shot" },
    script: { type: "string" },
    viewport: { type: "string" },
    // A response the app gives on purpose, e.g. `--allow "401 GET .*/api/foo$"`.
    allow: { type: "string", multiple: true, default: [] },
  },
});

function fail(message: string): never {
  console.error(`verify: ${message}`);
  process.exit(1);
}

/** The one database this script may drop: a local suburi_verify, checked before any connection. */
function assertVerifyDatabase(url: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    fail("the verify database URL is not a URL.");
  }
  const name = parsed.pathname.replace(/^\//, "");
  if (!["localhost", "127.0.0.1"].includes(parsed.hostname)) {
    fail(`refusing ${parsed.hostname}: verify only touches the local Postgres, never Neon.`);
  }
  if (name !== DATABASE) fail(`refusing database "${name}": verify only ever touches ${DATABASE}.`);
  if (parsed.search) fail("refusing a database URL with parameters, which can override its address.");
}

function serverPid(): number | null {
  if (!existsSync(PID_FILE)) return null;
  const pid = Number(readFileSync(PID_FILE, "utf8"));
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

function portFree(port: number): Promise<boolean> {
  return new Promise((done) => {
    const probe = createServer()
      .once("error", () => done(false))
      .once("listening", () => probe.close(() => done(true)))
      .listen(port, "localhost");
  });
}

function sessionCookie(): string | null {
  if (!existsSync(SESSION_FILE)) return null;
  const state = JSON.parse(readFileSync(SESSION_FILE, "utf8")) as { cookies: { name: string; value: string }[] };
  return state.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}

async function get(path: string, cookie?: string) {
  return fetch(new URL(path, ORIGIN), {
    redirect: "manual",
    headers: cookie ? { cookie } : {},
    signal: AbortSignal.timeout(15_000),
  });
}

/** Every problem with the running instance; empty means it is worth driving. */
async function diagnose(): Promise<string[]> {
  const problems: string[] = [];
  if (serverPid() === null) problems.push(`no server started by verify is running (${PID_FILE}). Run \`npm run verify -- up\`.`);
  try {
    const signIn = await get("/sign-in");
    if (signIn.status !== 200) problems.push(`GET /sign-in answered ${signIn.status}, not 200.`);
    const anonymous = await get("/");
    const location = anonymous.headers.get("location") ?? "";
    if (anonymous.status < 300 || anonymous.status >= 400 || !location.includes("/sign-in")) {
      problems.push(`GET / without a session answered ${anonymous.status} ${location}, not a redirect to /sign-in.`);
    }
    const cookie = sessionCookie();
    if (!cookie) problems.push(`no session at ${SESSION_FILE}.`);
    else {
      const signedIn = await get("/", cookie);
      const to = signedIn.headers.get("location") ?? "";
      if (to.includes("/sign-in")) problems.push("GET / with the verify session still redirects to /sign-in.");
    }
  } catch (error) {
    problems.push(`${ORIGIN} does not answer: ${(error as Error).message}`);
  }
  return problems;
}

async function up() {
  assertVerifyDatabase(DATABASE_URL); // first: before anything can connect
  if (serverPid() !== null) fail("a verify server is already running. Run `npm run verify -- down` first.");
  for (const port of [PORT, MOCK_S3_PORT]) {
    if (!(await portFree(port))) fail(`port ${port} is in use (is \`npm run test:e2e\` running?).`);
  }
  mkdirSync(STATE, { recursive: true });
  const started = Date.now();

  // App modules read their config from process.env when first loaded: give them only verify's.
  for (const key of STRIPPED) delete process.env[key];
  Object.assign(process.env, SERVER_ENV);
  const { Client } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { eq } = await import("drizzle-orm");

  if (!values.keep) {
    const admin = new Client({ connectionString: DATABASE_URL.replace(`/${DATABASE}`, "/postgres") });
    await admin.connect();
    try {
      await admin.query(`drop database if exists ${DATABASE} with (force)`);
      await admin.query(`create database ${DATABASE}`);
    } finally {
      await admin.end();
    }
  }

  const db = drizzle(DATABASE_URL);
  try {
    if (!values.keep) {
      await migrate(db, { migrationsFolder: join(ROOT, "db/migrations") });
      console.log(`verify: ${DATABASE} rebuilt from the migrations`);
    }
    const { seedUser } = await import("../db/seed.ts");
    const { users } = await import("../db/schema.ts");
    await seedUser(db, EMAIL);
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, EMAIL));
    if (values.seed === "synthetic") await seedSynthetic(db, user.id);
    else if (values.seed) fail(`unknown seed "${values.seed}"; the only one is "synthetic".`);

    const { createAuth } = await import("../lib/auth/auth.ts");
    const { mintSessionCookie } = await import("../lib/auth/test/session.ts");
    const cookie = await mintSessionCookie(createAuth({ db, transaction: true }), user.id);
    const state = {
      cookies: [
        {
          name: cookie.name,
          value: cookie.value,
          domain: "localhost",
          path: "/",
          expires: Math.floor(cookie.expires.getTime() / 1000),
          httpOnly: true,
          secure: true,
          sameSite: "Lax",
        },
      ],
      origins: [],
    };
    writeFileSync(SESSION_FILE, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    console.log(`verify: signed in as ${EMAIL}`);
  } finally {
    await db.$client.end();
  }

  if (!values["no-build"]) {
    console.log("verify: building (next build)…");
    execFileSync("npm", ["run", "build"], { cwd: ROOT, stdio: "inherit", env: serverEnv() });
  }

  const log = openSync(LOG_FILE, "w");
  const server = spawn(
    process.execPath,
    ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--import", "./scripts/resolve-ts.mts", "scripts/verify.mts", "serve"],
    { cwd: ROOT, detached: true, stdio: ["ignore", log, log], env: serverEnv() },
  );
  server.unref();
  writeFileSync(PID_FILE, String(server.pid));

  const deadline = Date.now() + 120_000;
  let problems = ["not checked yet"];
  while (Date.now() < deadline) {
    problems = await diagnose();
    if (problems.length === 0) break;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  if (problems.length) {
    for (const p of problems) console.error(`verify: ${p}`);
    fail(`the server did not become usable in 120s. Log: ${LOG_FILE}. Run \`npm run verify -- down\` before retrying.`);
  }
  console.log(`verify: ready at ${ORIGIN} in ${Math.round((Date.now() - started) / 1000)}s (pid ${server.pid})`);
}

/** process.env without the stripped keys, with verify's on top. */
function serverEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...SERVER_ENV, NODE_ENV: "production" };
  for (const key of STRIPPED) delete env[key];
  return env;
}

/** The synthetic record Neon `develop` is seeded with (scripts/seed-develop.mts), for the verify user. */
async function seedSynthetic(db: import("drizzle-orm/node-postgres").NodePgDatabase, userId: string) {
  const { seedSyntheticCv } = await import("../db/seed-cv.ts");
  const q = await import("../db/seed-questions.ts");
  const { seedSyntheticResearch } = await import("../db/seed-research.ts");
  const { SYNTHETIC_PROGRESS_ROUNDS, seedSyntheticRounds } = await import("../db/seed-rounds.ts");
  for (const language of ["ja", "en"] as const) await db.transaction((tx) => seedSyntheticCv(tx, userId, language));
  await q.seedRubrics(db);
  await q.seedSetPieces(db, userId);
  await q.seedSyntheticQuestions(db, userId);
  await q.seedSetPieceEnglish(db, userId);
  await q.seedSyntheticEnglish(db, userId);
  await db.transaction((tx) => seedSyntheticRounds(tx, userId));
  await db.transaction((tx) => seedSyntheticRounds(tx, userId, SYNTHETIC_PROGRESS_ROUNDS));
  await seedSyntheticResearch(db, userId);
  console.log("verify: synthetic record seeded (CVs, questions, rounds, research)");
}

/** Runs detached under `up`: the mock S3 and `next start`, stopped together by `down`. */
async function serve() {
  const { startMockS3 } = await import("../e2e/mock-s3.ts");
  const s3 = await startMockS3();
  const next = spawn("npx", ["next", "start", "-p", String(PORT), "-H", "localhost"], { cwd: ROOT, stdio: "inherit", env: serverEnv() });
  const stop = async () => {
    next.kill("SIGTERM");
    await s3.close();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  next.on("exit", async (code) => {
    await s3.close();
    process.exit(code ?? 1);
  });
}

async function doctor() {
  const problems = await diagnose();
  if (problems.length) {
    for (const p of problems) console.error(`doctor: ${p}`);
    process.exit(1);
  }
  console.log(`doctor: ok — ${ORIGIN}, server pid ${serverPid()}, session valid`);
}

async function drive() {
  const path = positionals[0] ?? fail("drive needs a path, for example `drive /home`.");
  const target = new URL(path, ORIGIN);
  // The target check: only this instance, never another origin or a real browser profile.
  if (target.origin !== ORIGIN) fail(`refusing ${target.origin}: drive only targets ${ORIGIN}.`);
  const problems = await diagnose();
  if (problems.length) fail(`doctor failed, not driving:\n  ${problems.join("\n  ")}`);

  let viewport = DESKTOP;
  if (values.viewport) {
    const [width, height] = values.viewport.split("x").map(Number);
    if (!width || !height) fail(`--viewport wants WIDTHxHEIGHT, got "${values.viewport}".`);
    viewport = { width, height };
  }
  const slug = target.pathname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "root";
  const dir = join(EVIDENCE, `${new Date().toISOString().replace(/[:.]/g, "-")}-${slug}`);
  mkdirSync(dir, { recursive: true });

  const { chromium } = await import("@playwright/test");
  // The fake microphone the e2e suite uses (playwright.config.ts), so the round's recorder works.
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  // A new context per drive: nothing (viewport, cookies, tabs) carries over from the last one.
  const context = await browser.newContext({ baseURL: ORIGIN, viewport, storageState: SESSION_FILE, permissions: ["microphone"] });
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];
  page.on("console", (m) => m.type() === "error" && !m.text().startsWith("Failed to load resource") && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("response", (r) => r.status() >= 400 && failedRequests.push(`${r.status()} ${r.request().method()} ${r.url()}`));
  page.on("requestfailed", (r) => {
    // Next.js prefetches every visible <Link> (`?_rsc=`) and cancels them when the page closes or
    // moves on. A cancelled prefetch is not a failure; a failed one is still recorded.
    if (r.failure()?.errorText === "net::ERR_ABORTED" && new URL(r.url()).searchParams.has("_rsc")) return;
    failedRequests.push(`failed ${r.method()} ${r.url()}: ${r.failure()?.errorText}`);
  });

  let journeyError: string | null = null;
  try {
    await page.goto(target.pathname + target.search);
    await page.waitForLoadState("networkidle");
    if (values.script) {
      const journey = (await import(pathToFileURL(resolve(values.script)).href)) as {
        default: (page: import("@playwright/test").Page, evidence: { dir: string; label: string }) => Promise<void>;
      };
      await journey.default(page, { dir, label: values.label! });
      await page.waitForLoadState("networkidle");
    }
  } catch (error) {
    journeyError = (error as Error).message;
  }

  await page.screenshot({ path: join(dir, `${values.label}.png`), fullPage: true });
  writeFileSync(join(dir, `${values.label}.aria.txt`), await page.locator("body").ariaSnapshot().catch(() => ""));
  const allowed = (values.allow ?? []).map((pattern) => new RegExp(pattern));
  const unexpected = failedRequests.filter((line) => !allowed.some((re) => re.test(line)));
  const report = {
    path: target.pathname + target.search,
    finalUrl: page.url(),
    title: await page.title(),
    label: values.label,
    viewport,
    script: values.script ?? null,
    journeyError,
    consoleErrors,
    pageErrors,
    failedRequests,
    allowed: values.allow,
  };
  writeFileSync(join(dir, `${values.label}.json`), `${JSON.stringify(report, null, 2)}\n`);
  await browser.close();

  const issues = [journeyError, ...consoleErrors, ...pageErrors, ...unexpected].filter(Boolean);
  console.log(`drive: ${report.path} → ${report.finalUrl} at ${viewport.width}x${viewport.height}`);
  console.log(`drive: evidence ${dir}`);
  if (issues.length) {
    for (const issue of issues) console.error(`drive: ${issue}`);
    process.exit(1);
  }
  console.log("drive: no journey, console, page or network errors");
}

function down() {
  const pid = serverPid();
  rmSync(PID_FILE, { force: true });
  if (pid === null) {
    console.log("down: no verify server running");
    return;
  }
  // Never on the LAN: -H localhost above.
  // The whole group `up` started (this script's serve, npx, next, the mock S3), by pid, never by name.
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    process.kill(pid, "SIGTERM");
  }
  console.log(`down: stopped pid ${pid}; evidence kept in ${EVIDENCE}`);
}

const commands: Record<string, () => unknown> = { up, doctor, drive, down, serve };
const run = command ? commands[command] : undefined;
if (!run) fail("usage: npm run verify -- <up|doctor|drive|down>. See .claude/skills/verify-suburi/SKILL.md.");
await run();
if (command !== "serve") process.exit(0);
