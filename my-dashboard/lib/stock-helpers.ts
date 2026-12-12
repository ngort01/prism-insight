import type { Holding, WatchlistStock } from "@/types/dashboard"

export interface GateChip {
  label: string
  tone: "warn" | "danger" | "neutral"
}

export interface ResolvedWatchlistStock {
  raw: WatchlistStock
  ticker: string
  companyName: string
  sector: string
  analyzedDate: string
  analyzedDateOnly: string
  currentPrice: number | null
  targetPrice: number | null
  stopLoss: number | null
  buyScore: number
  minScore: number
  effectiveScore: number | null
  decision: string
  decisionInfo: { label: string; kind: "entry" | "watch" | "blocked" }
  skipReason: string
  rejectionReason: string | null
  investmentPeriod: string | null
  marketPulse: string | null
  triggerType: string | null
  marketCap: number | null
  rationale: string | null
  portfolioAnalysis: string | null
  valuationAnalysis: string | null
  sectorOutlook: string | null
  marketCondition: string | null
  maxPortfolioSize: string | null
  entryChecklistPassed: number | null
  tradingScenarios: NonNullable<WatchlistStock["scenario"]>["trading_scenarios"] | null
  upsidePct: number | null
  downsidePct: number | null
  riskRewardRatio: number | null
  gateChips: GateChip[]
}

export interface ResolvedHolding {
  raw: Holding
  ticker: string
  companyName: string
  sector: string
  entryPrice: number | null
  currentPrice: number | null
  targetPrice: number | null
  stopLoss: number | null
  profitRate: number
  slotProfitRate: number | null
  holdingDays: number
  allocation: number
  allocationLabel: string | null
  addCount: number
  buyScore: number | null
  minScore: number
  decision: string | null
  investmentPeriod: string | null
  marketPulse: string | null
  triggerType: string | null
  rationale: string | null
  tradingScenarios: NonNullable<Holding["scenario"]>["trading_scenarios"] | null
  upsidePct: number | null
  downsidePct: number | null
  riskRewardRatio: number | null
}

/** Return value only when it is a strictly positive finite number. */
export function positiveOrNull(value?: number | string | null): number | null {
  if (value === undefined || value === null || value === "") return null
  const num = typeof value === "number" ? value : Number(value)
  return Number.isFinite(num) && num > 0 ? num : null
}

