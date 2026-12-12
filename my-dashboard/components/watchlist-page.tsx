"use client"

import { Fragment, useCallback, useMemo, useState } from "react"
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Layers, Search, CalendarDays } from "lucide-react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ReentryWatchCard, type ReentryWatchStatus } from "@/components/reentry-watch-card"
import { StockInspectorSheet } from "@/components/stock-inspector-sheet"
import {
  DecisionPill,
  GateChipBadge,
  PriceRangeBar,
  RiskRewardBadge,
  ScoreMeter,
} from "@/components/stock-indicators"
import { useLanguage } from "@/components/language-provider"
import { formatCurrency as formatCurrencyUtil } from "@/lib/currency"
import { pluralize, resolveWatchlistStock, type ResolvedWatchlistStock } from "@/lib/stock-helpers"
import type { WatchlistStock, Market } from "@/types/dashboard"

interface WatchlistPageProps {
  watchlist: WatchlistStock[]
  market?: Market
}

type SortKey = "score" | "ticker" | "currentPrice" | "upsidePct" | "riskReward" | "date"
type QuickFilter = "all" | "score7" | "score8" | "rr25"

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

export function WatchlistPage({ watchlist, market = "US" }: WatchlistPageProps) {
  const { t, language } = useLanguage()
  const ko = language === "ko"

  const [searchQuery, setSearchQuery] = useState("")
  const [selectedSector, setSelectedSector] = useState<string>("ALL")
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all")
  const [dedupeByTicker, setDedupeByTicker] = useState(true)
  const [groupByDate, setGroupByDate] = useState(false)
  const [sortKey, setSortKey] = useState<SortKey>("score")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc")
  const [sortAnnouncement, setSortAnnouncement] = useState("")
  const [selectedStock, setSelectedStock] = useState<WatchlistStock | null>(null)
  const [reentryStatus, setReentryStatus] = useState<ReentryWatchStatus>({ state: "loading", count: 0 })

  const handleReentryStatusChange = useCallback((status: ReentryWatchStatus) => {
    setReentryStatus(status)
  }, [])

  const formatCurrency = (value: number | null) => {
    if (value === null) return "—"
    return formatCurrencyUtil(value, market, language as "ko" | "en")
  }

  const formatShortDate = (dateString: string) => {
    const date = new Date(dateString)
    if (isNaN(date.getTime())) return dateString.split(" ")[0]
    return date.toLocaleDateString(ko ? "ko-KR" : "en-US", {
      month: "short",
      day: "numeric",
    })
  }

  const formatFullDate = (dateString: string) => {
    const date = new Date(dateString)
    if (isNaN(date.getTime())) return dateString
    return date.toLocaleDateString(ko ? "ko-KR" : "en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    })
  }

  // Group history per ticker (newest first)
  const tickerHistoryMap = useMemo(() => {
    const map = new Map<string, WatchlistStock[]>()
    const sorted = [...watchlist].sort((a, b) => b.analyzed_date.localeCompare(a.analyzed_date))
    for (const item of sorted) {
      const list = map.get(item.ticker) || []
      list.push(item)
      map.set(item.ticker, list)
    }
    return map
  }, [watchlist])

  const duplicateCount = Math.max(0, watchlist.length - tickerHistoryMap.size)

  // Base set (either deduped latest per ticker, or all analyses)
  const baseResolved: ResolvedWatchlistStock[] = useMemo(() => {
    const items = dedupeByTicker
      ? Array.from(tickerHistoryMap.values()).map((list) => list[0])
      : watchlist
    return items.map(resolveWatchlistStock)
  }, [watchlist, tickerHistoryMap, dedupeByTicker])

  // Sector chips derived from the active base set
  const sectorOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of baseResolved) {
      const sector = item.sector || t("common.other")
      counts.set(sector, (counts.get(sector) || 0) + 1)
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])
  }, [baseResolved, t])

  // Summary metrics (computed on baseResolved so numbers stay consistent with visible universe)
  const stats = useMemo(() => {
    if (baseResolved.length === 0) {
      return {
        uniqueTickers: 0,
        highestScoreItem: null as ResolvedWatchlistStock | null,
        avgScore: 0,
        highScoreCount: 0,
        bestRRItem: null as ResolvedWatchlistStock | null,
      }
    }
    const highestScoreItem = [...baseResolved].sort(
      (a, b) => b.buyScore - a.buyScore || (b.riskRewardRatio ?? 0) - (a.riskRewardRatio ?? 0)
    )[0]
    const avgScore = baseResolved.reduce((sum, s) => sum + s.buyScore, 0) / baseResolved.length
    const highScoreCount = baseResolved.filter((s) => s.buyScore >= 7).length
    const withRR = baseResolved.filter((s) => s.riskRewardRatio !== null)
    const bestRRItem =
      withRR.length > 0
        ? [...withRR].sort((a, b) => (b.riskRewardRatio ?? 0) - (a.riskRewardRatio ?? 0))[0]
        : null

    return {
      uniqueTickers: tickerHistoryMap.size,
      highestScoreItem,
      avgScore,
      highScoreCount,
      bestRRItem,
    }
  }, [baseResolved, tickerHistoryMap.size])

  // Filtered & sorted rows
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const filtered = baseResolved.filter((item) => {
      if (selectedSector !== "ALL" && (item.sector || t("common.other")) !== selectedSector) {
        return false
      }
      if (quickFilter === "score7" && item.buyScore < 7) return false
      if (quickFilter === "score8" && item.buyScore < 8) return false
      if (quickFilter === "rr25" && (item.riskRewardRatio ?? 0) < 2.5) return false
      if (q) {
        const haystack = `${item.ticker} ${item.companyName} ${item.sector} ${item.skipReason} ${item.rationale || ""}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })

    const factor = sortDir === "asc" ? 1 : -1
    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case "ticker":
          return factor * collator.compare(a.ticker, b.ticker)
        case "score":
          return (
            factor * (a.buyScore - b.buyScore) ||
            b.analyzedDate.localeCompare(a.analyzedDate) ||
            (b.riskRewardRatio ?? 0) - (a.riskRewardRatio ?? 0)
          )
        case "currentPrice":
          return factor * ((a.currentPrice ?? 0) - (b.currentPrice ?? 0))
        case "upsidePct":
          return factor * ((a.upsidePct ?? -999) - (b.upsidePct ?? -999))
        case "riskReward":
          return factor * ((a.riskRewardRatio ?? -1) - (b.riskRewardRatio ?? -1))
        case "date":
          return factor * a.analyzedDate.localeCompare(b.analyzedDate)
        default:
          return 0
      }
    })
  }, [baseResolved, searchQuery, selectedSector, quickFilter, sortKey, sortDir, t])

  const groupedSections = useMemo(() => {
    if (!groupByDate) {
      return [{ date: "", rows: filteredRows }]
    }
    const map = new Map<string, ResolvedWatchlistStock[]>()
    for (const row of filteredRows) {
      const d = row.analyzedDateOnly || "Unknown"
      const list = map.get(d) || []
      list.push(row)
      map.set(d, list)
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, rows]) => ({ date, rows }))
  }, [filteredRows, groupByDate])

  const handleSort = (key: SortKey, label: string) => {
    const nextDir: "asc" | "desc" =
      sortKey === key ? (sortDir === "asc" ? "desc" : "asc") : key === "ticker" ? "asc" : "desc"
    setSortKey(key)
    setSortDir(nextDir)
    setSortAnnouncement(
      `Sorted by ${label}, ${nextDir === "asc" ? "ascending" : "descending"}, ${filteredRows.length} candidates`
    )
  }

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

  const selectedHistory = selectedStock
    ? tickerHistoryMap.get(selectedStock.ticker) || [selectedStock]
    : []

  return (
    <div className="space-y-4">
      {/* Page Title & Subtle Re-entry Status */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            {t("watchlist.title")}
          </h2>
          <p className="text-xs text-muted-foreground">{t("watchlist.description")}</p>
        </div>

        <div className="flex items-center gap-3 text-xs text-muted-foreground font-mono tabular-nums">
          {reentryStatus.state !== "active" && reentryStatus.state !== "loading" && (
            <span>
              {ko ? "재진입 감시: 없음" : "Re-entry watch: none"}
            </span>
          )}
          <span>
            {pluralize(stats.uniqueTickers, "ticker")} · {pluralize(watchlist.length, "analysis", "analyses")}
          </span>
        </div>
      </div>

      {/* Re-entry Watch Table — renders only when active watch items exist */}
      <ReentryWatchCard
        market={market}
        hideWhenEmpty={true}
        onStatusChange={handleReentryStatusChange}
      />

      {/* Compact Hairline-Divided Summary Strip */}
      <div className="rounded-lg border border-border/80 bg-card/30 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border/70">
        <div className="px-4 py-3 space-y-1">
          <span className="text-xs text-muted-foreground block">
            {ko ? "후보 종목" : "Candidates"}
          </span>
          <p className="font-mono tabular-nums text-xl font-semibold text-foreground">
            {stats.uniqueTickers}
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              {ko ? "종목" : pluralize(stats.uniqueTickers, "ticker").replace(/^\d+\s/, "")}
            </span>
          </p>
          <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
            {duplicateCount > 0
              ? `${watchlist.length} total (${duplicateCount} repeat)`
              : t("watchlist.lastMonthAnalysis")}
          </p>
        </div>

        <div className="px-4 py-3 space-y-1">
          <span className="text-xs text-muted-foreground block">{t("watchlist.highestScore")}</span>
          <p className="font-mono tabular-nums text-xl font-semibold text-foreground">
            {stats.highestScoreItem ? `${stats.highestScoreItem.buyScore}/10` : "—"}
          </p>
          <p className="text-[11px] text-muted-foreground truncate">
            {stats.highestScoreItem
              ? `${stats.highestScoreItem.ticker} · ${stats.highestScoreItem.companyName}`
              : t("watchlist.mostPromising")}
          </p>
        </div>

        <div className="px-4 py-3 space-y-1">
          <span className="text-xs text-muted-foreground block">{t("watchlist.avgScore")}</span>
          <p className="font-mono tabular-nums text-xl font-semibold text-foreground">
            {baseResolved.length > 0 ? `${stats.avgScore.toFixed(1)}/10` : "—"}
          </p>
          <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
            {stats.highScoreCount} {ko ? "종목 7점 이상" : "scoring ≥ 7"}
          </p>
        </div>

        <div className="px-4 py-3 space-y-1">
          <span className="text-xs text-muted-foreground block">
            {ko ? "최고 손익비" : "Strongest R/R"}
          </span>
          <p className="font-mono tabular-nums text-xl font-semibold text-success">
            {stats.bestRRItem?.riskRewardRatio
              ? `${stats.bestRRItem.riskRewardRatio.toFixed(1)}x`
              : "—"}
          </p>
          <p className="text-[11px] text-muted-foreground truncate">
            {stats.bestRRItem
              ? `${stats.bestRRItem.ticker} · ${stats.bestRRItem.companyName}`
              : "No R/R data"}
          </p>
        </div>
      </div>

      {/* Filter & Screener Toolbar */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Search + Quick Signal Filters */}
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative w-full sm:w-64">
              <Search
                className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="watchlist-search"
                name="watchlist-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={ko ? "티커, 종목명, 사유 검색..." : "Search ticker, company, gate..."}
                aria-label={ko ? "관심종목 검색" : "Search watchlist"}
                className="h-8 w-full rounded-md border border-border/80 bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
              />
            </div>

            <div className="flex items-center rounded-md border border-border/80 p-0.5 gap-0.5" role="group" aria-label="Signal filter">
              {(
                [
                  { id: "all", label: ko ? "전체" : "All" },
                  { id: "score7", label: "Score ≥ 7" },
                  { id: "score8", label: "Score ≥ 8" },
                  { id: "rr25", label: "R/R ≥ 2.5x" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={quickFilter === opt.id}
                  onClick={() => setQuickFilter(opt.id)}
                  className={`px-2 py-1 rounded text-xs transition-colors ${
                    quickFilter === opt.id
                      ? "bg-secondary text-foreground font-medium"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* View Mode Controls */}
          <div className="flex items-center gap-1.5">
            {duplicateCount > 0 && (
              <button
                type="button"
                aria-pressed={dedupeByTicker}
                onClick={() => setDedupeByTicker((v) => !v)}
                className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs transition-colors ${
                  dedupeByTicker
                    ? "border-border bg-secondary text-foreground font-medium"
                    : "border-border/70 text-muted-foreground hover:text-foreground"
                }`}
              >
                <Layers className="size-3.5" aria-hidden="true" />
                <span>{ko ? "종목별 최신" : "Latest per ticker"}</span>
              </button>
            )}
            <button
              type="button"
              aria-pressed={groupByDate}
              onClick={() => setGroupByDate((v) => !v)}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs transition-colors ${
                groupByDate
                  ? "border-border bg-secondary text-foreground font-medium"
                  : "border-border/70 text-muted-foreground hover:text-foreground"
              }`}
            >
              <CalendarDays className="size-3.5" aria-hidden="true" />
              <span>{ko ? "날짜별" : "By date"}</span>
            </button>
          </div>
        </div>

        {/* Interactive Sector Chips (replaces the huge 1360px Sector Distribution TOP 3 box) */}
        {sectorOptions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Sector filter">
            <button
              type="button"
              aria-pressed={selectedSector === "ALL"}
              onClick={() => setSelectedSector("ALL")}
              className={`px-2.5 py-1 rounded-full text-xs transition-colors ${
                selectedSector === "ALL"
                  ? "bg-foreground text-background font-medium"
                  : "bg-muted/60 text-muted-foreground hover:text-foreground"
              }`}
            >
              {ko ? "전체 섹터" : "All Sectors"}{" "}
              <span className="font-mono tabular-nums opacity-75">({baseResolved.length})</span>
            </button>
            {sectorOptions.map(([sector, count]) => {
              const active = selectedSector === sector
              return (
                <button
                  key={sector}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedSector(active ? "ALL" : sector)}
                  className={`px-2.5 py-1 rounded-full text-xs transition-colors ${
                    active
                      ? "bg-foreground text-background font-medium"
                      : "bg-muted/60 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {sector}{" "}
                  <span className="font-mono tabular-nums opacity-75">({count})</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Visually hidden sort status */}
      <div role="status" className="sr-only">
        {sortAnnouncement}
      </div>

      {/* Dense Flat Watchlist Screener Table */}
      {watchlist.length === 0 ? (
        <section className="rounded-lg border border-border/80 bg-card/30 px-4 py-6">
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{t("watchlist.noData")}</span>{" "}
            {ko
              ? "AI가 분석했지만 진입하지 않은 종목이 여기에 표시됩니다."
              : "Stocks analyzed by AI that did not enter will appear here."}
          </p>
        </section>
      ) : filteredRows.length === 0 ? (
        <section className="rounded-lg border border-border/80 bg-card/30 px-4 py-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {ko ? "조건에 맞는 종목이 없습니다." : "No candidates match the current filters."}
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery("")
              setSelectedSector("ALL")
              setQuickFilter("all")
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
            aria-label={t("watchlist.title")}
            tabIndex={0}
            className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent border-border/70">
                  {sortableHead("ticker", ko ? "종목" : "Stock", "left")}
                  {sortableHead("score", ko ? "점수" : "Score", "left")}
                  <TableHead scope="col" className="h-9 px-3 text-xs font-normal text-muted-foreground">
                    {ko ? "판단 · 게이트" : "Gate · Blockers"}
                  </TableHead>
                  {sortableHead("currentPrice", t("watchlist.currentPrice"))}
                  {sortableHead("upsidePct", ko ? "손절 — 목표 구간" : "Stop → Target Range", "left")}
                  {sortableHead("riskReward", "R/R")}
                  {sortableHead("date", ko ? "분석일" : "Analyzed")}
                  <TableHead scope="col" className="h-9 px-3 text-xs font-normal text-muted-foreground hidden xl:table-cell">
                    {ko ? "핵심 요약" : "Summary"}
                  </TableHead>
                  <TableHead className="w-8 pr-3" aria-hidden="true" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {groupedSections.map((section) => (
                  <Fragment key={section.date || "all"}>
                    {groupByDate && section.date && (
                      <TableRow className="hover:bg-transparent bg-muted/35 border-border/70">
                        <TableCell colSpan={9} className="py-1.5 px-4 text-xs font-medium text-muted-foreground">
                          {formatFullDate(section.date)} ·{" "}
                          <span className="font-mono tabular-nums">{section.rows.length}</span>
                        </TableCell>
                      </TableRow>
                    )}
                    {section.rows.map((item) => {
                      const historyCount = tickerHistoryMap.get(item.ticker)?.length ?? 1
                      return (
                        <TableRow
                          key={item.raw.id}
                          tabIndex={0}
                          onClick={() => setSelectedStock(item.raw)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault()
                              setSelectedStock(item.raw)
                            }
                          }}
                          className="group cursor-pointer border-border/60 hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none transition-colors"
                        >
                          {/* Stock */}
                          <TableCell className="pl-4 py-3 whitespace-normal min-w-[170px]">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-semibold text-[13px] text-foreground">
                                {item.ticker}
                              </span>
                              {dedupeByTicker && historyCount > 1 && (
                                <span
                                  className="text-[10px] font-mono tabular-nums px-1 py-px rounded bg-muted text-muted-foreground"
                                  title={`${historyCount} analyses recorded`}
                                >
                                  ×{historyCount}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground truncate max-w-[200px]">
                              {item.companyName}
                              {item.sector ? ` · ${item.sector}` : ""}
                            </p>
                          </TableCell>

                          {/* Score */}
                          <TableCell className="px-3 py-3">
                            <ScoreMeter score={item.buyScore} minScore={item.minScore} />
                          </TableCell>

                          {/* Decision & Gate Blockers */}
                          <TableCell className="px-3 py-3 whitespace-normal min-w-[210px]">
                            <div className="flex flex-wrap items-center gap-1">
                              <DecisionPill decision={item.decisionInfo} />
                              {item.gateChips.map((chip) => (
                                <GateChipBadge key={chip.label} chip={chip} />
                              ))}
                            </div>
                          </TableCell>

                          {/* Current Price */}
                          <TableCell className="px-3 py-3 text-right font-mono tabular-nums text-[13px] font-medium text-foreground">
                            {formatCurrency(item.currentPrice)}
                          </TableCell>

                          {/* Stop -> Target Range Gauge */}
                          <TableCell className="px-3 py-3">
                            <PriceRangeBar
                              current={item.currentPrice}
                              stop={item.stopLoss}
                              target={item.targetPrice}
                              market={market}
                              language={language as "ko" | "en"}
                            />
                          </TableCell>

                          {/* R/R */}
                          <TableCell className="px-3 py-3 text-right">
                            <RiskRewardBadge ratio={item.riskRewardRatio} />
                          </TableCell>

                          {/* Date */}
                          <TableCell className="px-3 py-3 text-right font-mono tabular-nums text-xs text-muted-foreground whitespace-nowrap">
                            {formatShortDate(item.analyzedDate)}
                          </TableCell>

                          {/* Summary */}
                          <TableCell className="px-3 py-3 hidden xl:table-cell max-w-[260px]">
                            <p className="text-xs text-muted-foreground truncate">
                              {item.rationale || item.skipReason || "—"}
                            </p>
                          </TableCell>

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
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      )}

      {/* Slide-Over Stock Inspector */}
      <StockInspectorSheet
        open={selectedStock !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedStock(null)
        }}
        mode="watchlist"
        stock={selectedStock}
        historyForTicker={selectedHistory}
        onSelectHistoryItem={(item) => setSelectedStock(item)}
        market={market}
      />
    </div>
  )
}
