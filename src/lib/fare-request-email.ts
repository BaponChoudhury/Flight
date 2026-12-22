// Emails sent when a customer asks us to book a lower price: an alert to admin (ADMIN_EMAIL, one or
// more addresses separated by commas) and a confirmation to the customer. Both go through Resend, like
// the follow-up emails, so they need RESEND_API_KEY and EMAIL_FROM too.

import type { FareQuote, FareRequest } from "@/lib/store";
import type { BookingKey } from "@/lib/types";
import { emailConfigured, sendEmail, siteUrl } from "@/lib/followups";

export const adminEmails = () =>
  (process.env.ADMIN_EMAIL ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e));

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const gbp = (n: number) => `£${n.toFixed(2)}`;
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function trip(q: FareQuote): { route: string; lines: string[] } {
  const k = q.itinerary as Partial<BookingKey> | null;
  if (!k?.origin || !k.dest) return { route: "trip", lines: [] };
  const flights = (f?: string[], first?: string | null, num?: string | null) => (f?.length ? f.join(", ") : `${first ?? ""}${num ?? ""}`);
  const lines = [`Out: ${k.origin} → ${k.dest}, ${k.date ? day(k.date) : "date unknown"} (${flights(k.flights, k.carrier, k.flightNumber)})`];
  if (k.ret) lines.push(`Back: ${k.dest} → ${k.origin}, ${day(k.ret.date)} (${flights(k.ret.flights, k.ret.carrier, k.ret.flightNumber)})`);
  return { route: `${k.origin} → ${k.dest}${k.date ? ` ${day(k.date)}` : ""}`, lines };
}

const pax = (q: FareQuote) => {
  const p = q.passengers;
  return [`${p.adults} adult${p.adults === 1 ? "" : "s"}`, p.children && `${p.children} child${p.children === 1 ? "" : "ren"}`, p.infants && `${p.infants} infant${p.infants === 1 ? "" : "s"}`].filter(Boolean).join(", ");
};

const page = (title: string, body: string) => `<!doctype html><html><body style="margin:0;background:#f3f6fb;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#121c47;color:#ffffff;padding:20px 24px;font-size:18px;font-weight:bold">Fly To Roots</td></tr>
<tr><td style="padding:24px"><h1 style="margin:0 0 12px;font-size:20px">${esc(title)}</h1>${body}</td></tr>
</table></td></tr></table></body></html>`;

const rows = (pairs: [string, string][]) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.5">${pairs
    .map(([k, v]) => `<tr><td style="padding:3px 12px 3px 0;color:#64748b;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:3px 0">${esc(v)}</td></tr>`)
    .join("")}</table>`;

/** Everything admin needs to book it, including the hidden market and seller. */
export function renderAdminEmail(r: FareRequest, q: FareQuote) {
  const t = trip(q);
  const subject = `New booking request: ${t.route}, ${gbp(q.price_gbp)} (${pax(q)})`;
  const pairs: [string, string][] = [
    ["Customer", r.contact.name],
    ["Email", r.contact.email],
    ["Phone", r.contact.phone],
    ...(r.notes ? ([["Notes", r.notes]] as [string, string][]) : []),
    ...t.lines.map((l, i) => [i === 0 ? "Flights" : "", l] as [string, string]),
    ["Passengers", pax(q)],
    ["Our price", gbp(q.price_gbp)],
    ...(q.uk_price_gbp != null ? ([["UK price", `${gbp(q.uk_price_gbp)} (saving ${gbp(q.uk_price_gbp - q.price_gbp)})`]] as [string, string][]) : []),
    ["Market", q.market],
    ["Seller", `${q.provider_name}${q.fare_name ? ` · ${q.fare_name}` : ""}`],
    ["Local price", `${q.local_currency} ${q.local_amount.toFixed(2)}`],
    ["Quote valid until", new Date(q.expires_at).toLocaleString("en-GB", { timeZone: "Europe/London" })],
    ["Request ID", r.id],
  ];
  const admin = `${siteUrl()}/admin`;
  const html = page(
    subject,
    `${rows(pairs)}
<p style="margin:16px 0 0"><a href="${esc(q.booking_url)}" style="background:#2449e0;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:9px 14px;border-radius:8px;display:inline-block">Open the seller's booking page</a></p>
<p style="margin:12px 0 0;font-size:13px;color:#64748b">Check the price is still available before you contact the customer. All requests: <a href="${esc(admin)}">${esc(admin)}</a></p>`,
  );
  const text = [subject, "", ...pairs.map(([k, v]) => `${k ? `${k}: ` : "  "}${v}`), "", `Seller's booking page: ${q.booking_url}`, `Admin: ${admin}`].join("\n");
  return { subject, html, text };
}

/** The customer's confirmation: no market or seller details. */
export function renderCustomerEmail(r: FareRequest, q: FareQuote) {
  const t = trip(q);
  const subject = `We've got your booking request: ${t.route}`;
  const first = r.contact.name.split(/\s+/)[0];
  const intro = `Thanks ${first}. We've received your request to book this trip for ${gbp(q.price_gbp)} (${pax(q)}). We'll check the price is still available and contact you by email or phone to confirm. You haven't been charged anything.`;
  const html = page(
    subject,
    `<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${esc(intro)}</p>${rows([...t.lines.map((l, i) => [i === 0 ? "Flights" : "", l] as [string, string]), ["Price quoted", gbp(q.price_gbp)], ["Reference", r.id]])}
<p style="margin:16px 0 0;font-size:13px;color:#64748b">Prices can change until a ticket is issued. If it's gone up, we'll tell you before booking anything.</p>`,
  );
  const text = [subject, "", intro, "", ...t.lines, `Price quoted: ${gbp(q.price_gbp)}`, `Reference: ${r.id}`, "", "Prices can change until a ticket is issued. If it's gone up, we'll tell you before booking anything."].join("\n");
  return { subject, html, text };
}

/** Sends both emails; never throws (the request is already saved). Returns what happened, for logs. */
export async function notifyFareRequest(r: FareRequest, q: FareQuote): Promise<{ admin: string; customer: string }> {
  if (!emailConfigured()) return { admin: "skipped: RESEND_API_KEY / EMAIL_FROM not set", customer: "skipped" };
  const result = { admin: "skipped: ADMIN_EMAIL not set", customer: "sent" };
  const admins = adminEmails();
  const jobs: Promise<void>[] = [];
  if (admins.length)
    jobs.push(
      sendEmail(admins, renderAdminEmail(r, q))
        .then(() => void (result.admin = "sent"))
        .catch((e) => void (result.admin = `failed: ${(e as Error).message}`)),
    );
  jobs.push(sendEmail(r.contact.email, renderCustomerEmail(r, q)).catch((e) => void (result.customer = `failed: ${(e as Error).message}`)));
  await Promise.all(jobs);
  return result;
}
