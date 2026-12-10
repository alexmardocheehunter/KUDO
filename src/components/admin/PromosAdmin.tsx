"use client";

import { useState } from "react";
import type { AdminMember, AdminPromoRow, PromoScope } from "@/lib/contracts/types";
import { friendlyError } from "@/lib/api";
import { adminCreatePromo, adminInviteLink, adminListPromos, adminPromoMembers, adminRemoveAmbassador, adminSetAmbassador, adminUpdatePromo } from "@/lib/api/admin";
import { Button } from "@/components/ui/Button";
import { Avatar, Card, EmptyState, ErrorState, Pill, ScoreBar, SectionLabel, Skeleton } from "@/components/ui/Display";
import { Segmented } from "@/components/ui/Form";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { shortDate } from "@/lib/ui/format";
import { copyText } from "@/lib/ui/share";
import { NumberInput, TextInput } from "./fields";
import { AdminTitle, useAdmin } from "./AdminShell";

const SCOPES: Array<{ value: PromoScope; label: string }> = [
  { value: "promo", label: "Communauté seule" },
  { value: "filiere", label: "Filière" },
  { value: "etablissement", label: "Établissement" },
];

function Members({ promo, onChanged }: { promo: AdminPromoRow; onChanged: () => void }) {
  const toast = useToast();
  const members = useAsync(() => adminPromoMembers(promo.id), `members-${promo.id}`);
  const [busy, setBusy] = useState<string | null>(null);

  async function setRole(m: AdminMember, ambassador: boolean) {
    setBusy(m.userId);
    try {
      if (ambassador) await adminSetAmbassador(promo.id, m.userId);
      else await adminRemoveAmbassador(promo.id, m.userId);
      toast(ambassador ? `${m.displayName} est maintenant ambassadeur de la communauté` : "Rôle retiré");
      members.reload();
      onChanged();
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  if (members.error && !members.data) return <ErrorState message={friendlyError(members.error)} onRetry={members.reload} />;
  if (!members.data) return <Skeleton className="h-40 rounded-[14px]" />;
  if (members.data.length === 0) return <p className="text-[15px] text-muted">Aucun inscrit pour l&apos;instant.</p>;

  return (
    <ul className="divide-y divide-line rounded-[14px] border border-line">
      {members.data.map((m) => (
        <li key={m.userId} className="flex items-center gap-3 px-3 py-2">
          <Avatar name={m.displayName} photoUrl={m.photoUrl} size={36} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-medium text-fg">
              {m.displayName}
              {m.status === "removed" && <span className="ml-2 text-[13px] font-normal text-danger">retiré</span>}
              {m.status === "quarantined" && <span className="ml-2 text-[13px] font-normal text-muted">en vérification</span>}
            </p>
            <p className="text-[13px] text-muted">Inscrit le {shortDate(m.joinedAt)}</p>
          </div>
          {m.role === "ambassador" ? (
            <>
              <Pill tone="accent" className="hidden sm:inline-flex">
                Ambassadeur
              </Pill>
              <Button variant="ghost" size="sm" loading={busy === m.userId} onClick={() => setRole(m, false)}>
                Retirer le rôle
              </Button>
            </>
          ) : (
            <Button variant="secondary" size="sm" loading={busy === m.userId} onClick={() => setRole(m, true)}>
              Nommer ambassadeur
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function PromoDetail({ promo, onSaved, onRefresh }: { promo: AdminPromoRow; onSaved: (p: AdminPromoRow) => void; onRefresh: () => void }) {
  const toast = useToast();
  const [threshold, setThreshold] = useState(promo.openThreshold);
  const [scope, setScope] = useState<PromoScope>(promo.scope);
  const [saving, setSaving] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const dirty = threshold !== promo.openThreshold || scope !== promo.scope;

  async function save() {
    if (!Number.isFinite(threshold) || threshold < 1) {
      toast("Le seuil doit être d'au moins 1");
      return;
    }
    setSaving(true);
    try {
      onSaved(await adminUpdatePromo(promo.id, { openThreshold: threshold, scope }));
      toast("Communauté mise à jour");
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  async function makeLink() {
    try {
      const { url } = await adminInviteLink(promo.id);
      setLink(url);
      const r = await copyText(url);
      toast(r === "copied" ? "Lien copié" : "Lien prêt");
    } catch (e) {
      toast(friendlyError(e));
    }
  }

  return (
    <div className="a-fade mt-4 grid gap-6 border-t border-line pt-4 lg:grid-cols-[320px_1fr]">
      <div className="space-y-4">
        <NumberInput label="Seuil d'ouverture" suffix="inscrits" min={1} value={threshold} onChange={setThreshold} hint="Nombre de membres actifs pour ouvrir les sondages." />
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-muted">Niveau d&apos;ouverture</p>
          <Segmented<PromoScope> label="Niveau d'ouverture" size="sm" value={scope} onChange={setScope} options={SCOPES} />
          <p className="mt-1 text-[12px] leading-snug text-muted">Élargir fait apparaître des membres de la filière ou de l&apos;établissement.</p>
        </div>
        <Button variant="primary" size="md" disabled={!dirty} loading={saving} onClick={save}>
          Enregistrer
        </Button>

        <div className="border-t border-line pt-4">
          <Button variant="secondary" size="md" icon="link" onClick={makeLink}>
            Lien d&apos;invitation
          </Button>
          {link && <p className="mt-2 text-[14px] break-all text-fg">{link}</p>}
        </div>
      </div>

      <div>
        <SectionLabel className="mb-2">Membres</SectionLabel>
        <Members promo={promo} onChanged={onRefresh} />
      </div>
    </div>
  );
}

function CreatePromo({ onCreated }: { onCreated: (p: AdminPromoRow) => void }) {
  const toast = useToast();
  const [f, setF] = useState({ etablissement: "", filiere: "", niveau: "", annee: "2026-2027", openThreshold: 20 });
  const [busy, setBusy] = useState(false);
  const ready = f.etablissement.trim() && f.filiere.trim() && f.niveau.trim() && f.annee.trim() && f.openThreshold >= 1;

  async function submit() {
    setBusy(true);
    try {
      const row = await adminCreatePromo({
        etablissement: f.etablissement.trim(),
        filiere: f.filiere.trim(),
        niveau: f.niveau.trim(),
        annee: f.annee.trim(),
        openThreshold: f.openThreshold,
      });
      onCreated(row);
      setF({ etablissement: "", filiere: "", niveau: "", annee: f.annee, openThreshold: f.openThreshold });
      toast("Communauté créée");
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <SectionLabel className="mb-3">Créer une communauté</SectionLabel>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <TextInput label="Établissement" placeholder="Université FHB" value={f.etablissement} onChange={(e) => setF({ ...f, etablissement: e.target.value })} />
        <TextInput label="Filière" placeholder="Droit" value={f.filiere} onChange={(e) => setF({ ...f, filiere: e.target.value })} />
        <TextInput label="Niveau" placeholder="L3" value={f.niveau} onChange={(e) => setF({ ...f, niveau: e.target.value })} />
        <TextInput label="Année" placeholder="2026-2027" value={f.annee} onChange={(e) => setF({ ...f, annee: e.target.value })} />
        <NumberInput label="Seuil" min={1} value={f.openThreshold} onChange={(v) => setF({ ...f, openThreshold: v })} />
      </div>
      <div className="mt-4">
        <Button variant="primary" size="md" icon="plus" disabled={!ready} loading={busy} onClick={submit}>
          Créer la communauté
        </Button>
      </div>
    </Card>
  );
}

/** SPEC : après 7 jours sous le seuil, on propose d'élargir la communauté au niveau filière ou établissement. */
const WIDEN_AFTER_DAYS = 7;

const SCOPE_RANK: Record<PromoScope, number> = { promo: 0, filiere: 1, etablissement: 2 };

/**
 * Vue de l'ambassadeur : sa communauté seulement, et le niveau d'ouverture seulement (le seuil reste réservé à l'admin).
 * Le back n'autorise l'élargissement que si `suggestWiden` est vrai (communauté restée > 7 jours sous le seuil) ; resserrer reste libre.
 */
function MyPromo() {
  const toast = useToast();
  const { me } = useAdmin();
  const promos = useAsync(() => adminListPromos(), "admin-my-promo");
  const [scope, setScope] = useState<PromoScope | null>(null);
  const [saving, setSaving] = useState(false);
  const promo = promos.data?.[0];
  const canWiden = me.promo?.suggestWiden === true;
  const current = scope ?? promo?.scope ?? "promo";
  const options = SCOPES.filter((o) => canWiden || SCOPE_RANK[o.value] <= SCOPE_RANK[promo?.scope ?? "promo"]);

  async function save() {
    if (!promo) return;
    setSaving(true);
    try {
      const row = await adminUpdatePromo(promo.id, { scope: current });
      promos.mutate(() => [row]);
      setScope(null);
      toast("Niveau d'ouverture mis à jour");
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <AdminTitle title="Ma communauté" subtitle="Le niveau d'ouverture de ta communauté : élargir fait apparaître des membres de la filière ou de l'établissement." />
      {promos.error && !promos.data ? (
        <ErrorState message={friendlyError(promos.error)} onRetry={promos.reload} />
      ) : !promo ? (
        <Skeleton className="h-40 rounded-[var(--r-lg)]" />
      ) : (
        <Card>
          <p className="text-[17px] leading-snug font-bold text-fg">{promo.label}</p>
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
            <Pill tone={promo.isOpen ? "success" : "default"}>{promo.isOpen ? "Ouverte" : "Fermée"}</Pill>
            <span className="fl-tabular">
              {promo.memberCount} / {promo.openThreshold} inscrits
            </span>
          </p>
          <ScoreBar value={promo.memberCount} max={promo.openThreshold} className="mt-3 h-2" label={`${promo.memberCount} inscrits sur ${promo.openThreshold}`} />
          <div className="mt-5">
            <p className="mb-1.5 text-[13px] font-medium text-muted">Niveau d&apos;ouverture</p>
            {options.length > 1 ? (
              <Segmented<PromoScope> label="Niveau d'ouverture" size="sm" value={current} onChange={setScope} options={options} />
            ) : (
              <Pill>{SCOPES.find((o) => o.value === promo.scope)?.label ?? promo.scope}</Pill>
            )}
            <p className="mt-2 text-[14px] leading-snug text-muted">
              {canWiden
                ? "Ta communauté est restée plus de 7 jours sous le seuil : tu peux l'ouvrir à la filière ou à l'établissement. Deux communautés ne se voient que si les deux ont élargi."
                : "Tu pourras ouvrir ta communauté à la filière ou à l'établissement si elle reste plus de 7 jours sous le seuil."}
            </p>
          </div>
          {options.length > 1 && (
            <div className="mt-4">
              <Button variant="primary" size="md" disabled={current === promo.scope} loading={saving} onClick={save}>
                Enregistrer
              </Button>
            </div>
          )}
        </Card>
      )}
    </>
  );
}

export function PromosAdmin() {
  const { isAdmin } = useAdmin();
  return isAdmin ? <AllPromos /> : <MyPromo />;
}

function AllPromos() {
  const promos = useAsync(() => adminListPromos(), "admin-promos");
  const [openId, setOpenId] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const replace = (p: AdminPromoRow) => promos.mutate((cur) => cur?.map((x) => (x.id === p.id ? p : x)));

  return (
    <>
      <AdminTitle title="Communautés" subtitle="Seuils d'ouverture, niveau d'ouverture et ambassadeurs de communauté." />

      <CreatePromo onCreated={(p) => promos.mutate((cur) => [p, ...(cur ?? [])])} />

      <div className="mt-8">
        {promos.error && !promos.data ? (
          <ErrorState message={friendlyError(promos.error)} onRetry={promos.reload} />
        ) : !promos.data ? (
          <div className="space-y-2" aria-busy="true" aria-label="Chargement">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-24 rounded-[var(--r-lg)]" />
            ))}
          </div>
        ) : promos.data.length === 0 ? (
          <EmptyState icon="building" title="Aucune communauté">
            Crée la première communauté pour générer un lien d&apos;invitation.
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {promos.data.map((p) => {
              const open = openId === p.id;
              return (
                <li key={p.id}>
                  <Card>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                      <div className="min-w-0 flex-1 basis-60">
                        <p className="text-[17px] leading-snug font-bold text-fg">{p.label}</p>
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
                          <Pill tone={p.isOpen ? "success" : "default"}>{p.isOpen ? "Ouverte" : "Fermée"}</Pill>
                          <Pill>{SCOPES.find((s) => s.value === p.scope)?.label ?? p.scope}</Pill>

                          <span>{p.ambassadorName ? `Ambassadeur : ${p.ambassadorName}` : "Pas d'ambassadeur"}</span>
                        </p>
                        {!p.isOpen && p.scope === "promo" && now - new Date(p.createdAt).getTime() > WIDEN_AFTER_DAYS * 86_400_000 && (
                          <p className="mt-1.5 text-[13px] leading-snug text-fg">
                            Sous le seuil depuis plus de {WIDEN_AFTER_DAYS} jours : propose d&apos;élargir à la filière ou à l&apos;établissement (« Gérer »).
                          </p>
                        )}
                      </div>
                      <div className="w-40 shrink-0">
                        <p className="fl-tabular text-[15px] font-bold text-fg">
                          {p.memberCount}
                          <span className="font-normal text-muted"> / {p.openThreshold}</span>
                        </p>
                        <ScoreBar value={p.memberCount} max={p.openThreshold} className="mt-1.5 h-2" label={`${p.memberCount} inscrits sur ${p.openThreshold}`} />
                      </div>
                      <Button
                        variant={open ? "primary" : "secondary"}
                        size="md"
                        aria-expanded={open}
                        onClick={() => setOpenId(open ? null : p.id)}
                      >
                        {open ? "Fermer" : "Gérer"}
                      </Button>
                    </div>
                    {open && <PromoDetail promo={p} onSaved={replace} onRefresh={promos.reload} />}
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
