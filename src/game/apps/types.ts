// Realistic app screens for the week's decisions. Each decision describes what is on the screen as data, and one
// set of components draws it: in the decision panel (live, crisp), in the click-through course, and, rendered once by
// scripts/render-screens.mjs, as the texture on the 3D monitor or phone. Lookalikes with real product names in text,
// never Microsoft, Google or OpenAI logos (house rule): icons are plain shapes.

export type Tone = "warn" | "danger" | "info" | "ok";

export type Mail = {
  from: string;
  addr: string;
  to?: string;
  cc?: string;
  subject: string;
  time: string;
  body: string[];
  banner?: { tone: Tone; text: string };
  attachment?: { name: string; size: string };
  button?: string;
  /** Text hidden in the email (white on white), shown faintly so the learner can find it. */
  hidden?: string;
};

export type ListItem = { from: string; subject: string; preview: string; time: string; unread?: boolean; active?: boolean };

export type Desktop =
  | {
      app: "outlook";
      /** Outlook.com for personal mail, Outlook for work. */
      personal?: boolean;
      list: ListItem[];
      open: Mail;
      /** Copilot pane beside the message. */
      copilot?: { title: string; lines: string[]; draft?: { to: string; attach?: string; body: string; cta?: string } };
      toast?: { tone: Tone; text: string };
    }
  | {
      app: "copilot";
      prompt: string;
      answer: string[];
      table?: { caption?: string; cols: string[]; rows: string[][]; flag?: string };
      sources?: { name: string; flag?: boolean }[];
      draft?: { label: string; body: string[]; highlight?: string; cta?: string };
      footer?: { tone: Tone; text: string };
    }
  | {
      app: "teams";
      chat: { name: string; note?: string };
      messages: { from: string; me?: boolean; time: string; text: string; link?: { title: string; url: string; note?: string } }[];
      compose?: string;
      toast?: { tone: Tone; text: string };
    }
  | { app: "browser"; tab: string; url: string; secure?: boolean; profile?: string; page: Page; toast?: { tone: Tone; text: string } }
  | {
      app: "share";
      file: string;
      mode: "anyone" | "people";
      people?: string[];
      message?: string;
      sent?: string;
    }
  | { app: "sheet"; file: string; tag?: string; cols: string[]; rows: string[][]; hot?: number[]; note?: { tone: Tone; text: string } }
  | { app: "flow"; name: string; owner: string; status: { tone: Tone; text: string }; steps: { title: string; detail: string; hot?: boolean }[] }
  | {
      app: "agent";
      name: string;
      owner: string;
      status: { tone: Tone; text: string };
      stats: [string, string][];
      log: { time: string; text: string; hot?: boolean }[];
    }
  | {
      app: "meeting";
      title: string;
      time: string;
      tiles: { name: string; kind: "you" | "panel" | "candidate"; glitch?: boolean }[];
      caption?: string;
      banner?: { tone: Tone; text: string };
    }
  | {
      app: "console";
      product: string;
      crumbs: string[];
      title: string;
      subtitle?: string;
      fields: [string, string][];
      actions: { label: string; kind?: "primary" | "danger" | "plain" }[];
      banner?: { tone: Tone; text: string };
      side?: { title: string; lines: string[] };
      table?: { cols: string[]; rows: string[][]; hot?: number[] };
    }
  | { app: "terminal"; title: string; lines: { text: string; tone?: Tone }[] }
  | { app: "notepad"; title: string; lines: string[]; timer?: string }
  | { app: "copyprogress"; from: string; to: string; percent: number; items: string; done?: boolean }
  | { app: "dialog"; behind: Desktop; dialog: Dialog };

export type Dialog = {
  look: "microsoft" | "chrome" | "claude" | "windows";
  title: string;
  publisher?: { name: string; verified: boolean };
  lead?: string;
  items?: string[];
  note?: { tone: Tone; text: string };
  buttons: { label: string; primary?: boolean }[];
};

export type Page =
  | { kind: "transfer"; site: string; file: string; link?: string; note?: string }
  | { kind: "captcha"; site: string; steps: string[]; done?: boolean }
  | { kind: "writer"; site: string; account: string; text: string[]; cta: string; sent?: boolean }
  | { kind: "forum"; site: string; question: string; answer: { user: string; votes: number; text: string; code: string } }
  | { kind: "portal"; site: string; title: string; lines: string[]; cta?: string; tone?: Tone }
  | { kind: "feed"; site: string; post: { name: string; handle: string; text: string; promoted?: boolean }; reply?: { name: string; text: string; link?: string } };

export type Phone =
  | { app: "call"; name: string; sub: string; state: "incoming" | "active" | "ended"; time?: string; note?: string }
  | { app: "sms"; contact: string; sub?: string; messages: { me?: boolean; text: string; time?: string; link?: string }[] }
  | { app: "push"; product: string; title: string; lines: string[]; count?: number; buttons: string[]; stack?: number }
  | { app: "wifi"; networks: { name: string; lock: boolean; joined?: boolean; note?: string }[]; banner?: string }
  | { app: "findmy"; device: string; status: string; lines: string[]; tone: Tone }
  | { app: "post"; product: string; caption: string; flags?: string[]; posted?: boolean }
  | {
      app: "assistant";
      product: "ChatGPT" | "Gemini";
      mode?: string;
      messages: { me?: boolean; text: string; warn?: boolean }[];
      input?: string;
    }
  | { app: "consent"; product: string; asks: string[]; from: string; cta: string; granted?: boolean }
  | { app: "lock"; title: string; lines: string[]; tone: Tone };

export type Screen = { kind: "desktop"; ui: Desktop } | { kind: "phone"; ui: Phone };

/** What a decision's screen looks like before (a) and after it goes wrong (b). */
export type BeatScreens = { a: Screen; b?: Screen };
