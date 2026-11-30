// vendor/makefun-board.ts — board model for the token launch radar.
//
// Clean-room module written from scratch for make.fun token-radar-01.
// It holds the board's row type and the functions that turn a snapshot
// row into a board row and a dossier. main.ts imports it; nothing here
// is copied from any starter kit.

// Types
// ---------------------------------------------------------------------------

export type Protocol = {
  id?: string;
  name: string;
  slug?: string;
  symbol?: string | null;
  address?: string | null;
  gecko_id?: string | null;
  cmcId?: string | null;
  category?: string | null;
  tvl?: number | null;
  mcap?: number | null;
  chains?: string[];
  url?: string | null;
  listedAt?: number | null;
  parentProtocol?: string | null;
  change_7d?: number | null;
  audits?: number;
};

export type FarmStep = { step: number; action: string; detail: string };

export type BoardRow = {
  rank: number;
  id: string;
  name: string;
  slug: string;
  url: string;
  category: string;
  chains: string[];
  topChain: string;
  tvl: number;
  tvlChange7d: number | null;
  listedAt: number | null;
  audits: number;
  impliedValueUsd: number;
  impliedFdvUsd: number;
  comparableRatio: number;
  comparableCount: number;
  confidence: number;
  farmPlan: FarmStep[];
};

export type Snapshot = { source: string; fetched: string; count: number; protocols: Protocol[] };

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const MIN_TVL_USD = 1_000_000;

const EXCLUDED_CATEGORIES = new Set([
  "CEX",
  "Chain",
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Staking Pool",
  "Reserve Currency",
]);

const STABLE_TICKERS = new Set([
  "usdd", "usde", "dai", "usdt", "usdc", "frax", "crvusd", "gho", "susde",
  "usdx", "usdy", "fdusd", "tusd", "usdp", "lusd", "mim", "alusd", "rai",
  "fei", "ustc", "usdb", "usda", "usdz",
]);

const WRAPPED_RE =
  /wrapped|wsteth|staked|staking|reth|cbeth|wbtc|tbtc|binance bitcoin|weeth|oseth|rseth|ezeth|lseth/i;

// ---------------------------------------------------------------------------
// Token status and exclusions
// ---------------------------------------------------------------------------

export function hasToken(p: Protocol): boolean {
  return Boolean(p.address) || Boolean(p.gecko_id) || Boolean(p.cmcId);
}

export function exclusionReason(p: Protocol, bySlug: Map<string, Protocol>): string | null {
  const category = p.category ?? "";
  if (EXCLUDED_CATEGORIES.has(category)) return "category:" + category;
  const parent = p.parentProtocol ?? "";
  if (parent.includes("#")) {
    const parentSlug = parent.split("#", 2)[1];
    const parentProto = bySlug.get(parentSlug);
    if (parentProto && hasToken(parentProto)) return "parent-tokenized:" + parentSlug;
  }
  const name = p.name ?? "";
  if (WRAPPED_RE.test(name)) return "wrapped-or-staked-name";
  const ticker = (p.symbol ?? "").trim().toLowerCase();
  const squashed = name.replace(/[^a-z0-9]/gi, "").toLowerCase();
  if (ticker !== "-" && ticker !== "" && STABLE_TICKERS.has(ticker)) return "stablecoin";
  if (STABLE_TICKERS.has(squashed)) return "stablecoin";
  return null;
}

// ---------------------------------------------------------------------------
// Comparables: median mcap/TVL of tokenised protocols, by category
// ---------------------------------------------------------------------------

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function comparables(protocols: Protocol[]): {
  byCategory: Map<string, { ratio: number; n: number }>;
  global: number;
} {
  const buckets = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (!hasToken(p)) continue;
    if (!p.mcap || !p.tvl || p.tvl <= 0) continue;
    const ratio = Math.max(0.1, Math.min(5, p.mcap / p.tvl));
    all.push(ratio);
    const bucket = buckets.get(p.category ?? "Unknown") ?? [];
    bucket.push(ratio);
    buckets.set(p.category ?? "Unknown", bucket);
  }
  const byCategory = new Map<string, { ratio: number; n: number }>();
  for (const [category, values] of buckets) {
    if (values.length >= 5) byCategory.set(category, { ratio: median(values), n: values.length });
  }
  return { byCategory, global: median(all) };
}

