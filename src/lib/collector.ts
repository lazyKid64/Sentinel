import "server-only";

// ---------------------------------------------------------------------------
// lib/collector.ts — Persists snapshots for history.
//
// Called two ways:
//  • opportunistically, via `after()` in the live API routes, whenever
//    someone has the dashboard open (deduped to one row per minute);
//  • on a schedule, via GET /api/collect, so history keeps filling when
//    nobody is watching.
// ---------------------------------------------------------------------------

import { createPublicClient, http, hexToString, type Hex } from "viem";
import { mainnet } from "viem/chains";
import { checkAllProviders, type DivergenceSnapshot } from "./divergence";
import { firstConfiguredRpcUrl } from "./providers";
import { computeRelayStatus, type RelayComputation } from "./relays";
import {
  recordRelayStatus,
  recordRpcSnapshot,
  saveBuilderLabel,
  storageKind,
} from "./store";

/** New builder pubkeys to resolve per run (one RPC call each). */
const LABELS_PER_RUN = 8;

/** Decode block extraData into a readable builder name, or "" if it isn't text. */
export function decodeExtraData(extra: Hex): string {
  let text: string;
  try {
    text = hexToString(extra);
  } catch {
    return "";
  }
  // Keep printable ASCII only; many builders pad or embed binary.
  const clean = text.replace(/[^\x20-\x7e]/g, "").trim();
  return clean.length >= 3 ? clean.slice(0, 48) : "";
}

let resolving = false;

export async function resolveBuilderLabels(
  samples: RelayComputation["builderSamples"],
): Promise<number> {
  const url = firstConfiguredRpcUrl();
  if (!url || samples.length === 0 || resolving) return 0;
  resolving = true;
  try {
    return await resolveWith(url, samples);
  } finally {
    resolving = false;
  }
}

async function resolveWith(
  url: string,
  samples: RelayComputation["builderSamples"],
): Promise<number> {
  const client = createPublicClient({ chain: mainnet, transport: http(url, { timeout: 5_000 }) });
  let resolved = 0;
  for (const s of samples.slice(0, LABELS_PER_RUN)) {
    try {
      const block = await client.getBlock({ blockNumber: BigInt(s.blockNumber) });
      // Store "" too, so unlabeled builders aren't re-queried every run;
      // the UI then falls back to the short pubkey.
      await saveBuilderLabel(s.pubkey, decodeExtraData(block.extraData));
      resolved++;
    } catch {
      // Transient RPC failure — try again next run.
    }
  }
  return resolved;
}

export async function persistRpc(snapshot: DivergenceSnapshot) {
  await recordRpcSnapshot(snapshot);
}

export async function persistRelays(computation: RelayComputation) {
  await recordRelayStatus(computation.status);
  await resolveBuilderLabels(computation.builderSamples);
}

/** Take fresh readings and store them. Used by /api/collect. */
export async function collectNow() {
  const [rpc, relays] = await Promise.all([checkAllProviders(), computeRelayStatus()]);
  await Promise.all([persistRpc(rpc), persistRelays(relays)]);
  return {
    storage: storageKind(),
    timestamp: Date.now(),
    providers: rpc.providers.filter((p) => p.kind === "http" && p.status !== "disabled").length,
    relayWindowBlocks: relays.status.totalBlocks,
    relaysResponding: relays.status.relays.filter((r) => !r.error).length,
  };
}
