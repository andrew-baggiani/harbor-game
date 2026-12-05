import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Alert, Arrow, Building, Check, Lock, Shield, Switch, btn } from "@/portal/ui";
import { api } from "@/site/portal-api";
import { NoWidows } from "@/site/NoWidows";
import { Facade } from "@/site/ClosingBand";

// The consent screen for an AI assistant connecting to the MCP server with OAuth (src/server/oauth). The assistant
// sends the browser to /oauth/authorize, which validates the request and lands here with ?request=. The person signs
// in with the normal portal sign-in, picks the workspace to connect, sees exactly what it can read, and approves or
// declines.
export const Route = createFileRoute("/connect")({
  head: () => ({
    meta: [
      { title: "Connect an AI assistant · Dry Run Cyber" },
      { name: "description", content: "Let an AI assistant read your Dry Run Cyber training data, read-only." },
      { name: "theme-color", content: "#101319" },
      { name: "robots", content: "noindex" },
    ],
    links: [{ rel: "icon", href: "/favicon.ico", sizes: "any" }],
  }),
  component: ConnectPage,
});

type Info = {
  client: { name: string; kind: "dcr" | "cimd"; metadataHost: string | null; clientUri: string | null };
  redirect: { host: string; loopback: boolean; onlyLoopback: boolean };
  scopes: string[];
  expiresAt: number;
  user: { email: string } | null;
  workspaces: { id: string; kind: "partner" | "org"; name: string }[];
};

const ERRORS: Record<string, string> = {
  client: "This assistant isn't registered with Dry Run Cyber, or its registration couldn't be checked. Remove the connector in your assistant and add it again.",
  redirect: "This sign-in asked to return to an address the assistant didn't register, so we stopped here to keep you safe. Remove the connector in your assistant and add it again.",
};

const CAN = [
  "Your clients' names, training status, completion and due dates",
  "Learners' progress in each shift, and the decisions they got wrong, by topic and control",
  "Evidence pack summaries and active learner counts for billing",
];
const CANNOT = ["Change, send or delete anything", "Invite or remove people, or see other workspaces", "Use your sign-in anywhere else"];

