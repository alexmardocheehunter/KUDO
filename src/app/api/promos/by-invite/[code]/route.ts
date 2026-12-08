import { NextResponse } from "next/server";
import type { PromoPublic } from "@/lib/contracts/types";
import { errorBody } from "@/lib/server/errors";
import { json, parseParam, rateLimit, route } from "@/lib/server/http";
import { inviteCodeSchema } from "@/lib/server/schemas";
import { isPreviewBot, newVisitorId, readVisitorId, visitorSetCookie } from "@/lib/server/visitor";

/**
 * Public. Enregistre `invite_click` (une fois par visiteur et par lien) et pose le cookie `fl_vid`.
 * `?preview=1` (rendu serveur du front : aperçus de lien) et les robots d'aperçu ne comptent pas.
 */
export const GET = route<{ params: Promise<{ code: string }> }>(async (req, { params }, deps) => {
  const { code } = await params;
  const parsed = inviteCodeSchema.safeParse(code);
  if (!parsed.success) return NextResponse.json(errorBody("not_found", "Lien d'invitation inconnu."), { status: 404 });

  await rateLimit(deps, req, { name: "invite-lookup", limit: 300, windowSeconds: 600 }, { ip: true });

  const preview = new URL(req.url).searchParams.get("preview") === "1";
  const counts = !preview && !isPreviewBot(req);
  let visitor = readVisitorId(req);
  const issueCookie = counts && !visitor;
  if (issueCookie) visitor = newVisitorId();

  const promo = await deps.db.rpc<PromoPublic>("fl_promo_by_invite", {
    p_code: parseParam(inviteCodeSchema, code, "code"),
    p_visitor: counts ? visitor : null,
    p_is_bot: !counts,
  });
  return json(promo, 200, issueCookie && visitor ? { "Set-Cookie": visitorSetCookie(visitor, deps.config) } : {});
});
