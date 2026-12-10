"use client";

import { useState, type ReactNode } from "react";
import type { AdminSettings } from "@/lib/contracts/types";
import { friendlyError } from "@/lib/api";
import { adminAddForbiddenName, adminForbiddenNames, adminGetSettings, adminPatchSettings } from "@/lib/api/admin";
import { Button } from "@/components/ui/Button";
import { Card, ErrorState, SectionLabel, Skeleton } from "@/components/ui/Display";
import { Switch } from "@/components/ui/Form";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { NumberInput, TextInput } from "./fields";
import { AdminOnly, AdminTitle } from "./AdminShell";

type NumKey = {
  [K in keyof AdminSettings]-?: NonNullable<AdminSettings[K]> extends number ? K : never;
}[keyof AdminSettings];
type BoolKey = {
  [K in keyof AdminSettings]-?: NonNullable<AdminSettings[K]> extends boolean ? K : never;
}[keyof AdminSettings];

interface NumDef {
  key: NumKey;
  label: string;
  hint: string;
  suffix?: string;
  min?: number;
  max?: number;
}
interface BoolDef {
  key: BoolKey;
  label: string;
  hint: string;
}

const GROUPS: Array<{ title: string; nums: NumDef[]; bools: BoolDef[] }> = [
  {
    title: "Ouverture et sessions",
    nums: [
      { key: "openThreshold", label: "Seuil d'ouverture par défaut", hint: "Membres actifs requis pour ouvrir une communauté.", suffix: "membres", min: 2, max: 10000 },
      { key: "questionsPerSession", label: "Questions par session", hint: "Nombre de questions avant la pause.", suffix: "questions", min: 1, max: 50 },
      { key: "pauseMinutes", label: "Durée de la pause", hint: "Attente avant la session suivante. Inviter ne la raccourcit pas.", suffix: "min", min: 0, max: 10080 },
      { key: "widenAfterDays", label: "Proposer d'élargir après", hint: "Jours sous le seuil avant de proposer d'élargir la communauté.", suffix: "jours", min: 1, max: 365 },
    ],
    bools: [],
  },
  {
    title: "Anonymat et modération",
    nums: [
      {
        key: "reportsBeforeRemoval",
        label: "Signaleurs distincts avant vérification",
        hint: "Comptes de 48 h ou plus. Le profil est mis en vérification pendant 24 h, sans suppression.",
        min: 1,
        max: 50,
      },
    ],
    bools: [],
  },
  {
    title: "Livraison des Kudos",
    nums: [
      { key: "flameDeliveryDelayHoursMin", label: "Délai minimum", hint: "Les Kudos arrivent par lots, pas en direct. Au moins 1 h : jamais en direct.", suffix: "h", min: 1, max: 72 },
      { key: "flameDeliveryDelayHoursMax", label: "Délai maximum", hint: "Après ce délai, le Kudo est livré. Au moins le délai minimum.", suffix: "h", min: 1, max: 72 },
      { key: "flameBatchMinutes", label: "Grille de lots", hint: "Les Kudos tombent sur des créneaux communs. Au moins 15 min.", suffix: "min", min: 15, max: 1440 },
      { key: "minDrawsPerWeek", label: "Apparitions minimales par semaine", hint: "Équité des tirages par membre actif.", suffix: "tirages", min: 0, max: 500 },
    ],
    bools: [{ key: "welcomeFlameEnabled", label: "Kudo de bienvenue", hint: "Un compliment de l'équipe à l'inscription." }],
  },
  {
    title: "Notifications",
    nums: [
      { key: "pushQuietStartHour", label: "Début des heures calmes", hint: "Aucun envoi à partir de cette heure (0-23, heure d'Abidjan).", suffix: "h", min: 0, max: 23 },
      { key: "pushQuietEndHour", label: "Fin des heures calmes", hint: "Les envois reprennent à cette heure (exclue). Début = fin : pas d'heures calmes.", suffix: "h", min: 0, max: 23 },
    ],
    bools: [{ key: "pushFlameEnabled", label: "Notification « Nouveau Kudo »", hint: "Facultative pour les membres. 2 notifications par jour au maximum, texte générique." }],
  },
];

