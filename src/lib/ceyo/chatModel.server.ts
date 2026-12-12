import { CEREBRAS_MODELS } from "@/lib/keys/cerebrasKey";
import { z } from "zod";
import { requestCerebrasChatCompletion } from "./cerebrasCompletion.server";
import type { ProviderInfo } from "./agentLoop.server";

export const CHAT_MODEL = CEREBRAS_MODELS.text;
const functionCall = z.object({
  id: z.string(),
  type: z.literal("function"),
  function: z.object({ name: z.string(), arguments: z.string() }),
  // Gemini 3 tool calls carry a thought signature here that must be echoed
  // back on the next turn or the provider rejects the tool result.
  extra_content: z.record(z.string(), z.unknown()).optional(),
});
const message = z.discriminatedUnion("role", [
  z.object({ role: z.literal("system"), content: z.string() }),
  // No part cap: a user attaching many photos must not fail zod parsing and
  // kill the reply before any provider is tried.
  z.object({ role: z.literal("user"), content: z.union([z.string(), z.array(z.record(z.string(), z.unknown()))]) }),
  z.object({
    role: z.literal("assistant"),
    content: z.union([z.string(), z.array(z.record(z.string(), z.unknown()))]).nullable().optional(),
    tool_calls: z.array(functionCall).optional(),
  }),
  z.object({ role: z.literal("tool"), content: z.string(), tool_call_id: z.string(), name: z.string().optional() }),
]);
const tool = z.object({
  type: z.literal("function"),
  function: z.object({
    name: z.string(),
    description: z.string().optional(),
    parameters: z.record(z.unknown()).optional(),
  }),
});

/** Adapt the Cerebras OpenAI-compatible SSE to the existing agent-loop transcript. */
export async function chatModelResponse(
  messages: unknown[],
  tools: unknown[],
  signal: AbortSignal,
  coarenaModels?: string[],
  fallbackOnly = false,
  toolChoice?: { type: "function"; function: { name: string } },
  onProvider?: (info: ProviderInfo) => void,
): Promise<Response> {
  // Never let one odd stored message kill the whole reply: drop/coerce
  // anything the strict schema rejects instead of throwing before any
  // provider is tried.
  const safeMessages = (Array.isArray(messages) ? messages : []).flatMap((m: any) => {
    if (!m || typeof m !== "object") return [];
    let role = ["system", "user", "assistant", "tool"].includes(m.role) ? m.role : "user";
    const content = typeof m.content === "string" || Array.isArray(m.content) || m.content == null ? m.content : String(m.content);
    // A stored tool result without its call id (or a tool call without a
    // function name) used to throw in zod and kill every reply in that chat.
    if (role === "tool" && !m.tool_call_id) role = "user";
    const tool_calls = role === "assistant" && Array.isArray(m.tool_calls)
      ? m.tool_calls
          .filter((c: any) => typeof c?.function?.name === "string" && c.function.name)
          .map((c: any, i: number) => ({
            id: typeof c.id === "string" && c.id ? c.id : `call_${i}`,
            type: "function" as const,
            function: {
              name: c.function.name,
              arguments: typeof c.function.arguments === "string" ? c.function.arguments : JSON.stringify(c.function.arguments ?? {}),
            },
            ...(c.extra_content && typeof c.extra_content === "object" ? { extra_content: c.extra_content } : {}),
          }))
      : undefined;
    return [{ ...m, role, ...(tool_calls ? { tool_calls: tool_calls.length ? tool_calls : undefined } : {}), content: role === "system" || role === "tool" ? (typeof content === "string" ? content : "") : content }];
  });
  const parsedMessages = z
    .array(message)
    .parse(safeMessages)
    .map((m) => {
      if (m.role === "tool")
        return {
          role: "tool" as const,
          content: m.content ?? "",
          tool_call_id: m.tool_call_id ?? "",
          ...(m.name ? { name: m.name } : {}),
        };
      if (m.role === "assistant")
        return {
          role: "assistant" as const,
          content: m.content ?? null,
          tool_calls: m.tool_calls?.map((c) => ({
            id: c.id ?? "",
            type: "function" as const,
            function: { name: c.function?.name ?? "", arguments: c.function?.arguments ?? "{}" },
            ...(c.extra_content ? { extra_content: c.extra_content } : {}),
          })),
        };
      if (m.role === "user") return { role: "user" as const, content: m.content ?? "" };
      return { role: "system" as const, content: m.content ?? "" };
    });
  const parsedTools = z
    .array(tool)
    .parse((Array.isArray(tools) ? tools : []).filter((t: any) => t?.type === "function" && typeof t?.function?.name === "string"))
    .map((t) => ({
      type: "function" as const,
      function: {
        name: t.function?.name ?? "",
        description: t.function?.description ?? "",
        // Several providers 400 on a function tool with no parameters schema.
        parameters: t.function?.parameters ?? { type: "object", properties: {} },
      },
    }));
  return requestCerebrasChatCompletion(
    {
      messages: parsedMessages,
      tools: parsedTools,
      ...(toolChoice && parsedTools.some((t) => t.function.name === toolChoice.function.name) ? { tool_choice: toolChoice } : {}),
      stream: true,
      // Agent turns plan multi-step work; "low" produced shallow, manual-instruction answers.
      reasoning_effort: "medium",
    },
    signal,
    coarenaModels,
    fallbackOnly,
    onProvider,
  );
}
