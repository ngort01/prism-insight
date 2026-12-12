"use client"

import { useState, useEffect, Suspense } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { DashboardHeader, type DashboardTab } from "@/components/dashboard-header"
import { MetricsCards } from "@/components/metrics-cards"
import { HoldingsTable } from "@/components/holdings-table"
import { PerformanceChart } from "@/components/performance-chart"
import { AIDecisionsPage } from "@/components/ai-decisions-page"
import { TradingHistoryPage } from "@/components/trading-history-page"
import { WatchlistPage } from "@/components/watchlist-page"
import { TradingInsightsPage } from "@/components/trading-insights-page"
import { StanceLeaderboardPage } from "@/components/stance-leaderboard-page"
import { StockInspectorSheet } from "@/components/stock-inspector-sheet"
import { useLanguage } from "@/components/language-provider"
import { useMarket } from "@/components/market-selector"
import type { DashboardData, Holding, Market, ObservabilityInsightsSnapshot } from "@/types/dashboard"

const VALID_TABS: DashboardTab[] = ["dashboard", "ai-decisions", "trading", "watchlist", "insights", "stance"]

// Get live data API path based on market and language
function getDataFilePath(market: Market, language: string): string {
  if (market === "US") {
    return language === "en" ? "/api/data/us_dashboard_data_en.json" : "/api/data/us_dashboard_data.json"
  } else {
    return language === "en" ? "/api/data/dashboard_data_en.json" : "/api/data/dashboard_data.json"
  }
}

function LoadingSpinner() {
  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="text-center">
        <div className="w-10 h-10 border-2 border-foreground/20 border-t-foreground rounded-full animate-spin mx-auto mb-3" />
        <p className="text-xs text-muted-foreground">Loading...</p>
      </div>
    </div>
  )
}

