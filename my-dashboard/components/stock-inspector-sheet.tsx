"use client"

import { useState, type ReactNode } from "react"
import { Check, AlertTriangle, Code2, Copy } from "lucide-react"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { useLanguage } from "@/components/language-provider"
import { formatCurrency as formatCurrencyUtil } from "@/lib/currency"
import {
  formatKeyLevelLabel,
  formatMarketCap,
  formatPeriodLabel,
  formatRegimeLabel,
  resolveHolding,
  resolveWatchlistStock,
} from "@/lib/stock-helpers"
import {
  DecisionPill,
  GateChipBadge,
  PriceRangeBar,
  RiskRewardBadge,
  ScoreMeter,
} from "@/components/stock-indicators"
import type { Holding, Market, WatchlistStock } from "@/types/dashboard"

export type StockInspectorProps =
  | {
      open: boolean
      onOpenChange: (open: boolean) => void
      mode: "holding"
      stock: Holding | null
      isRealTrading?: boolean
      market?: Market
    }
  | {
      open: boolean
      onOpenChange: (open: boolean) => void
      mode: "watchlist"
      stock: WatchlistStock | null
      historyForTicker?: WatchlistStock[]
      onSelectHistoryItem?: (item: WatchlistStock) => void
      market?: Market
    }

function SectionBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pt-4 first:pt-0 space-y-1.5">
      <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</h4>
      <div className="text-[13px] text-foreground/90 leading-relaxed max-w-[65ch]">{children}</div>
    </div>
  )
}

