// ---------------------------------------------------------------------------
// scripts/verify-relays.ts
//
// Standalone Node script — loads .env.local explicitly (matching Prompt 1's
// dotenv pattern).  Fetches each relay endpoint and prints the raw response
// so we can confirm liveness and real JSON field names before writing parsers.
// ---------------------------------------------------------------------------

import { config } from "dotenv";
config({ path: ".env.local" });

const RELAYS = [
  {
    name: "Flashbots",
    url: "https://boost-relay.flashbots.net/relay/v1/data/bidtraces/proposer_payload_delivered?limit=50",
    compliant: true,
  },
  {
    name: "Ultra Sound",
    url: "https://relay.ultrasound.money/relay/v1/data/bidtraces/proposer_payload_delivered?limit=50",
    compliant: false,
  },
  {
    name: "Agnostic",
    url: "https://agnostic-relay.net/relay/v1/data/bidtraces/proposer_payload_delivered?limit=50",
    compliant: false,
  },
] as const;

async function verifyRelay(relay: (typeof RELAYS)[number]) {
  const tag = `[${relay.name}]`.padEnd(16);
  try {
    const res = await fetch(relay.url);
    console.log(`${tag} HTTP ${res.status} ${res.statusText}`);

    if (!res.ok) {
      const body = await res.text();
      console.error(`${tag} Body: ${body.slice(0, 300)}`);
      return;
    }

    const json = await res.json();

    if (!Array.isArray(json)) {
      console.error(`${tag} Response is not an array:`, typeof json);
      return;
    }

    console.log(`${tag} Array length: ${json.length}`);

    if (json.length > 0) {
      console.log(`${tag} First entry keys: ${Object.keys(json[0]).join(", ")}`);
      console.log(
        `${tag} First entry (raw):\n${JSON.stringify(json[0], null, 2)}`,
      );
    }
  } catch (err) {
    console.error(
      `${tag} Fetch failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function main() {
  console.log("═══════════════════════════════════════════════════");
  console.log("  Sentinel — Relay Endpoint Verification");
  console.log("═══════════════════════════════════════════════════");
  console.log(`  Time: ${new Date().toISOString()}`);
  console.log("═══════════════════════════════════════════════════\n");

  for (const relay of RELAYS) {
    await verifyRelay(relay);
    console.log(""); // blank line between relays
  }

  console.log("  Done. Confirm field names match before writing parsers.");
}

main();
