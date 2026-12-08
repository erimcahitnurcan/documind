import { describe, expect, it } from "vitest";
import { buildFtsQuery, fuseRankings } from "@/lib/retrieval";

describe("buildFtsQuery", () => {
  it("quotes each meaningful word and drops stopwords", () => {
    expect(buildFtsQuery("What are the fishing rules?")).toBe('"fishing"* OR "rules"*');
  });

  it("drops stopwords in German and Turkish too", () => {
    expect(buildFtsQuery("Wie hoch ist die Hundesteuer?")).toBe('"hoch"* OR "hundesteuer"*');
    expect(buildFtsQuery("Köpek vergisi ne kadar?")).toBe('"köpek"* OR "vergisi"*');
  });

  it("uses prefix matching only for words of 4+ characters", () => {
    expect(buildFtsQuery("bus N2 line")).toBe('"bus" OR "n2" OR "line"*');
  });

  it("joins words with AND (space) in 'all' mode", () => {
    expect(buildFtsQuery("fishing rules", "all")).toBe('"fishing"* "rules"*');
  });

  it("neutralises FTS5 syntax in user input", () => {
    // Quotes, operators and wildcards must never reach MATCH as syntax.
    const query = buildFtsQuery('"unbalanced NEAR( * AND OR col:value');
    expect(query).toBe('"unbalanced"* OR "near"* OR "col" OR "value"*');
    expect(query).not.toMatch(/\(|:/);
  });

  it("returns null when nothing searchable is left", () => {
    expect(buildFtsQuery("")).toBeNull();
    expect(buildFtsQuery("what is the?")).toBeNull();
    expect(buildFtsQuery("?! … --")).toBeNull();
  });
});

describe("fuseRankings (Reciprocal Rank Fusion)", () => {
  it("ranks pages that score well in both lists first", () => {
    expect(fuseRankings([[5, 8, 2], [8, 9]])[0]).toBe(8);
  });

  it("keeps every page from every list", () => {
    expect(new Set(fuseRankings([[1, 2], [3]]))).toEqual(new Set([1, 2, 3]));
  });

  it("returns a single list unchanged", () => {
    expect(fuseRankings([[4, 1, 7]])).toEqual([4, 1, 7]);
  });

  it("handles empty lists", () => {
    expect(fuseRankings([[], []])).toEqual([]);
    expect(fuseRankings([[3, 1], []])).toEqual([3, 1]);
  });
});
