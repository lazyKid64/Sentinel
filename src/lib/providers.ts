import "server-only";

// ---------------------------------------------------------------------------
// Provider config – discriminated union on `kind`.
// The "simulated" variant is defined now so later code that switches on `kind`
// will get a compile error if it forgets to handle it.
// ---------------------------------------------------------------------------

export type ProviderConfig =
  | {
      name: string;
      kind: "http";
      /** Endpoint URL, or null when its API key is not configured. */
      url: string | null;
      /** Env var holding the API key, when one is required. */
      keyEnv?: string;
    }
  | { name: string; kind: "simulated" };

export type HttpProviderConfig = Extract<ProviderConfig, { kind: "http" }>;

/**
 * Exhaustive-switch helper: call this in the `default` branch of a switch on
 * `ProviderConfig["kind"]`.  If a variant is ever added without updating the
 * switch, TypeScript will raise a compile error here.
 */
export function assertNever(x: never): never {
  throw new Error(`Unhandled provider kind: ${String(x)}`);
}

/**
 * Build a keyed endpoint URL, or null when the key is missing — so we never
 * call `.../v2/undefined` and report a confusing upstream error.
 */
function keyed(base: string, keyEnv: string): string | null {
  const key = process.env[keyEnv]?.trim();
  return key ? base + key : null;
}

// ---------------------------------------------------------------------------
// Provider list — authoritative, do not modify without verifying endpoints.
// ---------------------------------------------------------------------------

export const PROVIDERS: readonly ProviderConfig[] = [
  {
    name: "PublicNode",
    kind: "http",
    url: "https://ethereum-rpc.publicnode.com",
  },
  {
    name: "Alchemy",
    kind: "http",
    url: keyed("https://eth-mainnet.g.alchemy.com/v2/", "ALCHEMY_API_KEY"),
    keyEnv: "ALCHEMY_API_KEY",
  },
  {
    name: "Infura",
    kind: "http",
    url: keyed("https://mainnet.infura.io/v3/", "INFURA_API_KEY"),
    keyEnv: "INFURA_API_KEY",
  },
  {
    name: "Demo Node (simulated)",
    kind: "simulated",
  },
];

/** URL of the first configured real provider (used for one-off lookups). */
export function firstConfiguredRpcUrl(): string | null {
  for (const p of PROVIDERS) {
    if (p.kind === "http" && p.url) return p.url;
  }
  return null;
}

/** All configured secrets, for redacting them out of error messages. */
export function providerSecrets(): string[] {
  return PROVIDERS.flatMap((p) =>
    p.kind === "http" && p.keyEnv ? [process.env[p.keyEnv]?.trim() ?? ""] : [],
  ).filter(Boolean);
}
