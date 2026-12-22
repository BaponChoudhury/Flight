import { afterEach, describe, expect, it, vi } from "vitest";
import { notifyFareRequest } from "@/lib/fare-request-email";
import type { FareQuote, FareRequest } from "@/lib/store";

const quote: FareQuote = {
  id: "q1", created_at: "2026-12-22T10:00:00Z", expires_at: "2026-12-22T10:30:00Z", market: "IN", provider_name: "Cheap Agent",
  booking_url: "https://agent.example/book?x=1", fare_name: "Saver", local_amount: 6100, local_currency: "INR", mid_rate: 0.0094,
  applied_rate: 0.0093, price_gbp: 58, uk_price_gbp: 74, passengers: { adults: 1, children: 0, infants: 0 },
  itinerary: { origin: "DEL", dest: "GAU", date: "2027-01-10", carrier: "6E", flightNumber: "201", flights: ["6E201"] },
};
const request: FareRequest = { id: "fr_1", quote_id: "q1", created_at: "2026-12-22T10:05:00Z", status: "new", contact: { name: "Asha Rao", email: "asha@example.com", phone: "+44 7700 900123" }, notes: null };

describe("booking request emails", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("emails admin (with market and seller) and the customer (without)", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "Fly To Roots <alerts@example.com>");
    vi.stubEnv("ADMIN_EMAIL", "owner@example.com, ops@example.com");
    const sent: { to: string[]; subject: string; text: string; headers?: unknown }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response("{}", { status: 200 });
    });
    expect(await notifyFareRequest(request, quote)).toEqual({ admin: "sent", customer: "sent" });
    const admin = sent.find((m) => m.to.includes("owner@example.com"))!;
    expect(admin.to).toEqual(["owner@example.com", "ops@example.com"]);
    expect(admin.subject).toBe("New booking request: DEL → GAU Sun, 10 Jan 2027, £58.00 (1 adult)");
    expect(admin.text).toContain("Phone: +44 7700 900123");
    expect(admin.text).toContain("Market: IN");
    expect(admin.text).toContain("https://agent.example/book?x=1");
    expect(admin.headers).toBeUndefined(); // transactional: no unsubscribe headers
    const customer = sent.find((m) => m.to[0] === "asha@example.com")!;
    expect(customer.text).toContain("£58.00");
    expect(customer.text).not.toContain("Cheap Agent");
    expect(customer.text).not.toContain("agent.example");
  });

  it("says why nothing was sent, and never throws", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    expect((await notifyFareRequest(request, quote)).admin).toMatch(/RESEND_API_KEY/);
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "x <a@example.com>");
    vi.stubEnv("ADMIN_EMAIL", "");
    vi.stubGlobal("fetch", async () => new Response("bad", { status: 422 }));
    const r = await notifyFareRequest(request, quote);
    expect(r.admin).toMatch(/ADMIN_EMAIL/);
    expect(r.customer).toMatch(/failed: Resend returned HTTP 422/);
  });
});
