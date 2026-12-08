import { describe, expect, it } from "vitest";
import { extractCitations, parsePageList } from "@/lib/citations";

describe("parsePageList", () => {
  it("reads single pages, lists and ranges", () => {
    expect(parsePageList("3")).toEqual([3]);
    expect(parsePageList("3, 5")).toEqual([3, 5]);
    expect(parsePageList("3-5")).toEqual([3, 4, 5]);
    expect(parsePageList("7, 2–3")).toEqual([2, 3, 7]); // en dash, unsorted
  });

  it("ignores reversed and oversized ranges", () => {
    expect(parsePageList("5-3")).toEqual([]);
    // A model could write (pp. 1-100000); that must not create 100000 links.
    expect(parsePageList("1-100000")).toEqual([]);
  });
});

describe("extractCitations", () => {
  it("finds every page reference in an answer", () => {
    const answer = "Revenue was 138,000 euros (p. 2). Storage is planned (pp. 3-4) and voted on (p. 3, 6).";
    expect(extractCitations(answer)).toEqual([2, 3, 4, 6]);
  });

  it("accepts different spacing and capitalisation", () => {
    expect(extractCitations("(P.12) and ( pp. 1 - 2 )")).toEqual([1, 2, 12]);
  });

  it("does not treat other numbers or parentheses as citations", () => {
    expect(extractCitations("In 2027 (see the plan) about 412 households (approx. 3)")).toEqual([]);
  });
});
