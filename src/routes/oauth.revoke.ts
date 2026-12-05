import { createFileRoute } from "@tanstack/react-router";
import { revoke } from "@/server/oauth/http";

// OAuth for AI assistants connecting to /mcp (src/server/oauth).
// POST (form): token revocation (RFC 7009).
export const Route = createFileRoute("/oauth/revoke")({
  server: { handlers: { POST: ({ request }) => revoke(request), GET: ({ request }) => revoke(request) } },
});
