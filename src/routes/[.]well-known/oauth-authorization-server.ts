import { createFileRoute } from "@tanstack/react-router";
import { authorizationServer } from "@/server/oauth/http";

// RFC 8414 Authorization Server Metadata (issuer = this origin).
export const Route = createFileRoute("/.well-known/oauth-authorization-server")({
  server: { handlers: { GET: ({ request }) => authorizationServer(request) } },
});