/** Format human-readable key-level names instead of raw snake_case keys. */
export function formatKeyLevelLabel(key: string): string {
  const map: Record<string, string> = {
    entry_price: "Entry Price",
    current_price: "Current Price",
    target_price: "Target Price",
    stop_loss: "Stop Loss",
    ma20: "20-Day MA",
    ma50: "50-Day MA",
    ma200: "200-Day MA",
    week52_high: "52-Week High",
    week52_low: "52-Week Low",
    primary_support: "Primary Support",
    secondary_support: "Secondary Support",
    primary_resistance: "Primary Resistance",
    secondary_resistance: "Secondary Resistance",
    volume_baseline: "Volume Baseline",
  }
  if (map[key]) return map[key]
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

/** Format PRISM regime / market pulse codes into crisp display labels. */
export function formatRegimeLabel(raw?: string | null): string | null {
  if (!raw) return null
  const key = raw.trim().toLowerCase()
  const map: Record<string, string> = {
    under_pressure: "Under Pressure",
    moderate_bear: "Moderate Bear",
    strong_bear: "Strong Bear",
    confirmed_uptrend: "Confirmed Uptrend",
    uptrend: "Uptrend",
    bull: "Bull",
    sideways: "Sideways",
    correction: "Correction",
    rally_attempt: "Rally Attempt",
  }
  if (map[key]) return map[key]
  return raw
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

/** Normalize raw decision strings into consistent UI categories. */
export function formatDecisionLabel(raw?: string | null): {
  label: string
  kind: "entry" | "watch" | "blocked"
} {
  const val = (raw || "").trim().toLowerCase()
  if (val === "entry" || val === "진입" || val === "매수") {
    return { label: "Entry", kind: "entry" }
  }
  if (val === "no_entry" || val === "no entry" || val === "skip" || val === "미진입") {
    return { label: "No Entry", kind: "blocked" }
  }
  return { label: "Watch", kind: "watch" }
}

/** Format investment period codes nicely. */
export function formatPeriodLabel(raw?: string | null): string {
  if (!raw) return "—"
  const val = raw.trim().toLowerCase()
  if (val === "short" || val === "단기") return raw === "단기" ? "단기" : "Short"
  if (val === "medium" || val === "중기") return raw === "중기" ? "중기" : "Medium"
  if (val === "long" || val === "장기") return raw === "장기" ? "장기" : "Long"
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

/** Normalize confidence whether recorded on 0-10 or 0-100 scale. */
export function normalizeConfidence(raw?: number | null): { pct: number; label: string } {
  if (raw === undefined || raw === null || !Number.isFinite(raw)) {
    return { pct: 0, label: "—" }
  }
  if (raw > 10) {
    const pct = Math.min(100, Math.max(0, Math.round(raw)))
    return { pct, label: `${pct}%` }
  }
  const pct = Math.min(100, Math.max(0, Math.round(raw * 10)))
  return { pct, label: `${raw}/10` }
}

/** Simple singular/plural helper. */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`
}

/** Format large market cap numbers cleanly ($153.4B, $1.69B). */
export function formatMarketCap(value?: number | null): string | null {
  if (!value || !Number.isFinite(value) || value <= 0) return null
  if (value >= 1e12) return `$${(value / 1e12).toFixed(2)}T`
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}B`
  if (value >= 1e6) return `$${(value / 1e6).toFixed(0)}M`
  return `$${value.toLocaleString()}`
}

/** Extract concise scannable gate blocker chips from PRISM skip_reason text. */
export function extractGateChips(
  skipReason?: string | null,
  buyScore?: number,
  minScore?: number
): GateChip[] {
  const chips: GateChip[] = []
  const seen = new Set<string>()
  const push = (label: string, tone: GateChip["tone"]) => {
    if (seen.has(label) || chips.length >= 3) return
    seen.add(label)
    chips.push({ label, tone })
  }

  const text = skipReason || ""
  const lower = text.toLowerCase()

  if (lower.includes("strong_bear") || lower.includes("strong bear")) {
    push("Strong Bear", "danger")
  } else if (lower.includes("moderate_bear") || lower.includes("moderate bear")) {
    push("Moderate Bear", "warn")
  } else if (lower.includes("under_pressure") || lower.includes("cautious regime")) {
    push("Under Pressure", "warn")
  }

  if (lower.includes("fundamental_gate_failed") || lower.includes("fundamental_check")) {
    push("Fundamentals", "danger")
  }

  if (lower.includes("t1 & t2") || lower.includes("trend gate") || lower.includes("below ma50") || lower.includes("below falling ma50")) {
    push("Below MA50", "danger")
  }

  if (lower.includes("extended") || lower.includes("overextended")) {
    push("Extended", "warn")
  }

  if (/r\/r\s*[\d.]+\s*<\s*[\d.]+/i.test(text)) {
    push("Low R/R", "warn")
  }

  if (lower.includes("earnings")) {
    push("Earnings Risk", "warn")
  }

  if (lower.includes("structural stop") || lower.includes("exceeds")) {
    push("Wide Stop", "warn")
  }

  if (lower.includes("recent ipo") || lower.includes("no ma50")) {
    push("Recent IPO", "neutral")
  }

  if (buyScore !== undefined && minScore !== undefined && buyScore < minScore) {
    push(`Score < ${minScore}`, "warn")
  }

  return chips
}

/** Resolve all Watchlist fields consistently across top-level and scenario objects. */
export function resolveWatchlistStock(stock: WatchlistStock): ResolvedWatchlistStock {
  const s = stock.scenario
  const ts = s?.trading_scenarios || stock.trading_scenarios || null

  const currentPrice =
    positiveOrNull(stock.current_price) ??
    positiveOrNull(ts?.key_levels?.current_price)

  const targetPrice =
    positiveOrNull(stock.target_price) ??
    positiveOrNull(s?.target_price) ??
    positiveOrNull(ts?.key_levels?.target_price)

  const stopLoss =
    positiveOrNull(stock.stop_loss) ??
    positiveOrNull(s?.stop_loss) ??
    positiveOrNull(ts?.key_levels?.stop_loss)

  const buyScore = stock.buy_score ?? s?.buy_score ?? 0
  const minScore = positiveOrNull(stock.min_score) ?? positiveOrNull(s?.min_score) ?? 10
  const decision = stock.decision || s?.decision || "watch"

  const upsidePct =
    currentPrice && targetPrice
      ? ((targetPrice - currentPrice) / currentPrice) * 100
      : s?.expected_return_pct ?? null

  const downsidePct =
    currentPrice && stopLoss
      ? ((stopLoss - currentPrice) / currentPrice) * 100
      : s?.expected_loss_pct !== undefined
        ? -Math.abs(s.expected_loss_pct)
        : null

  const riskRewardRatio =
    positiveOrNull(s?.risk_reward_ratio) ??
    (upsidePct !== null && downsidePct !== null && downsidePct < 0
      ? upsidePct / Math.abs(downsidePct)
      : null)

  const skipReason = stock.skip_reason || ""
  const decisionInfo = formatDecisionLabel(decision)

  return {
    raw: stock,
    ticker: stock.ticker,
    companyName: stock.company_name || stock.ticker,
    sector: stock.sector || s?.sector || "",
    analyzedDate: stock.analyzed_date || "",
    analyzedDateOnly: (stock.analyzed_date || "").split(" ")[0],
    currentPrice,
    targetPrice,
    stopLoss,
    buyScore,
    minScore,
    effectiveScore: s?.effective_score ?? null,
    decision,
    decisionInfo,
    skipReason,
    rejectionReason: s?.rejection_reason || null,
    investmentPeriod: stock.investment_period || s?.investment_period || null,
    marketPulse: s?.market_pulse || null,
    triggerType: stock.trigger_type || null,
    marketCap: positiveOrNull(stock.market_cap),
    rationale: stock.rationale || s?.rationale || null,
    portfolioAnalysis: stock.portfolio_analysis || s?.portfolio_analysis || null,
    valuationAnalysis: stock.valuation_analysis || s?.valuation_analysis || null,
    sectorOutlook: stock.sector_outlook || s?.sector_outlook || null,
    marketCondition: stock.market_condition || s?.market_condition || null,
    maxPortfolioSize: stock.max_portfolio_size || s?.max_portfolio_size || null,
    entryChecklistPassed: s?.entry_checklist_passed ?? null,
    tradingScenarios: ts,
    upsidePct,
    downsidePct,
    riskRewardRatio,
    gateChips: decisionInfo.kind === "entry" ? [] : extractGateChips(skipReason, buyScore, minScore),
  }
}

/** Resolve all Holding fields consistently across top-level and scenario objects. */
export function resolveHolding(holding: Holding): ResolvedHolding {
  const s = holding.scenario
  const ts = s?.trading_scenarios || null

  const entryPrice =
    positiveOrNull(holding.average_entry) ??
    positiveOrNull(holding.buy_price) ??
    positiveOrNull(holding.avg_price) ??
    positiveOrNull(s?.entry_price)

  const currentPrice = positiveOrNull(holding.current_price)
  const targetPrice =
    positiveOrNull(holding.target_price) ??
    positiveOrNull(s?.target_price) ??
    positiveOrNull(ts?.key_levels?.target_price)

  const stopLoss =
    positiveOrNull(holding.stop_loss) ??
    positiveOrNull(s?.stop_loss) ??
    positiveOrNull(ts?.key_levels?.stop_loss)

  const upsidePct =
    currentPrice && targetPrice
      ? ((targetPrice - currentPrice) / currentPrice) * 100
      : s?.expected_return_pct ?? null

  const downsidePct =
    currentPrice && stopLoss
      ? ((stopLoss - currentPrice) / currentPrice) * 100
      : s?.expected_loss_pct !== undefined
        ? -Math.abs(s.expected_loss_pct)
        : null

  const riskRewardRatio =
    positiveOrNull(s?.risk_reward_ratio) ??
    (upsidePct !== null && downsidePct !== null && downsidePct < 0
      ? upsidePct / Math.abs(downsidePct)
      : null)

  return {
    raw: holding,
    ticker: holding.ticker,
    companyName: holding.company_name || holding.name || holding.ticker,
    sector: holding.sector || s?.sector || "",
    entryPrice,
    currentPrice,
    targetPrice,
    stopLoss,
    profitRate: holding.profit_rate ?? 0,
    slotProfitRate: holding.slot_profit_rate ?? null,
    holdingDays: holding.holding_days ?? 0,
    allocation: holding.allocation ?? s?.allocation ?? 1,
    allocationLabel: holding.allocation_label ?? s?.allocation_label ?? null,
    addCount: holding.add_count ?? 0,
    buyScore: s?.buy_score ?? null,
    minScore: positiveOrNull(s?.min_score) ?? 10,
    decision: s?.decision ?? null,
    investmentPeriod: holding.investment_period || s?.investment_period || null,
    marketPulse: s?.market_pulse || null,
    triggerType: holding.trigger_type || null,
    rationale: s?.rationale || null,
    tradingScenarios: ts,
    upsidePct,
    downsidePct,
    riskRewardRatio,
  }
}
