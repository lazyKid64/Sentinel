<div align="center">
  <h1>🛡️ Sentinel</h1>
  <p>Real-time monitoring of Ethereum's underlying infrastructure to surface silent censorship and RPC degradation.</p>
</div>

## The Problem
Ethereum's credibly neutral vision depends entirely on the off-chain infrastructure that connects users and block builders to the network—specifically RPC providers and MEV-Boost relays. When you submit a transaction, you trust that these intermediaries will broadcast and include it without silent filtering or unexplained delays. 

However, following the OFAC sanctions on Tornado Cash, compliance-driven censorship at the relay and RPC layers has become a real and measurable issue, not just a theoretical concern. Many infrastructure providers now actively filter specific addresses or transaction types to comply with local regulations.

Currently, most users have absolutely no visibility into the health or censorship policies of the infrastructure they are utilizing. Sentinel solves this by continuously sampling RPC nodes and block-building relays to expose divergence, lag, and compliance filtering in real-time (see the live dashboard for the current compliant-relay share).

## Features
- **🌐 RPC Divergence Monitor:** Sentinel polls the configured Ethereum RPC endpoints and compares their head block numbers against the median. A provider is "lagging" when it is more than 3 blocks behind, "unhealthy" after 3 lagging readings in a row, and "unreachable" when its request fails. Providers whose API key is missing are shown as "Not configured" and never queried.
- **⚖️ Relay Compliance Monitor:** Sentinel samples **9 MEV-Boost relays** (Flashbots, Ultra Sound + Ultra Sound Filtered, Agnostic, Aestus, Titan Global + Titan Regional, bloXroute Max Profit + bloXroute Regulated) over a **common ~1-hour slot window**, and reports what share of **all blocks** in that window reached the chain through a relay that filters OFAC-sanctioned transactions. Each block is classified as filtering-only, neutral-only, delivered by both, or not delivered by any monitored relay (locally built or via an unmonitored relay).
- **🏗️ Builder Breakdown:** The top block builders in the window, named from each block's `extraData`, with the share of their blocks that went through a filtering relay.
- **📈 History:** Snapshots are stored in Postgres, giving 24h / 7d / 30d trends of the filtering-relay share and provider latency, per-provider uptime and p50/p95 latency, and a list of detected incidents.
- **🚨 Simulated Fault Node:** A deterministic simulated RPC node ("Demo Node") lags on purpose every minute to show how the UI flags a failing provider. It is never routed through or stored in history.

## How Sentinel Works
### The Workflow
1. **Upstream Polling:** The API routes (`/api/rpc-status` and `/api/relay-status`) act as server-side proxies, so API keys and upstream URLs never reach the browser. The relay computation is memoised for 15 s so many open dashboards share one upstream round.
2. **Relay Window:** Each relay's [Data API](https://flashbots.github.io/relay-specs/) is paged back (`cursor`) until every responding relay covers the same recent slot range. Counting "the last N deliveries per relay" would over-weight quiet relays, whose last N deliveries span hours. If two slots claim the same block number, the earlier slot was missed and is dropped.
3. **Live Classification:** The browser keeps a short rolling window per provider and classifies it with the same rules the server uses for incidents (`lib/health.ts`).
4. **Persistence:** After each live response, the routes record a snapshot via `after()` — at most one row per provider per minute. `/api/collect` does the same on a schedule so history keeps filling when nobody is watching.

### Demo Mode vs. Actual Working
To demonstrate how Sentinel handles failing infrastructure without waiting for a real-world outage, the application includes a **Simulated Fault Node** ("Demo Node").
- **Demo Working:** The simulated node intentionally lags behind the real network median on a deterministic 60-second cycle. You can watch the dashboard handle it — the node drops from "Healthy" to "Lagging" to "Unhealthy".
- **Actual Working:** At the same time, Sentinel monitors the real providers (PublicNode, plus Alchemy and Infura when keys are set) with the exact same classification logic.

## Tech Stack

<div align="center">
  <img src="https://img.shields.io/badge/Next.js-black?style=for-the-badge&logo=next.js&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white" alt="Tailwind CSS" />
</div>