function DashboardContent() {
  const { language, t } = useLanguage()
  const [market, setMarket] = useMarket()
  const searchParams = useSearchParams()
  const router = useRouter()
  const [data, setData] = useState<DashboardData | null>(null)
  const [observability, setObservability] = useState<ObservabilityInsightsSnapshot | null>(null)
  const [selectedStock, setSelectedStock] = useState<Holding | null>(null)
  const [isRealTrading, setIsRealTrading] = useState(false)
  const [dataError, setDataError] = useState<string | null>(null)

  const tabParam = searchParams.get("tab") as DashboardTab | null
  const activeTab: DashboardTab = tabParam && VALID_TABS.includes(tabParam) ? tabParam : "dashboard"

  const handleTabChange = (tab: DashboardTab) => {
    const params = new URLSearchParams(searchParams.toString())
    if (tab === "dashboard") {
      params.delete("tab")
    } else {
      params.set("tab", tab)
    }
    const queryString = params.toString()
    router.push(queryString ? `?${queryString}` : "/", { scroll: false })
  }

  const handleMarketChange = (newMarket: Market) => {
    setMarket(newMarket)
  }

  useEffect(() => {
    const fetchData = async () => {
      try {
        setDataError(null)
        const dataFile = getDataFilePath(market, language)
        const response = await fetch(dataFile, { cache: "no-store" })

        if (!response.ok) {
          if (market === "US" && response.status === 404) {
            setDataError(
              language === "ko"
                ? "미국 시장 데이터가 아직 없습니다. 곧 추가될 예정입니다."
                : "US market data is not available yet. Coming soon."
            )
            setData(null)
            return
          }
          throw new Error(`HTTP ${response.status}`)
        }

        const jsonData = await response.json()
        setData(jsonData)
        try {
          const observabilityResponse = await fetch("/api/data/observability_insights.json", {
            cache: "no-store",
          })
          if (observabilityResponse.ok) {
            setObservability(await observabilityResponse.json())
          } else {
            setObservability(null)
          }
        } catch {
          setObservability(null)
        }
      } catch (error) {
        console.error("[v0] Failed to fetch dashboard data:", error)
        if (market === "US") {
          setDataError(
            language === "ko"
              ? "미국 시장 데이터를 불러올 수 없습니다."
              : "Failed to load US market data."
          )
        }
      }
    }

    fetchData()
    const interval = setInterval(fetchData, 5 * 60 * 1000)

    return () => clearInterval(interval)
  }, [language, market])

  const handleStockClick = (stock: Holding, isReal: boolean) => {
    setSelectedStock(stock)
    setIsRealTrading(isReal)
  }

  const uniqueWatchlistCount = data?.watchlist
    ? new Set(data.watchlist.map((w) => w.ticker)).size
    : 0

  const headerCounts = data
    ? {
        holdings: (data.real_portfolio?.length || 0) + (data.holdings?.length || 0),
        watchlist: uniqueWatchlistCount,
        trades: data.trading_history?.length || 0,
        aiDecisions: data.holding_decisions?.length || 0,
      }
    : undefined

  if (activeTab === "stance") {
    return (
      <div className="min-h-screen w-full max-w-[100vw] overflow-x-hidden bg-background">
        <DashboardHeader
          activeTab={activeTab}
          onTabChange={handleTabChange}
          lastUpdated={data?.generated_at}
          market={market}
          onMarketChange={handleMarketChange}
          counts={headerCounts}
        />
        <main className="container mx-auto w-full min-w-0 max-w-[1600px] px-4 py-5">
          <StanceLeaderboardPage />
        </main>
      </div>
    )
  }

  if (dataError) {
    return (
      <div className="min-h-screen bg-background">
        <DashboardHeader
          activeTab={activeTab}
          onTabChange={handleTabChange}
          market={market}
          onMarketChange={handleMarketChange}
        />
        <div className="flex items-center justify-center min-h-[calc(100vh-200px)]">
          <div className="text-center p-8 rounded-lg border border-border/80 bg-card/40 max-w-md">
            <div className="text-3xl mb-3">{market === "US" ? "🇺🇸" : "🇰🇷"}</div>
            <p className="text-sm text-foreground">{dataError}</p>
            <p className="text-xs text-muted-foreground mt-2">
              {language === "ko"
                ? "다른 시장을 선택하거나 나중에 다시 시도해 주세요."
                : "Please select another market or try again later."}
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="w-10 h-10 border-2 border-foreground/20 border-t-foreground rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-muted-foreground">{t("loading.text")}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      <DashboardHeader
        activeTab={activeTab}
        onTabChange={handleTabChange}
        lastUpdated={data.generated_at}
        market={market}
        onMarketChange={handleMarketChange}
        counts={headerCounts}
      />

      <main className="container mx-auto px-4 py-5 max-w-[1600px]">
        {activeTab === "dashboard" && (
          <div className="space-y-4">
            {/* 1. Compact Hairline-Divided KPI & Status Strip */}
            <MetricsCards
              summary={data.summary}
              realPortfolio={data.real_portfolio || []}
              holdings={data.holdings || []}
              watchlist={data.watchlist || []}
              triggerReliability={data.trading_insights?.trigger_reliability}
              onNavigateToInsights={() => handleTabChange("insights")}
              tradingHistoryCount={data.trading_history?.length || 0}
              tradingHistoryTotalProfit={
                data.prism_performance?.at(-1)?.cumulative_realized_profit ??
                (data.trading_history?.reduce((sum, trade) => sum + trade.profit_rate, 0) || 0)
              }
              tradingHistoryAvgProfit={
                data.trading_history?.length > 0
                  ? data.trading_history.reduce((sum, trade) => sum + trade.profit_rate, 0) /
                    data.trading_history.length
                  : 0
              }
              tradingHistoryAvgDays={
                data.trading_history?.length > 0
                  ? data.trading_history.reduce((sum, trade) => sum + trade.holding_days, 0) /
                    data.trading_history.length
                  : 0
              }
              tradingHistoryWinRate={
                data.trading_history?.length > 0
                  ? (data.trading_history.filter((tr) => tr.profit_rate > 0).length /
                      data.trading_history.length) *
                    100
                  : 0
              }
              tradingHistoryWinCount={
                data.trading_history?.filter((tr) => tr.profit_rate > 0).length || 0
              }
              tradingHistoryLossCount={
                data.trading_history?.filter((tr) => tr.profit_rate <= 0).length || 0
              }
              market={market}
            />

            {/* 2. Real Trading Portfolio (when populated) — above the fold */}
            {data.real_portfolio && data.real_portfolio.length > 0 && (
              <HoldingsTable
                holdings={data.real_portfolio}
                onStockClick={(stock) => handleStockClick(stock, true)}
                title={t("table.realPortfolio")}
                isRealTrading={true}
                market={market}
              />
            )}

            {/* 3. Active Simulator Holdings — immediately above the fold */}
            <HoldingsTable
              holdings={data.holdings}
              onStockClick={(stock) => handleStockClick(stock, false)}
              title={t("table.simulator")}
              isRealTrading={false}
              market={market}
            />

            {/* 4. Cumulative Performance & Benchmark Indices */}
            <PerformanceChart
              data={data.market_condition}
              prismPerformance={data.prism_performance}
              holdings={data.holdings}
              summary={data.summary}
              market={market}
            />
          </div>
        )}

        {activeTab === "ai-decisions" && <AIDecisionsPage data={data} market={market} />}

        {activeTab === "trading" && (
          <TradingHistoryPage
            history={data.trading_history}
            summary={data.summary}
            prismPerformance={data.prism_performance}
            marketCondition={data.market_condition}
            market={market}
          />
        )}

        {activeTab === "watchlist" && <WatchlistPage watchlist={data.watchlist} market={market} />}

        {activeTab === "insights" && data.trading_insights && (
          <TradingInsightsPage
            data={data.trading_insights}
            market={market}
            observability={observability}
          />
        )}
      </main>

      <StockInspectorSheet
        open={selectedStock !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedStock(null)
        }}
        mode="holding"
        stock={selectedStock}
        isRealTrading={isRealTrading}
        market={market}
      />
    </div>
  )
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <DashboardContent />
    </Suspense>
  )
}
