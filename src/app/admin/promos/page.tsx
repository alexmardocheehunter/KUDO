import type { Metadata } from "next";
import { PromosAdmin } from "@/components/admin/PromosAdmin";

export const metadata: Metadata = { title: "Promos" };

export default function AdminPromosPage() {
  return <PromosAdmin />;
}