export function StockInspectorSheet(props: StockInspectorProps) {
  const { open, onOpenChange, market = "US" } = props
  const { language, t } = useLanguage()
  const ko = language === "ko"
  const [jsonModalOpen, setJsonModalOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  const fmt = (value: number | null | undefined) => {
    if (value === undefined || value === null) return "—"
    return formatCurrencyUtil(value, market, language as "ko" | "en")
  }

  const fmtPct = (value: number | null | undefined) => {
    if (value === undefined || value === null) return "—"
    return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`
  }

  const formatDate = (dateString?: string) => {
    if (!dateString) return "—"
    const d = new Date(dateString)
    if (isNaN(d.getTime())) return dateString
    return d.toLocaleDateString(ko ? "ko-KR" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    })
  }

  if (!props.stock) {
    return null
  }

  const holdingProp = props.mode === "holding" ? props.stock : null
  const watchlistProp = props.mode === "watchlist" ? props.stock : null
  const isHolding = holdingProp !== null
  const isRealTrading = props.mode === "holding" ? Boolean(props.isRealTrading) : false

  const holdingData = holdingProp ? resolveHolding(holdingProp) : null
  const watchlistData = watchlistProp ? resolveWatchlistStock(watchlistProp) : null

  const ticker = holdingData?.ticker ?? watchlistData!.ticker
  const companyName = holdingData?.companyName ?? watchlistData!.companyName
  const sector = holdingData?.sector ?? watchlistData!.sector
  const period = formatPeriodLabel(holdingData?.investmentPeriod ?? watchlistData!.investmentPeriod)
  const regime = formatRegimeLabel(holdingData?.marketPulse ?? watchlistData!.marketPulse)

  const currentPrice = holdingData?.currentPrice ?? watchlistData!.currentPrice
  const entryPrice = holdingData ? holdingData.entryPrice : null
  const targetPrice = holdingData?.targetPrice ?? watchlistData!.targetPrice
  const stopLoss = holdingData?.stopLoss ?? watchlistData!.stopLoss
  const upsidePct = holdingData?.upsidePct ?? watchlistData!.upsidePct
  const downsidePct = holdingData?.downsidePct ?? watchlistData!.downsidePct
  const riskReward = holdingData?.riskRewardRatio ?? watchlistData!.riskRewardRatio
  const buyScore = holdingData ? holdingData.buyScore : watchlistData!.buyScore
  const minScore = holdingData ? holdingData.minScore : watchlistData!.minScore

  const scenario = holdingProp ? holdingProp.scenario : watchlistProp?.scenario
  const ts = holdingData?.tradingScenarios ?? watchlistData?.tradingScenarios ?? null

  const rationale = holdingData?.rationale ?? watchlistData?.rationale ?? null
  const portfolioAnalysis = scenario?.portfolio_analysis ?? watchlistData?.portfolioAnalysis ?? null
  const valuationAnalysis = scenario?.valuation_analysis ?? watchlistData?.valuationAnalysis ?? null
  const sectorOutlook = scenario?.sector_outlook ?? watchlistData?.sectorOutlook ?? null
  const rawMarketCondition = scenario?.market_condition ?? watchlistData?.marketCondition ?? null
  const marketCondition = rawMarketCondition
    ? !rawMarketCondition.includes(" ") && !rawMarketCondition.includes(",")
      ? formatRegimeLabel(rawMarketCondition)
      : rawMarketCondition
    : null

  // Exclude levels already shown in the unified Price & Levels block above,
  // and only show current_price if it differs from the live price (price at analysis).
  const filteredKeyLevels = ts?.key_levels
    ? Object.entries(ts.key_levels).filter(([key, value]) => {
        if (key === "stop_loss" || key === "target_price" || key === "entry_price") {
          return false
        }
        if (key === "current_price") {
          const num = typeof value === "number" ? value : Number(value)
          return Number.isFinite(num) && currentPrice !== null && Math.abs(num - currentPrice) > 0.005
        }
        return value !== undefined && value !== null && value !== ""
      })
    : []

  // Avoid repeating skipReason verbatim inside Hold Conditions on watchlist blocks
  const filteredHoldConditions = ts?.hold_conditions
    ? ts.hold_conditions.filter(
        (cond) => !watchlistData?.skipReason || cond.trim() !== watchlistData.skipReason.trim()
      )
    : []

  const rawJson = watchlistProp
    ? watchlistProp.full_json_data ?? watchlistProp.scenario ?? watchlistProp
    : holdingProp?.scenario ?? holdingProp

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-xl p-0 flex flex-col gap-0 bg-background border-l border-border/80"
        >
          {/* Sticky Inspector Header */}
          <SheetHeader className="px-6 py-4 pr-12 border-b border-border/80 shrink-0 space-y-2">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <SheetTitle className="text-base font-semibold tracking-tight text-foreground">
                    {companyName}
                  </SheetTitle>
                  <span className="font-mono text-xs font-medium text-muted-foreground">{ticker}</span>
                </div>
                <SheetDescription className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>{isHolding ? (isRealTrading ? "Real Trading" : "Simulator Holding") : "Watchlist Candidate"}</span>
                  {sector && <span>· {sector}</span>}
                  {period !== "—" && <span>· {period}</span>}
                  {regime && <span>· {regime}</span>}
                </SheetDescription>
              </div>

              <div className="shrink-0 text-right">
                {holdingData ? (
                  <div>
                    <p
                      className={`font-mono tabular-nums text-lg font-semibold leading-none ${
                        holdingData.profitRate >= 0 ? "text-success" : "text-destructive"
                      }`}
                    >
                      {fmtPct(holdingData.profitRate)}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-muted-foreground mt-1">
                      {holdingData.holdingDays}
                      {t("common.days")} held
                    </p>
                  </div>
                ) : watchlistData ? (
                  <div className="flex flex-col items-end gap-1.5">
                    <DecisionPill decision={watchlistData.decisionInfo} />
                    <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                      {formatDate(watchlistData.analyzedDate)}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
          </SheetHeader>

          {/* Scrollable Body — Hairline Divided, Zero Nested Cards */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 divide-y divide-border/60">
            {/* 1. Unified Price & Levels Ladder */}
            <div className="space-y-4">
              {!isRealTrading && (stopLoss !== null || targetPrice !== null) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{ko ? "손절 — 목표가 위치" : "Stop → Target Position"}</span>
                    {riskReward !== null && (
                      <span className="inline-flex items-center gap-1.5">
                        <span>R/R</span>
                        <RiskRewardBadge ratio={riskReward} />
                      </span>
                    )}
                  </div>
                  <PriceRangeBar
                    current={currentPrice}
                    stop={stopLoss}
                    target={targetPrice}
                    entry={entryPrice}
                    market={market}
                    language={language as "ko" | "en"}
                    size="md"
                  />
                </div>
              )}

              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
                <div>
                  <dt className="text-[11px] text-muted-foreground">{t("modal.currentPrice")}</dt>
                  <dd className="font-mono tabular-nums text-sm font-semibold text-foreground mt-0.5">
                    {fmt(currentPrice)}
                  </dd>
                </div>

                {holdingData && !isRealTrading && (
                  <div>
                    <dt className="text-[11px] text-muted-foreground">{t("modal.buyPrice")}</dt>
                    <dd className="font-mono tabular-nums text-sm text-foreground mt-0.5">
                      {fmt(entryPrice)}
                    </dd>
                  </div>
                )}

                {isRealTrading && holdingProp && (
                  <>
                    <div>
                      <dt className="text-[11px] text-muted-foreground">{t("modal.avgBuyPrice")}</dt>
                      <dd className="font-mono tabular-nums text-sm text-foreground mt-0.5">
                        {fmt(holdingProp.avg_price)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-muted-foreground">{t("modal.holdingQuantity")}</dt>
                      <dd className="font-mono tabular-nums text-sm text-foreground mt-0.5">
                        {(holdingProp.quantity ?? 0).toLocaleString()}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-muted-foreground">{t("modal.evaluationPL")}</dt>
                      <dd
                        className={`font-mono tabular-nums text-sm font-medium mt-0.5 ${
                          (holdingProp.profit ?? 0) >= 0 ? "text-success" : "text-destructive"
                        }`}
                      >
                        {fmt(holdingProp.profit)}
                      </dd>
                    </div>
                  </>
                )}

                {!isRealTrading && (
                  <>
                    <div>
                      <dt className="text-[11px] text-muted-foreground">{t("modal.targetPrice")}</dt>
                      <dd className="font-mono tabular-nums text-sm font-medium text-success mt-0.5">
                        {fmt(targetPrice)}
                        {upsidePct !== null && (
                          <span className="ml-1 text-[11px] opacity-80">
                            (+{upsidePct.toFixed(1)}%)
                          </span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-muted-foreground">{t("modal.stopLossPrice")}</dt>
                      <dd className="font-mono tabular-nums text-sm font-medium text-destructive mt-0.5">
                        {fmt(stopLoss)}
                        {downsidePct !== null && (
                          <span className="ml-1 text-[11px] opacity-80">
                            ({downsidePct.toFixed(1)}%)
                          </span>
                        )}
                      </dd>
                    </div>
                  </>
                )}

                {!isHolding && watchlistData && (
                  <div>
                    <dt className="text-[11px] text-muted-foreground">
                      {watchlistData.marketCap ? "Market Cap" : "Analyzed"}
                    </dt>
                    <dd className="font-mono tabular-nums text-sm text-foreground mt-0.5">
                      {formatMarketCap(watchlistData.marketCap) || formatDate(watchlistData.analyzedDate)}
                    </dd>
                  </div>
                )}
              </dl>

              {/* Secondary Meta Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-muted-foreground">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {buyScore !== null && (
                    <span className="inline-flex items-center gap-2">
                      <span>{t("modal.buyScore")}</span>
                      <ScoreMeter score={buyScore} minScore={minScore} />
                    </span>
                  )}
                  {(holdingData?.triggerType || watchlistData?.triggerType) && (
                    <span>
                      Trigger:{" "}
                      <span className="text-foreground">
                        {holdingData?.triggerType || watchlistData?.triggerType}
                      </span>
                    </span>
                  )}
                  {holdingData?.allocationLabel && (
                    <span>
                      Slot: <span className="text-foreground">{holdingData.allocationLabel}</span>
                    </span>
                  )}
                </div>
                {holdingProp && !isRealTrading && holdingProp.buy_date && (
                  <span className="font-mono tabular-nums">
                    Entered {formatDate(holdingProp.buy_date)}
                  </span>
                )}
              </div>
            </div>

            {/* 2. Gate Blockers & Decision Rationale */}
            {(watchlistData?.skipReason || rationale || scenario?.rejection_reason) && (
              <div className="pt-4 space-y-3">
                {watchlistData && watchlistData.gateChips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {watchlistData.gateChips.map((chip) => (
                      <GateChipBadge key={chip.label} chip={chip} />
                    ))}
                  </div>
                )}

                {watchlistData?.skipReason && (
                  <div className="border-l-2 border-amber-500/50 pl-3 space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">
                      {t("watchlist.decision")} · {watchlistData.decisionInfo.label}
                      {watchlistData.entryChecklistPassed !== null && (
                        <span className="ml-2 font-mono">
                          ({t("watchlist.entryChecklist")}: {watchlistData.entryChecklistPassed}/6)
                        </span>
                      )}
                    </p>
                    <p className="text-[13px] text-foreground leading-relaxed max-w-[65ch]">
                      {watchlistData.skipReason}
                    </p>
                  </div>
                )}

                {rationale && (
                  <SectionBlock label={t("watchlist.tradingRationale")}>{rationale}</SectionBlock>
                )}

                {scenario?.rejection_reason && watchlistData?.decisionInfo.kind !== "entry" && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    {t("watchlist.rejectionReason")}: {scenario.rejection_reason}
                  </p>
                )}
              </div>
            )}

            {/* 3. Key Technical Levels & Trading Scenarios */}
            {ts && (
              <div className="pt-4 space-y-4">
                {filteredKeyLevels.length > 0 && (
                  <div>
                    <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-2">
                      {t("modal.keyPriceLevels")}
                    </h4>
                    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5">
                      {filteredKeyLevels.map(([key, value]) => {
                        const label =
                          key === "current_price"
                            ? ko
                              ? "분석 당시가"
                              : "Price at Analysis"
                            : formatKeyLevelLabel(key)
                        const text =
                          typeof value === "number" ? fmt(value) : String(value ?? "—")
                        const isProse = text.length > 22
                        return (
                          <div key={key} className={isProse ? "col-span-2 sm:col-span-3" : ""}>
                            <dt className="text-[11px] text-muted-foreground">{label}</dt>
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

                {ts.add_scenarios && ts.add_scenarios.length > 0 && (
                  <div>
                    <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-1.5">
                      {ko ? "추가 매수 시나리오" : "Scale-In Scenarios"}
                    </h4>
                    <ul className="space-y-1.5">
                      {ts.add_scenarios.map((item, idx) => (
                        <li key={idx} className="text-[13px] text-foreground/90 flex items-start gap-2">
                          <span className="text-muted-foreground font-mono text-xs mt-0.5">+</span>
                          <span className="flex-1 leading-relaxed">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {filteredHoldConditions.length > 0 && (
                  <div>
                    <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-1.5">
                      {t("modal.holdConditions")}
                    </h4>
                    <ul className="space-y-1.5">
                      {filteredHoldConditions.map((item, idx) => (
                        <li key={idx} className="text-[13px] text-foreground/90 flex items-start gap-2">
                          <Check className="size-3.5 text-success shrink-0 mt-0.5" aria-hidden="true" />
                          <span className="flex-1 leading-relaxed">{item}</span>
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
                      {ts.sell_triggers.map((item, idx) => (
                        <li key={idx} className="text-[13px] text-foreground/90 flex items-start gap-2">
                          <AlertTriangle className="size-3.5 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
                          <span className="flex-1 leading-relaxed">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {ts.portfolio_context && (
                  <SectionBlock label={t("modal.portfolioContext")}>{ts.portfolio_context}</SectionBlock>
                )}
              </div>
            )}

            {/* 4. Analytical Context Notes */}
            {(valuationAnalysis || sectorOutlook || portfolioAnalysis || marketCondition) && (
              <div className="pt-4 space-y-3">
                {valuationAnalysis && (
                  <SectionBlock label={t("modal.valuationAnalysis")}>{valuationAnalysis}</SectionBlock>
                )}
                {sectorOutlook && (
                  <SectionBlock label={t("modal.sectorOutlook")}>{sectorOutlook}</SectionBlock>
                )}
                {portfolioAnalysis && (
                  <SectionBlock label={t("modal.portfolioAnalysis")}>{portfolioAnalysis}</SectionBlock>
                )}
                {marketCondition && (
                  <SectionBlock label={t("modal.marketCondition")}>{marketCondition}</SectionBlock>
                )}
              </div>
            )}

            {/* 5. Watchlist Prior Analyses for the same ticker */}
            {props.mode === "watchlist" && watchlistProp && props.historyForTicker && props.historyForTicker.length > 1 && (
              <div className="pt-4 space-y-2">
                <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {ko ? "이전 분석 이력" : "Analysis History"} ({props.historyForTicker.length})
                </h4>
                <div className="divide-y divide-border/60 rounded-md border border-border/70">
                  {props.historyForTicker.map((item) => {
                    const r = resolveWatchlistStock(item)
                    const isCurrent = item.id === watchlistProp.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => props.onSelectHistoryItem?.(item)}
                        className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors ${
                          isCurrent ? "bg-muted/60 font-medium" : "hover:bg-muted/30"
                        }`}
                      >
                        <span className="font-mono tabular-nums text-foreground">
                          {formatDate(item.analyzed_date)}
                        </span>
                        <span className="font-mono tabular-nums text-muted-foreground">
                          {fmt(r.currentPrice)}
                        </span>
                        <ScoreMeter score={r.buyScore} minScore={r.minScore} compact />
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="px-6 py-3 border-t border-border/80 flex items-center justify-between gap-3 shrink-0 bg-background">
            <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
              {holdingProp && holdingProp.last_updated
                ? `Updated ${formatDate(holdingProp.last_updated)}`
                : watchlistData
                  ? `Analyzed ${formatDate(watchlistData.analyzedDate)}`
                  : ""}
            </span>
            <div className="flex items-center gap-2">
              {rawJson && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs font-mono gap-1.5"
                  onClick={() => setJsonModalOpen(true)}
                >
                  <Code2 className="size-3.5" aria-hidden="true" />
                  JSON
                </Button>
              )}
              <Button variant="secondary" size="sm" className="h-7 text-xs" onClick={() => onOpenChange(false)}>
                {t("modal.close")}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Secondary Raw JSON Dialog */}
      <Dialog open={jsonModalOpen} onOpenChange={setJsonModalOpen}>
        <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-mono">
              {ticker} — Raw Scenario JSON
            </DialogTitle>
          </DialogHeader>
          <div className="rounded-md bg-muted/40 border border-border p-3 overflow-x-auto">
            <pre className="text-xs font-mono leading-relaxed">
              {JSON.stringify(rawJson, null, 2)}
            </pre>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                navigator.clipboard.writeText(JSON.stringify(rawJson, null, 2))
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              }}
            >
              <Copy className="size-3.5" aria-hidden="true" />
              {copied ? "Copied" : t("watchlist.copyToClipboard")}
            </Button>
            <Button size="sm" onClick={() => setJsonModalOpen(false)}>
              {t("modal.close")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
