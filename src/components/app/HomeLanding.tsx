"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { API_MOCKS, getMe } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Display";
import { TextField } from "@/components/ui/Form";
import { KudoLogo } from "@/components/ui/Brand";
import { Icon } from "@/components/ui/Icon";
import { AuthErrorNotice } from "./AuthReturn";

/** Extrait le code d'un lien collé (« https://…/j/ab12 ») ou d'un code seul. */
function extractCode(input: string): string {
  const m = input.trim().match(/\/j\/([A-Za-z0-9_-]+)/);
  return (m ? m[1] : input.trim()).replace(/[^A-Za-z0-9_-]/g, "");
}

/**
 * Page d'entrée sans lien : la session fait la reconnexion (joueur déjà inscrit → sondage).
 * Sinon on explique le jeu et on demande le lien de ta communauté.
 */
export function HomeLanding() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let alive = true;
    getMe().then(
      () => alive && router.replace("/sondage"),
      () => alive && setChecking(false),
    );
    return () => {
      alive = false;
    };
  }, [router]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const c = extractCode(code);
    if (c) router.push(`/j/${c}`);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col px-5 pt-10 pb-8">
      <AuthErrorNotice className="mb-6" />
      <div className="flex items-center">
        <KudoLogo size={52} animate rings />
      </div>

      <div className="a-rise a-stagger mt-9" style={{ "--i": 6 } as CSSProperties}>
        <h1 className="text-[44px] leading-[48px] text-balance text-fg-strong">
          La hype se <em>vote</em> ici.
        </h1>
        <p className="mt-4 text-[17px] leading-[26px] text-fg">
          Tu votes pour des prénoms de ta communauté, tu reçois des Kudos, tu les partages en statut. Que du positif, entre personnes de 18 ans et plus.
        </p>
      </div>

      <ul className="mt-8 space-y-3">
        {[
          ["users", "Ta communauté, rien que ta communauté"],
          ["shield", "Vote 100 % anonyme"],
          ["flame", "Aucun texte libre : que du positif"],
        ].map(([icon, label], i) => (
          <li key={label} className="a-rise a-stagger flex items-center gap-3 text-[17px] text-fg" style={{ "--i": i + 2 } as CSSProperties}>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-[var(--r)] bg-tint text-acc-text">
              <Icon name={icon as "users" | "shield" | "flame"} size={19} />
            </span>
            {label}
          </li>
        ))}
      </ul>

      <Card className="mt-10">
        <form onSubmit={onSubmit} className="space-y-3" aria-busy={checking}>
          <TextField
            label="Le lien de ta communauté"
            placeholder="Colle le lien ou le code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            hint="Demande-le à ton ambassadeur ou à un membre."
          />
          <Button type="submit" variant="primary" size="lg" fullWidth disabled={!extractCode(code)}>
            Rejoindre ma communauté
          </Button>
        </form>
      </Card>

      {API_MOCKS && (
        <Card className="mt-4">
          <p className="fl-label">Mode démo</p>
          <p className="mt-1 text-[14px] text-muted">Données simulées, aucun serveur. Deux communautés d&apos;essai :</p>
          <div className="mt-3 flex flex-col gap-2">
            <Link className="fl-link text-[16px]" href="/j/fhb-droit-l3">
              Université FHB · Droit · L3 : 17/20 (communauté fermée)
            </Link>
            <Link className="fl-link text-[16px]" href="/j/esatic-rt-l3">
              ESATIC · Réseaux &amp; Télécoms · L3 : communauté ouverte
            </Link>
            <a className="fl-link text-[16px]" href="/galerie/index.html" target="_blank" rel="noreferrer">
              Voir la galerie des 39 écrans ↗
            </a>
          </div>
        </Card>
      )}

      <footer className="mt-auto pt-10 text-[13px] leading-relaxed text-muted">
        <nav aria-label="Informations légales" className="flex flex-wrap gap-x-4">
          {/* Cibles tactiles de 44 px de haut (le soulignement d'accent reste sur le texte). */}
          <Link href="/conditions" className="fl-link inline-flex min-h-11 items-center">Conditions</Link>
          <Link href="/confidentialite" className="fl-link inline-flex min-h-11 items-center">Confidentialité</Link>
          <Link href="/suppression-donnees" className="fl-link inline-flex min-h-11 items-center">Suppression des données</Link>
        </nav>
      </footer>
    </main>
  );
}
