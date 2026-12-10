"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Display";
import { TextField } from "@/components/ui/Form";

function extractInviteCode(value: string): string {
  const input = value.trim();
  if (/^[A-Za-z0-9]{3,32}$/.test(input)) return input;
  try {
    const url = new URL(input);
    return url.pathname.match(/^\/j\/([A-Za-z0-9]{3,32})\/?$/)?.[1] ?? "";
  } catch {
    return "";
  }
}

export function PromoInviteLinkForm() {
  const router = useRouter();
  const [link, setLink] = useState("");
  const code = extractInviteCode(link);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code) router.push(`/j/${encodeURIComponent(code)}`);
  }

  return (
    <Card>
      <form onSubmit={onSubmit} className="space-y-3">
        <TextField
          label="Tu as déjà un lien d’invitation ?"
          placeholder="Colle le lien ou le code de ta promo"
          value={link}
          onChange={(event) => setLink(event.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          hint="Tu peux rejoindre même si tu n’as encore aucun compte Kudo."
        />
        <Button type="submit" variant="secondary" size="lg" fullWidth disabled={!code}>
          Continuer avec ce lien
        </Button>
      </form>
    </Card>
  );
}