export function impliedValue(
  p: Protocol,
  ratio: number,
): number {
  const tvl = p.tvl ?? 0;
  const chains = (p.chains ?? []).length;
  const chainFactor = 1 + 0.05 * Math.min(Math.max(chains - 1, 0), 10);
  const change = p.change_7d;
  const growthFactor =
    change === null || change === undefined
      ? 1
      : Math.max(0.9, Math.min(1.15, 1 + (change / 100) * 0.5));
  const auditFactor = (p.audits ?? 0) > 0 ? 1.05 : 1;
  return tvl * ratio * chainFactor * growthFactor * auditFactor;
}

export function confidence(p: Protocol, usedFallback: boolean): number {
  let score = 0.5;
  if ((p.audits ?? 0) > 0) score += 0.15;
  if ((p.chains ?? []).length >= 3) score += 0.1;
  if (p.listedAt) score += 0.1;
  if (p.change_7d !== null && p.change_7d !== undefined) score += 0.1;
  if (p.url) score += 0.05;
  if (usedFallback) score -= 0.1;
  return Math.round(Math.min(0.95, Math.max(0.3, score)) * 100) / 100;
}

// ---------------------------------------------------------------------------
// Farm plans: concrete steps to position for a launch, by category
// ---------------------------------------------------------------------------

const CATEGORY_ACTIONS: Record<string, { core: string; coreDetail: string; extra: string; extraDetail: string }> = {
  Dexs: {
    core: "Trade on the DEX",
    coreDetail: "Swap regularly and across pairs; volume and distinct trading days are the usual eligibility signals.",
    extra: "Provide liquidity",
    extraDetail: "Add to a core pool and keep the position through a full fee epoch instead of farming and leaving.",
  },
  Lending: {
    core: "Supply collateral",
    coreDetail: "Supply a blue-chip asset and leave it supplied; suppliers are the first cohort in most lending launches.",
    extra: "Borrow against it",
    extraDetail: "Take a small, healthy borrow (well under the liquidation threshold) and repay it; activity on both sides counts.",
  },
  Yield: {
    core: "Deposit into the vaults",
    coreDetail: "Deposit into the flagship vaults and stay in through at least one harvest cycle.",
    extra: "Compound the yield",
    extraDetail: "Restake or compound rewards rather than claiming and selling; vaults reward sticky deposits.",
  },
  Derivatives: {
    core: "Open positions",
    coreDetail: "Trade perpetuals or options in size you can afford; maker volume and open interest usually weigh most.",
    extra: "Use limit orders",
    extraDetail: "Post maker liquidity where the venue supports it; taker-only flow is often discounted.",
  },
  "DEX Aggregator": {
    core: "Route swaps through it",
    coreDetail: "Run your regular swaps through the aggregator so your volume is attributed to it.",
    extra: "Try the limit and DCA tools",
    extraDetail: "Use the limit-order and dollar-cost-average features; feature usage is a common snapshot criterion.",
  },
  "Yield Aggregator": {
    core: "Deposit into the strategies",
    coreDetail: "Deposit into the main auto-compounding strategies and keep funds in across rebalances.",
    extra: "Vote or signal with your position",
    extraDetail: "If the aggregator has gauges or votes, allocate yours; governance participation is often rewarded.",
  },
  RWA: {
    core: "Hold the tokenised asset",
    coreDetail: "Hold the protocol's tokenised real-world asset; holders are the natural first cohort.",
    extra: "Use it as collateral",
    extraDetail: "If the asset can be supplied elsewhere, do so; composability usage shows up in snapshots.",
  },
  "Prediction Market": {
    core: "Trade outcomes",
    coreDetail: "Trade real markets with real size; consistent participation beats one large bet.",
    extra: "Provide market liquidity",
    extraDetail: "Add liquidity to live markets where supported; market makers are usually a separate cohort.",
  },
  Launchpad: {
    core: "Join the sales",
    coreDetail: "Participate in launches on the pad and hold the allocations; flippers are usually filtered out.",
    extra: "Stake for tiers",
    extraDetail: "If tiers exist, stake enough to hold a tier through the snapshot window.",
  },
  CDP: {
    core: "Mint against collateral",
    coreDetail: "Open a vault, mint, and keep the position healthy; minters are the core cohort.",
    extra: "Repay in tranches",
    extraDetail: "Repay part of the debt over time rather than closing at once; sustained usage reads better.",
  },
  "Onchain Capital Allocator": {
    core: "Deposit into the vaults",
    coreDetail: "Deposit into the allocator's vaults; curators reward depositors who stay through a full cycle.",
    extra: "Diversify across vaults",
    extraDetail: "Spread across two or three vaults instead of one; breadth of usage is a common filter.",
  },
  "Risk Curators": {
    core: "Deposit into curated vaults",
    coreDetail: "Deposit into the curator's vaults and stay in; curators track depositor tenure closely.",
    extra: "Follow the curator's markets",
    extraDetail: "Use the markets the curator actually manages; off-strategy deposits rarely count.",
  },
};

