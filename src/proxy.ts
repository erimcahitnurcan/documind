import { NextResponse, type NextRequest } from "next/server";
import { checkRequest, parseAllowedHosts } from "@/lib/request-guard";

// Read once per server start. Not part of env.ts on purpose: a mistake in
// other settings must not turn every request into an error here.
const extraHosts = parseAllowedHosts(process.env.ALLOWED_HOSTS);

/** Rejects DNS-rebinding and cross-site requests before any route runs. */
export function proxy(request: NextRequest) {
  const result = checkRequest(
    {
      method: request.method,
      host: request.headers.get("host"),
      origin: request.headers.get("origin"),
      secFetchSite: request.headers.get("sec-fetch-site"),
    },
    extraHosts,
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }
  return NextResponse.next();
}

export const config = {
  // Everything except build assets, which contain no user data.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
