import crypto from "crypto"
import type { NextRequest } from "next/server"

export const dynamic = "force-dynamic"

const DEFAULT_WORKER_API = "http://prism-worker:8787"
const REQUEST_TIMEOUT_MS = 30_000

const ALLOWED_ROUTES = new Map<string, ReadonlySet<string>>([
  ["health", new Set(["GET"])],
  ["context", new Set(["GET"])],
  ["decisions", new Set(["POST"])],
  ["export", new Set(["POST"])],
  ["watchlist/prune", new Set(["POST"])],
])

function jsonError(error: string, status: number) {
  return Response.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } },
  )
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf-8")
  const bufB = Buffer.from(b, "utf-8")
  if (bufA.length !== bufB.length) {
    // Compare against itself to keep timing uniform before returning false
    crypto.timingSafeEqual(bufA, bufA)
    return false
  }
  return crypto.timingSafeEqual(bufA, bufB)
}

function authorize(request: NextRequest): Response | null {
  const configuredToken = (process.env.PRISM_API_TOKEN ?? "").trim()
  const authMode = (process.env.PRISM_API_AUTH_MODE ?? "bearer").trim().toLowerCase()

  if (!configuredToken) {
    if (authMode === "cloudflare_only") {
      return null
    }
    return jsonError(
      "Agent API is disabled: set PRISM_API_TOKEN (recommended) or PRISM_API_AUTH_MODE=cloudflare_only",
      503,
    )
  }

  const header = request.headers.get("authorization") ?? ""
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  const provided = match?.[1]?.trim() ?? ""
  if (!provided || !constantTimeEquals(provided, configuredToken)) {
    return jsonError("Unauthorized", 401)
  }

  return null
}

async function proxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const path = (await context.params).path.join("/")
  if (!ALLOWED_ROUTES.get(path)?.has(request.method)) {
    return jsonError("Not found", 404)
  }

  const authFailure = authorize(request)
  if (authFailure) {
    return authFailure
  }

  const baseUrl = (process.env.PRISM_WORKER_API_URL ?? DEFAULT_WORKER_API).replace(/\/$/, "")
  const targetUrl = `${baseUrl}/${path}${request.nextUrl.search}`

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const body = request.method === "GET" ? undefined : await request.text()
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body,
      cache: "no-store",
      signal: controller.signal,
    })

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
      },
    })
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "AbortError"
    return jsonError(
      timedOut ? "Worker API timed out" : "Unable to reach prism-worker internal API",
      timedOut ? 504 : 502,
    )
  } finally {
    clearTimeout(timeout)
  }
}

export const GET = proxy
export const POST = proxy
