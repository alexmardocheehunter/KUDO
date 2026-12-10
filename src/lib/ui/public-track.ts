export type PublicEvent = "landing_view" | "promo_join_intent" | "promo_create_intent" | "promo_search" | "public_qr_open" | "promo_request_started";

export function trackPublic(event: PublicEvent): void {
  if (typeof window === "undefined") return;
  void fetch("/api/public-events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event }),
    keepalive: true,
  }).catch(() => {});
}
