import { NextResponse, connection } from "next/server";
import { getEnv } from "@/lib/env";

/**
 * GET /api/health
 * Simple health check. Returns non-secret configuration only.
 */
export async function GET() {
  // Opt out of prerendering: evaluate on every request.
  await connection();

  const env = getEnv();
  return NextResponse.json({
    status: "ok",
    aiProvider: env.AI_PROVIDER,
    claudeKeyConfigured: Boolean(env.ANTHROPIC_API_KEY),
    timestamp: new Date().toISOString(),
  });
}