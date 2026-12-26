import { createFileRoute } from "@tanstack/react-router";
import { FirstOpenGate } from "@/pages/welcome/FirstOpenGate";

export { FIRST_OPEN_SEEN_KEY } from "@/pages/welcome/FirstOpenGate";

export const Route = createFileRoute("/welcome")({
  ssr: false,
  component: FirstOpenGate,
  head: () => ({
    meta: [
      { title: "Welcome to Ceyo" },
      { name: "description", content: "Meet Ceyo: give any task to your team of always-on bots, working in their own computer, just like you." },
      { property: "og:title", content: "Welcome to Ceyo" },
      { property: "og:description", content: "Meet Ceyo: your team of always-on bots." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});
