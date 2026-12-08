import type { Metadata } from "next";
import { QuestionsAdmin } from "@/components/admin/QuestionsAdmin";

export const metadata: Metadata = { title: "Questions" };

export default function AdminQuestionsPage() {
  return <QuestionsAdmin />;
}
