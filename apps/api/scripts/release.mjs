#!/usr/bin/env node
/**
 * Production release step — safe to run on every deploy, never destructive.
 *
 *   1. Ensure the least-privilege runtime roles exist (shikkhadesk_app: RLS applies;
 *      shikkhadesk_control: BYPASSRLS, no DDL) with the passwords from APP_DATABASE_URL /
 *      CONTROL_DATABASE_URL. Must happen BEFORE migrations: migrations grant to these roles.
 *   2. prisma migrate deploy  (applies pending migrations only; never resets).
 *   3. Verify the runtime roles actually received their grants (fail closed otherwise).
 *   4. Optional demo seed (SEED_DEMO=true): layered, inserts only what is missing.
 *
 * Env: DATABASE_URL (schema owner, DIRECT / non-pooled connection), APP_DATABASE_URL,
 *      CONTROL_DATABASE_URL, optional SEED_DEMO / SEED_DEMO_PASSWORD / SEED_SUPERADMIN_EMAIL.
 * Run: `pnpm db:deploy` (repo root) · `node scripts/release.mjs` · `docker-entrypoint.sh release`.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import pg from "pg";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const log = (m) => console.log(`[release] ${m}`);
const fail = (m) => {
  console.error(`[release] ✗ ${m}`);
  process.exit(1);
};

const ROLES = {
  shikkhadesk_app: { url: "APP_DATABASE_URL", attrs: "LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE" },
  shikkhadesk_control: { url: "CONTROL_DATABASE_URL", attrs: "LOGIN NOSUPERUSER BYPASSRLS NOCREATEDB NOCREATEROLE" },
};

function credentials(envName, expectedRole) {
  const raw = process.env[envName];
  if (!raw) fail(`${envName} is not set`);
  const u = new URL(raw);
  // Supabase's pooler spells users as <role>.<project-ref>.
  const user = decodeURIComponent(u.username).split(".")[0];
  if (user !== expectedRole) fail(`${envName} must connect as "${expectedRole}" (got "${user}") — the migrations grant to that role name`);
  const password = decodeURIComponent(u.password);
  if (password.length < 24) fail(`${envName}: use a long random password (openssl rand -hex 32)`);
  return password;
}

async function ensureRoles(db) {
  const me = (await db.query(`SELECT current_user AS name, rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname = current_user`)).rows[0];
  log(`connected as ${me.name} (superuser=${me.rolsuper}, bypassrls=${me.rolbypassrls}, createrole=${me.rolcreaterole})`);
  // Tables use FORCE ROW LEVEL SECURITY: the owner seeds and verifies data across tenants.
  if (!me.rolsuper && !me.rolbypassrls) {
    fail(`the schema owner "${me.name}" needs BYPASSRLS (Neon: the default *_owner role has it; Supabase: use "postgres"). Or run: ALTER ROLE ${me.name} BYPASSRLS; as an admin.`);
  }
  const database = (await db.query("SELECT current_database() AS d")).rows[0].d;
  for (const [role, { url, attrs }] of Object.entries(ROLES)) {
    const password = credentials(url, role);
    const exists = (await db.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role])).rowCount > 0;
    const verb = exists ? "ALTER" : "CREATE";
    // DDL can't take bind parameters: let Postgres quote the identifier and the literal.
    // On ALTER only the password is set (re-stating attributes like NOSUPERUSER needs a superuser);
    // attributes are verified below instead.
    const template = exists ? "ALTER ROLE %I PASSWORD %L" : `CREATE ROLE %I ${attrs} PASSWORD %L`;
    const sql = (await db.query("SELECT format($3::text, $1::text, $2::text) AS sql", [role, password, template])).rows[0].sql;
    try {
      await db.query(sql);
    } catch (e) {
      fail(`${verb} ROLE ${role} failed: ${e.message}. The owner needs CREATEROLE${role === "shikkhadesk_control" ? " and BYPASSRLS" : ""}.`);
    }
    const grant = (await db.query(`SELECT format('GRANT CONNECT ON DATABASE %I TO %I', $1::text, $2::text) AS sql`, [database, role])).rows[0].sql;
    await db.query(grant);
    const r = (await db.query("SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = $1", [role])).rows[0];
    const wantBypass = role === "shikkhadesk_control";
    if (r.rolsuper || r.rolbypassrls !== wantBypass || !r.rolcanlogin) {
      fail(`role ${role} has unsafe attributes (superuser=${r.rolsuper}, bypassrls=${r.rolbypassrls}, login=${r.rolcanlogin}); expected ${attrs}`);
    }
    log(`${exists ? "updated password of" : "created"} role ${role}`);
  }
}

async function verifyGrants(db) {
  const checks = [
    ["shikkhadesk_app", "students", "SELECT"],
    ["shikkhadesk_app", "export_jobs", "INSERT"],
    ["shikkhadesk_control", "refresh_tokens", "SELECT"],
  ];
  for (const [role, table, priv] of checks) {
    const ok = (await db.query("SELECT has_table_privilege($1, $2, $3) AS ok", [role, table, priv])).rows[0].ok;
    if (!ok) {
      fail(`${role} lacks ${priv} on ${table}. The roles were probably created AFTER the migrations ran: ` + "restore grants by re-running the GRANT blocks of the migrations, or deploy into a fresh database.");
    }
  }
  log("runtime role grants verified");
}

function run(cmd, args, extraEnv = {}) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", env: { ...process.env, ...extraEnv } });
  if (r.status !== 0) fail(`${cmd} ${args.join(" ")} exited with ${r.status}`);
}

const ownerUrl = process.env.DATABASE_URL;
if (!ownerUrl) fail("DATABASE_URL (schema owner, direct connection) is not set");
if (/-pooler\.|pgbouncer=true|:6543\//.test(ownerUrl)) {
  log("warning: DATABASE_URL looks like a POOLED connection — migrations need the direct (non-pooled) URL");
}

const db = new pg.Client({ connectionString: ownerUrl });
await db.connect();
try {
  await ensureRoles(db);
} finally {
  await db.end();
}

log("applying migrations (prisma migrate deploy)…");
run(join(root, "node_modules/.bin/prisma"), ["migrate", "deploy"]);

const check = new pg.Client({ connectionString: ownerUrl });
await check.connect();
try {
  await verifyGrants(check);
} finally {
  await check.end();
}

if (process.env.SEED_DEMO === "true") {
  log("seeding demo data (only what is missing)…");
  run(join(root, "node_modules/.bin/tsx"), ["prisma/seed.ts"]);
} else {
  log("demo seed skipped (set SEED_DEMO=true to create demo tenants and accounts)");
}
log("✓ release complete");
