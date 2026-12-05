import { createFileRoute } from "@tanstack/react-router";
import { protectedResource } from "@/server/oauth/http";

// RFC 9728 Protected Resource Metadata for the MCP server (/mcp): where its authorization server is.
export const Route = createFileRoute("/.well-known/oauth-protected-resource")({
  server: { handlers: { GET: ({ request }) => protectedResource(request) } },
});
