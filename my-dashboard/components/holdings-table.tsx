"use client"

import { useMemo, useState } from "react"
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from "lucide-react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useLanguage } from "@/components/language-provider"
import { formatCurrency as formatCurrencyUtil, formatPercent as formatPercentUtil } from "@/lib/currency"
import { formatPeriodLabel, resolveHolding } from "@/lib/stock-helpers"
import { PriceRangeBar, RiskRewardBadge, ScoreMeter } from "@/components/stock-indicators"
import type { Holding, Market } from "@/types/dashboard"

interface HoldingsTableProps {
  holdings: Holding[]
  onStockClick: (stock: Holding) => void
  title?: string
  isRealTrading?: boolean
  market?: Market
}

type SortKey =
  | "ticker"
  | "profitRate"
  | "currentPrice"
  | "upsidePct"
  | "riskReward"
  | "score"
  | "holdingDays"
  | "quantity"
  | "value"
  | "profit"
  | "weight"

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

export function HoldingsTable({
  holdings,
  onStockClick,
  title = "Active Holdings",
  isRealTrading = false,
  market = "US",
}: HoldingsTableProps) {
  const { language, t } = useLanguage()
  const ko = language === "ko"
  const [sortKey, setSortKey] = useState<SortKey>(isRealTrading ? "weight" : "profitRate")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc")
  const [sortAnnouncement, setSortAnnouncement] = useState("")

  const formatCurrency = (value: number | undefined | null) => {
    if (value === undefined || value === null) return "—"
    return formatCurrencyUtil(value, market, language as "ko" | "en")
  }

  const formatPercent = (value: number | undefined) => {
    if (value === undefined || value === null) return "0.00%"
    return formatPercentUtil(value, true)
  }

  const resolvedRows = useMemo(
    () => holdings.map((h) => ({ raw: h, resolved: resolveHolding(h) })),
    [holdings]
  )

  const handleSort = (key: SortKey, label: string) => {
    const nextDir: "asc" | "desc" =
      sortKey === key ? (sortDir === "asc" ? "desc" : "asc") : "desc"
    setSortKey(key)
    setSortDir(nextDir)
    setSortAnnouncement(
      `Sorted by ${label}, ${nextDir === "asc" ? "ascending" : "descending"}, ${holdings.length} rows`
    )
  }

  const sortedRows = useMemo(() => {
    const factor = sortDir === "asc" ? 1 : -1
    return [...resolvedRows].sort((a, b) => {
      const ra = a.resolved
      const rb = b.resolved
      switch (sortKey) {
        case "ticker":
          return factor * collator.compare(ra.ticker, rb.ticker)
        case "profitRate":
          return factor * ((ra.profitRate ?? 0) - (rb.profitRate ?? 0))
        case "currentPrice":
          return factor * ((ra.currentPrice ?? 0) - (rb.currentPrice ?? 0))
        case "upsidePct":
          return factor * ((ra.upsidePct ?? -999) - (rb.upsidePct ?? -999))
        case "riskReward":
          return factor * ((ra.riskRewardRatio ?? -1) - (rb.riskRewardRatio ?? -1))
        case "score":
          return factor * ((ra.buyScore ?? -1) - (rb.buyScore ?? -1))
        case "holdingDays":
          return factor * ((ra.holdingDays ?? 0) - (rb.holdingDays ?? 0))
        case "quantity":
          return factor * ((a.raw.quantity ?? 0) - (b.raw.quantity ?? 0))
        case "value":
          return factor * ((a.raw.value ?? 0) - (b.raw.value ?? 0))
        case "profit":
          return factor * ((a.raw.profit ?? 0) - (b.raw.profit ?? 0))
        case "weight":
          return factor * ((a.raw.weight ?? 0) - (b.raw.weight ?? 0))
        default:
          return 0
      }
    })
  }, [resolvedRows, sortKey, sortDir])

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="size-3 opacity-35" aria-hidden="true" />
    }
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

  return (
    <section
      aria-label={title}
      className="rounded-lg border border-border/80 bg-card/30 overflow-hidden"
    >
      {/* Clean Flat Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-border/70">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">{title}</h2>
          <span className="text-xs text-muted-foreground">
            {isRealTrading
              ? market === "US"
                ? ko
                  ? "미국 실전투자"
                  : "US Real"
                : t("badge.realTrading")
              : market === "US"
                ? ko
                  ? "미국 시뮬레이션"
                  : "US Simulation"
                : t("badge.aiSimulation")}
          </span>
        </div>
        <span className="text-xs text-muted-foreground font-mono tabular-nums">
          {holdings.length}
          {isRealTrading ? (ko ? " 종목" : " open") : " / 10 slots"}
        </span>
      </div>

      {/* Visually hidden live announcement for sort */}
      <div role="status" className="sr-only">
        {sortAnnouncement}
      </div>

      {holdings.length === 0 ? (
        <div className="px-4 py-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">
              {ko ? "보유 종목 없음." : "No open positions."}
            </span>{" "}
            {ko
              ? "전액 현금으로 매수 신호를 기다리는 중입니다."
              : "100% cash, waiting for the next qualified buy signal."}
          </p>
        </div>
      ) : (
        <div
          role="region"
          aria-label={title}
          tabIndex={0}
          className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent border-border/70">
                {sortableHead("ticker", ko ? "종목" : "Stock", "left")}
                {isRealTrading ? (
                  <>
                    {sortableHead("profitRate", t("table.profitRate"))}
                    {sortableHead("profit", t("table.profitAmount"))}
                    {sortableHead("currentPrice", ko ? "현재가 / 평단" : "Current / Avg")}
                    {sortableHead("quantity", t("table.quantity"))}
                    {sortableHead("value", t("table.totalValue"))}
                    {sortableHead("weight", t("table.weight"))}
                  </>
                ) : (
                  <>
                    {sortableHead("profitRate", t("table.profitRate"))}
                    {sortableHead("currentPrice", ko ? "현재가 / 매수가" : "Current / Entry")}
                    {sortableHead("upsidePct", ko ? "손절 — 목표 구간" : "Stop → Target Range", "left")}
                    {sortableHead("score", ko ? "점수 · 손익비" : "Score · R/R")}
                    {sortableHead("holdingDays", ko ? "보유일" : "Held")}
                  </>
                )}
                <TableHead className="w-8 pr-3" aria-hidden="true" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedRows.map(({ raw: holding, resolved }) => {
                const isGain = resolved.profitRate >= 0
                return (
                  <TableRow
                    key={holding.ticker}
                    tabIndex={0}
                    onClick={() => onStockClick(holding)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault()
                        onStockClick(holding)
                      }
                    }}
                    className="group cursor-pointer border-border/60 hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none transition-colors"
                  >
                    {/* Stock & Sector */}
                    <TableCell className="pl-4 py-3 whitespace-normal min-w-[180px]">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono font-semibold text-[13px] text-foreground">
                          {resolved.ticker}
                        </span>
                        {resolved.allocation < 1 && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                            {Math.round(resolved.allocation * 100)}% slot
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground truncate max-w-[220px]">
                        {resolved.companyName}
                        {resolved.sector ? ` · ${resolved.sector}` : ""}
                      </p>
                    </TableCell>

                    {isRealTrading ? (
                      <>
                        <TableCell className="text-right font-mono tabular-nums text-[13px]">
                          <span className={`font-semibold ${isGain ? "text-success" : "text-destructive"}`}>
                            {formatPercent(holding.profit_rate)}
                          </span>
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-[13px]">
                          <span className={`font-medium ${(holding.profit || 0) >= 0 ? "text-success" : "text-destructive"}`}>
                            {formatCurrency(holding.profit)}
                          </span>
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-[13px]">
                          <div className="font-medium text-foreground">
                            {formatCurrency(holding.current_price)}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {ko ? "평단 " : "Avg "}
                            {formatCurrency(holding.avg_price)}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-[13px] text-foreground">
                          {(holding.quantity || 0).toLocaleString()}
                          {t("common.shares")}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-[13px] text-muted-foreground">
                          {formatCurrency(holding.value)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-[13px] text-muted-foreground">
                          {holding.weight !== undefined ? `${holding.weight.toFixed(1)}%` : "—"}
                        </TableCell>
                      </>
                    ) : (
                      <>
                        {/* Return */}
                        <TableCell className="text-right font-mono tabular-nums text-[13px]">
                          <span className={`font-semibold ${isGain ? "text-success" : "text-destructive"}`}>
                            {formatPercent(resolved.profitRate)}
                          </span>
                          {resolved.allocation < 1 && resolved.slotProfitRate !== null && (
                            <div className="text-[11px] text-muted-foreground">
                              {ko ? "슬롯 " : "Slot "}
                              {formatPercent(resolved.slotProfitRate)}
                            </div>
                          )}
                        </TableCell>

                        {/* Current / Entry */}
                        <TableCell className="text-right font-mono tabular-nums text-[13px]">
                          <div className="font-medium text-foreground">
                            {formatCurrency(resolved.currentPrice)}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {ko ? "매수 " : "Entry "}
                            {formatCurrency(resolved.entryPrice)}
                          </div>
                        </TableCell>

                        {/* Stop -> Target Range Gauge */}
                        <TableCell className="px-3 py-3">
                          <PriceRangeBar
                            current={resolved.currentPrice}
                            stop={resolved.stopLoss}
                            target={resolved.targetPrice}
                            entry={resolved.entryPrice}
                            market={market}
                            language={language as "ko" | "en"}
                          />
                        </TableCell>

                        {/* Score & R/R */}
                        <TableCell className="text-right">
                          <div className="flex flex-col items-end gap-1">
                            {resolved.buyScore !== null ? (
                              <ScoreMeter score={resolved.buyScore} minScore={resolved.minScore} compact />
                            ) : null}
                            <RiskRewardBadge ratio={resolved.riskRewardRatio} />
                          </div>
                        </TableCell>

                        {/* Held Days & Period */}
                        <TableCell className="text-right font-mono tabular-nums text-[13px]">
                          <div className="text-foreground">
                            {resolved.holdingDays}
                            {t("common.days")}
                          </div>
                          <div className="text-[11px] text-muted-foreground font-sans">
                            {formatPeriodLabel(resolved.investmentPeriod)}
                          </div>
                        </TableCell>
                      </>
                    )}

                    {/* Inspect chevron */}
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
      )}
    </section>
  )
}
