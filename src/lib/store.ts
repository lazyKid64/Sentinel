import "server-only";

// ---------------------------------------------------------------------------
// lib/store.ts — Persistent snapshot storage.
//
// Uses real Postgres when DATABASE_URL is set (e.g. Neon / Supabase /
// Vercel Postgres).  Otherwise falls back to PGlite — Postgres compiled to
// WASM, running in-process and persisting to disk — so local development
// needs zero setup.  Both speak the same SQL.
//
// Samples are keyed by the minute they were taken in, so many browsers
// polling at once (or a cron hitting /api/collect) still record at most one
// row per provider per minute.
//
// Storage is best-effort: every public function logs and swallows errors so
// a database problem can never break the live dashboard.
// ---------------------------------------------------------------------------

import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { DivergenceSnapshot } from "./divergence";
import type { RelayStatusWire } from "./relayTypes";

export type StorageKind = "postgres" | "pglite";

type Db = {
  kind: StorageKind;
  query: <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;
};

/** How long samples are kept. */
export const RETENTION_DAYS = 35;

let dbPromise: Promise<Db> | null = null;

export function storageKind(): StorageKind {
  return process.env.DATABASE_URL?.trim() ? "postgres" : "pglite";
}

async function openDb(): Promise<Db> {
  const url = process.env.DATABASE_URL?.trim();
  let db: Db;

  if (url) {
    const { default: postgres } = await import("postgres");
    // prepare:false keeps it compatible with pooled (pgbouncer) URLs.
    const sql = postgres(url, {
      prepare: false,
      max: 3,
      idle_timeout: 20,
      connect_timeout: 10,
      onnotice: () => {},
    });
    db = {
      kind: "postgres",
      query: async <T,>(text: string, params: unknown[] = []) =>
        (await sql.unsafe(text, params as never[])) as unknown as T[],
    };
  } else {
    if (process.env.VERCEL) {
      console.warn(
        "[store] DATABASE_URL is not set — history is kept in /tmp and will be " +
          "lost whenever the serverless instance recycles. Set DATABASE_URL for real persistence.",
      );
    }
    const { PGlite } = await import("@electric-sql/pglite");
    const dir =
      process.env.PGLITE_DIR?.trim() ||
      (process.env.VERCEL
        ? "/tmp/sentinel-pglite" // only writable path on Vercel; ephemeral
        : path.join(process.cwd(), ".data", "pglite"));
    await mkdir(dir, { recursive: true }); // PGlite won't create parents
    const pg = await PGlite.create(dir);
    db = {
      kind: "pglite",
      query: async <T,>(text: string, params: unknown[] = []) =>
        (await pg.query<T>(text, params)).rows,
    };
  }

  await migrate(db);
  return db;
}

