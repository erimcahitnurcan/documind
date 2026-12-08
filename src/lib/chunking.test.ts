import { describe, expect, it } from "vitest";
import { chunkPages } from "@/lib/chunking";

const words = (count: number, prefix = "w") =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}`).join(" ");

describe("chunkPages", () => {
  it("keeps a short page as one chunk with its page number", () => {
    expect(chunkPages([{ pageNumber: 4, text: "  Short page.  " }])).toEqual([
      { pageNumber: 4, text: "Short page." },
    ]);
  });

  it("skips empty pages (e.g. scanned images)", () => {
    expect(chunkPages([{ pageNumber: 1, text: "   " }])).toEqual([]);
  });

  it("splits long pages into overlapping chunks of at most 800 characters", () => {
    const text = words(400); // about 2,300 characters
    const chunks = chunkPages([{ pageNumber: 2, text }]);

    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.pageNumber).toBe(2);
      expect(chunk.text.length).toBeLessThanOrEqual(800);
    }
    // Neighbouring chunks share text, so no sentence is lost at a border.
    for (let i = 1; i < chunks.length; i++) {
      const previousTail = chunks[i - 1].text.slice(-40);
      expect(chunks[i].text).toContain(previousTail.split(" ").at(-1));
    }
    // Together the chunks cover the whole page.
    expect(chunks.at(-1)!.text.endsWith("w399")).toBe(true);
  });

  it("cuts at spaces, never inside a word", () => {
    const chunks = chunkPages([{ pageNumber: 1, text: words(400) }]);
    for (const chunk of chunks) {
      expect(chunk.text).toMatch(/^w\d+( w\d+)*$/);
    }
  });

  it("never mixes text from different pages in one chunk", () => {
    const chunks = chunkPages([
      { pageNumber: 1, text: words(200, "a") },
      { pageNumber: 2, text: words(200, "b") },
    ]);
    for (const chunk of chunks) {
      const prefix = chunk.pageNumber === 1 ? "a" : "b";
      expect(chunk.text.split(" ").every((word) => word.startsWith(prefix))).toBe(true);
    }
  });
});
