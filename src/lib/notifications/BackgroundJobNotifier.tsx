import { getCachedUser } from "@/lib/cachedUser";
import { useEffect, useRef } from "react";

import { supabase } from "@/integrations/supabase/client";
import { ensureNotificationPermission, notifyJobComplete, showSystemNotification } from "@/lib/notifyJobComplete";
import { claimNotification, markNotified } from "@/lib/notifications/dedupe";
import { previewText } from "@/lib/ceyo/phonePush";
import { describeAttachments } from "@/lib/people/peopleMediaText";
import { hasPhoneAssistant, phoneLiveEnd, phoneReply } from "@/lib/native/assistantBridge";

/**
 * Global background-work notifier.
 *
 * Every long-running service (chat/agent, deep research, slides, docs, images,
 * video, code builds) writes its lifecycle to `background_jobs`, and autonomous
 * agent runs write to `long_runs`. This component watches both for the signed-in
 * user and raises a single completion notification (in-app toast + native
 * notification when the tab is hidden) as soon as the work finishes — so the
 * user can leave the page and be told when it's done.
 *
 * It never reloads or navigates on its own.
 */

type Kind = "video" | "slides" | "research";

const KIND_LABEL: Record<string, { label: string; kind: Kind; url?: string }> = {
  chat: { label: "Your answer is ready", kind: "research" },
  deep_research: { label: "Deep research finished", kind: "research" },
  docs: { label: "Your document is ready", kind: "research" },
  slides: { label: "Your presentation is ready", kind: "slides" },
  image: { label: "Your image is ready", kind: "video" },
  video: { label: "Your video is ready", kind: "video" },
  code_build: { label: "Your build finished", kind: "research" },
};

const POLL_MS = 30_000;
const POLL_SAFETY_MS = 5 * 60_000;


