import { config } from "@/config";
import { AppError } from "@/utils/errors";
import { EXTRACTION_SYSTEM_PROMPT, buildUserPrompt } from "@/services/llm/promptTemplate";

/** Works against the OpenAI chat-completions API and anything that mirrors
 * it (Azure OpenAI, local gateways like Ollama/LM Studio/vLLM) — only the
 * base URL needs to change via LLM_API_BASE_URL. */
export async function callOpenAiExtraction(documentText: string): Promise<{ raw: unknown; content: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.LLM_TIMEOUT_MS);

  try {
    const res = await fetch(`${config.LLM_API_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.LLM_API_KEY}`,
      },
      body: JSON.stringify({
        model: config.LLM_MODEL,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
          { role: "user", content: buildUserPrompt(documentText) },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new AppError(`OpenAI-compatible API responded ${res.status}: ${body}`, 502, "LLM_API_ERROR");
    }

    const json = (await res.json()) as { choices: Array<{ message: { content: string } }> };
    const content = json.choices?.[0]?.message?.content ?? "{}";
    return { raw: json, content };
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      throw new AppError("LLM request timed out", 504, "LLM_TIMEOUT");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
