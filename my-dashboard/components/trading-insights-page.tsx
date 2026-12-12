"use client"

import { useState } from "react"
import type React from "react"
import { Badge } from "@/components/ui/badge"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { HelpCircle } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import { pluralize } from "@/lib/stock-helpers"
import type {
  TradingInsightsData,
  SituationAnalysis,
  JudgmentEvaluation,
  Market,
  ObservabilityInsightsSnapshot,
} from "@/types/dashboard"
import { TriggerReliabilityCard } from "./trigger-reliability-card"
import { ObservabilityInsightsPanel } from "./observability-insights-panel"

type MarketFilter = "all" | "KR" | "US"

interface TradingInsightsPageProps {
  data: TradingInsightsData
  market?: Market
  observability?: ObservabilityInsightsSnapshot | null
}

function tryParseJSON<T>(str: string | T): T | null {
  if (typeof str !== "string") return str as T
  try {
    return JSON.parse(str) as T
  } catch {
    return null
  }
}

const META_BADGE = "text-[10px] font-normal text-muted-foreground"
const TH =
  "h-9 px-3 text-xs font-normal text-muted-foreground whitespace-nowrap text-right first:pl-4 first:text-left last:pr-4"
const TD_NUM = "px-3 py-2 text-right font-mono tabular-nums text-[13px] last:pr-4"
const TD_FIRST = "pl-4 pr-3 py-2 font-medium text-[13px]"
const ROW = "hover:bg-muted/40 transition-colors"

const signTone = (value: number | null | undefined) =>
  value === null || value === undefined || value === 0
    ? ""
    : value > 0
      ? "text-success"
      : "text-destructive"

function Help({ text }: { text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={text} className="text-muted-foreground/60 hover:text-muted-foreground cursor-help">
          <HelpCircle className="size-3" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">
        <p className="text-xs">{text}</p>
      </TooltipContent>
    </Tooltip>
  )
}

function SubHeading({ children, help }: { children: React.ReactNode; help?: string }) {
  return (
    <h4 className="px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
      {children}
      {help && <Help text={help} />}
    </h4>
  )
}

