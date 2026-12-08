import { describe, expect, it } from "vitest";
import { answerQuestion } from "@/lib/chat";
import type { ChatMessage } from "@/lib/chat-messages";
import { fakeProvider, insertTestDocument } from "../../test/helpers";

const texts = ["Solar park with 412 households.", "Revenue was 138,000 euros.", "Battery storage in 2027."];
const pages = texts.map((text, i) => ({ pageNumber: i + 1, text }));

function message(id: number, role: "user" | "assistant", content: string): ChatMessage {
  return { id, role, content, citations: [], provider: null, model: null, createdAt: "" };
}

describe("answerQuestion", () => {
  it("keeps only citations of pages that were sent to the model", async () => {
    const id = insertTestDocument(texts);
    const provider = fakeProvider("Revenue was 138,000 euros (p. 2). See also (p. 99) and (pp. 3-4).");

    const answer = await answerQuestion({ documentId: id, pages, question: "Revenue?", previousMessages: [], provider });

    // p. 99 and p. 4 do not exist / were not sent: they must not become links.
    expect(answer.citations).toEqual([2, 3]);
    expect(answer.content).toContain("(p. 99)"); // the text itself is not changed
  });

  it("sends the question with the document and marks it as complete", async () => {
    const id = insertTestDocument(texts);
    const provider = fakeProvider();
    await answerQuestion({ documentId: id, pages, question: "When is storage planned?", previousMessages: [], provider });

    const [request] = provider.requests;
    expect(request.prompt).toContain("[Page 3]\nBattery storage in 2027.");
    expect(request.prompt).toContain("This is the complete document.");
    expect(request.prompt.trimEnd().endsWith("Question: When is storage planned?")).toBe(true);
  });

  it("sends recent history, always starting with a user message", async () => {
    const id = insertTestDocument(texts);
    const provider = fakeProvider();
    const previous = [
      message(1, "user", "q1"),
      message(2, "assistant", "a1"),
      message(3, "user", "q2"),
      message(4, "assistant", "a2"),
      message(5, "user", "q3"),
      message(6, "assistant", "a3"),
      message(7, "user", "q4"), // its answer failed, so no assistant message follows
    ];

    await answerQuestion({ documentId: id, pages, question: "And then?", previousMessages: previous, provider });

    const history = provider.requests[0].history!;
    // The last 6 messages begin with an assistant turn (a1), which is dropped.
    expect(history.map((turn) => turn.content)).toEqual(["q2", "a2", "q3", "a3", "q4"]);
    expect(history[0].role).toBe("user");
  });

  it("drops history rather than the document when space is short", async () => {
    const id = insertTestDocument(texts);
    const provider = fakeProvider("ok", 2_200);
    const longHistory = [message(1, "user", "x".repeat(3_000)), message(2, "assistant", "y".repeat(3_000))];

    await answerQuestion({ documentId: id, pages, question: "Revenue?", previousMessages: longHistory, provider });

    expect(provider.requests[0].history).toEqual([]);
    expect(provider.requests[0].prompt).toContain("Revenue was 138,000 euros.");
  });
});
