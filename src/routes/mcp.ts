import { createFileRoute } from "@tanstack/react-router";
import { handleMcp } from "@/server/mcp/handler";

// The remote MCP server (src/server/mcp). Bearer API keys only, the same as /api/v1; documented at /developers#mcp.
export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      GET: ({ request }) => handleMcp(request),
      POST: ({ request }) => handleMcp(request),
      DELETE: ({ request }) => handleMcp(request),
      OPTIONS: ({ request }) => handleMcp(request),
      PUT: ({ request }) => handleMcp(request),
      PATCH: ({ request }) => handleMcp(request),
    },
  },
});
