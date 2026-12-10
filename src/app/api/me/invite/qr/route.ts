import QRCode from "qrcode";
import { requireUser, route } from "@/lib/server/http";
import { discoveryReferralUrl, inviteUrl } from "@/lib/server/mappers";
import { newVisitorId, readVisitorId, visitorSetCookie } from "@/lib/server/visitor";

export const dynamic = "force-dynamic";

/** Le QR personnel est généré localement à partir du même lien que le bouton de partage. */
export const GET = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  const cookieVisitor = readVisitorId(req);
  const visitor = cookieVisitor ?? newVisitorId();
  const invite = await deps.db.rpc<{ code: string; promo: unknown | null }>("fl_get_personal_invite", { p_user: user.id, p_visitor: visitor });
  const url = invite.promo ? inviteUrl(deps.config.siteUrl, invite.code) : discoveryReferralUrl(deps.config.siteUrl, invite.code);
  if (invite.promo) await deps.db.rpc("fl_record_event", { p_user: user.id, p_visitor: null, p_event: "personal_qr_open" });
  else {
    await deps.db.rpc("fl_record_discovery_qr_open", { p_user: user.id, p_visitor: visitor });
  }
  const svg = await QRCode.toString(url, {
    type: "svg", errorCorrectionLevel: "M", margin: 1, width: 280,
  });
  const headers = new Headers({ "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "private, no-store" });
  if (!cookieVisitor) headers.set("Set-Cookie", visitorSetCookie(visitor, deps.config));
  return new Response(svg, { headers });
});
