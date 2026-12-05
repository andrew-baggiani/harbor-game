import { createFileRoute } from "@tanstack/react-router";
import { token } from "@/server/oauth/http";

// OAuth for AI assistants connecting to /mcp (src/server/oauth).
// POST (form): authorization_code and refresh_token grants. PKCE S256, audience-bound, rotating refresh tokens.
export const Route = createFileRoute("/oauth/token")({
  server: { handlers: { POST: ({ request }) => token(request), GET: ({ request }) => token(request) } },
});