export function farmPlan(p: Protocol): FarmStep[] {
  const name = p.name;
  const url = p.url ?? "";
  const chains = p.chains ?? [];
  const topChain = chains[0] ?? "its home chain";
  const tpl = CATEGORY_ACTIONS[p.category ?? ""] ?? {
    core: "Use the protocol",
    coreDetail: "Use its flagship feature with real size and come back more than once.",
    extra: "Try the second feature",
    extraDetail: "Use a second feature of the protocol; breadth of usage is a common snapshot criterion.",
  };
  const steps: FarmStep[] = [
    {
      step: 1,
      action: "Bridge funds to " + topChain,
      detail:
        "Move the assets you will use onto " +
        topChain +
        (chains.length > 1 ? " (" + name + " also runs on " + chains.slice(1, 3).join(", ") + ")" : "") +
        " with the official bridge; keep gas aside for several transactions.",
    },
    { step: 2, action: tpl.core, detail: tpl.coreDetail },
    { step: 3, action: tpl.extra, detail: tpl.extraDetail },
    {
      step: 4,
      action: "Stay active across weeks, not days",
      detail:
        "Return weekly and keep positions open; snapshots reward tenure and repeat use, and one-off bursts are often filtered as Sybil activity.",
    },
    {
      step: 5,
      action: "Watch only the official channels",
      detail:
        "Follow the token announcement on " +
        (url || "the protocol's official site") +
        " and its official social accounts; never connect a wallet from a link in a reply or DM.",
    },
  ];
  return steps;
}

// ---------------------------------------------------------------------------
// Board and dossier
// ---------------------------------------------------------------------------

export function buildBoard(snapshot: Snapshot): {
  rows: BoardRow[];
  excluded: Record<string, number>;
  comparables: { byCategory: Map<string, { ratio: number; n: number }>; global: number };
} {
  const bySlug = new Map<string, Protocol>();
  for (const p of snapshot.protocols) {
    if (p.slug) bySlug.set(p.slug, p);
  }
  const { byCategory, global } = comparables(snapshot.protocols);
  const excluded: Record<string, number> = {};
  const rows: BoardRow[] = [];
  for (const p of snapshot.protocols) {
    if (hasToken(p)) continue;
    if ((p.tvl ?? 0) < MIN_TVL_USD) {
      excluded["tvl-below-1m"] = (excluded["tvl-below-1m"] ?? 0) + 1;
      continue;
    }
    const reason = exclusionReason(p, bySlug);
    if (reason) {
      excluded[reason] = (excluded[reason] ?? 0) + 1;
      continue;
    }
    const comp = byCategory.get(p.category ?? "");
    const ratio = comp ? comp.ratio : global;
    const value = impliedValue(p, ratio);
    const chains = p.chains ?? [];
    rows.push({
      rank: 0,
      id: String(p.id ?? p.slug ?? p.name),
      name: p.name,
      slug: p.slug ?? "",
      url: p.url ?? "",
      category: p.category ?? "Unknown",
      chains,
      topChain: chains[0] ?? "",
      tvl: Math.round((p.tvl ?? 0) * 100) / 100,
      tvlChange7d: p.change_7d ?? null,
      listedAt: p.listedAt ?? null,
      audits: p.audits ?? 0,
      impliedValueUsd: Math.round(value),
      impliedFdvUsd: Math.round(value),
      comparableRatio: Math.round(ratio * 1000) / 1000,
      comparableCount: comp ? comp.n : 0,
      confidence: confidence(p, !comp),
      farmPlan: farmPlan(p),
    });
  }
  rows.sort(
    (a, b) =>
      b.impliedValueUsd - a.impliedValueUsd ||
      b.tvl - a.tvl ||
      a.name.localeCompare(b.name),
  );
  rows.forEach((row, i) => {
    row.rank = i + 1;
  });
  return { rows, excluded, comparables: { byCategory, global } };
}