/** Champs du contrat connus de l'écran (le reste tombe dans « Autres paramètres », voir plus bas). */
const KNOWN = new Set<string>(GROUPS.flatMap((g) => [...g.nums.map((n) => n.key), ...g.bools.map((b) => b.key)]));

/** « pushQuietStartHour » -> « push Quiet Start Hour » : libellé de secours pour un champ ajouté par le back après cet écran. */
function humanize(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

function SettingsForm({ initial, onSaved }: { initial: AdminSettings; onSaved: (s: AdminSettings) => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<AdminSettings>(initial);
  const [saving, setSaving] = useState(false);

  const changed = (Object.keys(draft) as Array<keyof AdminSettings>).filter((k) => draft[k] !== initial[k]);
  const outOfRange = GROUPS.flatMap((g) => g.nums).some((n) => {
    const v = draft[n.key];
    return typeof v === "number" && Number.isFinite(v) && ((n.min !== undefined && v < n.min) || (n.max !== undefined && v > n.max));
  });
  const delayOrder =
    typeof draft.flameDeliveryDelayHoursMin === "number" &&
    typeof draft.flameDeliveryDelayHoursMax === "number" &&
    draft.flameDeliveryDelayHoursMax < draft.flameDeliveryDelayHoursMin;
  const invalid = outOfRange || delayOrder || changed.some((k) => typeof draft[k] === "number" && !Number.isFinite(draft[k] as number));
  // Champs présents dans la réponse du back mais inconnus de cet écran : on les expose quand même (rien n'est caché).
  const extraKeys = (Object.keys(draft) as Array<keyof AdminSettings>).filter(
    (k) => !KNOWN.has(k) && (typeof draft[k] === "number" || typeof draft[k] === "boolean"),
  );

  async function save() {
    const patch: Record<string, unknown> = {};
    for (const k of changed) patch[k] = draft[k];
    setSaving(true);
    try {
      onSaved(await adminPatchSettings(patch as Partial<AdminSettings>));
      toast("Réglages enregistrés");
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="space-y-3">
        {GROUPS.map((g) => {
          const nums = g.nums.filter((n) => draft[n.key] !== undefined);
          const bools = g.bools.filter((b) => draft[b.key] !== undefined);
          if (!nums.length && !bools.length) return null;
          return (
            <Card key={g.title}>
              <SectionLabel className="mb-3">{g.title}</SectionLabel>
              <div className="grid gap-4 sm:grid-cols-2">
                {nums.map((n) => (
                  <NumberInput
                    key={n.key}
                    label={n.label}
                    hint={n.hint}
                    suffix={n.suffix}
                    min={n.min ?? 0}
                    max={n.max}
                    value={draft[n.key] as number}
                    onChange={(v) => setDraft({ ...draft, [n.key]: v })}
                  />
                ))}
              </div>
              {bools.length > 0 && (
                <ul className="mt-4 divide-y divide-line">
                  {bools.map((b) => (
                    <li key={b.key} className="flex items-center gap-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-medium text-fg">{b.label}</p>
                        <p className="text-[13px] text-muted">{b.hint}</p>
                      </div>
                      <Switch checked={draft[b.key] as boolean} onChange={(v) => setDraft({ ...draft, [b.key]: v })} label={b.label} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
        {extraKeys.length > 0 && (
          <Card>
            <SectionLabel className="mb-3">Autres paramètres</SectionLabel>
            <div className="grid gap-4 sm:grid-cols-2">
              {extraKeys.map((k) =>
                typeof draft[k] === "number" ? (
                  <NumberInput key={k} label={humanize(k)} hint={`Paramètre « ${k} »`} value={draft[k] as number} onChange={(v) => setDraft({ ...draft, [k]: v })} />
                ) : (
                  <div key={k} className="flex items-center gap-4 sm:col-span-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-medium text-fg">{humanize(k)}</p>
                      <p className="text-[13px] text-muted">Paramètre « {k} »</p>
                    </div>
                    <Switch checked={draft[k] as boolean} onChange={(v) => setDraft({ ...draft, [k]: v })} label={humanize(k)} />
                  </div>
                ),
              )}
            </div>
          </Card>
        )}
      </div>

      <div className="sticky bottom-0 mt-4 flex items-center gap-3 border-t border-line bg-bg/95 py-3 backdrop-blur-sm">
        <Button variant="primary" size="lg" disabled={!changed.length || invalid} loading={saving} onClick={save}>
          Enregistrer
        </Button>
        {changed.length > 0 && (
          <Button variant="ghost" size="md" onClick={() => setDraft(initial)}>
            Annuler les changements
          </Button>
        )}
        <span className={`text-[14px] ${invalid ? "text-danger" : "text-muted"}`} aria-live="polite">
          {invalid
            ? delayOrder
              ? "Le délai maximum doit être au moins égal au délai minimum."
              : "Une valeur est hors des limites autorisées."
            : changed.length > 0
              ? `${changed.length} modification${changed.length > 1 ? "s" : ""}`
              : ""}
        </span>
      </div>
    </>
  );
}

function ForbiddenNames(): ReactNode {
  const toast = useToast();
  const names = useAsync(() => adminForbiddenNames(), "admin-forbidden");
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);

  async function add() {
    const w = word.trim().toLowerCase();
    if (!w) return;
    setBusy(true);
    try {
      const row = await adminAddForbiddenName(w);
      names.mutate((cur) => [...(cur ?? []), row]);
      setWord("");
      toast("Mot ajouté au filtre");
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-3">
      <SectionLabel className="mb-3">Prénoms interdits</SectionLabel>
      <p className="mb-3 text-[14px] leading-snug text-muted">Un prénom qui contient un de ces mots est refusé à l&apos;inscription.</p>
      <form
        className="flex max-w-md items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <div className="min-w-0 flex-1">
          <TextInput label="Nouveau mot" value={word} onChange={(e) => setWord(e.target.value)} maxLength={40} />
        </div>
        <Button type="submit" variant="secondary" size="md" loading={busy} disabled={!word.trim()}>
          Ajouter
        </Button>
      </form>
      <div className="mt-4">
        {names.error && !names.data ? (
          <ErrorState message={friendlyError(names.error)} onRetry={names.reload} />
        ) : !names.data ? (
          <Skeleton className="h-9 w-64 rounded-full" />
        ) : names.data.length === 0 ? (
          <p className="text-[14px] text-muted">Aucun mot pour l&apos;instant.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {names.data.map((n) => (
              <li key={n.id} className="rounded-full border border-line px-3 py-1 text-[14px] text-fg">
                {n.word}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

export function SettingsAdmin() {
  const settings = useAsync(() => adminGetSettings(), "admin-settings");
  return (
    <AdminOnly>
      <AdminTitle title="Réglages" subtitle="Les paramètres du jeu. Les changements s'appliquent tout de suite à toutes les communautés et sont inscrits au journal." />
      {settings.error && !settings.data ? (
        <ErrorState message={friendlyError(settings.error)} onRetry={settings.reload} />
      ) : !settings.data ? (
        <div className="space-y-3" aria-busy="true" aria-label="Chargement">
          <Skeleton className="h-56 rounded-[var(--r-lg)]" />
          <Skeleton className="h-56 rounded-[var(--r-lg)]" />
        </div>
      ) : (
        <SettingsForm key={JSON.stringify(settings.data)} initial={settings.data} onSaved={(s) => settings.mutate(() => s)} />
      )}
      <ForbiddenNames />
    </AdminOnly>
  );
}
