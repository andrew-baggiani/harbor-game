import { createFileRoute } from "@tanstack/react-router";
import { protectedResource } from "@/server/oauth/http";

// The same document at the path-inserted location for the /mcp resource (RFC 9728 3.1), which MCP clients try first.
export const Route = createFileRoute("/.well-known/oauth-protected-resource/mcp")({
  server: { handlers: { GET: ({ request }) => protectedResource(request) } },
});