export function buildDossier(
  snapshot: Snapshot,
  rows: BoardRow[],
  excluded: Record<string, number>,
  comparables: { byCategory: Map<string, { ratio: number; n: number }>; global: number },
): Record<string, unknown> {
  const categoryCounts: Record<string, number> = {};
  for (const row of rows) {
    categoryCounts[row.category] = (categoryCounts[row.category] ?? 0) + 1;
  }
  const comparableTable = [...comparables.byCategory.entries()]
    .map(([category, v]) => ({ category, medianMcapTvl: v.ratio, comparables: v.n }))
    .sort((a, b) => b.comparables - a.comparables);
  return {
    title: "Token launch radar — dossier",
    snapshot: {
      source: snapshot.source,
      fetched: snapshot.fetched,
      protocols: snapshot.count,
    },
    methodology: {
      tokenless:
        "A protocol counts as tokenless when DefiLlama records no contract address, no CoinGecko id and no CoinMarketCap id for it.",
      excluded:
        "Centralised exchanges, chains, bridges and canonical bridges, liquid (re)staking and staking pools, reserve-currency stablecoins, wrapped or staked products by name, stablecoins by ticker, and children whose parent protocol already has a trading token are excluded, as are protocols under $1M TVL.",
      impliedValue:
        "Implied launch value = TVL x the median mcap/TVL of tokenised protocols in the same category (each comparable ratio winsorised to [0.1, 5]; categories with fewer than 5 comparables use the global median), x a multi-chain factor (1 + 0.05 per extra chain, capped at 1.5), x a 7-day TVL momentum factor (clamped to [0.9, 1.15]), x 1.05 when the protocol has an audit.",
      confidence:
        "0.30–0.95 from audits, multi-chain reach, listing date, momentum data, a site URL, minus 0.10 when the category fell back to the global median.",
      farmPlan:
        "Each row's farm plan is generated from the protocol's category, its top chain and its site: bridge in, use the flagship feature, use a second feature, stay active across weeks, and watch only official channels.",
    },
    totals: {
      protocolsInSnapshot: snapshot.count,
      watchlistRows: rows.length,
      totalWatchlistTvlUsd: Math.round(rows.reduce((s, r) => s + r.tvl, 0)),
      totalImpliedValueUsd: Math.round(rows.reduce((s, r) => s + r.impliedValueUsd, 0)),
      impliedValueOver100m: rows.filter((r) => r.impliedValueUsd > 100_000_000).length,
      impliedValueOver10m: rows.filter((r) => r.impliedValueUsd > 10_000_000).length,
    },
    excluded,
    categories: categoryCounts,
    comparables: {
      globalMedianMcapTvl: Math.round(comparables.global * 1000) / 1000,
      byCategory: comparableTable,
    },
    top10: rows.slice(0, 10).map((r) => ({
      rank: r.rank,
      name: r.name,
      category: r.category,
      tvlUsd: r.tvl,
      impliedValueUsd: r.impliedValueUsd,
      confidence: r.confidence,
    })),
  };
}

// ---------------------------------------------------------------------------