export function TradingInsightsPage({
  data,
  market = "KR",
  observability,
}: TradingInsightsPageProps) {
  const { t, language } = useLanguage()
  const ko = language === "ko"
  const [marketFilter, setMarketFilter] = useState<MarketFilter>("all")

  const filteredPrinciples =
    marketFilter === "all"
      ? data.principles
      : data.principles.filter((p) => p.market === marketFilter || !p.market)

  const filteredIntuitions =
    marketFilter === "all"
      ? data.intuitions
      : data.intuitions.filter((i) => i.market === marketFilter || !i.market)

  const journalEntries = data.journal_entries

  const formatDate = (dateString: string) => {
    if (!dateString) return "—"
    const date = new Date(dateString)
    if (isNaN(date.getTime())) return dateString
    return date.toLocaleDateString(ko ? "ko-KR" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    })
  }

  const formatPercent = (value: number | null | undefined) => {
    if (value === null || value === undefined) return "—"
    const percentage = value * 100
    const sign = percentage >= 0 ? "+" : ""
    return `${sign}${percentage.toFixed(2)}%`
  }

  const formatPercentDirect = (value: number | null | undefined) => {
    if (value === null || value === undefined) return "—"
    const sign = value >= 0 ? "+" : ""
    return `${sign}${value.toFixed(2)}%`
  }

  const getPriorityColor = (priority: string) =>
    priority === "high" ? "border-foreground/30 text-foreground" : "text-muted-foreground"

  const getConfidenceBar = (confidence: number) => {
    const percentage = Math.round(confidence * 100)
    return (
      <div className="flex items-center gap-2">
        <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
          <div className="h-full rounded-full bg-foreground/70" style={{ width: `${percentage}%` }} />
        </div>
        <span className="text-xs text-muted-foreground font-mono tabular-nums w-9 text-right">
          {percentage}%
        </span>
      </div>
    )
  }

  const marketBadge = (m: string) => (
    <Badge variant="outline" className={`${META_BADGE} font-mono`}>
      {m}
    </Badge>
  )

  const filterButton = (value: MarketFilter, label: string) => (
    <button
      type="button"
      onClick={() => setMarketFilter(value)}
      aria-pressed={marketFilter === value}
      className={`px-2.5 h-7 rounded text-xs transition-colors ${
        marketFilter === value
          ? "bg-secondary text-foreground font-medium"
          : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {label}
    </button>
  )

  const pa = data.performance_analysis
  const actualCount = pa?.actual_trading?.count || 0
  const actualWinRate = pa?.actual_trading?.win_rate ?? null
  const actualAvgReturn = pa?.actual_trading?.avg_profit_rate ?? null

  const watchedWinRate = (() => {
    const triggers = pa?.trigger_performance || []
    const totalWins = triggers.reduce((sum, tr) => sum + (tr.win_rate_30d || 0) * tr.count, 0)
    const totalCount = triggers.reduce((sum, tr) => sum + tr.count, 0)
    return totalCount > 0 ? `${((totalWins / totalCount) * 100).toFixed(0)}%` : "—"
  })()

  const highPriorityCount = filteredPrinciples.filter((p) => p.priority === "high").length
  const avgIntuitionConf =
    filteredIntuitions.length > 0
      ? ((filteredIntuitions.reduce((sum, i) => sum + i.confidence, 0) / filteredIntuitions.length) * 100).toFixed(0)
      : "0"

  return (
    <TooltipProvider>
      <div className="space-y-4">
        {/* Compact Page Header */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {t("insights.title")}
            </h2>
            <p className="text-xs text-muted-foreground">{t("insights.description")}</p>
          </div>

          <div
            className="inline-flex self-start sm:self-auto items-center rounded-md border border-border/80 p-0.5 gap-0.5"
            role="group"
            aria-label="Market filter"
          >
            {filterButton("all", ko ? "전체" : "All")}
            {filterButton("KR", ko ? "한국" : "Korea")}
            {filterButton("US", ko ? "미국" : "US")}
          </div>
        </div>

        {/* Unified 4-Column Hairline KPI Ribbon */}
        <div className="rounded-lg border border-border/80 bg-card/30 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border/70">
          <div className="px-4 py-3.5 space-y-1">
            <span className="text-xs text-muted-foreground block">
              {ko ? "실제 매매 (30일)" : "Actual Trades (30d)"}
            </span>
            <p className="font-mono tabular-nums text-xl font-semibold text-foreground">
              {actualCount}
              <span className={`ml-2 text-sm font-medium ${signTone(actualAvgReturn)}`}>
                {actualAvgReturn !== null ? formatPercent(actualAvgReturn) : ""}
              </span>
            </p>
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
              {actualWinRate !== null
                ? `${ko ? "승률" : "Win rate"} ${(actualWinRate * 100).toFixed(0)}%`
                : ko
                  ? "매도 내역 대기"
                  : "Awaiting closed trades"}
            </p>
          </div>

          <div className="px-4 py-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>{ko ? "관망 추적 (30일)" : "Watched Tracked"}</span>
              <Help
                text={
                  ko
                    ? "분석 후 매수하지 않고 관망한 종목. 30일 추적 완료된 종목만 성과 분석에 포함."
                    : "Stocks analyzed but not purchased. Only 30-day completed stocks included in analysis."
                }
              />
            </div>
            <p className="font-mono tabular-nums text-xl font-semibold text-foreground">
              {pa?.overview.total || 0}
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                WR {watchedWinRate}
              </span>
            </p>
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
              {t("insights.performance.completed")} {pa?.overview.completed || 0} ·{" "}
              {t("insights.performance.traded")} {pa?.overview.traded_count || 0}
            </p>
          </div>

          <div className="px-4 py-3.5 space-y-1">
            <span className="text-xs text-muted-foreground block">
              {t("insights.summary.totalPrinciples")}
            </span>
            <p className="font-mono tabular-nums text-xl font-semibold text-foreground">
              {filteredPrinciples.length}
            </p>
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
              {t("insights.summary.highPriority")}: {highPriorityCount}
            </p>
          </div>

          <div className="px-4 py-3.5 space-y-1">
            <span className="text-xs text-muted-foreground block">
              {t("insights.summary.totalIntuitions")}
            </span>
            <p className="font-mono tabular-nums text-xl font-semibold text-foreground">
              {filteredIntuitions.length}
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                {avgIntuitionConf}% conf
              </span>
            </p>
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
              {t("insights.journal")}: {pluralize(journalEntries.length, "entry", "entries")}
            </p>
          </div>
        </div>

        {/* Observatory (if present) */}
        {observability && <ObservabilityInsightsPanel data={observability} market={market} />}

        {/* Trigger Reliability Table */}
        {data.trigger_reliability && data.trigger_reliability.trigger_reliability.length > 0 && (
          <TriggerReliabilityCard data={data.trigger_reliability} market={market} />
        )}

        {/* Performance Analysis Section */}
        {pa && (
          <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
            <div className="px-4 py-3 border-b border-border/70 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">{t("insights.performance.title")}</h3>
                <p className="text-xs text-muted-foreground">{t("insights.performance.description")}</p>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                {pa.overview.completed}/{pa.overview.total} {t("insights.performance.completed")}
              </span>
            </div>

            {pa.overview.completed === 0 ? (
              <div className="px-4 py-5 space-y-2">
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{t("insights.performance.noData")}.</span>{" "}
                  {t("insights.performance.noDataHint")}
                </p>
                {pa.recommendations.length > 0 && (
                  <ul className="space-y-1 pt-1">
                    {pa.recommendations.map((rec, idx) => (
                      <li key={idx} className="text-xs text-muted-foreground flex items-start gap-2">
                        <span>•</span>
                        <span>{rec}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="divide-y divide-border/70">
                {/* Trigger Type Performance */}
                {pa.trigger_performance.length > 0 && (
                  <div className="py-4 space-y-2">
                    <SubHeading
                      help={
                        ko
                          ? "분석 후 관망한 종목들의 7/14/30일 가격 변화 추적 결과"
                          : "Price tracking results for stocks analyzed but not traded"
                      }
                    >
                      {ko ? "관망종목의 트리거 유형별 성과" : "Watched Stocks by Trigger Type"}
                    </SubHeading>
                    <div
                      role="region"
                      aria-label="Watched Stocks by Trigger Type"
                      tabIndex={0}
                      className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <table className="w-full min-w-[560px] text-sm">
                        <thead>
                          <tr className="border-b border-border/70">
                            <th className={TH}>{ko ? "트리거" : "Trigger"}</th>
                            <th className={TH}>{t("insights.performance.count")}</th>
                            <th className={TH}>{t("insights.performance.day7")}</th>
                            <th className={TH}>{t("insights.performance.day14")}</th>
                            <th className={TH}>{t("insights.performance.day30")}</th>
                            <th className={TH}>
                              <div className="flex items-center justify-end gap-1">
                                {t("insights.performance.winRate")}
                                <Help
                                  text={
                                    ko
                                      ? "30일 후에도 수익인 종목의 비율"
                                      : "Percentage of stocks still profitable after 30 days"
                                  }
                                />
                              </div>
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {pa.trigger_performance.map((trigger, idx) => (
                            <tr key={idx} className={ROW}>
                              <td className={TD_FIRST}>{trigger.trigger_type}</td>
                              <td className={TD_NUM}>{trigger.count}</td>
                              <td className={`${TD_NUM} ${signTone(trigger.avg_7d_return)}`}>
                                {formatPercent(trigger.avg_7d_return)}
                              </td>
                              <td className={`${TD_NUM} ${signTone(trigger.avg_14d_return)}`}>
                                {formatPercent(trigger.avg_14d_return)}
                              </td>
                              <td className={`${TD_NUM} font-medium ${signTone(trigger.avg_30d_return)}`}>
                                {formatPercent(trigger.avg_30d_return)}
                              </td>
                              <td
                                className={`${TD_NUM} ${
                                  trigger.win_rate_30d !== null &&
                                  trigger.win_rate_30d !== undefined &&
                                  trigger.win_rate_30d >= 0.5
                                    ? "text-foreground font-medium"
                                    : "text-muted-foreground"
                                }`}
                              >
                                {trigger.win_rate_30d !== null && trigger.win_rate_30d !== undefined
                                  ? `${(trigger.win_rate_30d * 100).toFixed(0)}%`
                                  : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Risk/Reward Threshold Analysis */}
                {pa.rr_threshold_analysis.length > 0 && (
                  <div className="py-4 space-y-2">
                    <SubHeading
                      help={
                        ko
                          ? "관망 종목의 손익비(목표가÷손절가) 구간별 30일 후 수익률. 30일 추적 완료된 종목 기준."
                          : "30-day returns of watched stocks by Risk/Reward ratio range."
                      }
                    >
                      {ko ? "관망종목의 손익비 구간별 분석" : "Watched Stocks by R/R Ratio"}
                    </SubHeading>
                    <div
                      role="region"
                      aria-label="Watched Stocks by R/R Ratio"
                      tabIndex={0}
                      className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <table className="w-full min-w-[560px] text-sm">
                        <thead>
                          <tr className="border-b border-border/70">
                            <th className={TH}>{t("insights.performance.range")}</th>
                            <th className={TH}>{t("insights.performance.count")}</th>
                            <th className={TH}>{t("insights.performance.traded")}</th>
                            <th className={TH}>{t("insights.performance.watched")}</th>
                            <th className={TH}>{t("insights.performance.allAvg")}</th>
                            <th className={TH}>{t("insights.performance.watchedAvg")}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {pa.rr_threshold_analysis.map((rr, idx) => (
                            <tr key={idx} className={ROW}>
                              <td className={`${TD_FIRST} font-mono tabular-nums`}>{rr.range}</td>
                              <td className={TD_NUM}>{rr.total_count}</td>
                              <td className={TD_NUM}>{rr.traded_count}</td>
                              <td className={TD_NUM}>{rr.watched_count}</td>
                              <td className={`${TD_NUM} ${signTone(rr.avg_all_return)}`}>
                                {formatPercent(rr.avg_all_return)}
                              </td>
                              <td className={`${TD_NUM} ${signTone(rr.avg_watched_return)}`}>
                                {formatPercent(rr.avg_watched_return)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Actual Trading by Trigger Type */}
                {pa.actual_trading_by_trigger && pa.actual_trading_by_trigger.length > 0 && (
                  <div className="py-4 space-y-2">
                    <SubHeading
                      help={
                        ko
                          ? "2026.01.12부터 트리거 유형 추적 시작. 어떤 트리거로 진입한 매매가 성과가 좋은지 비교."
                          : "Trigger type tracking started from 2026.01.12. Compare performance by entry trigger type."
                      }
                    >
                      {ko
                        ? "실제 매매 종목의 트리거 유형별 성과 (2026.01.12~)"
                        : "Actual Trading by Trigger Type (Since 2026.01.12)"}
                    </SubHeading>
                    <div
                      role="region"
                      aria-label="Actual Trading by Trigger Type"
                      tabIndex={0}
                      className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <table className="w-full min-w-[600px] text-sm">
                        <thead>
                          <tr className="border-b border-border/70">
                            <th className={TH}>{t("insights.performance.triggerType")}</th>
                            <th className={TH}>{t("insights.performance.count")}</th>
                            <th className={TH}>{ko ? "승률" : "Win Rate"}</th>
                            <th className={TH}>{ko ? "평균 수익" : "Avg Profit"}</th>
                            <th className={TH}>{ko ? "평균 손실" : "Avg Loss"}</th>
                            <th className={TH}>Profit Factor</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {pa.actual_trading_by_trigger.map((item, idx) => (
                            <tr key={idx} className={ROW}>
                              <td className={TD_FIRST}>{item.trigger_type}</td>
                              <td className={TD_NUM}>
                                {item.count}
                                <span className="text-[11px] text-muted-foreground ml-1">
                                  ({item.win_count || 0}W/{item.loss_count || 0}L)
                                </span>
                              </td>
                              <td className={TD_NUM}>
                                {item.win_rate !== null ? `${(item.win_rate * 100).toFixed(0)}%` : "—"}
                              </td>
                              <td className={`${TD_NUM} ${item.avg_profit != null ? "text-success" : "text-muted-foreground"}`}>
                                {formatPercent(item.avg_profit)}
                              </td>
                              <td className={`${TD_NUM} ${item.avg_loss != null ? "text-destructive" : "text-muted-foreground"}`}>
                                {formatPercent(item.avg_loss)}
                              </td>
                              <td
                                className={`${TD_NUM} ${
                                  item.profit_factor === null
                                    ? "text-muted-foreground"
                                    : item.profit_factor >= 1
                                      ? "text-success"
                                      : "text-destructive"
                                }`}
                              >
                                {item.profit_factor !== null ? item.profit_factor.toFixed(2) : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Missed Opportunities & Avoided Losses */}
                {(pa.missed_opportunities.length > 0 || pa.avoided_losses.length > 0) && (
                  <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border/70">
                    {[
                      {
                        key: "missed",
                        items: pa.missed_opportunities,
                        title: t("insights.performance.missedOpportunities"),
                        help: ko
                          ? "관망했지만 30일 후 +10% 이상 상승한 종목. 분석 시점 가격 기준."
                          : "Stocks skipped but rose +10%+ after 30 days from analysis price.",
                      },
                      {
                        key: "avoided",
                        items: pa.avoided_losses,
                        title: t("insights.performance.avoidedLosses"),
                        help: ko
                          ? "관망하여 30일 후 -10% 이상 하락을 피한 종목. 분석 시점 가격 기준."
                          : "Stocks skipped that fell -10%+ after 30 days. Avoided loss from analysis price.",
                      },
                    ]
                      .filter((group) => group.items.length > 0)
                      .map((group) => (
                        <div key={group.key} className="pt-4 min-w-0">
                          <SubHeading help={group.help}>
                            {group.title}
                            <span className="text-xs font-normal text-muted-foreground font-mono tabular-nums">
                              ({group.items.length})
                            </span>
                          </SubHeading>
                          <div className="mt-2 max-h-[280px] overflow-y-auto border-t border-border/60 divide-y divide-border/60">
                            {group.items.map((opp, idx) => (
                              <div key={idx} className="px-4 py-2.5 hover:bg-muted/40 transition-colors">
                                <div className="flex items-baseline justify-between gap-3">
                                  <div className="min-w-0 truncate">
                                    <span className="font-mono font-semibold text-xs mr-1.5">{opp.ticker}</span>
                                    <span className="text-[13px] text-foreground">{opp.company_name}</span>
                                  </div>
                                  <span className={`font-mono tabular-nums text-[13px] shrink-0 ${signTone(opp.tracked_30d_return)}`}>
                                    {formatPercent(opp.tracked_30d_return)}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[11px] text-muted-foreground flex flex-wrap gap-x-3">
                                  <span className="font-mono">{opp.analyzed_date?.split(" ")[0] || "—"}</span>
                                  <span>{opp.trigger_type}</span>
                                  <span>{opp.decision || opp.skip_reason || "—"}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                  </div>
                )}

                {/* Recommendations */}
                {pa.recommendations.length > 0 && (
                  <div className="px-4 py-3.5 space-y-1.5">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {t("insights.performance.recommendations")}
                    </h4>
                    <ul className="space-y-1">
                      {pa.recommendations.map((rec, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-[13px] text-foreground/90">
                          <span className="text-muted-foreground">•</span>
                          <span>{rec}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* Trading Wisdom — Principles */}
        <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
          <div className="px-4 py-3 border-b border-border/70 flex items-baseline justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">{t("insights.principles")}</h3>
                {marketFilter !== "all" && marketBadge(marketFilter)}
              </div>
              <p className="text-xs text-muted-foreground">{t("insights.principlesDescription")}</p>
            </div>
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              {filteredPrinciples.length}
            </span>
          </div>

          {filteredPrinciples.length === 0 ? (
            <p className="px-4 py-5 text-sm text-muted-foreground">{t("insights.noPrinciples")}</p>
          ) : (
            <div className="divide-y divide-border/60">
              {filteredPrinciples.map((principle) => (
                <div key={principle.id} className="px-4 py-3.5 hover:bg-muted/40 transition-colors">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {principle.market && marketBadge(principle.market)}
                        <Badge variant="outline" className={`text-[10px] font-normal ${getPriorityColor(principle.priority)}`}>
                          {t(`insights.priority.${principle.priority}`)}
                        </Badge>
                        <Badge variant="outline" className={META_BADGE}>
                          {t(`insights.scope.${principle.scope}`)}
                          {principle.scope_context && `: ${principle.scope_context}`}
                        </Badge>
                      </div>
                      <p className="text-[13px] text-foreground">
                        <span className="text-muted-foreground">{t("insights.condition")}:</span>{" "}
                        {principle.condition}
                      </p>
                      <p className="text-[13px] font-medium text-foreground">
                        <span className="text-muted-foreground font-normal">{t("insights.action")}:</span>{" "}
                        {principle.action}
                      </p>
                      {principle.reason && (
                        <p className="text-xs text-muted-foreground">
                          {t("insights.reason")}: {principle.reason}
                        </p>
                      )}
                    </div>
                    <div className="space-y-1 sm:w-[140px] shrink-0">
                      <div className="text-[11px] text-muted-foreground">{t("insights.confidence")}</div>
                      {getConfidenceBar(principle.confidence)}
                      <div className="text-[11px] text-muted-foreground font-mono tabular-nums">
                        {t("insights.supportingTrades")}: {principle.supporting_trades}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Trading Journal */}
        <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
          <div className="px-4 py-3 border-b border-border/70 flex items-baseline justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">{t("insights.journal")}</h3>
                <Badge variant="outline" className={META_BADGE}>
                  {ko ? "KR+US 공통" : "All Markets"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">{t("insights.journalDescription")}</p>
            </div>
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              {journalEntries.length}
            </span>
          </div>

          {journalEntries.length === 0 ? (
            <p className="px-4 py-5 text-sm text-muted-foreground">{t("insights.noJournal")}</p>
          ) : (
            <Accordion type="single" collapsible className="w-full divide-y divide-border/60">
              {journalEntries.map((entry) => (
                <AccordionItem key={entry.id} value={`journal-${entry.id}`} className="border-0 px-4">
                  <AccordionTrigger className="hover:no-underline py-3 min-w-0">
                    <div className="flex items-center justify-between gap-3 w-full min-w-0 pr-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {entry.market && marketBadge(entry.market)}
                        <span className="font-mono text-xs text-muted-foreground hidden sm:inline">
                          {entry.ticker}
                        </span>
                        <span className="font-medium text-sm truncate text-foreground">
                          {entry.company_name}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className={`font-mono tabular-nums text-[13px] font-medium ${signTone(entry.profit_rate)}`}>
                          {formatPercentDirect(entry.profit_rate)}
                        </span>
                        <span className="text-xs text-muted-foreground font-mono tabular-nums hidden sm:inline">
                          {formatDate(entry.trade_date)}
                        </span>
                        <Badge variant="outline" className={`${META_BADGE} font-mono`}>
                          L{entry.compression_layer}
                        </Badge>
                      </div>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent>
                    <div className="space-y-4 pb-4 pt-1 border-t border-border/60">
                      {entry.one_line_summary && (
                        <p className="text-sm font-medium border-l-2 border-foreground/40 pl-3 mt-3">
                          {entry.one_line_summary}
                        </p>
                      )}

                      <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 py-2 border-b border-border/60 text-sm">
                        <div>
                          <dt className="text-[11px] text-muted-foreground">{t("insights.tradeDate")}</dt>
                          <dd className="font-mono tabular-nums text-[13px]">{formatDate(entry.trade_date)}</dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-muted-foreground">{t("insights.holdingDays")}</dt>
                          <dd className="font-mono tabular-nums text-[13px]">
                            {entry.holding_days}
                            {ko ? "일" : " days"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-muted-foreground">{t("insights.profitRate")}</dt>
                          <dd className={`font-mono tabular-nums text-[13px] ${signTone(entry.profit_rate)}`}>
                            {formatPercentDirect(entry.profit_rate)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-muted-foreground">{t("insights.layer")}</dt>
                          <dd className="font-mono tabular-nums text-[13px]">Layer {entry.compression_layer}</dd>
                        </div>
                      </dl>

                      {/* Situation Analysis — Flat Hairline Sub-Blocks */}
                      {entry.situation_analysis &&
                        (() => {
                          const parsed = tryParseJSON<SituationAnalysis>(entry.situation_analysis)
                          if (!parsed) {
                            return (
                              <div className="max-w-[65ch]">
                                <h4 className="text-xs font-medium text-muted-foreground mb-1">
                                  {t("insights.situationAnalysis")}
                                </h4>
                                <p className="text-[13px] text-foreground/90">{entry.situation_analysis}</p>
                              </div>
                            )
                          }
                          return (
                            <div className="space-y-2.5 max-w-[65ch]">
                              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                {t("insights.situationAnalysis")}
                              </h4>
                              {parsed.buy_context_summary && (
                                <div>
                                  <span className="text-xs text-muted-foreground">
                                    {ko ? "매수 컨텍스트" : "Buy Context"}
                                  </span>
                                  <p className="mt-0.5 text-[13px] text-foreground/90">{parsed.buy_context_summary}</p>
                                </div>
                              )}
                              {parsed.sell_context_summary && (
                                <div>
                                  <span className="text-xs text-muted-foreground">
                                    {ko ? "매도 컨텍스트" : "Sell Context"}
                                  </span>
                                  <p className="mt-0.5 text-[13px] text-foreground/90">{parsed.sell_context_summary}</p>
                                </div>
                              )}
                              {(parsed.market_at_buy || parsed.market_at_sell) && (
                                <div className="grid md:grid-cols-2 gap-3 text-xs">
                                  {parsed.market_at_buy && (
                                    <div>
                                      <span className="text-muted-foreground">{ko ? "매수시점 시장" : "Market at Buy"}</span>
                                      <p className="text-[13px] text-foreground/90 mt-0.5">{parsed.market_at_buy}</p>
                                    </div>
                                  )}
                                  {parsed.market_at_sell && (
                                    <div>
                                      <span className="text-muted-foreground">{ko ? "매도시점 시장" : "Market at Sell"}</span>
                                      <p className="text-[13px] text-foreground/90 mt-0.5">{parsed.market_at_sell}</p>
                                    </div>
                                  )}
                                </div>
                              )}
                              {parsed.key_changes && parsed.key_changes.length > 0 && (
                                <div>
                                  <span className="text-xs text-muted-foreground">{ko ? "핵심 변화" : "Key Changes"}</span>
                                  <ul className="mt-1 space-y-1 text-[13px] text-foreground/90">
                                    {parsed.key_changes.map((change, i) => (
                                      <li key={i} className="flex items-start gap-2">
                                        <span className="text-muted-foreground">•</span>
                                        <span>{change}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )
                        })()}

                      {/* Judgment Evaluation — Flat Hairline */}
                      {entry.judgment_evaluation &&
                        (() => {
                          const parsed = tryParseJSON<JudgmentEvaluation>(entry.judgment_evaluation)
                          if (!parsed) {
                            return (
                              <div className="pt-2 border-t border-border/60 max-w-[65ch]">
                                <h4 className="text-xs font-medium text-muted-foreground mb-1">
                                  {t("insights.judgmentEvaluation")}
                                </h4>
                                <p className="text-[13px] text-foreground/90">{entry.judgment_evaluation}</p>
                              </div>
                            )
                          }
                          const qualityClass = (q: string) =>
                            q === "적절" || q === "Good"
                              ? "text-success"
                              : "text-amber-600 dark:text-amber-400"
                          return (
                            <div className="pt-3 border-t border-border/60 space-y-2.5 max-w-[65ch]">
                              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                {t("insights.judgmentEvaluation")}
                              </h4>
                              <div className="grid md:grid-cols-2 gap-3 text-sm">
                                {parsed.buy_quality && (
                                  <div className="border-l-2 border-border pl-3">
                                    <span className={`text-xs font-medium ${qualityClass(parsed.buy_quality)}`}>
                                      {ko ? "매수" : "Buy"}: {parsed.buy_quality}
                                    </span>
                                    {parsed.buy_quality_reason && (
                                      <p className="text-muted-foreground text-xs mt-1">{parsed.buy_quality_reason}</p>
                                    )}
                                  </div>
                                )}
                                {parsed.sell_quality && (
                                  <div className="border-l-2 border-border pl-3">
                                    <span className={`text-xs font-medium ${qualityClass(parsed.sell_quality)}`}>
                                      {ko ? "매도" : "Sell"}: {parsed.sell_quality}
                                    </span>
                                    {parsed.sell_quality_reason && (
                                      <p className="text-muted-foreground text-xs mt-1">{parsed.sell_quality_reason}</p>
                                    )}
                                  </div>
                                )}
                              </div>
                              {[
                                { key: "missed", items: parsed.missed_signals, label: ko ? "놓친 신호" : "Missed Signals" },
                                { key: "over", items: parsed.overreacted_signals, label: ko ? "과잉 반응 신호" : "Overreacted Signals" },
                              ]
                                .filter((g) => g.items && g.items.length > 0)
                                .map((g) => (
                                  <div key={g.key}>
                                    <span className="text-xs text-muted-foreground">{g.label}</span>
                                    <ul className="mt-1 space-y-1 text-xs text-foreground/90">
                                      {g.items!.map((signal, i) => (
                                        <li key={i} className="flex items-start gap-2">
                                          <span className="text-muted-foreground">•</span>
                                          <span>{signal}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                ))}
                            </div>
                          )
                        })()}

                      {/* Lessons */}
                      {entry.lessons && entry.lessons.length > 0 && (
                        <div className="pt-3 border-t border-border/60 space-y-2 max-w-[65ch]">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            {t("insights.lessons")}
                          </h4>
                          <div className="divide-y divide-border/60">
                            {entry.lessons.map((lesson, idx) => {
                              const normalizedLesson =
                                typeof lesson === "string"
                                  ? { condition: "", action: lesson, reason: "", priority: "medium" as const }
                                  : lesson
                              const priority = normalizedLesson.priority || "medium"
                              return (
                                <div key={idx} className="py-2 first:pt-0 space-y-1 text-[13px]">
                                  <Badge
                                    variant="outline"
                                    className={`text-[10px] font-normal ${getPriorityColor(priority)}`}
                                  >
                                    {t(`insights.priority.${priority}`)}
                                  </Badge>
                                  {normalizedLesson.condition && (
                                    <p className="text-foreground/90">
                                      <span className="text-xs text-muted-foreground mr-1.5">
                                        {ko ? "조건" : "Condition"}:
                                      </span>
                                      {normalizedLesson.condition}
                                    </p>
                                  )}
                                  <p className="font-medium text-foreground">
                                    <span className="text-xs text-muted-foreground font-normal mr-1.5">
                                      {ko ? "행동" : "Action"}:
                                    </span>
                                    {normalizedLesson.action}
                                  </p>
                                  {normalizedLesson.reason && (
                                    <p className="text-xs text-muted-foreground">{normalizedLesson.reason}</p>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {entry.pattern_tags && entry.pattern_tags.length > 0 && (
                        <div className="pt-2 flex flex-wrap gap-1.5">
                          {entry.pattern_tags.map((tag, idx) => (
                            <Badge key={idx} variant="outline" className={META_BADGE}>
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          )}
        </section>

        {/* Accumulated Intuitions */}
        <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
          <div className="px-4 py-3 border-b border-border/70 flex items-baseline justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">{t("insights.intuitions")}</h3>
                {marketFilter !== "all" && marketBadge(marketFilter)}
              </div>
              <p className="text-xs text-muted-foreground">{t("insights.intuitionsDescription")}</p>
            </div>
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              {filteredIntuitions.length}
            </span>
          </div>

          {filteredIntuitions.length === 0 ? (
            <p className="px-4 py-5 text-sm text-muted-foreground">{t("insights.noIntuitions")}</p>
          ) : (
            <div className="divide-y divide-border/60">
              {filteredIntuitions.map((intuition) => (
                <div key={intuition.id} className="px-4 py-3.5 hover:bg-muted/40 transition-colors">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {intuition.market && marketBadge(intuition.market)}
                        <Badge variant="outline" className={META_BADGE}>
                          {intuition.category}
                        </Badge>
                        {intuition.subcategory && (
                          <Badge variant="outline" className={META_BADGE}>
                            {intuition.subcategory}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[13px] text-foreground">
                        <span className="text-muted-foreground">{t("insights.condition")}:</span>{" "}
                        {intuition.condition}
                      </p>
                      <p className="text-[13px] font-medium text-foreground">
                        <span className="text-muted-foreground font-normal">{t("insights.insight")}:</span>{" "}
                        {intuition.insight}
                      </p>
                    </div>
                    <div className="space-y-1 sm:w-[160px] shrink-0">
                      <div className="text-[11px] text-muted-foreground">{t("insights.confidence")}</div>
                      {getConfidenceBar(intuition.confidence)}
                      <div className="flex items-center gap-3 text-[11px] text-muted-foreground font-mono tabular-nums">
                        <span>
                          {t("insights.successRate")}: {(intuition.success_rate * 100).toFixed(0)}%
                        </span>
                        <span>
                          {t("insights.supportingTrades")}: {intuition.supporting_trades}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </TooltipProvider>
  )
}
