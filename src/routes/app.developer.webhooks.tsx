import { createFileRoute } from "@tanstack/react-router";
import { WebhooksPage } from "./app.webhooks";

export const Route = createFileRoute("/app/developer/webhooks")({
  head: () => ({ meta: [{ title: "Webhooks · Developer · OpsPilot" }, { name: "robots", content: "noindex" }] }),
  component: WebhooksPage,
});
