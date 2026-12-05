import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "@/server/oauth/http";

// OAuth for AI assistants connecting to /mcp (src/server/oauth).
// GET: the start of an assistant's sign-in. Validates the client and request, then shows the consent screen (/connect).
export const Route = createFileRoute("/oauth/authorize")({
  server: { handlers: { GET: ({ request }) => authorize(request) } },
});
