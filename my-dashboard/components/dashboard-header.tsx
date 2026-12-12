"use client"

import { Moon, Sun, Github } from "lucide-react"
import { useTheme } from "next-themes"
import { useLanguage } from "@/components/language-provider"
import { DEFAULT_MARKET, ENABLED_MARKETS } from "@/components/market-selector"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import type { Market } from "@/types/dashboard"

export type DashboardTab = "dashboard" | "ai-decisions" | "trading" | "watchlist" | "insights" | "stance"

interface DashboardHeaderProps {
  activeTab: DashboardTab
  onTabChange: (tab: DashboardTab) => void
  lastUpdated?: string
  market?: Market
  onMarketChange?: (market: Market) => void
  counts?: {
    holdings?: number
    watchlist?: number
    trades?: number
    aiDecisions?: number
  }
}

export function DashboardHeader({
  activeTab,
  onTabChange,
  lastUpdated,
  market = DEFAULT_MARKET,
  onMarketChange,
  counts,
}: DashboardHeaderProps) {
  const { theme, setTheme } = useTheme()
  const { t } = useLanguage()

  const formatLastUpdated = () => {
    if (!lastUpdated) return t("header.realtimeUpdate")

    try {
      const date = new Date(lastUpdated)
      if (isNaN(date.getTime())) return t("header.realtimeUpdate")
      return date.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    } catch {
      return t("header.realtimeUpdate")
    }
  }

  const tabs: { id: DashboardTab; label: string; count?: number }[] = [
    { id: "dashboard", label: t("header.dashboard"), count: counts?.holdings },
    { id: "watchlist", label: t("header.watchlist"), count: counts?.watchlist },
    { id: "ai-decisions", label: t("header.aiDecisions"), count: counts?.aiDecisions },
    { id: "trading", label: t("header.trading"), count: counts?.trades },
    { id: "insights", label: t("header.insights") },
    { id: "stance", label: "Stance" },
  ]

  const markets = ENABLED_MARKETS
  const showMarketSelector = Boolean(onMarketChange && markets.length > 1)

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/80 bg-background/90 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
      <div className="container mx-auto px-4 max-w-[1600px]">
        <div className="flex h-12 items-center gap-4">
          {/* Logo */}
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/prism-logo.png" alt="" className="h-5 sm:h-6 w-auto shrink-0" />
            <div className="flex items-baseline gap-2.5 min-w-0">
              <h1 className="text-sm font-semibold tracking-tight whitespace-nowrap text-foreground">
                PRISM-INSIGHT
              </h1>
              <span className="hidden md:inline text-[11px] text-muted-foreground font-mono tabular-nums truncate">
                {t("header.updated")} {formatLastUpdated()}
              </span>
            </div>
          </div>

          {/* Market Selector */}
          {showMarketSelector && (
            <div className="hidden sm:flex items-center rounded-md border border-border p-0.5 gap-0.5">
              {markets.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onMarketChange!(m.id)}
                  aria-pressed={market === m.id}
                  className={`px-2.5 py-0.5 rounded text-xs transition-colors ${
                    market === m.id
                      ? "bg-secondary text-foreground font-medium"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {/* Utility Buttons */}
          <div className="ml-auto flex items-center gap-1">
            <span className="md:hidden text-[11px] text-muted-foreground font-mono tabular-nums mr-1">
              {formatLastUpdated()}
            </span>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" asChild className="h-7 w-7 text-muted-foreground hover:text-foreground">
                    <a
                      href="https://github.com/dragon1086/prism-insight"
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="GitHub Repository"
                    >
                      <Github className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs">{t("header.tooltip.github")}</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
              aria-label={t("header.tooltip.theme")}
            >
              <Sun className="h-3.5 w-3.5 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon className="absolute h-3.5 w-3.5 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
              <span className="sr-only">{t("header.tooltip.theme")}</span>
            </Button>
          </div>
        </div>

        {/* Mobile Market Selector */}
        {showMarketSelector && (
          <div className="sm:hidden flex items-center gap-2 pb-2">
            <div className="flex flex-1 rounded-md border border-border p-0.5 gap-0.5">
              {markets.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onMarketChange!(m.id)}
                  aria-pressed={market === m.id}
                  className={`flex-1 px-2.5 py-1 rounded text-xs transition-colors ${
                    market === m.id ? "bg-secondary text-foreground font-medium" : "text-muted-foreground"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Navigation Tabs */}
        <nav className="-mb-px flex items-center gap-1 overflow-x-auto [scrollbar-width:none]" aria-label="Tabs">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                aria-current={isActive ? "page" : undefined}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-[13px] border-b-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring ${
                  isActive
                    ? "border-foreground text-foreground font-medium"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && tab.count > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[11px] rounded px-1 py-0.5 leading-none ${
                      isActive ? "bg-secondary text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            )
          })}
        </nav>
      </div>
    </header>
  )
}
