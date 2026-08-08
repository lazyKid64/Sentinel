<div align="center">
  <h1>🛡️ Sentinel</h1>
  <p>Real-time monitoring of Ethereum's underlying infrastructure to surface silent censorship and RPC degradation.</p>
</div>

## The Problem
Ethereum's credibly neutral vision depends entirely on the off-chain infrastructure that connects users and block builders to the network—specifically RPC providers and MEV-Boost relays. When you submit a transaction, you trust that these intermediaries will broadcast and include it without silent filtering or unexplained delays. 

However, following the OFAC sanctions on Tornado Cash, compliance-driven censorship at the relay and RPC layers has become a real and measurable issue, not just a theoretical concern. Many infrastructure providers now actively filter specific addresses or transaction types to comply with local regulations.

Currently, most users have absolutely no visibility into the health or censorship policies of the infrastructure they are utilizing. Sentinel solves this by continuously sampling RPC nodes and block-building relays to expose divergence, lag, and compliance filtering in real-time (see the live dashboard for the current compliant-relay share).

## Features
- **🌐 RPC Divergence Monitor:** Sentinel actively polls multiple configured Ethereum RPC endpoints and compares their reported head block numbers. To prevent false positives from standard network propagation jitter, a provider is only classified as "unhealthy" if it lags the median network block by more than 3 blocks for 3 consecutive readings. If it lags during the most recent check but hasn't hit the 3-consecutive threshold, it is marked as "lagging".
- **⚖️ Relay Compliance Monitor:** Sentinel checks recent proposer payload delivery data from major MEV-Boost relays (Flashbots, Ultra Sound, and Agnostic). It tracks the unique slot inclusions and calculates the "recent compliant-relay share"—the percentage of blocks delivered by known OFAC-compliant relays (e.g., Flashbots) versus neutral ones.
- **🚨 Simulated Fault Node:** A deterministic simulated RPC node ("Demo Node") is included out-of-the-box to intentionally demonstrate how the UI gracefully degrades and visually flags a node that begins lagging behind the network median.

*(Note: Auto-reroute functionality is not implemented in this build. Sentinel currently operates exclusively as an observation and monitoring dashboard.)*

## How Sentinel Works
### The Workflow
1. **Upstream Polling:** The Next.js API routes (`/api/rpc-status` and `/api/relay-status`) act as secure proxies. They fetch data directly from public RPC nodes (Alchemy, Infura, PublicNode) and MEV-Boost relays (Flashbots, Ultra Sound, Agnostic) every 8 seconds.
2. **Data Aggregation:** The server processes the raw responses, standardizes block numbers (converting bigints for JSON serialization), and deduplicates block payloads. 
3. **Client-Side Analysis:** The frontend fetches these sanitized snapshots. Custom React hooks (`useProviderHealth` and `useRelayStatus`) maintain a rolling history in memory. 
4. **Real-time Classification:** Providers are scored against the network median. If a node falls more than 3 blocks behind for 3 consecutive polls, the UI automatically flags it as "Unhealthy" and triggers visual divergence alerts across the dashboard and landing page.

### Demo Mode vs. Actual Working
To demonstrate how Sentinel handles failing infrastructure without waiting for a real-world outage, the application includes a **Simulated Fault Node** ("Demo Node"). 
- **Demo Working:** The simulated node intentionally lags behind the real network median based on a deterministic, time-based sine wave. You can watch the dashboard gracefully handle this simulated failure—the node will drop from "Healthy" to "Lagging" to "Unhealthy", triggering error banners and color shifts.
- **Actual Working:** At the exact same time, Sentinel is simultaneously monitoring real production nodes (Alchemy, Infura, PublicNode). If one of these actual providers experiences an outage or silently drops blocks, Sentinel will catch it using the exact same classification logic used for the demo node.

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

## Architecture
Sentinel relies on a distinct separation between client-side rolling analysis and server-side secret management.

```text
src/
├── app/
│   ├── api/
│   │   ├── relay-status/route.ts  # Fetches/deduplicates bid-trace data from relays
│   │   └── rpc-status/route.ts    # Securely fetches head blocks via Viem, scrubs API keys
│   ├── dashboard/page.tsx         # The dedicated metrics dashboard route
│   └── page.tsx                   # The landing page with animated/reduced-motion UI and integrated widget adapters
├── components/
│   └── Dashboard.tsx              # Core dashboard React components and layout
└── lib/
    ├── divergence.ts              # Stateless server-side check against all providers
    ├── providers.ts               # Authoritative array of configured RPC endpoints (Alchemy, Infura, etc.)
    ├── router.ts                  # Shared routing and type definitions
    ├── simulatedNode.ts           # Deterministic block-lag generator for the demo node
    ├── useProviderHealth.ts       # Client hook managing the 3-consecutive-poll RPC classification window
    └── useRelayStatus.ts          # Client hook for fetching and calculating relay compliance share
```

## Getting Started
To run Sentinel locally:

1. Clone the repository.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy the environment variables template and configure your API keys (Alchemy and Infura are required for those respective providers):
   ```bash
   cp .env.local.example .env.local
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
5. *(Optional)* For accurate testing of Next.js fetch-level caching behavior on the `/api/relay-status` route, you must run a production build rather than the dev server:
   ```bash
   npm run build && npm run start
   ```

## Live Demo
The application is live at: [https://sentinel-xi-ruddy.vercel.app/](https://sentinel-xi-ruddy.vercel.app/)

## Hackathon Context
Sentinel was built for the Road to Devcon hackathon during a 12-hour solo build sprint. It aims to address the critical track focusing on Ethereum's censorship resistance and credible neutrality at the infrastructure layer. 

## Known Limitations
- **Sample Size:** The compliance monitor currently samples a hardcoded subset of 3 relays (Flashbots, Ultra Sound, Agnostic) rather than scanning the entire active MEV-Boost ecosystem. 
- **Ephemeral State:** The divergence log and block history charts are strictly client-side and memory-bound. They are limited to a single browser session and reset on page reload; there is no persistent database backend.
- **Polling Constraints:** The API routes poll upstream services aggressively (e.g., every 8 seconds) relying on Next.js fetch caching. Over extended durations, this could run into rate limits on free-tier RPC API keys.

## Credits / License
Built by lazyKid64. 
MIT License.
