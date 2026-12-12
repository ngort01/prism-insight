"use client"

import { useEffect, useState } from "react"
import { ExternalLink, Github } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { useLanguage } from "@/components/language-provider"
import { StanceRegistrationCard } from "@/components/stance-registration-card"
import { StanceAgentConnectCard } from "@/components/stance-agent-connect-card"
import type { StanceLeaderboard, StanceBoard, StanceEntry } from "@/types/dashboard"

const SPEC_URL = "https://github.com/dragon1086/prism-insight/blob/main/stance/spec/core-spec.md"
const MUTED_BADGE = "text-[10px] font-normal text-muted-foreground"

function pct(v: number | null | undefined, digits = 2) {
  if (v === null || v === undefined) return "—"
  return `${v >= 0 ? "+" : ""}${(v * 100).toFixed(digits)}%`
}

function plainGateFailure(message: string, ko: boolean) {
  const days = message.match(/^운영 (\d+)일 \(필요 (\d+)일\)$/)
  if (days) {
    return ko
      ? `공식 순위까지: ${days[1]}/${days[2]}거래일 기록`
      : `Official rank: ${days[1]}/${days[2]} trading days recorded`
  }
  const trades = message.match(/^청산 거래 (\d+)건 \(필요 (\d+)건\)$/)
  if (trades) {
    return ko
      ? `공식 순위까지: 주요 거래 ${trades[1]}/${trades[2]}건 완료`
      : `Official rank: ${trades[1]}/${trades[2]} qualifying trades closed`
  }
  return message
}

function latestDecision(entry: StanceEntry, ko: boolean) {
  const decision = entry.latest_decision
  if (!decision) return ko ? "아직 판단 기록 없음" : "No decision recorded yet"

  let action: string
  if (decision.kind === "hold") action = ko ? "관망" : "Hold"
  else if (decision.kind === "pause") action = ko ? "기록 일시중지" : "Paused"
  else if (decision.kind === "resume") action = ko ? "기록 재개" : "Resumed"
  else if ((decision.target_weight ?? 0) === 0) action = `${decision.symbol ?? ""} ${ko ? "전량 매도" : "Exit"}`.trim()
  else action = `${decision.symbol ?? ""} ${((decision.target_weight ?? 0) * 100).toFixed(1)}% ${ko ? "목표" : "target"}`.trim()

  if (decision.admit === "pending") action += ko ? " · 가격 확인 중" : " · price pending"
  if (decision.admit === "rejected") action += ko ? " · 미반영" : " · not applied"
  if (decision.admit === "clamped") action += ko ? " · 가능 비중만 반영" : " · capped"

  const time = new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(decision.received_at))
  return `${action} · ${time}`
}

