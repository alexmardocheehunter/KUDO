import type { Metadata } from "next";
import { FlamesScreen } from "@/components/app/FlamesScreen";

export const metadata: Metadata = { title: "Mes flammes" };

export default function FlamesPage() {
  return <FlamesScreen />;
}
