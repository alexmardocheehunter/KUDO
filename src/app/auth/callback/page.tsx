import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCallback } from "@/components/app/AuthCallback";

export const metadata: Metadata = { title: "Connexion", robots: { index: false, follow: false } };

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={null}>
      <AuthCallback />
    </Suspense>
  );
}
