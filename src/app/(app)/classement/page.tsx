import type { Metadata } from "next";
import { LeaderboardScreen } from "@/components/app/LeaderboardScreen";

export const metadata: Metadata = { title: "Classement" };

export default function LeaderboardPage() {
  return <LeaderboardScreen />;
}
