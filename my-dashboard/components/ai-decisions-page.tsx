"use client"

import { Badge } from "@/components/ui/badge"
import { useLanguage } from "@/components/language-provider"
import { formatCurrency as formatCurrencyUtil } from "@/lib/currency"
import { normalizeConfidence, pluralize } from "@/lib/stock-helpers"
import type { DashboardData, Market } from "@/types/dashboard"

interface AIDecisionsPageProps {
  data: DashboardData
  market?: Market
}

const META_BADGE = "text-[10px] font-normal text-muted-foreground"
const AMBER = "text-amber-600 dark:text-amber-400"

export function AIDecisionsPage({ data, market = "KR" }: AIDecisionsPageProps) {
  const { t, language } = useLanguage()
  const ko = language === "ko"

  const formatCurrency = (value: number) => {
    return formatCurrencyUtil(value, market, language as "ko" | "en")
  }

  const formatPercent = (value: number) => {
    return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`
  }

  const formatDate = (dateString: string) => {
    const date = new Date(dateString)
    if (isNaN(date.getTime())) return dateString
    return date.toLocaleDateString(ko ? "ko-KR" : "en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    })
  }

  const formatTime = (timeString: string) => {
    const [hours, minutes] = timeString.split(":")
    return `${hours}:${minutes}`
  }

  const decisions = data.holding_decisions || []
  const openHoldings = data.holdings || []
  const openTickerSet = new Set(openHoldings.map((h) => h.ticker))
  const reviewedTickerSet = new Set(decisions.map((d) => d.ticker))

  // Group holding_decisions by date
  const decisionsByDate = decisions.reduce((acc, decision) => {
    if (!acc[decision.decision_date]) {
      acc[decision.decision_date] = []
    }
    acc[decision.decision_date].push(decision)
    return acc
  }, {} as Record<string, typeof decisions>)

  const sortedDates = Object.keys(decisionsByDate).sort((a, b) => b.localeCompare(a))

  const getStockInfo = (ticker: string) => {
    return openHoldings.find((h) => h.ticker === ticker)
  }

  const adjustmentCount = decisions.filter((d) => d.portfolio_adjustment_needed === 1).length
  const uniqueAnalyzedCount = reviewedTickerSet.size

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            {t("aiDecisions.title")}
          </h2>
          <p className="text-xs text-muted-foreground">{t("aiDecisions.pageDescription")}</p>
        </div>
        <span className="text-xs text-muted-foreground font-mono tabular-nums">
          {pluralize(decisions.length, "analysis", "analyses")}
        </span>
      </div>

      {/* Active Holdings Context Strip */}
      {openHoldings.length > 0 && (
        <section className="rounded-lg border border-border/80 bg-card/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-foreground">
              {ko ? "현재 보유 종목" : "Current Open Positions"}:
            </span>
            {openHoldings.map((h) => {
              const hasReview = reviewedTickerSet.has(h.ticker)
              return (
                <span
                  key={h.ticker}
                  className="inline-flex items-center gap-1.5 rounded border border-border/80 bg-background px-2 py-0.5 font-mono text-xs"
                >
                  <span className="font-semibold text-foreground">{h.ticker}</span>
                  <span className={h.profit_rate >= 0 ? "text-success" : "text-destructive"}>
                    {formatPercent(h.profit_rate)}
                  </span>
                  <span className="text-muted-foreground font-sans text-[11px]">
                    {hasReview ? (ko ? "점검됨" : "reviewed") : ko ? "대기" : "pending"}
                  </span>
                </span>
              )
            })}
          </div>
          <span className="text-[11px] text-muted-foreground">
            {ko ? "일일 보유 점검은 장 마감 후 기록됩니다" : "Daily reviews append after market close"}
          </span>
        </section>
      )}

      {/* Compact Hairline-Divided KPI Strip */}
      <div className="rounded-lg border border-border/80 bg-card/30 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border/70">
        <div className="px-4 py-3 space-y-1">
          <span className="text-xs text-muted-foreground block">
            {t("aiDecisions.totalAnalysisRecords")}
          </span>
          <p className="font-mono tabular-nums text-xl font-semibold text-foreground">
            {pluralize(decisions.length, "record")}
          </p>
          <p className="text-[11px] text-muted-foreground">{t("aiDecisions.allHoldDecisions")}</p>
        </div>

        <div className="px-4 py-3 space-y-1">
          <span className="text-xs text-muted-foreground block">
            {t("aiDecisions.adjustmentNeeded")}
          </span>
          <p className={`font-mono tabular-nums text-xl font-semibold ${adjustmentCount > 0 ? AMBER : "text-foreground"}`}>
            {pluralize(adjustmentCount, "record")}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {t("aiDecisions.portfolioRebalanceRecommended")}
          </p>
        </div>

        <div className="px-4 py-3 space-y-1">
          <span className="text-xs text-muted-foreground block">
            {t("aiDecisions.analyzedStocksCount")}
          </span>
          <p className="font-mono tabular-nums text-xl font-semibold text-foreground">
            {pluralize(uniqueAnalyzedCount, "stock")}
          </p>
          <p className="text-[11px] text-muted-foreground">{t("aiDecisions.cumulativeBasis")}</p>
        </div>
      </div>

      {/* Daily Analysis Records — Flat Hairline Container */}
      <div className="space-y-4">
        {sortedDates.map((date) => (
          <section key={date} className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
            <div className="flex items-baseline justify-between gap-2 px-4 py-3 border-b border-border/70">
              <h3 className="text-sm font-semibold text-foreground">{formatDate(date)}</h3>
              <span className="text-xs text-muted-foreground font-mono tabular-nums">
                {pluralize(decisionsByDate[date].length, "analysis", "analyses")}
              </span>
            </div>

            <div className="divide-y divide-border/60">
              {decisionsByDate[date].map((decision) => {
                const stock = getStockInfo(decision.ticker)
                const isOpen = openTickerSet.has(decision.ticker)
                const companyName = decision.company_name || stock?.company_name || decision.ticker
                const showTickerSeparately = companyName !== decision.ticker
                const needsAdjustment = decision.portfolio_adjustment_needed === 1
                const conf = normalizeConfidence(decision.confidence)

                const prevTarget = stock?.scenario?.target_price ?? 0
                const prevStop = stock?.scenario?.stop_loss ?? 0

                return (
                  <article key={decision.id} className="p-4 sm:p-5 space-y-4">
                    {/* Header Row */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <h4 className="text-sm font-semibold text-foreground">{companyName}</h4>
                          {showTickerSeparately && (
                            <span className="font-mono text-xs text-muted-foreground">
                              {decision.ticker}
                            </span>
                          )}
                          <Badge variant="outline" className={META_BADGE}>
                            {decision.should_sell === 1 ? t("aiDecisions.sell") : t("aiDecisions.holdMaintain")}
                          </Badge>
                          {!isOpen && (
                            <Badge variant="outline" className={`${META_BADGE} bg-muted/50`}>
                              {ko ? "청산 완료" : "Closed"}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground font-mono tabular-nums">
                          {t("aiDecisions.analysisTime")} {formatTime(decision.decision_time)}
                          {!stock && ` · ${t("aiDecisions.analysisPricePoint")} ${formatCurrency(decision.current_price)}`}
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="text-[11px] text-muted-foreground">{t("aiDecisions.confidence")}</p>
                        <div className="mt-1 flex items-center justify-end gap-2">
                          <div className="w-16 h-1.5 bg-muted rounded-full overflow-hidden" aria-hidden="true">
                            <div
                              className="h-full bg-foreground/75 rounded-full"
                              style={{ width: `${conf.pct}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-xs font-semibold text-foreground">
                            {conf.label}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Open Position Price Context (hairline strip, not nested card) */}
                    {stock && (
                      <dl className="grid grid-cols-2 sm:grid-cols-5 gap-x-4 gap-y-2 py-2.5 border-y border-border/60">
                        {[
                          { label: t("aiDecisions.analysisPricePoint"), value: formatCurrency(decision.current_price), tone: "text-foreground" },
                          { label: t("table.buyPrice"), value: formatCurrency(stock.buy_price || 0), tone: "text-foreground" },
                          { label: t("table.targetPrice"), value: formatCurrency(stock.target_price || 0), tone: "text-success" },
                          { label: t("table.stopLoss"), value: formatCurrency(stock.stop_loss || 0), tone: "text-destructive" },
                          {
                            label: t("table.profitRate"),
                            value: formatPercent(stock.profit_rate || 0),
                            tone: (stock.profit_rate || 0) >= 0 ? "text-success" : "text-destructive",
                          },
                        ].map((item) => (
                          <div key={item.label} className="min-w-0">
                            <dt className="text-[11px] text-muted-foreground">{item.label}</dt>
                            <dd className={`mt-0.5 font-mono tabular-nums text-[13px] font-medium ${item.tone}`}>
                              {item.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}

                    {/* Decision Rationale */}
                    <div className="max-w-[70ch]">
                      <p className="text-xs text-muted-foreground mb-1">{t("aiDecisions.aiJudgementBasis")}</p>
                      <p className="text-sm text-foreground leading-relaxed">{decision.sell_reason}</p>
                    </div>

                    {/* 2x2 Analytical Factors */}
                    <div className="grid md:grid-cols-2 gap-x-8 gap-y-3">
                      {[
                        { label: t("aiDecisions.technicalTrend"), text: decision.technical_trend },
                        { label: t("aiDecisions.volumeAnalysis"), text: decision.volume_analysis },
                        { label: t("aiDecisions.marketImpact"), text: decision.market_condition_impact },
                        { label: t("aiDecisions.timeFactor2"), text: decision.time_factor },
                      ].map((item) => (
                        <div key={item.label} className="max-w-[62ch]">
                          <p className="text-xs text-muted-foreground mb-1">{item.label}</p>
                          <p className="text-[13px] text-foreground/90 leading-relaxed">{item.text}</p>
                        </div>
                      ))}
                    </div>

                    {/* Portfolio Adjustment & Price Levels */}
                    <div className={`border-l-2 pl-3 space-y-2 ${needsAdjustment ? "border-amber-500/60" : "border-border"}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className={`text-[13px] font-medium ${needsAdjustment ? AMBER : "text-foreground"}`}>
                          {needsAdjustment
                            ? t("aiDecisions.portfolioAdjustmentNeeded")
                            : t("aiDecisions.maintainStrategy")}
                        </p>
                        {decision.adjustment_urgency && (
                          <span className={`font-mono text-[11px] ${needsAdjustment ? AMBER : "text-muted-foreground"}`}>
                            · {t("aiDecisions.urgency")}: {decision.adjustment_urgency}
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] text-foreground/90 leading-relaxed max-w-[70ch]">
                        {decision.adjustment_reason}
                      </p>

                      {(decision.new_target_price > 0 || decision.new_stop_loss > 0) && (
                        <div className="flex flex-wrap gap-x-6 gap-y-1.5 pt-1 text-xs">
                          {decision.new_target_price > 0 && (() => {
                            const hasTargetChange = prevTarget > 0 && prevTarget !== decision.new_target_price
                            return (
                              <div className="font-mono tabular-nums">
                                <span className="text-muted-foreground font-sans mr-1.5">
                                  {hasTargetChange ? t("aiDecisions.newTargetPriceHistory") : ko ? "초기 목표가" : "Initial Target"}:
                                </span>
                                {hasTargetChange && (
                                  <>
                                    <span className="line-through text-muted-foreground">{formatCurrency(prevTarget)}</span>
                                    <span className="mx-1.5 text-muted-foreground">→</span>
                                  </>
                                )}
                                <span className="font-medium text-success">{formatCurrency(decision.new_target_price)}</span>
                              </div>
                            )
                          })()}
                          {decision.new_stop_loss > 0 && (() => {
                            const hasStopChange = prevStop > 0 && prevStop !== decision.new_stop_loss
                            return (
                              <div className="font-mono tabular-nums">
                                <span className="text-muted-foreground font-sans mr-1.5">
                                  {hasStopChange ? t("aiDecisions.newStopLossHistory") : ko ? "초기 손절가" : "Initial Stop"}:
                                </span>
                                {hasStopChange && (
                                  <>
                                    <span className="line-through text-muted-foreground">{formatCurrency(prevStop)}</span>
                                    <span className="mx-1.5 text-muted-foreground">→</span>
                                  </>
                                )}
                                <span className="font-medium text-destructive">{formatCurrency(decision.new_stop_loss)}</span>
                              </div>
                            )
                          })()}
                        </div>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        ))}
      </div>

      {decisions.length === 0 && (
        <section className="rounded-lg border border-border/80 bg-card/30 p-4 sm:p-5">
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{t("aiDecisions.noAnalysisDataYet")}</span>{" "}
            {ko
              ? "보유 종목이 생기면 AI의 일일 보유 판단이 여기에 쌓입니다."
              : "Once positions are open, the AI's daily holding reviews appear here."}
          </p>
        </section>
      )}
    </div>
  )
}