function ConnectPage() {
  const [requestId, setRequestId] = useState<string | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<string>("");
  const [hideNames, setHideNames] = useState(false);
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const err = q.get("error");
    if (err) return setError(ERRORS[err] ?? "That sign-in request isn't valid. Start again from your assistant.");
    const id = q.get("request");
    if (!id) return setError("There's no sign-in request here. Start from your AI assistant's connector settings.");
    setRequestId(id);
    api<Info>(`/api/oauth/consent?request=${encodeURIComponent(id)}`)
      .then((r) => {
        setInfo(r);
        if (r.workspaces.length) setWorkspace(r.workspaces[0].id);
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  async function decide(decision: "approve" | "deny") {
    if (!requestId) return;
    setBusy(decision);
    setError(null);
    try {
      const r = await api<{ redirect: string }>("/api/oauth/consent", { request: requestId, decision, workspace, hideNames });
      setDone(decision);
      window.location.assign(r.redirect);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  const next = requestId ? `/connect?request=${encodeURIComponent(requestId)}` : "/connect";
  const ws = info?.workspaces.find((w) => w.id === workspace);

  let card;
  if (done) {
    card = (
      <div role="status">
        <h2 className="text-2xl font-bold">{done === "approve" ? "Connected" : "Declined"}</h2>
        <p className="mt-2 text-site-mist">Taking you back to {info?.client.name ?? "your assistant"}…</p>
      </div>
    );
  } else if (error && !info) {
    card = (
      <div role="alert">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-site-alarm/15 text-site-alarm">
          <Alert size={24} />
        </span>
        <h2 className="mt-5 text-2xl font-bold">Can't connect</h2>
        <p className="mt-2 leading-relaxed text-site-mist">{error}</p>
        <a href="/developers#mcp" className={`${btn.ghost} mt-6`}>
          Setup guide
        </a>
      </div>
    );
  } else if (!info) {
    card = <p className="text-site-mist">Checking the request…</p>;
  } else {
    const c = info.client;
    card = (
      <div>
        <p className="text-sm font-semibold uppercase tracking-[0.14em] text-site-dim">Connect an AI assistant</p>
        <h2 className="mt-2 text-2xl font-bold leading-tight" data-testid="client-name">
          {c.name} wants to read your Dry Run Cyber data
        </h2>
        <dl className="mt-4 space-y-1.5 text-[14px] text-site-mist">
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 text-site-dim">Sends you back to</dt>
            <dd className="font-mono text-site-paper" data-testid="redirect-host">{info.redirect.host}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 text-site-dim">Identified by</dt>
            <dd>{c.metadataHost ? <span className="font-mono text-site-paper">{c.metadataHost}</span> : "its own registration (the name is the app's claim)"}</dd>
          </div>
        </dl>
        {info.redirect.onlyLoopback ? (
          <p className="mt-4 flex gap-2 rounded-xl border border-[#ffb547]/30 bg-[#ffb547]/[0.06] p-3 text-[13.5px] text-[#ffc56b]">
            <Alert size={17} className="mt-0.5 shrink-0" /> This app runs on a computer and returns to {info.redirect.host}. Any program on that computer could claim this name. Only continue if you just started this
            from an app you trust, such as Claude Code.
          </p>
        ) : null}

        {!info.user ? (
          <div className="mt-7">
            <p className="text-site-mist">Sign in as an admin of your MSP or organization to continue.</p>
            <a href={`/login?next=${encodeURIComponent(next)}`} className={`${btn.primary} mt-4 w-full !py-3.5 text-[16px]`} data-testid="sign-in">
              Sign in to continue <Arrow size={17} />
            </a>
            <button type="button" className={`${btn.quiet} mt-3 w-full`} onClick={() => decide("deny")} disabled={!!busy}>
              Cancel
            </button>
          </div>
        ) : !info.workspaces.length ? (
          <div className="mt-7" data-testid="no-workspace">
            <p className="rounded-xl border border-white/[0.08] bg-black/20 p-4 text-[14.5px] text-site-mist">
              You're signed in as <span className="text-site-paper">{info.user.email}</span>, which isn't an admin of an MSP or a direct-customer organization. Only admins can connect an assistant; learner accounts can't. Ask
              your admin, or sign in with another account.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <button type="button" className={btn.ghost} onClick={() => decide("deny")} disabled={!!busy}>
                Go back to {c.name}
              </button>
              <a href={`/login?next=${encodeURIComponent(next)}`} className={btn.quiet}>
                Use another account
              </a>
            </div>
          </div>
        ) : (
          <div className="mt-6">
            <p className="text-[13.5px] text-site-dim">
              Signed in as <span className="text-site-mist">{info.user.email}</span>
            </p>
            <fieldset className="mt-3">
              <legend className="text-sm font-semibold">Workspace to connect</legend>
              <div className="mt-2 grid gap-2">
                {info.workspaces.map((w) => (
                  <label
                    key={w.id}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 transition ${workspace === w.id ? "border-site-violet bg-site-violet/10" : "border-white/10 bg-black/20 hover:border-white/20"}`}
                  >
                    <input type="radio" name="workspace" value={w.id} checked={workspace === w.id} onChange={() => setWorkspace(w.id)} className="accent-[#8b2cf5]" />
                    <Building size={18} className="shrink-0 text-site-violet-hi" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{w.name}</span>
                      <span className="block text-[13px] text-site-dim">{w.kind === "partner" ? "MSP: every client you manage" : "Your organization"}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="mt-5 rounded-xl border border-white/[0.08] bg-black/20 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Shield size={17} className="text-site-mint" /> Read-only access to {ws?.name ?? "this workspace"}
              </p>
              <ul className="mt-2.5 space-y-1.5 text-[14px] text-site-mist">
                {CAN.map((t) => (
                  <li key={t} className="flex gap-2">
                    <Check size={15} className="mt-1 shrink-0 text-site-mint" />
                    <span>{t === CAN[1] && hideNames ? "Learners' progress and the decisions they got wrong, under pseudonyms" : t}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 flex items-center gap-2 text-sm font-semibold">
                <Lock size={16} className="text-site-dim" /> It can't
              </p>
              <ul className="mt-1.5 space-y-1 text-[14px] text-site-dim">
                {CANNOT.map((t) => (
                  <li key={t}>· {t}</li>
                ))}
              </ul>
            </div>

            <div className="mt-4 rounded-xl border border-white/[0.08] bg-black/20 px-4 py-3" data-testid="hide-names">
              <Switch
                checked={hideNames}
                onChange={setHideNames}
                label={hideNames ? "Hide names: on" : "Hide names: off"}
                hint={
                  hideNames
                    ? "Learner names and emails are replaced with pseudonyms like “Learner 7F3A2C”. Counts, statuses, topics, dates and client names stay."
                    : `Learner names and emails are sent to ${c.name}. Turn this on to send pseudonyms instead.`
                }
              />
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-site-dim">
              What {c.name} reads goes to its provider under your agreement with them. You can disconnect it any time in the portal under API &amp; webhooks → Connected AI assistants.
            </p>
            {error ? (
              <p className="mt-3 text-sm text-site-alarm" role="alert">
                {error}
              </p>
            ) : null}
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <button type="button" className={`${btn.ghost} !py-3`} onClick={() => decide("deny")} disabled={!!busy} data-testid="deny">
                {busy === "deny" ? "Declining…" : "Decline"}
              </button>
              <button type="button" className={`${btn.primary} !py-3`} onClick={() => decide("approve")} disabled={!!busy || !workspace} data-testid="approve">
                {busy === "approve" ? "Connecting…" : "Allow read-only access"}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="portal grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <section className="aurora auth-night !rounded-none flex flex-col justify-between px-6 py-8 sm:px-12 lg:py-12">
        <Facade />
        <a href="/" aria-label="Dry Run Cyber home" className="inline-block">
          <img src="/brand/logo-horizontal.svg" alt="Dry Run Cyber" className="h-10 w-auto" />
        </a>
        <div className="my-10 max-w-lg lg:my-0">
          <h1 className="auth-title display">
            Ask your assistant.
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-site-mist">Who's overdue, which topics clients keep missing, what to bill: answered from your live training data, read-only.</p>
        </div>
        <p className="hidden text-sm text-site-dim lg:block">© {new Date().getFullYear()} Dry Run Cyber · hello@dryruncyber.com</p>
      </section>
      <NoWidows />
      <main id="main" className="auth-side flex items-center justify-center px-6 py-12 sm:px-12">
        <div className="panel w-full max-w-lg !p-7 sm:!p-9">{card}</div>
      </main>
    </div>
  );
}
