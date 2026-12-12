"use client"

import { Check, AlertCircle, Minus, ArrowUpRight, Eye, Ban } from "lucide-react"
import { formatCurrency } from "@/lib/currency"
import type { Market } from "@/types/dashboard"
import type { GateChip } from "@/lib/stock-helpers"

interface PriceRangeBarProps {
  current: number | null
  stop: number | null
  target: number | null
  entry?: number | null
  market?: Market
  language?: "ko" | "en"
  size?: "sm" | "md"
}

/**
 * Compact visual Stop -> Current -> Target range gauge.
 * Never renders fake $0.00 values when target or stop are unavailable.
 */
export function PriceRangeBar({
  current,
  stop,
  target,
  entry,
  market = "US",
  language = "en",
  size = "sm",
}: PriceRangeBarProps) {
  if (stop === null && target === null) {
    return <span className="font-mono text-xs text-muted-foreground">—</span>
  }

  const fmt = (v: number) => formatCurrency(v, market, language)
  const downsidePct = current && stop ? ((stop - current) / current) * 100 : null
  const upsidePct = current && target ? ((target - current) / current) * 100 : null

  const hasSpan = stop !== null && target !== null && target > stop && current !== null
  const span = hasSpan ? target - stop : 1
  const currentPos = hasSpan ? Math.min(100, Math.max(0, ((current - stop) / span) * 100)) : 50
  const entryPos =
    hasSpan && entry !== undefined && entry !== null
      ? Math.min(100, Math.max(0, ((entry - stop) / span) * 100))
      : null

  const widthClass = size === "md" ? "w-full" : "w-44 xl:w-48"

  return (
    <div className={`${widthClass} space-y-1`}>
      <div className="flex items-baseline justify-between gap-2 text-[11px] font-mono tabular-nums leading-none">
        <span className="text-destructive">
          {stop !== null ? fmt(stop) : "—"}
          {downsidePct !== null && (
            <span className="ml-1 opacity-80">({downsidePct.toFixed(1)}%)</span>
          )}
        </span>
        <span className="text-success text-right">
          {target !== null ? fmt(target) : "—"}
          {upsidePct !== null && (
            <span className="ml-1 opacity-80">({upsidePct >= 0 ? "+" : ""}{upsidePct.toFixed(1)}%)</span>
          )}
        </span>
      </div>

      {hasSpan && (
        <div
          className={`relative ${size === "md" ? "h-2" : "h-1.5"} w-full rounded-full bg-muted overflow-visible`}
          aria-label={`Stop ${fmt(stop)}, Current ${fmt(current)}, Target ${fmt(target)}`}
        >
          {/* Progress fill from stop toward current */}
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-foreground/25"
            style={{ width: `${currentPos}%` }}
          />
          {/* Optional entry tick */}
          {entryPos !== null && (
            <div
              className="absolute top-1/2 -translate-y-1/2 w-0.5 h-3 bg-muted-foreground/70 rounded-full"
              style={{ left: `${entryPos}%` }}
              title={`Entry: ${fmt(entry!)}`}
            />
          )}
          {/* Current price marker */}
          <div
            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 ${
              size === "md" ? "size-3" : "size-2.5"
            } rounded-full bg-foreground ring-2 ring-background`}
            style={{ left: `${currentPos}%` }}
          />
        </div>
      )}
    </div>
  )
}

interface ScoreMeterProps {
  score: number
  minScore?: number
  compact?: boolean
}

/**
 * Compact score gauge paired with an accessible status icon (not color-only).
 */
export function ScoreMeter({ score, minScore = 10, compact = false }: ScoreMeterProps) {
  const passed = score >= minScore
  const near = !passed && score >= minScore - 1
  const fillPct = Math.min(100, Math.max(0, (score / 10) * 100))
  const thresholdPct = Math.min(100, Math.max(0, (minScore / 10) * 100))

  const barTone = passed
    ? "bg-success"
    : near
      ? "bg-amber-500 dark:bg-amber-400"
      : "bg-muted-foreground/60"

  const textTone = passed
    ? "text-success"
    : near
      ? "text-amber-600 dark:text-amber-400"
      : "text-muted-foreground"

  return (
    <div className="inline-flex items-center gap-2 whitespace-nowrap">
      {!compact && (
        <div className="relative w-12 h-1.5 rounded-full bg-muted overflow-hidden shrink-0" aria-hidden="true">
          <div className={`h-full rounded-full ${barTone}`} style={{ width: `${fillPct}%` }} />
          {minScore < 10 && (
            <div
              className="absolute inset-y-0 w-px bg-foreground/60"
              style={{ left: `${thresholdPct}%` }}
            />
          )}
        </div>
      )}
      <span className={`inline-flex items-center gap-1 font-mono tabular-nums text-xs font-medium ${textTone}`}>
        {passed ? (
          <Check className="size-3 shrink-0" aria-hidden="true" />
        ) : near ? (
          <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
        ) : (
          <Minus className="size-3 shrink-0" aria-hidden="true" />
        )}
        <span>{score}/10</span>
        {minScore < 10 && !compact && (
          <span className="text-[10px] font-normal text-muted-foreground ml-0.5">
            (min {minScore})
          </span>
        )}
      </span>
    </div>
  )
}

export function RiskRewardBadge({ ratio }: { ratio: number | null }) {
  if (ratio === null) {
    return <span className="font-mono tabular-nums text-xs text-muted-foreground">—</span>
  }
  const tone =
    ratio >= 2.5
      ? "text-success font-semibold"
      : ratio >= 1.5
        ? "text-foreground font-medium"
        : "text-destructive font-medium"

  return <span className={`font-mono tabular-nums text-[13px] ${tone}`}>{ratio.toFixed(1)}x</span>
}

export function SlotExposureBar({ used, total = 10 }: { used: number; total?: number }) {
  const filled = Math.min(total, Math.max(0, Math.round(used)))
  return (
    <div className="inline-flex items-center gap-1" aria-hidden="true">
      {Array.from({ length: total }).map((_, idx) => (
        <span
          key={idx}
          className={`h-2.5 w-1.5 rounded-[2px] ${
            idx < filled ? "bg-foreground" : "bg-muted"
          }`}
        />
      ))}
    </div>
  )
}

export function DecisionPill({ decision }: { decision: { label: string; kind: "entry" | "watch" | "blocked" } }) {
  if (decision.kind === "entry") {
    return (
      <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium bg-success/15 text-success">
        <ArrowUpRight className="size-3" aria-hidden="true" />
        {decision.label}
      </span>
    )
  }
  if (decision.kind === "blocked") {
    return (
      <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium bg-muted text-muted-foreground">
        <Ban className="size-2.5" aria-hidden="true" />
        {decision.label}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium bg-amber-500/12 text-amber-600 dark:text-amber-400">
      <Eye className="size-3" aria-hidden="true" />
      {decision.label}
    </span>
  )
}

export function GateChipBadge({ chip }: { chip: GateChip }) {
  const toneClass =
    chip.tone === "danger"
      ? "bg-destructive/10 text-destructive border-destructive/20"
      : chip.tone === "warn"
        ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
        : "bg-muted text-muted-foreground border-border"

  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] leading-none whitespace-nowrap ${toneClass}`}>
      {chip.label}
    </span>
  )
}
