import { Injectable, Logger } from "@nestjs/common";

const OPENAI_CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions";
const DEFAULT_MODEL = "gpt-4o";
/** Upper bound for one completion; the caller falls back to deterministic output on timeout. */
const REQUEST_TIMEOUT_MS = 20_000;

/**
 * Minimal OpenAI chat-completions client for JSON-object responses.
 * Model comes from OPENAI_MODEL (default gpt-4o).
 */
@Injectable()
export class OpenAiChatClient {
  private readonly logger = new Logger(OpenAiChatClient.name);

  isConfigured(): boolean {
    return Boolean(process.env.OPENAI_API_KEY);
  }

  /**
   * Sends the system prompt and a JSON user payload, and returns the parsed
   * JSON object from the reply. Throws on HTTP errors, timeouts, empty or
   * non-JSON content; callers are expected to fall back.
   */
  async completeJson(systemPrompt: string, userPayload: unknown): Promise<unknown> {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error("OPENAI_API_KEY is not configured");
    }
    const model = process.env.OPENAI_MODEL || DEFAULT_MODEL;
    const startedAt = Date.now();

    const response = await fetch(OPENAI_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: JSON.stringify(userPayload) }
        ],
        response_format: { type: "json_object" }
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });

    if (!response.ok) {
      throw new Error(`OpenAI HTTP error: ${response.status}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("OpenAI returned no content");
    }

    this.logger.log(
      JSON.stringify({ event: "ai.openai.completed", model, durationMs: Date.now() - startedAt })
    );
    return JSON.parse(content) as unknown;
  }
}
