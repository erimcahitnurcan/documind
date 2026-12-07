"use client";

import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { CITATION_PATTERN, parsePageList } from "@/lib/citations";

type ChatMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  citations: number[];
  provider: string | null;
  model: string | null;
  createdAt: string;
};

const MAX_QUESTION_LENGTH = 2000;

async function readError(response: Response): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error ?? `Request failed (${response.status})`;
}

/**
 * Chat about one document. Answers are model output, so they are rendered
 * as plain text; only page references the server verified become buttons.
 */
export function DocumentChat({
  id,
  onCitationClick,
}: {
  id: string;
  onCitationClick: (page: number) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [question, setQuestion] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/documents/${id}/chat`)
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response));
        const body = (await response.json()) as { messages: ChatMessage[] };
        if (!cancelled) setMessages(body.messages);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });

    return () => {
      cancelled = true;
      // Leaving the page cancels a running question.
      abortRef.current?.abort();
    };
  }, [id]);

  // Keep the newest message in view.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, pendingQuestion]);

  async function ask(event?: FormEvent) {
    event?.preventDefault();
    const text = question.trim();
    if (!text || pendingQuestion) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setPendingQuestion(text);
    setQuestion("");
    setError(null);
    try {
      const response = await fetch(`/api/documents/${id}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(await readError(response));
      const body = (await response.json()) as { messages: ChatMessage[] };
      setMessages((previous) => [...previous, ...body.messages]);
    } catch (e) {
      if (controller.signal.aborted) return;
      setError((e as Error).message);
      setQuestion(text); // give the question back so it can be retried
    } finally {
      if (!controller.signal.aborted) setPendingQuestion(null);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends, Shift+Enter adds a new line.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void ask();
    }
  }

  async function clearChat() {
    if (!confirm("Delete the chat history for this document?")) return;
    setError(null);
    const response = await fetch(`/api/documents/${id}/chat`, { method: "DELETE" });
    if (response.ok) setMessages([]);
    else setError(await readError(response));
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Ask the document</h2>
        {messages.length > 0 && (
          <button
            onClick={clearChat}
            disabled={pendingQuestion !== null}
            className="text-sm text-gray-500 hover:text-red-600 disabled:opacity-40"
          >
            Clear chat
          </button>
        )}
      </div>

      <div className="max-h-[28rem] space-y-3 overflow-y-auto" aria-live="polite">
        {loaded && messages.length === 0 && !pendingQuestion && (
          <p className="text-sm text-gray-500">
            Ask a question about this document. Answers cite their pages; click a page to open it.
          </p>
        )}

        {messages.map((message) =>
          message.role === "user" ? (
            <UserBubble key={message.id} text={message.content} />
          ) : (
            <div key={message.id} className="space-y-1">
              <p className="whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-sm leading-relaxed text-gray-800">
                <CitedText
                  text={message.content}
                  validPages={message.citations}
                  onCitationClick={onCitationClick}
                />
              </p>
              <p className="text-xs text-gray-400">
                {message.provider} ({message.model})
              </p>
            </div>
          ),
        )}

        {pendingQuestion && (
          <>
            <UserBubble text={pendingQuestion} />
            <p className="text-sm text-gray-500">Thinking… with a local model this can take a minute.</p>
          </>
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <form onSubmit={ask} className="flex items-end gap-2">
        <textarea
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={onKeyDown}
          maxLength={MAX_QUESTION_LENGTH}
          rows={2}
          placeholder="Ask a question… (Enter to send, Shift+Enter for a new line)"
          aria-label="Question"
          disabled={!loaded}
          className="min-h-[2.5rem] flex-1 resize-y rounded-md border px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={!loaded || pendingQuestion !== null || !question.trim()}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          Send
        </button>
      </form>
      <p className="text-xs text-gray-400">
        AI answers can contain mistakes; check the cited pages.
      </p>
    </section>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-lg bg-blue-600 px-3 py-2 text-sm text-white">
      {text}
    </p>
  );
}

/**
 * Plain text in which page references like (p. 3) become buttons, but only
 * for pages the server confirmed were part of the model's input.
 */
function CitedText({
  text,
  validPages,
  onCitationClick,
}: {
  text: string;
  validPages: number[];
  onCitationClick: (page: number) => void;
}) {
  const valid = new Set(validPages);
  const parts: ReactNode[] = [];
  let last = 0;

  for (const match of text.matchAll(CITATION_PATTERN)) {
    const pages = parsePageList(match[1]).filter((page) => valid.has(page));
    if (pages.length === 0) continue; // unverified reference: leave as text

    parts.push(text.slice(last, match.index));
    parts.push(
      <span key={match.index} className="whitespace-nowrap">
        (
        {pages.map((page, i) => (
          <Fragment key={page}>
            {i > 0 && ", "}
            <button
              type="button"
              onClick={() => onCitationClick(page)}
              className="text-blue-600 underline decoration-dotted hover:decoration-solid"
              title={`Show page ${page}`}
            >
              p. {page}
            </button>
          </Fragment>
        ))}
        )
      </span>,
    );
    last = match.index + match[0].length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}
