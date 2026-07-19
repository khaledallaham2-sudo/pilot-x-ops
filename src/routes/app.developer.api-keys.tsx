import { createFileRoute } from "@tanstack/react-router";
import { ApiKeysPage } from "./app.settings.api-keys";

export const Route = createFileRoute("/app/developer/api-keys")({
  head: () => ({ meta: [{ title: "API Keys · Developer · OpsPilot" }, { name: "robots", content: "noindex" }] }),
  component: ApiKeysPage,
});
