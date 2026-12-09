"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties, type FormEvent } from "react";
import type { PromoPublic } from "@/lib/contracts/types";
import { friendlyError, isApiError, join } from "@/lib/api";
import { ensureAnonymousSession, AuthFlowError, TURNSTILE_SITE_KEY } from "@/lib/api/auth";
import { Button, IconButton } from "@/components/ui/Button";
import { KudoLogo } from "@/components/ui/Brand";
import { Checkbox, TextField } from "@/components/ui/Form";
import { TurnstileWidget } from "./Turnstile";

interface Errors {
  name?: string;
  adult?: string;
  form?: string;
}

/**
 * Inscription : prénom + case obligatoire « J'ai 18 ans ou plus ». Rien d'autre (ni genre, ni surnom, ni photo, ni mot de passe).
 * « Commencer » crée le compte anonyme Supabase en silence (après la vérification Turnstile si une clé est configurée),
 * puis appelle `POST /api/join` : le joueur vote tout de suite.
 */
export function ProfileForm({ code, promo }: { code: string; promo: PromoPublic | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [adult, setAdult] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaRun, setCaptchaRun] = useState(0);

  // Après un premier essai, les erreurs suivent les champs : elles disparaissent dès que la saisie devient valide.
  const trimmed = name.trim();
  const local: Errors = {};
  if (trimmed.length < 2) local.name = "Entre ton prénom (2 lettres minimum).";
  if (!adult) local.adult = "Kudo est réservé aux 18 ans et plus : coche la case pour continuer.";
  const errors: Errors = { ...(submitted ? local : {}), ...serverErrors };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setServerErrors({});
    if (Object.keys(local).length > 0) return;
    if (TURNSTILE_SITE_KEY && !captcha) {
      setServerErrors({ form: "La vérification de sécurité n'est pas terminée. Attends quelques secondes puis réessaie." });
      return;
    }

    setBusy(true);
    try {
      await ensureAnonymousSession(captcha ?? undefined);
      await join({ inviteCode: code, displayName: trimmed, isAdult: adult });
      router.replace("/sondage");
    } catch (err) {
      if (isApiError(err) && err.code === "already_member") {
        router.replace("/sondage");
        return;
      }
      const msg = err instanceof AuthFlowError ? err.message : friendlyError(err);
      if (err instanceof AuthFlowError && err.kind === "captcha") setCaptchaRun((n) => n + 1); // jeton à usage unique : on en demande un neuf
      if (isApiError(err) && err.code === "name_not_allowed") setServerErrors({ name: msg });
      else if (isApiError(err) && err.code === "adult_required") setServerErrors({ adult: msg });
      else setServerErrors({ form: msg });
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col px-5 pt-4 pb-6">
      <div className="-ml-3 flex items-center justify-between">
        <IconButton icon="chevron-left" label="Retour" onClick={() => router.back()} />
        <span className="mr-1 text-fg-strong">
          <KudoLogo size={30} />
        </span>
      </div>

      <div className="a-rise mt-3">
        <p className="text-[17px] text-acc-text italic">La hype se vote ici.</p>
        <h1 className="mt-2 text-[34px] leading-[1.1] text-balance text-fg-strong">
          Ton prénom, et <em>c&apos;est parti</em>
        </h1>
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
            hint={errors.name ? undefined : "Les autres membres verront ton prénom et ton initiale. Pas de nom de famille."}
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
          <TurnstileWidget onToken={setCaptcha} resetKey={captchaRun} />
        </div>

        <div className="mt-auto pt-8">
          {errors.form && (
            <p role="alert" className="mb-3 rounded-[var(--r)] bg-danger-bg px-4 py-3 text-[15px] text-danger">
              {errors.form}
            </p>
          )}
          <Button type="submit" variant="primary" size="lg" fullWidth loading={busy} icon={busy ? undefined : "flame"}>
            Commencer
          </Button>
          <p className="mt-4 text-center text-[13px] leading-relaxed text-muted">
            Aucun mot de passe, aucun numéro. Plus tard, tu pourras sécuriser ton compte avec Google : tes Kudos et tes votes sont conservés.{" "}
            <Link href="/confidentialite" className="fl-link">
              Données personnelles
            </Link>
          </p>
        </div>
      </form>
    </main>
  );
}
