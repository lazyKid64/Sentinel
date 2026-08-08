// ---------------------------------------------------------------------------
// scripts/verify-providers.ts
//
// Standalone Node script — NOT run by Next.js, so .env.local is NOT loaded
// automatically.  We must load it ourselves BEFORE reading process.env.
// ---------------------------------------------------------------------------

import { config } from "dotenv";
config({ path: ".env.local" });

// ---- types (inlined to avoid importing server-only module) ----------------

type HttpProvider = {
  name: string;
  kind: "http";
  url: string;
  requiresKey: boolean;
};

// ---- provider list (duplicated from src/lib/providers.ts so this script   --
// ---- never imports a file guarded by `server-only`, which would blow up   --
// ---- outside the Next.js build pipeline)                                   --

const PROVIDERS: HttpProvider[] = [
  {
    name: "PublicNode",
    kind: "http",
    url: "https://ethereum-rpc.publicnode.com",
    requiresKey: false,
  },
  {
    name: "Alchemy",
    kind: "http",
    url:
      "https://eth-mainnet.g.alchemy.com/v2/" +
      (process.env.ALCHEMY_API_KEY ?? ""),
    requiresKey: true,
  },
  {
    name: "Infura",
    kind: "http",
    url:
      "https://mainnet.infura.io/v3/" +
      (process.env.INFURA_API_KEY ?? ""),
    requiresKey: true,
  },
];

// ---------------------------------------------------------------------------

async function verifyProvider(provider: HttpProvider): Promise<void> {
  const tag = `[${provider.name}]`.padEnd(14);

  // Warn if a key-requiring provider has no key loaded
  if (provider.requiresKey) {
    const envVar =
      provider.name === "Infura" ? "INFURA_API_KEY" : "ALCHEMY_API_KEY";
    if (!process.env[envVar]) {
      console.warn(
        `${tag} ⚠  ${envVar} is not set — skipping (this does NOT mean the provider is broken).`
      );
      return;
    }
  }

  try {
    const res = await fetch(provider.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "eth_blockNumber",
        params: [],
        id: 1,
      }),
    });

    if (!res.ok) {
      console.error(`${tag} ✗  HTTP ${res.status} ${res.statusText}`);
      return;
    }

    const json = (await res.json()) as {
      result?: string;
      error?: { code: number; message: string };
    };

    if (json.error) {
      console.error(
        `${tag} ✗  RPC error: ${json.error.code} — ${json.error.message}`
      );
      return;
    }

    if (!json.result) {
      console.error(`${tag} ✗  No 'result' field in response`);
      return;
    }

    const blockNumber = parseInt(json.result, 16);
    console.log(`${tag} ✓  HTTP 200 — block ${blockNumber}`);
  } catch (err) {
    console.error(
      `${tag} ✗  Fetch failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

async function main() {
  console.log("═══════════════════════════════════════════════════");
  console.log("  Sentinel — RPC Provider Verification");
  console.log("═══════════════════════════════════════════════════");
  console.log(`  Time:  ${new Date().toISOString()}`);
  console.log(
    `  Keys:  ALCHEMY_API_KEY ${process.env.ALCHEMY_API_KEY ? "is SET" : "is NOT set"}`
  );
  console.log(
    `         INFURA_API_KEY  ${process.env.INFURA_API_KEY ? "is SET" : "is NOT set"}`
  );
  console.log("═══════════════════════════════════════════════════\n");

  await Promise.all(PROVIDERS.map(verifyProvider));

  console.log("\n  Done. Remove any provider marked ✗ from src/lib/providers.ts");
}

main();