export function StanceLeaderboardPage() {
  const { language } = useLanguage()
  const ko = language === "ko"
  const [data, setData] = useState<StanceLeaderboard | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    fetch("/api/stance/v1/leaderboard", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(response.status)))
      .catch(() =>
        fetch("/stance_leaderboard.json").then((response) =>
          response.ok ? response.json() : Promise.reject(response.status)
        )
      )
      .then(setData)
      .catch(() => setFailed(true))
  }, [])

  const boards: StanceBoard[] = data ? Object.values(data.boards) : []
  const isEmpty = boards.every((b) => b.entries.length === 0)

  return (
    <div className="space-y-4">
      {/* Compact Header & Intro Strip */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-foreground">Stance</h2>
            <Badge variant="outline" className={MUTED_BADGE}>
              {ko ? "베타" : "Beta"}
            </Badge>
          </div>
          <p className="text-sm font-medium text-foreground">
            {ko
              ? "말로만 잘하는 투자 전략, 이제 기록으로 비교하세요."
              : "Stop taking trading claims on faith. Compare the record."}
          </p>
          <p className="text-xs text-muted-foreground max-w-2xl">
            {ko
              ? "Stance는 전략이 등록한 뒤 내리는 판단을 결과가 나오기 전에 기록하고, 수익과 위험을 같은 기준으로 계산합니다."
              : "Stance records each decision after registration, before its outcome, then measures return and risk under the same rules."}
          </p>
        </div>

        <div className="flex flex-col sm:items-end gap-1 shrink-0 text-xs text-muted-foreground">
          <span>
            {ko
              ? "과거 실적 제출 없음 · 소급 입력 없음 · 등록 이후만 공개"
              : "No submitted history · No backfills · Public from registration"}
          </span>
          <a
            href={SPEC_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-foreground/80 hover:text-foreground hover:underline underline-offset-4"
          >
            {ko ? "계산·기록 규칙 보기" : "Technical recording rules"}
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Hairline 3-Step Protocol Ribbon */}
      <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
        <ol className="grid sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border/70">
          {[
            [
              ko ? "1. 등록한 날부터 새 기록" : "1. Fresh record from day one",
              ko ? "과거 실적 업로드·소급 입력 없음" : "No uploaded history and no backfills",
            ],
            [
              ko ? "2. 결과 전에 판단 기록" : "2. Decisions before outcomes",
              ko ? "서버가 판단 시각과 당시 시장가격을 보관" : "Server saves decision time and market price",
            ],
            [
              ko ? "3. 실력과 위험 자동 누적" : "3. Skill and risk accumulate",
              ko ? "수익·하락폭·투자비중을 같은 기준으로 계산" : "Return, drawdown, and exposure on one rulebook",
            ],
          ].map(([title, desc]) => (
            <li key={title} className="px-4 py-3 space-y-1">
              <div className="text-[13px] font-medium text-foreground">{title}</div>
              <div className="text-xs text-muted-foreground leading-relaxed">{desc}</div>
            </li>
          ))}
        </ol>
      </section>

      {/* Leaderboard */}
      {failed && (
        <section className="rounded-lg border border-border/80 bg-card/30 px-4 py-6 text-sm text-muted-foreground">
          {ko
            ? "전략 순위표를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요."
            : "The strategy ranking could not be loaded. Please try again shortly."}
        </section>
      )}

      {!failed && !data && (
        <section className="rounded-lg border border-border/80 bg-card/30 px-4 py-6 text-sm text-muted-foreground">
          {ko ? "불러오는 중..." : "Loading..."}
        </section>
      )}

      {data && isEmpty && <PreparingNotice boards={boards} ko={ko} />}

      {data &&
        !isEmpty &&
        boards.map((board) => <BoardTable key={board.market} board={board} ko={ko} />)}

      {/* Participation */}
      <StanceAgentConnectCard ko={ko} />
      <StanceRegistrationCard ko={ko} />

      {/* Scoring Methodology */}
      {data && (
        <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
          <div className="px-4 py-3 border-b border-border/70 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                {ko ? "왜 종합점수 하나로 줄 세우지 않나요?" : "Why isn't there one overall score?"}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5 max-w-3xl">
                {ko
                  ? "수익률·하락폭·평균 투자 비율을 나란히 표시해, 어떤 위험을 감수하고 얻은 결과인지 함께 확인합니다."
                  : "Return, worst drop, and average exposure sit side by side so every result is read alongside the risk taken."}
              </p>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
              {ko ? "규칙" : "Profile"}: {data.score_profile}
            </span>
          </div>

          <dl className="grid sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:gap-px sm:bg-border/60">
            {[
              [ko ? "누적 수익" : "Total return", ko ? "기록을 시작한 날부터 지금까지 번 비율" : "Gain or loss since the record began"],
              [ko ? "가장 큰 하락" : "Worst drop", ko ? "고점에서 가장 많이 떨어졌던 폭" : "Deepest fall from a previous high"],
              [ko ? "평균 투자 비율" : "Average invested", ko ? "전체 자산 중 실제 투자한 평균 비율" : "Average share of assets actually invested"],
              [ko ? "위험 대비 수익" : "Risk-adjusted return", ko ? "손실로 흔들린 정도에 비해 얼마나 벌었는지" : "Return compared with downside volatility"],
              [ko ? "기록한 비율" : "Record rate", ko ? "정해둔 판단 시점에 빠짐없이 기록한 비율" : "How consistently scheduled decisions were recorded"],
              [ko ? "매매 빈도" : "Trading activity", ko ? "자산을 얼마나 자주 사고팔았는지" : "How frequently the portfolio was bought and sold"],
            ].map(([label, description]) => (
              <div key={label} className="bg-background/60 px-4 py-3">
                <dt className="text-xs font-medium text-foreground">{label}</dt>
                <dd className="mt-0.5 text-xs text-muted-foreground">{description}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  )
}

function PreparingNotice({ boards, ko }: { boards: StanceBoard[]; ko: boolean }) {
  const board = boards[0]
  return (
    <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
      <div className="px-4 py-3 border-b border-border/70 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          {ko ? "첫 전략을 기다리고 있어요" : "Waiting for the first strategy"}
        </h3>
        <Badge variant="outline" className={MUTED_BADGE}>
          {ko ? "현재 0개" : "0 so far"}
        </Badge>
      </div>

      <div className="divide-y divide-border/60">
        <p className="px-4 py-3.5 text-[13px] text-muted-foreground leading-relaxed max-w-3xl">
          {ko
            ? "아직 참가한 전략이 없습니다. 등록하면 즉시 ‘기록 쌓는 중’ 목록에 나타나고, 첫 판단부터 성과가 공개됩니다. 충분한 기간과 거래 기록이 쌓이면 공식 순위에 들어갑니다."
            : "No strategy has joined yet. Registration puts it in the building-record list immediately, and performance appears from the first decision. It enters the official ranking after enough time and trades."}
        </p>

        {board && (
          <dl className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border/60">
            <div className="px-4 py-3">
              <dt className="text-[11px] text-muted-foreground">{ko ? "시장" : "Market"}</dt>
              <dd className="font-mono text-[13px] text-foreground mt-0.5">
                {board.market} ({board.currency})
                {board.support !== "stable" && (
                  <span className="ml-1.5 text-[11px] font-sans text-amber-600 dark:text-amber-400">
                    · {ko ? "시험 운영" : "experimental"}
                  </span>
                )}
              </dd>
            </div>
            <div className="px-4 py-3">
              <dt className="text-[11px] text-muted-foreground">{ko ? "가격 기준" : "Price source"}</dt>
              <dd className="font-mono text-[13px] text-foreground mt-0.5">{board.price_authority}</dd>
            </div>
            <div className="px-4 py-3">
              <dt className="text-[11px] text-muted-foreground">{ko ? "하루 성과 확정" : "Daily cutoff"}</dt>
              <dd className="font-mono text-[13px] text-foreground mt-0.5">{board.mark_at}</dd>
            </div>
            <div className="px-4 py-3">
              <dt className="text-[11px] text-muted-foreground">{ko ? "공식 순위 조건" : "Official rank"}</dt>
              <dd className="font-mono text-[13px] text-foreground mt-0.5">
                {ko
                  ? `${board.min_track_periods}거래일 · 20건`
                  : `${board.min_track_periods}d · 20 closed trades`}
              </dd>
            </div>
          </dl>
        )}
      </div>
    </section>
  )
}

function BoardTable({ board, ko }: { board: StanceBoard; ko: boolean }) {
  const qualified = board.entries.filter((e) => e.qualified)
  const provisional = board.entries.filter((e) => !e.qualified)

  return (
    <section className="rounded-lg border border-border/80 bg-card/30 overflow-hidden">
      <div className="px-4 py-3 border-b border-border/70 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-foreground">{board.market}</h3>
        <Badge variant="outline" className={`${MUTED_BADGE} font-mono`}>
          {board.currency}
        </Badge>
        {board.support !== "stable" && (
          <Badge variant="outline" className="text-[10px] font-normal text-amber-600 dark:text-amber-400 border-amber-500/40">
            {ko ? "시험 운영" : "experimental"}
          </Badge>
        )}
      </div>

      <div className="divide-y divide-border/70">
        <EntryTable entries={qualified} ko={ko} market={board.market} />

        {provisional.length > 0 && (
          <div>
            <div className="px-4 py-3 border-b border-border/60 bg-muted/20">
              <div className="text-xs font-semibold text-foreground">
                {ko ? "기록 쌓는 중" : "Building a record"}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {ko
                  ? "공식 순위에 필요한 기간과 거래 수를 채우기 전입니다. 이 단계에서도 모든 기록과 성과를 그대로 볼 수 있습니다."
                  : "These strategies are still completing the time and trade requirements for official ranking. Their full records remain visible."}
              </p>
            </div>
            <EntryTable entries={provisional} ko={ko} market={board.market} provisional />
          </div>
        )}
      </div>
    </section>
  )
}

function EntryTable({
  entries,
  ko,
  market,
  provisional = false,
}: {
  entries: StanceEntry[]
  ko: boolean
  market: string
  provisional?: boolean
}) {
  if (entries.length === 0) {
    return (
      <div className="text-sm text-muted-foreground py-5 px-4">
        {ko ? "아직 공식 순위에 오른 전략이 없습니다." : "No strategy has reached the official ranking yet."}
      </div>
    )
  }

  const th = "h-9 text-right text-xs font-normal text-muted-foreground px-3 whitespace-nowrap"
  const td = "text-right px-3 py-3 align-top font-mono tabular-nums text-[13px] whitespace-nowrap"

  return (
    <div
      role="region"
      aria-label={`${market} ${provisional ? "Provisional" : "Official"} Leaderboard`}
      tabIndex={0}
      className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
    >
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border/70">
            <th className="h-9 text-left text-xs font-normal text-muted-foreground pl-4 pr-3">
              {ko ? "전략" : "Strategy"}
            </th>
            <th className={th}>{ko ? "누적 수익" : "Total return"}</th>
            <th className={th}>{ko ? "위험 대비 수익" : "Risk-adjusted"}</th>
            <th className={th}>{ko ? "가장 큰 하락" : "Worst drop"}</th>
            <th className={`${th} text-foreground`}>{ko ? "평균 투자 비율" : "Avg invested"}</th>
            <th className={th}>{ko ? "기록한 비율" : "Record rate"}</th>
            <th className={th}>{ko ? "매매 빈도" : "Trading activity"}</th>
            <th className={`${th} pr-4`}>{ko ? "완료 거래" : "Closed trades"}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {entries.map((e) => (
            <tr key={e.strategy} className="hover:bg-muted/40 transition-colors">
              <td className="py-3 pl-4 pr-3 align-top min-w-56">
                <div className="font-medium text-foreground">{e.display_name}</div>
                <div className="text-xs text-muted-foreground">
                  <span className="font-mono">{e.handle}</span>
                  {e.owner_name && <span> · {e.owner_name}</span>}
                </div>
                {e.tagline && (
                  <div className="mt-1 max-w-sm text-xs text-muted-foreground">{e.tagline}</div>
                )}
                <div className="mt-1.5 text-[11px] text-muted-foreground">
                  {ko ? "최근 판단" : "Latest"}:{" "}
                  <span className="text-foreground font-mono">{latestDecision(e, ko)}</span>
                </div>
                {(e.description || e.website_url || e.source_url) && (
                  <details className="mt-1.5 max-w-sm text-xs">
                    <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                      {ko ? "전략 소개" : "Strategy profile"}
                    </summary>
                    <div className="mt-2 space-y-2 border-l-2 border-border pl-3 text-muted-foreground">
                      {e.description && (
                        <p className="whitespace-pre-wrap leading-relaxed">{e.description}</p>
                      )}
                      <div className="flex flex-wrap gap-3">
                        {e.website_url && (
                          <a
                            href={e.website_url}
                            target="_blank"
                            rel="nofollow ugc noopener noreferrer"
                            className="inline-flex items-center gap-1 text-foreground hover:underline"
                          >
                            {ko ? "대표 링크" : "Website"}
                            <ExternalLink className="size-3" aria-hidden="true" />
                          </a>
                        )}
                        {e.source_url && (
                          <a
                            href={e.source_url}
                            target="_blank"
                            rel="nofollow ugc noopener noreferrer"
                            className="inline-flex items-center gap-1 text-foreground hover:underline"
                          >
                            {ko ? "소스" : "Source"}
                            <Github className="size-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                      <p className="text-[10px] opacity-70">
                        {ko ? "참여자가 직접 작성한 공개 정보" : "Public information supplied by the participant"}
                      </p>
                    </div>
                  </details>
                )}
                {provisional && e.gate_failures.length > 0 && (
                  <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                    {e.gate_failures.map((failure) => plainGateFailure(failure, ko)).join(" · ")}
                  </div>
                )}
              </td>
              <td className={`${td} font-semibold ${e.metrics.cumulative_return >= 0 ? "text-success" : "text-destructive"}`}>
                {pct(e.metrics.cumulative_return)}
              </td>
              <td className={td}>{e.metrics.sortino.toFixed(2)}</td>
              <td className={`${td} text-muted-foreground`}>
                {(e.metrics.max_drawdown * 100).toFixed(1)}%
              </td>
              <td className={`${td} font-medium text-foreground`}>
                {(e.metrics.avg_exposure * 100).toFixed(0)}%
              </td>
              <td className={`${td} text-muted-foreground`}>
                {(e.metrics.coverage * 100).toFixed(0)}%
              </td>
              <td className={`${td} text-muted-foreground`}>
                {e.metrics.turnover.toFixed(1)}
              </td>
              <td className={`${td} pr-4 text-muted-foreground`}>{e.metrics.closed_trades}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
