// Cleaning for text a user typed that ends up in an email we send (an org or company name). Pure: no imports.
// Such text is never put in a subject line; in a body it appears quoted, as data, with anything that could carry a
// phishing call to action (links, email addresses, phone numbers) taken out, and capped in length.

const URLS = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|us|uk|info|biz|ru|cn|xyz|top|app|dev|link|click|me|ly|gl|to|site|online|live|shop)\b(?:\/\S*)?/gi;
const EMAILS = /[^\s@]+@[^\s@]+/g;
// Seven or more digits, allowing spaces, dots, dashes, parentheses and a leading +.
const PHONES = /\+?\(?\d[\d\s().-]{5,}\d/g;
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;

/** A name fit to show inside an email: no links, addresses, phone numbers or control characters; at most `max`. */
export function cleanName(value: unknown, max = 60): string {
  if (typeof value !== "string") return "";
  let s = value.replace(CONTROLS, " ");
  s = s.replace(EMAILS, " ").replace(URLS, " ").replace(PHONES, " ");
  s = s.replace(/[<>"`{}[\]\\|^]/g, " ").replace(/\s+/g, " ").trim();
  if (s.length > max) s = `${s.slice(0, max - 1).trimEnd()}…`;
  return s;
}

/** The cleaned name in quotes, ready to drop into a sentence as data; a fallback when nothing is left. */
export function quoteData(value: unknown, max = 60, fallback = "-"): string {
  const s = cleanName(value, max);
  return s ? `"${s}"` : fallback;
}
