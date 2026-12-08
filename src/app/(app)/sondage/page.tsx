import type { Metadata } from "next";
import { PollScreen } from "@/components/app/PollScreen";

export const metadata: Metadata = { title: "Sondage" };

export default function PollPage() {
  return <PollScreen />;
}
