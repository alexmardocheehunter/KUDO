import type { Metadata } from "next";
import { FlamesScreen } from "@/components/app/FlamesScreen";

export const metadata: Metadata = { title: "Mes Kudos" };

export default function FlamesPage() {
  return <FlamesScreen />;
}
