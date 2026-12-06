import { NextResponse } from "next/server"
import { readFile } from "fs/promises"
import path from "path"

export const dynamic = "force-dynamic"

const ALLOWED_FILES = new Set([
  "us_dashboard_data_en.json",
  "us_dashboard_data.json",
  "dashboard_data_en.json",
  "dashboard_data.json",
  "observability_insights.json",
])

async function readIfExists(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, "utf-8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null
    }
    throw err
  }
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ file: string }> }
) {
  const { file } = await context.params

  if (!ALLOWED_FILES.has(file)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const candidateDirs = [
    process.env.DASHBOARD_DATA_DIR,
    "/data/dashboard",
    path.join(process.cwd(), "public"),
  ].filter((d): d is string => Boolean(d))

  for (const dir of candidateDirs) {
    const content = await readIfExists(path.join(dir, file))
    if (content !== null) {
      return new NextResponse(content, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store, max-age=0",
        },
      })
    }
  }

  return NextResponse.json({ error: "Data file not generated yet" }, { status: 404 })
}
