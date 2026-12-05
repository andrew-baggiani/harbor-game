// The Content-Security-Policy for every response. Pages get a fresh nonce per request (src/router.tsx): TanStack
// Start's own inline bootstrap scripts carry it, and nothing else inline may run. What the app actually loads:
//   - its own scripts from /assets (same origin), including chunks imported later;
//   - WebAssembly (the meshopt mesh decoder in the 3D game): 'wasm-unsafe-eval', which allows compiling wasm, not eval;
//   - blob: workers and worker scripts the game's decoders and its 3D text renderer create from its own code.
// No third-party scripts: fonts are self-hosted, Stripe is a top-level redirect, not an embedded script.
export function contentSecurityPolicy(nonce?: string): string {
  return [
    `script-src 'self'${nonce ? ` 'nonce-${nonce}'` : ""} 'wasm-unsafe-eval' blob:`,
    "worker-src 'self' blob:",
    // Styles, images, fonts, media and fetches are not restricted here (unchanged from before).
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
  ].join("; ");
}
