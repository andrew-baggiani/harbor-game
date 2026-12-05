import { createFileRoute } from "@tanstack/react-router";
import { register } from "@/server/oauth/http";

// OAuth for AI assistants connecting to /mcp (src/server/oauth).
// POST (JSON): Dynamic Client Registration (RFC 7591), for assistants that don't use a Client ID Metadata Document.
export const Route = createFileRoute("/oauth/register")({
  server: { handlers: { POST: ({ request }) => register(request), GET: ({ request }) => register(request) } },
});
