// Checks run by src/proxy.ts on every request, before any route.
//
// DocuMind has no login: it is a single-user app meant to run on your own
// machine. Two browser attacks still reach such an app:
//
// - DNS rebinding: a website switches its domain to 127.0.0.1, then reads the
//   API as if it were same-origin. The request still carries the attacker's
//   domain in the Host header, so only known hosts are accepted.
// - Cross-site requests (CSRF): another site submits a form to the API. The
//   browser marks those with Origin / Sec-Fetch-Site, so state-changing
//   requests from another site are rejected.

/** Hosts that always reach the app: the local machine. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Methods that only read; everything else changes state. */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export type GuardInput = {
  method: string;
  /** The Host header (may include a port). */
  host: string | null;
  /** The Origin header, if the browser sent one. */
  origin: string | null;
  /** The Sec-Fetch-Site header, if the browser sent one. */
  secFetchSite: string | null;
};

export type GuardResult = { ok: true } | { ok: false; status: number; message: string };

/** Hostname without port, lowercase. IPv6 stays in brackets: "[::1]". */
export function hostnameOf(host: string): string {
  const value = host.trim().toLowerCase();
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    return end === -1 ? value : value.slice(0, end + 1);
  }
  const colon = value.indexOf(":");
  return colon === -1 ? value : value.slice(0, colon);
}

/** Parses ALLOWED_HOSTS: comma-separated hostnames, e.g. "documind.lan,nas.local". */
export function parseAllowedHosts(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((entry) => hostnameOf(entry))
      .filter(Boolean),
  );
}

export function checkRequest(input: GuardInput, extraHosts: Set<string> = new Set()): GuardResult {
  if (!input.host) return { ok: false, status: 400, message: "Missing Host header" };

  const hostname = hostnameOf(input.host);
  if (!LOCAL_HOSTS.has(hostname) && !hostname.endsWith(".localhost") && !extraHosts.has(hostname)) {
    return {
      ok: false,
      status: 421,
      message: "Unknown host. To serve DocuMind under another name, add it to ALLOWED_HOSTS.",
    };
  }

  if (SAFE_METHODS.has(input.method.toUpperCase())) return { ok: true };

  // A browser sends Origin on cross-site POST/DELETE. It must be this app.
  if (input.origin !== null) {
    let originHost: string;
    try {
      originHost = new URL(input.origin).host.toLowerCase();
    } catch {
      // Includes "null" (sandboxed frames, file:// pages).
      return { ok: false, status: 403, message: "Cross-site request rejected" };
    }
    if (originHost !== input.host.trim().toLowerCase()) {
      return { ok: false, status: 403, message: "Cross-site request rejected" };
    }
  }

  // Fallback for browsers that omit Origin: Sec-Fetch-Site says where the
  // request came from. Non-browser clients (curl, scripts) send neither.
  if (input.secFetchSite === "cross-site" || input.secFetchSite === "same-site") {
    return { ok: false, status: 403, message: "Cross-site request rejected" };
  }

  return { ok: true };
}
