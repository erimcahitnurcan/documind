/** An earlier message of a conversation. */
export type ChatTurn = { role: "user" | "assistant"; content: string };

/** One text-generation request, independent of the AI provider. */
export type GenerateRequest = {
  /** Trusted instructions written by us (never user or document content). */
  system: string;
  /**
   * Earlier messages of the conversation, oldest first, starting with a
   * user message and alternating roles. Sent before `prompt`.
   */
  history?: ChatTurn[];
  /** The task, including untrusted document text. */
  prompt: string;
  /** Upper bound for the length of the visible answer. */
  maxOutputTokens: number;
  /** Cancels the request, e.g. when the client disconnects. */
  signal?: AbortSignal;
  /**
   * Called with each piece of the answer as it is generated. The pieces join
   * to the returned text (before trimming). If generate() throws afterwards,
   * the pieces already sent must be discarded.
   */
  onText?: (delta: string) => void;
};

export interface AIProvider {
  readonly name: "claude" | "ollama";
  readonly model: string;
  /**
   * How many characters of system + history + prompt fit into one request (with room
   * left for the answer). Longer input must be split by the caller.
   */
  readonly maxPromptChars: number;
  /** Returns the model's answer as plain text. Throws AIProviderError. */
  generate(request: GenerateRequest): Promise<string>;
}

/**
 * Error with a message that is safe to show to the user. Details from the
 * provider (which may include request data) go to `cause` for server logs.
 */
export class AIProviderError extends Error {
  constructor(
    message: string,
    /** Suggested HTTP status for API routes. */
    readonly status: 502 | 503 | 504 = 502,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "AIProviderError";
  }
}
