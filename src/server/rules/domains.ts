// Email domain rules. Pure: no imports, so tests load it directly.

/** Personal and free mailboxes: applications from these wait for a person to review them. */
export const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com",
  "rocketmail.com", "aol.com", "icloud.com", "me.com", "mac.com", "proton.me", "protonmail.com", "pm.me", "gmx.com",
  "gmx.net", "mail.com", "zoho.com", "zohomail.com", "yandex.com", "hey.com", "fastmail.com", "tutanota.com",
  "comcast.net", "att.net", "verizon.net", "sbcglobal.net", "cox.net", "charter.net", "bellsouth.net", "earthlink.net",
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "yopmail.com",
]);

export function isBusinessEmail(email: string): boolean {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  return !!domain && domain.includes(".") && !FREE_MAIL.has(domain);
}

/** The domain part of an address, lower-cased. */
export const domainOf = (e: string) => e.split("@")[1]?.toLowerCase() ?? "";

/**
 * Pure: which of `emails` an unpaid self-serve workspace may not invite. It may invite addresses at its admin's own
 * email domain (or a subdomain of it). An admin on a personal or free mailbox may only invite themselves.
 */
export function outsideAdminDomain(adminEmail: string, emails: string[]): string[] {
  const own = domainOf(adminEmail);
  if (!isBusinessEmail(adminEmail)) return emails.filter((e) => e.toLowerCase() !== adminEmail.toLowerCase());
  return emails.filter((e) => {
    const d = domainOf(e);
    return d !== own && !d.endsWith(`.${own}`);
  });
}

