import type { Metadata } from "next";
import { PromoRequestsAdmin } from "@/components/admin/PromoRequestsAdmin";

export const metadata: Metadata = { title: "Demandes de promotions" };

export default function PromoRequestsAdminPage() {
  return <PromoRequestsAdmin />;
}
