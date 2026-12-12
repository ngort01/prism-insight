"use client"

import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { HelpCircle } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import type { TriggerReliabilityData, Market } from "@/types/dashboard"

interface TriggerReliabilityCardProps {
  data: TriggerReliabilityData
  market?: Market
}

const GRADE_CLASS: Record<"A" | "B" | "C" | "D", string> = {
  A: "border-success/40 text-success bg-success/10",
  B: "border-foreground/30 text-foreground",
  C: "border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10",
  D: "text-muted-foreground",
}

export function TriggerReliabilityCard({ data }: TriggerReliabilityCardProps) {
  const { t, language } = useLanguage()
  const ko = language === "ko"

  const formatPercent = (value: number | null) => {
    if (value === null || value === undefined) return "—"
    return `${(value * 100).toFixed(0)}%`
  }

  const bestGrade = data.trigger_reliability?.find(
    (item) => item.trigger_type === data.best_trigger
  )?.grade

  const header = (
    <div className="px-4 py-3 border-b border-border/70 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{t("insights.triggerReliability.title")}</h3>
        <p className="text-xs text-muted-foreground">{t("insights.triggerReliability.description")}</p>
      </div>
      {data.best_trigger && (
        <span className="text-xs text-muted-foreground shrink-0">
          {t("insights.triggerReliability.bestTrigger")}:{" "}
          <span className="text-foreground font-medium">{data.best_trigger}</span>{" "}
          <span className="font-mono">({bestGrade || "?"})</span>
        </span>
      )}
    </div>
  )

  if (!data.trigger_reliability || data.trigger_reliability.length === 0) {
    return (
      <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
        {header}
        <p className="px-4 py-5 text-sm text-muted-foreground">
          {t("insights.triggerReliability.noData")}
        </p>
      </section>
    )
  }

  const th = "h-9 px-3 text-xs font-normal text-muted-foreground whitespace-nowrap"
  const help = (text: string) => (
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

  return (
    <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
      {header}
      <TooltipProvider>
        <div
          role="region"
          aria-label={t("insights.triggerReliability.title")}
          tabIndex={0}
          className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
        >
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border/70">
                <th className={`${th} pl-4 text-left`}>{t("insights.triggerReliability.grade")}</th>
                <th className={`${th} text-left`}>{ko ? "트리거" : "Trigger"}</th>
                <th className={`${th} text-right`}>
                  <div className="flex items-center justify-end gap-1">
                    {t("insights.triggerReliability.analysisAccuracy")}
                    {help(ko
                      ? "분석 후 관망한 종목의 30일 추적 성과. 완료/전체, 승률"
                      : "30-day tracking of watched stocks. Completed/Total, Win rate")}
                  </div>
                </th>
                <th className={`${th} text-right`}>
                  <div className="flex items-center justify-end gap-1">
                    {t("insights.triggerReliability.actualTrading")}
                    {help(ko
                      ? "실제 매매 건수, 승률, Profit Factor"
                      : "Actual trades count, win rate, profit factor")}
                  </div>
                </th>
                <th className={`${th} text-right`}>{t("insights.triggerReliability.principles")}</th>
                <th className={`${th} pr-4 text-left`}>{t("insights.triggerReliability.recommendation")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {data.trigger_reliability.map((item, idx) => (
                <tr key={idx} className="hover:bg-muted/40 transition-colors align-top">
                  <td className="pl-4 pr-2 py-2.5">
                    <Badge
                      variant="outline"
                      className={`font-mono text-[11px] font-medium ${GRADE_CLASS[item.grade] ?? "text-muted-foreground"}`}
                    >
                      {item.grade}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5 text-[13px] font-medium text-foreground min-w-[160px]">
                    {item.trigger_type}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[13px]">
                    <div
                      className={
                        item.analysis_accuracy.win_rate_30d !== null &&
                        item.analysis_accuracy.win_rate_30d >= 0.5
                          ? "text-success"
                          : "text-muted-foreground"
                      }
                    >
                      {t("insights.triggerReliability.winRate")} {formatPercent(item.analysis_accuracy.win_rate_30d)}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {item.analysis_accuracy.completed}/{item.analysis_accuracy.total_tracked}{" "}
                      {t("insights.triggerReliability.completed")}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[13px]">
                    <div className="text-foreground">
                      {item.actual_trading.count} {t("insights.triggerReliability.trades")}
                    </div>
                    <div className="flex items-center justify-end gap-2 text-[11px]">
                      <span
                        className={
                          item.actual_trading.win_rate !== null && item.actual_trading.win_rate >= 0.5
                            ? "text-success"
                            : "text-muted-foreground"
                        }
                      >
                        {t("insights.triggerReliability.winRate")} {formatPercent(item.actual_trading.win_rate)}
                      </span>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span
                            className={`cursor-help ${
                              item.actual_trading.profit_factor === null
                                ? "text-muted-foreground"
                                : item.actual_trading.profit_factor >= 1
                                  ? "text-success"
                                  : "text-destructive"
                            }`}
                          >
                            PF {item.actual_trading.profit_factor !== null ? item.actual_trading.profit_factor.toFixed(2) : "—"}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p className="text-xs">
                            Profit Factor: {ko ? "총수익÷총손실" : "Total Profit ÷ Total Loss"}
                          </p>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="font-mono tabular-nums text-[13px] underline decoration-dotted decoration-muted-foreground/50 underline-offset-4"
                        >
                          {item.related_principles.length}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-sm">
                        {item.related_principles.length === 0 ? (
                          <p className="text-xs">{ko ? "관련 원칙 없음" : "No related principles"}</p>
                        ) : (
                          <div className="space-y-2 max-h-64 overflow-y-auto">
                            {item.related_principles.map((principle, i) => (
                              <div key={i} className="text-xs border-b border-border/60 pb-2 last:border-b-0">
                                <p className="font-medium">{principle.action}</p>
                                <p className="text-muted-foreground mt-1">
                                  {ko ? "신뢰도" : "Confidence"}: {(principle.confidence * 100).toFixed(0)}% (
                                  {principle.supporting_trades} {ko ? "거래" : "trades"})
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </TooltipContent>
                    </Tooltip>
                  </td>
                  <td className="pl-3 pr-4 py-2.5 min-w-[220px]">
                    <p className="text-xs text-muted-foreground line-clamp-2">{item.recommendation}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </TooltipProvider>
    </section>
  )
}
