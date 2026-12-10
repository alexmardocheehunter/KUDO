"use client";

import { useEffect } from "react";
import { trackPublic } from "@/lib/ui/public-track";

export function PublicTracking() {
  useEffect(() => {
    trackPublic("landing_view");
    if (new URLSearchParams(window.location.search).get("source") === "public_qr") trackPublic("public_qr_open");
  }, []);
  return null;
}