- **Framework:** Next.js (App Router, Server-only Route Handlers)
- **Language:** TypeScript
- **Web3:** Viem
- **UI & Styling:** Tailwind CSS, Base UI, Radix UI Icons, Lucide React, clsx/tailwind-merge (shadcn/ui patterns)
- **Charts:** Recharts
- **Storage:** Postgres via `postgres` (any provider), or embedded [PGlite](https://pglite.dev) when no database is configured

## Architecture
```text
src/
├── app/
│   ├── api/
│   │   ├── rpc-status/route.ts    # One provider snapshot (keys scrubbed); records it for history
│   │   ├── relay-status/route.ts  # Relay window summary; records it for history
│   │   ├── history/route.ts       # GET ?range=24h|7d|30d — trends, uptime, incidents
│   │   └── collect/route.ts       # Scheduled snapshot endpoint (CRON_SECRET-protected)
│   ├── dashboard/page.tsx         # The metrics dashboard route
│   └── page.tsx                   # Landing page
├── components/
│   ├── Dashboard.tsx              # Live dashboard
│   └── HistoryPanel.tsx           # Persisted trends, reliability table, incidents
└── lib/
    ├── health.ts                  # Shared health rules (client + server)
    ├── providers.ts               # RPC endpoints; keyless providers are disabled
    ├── divergence.ts              # Stateless check against all providers
    ├── relays.ts                  # Relay registry, windowed sampling, builder stats
    ├── store.ts                   # Postgres (DATABASE_URL) or embedded PGlite
    ├── collector.ts               # Writes snapshots; resolves builder names
    ├── history.ts                 # SQL aggregations (percentiles, incidents)
    ├── router.ts                  # Best-provider selection
    ├── simulatedNode.ts           # Deterministic demo node
    └── use*.ts                    # Client polling hooks
```

## Getting Started
To run Sentinel locally:

1. Clone the repository.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy the environment template. Every variable is optional locally — without keys only PublicNode is queried, and without `DATABASE_URL` history is stored in an embedded database at `./.data/pglite`:
   ```bash
   cp .env.local.example .env.local
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```

### Keeping history in production
1. **Database:** create a free Postgres database (e.g. [Neon](https://neon.tech), also available from the Vercel Marketplace) and set `DATABASE_URL` to its pooled connection string. Tables are created automatically on first use.
2. **Collection secret:** set `CRON_SECRET` to a long random value (`openssl rand -hex 32`).
3. **Schedule:** history is recorded whenever someone has the dashboard open. To also record when nobody is watching, call `GET /api/collect` with `Authorization: Bearer <CRON_SECRET>` on a schedule. A ready-made GitHub Actions workflow (`.github/workflows/collect.yml`) does this every 5 minutes once you add the repository variable `SENTINEL_URL` and the secret `CRON_SECRET`. (Vercel's Hobby plan only allows daily cron jobs, so it isn't enough on its own.)

## Live Demo
The application is live at: [https://sentinel-xi-ruddy.vercel.app/](https://sentinel-xi-ruddy.vercel.app/)

## Hackathon Context
Sentinel was built for the Road to Devcon hackathon during a 12-hour solo build sprint. It aims to address the critical track focusing on Ethereum's censorship resistance and credible neutrality at the infrastructure layer. 

## Known Limitations
- **Relay coverage:** 9 relays are monitored. Blocks from relays outside that list — or from a relay that fails to respond in a given round — are counted as "not via a monitored relay", alongside locally built blocks.
- **Filtering ≠ censorship proof:** The headline share measures which relays blocks went through, using each relay's published policy. It does not yet measure whether specific sanctioned transactions were delayed.
- **Builder names:** Builders are named from block `extraData`, which is self-reported. Builders that don't set readable `extraData` are shown by a shortened public key.
- **Sampling resolution:** History is sampled at most once a minute, and every 5 minutes from the scheduled collector, so incidents shorter than 3 samples aren't recorded.
- **Rate limits:** Live dashboards poll the API every 8 seconds; the relay computation is shared, but each RPC check still queries every configured provider.

## Credits / License
Built by lazyKid64. 
MIT License.
