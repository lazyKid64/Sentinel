// Force Next.js to always run this handler fresh — never serve a cached/static
// response.  Without this, depending on the Next.js version, the route can
// silently return frozen data instead of live snapshots.
export const dynamic = "force-dynamic";

import { checkAllProviders } from "@/lib/divergence";
import { providerSecrets } from "@/lib/providers";
import { after, NextResponse } from "next/server";
import { persistRpc } from "@/lib/collector";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Recursively convert bigint values to strings so the result is
 * JSON-serializable.  Numbers, nulls, and other primitives pass through.
 */
function serializeBigInts(obj: unknown): unknown {
  if (typeof obj === "bigint") return obj.toString();
  if (Array.isArray(obj)) return obj.map(serializeBigInts);
  if (obj !== null && typeof obj === "object") {
    return Object.fromEntries(
      Object.entries(obj).map(([k, v]) => [k, serializeBigInts(v)]),
    );
  }
  return obj;
}

/**
 * Strip API keys from any string that might contain them (e.g. viem error
 * messages that echo the full RPC URL).  We redact the actual env-var values
 * so even if the error message format changes, keys never leak.
 */
function redactKeys(str: string): string {
  const secrets = providerSecrets();

  let result = str;
  for (const secret of secrets) {
    result = result.replaceAll(secret, "[REDACTED]");
  }
  return result;
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

/**
 * GET /api/rpc-status
 *
 * Returns a single point-in-time divergence snapshot.
 * No counting, history, or classification — the browser is responsible
 * for accumulating snapshots and deriving health status.
 */
export async function GET() {
  try {
    const snapshot = await checkAllProviders();
    // Record for history once the response is sent (deduped per minute).
    after(() => persistRpc(snapshot));

    // Sanitize: ensure no API keys appear anywhere in the response body.
    // The ProviderSnapshot type deliberately omits URLs, but viem error
    // messages may include the full endpoint URL.
    const sanitized = {
      ...snapshot,
      providers: snapshot.providers.map((p) => ({
        ...p,
        error: p.error ? redactKeys(p.error) : undefined,
      })),
    };

    return NextResponse.json(serializeBigInts(sanitized));
  } catch (err) {
    // Safety net: checkAllProviders should never throw (it catches internally
    // per provider), but if it does, return a structured error — never an
    // unstructured 500 HTML page that would break the client JSON parser.
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[rpc-status] unhandled error:", msg);
    return NextResponse.json(
      { error: redactKeys(msg), timestamp: Date.now(), providers: [] },
      { status: 500 },
    );
  }
}
