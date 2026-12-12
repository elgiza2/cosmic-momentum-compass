// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { initializeLogger, llm } from "@livekit/agents";
import {
  CeyoTurnLLM,
  TASK_UPDATE_TOPIC,
  lastUserText,
  publishTaskUpdate,
  taskUpdatePacket,
  type TurnPoster,
} from "./agent-worker";
import type { LivekitCallMetadata } from "./session";

const META: LivekitCallMetadata = {
  v: 2,
  userId: "123e4567-e89b-12d3-a456-426614174003",
  botId: "123e4567-e89b-12d3-a456-426614174001",
  conversationId: "123e4567-e89b-12d3-a456-426614174002",
  groupId: "",
  callId: "123e4567-e89b-12d3-a456-426614174004",
  agentName: "Layla",
  agentPrompt: "",
  reason: "",
  voiceId: "voice-1",
  ttsModel: "cartesia/sonic-3.6",
  language: "ar",
  turnUrl: "https://x/api/voice-turn",
  maxSeconds: 1800,
};

initializeLogger({ pretty: false, level: "error" });

const CONN = { maxRetry: 0, retryIntervalMs: 0, timeoutMs: 10000 };

function ctx(...messages: Array<{ role: "system" | "user" | "assistant"; content: string }>) {
  return new llm.ChatContext(messages.map((m) => new llm.ChatMessage({ role: m.role, content: m.content })));
}

async function collect(stream: AsyncIterable<any>): Promise<string> {
  let out = "";
  for await (const chunk of stream) out += chunk?.delta?.content || "";
  return out;
}

describe("lastUserText", () => {
  it("returns the latest user transcript only", () => {
    expect(lastUserText(ctx(
      { role: "system", content: "Be brief." },
      { role: "user", content: "أول سؤال" },
      { role: "assistant", content: "رد" },
      { role: "user", content: "ابحث لي عن الطقس" },
    ))).toBe("ابحث لي عن الطقس");
  });
});

describe("CeyoTurnLLM (signed voice-turn endpoint)", () => {
  it("speaks streamed sentences from the server turn", async () => {
    const poster: TurnPoster = async ({ transcript, onSentence }) => {
      expect(transcript).toBe("ابحث لي عن الطقس");
      onSentence("الطقس النهاردة مشمس.");
      onSentence("التفاصيل في الشات.");
      return { fullText: "الطقس النهاردة مشمس. التفاصيل في الشات.", waiting: false };
    };
    const model = new CeyoTurnLLM(META, poster);
    const stream = model.chat({ chatCtx: ctx({ role: "user", content: "ابحث لي عن الطقس" }), connOptions: CONN });
    expect(await collect(stream)).toContain("الطقس النهاردة مشمس.");
  });

  it("identifies itself as the Ceyo chat turn", () => {
    const model = new CeyoTurnLLM(META, async () => ({ fullText: "", waiting: false }));
    expect(model.label()).toBe("ceyo-voice-turn");
    expect(model.provider).toBe("ceyo");
  });

  it("propagates endpoint failure before speech so the Inference fallback answers honestly", async () => {
    const poster: TurnPoster = async () => { throw new Error("voice turn endpoint 503"); };
    const model = new CeyoTurnLLM(META, poster);
    const errors: unknown[] = [];
    model.on("error", (e) => errors.push(e));
    const stream = model.chat({ chatCtx: ctx({ role: "user", content: "hi" }), connOptions: CONN });
    // The base LLMStream emits the failure on the LLM instance; the
    // session FallbackAdapter listens for exactly this to take over.
    expect(await collect(stream)).toBe("");
    expect(errors).toHaveLength(1);
    expect(String((errors[0] as { error?: Error })?.error?.message || errors[0])).toMatch(/503/);
  });

  it("barge-in abort cancels the in-flight turn request", async () => {
    let seenSignal: AbortSignal | null = null;
    const poster: TurnPoster = ({ signal, onSentence }) => new Promise((resolve) => {
      seenSignal = signal;
      onSentence("بدأت أتكلم.");
      signal.addEventListener("abort", () => resolve({ fullText: "", waiting: false }), { once: true });
    });
    const model = new CeyoTurnLLM(META, poster);
    const stream = model.chat({ chatCtx: ctx({ role: "user", content: "استنى" }), connOptions: CONN }) as any;
    const collected = collect(stream);
    await vi.waitFor(() => expect(seenSignal).not.toBeNull());
    // The session interrupts by aborting the LLM stream (barge-in).
    stream.abortController?.abort?.() ?? stream.close?.();
    expect(seenSignal!.aborted).toBe(true);
    await collected.catch(() => "");
  });
});

describe("task update packet", () => {
  it("publishes on the ceyo-task-updates topic", async () => {
    const publishData = vi.fn().mockResolvedValue(undefined);
    const ok = await publishTaskUpdate(
      { localParticipant: { publishData } },
      { taskId: "t1", kind: "waiting", text: "محتاج موافقتك", speak: true },
    );
    expect(ok).toBe(true);
    expect(publishData).toHaveBeenCalledWith(expect.any(Uint8Array), { reliable: true, topic: TASK_UPDATE_TOPIC });
    const decoded = JSON.parse(new TextDecoder().decode(taskUpdatePacket({ taskId: "t1", kind: "waiting", text: "x", speak: true })));
    expect(decoded.type).toBe("ceyo.task_update");
  });
});
