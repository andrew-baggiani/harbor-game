import { createRouter } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { contentSecurityPolicy } from "@/lib/csp";
import { AppErrorComponent } from "@/lib/error-component";
import { previewPathRewrite } from "@/lib/preview-path-prefix";
import { routeTree } from "./routeTree.gen";

/**
 * On the server, each page render gets a fresh CSP nonce: it goes on the page's response header and on the inline
 * scripts TanStack Start writes (router.options.ssr.nonce). In the browser there's nothing to do.
 */
const pageNonce = createIsomorphicFn()
  .server(() => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const nonce = btoa(String.fromCharCode(...bytes));
    try {
      setResponseHeader("Content-Security-Policy", contentSecurityPolicy(nonce));
    } catch {
      return undefined; // outside a request (build-time prerender): no header to set, so no nonce either
    }
    return nonce;
  })
  .client(() => undefined);

export function getRouter() {
  const nonce = pageNonce();
  return createRouter({
    ...(nonce ? { ssr: { nonce } } : {}),
    routeTree,
    rewrite: previewPathRewrite(),
    defaultErrorComponent: AppErrorComponent,
  });
}
