// A small server-rendered page for confirmation links (sign-in, partner applications, trials). Email scanners and
// link previewers open links with GET; nothing happens until the person presses the button, which POSTs.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

export function page(opts: {
  title: string;
  lead: string;
  form?: { action: string; fields: Record<string, string>; button: string };
  link?: { href: string; label: string };
  status?: number;
}): Response {
  const fields = opts.form
    ? Object.entries(opts.form.fields)
        .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
        .join("")
    : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="referrer" content="same-origin"><title>${esc(opts.title)} · Dry Run Cyber</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101319;color:#f4f0e6;font:16px/1.5 system-ui,-apple-system,Segoe UI,Arial,sans-serif}
main{max-width:440px;margin:24px;padding:32px;border:1px solid #2a2f3a;border-radius:16px;background:#151922}
h1{font-size:24px;margin:0 0 8px;overflow-wrap:anywhere}p{color:#c9c4b8;margin:0 0 20px;overflow-wrap:anywhere}
button,a.b{display:inline-block;background:#8b2cf5;color:#fff;border:0;border-radius:8px;padding:12px 20px;font:600 16px system-ui,sans-serif;cursor:pointer;text-decoration:none;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere}
small{display:block;margin-top:16px;color:#8d887d}</style></head><body><main>
<h1>${esc(opts.title)}</h1><p>${esc(opts.lead)}</p>
${opts.form ? `<form method="post" action="${esc(opts.form.action)}">${fields}<button type="submit">${esc(opts.form.button)}</button></form>` : ""}
${opts.link ? `<a class="b" href="${esc(opts.link.href)}">${esc(opts.link.label)}</a>` : ""}
<small>Dry Run Cyber</small></main></body></html>`;
  return new Response(html, {
    status: opts.status ?? 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "same-origin", "x-robots-tag": "noindex" },
  });
}

/** Reads a urlencoded or JSON POST body into a flat record. */
export async function formFields(request: Request): Promise<Record<string, string>> {
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) {
      const j = (await request.json()) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(j ?? {}).map(([k, v]) => [k, String(v ?? "")]));
    }
    const f = new URLSearchParams(await request.text());
    return Object.fromEntries(f.entries());
  } catch {
    return {};
  }
}
