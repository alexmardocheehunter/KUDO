"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/Display";
import { trackPublic } from "@/lib/ui/public-track";

type PublicPromo = {
  id: string;
  etablissement: string;
  filiere: string;
  niveau: string;
  annee: string;
  memberCount: number;
  openThreshold: number;
  isOpen: boolean;
  inviteCode: string;
};

async function loadPromos(filters: Record<string, string>): Promise<PublicPromo[]> {
  const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => !!value));
  const response = await fetch(`/api/promos/search?${params.toString()}`, { cache: "no-store" });
  const body = (await response.json()) as PublicPromo[] | { error?: string; message?: string };
  if (!response.ok) throw new Error("message" in body && body.message ? body.message : "La recherche est indisponible pour le moment.");
  return body as PublicPromo[];
}

const label = (p: PublicPromo) => `${p.filiere} ${p.niveau} · ${p.annee}`;

export function PublicPromoSearch() {
  const [promos, setPromos] = useState<PublicPromo[]>([]);
  const [etablissement, setEtablissement] = useState("");
  const [filiere, setFiliere] = useState("");
  const [niveau, setNiveau] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    trackPublic("promo_search");
    loadPromos({}).then((rows) => { if (alive) setPromos(rows); }).catch((e) => { if (alive) setError(e instanceof Error ? e.message : "Recherche indisponible."); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const establishments = useMemo(() => [...new Set(promos.map((p) => p.etablissement))].sort((a, b) => a.localeCompare(b, "fr")), [promos]);
  const programs = useMemo(() => [...new Set(promos.filter((p) => !etablissement || p.etablissement === etablissement).map((p) => p.filiere))].sort((a, b) => a.localeCompare(b, "fr")), [promos, etablissement]);
  const levels = useMemo(() => [...new Set(promos.filter((p) => (!etablissement || p.etablissement === etablissement) && (!filiere || p.filiere === filiere)).map((p) => p.niveau))].sort((a, b) => a.localeCompare(b, "fr")), [promos, etablissement, filiere]);
  const results = promos.filter((p) => (!etablissement || p.etablissement === etablissement) && (!filiere || p.filiere === filiere) && (!niveau || p.niveau === niveau));

  return (
    <div>
      <Card className="space-y-4">
        <label className="block text-[14px] font-medium text-fg">
          Établissement
          <select className="mt-1 block h-12 w-full rounded-[var(--r)] border border-line-strong bg-card px-3 text-[16px] text-fg" value={etablissement} onChange={(e) => { setEtablissement(e.target.value); setFiliere(""); setNiveau(""); }}>
            <option value="">Tous les établissements</option>
            {establishments.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="block text-[14px] font-medium text-fg">
          Filière ou département
          <select className="mt-1 block h-12 w-full rounded-[var(--r)] border border-line-strong bg-card px-3 text-[16px] text-fg" value={filiere} onChange={(e) => { setFiliere(e.target.value); setNiveau(""); }}>
            <option value="">Toutes les filières</option>
            {programs.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="block text-[14px] font-medium text-fg">
          Niveau
          <select className="mt-1 block h-12 w-full rounded-[var(--r)] border border-line-strong bg-card px-3 text-[16px] text-fg" value={niveau} onChange={(e) => setNiveau(e.target.value)}>
            <option value="">Tous les niveaux</option>
            {levels.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      </Card>

      <section className="mt-6 space-y-3" aria-live="polite">
        {loading && <p className="py-5 text-center text-muted">Chargement des promotions…</p>}
        {error && <Card><p role="alert" className="text-[15px] text-danger">{error}</p></Card>}
        {!loading && !error && results.length === 0 && (
          <Card>
            <p className="text-[18px] text-fg-strong">Tu ne trouves pas ta promotion ?</p>
            <p className="mt-2 text-[15px] text-muted">Tu peux demander sa création sur Kudo.</p>
            <Link className="fl-link mt-3 inline-flex min-h-11 items-center text-[16px]" href="/creer-promotion">Demander la création de ma promotion →</Link>
          </Card>
        )}
        {results.map((promo) => {
          const missing = Math.max(0, promo.openThreshold - promo.memberCount);
          return (
            <Card key={promo.id} className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[18px] font-medium text-fg-strong">{label(promo)}</p>
                <p className="mt-1 text-[14px] text-muted">{promo.etablissement}</p>
                <p className="mt-2 text-[14px] text-fg">{promo.isOpen ? "Communauté ouverte" : `${promo.memberCount}/${promo.openThreshold} membres · encore ${missing} pour commencer`}</p>
              </div>
              <Link className="inline-flex h-11 shrink-0 items-center justify-center rounded-[var(--r)] bg-ink px-5 text-[15px] text-on-ink" href={`/j/${encodeURIComponent(promo.inviteCode)}`}>Rejoindre</Link>
            </Card>
          );
        })}
      </section>
    </div>
  );
}
