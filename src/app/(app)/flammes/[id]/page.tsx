import type { Metadata } from "next";
import { Suspense } from "react";
import { ScreenSkeleton } from "@/components/app/AppShell";
import { ShareCardScreen } from "@/components/app/ShareCardScreen";

export const metadata: Metadata = { title: "Partager ma flamme" };

async function ShareContent({ params }: { params: PageProps<"/flammes/[id]">["params"] }) {
  const { id } = await params;
  return <ShareCardScreen id={id} />;
}

export default function ShareFlamePage({ params }: PageProps<"/flammes/[id]">) {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <ShareContent params={params} />
    </Suspense>
  );
}
