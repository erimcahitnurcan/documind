import { describe, expect, it } from "vitest";
import { isPdf, sanitizeFileName } from "@/lib/upload";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("isPdf", () => {
  it("accepts files that start with the PDF signature", () => {
    expect(isPdf(bytes("%PDF-1.7\n..."))).toBe(true);
  });

  it("rejects other files, whatever their name or type claims", () => {
    expect(isPdf(bytes("<html><script>alert(1)</script>"))).toBe(false);
    expect(isPdf(bytes(" %PDF-1.7"))).toBe(false); // signature must be at the start
    expect(isPdf(bytes("%PD"))).toBe(false); // too short
    expect(isPdf(new Uint8Array())).toBe(false);
  });
});

describe("sanitizeFileName", () => {
  it("keeps normal names, including non-ASCII characters", () => {
    expect(sanitizeFileName("Jahresbericht 2026 – Übersicht.pdf")).toBe("Jahresbericht 2026 – Übersicht.pdf");
  });

  it("drops directory parts (path traversal attempts)", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFileName("C:\\Windows\\evil.pdf")).toBe("evil.pdf");
  });

  it("removes control characters and caps the length", () => {
    expect(sanitizeFileName("bad\u0000na\u001fme.pdf")).toBe("badname.pdf");
    expect(sanitizeFileName("a".repeat(500))).toHaveLength(200);
  });

  it("falls back to a default for empty names", () => {
    expect(sanitizeFileName("   ")).toBe("document.pdf");
    expect(sanitizeFileName("folder/")).toBe("document.pdf");
  });
});
