// ---------------------------------------------------------------------------
// lib/relayTypes.ts — Wire format of GET /api/relay-status.
// Types only; safe to import from client and server code.
// ---------------------------------------------------------------------------

export type RelayResultWire = {
  relayName: string;
  /** Whether this relay filters OFAC-sanctioned transactions. */
  filtering: boolean;
  /** Blocks in the measured window this relay reports delivering. */
  delivered: number;
  /** Of those, blocks no other monitored relay also delivered. */
  exclusive: number;
  /** Bid-trace pages fetched this round. */
  pages: number;
  error?: string;
};

export type BuilderResultWire = {
  /** Decoded block extraData (e.g. "beaverbuild.org"), or a short pubkey. */
  builder: string;
  /** True when `builder` is a resolved name rather than a pubkey. */
  labeled: boolean;
  /** Number of distinct builder pubkeys grouped under this name. */
  pubkeys: number;
  blocks: number;
  /** Blocks that reached the chain through at least one filtering relay. */
  viaFiltering: number;
};

export type RelayWindow = {
  startSlot: number;
  endSlot: number;
  /** First and last execution block delivered by a monitored relay in the window. */
  startBlock: number;
  endBlock: number;
};

export type RelayStatusWire = {
  timestamp: number;
  /** Slot/block range every responding relay fully covers; null if nothing measurable. */
  window: RelayWindow | null;
  /** Every execution block from startBlock to endBlock (inclusive). */
  totalBlocks: number;
  /** Delivered only by filtering relays. */
  filteringOnly: number;
  /** Delivered only by neutral relays. */
  neutralOnly: number;
  /** Delivered by both a filtering and a neutral relay. */
  both: number;
  /**
   * Blocks no monitored relay delivered: locally built by the validator, or
   * via a relay we don't monitor / that failed to respond this round.
   */
  notViaMonitored: number;
  /** (filteringOnly + both) / totalBlocks, as a percentage 0–100. */
  filteringShare: number;
  relays: RelayResultWire[];
  /** Top builders in the window by block count. */
  builders: BuilderResultWire[];
};
