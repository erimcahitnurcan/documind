import { describe, expect, it } from "vitest";
import { checkRequest, hostnameOf, parseAllowedHosts, type GuardInput } from "@/lib/request-guard";

const request = (overrides: Partial<GuardInput>): GuardInput => ({
  method: "GET",
  host: "localhost:3000",
  origin: null,
  secFetchSite: null,
  ...overrides,
});

describe("hostnameOf", () => {
  it.each([
    ["localhost:3000", "localhost"],
    ["127.0.0.1", "127.0.0.1"],
    ["[::1]:3000", "[::1]"],
    ["DocuMind.LAN:8080", "documind.lan"],
  ])("%s -> %s", (host, expected) => expect(hostnameOf(host)).toBe(expected));
});

describe("checkRequest: Host (DNS rebinding)", () => {
  it.each(["localhost:3000", "127.0.0.1:3000", "[::1]:3000", "app.localhost:3000"])("accepts %s", (host) => {
    expect(checkRequest(request({ host })).ok).toBe(true);
  });

  it("rejects a foreign host, e.g. a rebound attacker domain", () => {
    expect(checkRequest(request({ host: "evil.example:3000" }))).toMatchObject({ ok: false, status: 421 });
  });

  it("rejects look-alikes of localhost", () => {
    for (const host of ["localhost.evil.example", "127.0.0.1.nip.io", "evillocalhost"]) {
      expect(checkRequest(request({ host })).ok, host).toBe(false);
    }
  });

  it("rejects a missing Host header", () => {
    expect(checkRequest(request({ host: null }))).toMatchObject({ ok: false, status: 400 });
  });

  it("accepts hosts from ALLOWED_HOSTS", () => {
    const extra = parseAllowedHosts(" documind.lan , NAS.local:8080 ,");
    expect([...extra]).toEqual(["documind.lan", "nas.local"]);
    expect(checkRequest(request({ host: "documind.lan:3000" }), extra).ok).toBe(true);
    expect(checkRequest(request({ host: "other.lan" }), extra).ok).toBe(false);
  });
});

describe("checkRequest: cross-site requests (CSRF)", () => {
  it("accepts same-origin POST and DELETE from the app", () => {
    for (const method of ["POST", "DELETE"]) {
      const result = checkRequest(
        request({ method, origin: "http://localhost:3000", secFetchSite: "same-origin" }),
      );
      expect(result.ok, method).toBe(true);
    }
  });

  it("rejects a form post from another site", () => {
    const result = checkRequest(
      request({ method: "POST", origin: "https://evil.example", secFetchSite: "cross-site" }),
    );
    expect(result).toMatchObject({ ok: false, status: 403 });
  });

  it("rejects another port on the same machine (a different origin)", () => {
    expect(checkRequest(request({ method: "POST", origin: "http://localhost:8080" })).ok).toBe(false);
  });

  it('rejects Origin "null" (sandboxed frames, local files)', () => {
    expect(checkRequest(request({ method: "POST", origin: "null" })).ok).toBe(false);
  });

  it("rejects cross-site requests that come without Origin", () => {
    expect(checkRequest(request({ method: "DELETE", secFetchSite: "cross-site" })).ok).toBe(false);
    expect(checkRequest(request({ method: "POST", secFetchSite: "same-site" })).ok).toBe(false);
  });

  it("accepts non-browser clients (no Origin, no Sec-Fetch-Site)", () => {
    expect(checkRequest(request({ method: "POST" })).ok).toBe(true);
  });

  it("does not apply the origin check to reads", () => {
    const result = checkRequest(request({ method: "GET", origin: "https://evil.example", secFetchSite: "cross-site" }));
    expect(result.ok).toBe(true);
  });
});