export default function BackgroundJobNotifier() {
  const seen = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    let userId: string | null = null;
    let jobChannel: ReturnType<typeof supabase.channel> | null = null;
    let runChannel: ReturnType<typeof supabase.channel> | null = null;
    let messageChannel: ReturnType<typeof supabase.channel> | null = null;
    let timer: number | undefined;
    let realtimeLive = false;
    // Preview-shell Notifications / Usage-alerts consumers: notif=false
    // suppresses every system notification below; usageAlertPending
    // (written server-side at 80%/95%) is shown once and cleared.
    // Only an EXPLICIT notif=false suppresses: users who granted browser
    // permission before the preview toggle existed (no preview.notif key)
    // keep the previous permission-gated behaviour instead of going silent.
    const previewSettings: { notif: boolean | null; usageAlerts: boolean; loaded: boolean } = { notif: null, usageAlerts: true, loaded: false };
    const loadPreviewSettings = async () => {
      if (!userId) return;
      try {
        const { data } = await supabase.from("user_settings").select("notifications").eq("user_id", userId).maybeSingle();
        const p = ((data?.notifications as any)?.preview ?? {}) as Record<string, unknown>;
        previewSettings.notif = typeof p.notif === "boolean" ? p.notif : null;
        previewSettings.usageAlerts = p.usageAlerts !== false;
        previewSettings.loaded = true;
        const pending = p.usageAlertPending as { day?: string; threshold?: number; pct?: number } | undefined;
        if (pending?.day === new Date().toISOString().slice(0, 10) && previewSettings.usageAlerts && previewSettings.notif !== false) {
          showSystemNotification({ id: `usage:${pending.day}:${pending.threshold}`, title: "Usage almost up", body: `Your Bots have used ${pending.pct ?? pending.threshold}% of today's usage.`, onClickUrl: "/settings/usage" });
        }
        if (pending) {
          const all = (data?.notifications && typeof data.notifications === "object" ? data.notifications : {}) as Record<string, unknown>;
          const preview = { ...((all.preview as Record<string, unknown>) || {}) };
          delete preview.usageAlertPending;
          await supabase.from("user_settings").upsert({ user_id: userId, notifications: { ...all, preview }, updated_at: new Date().toISOString() } as never, { onConflict: "user_id" });
        }
      } catch { /* settings unreadable: stay silent rather than spam */ }
    };
    let lastSweepAt = 0;

    const announceJob = async (row: any) => {
      if (previewSettings.loaded && previewSettings.notif === false) return;
      if (!row?.id) return;
      const key = `job:${row.id}`;
      if (seen.current.has(key)) return;
      if (row.status !== "completed" && row.status !== "failed") return;
      seen.current.add(key);
      if (hasPhoneAssistant() && row.conversation_id) {
        if (row.status !== "completed" || !claimNotification(key)) return;
        const { data: conversation } = await supabase.from("conversations").select("bot_id").eq("id", row.conversation_id).maybeSingle();
        if (cancelled || !conversation?.bot_id) return;
        const { data: bot } = await supabase.from("bots").select("name").eq("id", conversation.bot_id).maybeSingle();
        const reply = phoneReply({ text: typeof row.result === "string" ? row.result : "", running: false, stopped: false, error: null });
        if (!cancelled && document.hidden && bot && reply) phoneLiveEnd(bot.name, reply, "/?chat=" + encodeURIComponent("bot:" + conversation.bot_id));
        return;
      }
      const meta = KIND_LABEL[row.kind as string] ?? { label: "Task finished", kind: "research" as Kind };
      const title = row.status === "failed" ? "A background task failed" : meta.label;
      const body =
        row.status === "failed"
          ? String(row.error || "Something went wrong. Your progress was saved.").slice(0, 180)
          : String(row.result || "").slice(0, 180) || undefined;
      notifyJobComplete({
        id: key,
        failed: row.status === "failed",
        kind: meta.kind,
        title,
        body,
        onClickUrl: row.conversation_id ? `/chat/${row.conversation_id}` : undefined,
      });
    };

    const announceRun = (row: any) => {
      if (previewSettings.loaded && previewSettings.notif === false) return;
      if (!row?.id) return;
      const done = row.status === "done" || row.status === "completed" || row.status === "error" || row.status === "failed";
      if (!done) return;
      const key = `run:${row.id}`;
      if (seen.current.has(key)) return;
      seen.current.add(key);
      const failed = row.status === "error" || row.status === "failed";
      notifyJobComplete({
        id: key,
        failed,
        kind: "research",
        title: failed ? "The agent stopped with an error" : "The agent finished your task",
        body: (row.result || undefined)?.slice?.(0, 180),
        onClickUrl: row.conversation_id ? `/chat/${row.conversation_id}` : undefined,
      });
    };

    // Poll fallback (also covers rows finished while the tab was closed within
    // this session and tables without realtime replication).
    const sweep = async () => {
      if (!userId || cancelled) return;
      const since = new Date(Date.now() - 10 * 60_000).toISOString();
      const [jobs, runs] = await Promise.all([
        supabase
          .from("agent_jobs" as any)
          .select("id,status,result,error,conversation_id,updated_at")
          .eq("user_id", userId)
          .in("status", ["completed", "failed"])
          .gte("updated_at", since)
          .limit(20),
        supabase
          .from("agent_routine_runs" as any)
          .select("id,status,result,updated_at")
          .eq("user_id", userId)
          .gte("updated_at", since)
          .limit(20),
      ]);
      if (cancelled) return;
      (jobs.data as any[] | null)?.forEach(announceJob);
      (runs.data as any[] | null)?.forEach(announceRun);
    };

    const start = async () => {
      userId = (await getCachedUser())?.id ?? null;
      if (!userId || cancelled) return;
      await loadPreviewSettings();

      // Seed `seen` with what already finished so we don't replay old work.
      const since = new Date(Date.now() - 10 * 60_000).toISOString();
      const [{ data: old }, { data: oldRuns }] = await Promise.all([
        supabase
          .from("agent_jobs" as any)
          .select("id,status")
          .eq("user_id", userId)
          .in("status", ["completed", "failed"])
          .gte("updated_at", since)
          .limit(50),
        supabase
          .from("agent_routine_runs" as any)
          .select("id")
          .eq("user_id", userId)
          .in("status", ["completed", "failed", "done", "error"])
          .gte("updated_at", since)
          .limit(50),
      ]);
      const oldIds = [...((old as any[] | null) || []).map((r) => `job:${r.id}`), ...((oldRuns as any[] | null) || []).map((r) => `run:${r.id}`)];
      oldIds.forEach((id) => seen.current.add(id));
      markNotified(oldIds);
      // Cleanup can happen while the seed query is in flight (StrictMode or navigation).
      if (cancelled) return;
      const instanceId = crypto.randomUUID();

      jobChannel = supabase
        .channel(`bg-jobs-notify-${userId}-${instanceId}`)
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "agent_jobs", filter: `user_id=eq.${userId}` },
          (payload) => announceJob(payload.new),
        )
        .subscribe((status) => { realtimeLive = status === "SUBSCRIBED"; });

      runChannel = supabase
        .channel(`long-runs-notify-${userId}-${instanceId}`)
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "agent_routine_runs", filter: `user_id=eq.${userId}` },
          (payload) => announceRun(payload.new),
        )
        .subscribe();

      // New messages from people and finished bot replies become system notifications (web only;
      // the Android app receives the same events as phone pushes from the server).
      if (!hasPhoneAssistant()) {
        const names = new Map<string, string>();
        const personName = async (id: string) => {
          if (names.has(id)) return names.get(id)!;
          const { data } = await supabase.from("profiles").select("display_name,username").eq("id", id).maybeSingle();
          const p = data as { display_name?: string | null; username?: string | null } | null;
          const name = p?.display_name || (p?.username ? `@${p.username}` : "Ceyo");
          names.set(id, name);
          return name;
        };
        const botName = async (id: string | null) => {
          if (!id) return "Ceyo";
          if (names.has(`bot:${id}`)) return names.get(`bot:${id}`)!;
          const { data } = await supabase.from("bots").select("name").eq("id", id).maybeSingle();
          const name = (data as { name?: string } | null)?.name || "Ceyo";
          names.set(`bot:${id}`, name);
          return name;
        };
        messageChannel = supabase
          .channel(`messages-notify-${userId}-${instanceId}`)
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "people_messages" }, (payload) => {
            const row = payload.new as { id?: string; sender_id?: string | null; bot_id?: string | null; content?: string };
            if (previewSettings.loaded && previewSettings.notif === false) return;
            if (!row?.id || row.sender_id === userId) return;
            const text = previewText(describeAttachments(row.content || ""));
            if (!text) return;
            void (row.sender_id ? personName(row.sender_id) : botName(row.bot_id ?? null)).then((title) => showSystemNotification({ id: `pm:${row.id}`, title, body: text, onClickUrl: "/" }));
          })
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `user_id=eq.${userId}` }, (payload) => {
            const row = payload.new as { id?: string; role?: string; bot_id?: string | null; content?: string; metadata?: { incomplete?: boolean } | null };
            if (previewSettings.loaded && previewSettings.notif === false) return;
            if (!row?.id || row.role !== "assistant" || row.metadata?.incomplete) return;
            const text = previewText(row.content || "");
            if (!text) return;
            void botName(row.bot_id ?? null).then((title) => showSystemNotification({ id: `msg:${row.id}`, title, body: text, onClickUrl: row.bot_id ? "/?chat=" + encodeURIComponent("bot:" + row.bot_id) : "/" }));
          })
          .subscribe();
      }

      // Realtime is the fast path; polling is only a fallback for a dropped
      // socket, plus a 5-minute safety sweep (was: full sweep every 30s).
      timer = window.setInterval(() => {
        if (realtimeLive && Date.now() - lastSweepAt < POLL_SAFETY_MS) return;
        lastSweepAt = Date.now();
        void loadPreviewSettings();
        void sweep();
      }, POLL_MS);
    };

    void start().catch(() => { /* Realtime is optional; do not crash navigation. */ });

    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      if (jobChannel) void supabase.removeChannel(jobChannel);
      if (runChannel) void supabase.removeChannel(runChannel);
      if (messageChannel) void supabase.removeChannel(messageChannel);
    };
  }, []);

  return null;
}
