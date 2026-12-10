import type { Metadata } from "next";
import { JournalAdmin } from "@/components/admin/JournalAdmin";

export const metadata: Metadata = { title: "Journal" };

export default function AdminJournalPage() {
  return <JournalAdmin />;
}
