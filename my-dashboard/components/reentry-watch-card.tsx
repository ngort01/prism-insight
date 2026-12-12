"use client"

import { useEffect, useState } from "react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useLanguage } from "@/components/language-provider"
import type { Market } from "@/types/dashboard"

interface ReentryItem {
  ticker: string
  name: string
  source: "stop_exit" | "skipped"
  since: string
  sessions_left: number
  proximity: "near" | "mid" | "far" | null
}

interface ReentryWatch {
  market: Market
  as_of: string
  generated_at: string
  items: ReentryItem[] | null
}

export type ReentryWatchStatus =
  | { state: "loading"; count: 0 }
  | { state: "unavailable"; count: 0 }
  | { state: "empty"; count: 0 }
  | { state: "active"; count: number; asOf?: string }

// Longer than a normal weekend gap; older than this the list is unknown, not empty
const MAX_AGE_MS = 4 * 24 * 60 * 60 * 1000

export function ReentryWatchCard({
  market,
  hideWhenEmpty = true,
  onStatusChange,
}: {
  market: Market
  hideWhenEmpty?: boolean
  onStatusChange?: (status: ReentryWatchStatus) => void
}) {
  const { language } = useLanguage()
  const ko = language === "ko"
  const [watch, setWatch] = useState<ReentryWatch | null>(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let active = true
    const load = () =>
      fetch(`/reentry_watch_${market.toLowerCase()}.json`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((value: ReentryWatch | null) => {
          if (!active) return
          setWatch(value)
          setLoaded(true)
          const fresh = value?.items && Date.now() - new Date(value.generated_at).getTime() < MAX_AGE_MS
          if (!fresh || !value?.items) {
            onStatusChange?.({ state: "unavailable", count: 0 })
          } else if (value.items.length === 0) {
            onStatusChange?.({ state: "empty", count: 0 })
          } else {
            onStatusChange?.({ state: "active", count: value.items.length, asOf: value.as_of })
          }
        })
    setWatch(null)
    setLoaded(false)
    onStatusChange?.({ state: "loading", count: 0 })
    load()
    const interval = setInterval(load, 5 * 60 * 1000)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [market, onStatusChange])

  if (!loaded) return null

  const fresh = watch?.items && Date.now() - new Date(watch.generated_at).getTime() < MAX_AGE_MS
  const items = fresh ? watch.items! : null

  if ((!items || items.length === 0) && hideWhenEmpty) {
    return null
  }

  const stops = items?.filter((i) => i.source === "stop_exit") ?? []
  const skips = items?.filter((i) => i.source === "skipped") ?? []

  const proximityLabel = {
    near: ko ? "가까움 (≤3%)" : "Near (≤3%)",
    mid: ko ? "보통 (≤10%)" : "Mid (≤10%)",
    far: ko ? "멂" : "Far",
  }

  const table = (rows: ReentryItem[]) => (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent border-border/70">
            <TableHead className="pl-4 text-xs font-normal text-muted-foreground">{ko ? "종목" : "Stock"}</TableHead>
            <TableHead className="hidden sm:table-cell text-right text-xs font-normal text-muted-foreground">{ko ? "감시 시작" : "Since"}</TableHead>
            <TableHead className="text-right text-xs font-normal text-muted-foreground">{ko ? "남은 거래일" : "Sessions"}</TableHead>
            <TableHead className="pr-4 text-right text-xs font-normal text-muted-foreground">{ko ? "기준선까지" : "To trigger"}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((i) => (
            <TableRow key={i.ticker} className="font-mono tabular-nums text-[13px] border-border/60">
              <TableCell className="pl-4 font-sans whitespace-normal">
                <span className="font-mono font-semibold text-foreground">{i.ticker}</span>
                <span className="ml-2 text-xs text-muted-foreground">{i.name}</span>
              </TableCell>
              <TableCell className="hidden sm:table-cell text-right text-muted-foreground">{i.since}</TableCell>
              <TableCell className="text-right text-muted-foreground">{i.sessions_left}</TableCell>
              <TableCell className="pr-4 text-right font-sans">
                <span
                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs ${
                    i.proximity === "near"
                      ? "bg-success/15 text-success font-medium"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {i.proximity ? proximityLabel[i.proximity] : ko ? "확인 불가" : "Unknown"}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )

  return (
    <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-border/70">
        <div className="flex items-baseline gap-2.5">
          <h3 className="text-sm font-semibold text-foreground">{ko ? "재진입 감시" : "Re-entry Watch"}</h3>
          <span className="text-xs text-muted-foreground">
            {ko ? "조건 충족 시 재매수 감시" : "Near ≤3%, Mid ≤10% of trigger line"}
          </span>
        </div>
        <span className="text-xs text-muted-foreground font-mono tabular-nums">
          {items ? `${items.length} · ${watch!.as_of}` : "—"}
        </span>
      </div>
      <div>
        {!items ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">
            {ko ? "최신 감시 목록을 확인할 수 없습니다." : "The latest watch list is unavailable."}
          </p>
        ) : items.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">
            {ko ? "감시 중인 종목이 없습니다." : "No stocks on watch."}
          </p>
        ) : (
          <>
            {stops.length > 0 && (
              <div>
                <p className="px-4 pt-2.5 pb-1 text-xs font-medium text-muted-foreground">
                  {ko ? "손절 후 감시" : "After stop exit"} ({stops.length})
                </p>
                {table(stops)}
              </div>
            )}
            {skips.length > 0 && (
              <details className="border-t border-border/60">
                <summary className="cursor-pointer px-4 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground">
                  {ko ? "매수 보류 후 감시" : "After skipped buy"} ({skips.length})
                </summary>
                {table(skips)}
              </details>
            )}
          </>
        )}
      </div>
    </section>
  )
}
