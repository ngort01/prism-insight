"use client"

import { Shield } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import { formatCurrency as formatCurrencyUtil, getSeasonInfo, getDaysElapsed } from "@/lib/currency"
import { formatRegimeLabel, pluralize } from "@/lib/stock-helpers"
import { SlotExposureBar } from "@/components/stock-indicators"
import type { Summary, Market, Holding, WatchlistStock, TriggerReliabilityData } from "@/types/dashboard"

type Tone = "gain" | "loss" | "neutral"
const TONE_CLASS: Record<Tone, string> = {
  gain: "text-success",
  loss: "text-destructive",
  neutral: "text-foreground",
}

interface MetricsCardsProps {
  summary: Summary
  realPortfolio?: Array<{
    profit_rate: number
    name?: string
    profit?: number
  }>
  holdings?: Holding[]
  watchlist?: WatchlistStock[]
  triggerReliability?: TriggerReliabilityData
  onNavigateToInsights?: () => void
  tradingHistoryCount?: number
  tradingHistoryTotalProfit?: number
  tradingHistoryAvgProfit?: number
  tradingHistoryAvgDays?: number
  tradingHistoryWinRate?: number
  tradingHistoryWinCount?: number
  tradingHistoryLossCount?: number
  market?: Market
}

export function MetricsCards({
  summary,
  holdings = [],
  watchlist = [],
  triggerReliability,
  onNavigateToInsights,
  tradingHistoryCount = 0,
  tradingHistoryTotalProfit = 0,
  tradingHistoryAvgProfit = 0,
  tradingHistoryAvgDays = 0,
  tradingHistoryWinRate = 0,
  tradingHistoryWinCount = 0,
  tradingHistoryLossCount = 0,
  market = "KR",
}: MetricsCardsProps) {
  const { language, t } = useLanguage()
  const ko = language === "ko"

  const formatCurrency = (value: number) => formatCurrencyUtil(value, market, language as "ko" | "en")
  const formatPercent = (value: number) => `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`
  const toneOf = (v: number): Tone => (v > 0 ? "gain" : v < 0 ? "loss" : "neutral")

  const seasonInfo = getSeasonInfo(market)
  const daysElapsed = getDaysElapsed(market)
  const isUSMarket = market === "US"

  const rt = summary.real_trading
  const accountMissing = !(
    rt.total_eval_amount ||
    rt.available_amount ||
    rt.total_cash ||
    rt.deposit ||
    rt.total_stocks
  )

  const totalAssets =
    rt.total_assets || (rt.total_eval_amount || 0) + (rt.available_amount || 0)
  const seasonStartAmount = seasonInfo.startAmount
  const totalAssetsReturn =
    totalAssets > 0 ? ((totalAssets - seasonStartAmount) / seasonStartAmount) * 100 : 0
  const totalCash = rt.total_cash || rt.deposit || 0
  const cashRatio = totalAssets > 0 ? (totalCash / totalAssets) * 100 : 0

  // Derive latest market pulse from current holdings or latest watchlist item
  const latestPulseRaw =
    holdings.find((h) => h.scenario?.market_pulse)?.scenario?.market_pulse ||
    watchlist.find((w) => w.scenario?.market_pulse)?.scenario?.market_pulse ||
    null
  const latestPulse = formatRegimeLabel(latestPulseRaw)

  const openStocks = summary.portfolio.total_stocks || 0
  const allocatedSlots = summary.portfolio.allocated_slots
  const unrealizedReturn = summary.portfolio.total_profit || 0
  const avgUnrealized = summary.portfolio.avg_profit_rate || 0

  const bestTriggerItem = triggerReliability?.best_trigger
    ? triggerReliability.trigger_reliability.find(
        (item) => item.trigger_type === triggerReliability.best_trigger
      )
    : undefined

  return (
    <section aria-label={ko ? "포트폴리오 핵심 지표" : "Portfolio Summary"} className="space-y-3">
      {/* Compact Context & Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-medium text-foreground">
            {isUSMarket ? (ko ? "미국 시뮬레이터" : "US Simulator") : t("metrics.simulator")}
          </span>
          <span className="font-mono tabular-nums">
            {seasonInfo.seasonName} · {seasonInfo.startDate.replace(/-/g, ".")} · {daysElapsed}
            {t("metrics.elapsed")}
          </span>
          {latestPulse && (
            <span className="inline-flex items-center gap-1.5 text-foreground/80">
              <span className="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />
              <span>{ko ? "시장 상태" : "Regime"}: {latestPulse}</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {accountMissing && (
            <span className="text-[11px] text-muted-foreground">
              {ko
                ? `실전 계좌 (${seasonInfo.seasonName}): 스냅샷 대기 중`
                : `Real account (${seasonInfo.seasonName}): awaiting snapshot`}
            </span>
          )}
          {bestTriggerItem && onNavigateToInsights && (
            <button
              type="button"
              onClick={onNavigateToInsights}
              className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <Shield className="size-3" aria-hidden="true" />
              <span>
                {ko ? "최우수 트리거" : "Top trigger"}:{" "}
                <span className="text-foreground font-medium">{bestTriggerItem.trigger_type}</span>{" "}
                <span className="font-mono">({bestTriggerItem.grade})</span>
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Real Trading Strip (rendered only when live broker data is present) */}
      {!accountMissing && (
        <div className="rounded-lg border border-border/80 bg-card/40 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border/70">
          <div className="px-4 py-3 space-y-1">
            <p className="text-xs text-muted-foreground">{t("metrics.realTotalAssets")}</p>
            <div className="flex items-baseline gap-2">
              <p className={`font-mono tabular-nums text-xl font-semibold ${TONE_CLASS[toneOf(totalAssetsReturn)]}`}>
                {formatCurrency(totalAssets)}
              </p>
              <span className={`font-mono tabular-nums text-xs ${TONE_CLASS[toneOf(totalAssetsReturn)]}`}>
                {formatPercent(totalAssetsReturn)}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
              {t("metrics.startAmount")} {formatCurrency(seasonStartAmount)}
            </p>
          </div>
          <div className="px-4 py-3 space-y-1">
            <p className="text-xs text-muted-foreground">{t("metrics.realHoldingsProfit")}</p>
            <div className="flex items-baseline gap-2">
              <p className={`font-mono tabular-nums text-xl font-semibold ${TONE_CLASS[toneOf(rt.total_profit_amount || 0)]}`}>
                {formatCurrency(rt.total_profit_amount || 0)}
              </p>
              <span className={`font-mono tabular-nums text-xs ${TONE_CLASS[toneOf(rt.total_profit_amount || 0)]}`}>
                {formatPercent(rt.total_profit_rate || 0)}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground">{t("metrics.excludeRealized")}</p>
          </div>
          <div className="px-4 py-3 space-y-1">
            <p className="text-xs text-muted-foreground">{t("metrics.cashAndStability")}</p>
            <div className="flex items-baseline gap-2">
              <p className="font-mono tabular-nums text-xl font-semibold text-foreground">
                {formatCurrency(totalCash)}
              </p>
              <span className="font-mono tabular-nums text-xs text-muted-foreground">
                {cashRatio.toFixed(1)}% {ko ? "현금" : "cash"}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
              {rt.total_stocks || 0} {ko ? "종목 보유" : pluralize(rt.total_stocks || 0, "position")}
            </p>
          </div>
        </div>
      )}

      {/* Primary Hairline-Divided Simulator KPI Ribbon */}
      <div className="rounded-lg border border-border/80 bg-card/30 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border/70">
        {/* 1. Open Positions / Slot Usage */}
        <div className="px-4 py-3.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {ko ? "보유 슬롯" : "Open Positions"}
            </span>
            <SlotExposureBar used={openStocks} total={10} />
          </div>
          <p className="font-mono tabular-nums text-2xl font-semibold tracking-tight text-foreground">
            {summary.portfolio.slot_usage || `${openStocks}/10`}
          </p>
          <p className="text-xs text-muted-foreground font-mono tabular-nums">
            {allocatedSlots !== undefined && allocatedSlots < openStocks
              ? `${ko ? "실할당" : "Allocated"} ${allocatedSlots.toFixed(2)} ${ko ? "슬롯" : "slots"}`
              : `${ko ? `${openStocks}종목 보유 중` : `${pluralize(openStocks, "active holding")}`}`}
          </p>
        </div>

        {/* 2. Unrealized Return */}
        <div className="px-4 py-3.5 space-y-1.5">
          <span className="text-xs text-muted-foreground block">
            {ko ? "보유 평가 수익률" : "Unrealized Return"}
          </span>
          <p className={`font-mono tabular-nums text-2xl font-semibold tracking-tight ${TONE_CLASS[toneOf(unrealizedReturn)]}`}>
            {formatPercent(unrealizedReturn)}
          </p>
          <p className="text-xs text-muted-foreground font-mono tabular-nums">
            {ko ? "종목 평균" : "Avg position"} {formatPercent(avgUnrealized)}
          </p>
        </div>

        {/* 3. Realized Return */}
        <div className="px-4 py-3.5 space-y-1.5">
          <span className="text-xs text-muted-foreground block">
            {ko ? "실현 수익 (매도 합산)" : "Realized Return (Sold)"}
          </span>
          <p
            className={`font-mono tabular-nums text-2xl font-semibold tracking-tight ${
              tradingHistoryCount === 0
                ? "text-foreground"
                : TONE_CLASS[toneOf(tradingHistoryTotalProfit)]
            }`}
          >
            {tradingHistoryCount > 0 ? formatPercent(tradingHistoryTotalProfit) : "—"}
          </p>
          <p className="text-xs text-muted-foreground font-mono tabular-nums">
            {tradingHistoryCount > 0
              ? `${tradingHistoryWinCount}W · ${tradingHistoryLossCount}L (${ko ? "평균" : "avg"} ${formatPercent(tradingHistoryAvgProfit)})`
              : t("metrics.onlyHolding")}
          </p>
        </div>

        {/* 4. Win Rate & Avg Holding */}
        <div className="px-4 py-3.5 space-y-1.5">
          <span className="text-xs text-muted-foreground block">
            {ko ? "승률 · 평균 보유일" : "Win Rate · Avg Hold"}
          </span>
          <p className="font-mono tabular-nums text-2xl font-semibold tracking-tight text-foreground">
            {tradingHistoryCount > 0 ? `${tradingHistoryWinRate.toFixed(0)}%` : "—"}
            <span className="ml-2 text-base font-normal text-muted-foreground">
              {tradingHistoryCount > 0 ? `${Math.round(tradingHistoryAvgDays)}${t("common.days")}` : ""}
            </span>
          </p>
          <p className="text-xs text-muted-foreground font-mono tabular-nums">
            {tradingHistoryCount > 0
              ? `${ko ? `${tradingHistoryCount}건 청산` : pluralize(tradingHistoryCount, "closed trade")}`
              : t("metrics.updateOnSell")}
          </p>
        </div>
      </div>
    </section>
  )
}