/** Shared connection; retried on the next call if opening failed. */
export function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = openDb().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS rpc_samples (
     minute      timestamptz NOT NULL,
     provider    text        NOT NULL,
     status      text        NOT NULL,
     block_number bigint,
     lag_blocks  integer,
     latency_ms  integer     NOT NULL,
     PRIMARY KEY (minute, provider)
   )`,
  `CREATE INDEX IF NOT EXISTS rpc_samples_provider_minute
     ON rpc_samples (provider, minute)`,
  `CREATE TABLE IF NOT EXISTS relay_samples (
     minute            timestamptz PRIMARY KEY,
     window_start_slot bigint,
     window_end_slot   bigint,
     total_blocks      integer NOT NULL,
     filtering_only    integer NOT NULL,
     neutral_only      integer NOT NULL,
     both_kinds        integer NOT NULL,
     not_via_monitored integer NOT NULL,
     filtering_share   double precision NOT NULL,
     relays_ok         integer NOT NULL,
     relays_total      integer NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS builder_labels (
     pubkey     text PRIMARY KEY,
     label      text NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,
];

async function migrate(db: Db) {
  for (const stmt of MIGRATIONS) await db.query(stmt);
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

// Per-instance short-circuit so frequent polls don't hit the DB every time.
let lastRpcMinute = -1;
let lastRelayMinute = -1;

const minuteOf = (ms: number) => Math.floor(ms / 60_000);

function warn(what: string, err: unknown) {
  console.warn(`[store] ${what} failed:`, err instanceof Error ? err.message : err);
}

/** Record one RPC snapshot (real, configured providers only). */
export async function recordRpcSnapshot(snapshot: DivergenceSnapshot): Promise<void> {
  const minute = minuteOf(snapshot.timestamp);
  if (minute === lastRpcMinute) return;

  const rows = snapshot.providers.filter(
    (p) => p.kind === "http" && p.status !== "disabled",
  );
  if (rows.length === 0) return;

  try {
    const db = await getDb();
    const params: unknown[] = [];
    const values = rows.map((p) => {
      params.push(
        new Date(minute * 60_000).toISOString(),
        p.providerName,
        p.status,
        p.blockNumber === null ? null : p.blockNumber.toString(),
        p.lagBlocks,
        Math.round(p.latencyMs),
      );
      const n = params.length;
      return `($${n - 5}::timestamptz, $${n - 4}, $${n - 3}, $${n - 2}::bigint, $${n - 1}::integer, $${n}::integer)`;
    });
    await db.query(
      `INSERT INTO rpc_samples (minute, provider, status, block_number, lag_blocks, latency_ms)
       VALUES ${values.join(", ")}
       ON CONFLICT (minute, provider) DO NOTHING`,
      params,
    );
    lastRpcMinute = minute;
    await maybePrune(db);
  } catch (err) {
    warn("recordRpcSnapshot", err);
  }
}

/** Record one relay window summary. */
export async function recordRelayStatus(status: RelayStatusWire): Promise<void> {
  const minute = minuteOf(status.timestamp);
  if (minute === lastRelayMinute) return;
  // Nothing measurable (every relay failed) — don't record a fake 0%.
  if (status.totalBlocks === 0) return;

  try {
    const db = await getDb();
    await db.query(
      `INSERT INTO relay_samples (minute, window_start_slot, window_end_slot, total_blocks,
         filtering_only, neutral_only, both_kinds, not_via_monitored, filtering_share,
         relays_ok, relays_total)
       VALUES ($1::timestamptz, $2::bigint, $3::bigint, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (minute) DO NOTHING`,
      [
        new Date(minute * 60_000).toISOString(),
        status.window?.startSlot ?? null,
        status.window?.endSlot ?? null,
        status.totalBlocks,
        status.filteringOnly,
        status.neutralOnly,
        status.both,
        status.notViaMonitored,
        status.filteringShare,
        status.relays.filter((r) => !r.error).length,
        status.relays.length,
      ],
    );
    lastRelayMinute = minute;
  } catch (err) {
    warn("recordRelayStatus", err);
  }
}

async function maybePrune(db: Db) {
  // Roughly once an hour per instance.
  if (Math.random() > 1 / 60) return;
  await db.query(
    `DELETE FROM rpc_samples WHERE minute < now() - ($1::integer * interval '1 day')`,
    [RETENTION_DAYS],
  );
  await db.query(
    `DELETE FROM relay_samples WHERE minute < now() - ($1::integer * interval '1 day')`,
    [RETENTION_DAYS],
  );
}

// ---------------------------------------------------------------------------
// Builder labels (pubkey → human name, decoded from block extraData)
// ---------------------------------------------------------------------------

export async function getBuilderLabels(pubkeys: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (pubkeys.length === 0) return out;
  try {
    const db = await getDb();
    const rows = await db.query<{ pubkey: string; label: string }>(
      `SELECT pubkey, label FROM builder_labels WHERE pubkey = ANY($1::text[])`,
      [pubkeys],
    );
    for (const r of rows) out.set(r.pubkey, r.label);
  } catch (err) {
    warn("getBuilderLabels", err);
  }
  return out;
}

export async function saveBuilderLabel(pubkey: string, label: string): Promise<void> {
  try {
    const db = await getDb();
    await db.query(
      `INSERT INTO builder_labels (pubkey, label, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (pubkey) DO UPDATE SET label = EXCLUDED.label, updated_at = now()`,
      [pubkey, label],
    );
  } catch (err) {
    warn("saveBuilderLabel", err);
  }
}
