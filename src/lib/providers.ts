import "server-only";

// ---------------------------------------------------------------------------
// Provider config – discriminated union on `kind`.
// The "simulated" variant is defined now so later code that switches on `kind`
// will get a compile error if it forgets to handle it.
// ---------------------------------------------------------------------------

export type ProviderConfig =
  | { name: string; kind: "http"; url: string; requiresKey: boolean }
  | { name: string; kind: "simulated" };

/**
 * Exhaustive-switch helper: call this in the `default` branch of a switch on
 * `ProviderConfig["kind"]`.  If a variant is ever added without updating the
 * switch, TypeScript will raise a compile error here.
 */
export function assertNever(x: never): never {
  throw new Error(`Unhandled provider kind: ${String(x)}`);
}

// ---------------------------------------------------------------------------
// Provider list — authoritative, do not modify without verifying endpoints.
// ---------------------------------------------------------------------------

export const PROVIDERS: readonly ProviderConfig[] = [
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
      "https://eth-mainnet.g.alchemy.com/v2/" + process.env.ALCHEMY_API_KEY,
    requiresKey: true,
  },
  {
    name: "Infura",
    kind: "http",
    url:
      "https://mainnet.infura.io/v3/" + process.env.INFURA_API_KEY,
    requiresKey: true,
  },
  {
    name: "Demo Node (simulated)",
    kind: "simulated",
  },
] as const satisfies readonly ProviderConfig[];
