import type { Metadata } from "next";
import { SettingsAdmin } from "@/components/admin/SettingsAdmin";

export const metadata: Metadata = { title: "Réglages" };

export default function AdminSettingsPage() {
  return <SettingsAdmin />;
}
