"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties, type FormEvent } from "react";
import type { Gender, PromoPublic } from "@/lib/contracts/types";
import { friendlyError, isApiError, join } from "@/lib/api";
import { ensureAnonymousSession, AuthFlowError } from "@/lib/api/auth";
import { Button, IconButton } from "@/components/ui/Button";
import { Checkbox, ChoiceCards, TextField } from "@/components/ui/Form";

interface Errors {
  name?: string;
  gender?: string;
  adult?: string;
  form?: string;
}

/**
 * Profil rapide : prénom, garçon/fille, case 18 ans. Une seule question, aucun mot de passe.
 * « Commencer » crée le compte anonyme en silence puis appelle `POST /api/join` : le joueur vote tout de suite.
 */
export function ProfileForm({ code, promo }: { code: string; promo: PromoPublic | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [gender, setGender] = useState<Gender | null>(null);
  const [adult, setAdult] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  // Après un premier essai, les erreurs suivent les champs : elles disparaissent dès que la saisie devient valide.
  const trimmed = name.trim();
  const local: Errors = {};
  if (trimmed.length < 2) local.name = "Entre ton prénom (2 lettres minimum).";
  if (!gender) local.gender = "Choisis garçon ou fille : ça sert à te proposer les bonnes questions.";
  if (!adult) local.adult = "Flamme est réservé aux 18 ans et plus : coche la case pour continuer.";
  const errors: Errors = { ...(submitted ? local : {}), ...serverErrors };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setServerErrors({});
    if (Object.keys(local).length > 0 || !gender) return;

    setBusy(true);
    try {
      await ensureAnonymousSession();
      await join({ inviteCode: code, displayName: trimmed, gender, isAdult: adult });
      router.replace("/sondage");
    } catch (err) {
      if (isApiError(err) && err.code === "already_member") {
        router.replace("/sondage");
        return;
      }
      const msg = err instanceof AuthFlowError ? err.message : friendlyError(err);
      if (isApiError(err) && err.code === "name_not_allowed") setServerErrors({ name: msg });
      else if (isApiError(err) && err.code === "adult_required") setServerErrors({ adult: msg });
      else setServerErrors({ form: msg });
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col px-5 pt-4 pb-6">
      <div className="-ml-3 flex items-center">
        <IconButton icon="chevron-left" label="Retour" onClick={() => router.back()} />
      </div>

      <div className="a-rise mt-3">
        <h1 className="text-[34px] leading-[1.1] text-fg">Une seule question avant de jouer</h1>
        {promo && (
          <p className="mt-2 text-[16px] text-muted">
            Tu rejoins <span className="font-medium text-fg">{promo.filiere} {promo.niveau}</span> · {promo.etablissement}
          </p>
        )}
      </div>

      <form onSubmit={onSubmit} noValidate className="a-rise a-stagger mt-8 flex flex-1 flex-col" style={{ "--i": 1 } as CSSProperties}>
        <div className="space-y-6">
          <TextField
            label="Ton prénom"
            placeholder="Ex. Awa"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setServerErrors((s) => ({ ...s, name: undefined, form: undefined }));
            }}
            maxLength={24}
            autoComplete="given-name"
            autoCapitalize="words"
            enterKeyHint="done"
            error={errors.name}
            hint={errors.name ? undefined : "Les autres verront ton prénom et ton initiale. Pas de nom de famille."}
          />
          <ChoiceCards<Gender>
            label="Tu es"
            value={gender}
            onChange={setGender}
            options={[
              { value: "boy", label: "Un garçon" },
              { value: "girl", label: "Une fille" },
            ]}
            error={errors.gender}
          />
          <div>
            <Checkbox checked={adult} onChange={setAdult} error={!!errors.adult}>
              J&apos;ai 18 ans ou plus
            </Checkbox>
            {errors.adult && (
              <p role="alert" className="mt-1 px-1 text-[14px] text-danger">
                {errors.adult}
              </p>
            )}
          </div>
        </div>

        <div className="mt-auto pt-8">
          {errors.form && (
            <p role="alert" className="mb-3 rounded-2xl border border-danger px-4 py-3 text-[15px] text-danger">
              {errors.form}
            </p>
          )}
          <Button type="submit" variant="primary" size="lg" fullWidth loading={busy} icon={busy ? undefined : "flame"}>
            Commencer
          </Button>
          <p className="mt-4 text-center text-[13px] leading-relaxed text-muted">
            Aucun mot de passe, aucun numéro. Tu sécuriseras ton compte plus tard, quand tu auras des flammes.{" "}
            <Link href="/confidentialite" className="fl-link">
              Données personnelles
            </Link>
          </p>
        </div>
      </form>
    </main>
  );
}
