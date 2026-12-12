/** Pure Telegram bot surface: commands, texts and inline keyboards (no I/O). */

export const BOT_COMMANDS = [
  { command: "start", description: "ابدأ / Start" },
  { command: "help", description: "المساعدة / Help" },
  { command: "bots", description: "بوتاتي / My bots" },
  { command: "new", description: "محادثة جديدة / New chat" },
  { command: "subscribe", description: "اشترك بـ Stars ⭐ / Subscribe" },
  { command: "app", description: "افتح التطبيق / Open app" },
  { command: "unlink", description: "فك الربط / Unlink" },
] as const;

export type BotCommand = (typeof BOT_COMMANDS)[number]["command"];

/** "/bots@CeyoBot extra" -> { command: "bots", arg: "extra" }; plain text -> null. */
export function parseCommand(text: string): { command: BotCommand; arg: string } | null {
  const m = text.trim().match(/^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  if (!m) return null;
  const command = m[1].toLowerCase();
  if (!BOT_COMMANDS.some((c) => c.command === command)) return null;
  return { command: command as BotCommand, arg: (m[2] ?? "").trim() };
}

export const APP_URL = "https://telegram.ceyo.si";

export function welcomeText(linked: boolean, botName?: string) {
  return linked
    ? `اتربط حسابك ✅ أهلًا بيك في Ceyo 👋\nأنا ${botName ?? "وكيلك"}، كلمني هنا عادي — نص أو فويس — وكل حاجة بتتحفظ في حسابك.\n\nHi 👋 Talk to me here (text or voice); everything is saved to your account.`
    : "أهلًا بيك في Ceyo 👋\nعلشان أعرفك: افتح التطبيق وقول لوكيلك «عايز كود تليجرام»، وابعتلي الكود هنا خلال دقيقة.\n\nHi 👋 Ask your agent in the app for a Telegram code and send it here within a minute.";
}

export function helpText() {
  return [
    "أقدر أساعدك في إيه؟ كلمني عادي أو ابعت فويس 🎙️",
    "",
    "/bots — اختار البوت اللي بتكلمه",
    "/new — ابدأ محادثة جديدة",
    "/subscribe — اشترك بـ Telegram Stars ⭐",
    "/app — افتح تطبيق Ceyo",
    "/unlink — فك ربط حسابك",
    "",
    "الحاجات اللي محتاجة موافقة أو تسجيل دخول بتتعمل من التطبيق نفسه.",
  ].join("\n");
}

type Button = { text: string; callback_data?: string; url?: string; web_app?: { url: string } };
export const keyboard = (rows: Button[][]) => ({ inline_keyboard: rows });

export function mainKeyboard(linked: boolean) {
  const rows: Button[][] = [[{ text: "🚀 افتح التطبيق", web_app: { url: APP_URL } }]];
  if (linked) rows.push([{ text: "🤖 بوتاتي", callback_data: "bots" }, { text: "✨ محادثة جديدة", callback_data: "new" }]);
  rows.push([{ text: "⭐ اشترك بـ Stars", callback_data: "subscribe" }]);
  rows.push([{ text: "❓ مساعدة", callback_data: "help" }]);
  return keyboard(rows);
}

export function botsKeyboard(bots: { id: string; name: string }[], currentId: string) {
  return keyboard([
    ...bots.slice(0, 20).map((b) => [{ text: `${b.id === currentId ? "✅ " : "🤖 "}${b.name}`, callback_data: `bot:${b.id}` }]),
    [{ text: "🚀 افتح التطبيق", web_app: { url: APP_URL } }],
  ]);
}

/** Split a reply into Telegram-sized chunks on line boundaries when possible. */
export function chunkText(text: string, max = 4000): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const cut = rest.lastIndexOf("\n", max);
    const at = cut > max / 2 ? cut : max;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).replace(/^\n/, "");
  }
  if (rest) out.push(rest);
  return out;
}
