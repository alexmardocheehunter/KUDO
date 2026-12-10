import QRCode from "qrcode";
import { route } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** QR public unique : son URL dépend de NEXT_PUBLIC_SITE_URL et pointe toujours vers la découverte. */
export const GET = route(async (_req, _ctx, deps) => {
  const url = new URL("/decouvrir?source=public_qr", `${deps.config.siteUrl}/`).toString();
  const svg = await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 1, width: 280 });
  return new Response(svg, {
    headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=3600, s-maxage=86400" },
  });
});
