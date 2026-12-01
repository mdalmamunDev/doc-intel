import { config } from "@/config";
import { AppError } from "@/utils/errors";
import { EXTRACTION_SYSTEM_PROMPT, buildUserPrompt } from "@/services/llm/promptTemplate";

function extractJsonBlock(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fenced ? fenced[1].trim() : text.trim();
}

/** Calls the Anthropic Messages API directly (no SDK dependency). */
export async function callAnthropicExtraction(documentText: string): Promise<{ raw: unknown; content: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.LLM_TIMEOUT_MS);

  try {
    const res = await fetch(`${config.LLM_API_BASE_URL.replace(/\/v1$/, "")}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": config.LLM_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: config.LLM_MODEL,
        max_tokens: 2048,
        temperature: 0,
        system: EXTRACTION_SYSTEM_PROMPT,
        messages: [{ role: "user", content: buildUserPrompt(documentText) }],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new AppError(`Anthropic API responded ${res.status}: ${body}`, 502, "LLM_API_ERROR");
    }

    const json = (await res.json()) as { content: Array<{ type: string; text?: string }> };
    const text = json.content?.find((b) => b.type === "text")?.text ?? "{}";
    return { raw: json, content: extractJsonBlock(text) };
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      throw new AppError("LLM request timed out", 504, "LLM_TIMEOUT");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
