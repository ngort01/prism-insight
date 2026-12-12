"use client"

import { useMemo, useState, type ReactNode } from "react"
import { ArrowDown, ArrowUp, ArrowUpDown, Check, AlertTriangle, ChevronRight, HelpCircle, Search } from "lucide-react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { useLanguage } from "@/components/language-provider"
import { formatCurrency as formatCurrencyUtil } from "@/lib/currency"
import { formatKeyLevelLabel, formatPeriodLabel, formatRegimeLabel, pluralize } from "@/lib/stock-helpers"
import type { Trade, Summary, PrismPerformance, MarketCondition, Market } from "@/types/dashboard"

interface TradingHistoryPageProps {
  history: Trade[]
  summary: Summary
  prismPerformance?: PrismPerformance[]
  marketCondition?: MarketCondition[]
  market?: Market
}

type OutcomeFilter = "all" | "win" | "loss"
type SortKey = "ticker" | "profitRate" | "buyPrice" | "sellPrice" | "holdingDays" | "sellDate"
type HelpLine = [string, string]

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })
const AMBER = "text-amber-600 dark:text-amber-400"

export function TradingHistoryPage({
  history,
  summary,
  prismPerformance = [],
  marketCondition = [],
  market = "KR",
}: TradingHistoryPageProps) {
  const { t, language } = useLanguage()
  const ko = language === "ko"

  const [searchQuery, setSearchQuery] = useState("")
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("all")
  const [sortKey, setSortKey] = useState<SortKey>("sellDate")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc")
  const [sortAnnouncement, setSortAnnouncement] = useState("")
  const [selectedTrade, setSelectedTrade] = useState<Trade | null>(null)

  const formatCurrency = (value: number) =>
    formatCurrencyUtil(value, market, language as "ko" | "en")

  const formatPercent = (value: number) =>
    `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`

  const formatDate = (dateString: string) => {
    const date = new Date(dateString)
    if (isNaN(date.getTime())) return dateString
    return date.toLocaleDateString(ko ? "ko-KR" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    })
  }

  const formatShortDate = (dateString: string) => {
    const date = new Date(dateString)
    if (isNaN(date.getTime())) return dateString
    return date.toLocaleDateString(ko ? "ko-KR" : "en-US", {
      month: "short",
      day: "numeric",
    })
  }

  const { total_trades, win_rate, avg_holding_days } = summary.trading

  const bestTrade = useMemo(
    () =>
      history.reduce(
        (best, trade) => (trade.profit_rate > best.profit_rate ? trade : best),
        history[0]
      ),
    [history]
  )

  const worstTrade = useMemo(
    () =>
      history.reduce(
        (worst, trade) => (trade.profit_rate < worst.profit_rate ? trade : worst),
        history[0]
      ),
    [history]
  )

  const sectorPerformance = useMemo(() => {
    const acc: Record<string, { total: number; count: number; avgProfit: number }> = {}
    for (const trade of history) {
      const sector = trade.scenario?.sector || t("common.other")
      if (!acc[sector]) acc[sector] = { total: 0, count: 0, avgProfit: 0 }
      acc[sector].total += trade.profit_rate
      acc[sector].count += 1
      acc[sector].avgProfit = acc[sector].total / acc[sector].count
    }
    return Object.entries(acc)
      .sort(([, a], [, b]) => b.avgProfit - a.avgProfit)
      .slice(0, 3)
  }, [history, t])

  const periodPerformance = useMemo(() => {
    const acc: Record<
      string,
      {
        total: number
        count: number
        avgProfit: number
        winTotal: number
        winCount: number
        avgWin: number
        lossTotal: number
        lossCount: number
        avgLoss: number
      }
    > = {}
    for (const trade of history) {
      const period = trade.scenario?.investment_period || t("common.unclassified")
      if (!acc[period]) {
        acc[period] = {
          total: 0,
          count: 0,
          avgProfit: 0,
          winTotal: 0,
          winCount: 0,
          avgWin: 0,
          lossTotal: 0,
          lossCount: 0,
          avgLoss: 0,
        }
      }
      acc[period].total += trade.profit_rate
      acc[period].count += 1
      acc[period].avgProfit = acc[period].total / acc[period].count
      if (trade.profit_rate >= 0) {
        acc[period].winTotal += trade.profit_rate
        acc[period].winCount += 1
        acc[period].avgWin = acc[period].winTotal / acc[period].winCount
      } else {
        acc[period].lossTotal += trade.profit_rate
        acc[period].lossCount += 1
        acc[period].avgLoss = acc[period].lossTotal / acc[period].lossCount
      }
    }
    return Object.entries(acc)
  }, [history, t])

  const winningTrades = history.filter((tr) => tr.profit_rate >= 0)
  const losingTrades = history.filter((tr) => tr.profit_rate < 0)

  const avgWinRate =
    winningTrades.length > 0
      ? winningTrades.reduce((sum, tr) => sum + tr.profit_rate, 0) / winningTrades.length
      : 0

  const avgLossRate =
    losingTrades.length > 0
      ? losingTrades.reduce((sum, tr) => sum + tr.profit_rate, 0) / losingTrades.length
      : 0

  const totalProfit = winningTrades.reduce((sum, tr) => sum + tr.profit_rate, 0)
  const totalLoss = Math.abs(losingTrades.reduce((sum, tr) => sum + tr.profit_rate, 0))
  const profitFactor =
    totalLoss > 0 ? totalProfit / totalLoss : totalProfit > 0 ? Infinity : 0

  const riskRewardRatio =
    Math.abs(avgLossRate) > 0
      ? avgWinRate / Math.abs(avgLossRate)
      : avgWinRate > 0
        ? Infinity
        : 0

  const { maxConsecutiveWins } = useMemo(() => {
    let maxWins = 0
    let curWins = 0
    const chronological = [...history].sort(
      (a, b) => new Date(a.sell_date).getTime() - new Date(b.sell_date).getTime()
    )
    for (const tr of chronological) {
      if (tr.profit_rate >= 0) {
        curWins++
        maxWins = Math.max(maxWins, curWins)
      } else {
        curWins = 0
      }
    }
    return { maxConsecutiveWins: maxWins }
  }, [history])

  const prismMDD = useMemo(() => {
    let maxReturn = -Infinity
    let maxDrawdown = 0
    for (const perf of prismPerformance) {
      if (perf.prism_simulator_return > maxReturn) {
        maxReturn = perf.prism_simulator_return
      }
      maxDrawdown = Math.max(maxDrawdown, maxReturn - perf.prism_simulator_return)
    }
    return maxDrawdown
  }, [prismPerformance])

  const riskMetrics = useMemo(() => {
    if (prismPerformance.length < 2 || marketCondition.length < 2) {
      return { alpha: 0, beta: 0, sharpeRatio: 0, informationRatio: 0, startDate: "", endDate: "", dataPoints: 0 }
    }
    const seasonStart = market === "US" ? "2026-01-20" : "2025-09-29"
    const filteredMarket = marketCondition
      .filter((m) => m.date >= seasonStart)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

    if (filteredMarket.length < 2) {
      return { alpha: 0, beta: 0, sharpeRatio: 0, informationRatio: 0, startDate: "", endDate: "", dataPoints: 0 }
    }

    const indexVal = (m: MarketCondition) => (market === "US" ? m.spx_index : m.kospi_index) ?? 0
    const startIdx = indexVal(filteredMarket[0])
    if (startIdx === 0) {
      return { alpha: 0, beta: 0, sharpeRatio: 0, informationRatio: 0, startDate: "", endDate: "", dataPoints: 0 }
    }

    const prismMap = new Map<string, number>()
    prismPerformance.forEach((p) => prismMap.set(p.date, p.prism_simulator_return))

    const prismDailyReturns: number[] = []
    const marketDailyReturns: number[] = []

    for (let i = 1; i < filteredMarket.length; i++) {
      const prevPrism = prismMap.get(filteredMarket[i - 1].date) || 0
      const currPrism = prismMap.get(filteredMarket[i].date) || 0
      prismDailyReturns.push(currPrism - prevPrism)

      const prevIdx = indexVal(filteredMarket[i - 1])
      const currIdx = indexVal(filteredMarket[i])
      marketDailyReturns.push(prevIdx > 0 ? ((currIdx - prevIdx) / prevIdx) * 100 : 0)
    }

    if (prismDailyReturns.length === 0) {
      return { alpha: 0, beta: 0, sharpeRatio: 0, informationRatio: 0, startDate: "", endDate: "", dataPoints: 0 }
    }

    const latestPrism = prismPerformance[prismPerformance.length - 1]?.prism_simulator_return || 0
    const latestIdx = indexVal(filteredMarket[filteredMarket.length - 1]) || startIdx
    const totalMarketReturn = ((latestIdx - startIdx) / startIdx) * 100
    const alpha = latestPrism - totalMarketReturn

    const avgPrism = prismDailyReturns.reduce((a, b) => a + b, 0) / prismDailyReturns.length
    const avgMkt = marketDailyReturns.reduce((a, b) => a + b, 0) / marketDailyReturns.length

    let cov = 0
    let mktVar = 0
    let prismVar = 0
    for (let i = 0; i < prismDailyReturns.length; i++) {
      const pd = prismDailyReturns[i] - avgPrism
      const md = marketDailyReturns[i] - avgMkt
      cov += pd * md
      mktVar += md * md
      prismVar += pd * pd
    }
    cov /= prismDailyReturns.length
    mktVar /= prismDailyReturns.length
    prismVar /= prismDailyReturns.length

    const beta = mktVar > 0 ? cov / mktVar : 0
    const tradingDays = prismDailyReturns.length
    const annualRf = 3
    const annStd = Math.sqrt(prismVar) * Math.sqrt(252)
    const annRet = (latestPrism / tradingDays) * 252
    const sharpeRatio = annStd > 0 ? (annRet - annualRf) / annStd : 0

    const trackingErrors = prismDailyReturns.map((p, i) => p - marketDailyReturns[i])
    const avgTe = trackingErrors.reduce((a, b) => a + b, 0) / trackingErrors.length
    const teVar =
      trackingErrors.reduce((sum, te) => sum + (te - avgTe) ** 2, 0) / trackingErrors.length
    const annTe = Math.sqrt(teVar) * Math.sqrt(252)
    const annAlpha = (alpha / tradingDays) * 252
    const informationRatio = annTe > 0 ? annAlpha / annTe : 0

    return {
      alpha,
      beta,
      sharpeRatio,
      informationRatio,
      startDate: filteredMarket[0]?.date || "",
      endDate: filteredMarket[filteredMarket.length - 1]?.date || "",
      dataPoints: filteredMarket.length,
    }
  }, [prismPerformance, marketCondition, market])

  const filteredTrades = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const list = history.filter((tr) => {
      if (outcomeFilter === "win" && tr.profit_rate < 0) return false
      if (outcomeFilter === "loss" && tr.profit_rate >= 0) return false
      if (q) {
        const hay = `${tr.ticker} ${tr.company_name} ${tr.scenario?.sector || ""} ${tr.scenario?.rationale || ""}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    const factor = sortDir === "asc" ? 1 : -1
    return [...list].sort((a, b) => {
      switch (sortKey) {
        case "ticker":
          return factor * collator.compare(a.ticker, b.ticker)
        case "profitRate":
          return factor * (a.profit_rate - b.profit_rate)
        case "buyPrice":
          return factor * (a.buy_price - b.buy_price)
        case "sellPrice":
          return factor * (a.sell_price - b.sell_price)
        case "holdingDays":
          return factor * (a.holding_days - b.holding_days)
        case "sellDate":
          return factor * a.sell_date.localeCompare(b.sell_date)
        default:
          return 0
      }
    })
  }, [history, searchQuery, outcomeFilter, sortKey, sortDir])

  const handleSort = (key: SortKey, label: string) => {
    const nextDir: "asc" | "desc" =
      sortKey === key ? (sortDir === "asc" ? "desc" : "asc") : key === "ticker" ? "asc" : "desc"
    setSortKey(key)
    setSortDir(nextDir)
    setSortAnnouncement(
      `Sorted by ${label}, ${nextDir === "asc" ? "ascending" : "descending"}, ${filteredTrades.length} trades`
    )
  }

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="size-3 opacity-35" aria-hidden="true" />
    return sortDir === "asc" ? (
      <ArrowUp className="size-3 text-foreground" aria-hidden="true" />
    ) : (
      <ArrowDown className="size-3 text-foreground" aria-hidden="true" />
    )
  }

  const sortableHead = (key: SortKey, label: string, align: "left" | "right" = "right") => {
    const isSorted = sortKey === key
    return (
      <TableHead
        scope="col"
        aria-sort={isSorted ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
        className={`h-9 p-0 text-xs font-normal text-muted-foreground ${
          align === "left" ? "text-left" : "text-right"
        }`}
      >
        <button
          type="button"
          aria-description="Sortable"
          onClick={() => handleSort(key, label)}
          className={`inline-flex w-full h-9 items-center gap-1 px-3 hover:text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring ${
            align === "left" ? "justify-start first:pl-4" : "justify-end"
          }`}
        >
          <span>{label}</span>
          {renderSortIcon(key)}
        </button>
      </TableHead>
    )
  }

  const signTone = (v: number) => (v >= 0 ? "text-success" : "text-destructive")
  const tierTone = (good: boolean, ok: boolean) =>
    good ? "text-success" : ok ? AMBER : "text-destructive"

  const helpIcon = (label: string, text: string, lines: HelpLine[]) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="text-muted-foreground/60 hover:text-muted-foreground cursor-help"
        >
          <HelpCircle className="size-3.5" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs p-3">
        <p className="font-medium mb-1">{label}</p>
        <p className="text-xs mb-2">{text}</p>
        <div className="text-xs space-y-1 border-t border-border/50 pt-2">
          {lines.map(([cls, line]) => (
            <p key={line} className={cls}>
              {line}
            </p>
          ))}
        </div>
      </TooltipContent>
    </Tooltip>
  )

  return (
    <TooltipProvider>
      <div className="space-y-4">
        {/* Compact Header */}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {t("trading.title")}
            </h2>
            <p className="text-xs text-muted-foreground">{t("trading.description")}</p>
          </div>
          <span className="text-xs text-muted-foreground font-mono tabular-nums">
            {ko ? `${total_trades || 0}건 완료` : pluralize(total_trades || 0, "closed trade")}
          </span>
        </div>

        {/* Unified 4-Column Hairline KPI Ribbon */}
        <div className="rounded-lg border border-border/80 bg-card/30 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border/70">
          {/* 1. Closed Trades & Win Rate */}
          <div className="px-4 py-3.5 space-y-1">
            <span className="text-xs text-muted-foreground block">
              {t("trading.totalTrades")} · {t("trading.winRate")}
            </span>
            <p className="font-mono tabular-nums text-xl font-semibold text-foreground">
              {total_trades || 0}
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                {history.length > 0 ? `${(win_rate || 0).toFixed(0)}% WR` : "—"}
              </span>
            </p>
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
              {winningTrades.length}W · {losingTrades.length}L
            </p>
          </div>

          {/* 2. Avg Win / Avg Loss & R/R */}
          <div className="px-4 py-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>{t("trading.avgWinShort")} / {t("trading.avgLossShort")}</span>
              {helpIcon(t("trading.riskRewardRatio"), t("trading.riskRewardTooltip"), [
                ["text-success", t("trading.riskRewardGood")],
                [AMBER, t("trading.riskRewardNeutral")],
                ["text-destructive", t("trading.riskRewardBad")],
              ])}
            </div>
            <p className="font-mono tabular-nums text-xl font-semibold">
              <span className="text-success">
                {winningTrades.length > 0 ? formatPercent(avgWinRate) : "—"}
              </span>
              <span className="mx-1.5 text-muted-foreground font-normal text-base">/</span>
              <span className="text-destructive">
                {losingTrades.length > 0 ? formatPercent(avgLossRate) : "—"}
              </span>
            </p>
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
              R/R{" "}
              <span className={history.length > 0 ? tierTone(riskRewardRatio >= 2, riskRewardRatio >= 1) : ""}>
                {history.length > 0
                  ? riskRewardRatio === Infinity
                    ? "∞"
                    : `${riskRewardRatio.toFixed(2)}x`
                  : "—"}
              </span>
            </p>
          </div>

          {/* 3. Profit Factor & Max Streak */}
          <div className="px-4 py-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>{t("trading.profitFactor")}</span>
              {helpIcon(t("trading.profitFactor"), t("trading.profitFactorTooltip"), [
                ["text-success", t("trading.profitFactorGood")],
                [AMBER, t("trading.profitFactorNeutral")],
                ["text-destructive", t("trading.profitFactorBad")],
              ])}
            </div>
            <p
              className={`font-mono tabular-nums text-xl font-semibold ${
                history.length > 0
                  ? tierTone(profitFactor >= 1.5, profitFactor >= 1)
                  : "text-foreground"
              }`}
            >
              {history.length > 0 ? (profitFactor === Infinity ? "∞" : profitFactor.toFixed(2)) : "—"}
            </p>
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
              {t("trading.maxWinStreak")}: {maxConsecutiveWins}
            </p>
          </div>

          {/* 4. MDD & Avg Hold */}
          <div className="px-4 py-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>{t("trading.mdd")} · {t("trading.avgHoldingDaysShort")}</span>
              {helpIcon(t("trading.mdd"), t("trading.mddTooltip"), [
                ["text-success", t("trading.mddGood")],
                [AMBER, t("trading.mddNeutral")],
                ["text-destructive", t("trading.mddBad")],
              ])}
            </div>
            <p className="font-mono tabular-nums text-xl font-semibold">
              <span className={tierTone(prismMDD <= 10, prismMDD <= 20)}>
                {prismMDD > 0 ? `-${prismMDD.toFixed(2)}%` : "0.00%"}
              </span>
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                {history.length > 0 ? `${(avg_holding_days || 0).toFixed(0)}${t("common.days")}` : "—"}
              </span>
            </p>
            <p className="text-[11px] text-muted-foreground">
              {t("trading.mddDesc")}
            </p>
          </div>
        </div>

        {/* Compact Risk-Adjusted Strip */}
        {prismPerformance.length > 0 && marketCondition.length > 0 && riskMetrics.dataPoints > 0 && (
          <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border/70 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
                {t("trading.riskAdjustedMetrics")}
              </h3>
              <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                {riskMetrics.startDate} ~ {riskMetrics.endDate} ({riskMetrics.dataPoints}{t("common.days")})
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border/70">
              <div className="px-4 py-3 space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span>{t("trading.alpha")}</span>
                  {helpIcon(t("trading.alpha"), t("trading.alphaTooltip"), [
                    ["text-success", t("trading.alphaGood")],
                    ["text-destructive", t("trading.alphaBad")],
                  ])}
                </div>
                <p className={`font-mono tabular-nums text-lg font-semibold ${signTone(riskMetrics.alpha)}`}>
                  {formatPercent(riskMetrics.alpha)}
                </p>
                <p className="text-[11px] text-muted-foreground">{t("trading.alphaDesc")}</p>
              </div>

              <div className="px-4 py-3 space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span>{t("trading.beta")}</span>
                  {helpIcon(t("trading.beta"), t("trading.betaTooltip"), [
                    ["", t("trading.betaLow")],
                    ["", t("trading.betaNeutral")],
                    ["", t("trading.betaHigh")],
                  ])}
                </div>
                <p className="font-mono tabular-nums text-lg font-semibold text-foreground">
                  {riskMetrics.beta.toFixed(2)}
                </p>
                <p className="text-[11px] text-muted-foreground">{t("trading.betaDesc")}</p>
              </div>

              <div className="px-4 py-3 space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span>{t("trading.sharpeRatio")}</span>
                  {helpIcon(t("trading.sharpeRatio"), t("trading.sharpeTooltip"), [
                    ["text-success", t("trading.sharpeGood")],
                    ["", t("trading.sharpeNeutral")],
                    ["text-destructive", t("trading.sharpeBad")],
                  ])}
                </div>
                <p
                  className={`font-mono tabular-nums text-lg font-semibold ${
                    riskMetrics.sharpeRatio >= 1
                      ? "text-success"
                      : riskMetrics.sharpeRatio >= 0
                        ? "text-foreground"
                        : "text-destructive"
                  }`}
                >
                  {riskMetrics.sharpeRatio.toFixed(2)}
                </p>
                <p className="text-[11px] text-muted-foreground">{t("trading.sharpeDesc")}</p>
              </div>

              <div className="px-4 py-3 space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span>{t("trading.informationRatio")}</span>
                  {helpIcon(t("trading.informationRatio"), t("trading.irTooltip"), [
                    ["text-success", t("trading.irGood")],
                    ["", t("trading.irNeutral")],
                    ["text-destructive", t("trading.irBad")],
                  ])}
                </div>
                <p
                  className={`font-mono tabular-nums text-lg font-semibold ${
                    riskMetrics.informationRatio >= 0.5
                      ? "text-success"
                      : riskMetrics.informationRatio >= 0
                        ? "text-foreground"
                        : "text-destructive"
                  }`}
                >
                  {riskMetrics.informationRatio.toFixed(2)}
                </p>
                <p className="text-[11px] text-muted-foreground">{t("trading.informationRatioDesc")}</p>
              </div>
            </div>
          </section>
        )}

        {/* Flat Breakdown Strip (Best/Worst when >=2 + Sector + Period) */}
        {history.length > 0 && (
          <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden divide-y divide-border/70">
            {history.length >= 2 && bestTrade && worstTrade && (
              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border/70">
                {[
                  { label: t("trading.bestTrade"), trade: bestTrade },
                  { label: t("trading.worstTrade"), trade: worstTrade },
                ].map(({ label, trade }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setSelectedTrade(trade)}
                    className="px-4 py-3 text-left hover:bg-muted/40 transition-colors flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <span className="text-[11px] uppercase tracking-wider text-muted-foreground block">
                        {label}
                      </span>
                      <p className="text-sm font-medium text-foreground truncate mt-0.5">
                        <span className="font-mono font-semibold mr-2">{trade.ticker}</span>
                        {trade.company_name}
                      </p>
                      <p className="text-[11px] text-muted-foreground font-mono tabular-nums mt-0.5">
                        {formatShortDate(trade.buy_date)} → {formatShortDate(trade.sell_date)} · {trade.holding_days}
                        {t("common.days")}
                      </p>
                    </div>
                    <span className={`font-mono tabular-nums text-lg font-semibold shrink-0 ${signTone(trade.profit_rate)}`}>
                      {formatPercent(trade.profit_rate)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {(sectorPerformance.length > 0 || periodPerformance.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border/70">
                {sectorPerformance.length > 0 && (
                  <div className="px-4 py-3 space-y-2">
                    <h3 className="text-xs font-semibold text-foreground">
                      {t("trading.sectorPerformanceTop3")}
                    </h3>
                    <div className="divide-y divide-border/60">
                      {sectorPerformance.map(([sector, d], idx) => (
                        <div key={sector} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                          <div className="flex items-baseline gap-2.5 min-w-0">
                            <span className="font-mono text-muted-foreground">{idx + 1}</span>
                            <span className="text-foreground truncate">{sector}</span>
                            <span className="font-mono text-muted-foreground">({d.count})</span>
                          </div>
                          <span className={`font-mono tabular-nums font-medium ${signTone(d.avgProfit)}`}>
                            {formatPercent(d.avgProfit)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {periodPerformance.length > 0 && (
                  <div className="px-4 py-3 space-y-2">
                    <h3 className="text-xs font-semibold text-foreground">
                      {t("trading.periodPerformance")}
                    </h3>
                    <div className="divide-y divide-border/60">
                      {periodPerformance.map(([period, d]) => (
                        <div key={period} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span className="text-foreground font-medium">{formatPeriodLabel(period)}</span>
                            <span className="font-mono text-muted-foreground">({d.count})</span>
                            <span className="hidden sm:inline font-mono text-[11px] text-muted-foreground">
                              {d.winCount > 0 ? `W ${formatPercent(d.avgWin)}` : ""}
                              {d.winCount > 0 && d.lossCount > 0 ? " · " : ""}
                              {d.lossCount > 0 ? `L ${formatPercent(d.avgLoss)}` : ""}
                            </span>
                          </div>
                          <span className={`font-mono tabular-nums font-medium ${signTone(d.avgProfit)}`}>
                            {formatPercent(d.avgProfit)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* Search & Outcome Filter Bar */}
        {history.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative w-full sm:w-64">
                <Search
                  className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="trades-search"
                  name="trades-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={ko ? "티커, 종목명, 섹터 검색..." : "Search ticker, company, sector..."}
                  aria-label={ko ? "거래 내역 검색" : "Search closed trades"}
                  className="h-8 w-full rounded-md border border-border/80 bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
                />
              </div>

              <div className="flex items-center rounded-md border border-border/80 p-0.5 gap-0.5" role="group" aria-label={t("trading.filters")}>
                {(
                  [
                    { id: "all", label: `${t("trading.all")} (${history.length})` },
                    { id: "win", label: `${t("trading.profit")} (${winningTrades.length})` },
                    { id: "loss", label: `${t("trading.loss")} (${losingTrades.length})` },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={outcomeFilter === opt.id}
                    onClick={() => setOutcomeFilter(opt.id)}
                    className={`px-2 py-1 rounded text-xs transition-colors ${
                      outcomeFilter === opt.id
                        ? "bg-secondary text-foreground font-medium"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div role="status" className="sr-only">
          {sortAnnouncement}
        </div>

        {/* Sortable Trade Ledger Table */}
        {history.length === 0 ? (
          <section className="rounded-lg border border-border/80 bg-card/30 px-4 py-6">
            <p className="text-sm text-muted-foreground">{t("trading.noData")}</p>
          </section>
        ) : filteredTrades.length === 0 ? (
          <section className="rounded-lg border border-border/80 bg-card/30 px-4 py-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {ko ? "조건에 맞는 거래가 없습니다." : "No trades match the current filters."}
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("")
                setOutcomeFilter("all")
              }}
              className="text-xs font-medium text-foreground underline underline-offset-4"
            >
              {ko ? "필터 초기화" : "Reset filters"}
            </button>
          </section>
        ) : (
          <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
            <div
              role="region"
              aria-label={t("trading.detailedHistory")}
              tabIndex={0}
              className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent border-border/70">
                    {sortableHead("ticker", ko ? "종목" : "Stock", "left")}
                    {sortableHead("profitRate", t("trading.profitRate"))}
                    {sortableHead("buyPrice", t("trading.buyPrice"))}
                    {sortableHead("sellPrice", t("trading.sellPrice"))}
                    <TableHead scope="col" className="h-9 px-3 text-right text-xs font-normal text-muted-foreground">
                      {t("trading.aiTargetPrice")}
                    </TableHead>
                    {sortableHead("holdingDays", t("trading.holdingDays"))}
                    {sortableHead("sellDate", t("trading.sellDate"))}
                    <TableHead className="w-8 pr-3" aria-hidden="true" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredTrades.map((trade) => {
                    const targetAchievement =
                      trade.scenario?.target_price && trade.scenario.target_price > 0
                        ? `${((trade.sell_price / trade.scenario.target_price) * 100).toFixed(0)}%`
                        : null
                    return (
                      <TableRow
                        key={trade.id}
                        tabIndex={0}
                        onClick={() => setSelectedTrade(trade)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault()
                            setSelectedTrade(trade)
                          }
                        }}
                        className="group cursor-pointer border-border/60 hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none transition-colors"
                      >
                        <TableCell className="pl-4 py-3 whitespace-normal min-w-[180px]">
                          <div className="flex items-baseline gap-2">
                            <span className="font-mono font-semibold text-[13px] text-foreground">
                              {trade.ticker}
                            </span>
                            {(trade.allocation ?? 1) < 1 && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                {Math.round((trade.allocation ?? 1) * 100)}% slot
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate max-w-[220px]">
                            {trade.company_name}
                            {trade.scenario?.sector ? ` · ${trade.scenario.sector}` : ""}
                          </p>
                        </TableCell>

                        <TableCell className="px-3 py-3 text-right font-mono tabular-nums text-[13px]">
                          <span className={`font-semibold ${signTone(trade.profit_rate)}`}>
                            {formatPercent(trade.profit_rate)}
                          </span>
                          {(trade.allocation ?? 1) < 1 && (
                            <div className="text-[11px] text-muted-foreground">
                              slot {formatPercent(trade.slot_profit_rate ?? trade.profit_rate * (trade.allocation ?? 1))}
                            </div>
                          )}
                        </TableCell>

                        <TableCell className="px-3 py-3 text-right font-mono tabular-nums text-[13px] text-muted-foreground">
                          {formatCurrency(trade.buy_price)}
                        </TableCell>

                        <TableCell className="px-3 py-3 text-right font-mono tabular-nums text-[13px] font-medium text-foreground">
                          {formatCurrency(trade.sell_price)}
                        </TableCell>

                        <TableCell className="px-3 py-3 text-right font-mono tabular-nums text-[13px]">
                          {trade.scenario?.target_price ? (
                            <div>
                              <span className="text-success">{formatCurrency(trade.scenario.target_price)}</span>
                              {targetAchievement && (
                                <div className="text-[11px] text-muted-foreground">
                                  {targetAchievement}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>

                        <TableCell className="px-3 py-3 text-right font-mono tabular-nums text-[13px] text-foreground">
                          {trade.holding_days}
                          {t("common.days")}
                        </TableCell>

                        <TableCell className="px-3 py-3 text-right font-mono tabular-nums text-xs text-muted-foreground whitespace-nowrap">
                          {formatShortDate(trade.sell_date)}
                        </TableCell>

                        <TableCell className="pr-3 text-right">
                          <ChevronRight
                            className="size-4 text-muted-foreground/40 group-hover:text-foreground transition-colors inline-block"
                            aria-hidden="true"
                          />
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </section>
        )}

        {/* Slide-Over Trade Inspector Sheet */}
        <TradeInspectorSheet
          trade={selectedTrade}
          onClose={() => setSelectedTrade(null)}
          market={market}
          formatCurrency={formatCurrency}
          formatPercent={formatPercent}
          formatDate={formatDate}
        />
      </div>
    </TooltipProvider>
  )
}

function InspectorSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pt-4 first:pt-0 space-y-1.5">
      <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</h4>
      <div className="text-[13px] text-foreground/90 leading-relaxed max-w-[65ch]">{children}</div>
    </div>
  )
}

function TradeInspectorSheet({
  trade,
  onClose,
  market,
  formatCurrency,
  formatPercent,
  formatDate,
}: {
  trade: Trade | null
  onClose: () => void
  market: Market
  formatCurrency: (v: number) => string
  formatPercent: (v: number) => string
  formatDate: (s: string) => string
}) {
  const { t, language } = useLanguage()
  const ko = language === "ko"

  if (!trade) return null

  const scenario = trade.scenario
  const ts = scenario?.trading_scenarios
  const filteredKeyLevels = ts?.key_levels
    ? Object.entries(ts.key_levels).filter(
        ([k, v]) =>
          k !== "target_price" &&
          k !== "stop_loss" &&
          k !== "entry_price" &&
          v !== undefined &&
          v !== null &&
          v !== ""
      )
    : []

  return (
    <Sheet open={trade !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-xl p-0 flex flex-col gap-0 bg-background border-l border-border/80"
      >
        <SheetHeader className="px-6 py-4 pr-12 border-b border-border/80 shrink-0 space-y-1.5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <SheetTitle className="text-base font-semibold tracking-tight text-foreground">
                  {trade.company_name}
                </SheetTitle>
                <span className="font-mono text-xs font-medium text-muted-foreground">
                  {trade.ticker}
                </span>
              </div>
              <SheetDescription className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2">
                <span>{ko ? "청산 완료 거래" : "Closed Trade"}</span>
                {scenario?.sector && <span>· {scenario.sector}</span>}
                {scenario?.investment_period && (
                  <span>· {formatPeriodLabel(scenario.investment_period)}</span>
                )}
              </SheetDescription>
            </div>
            <div className="shrink-0 text-right">
              <p
                className={`font-mono tabular-nums text-lg font-semibold leading-none ${
                  trade.profit_rate >= 0 ? "text-success" : "text-destructive"
                }`}
              >
                {formatPercent(trade.profit_rate)}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-muted-foreground mt-1">
                {trade.holding_days}
                {t("common.days")} held
              </p>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 divide-y divide-border/60">
          {/* Execution Summary */}
          <div className="space-y-3">
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
              <div>
                <dt className="text-[11px] text-muted-foreground">{t("trading.buyPrice")}</dt>
                <dd className="font-mono tabular-nums text-sm text-foreground mt-0.5">
                  {formatCurrency(trade.buy_price)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">{t("trading.sellPrice")}</dt>
                <dd className="font-mono tabular-nums text-sm font-semibold text-foreground mt-0.5">
                  {formatCurrency(trade.sell_price)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">{t("trading.aiTargetPrice")}</dt>
                <dd className="font-mono tabular-nums text-sm text-success mt-0.5">
                  {scenario?.target_price ? formatCurrency(scenario.target_price) : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">
                  {t("trading.targetAchievementRate")}
                </dt>
                <dd className="font-mono tabular-nums text-sm text-foreground mt-0.5">
                  {scenario?.target_price
                    ? `${((trade.sell_price / scenario.target_price) * 100).toFixed(0)}%`
                    : "—"}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground font-mono tabular-nums">
              <span>
                {formatDate(trade.buy_date)} → {formatDate(trade.sell_date)}
              </span>
              {(trade.allocation ?? 1) < 1 && (
                <span>
                  {trade.allocation_label || `${Math.round((trade.allocation ?? 1) * 100)}% slot`} ·{" "}
                  {formatPercent(trade.slot_profit_rate ?? trade.profit_rate * (trade.allocation ?? 1))}
                </span>
              )}
            </div>
          </div>

          {/* Rationale */}
          {scenario?.rationale && (
            <InspectorSection label={t("trading.aiInvestmentRationale")}>
              {scenario.rationale}
            </InspectorSection>
          )}

          {/* Trading Scenarios */}
          {ts && (
            <div className="pt-4 space-y-4">
              {filteredKeyLevels.length > 0 && (
                <div>
                  <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-2">
                    {t("modal.keyPriceLevels")}
                  </h4>
                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5">
                    {filteredKeyLevels.map(([key, value]) => {
                      const text =
                        typeof value === "number"
                          ? formatCurrencyUtil(value, market, language as "ko" | "en")
                          : String(value)
                      const isProse = text.length > 22
                      return (
                        <div key={key} className={isProse ? "col-span-2 sm:col-span-3" : ""}>
                          <dt className="text-[11px] text-muted-foreground">
                            {formatKeyLevelLabel(key)}
                          </dt>
                          <dd
                            className={`text-[13px] text-foreground mt-0.5 ${
                              isProse ? "leading-relaxed" : "font-mono tabular-nums"
                            }`}
                          >
                            {text}
                          </dd>
                        </div>
                      )
                    })}
                  </dl>
                </div>
              )}

              {ts.hold_conditions && ts.hold_conditions.length > 0 && (
                <div>
                  <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-1.5">
                    {t("modal.holdConditions")}
                  </h4>
                  <ul className="space-y-1.5">
                    {ts.hold_conditions.map((cond, idx) => (
                      <li key={idx} className="text-[13px] text-foreground/90 flex items-start gap-2">
                        <Check className="size-3.5 text-success shrink-0 mt-0.5" aria-hidden="true" />
                        <span className="flex-1 leading-relaxed">{cond}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {ts.sell_triggers && ts.sell_triggers.length > 0 && (
                <div>
                  <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-1.5">
                    {t("modal.sellTriggers")}
                  </h4>
                  <ul className="space-y-1.5">
                    {ts.sell_triggers.map((trig, idx) => (
                      <li key={idx} className="text-[13px] text-foreground/90 flex items-start gap-2">
                        <AlertTriangle className="size-3.5 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
                        <span className="flex-1 leading-relaxed">{trig}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {ts.portfolio_context && (
                <InspectorSection label={t("modal.portfolioContext")}>
                  {ts.portfolio_context}
                </InspectorSection>
              )}
            </div>
          )}

          {/* Context */}
          {(scenario?.valuation_analysis ||
            scenario?.sector_outlook ||
            scenario?.portfolio_analysis ||
            scenario?.market_condition) && (
            <div className="pt-4 space-y-3">
              {scenario.valuation_analysis && (
                <InspectorSection label={t("modal.valuationAnalysis")}>
                  {scenario.valuation_analysis}
                </InspectorSection>
              )}
              {scenario.sector_outlook && (
                <InspectorSection label={t("modal.sectorOutlook")}>
                  {scenario.sector_outlook}
                </InspectorSection>
              )}
              {scenario.portfolio_analysis && (
                <InspectorSection label={t("modal.portfolioAnalysis")}>
                  {scenario.portfolio_analysis}
                </InspectorSection>
              )}
              {scenario.market_condition && (
                <InspectorSection label={t("trading.pastMarketCondition")}>
                  {!scenario.market_condition.includes(" ")
                    ? formatRegimeLabel(scenario.market_condition)
                    : scenario.market_condition}
                </InspectorSection>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-3 border-t border-border/80 flex items-center justify-end shrink-0 bg-background">
          <Button variant="secondary" size="sm" className="h-7 text-xs" onClick={onClose}>
            {t("modal.close")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
