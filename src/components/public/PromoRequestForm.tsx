"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Card } from "@/components/ui/Display";
import { Button } from "@/components/ui/Button";
import { TURNSTILE_SITE_KEY } from "@/lib/api/auth";
import { getVerifiedEmail, verifyPromoRequestEmail } from "@/lib/api/auth";
import { TurnstileWidget } from "@/components/app/Turnstile";
import { trackPublic } from "@/lib/ui/public-track";

type RequestForm = { firstName: string; email: string; etablissement: string; filiere: string; niveau: string; annee: string; isAdult: boolean };
type RequestStatus = {
  id: string; etablissement: string; filiere: string; niveau: string; annee: string;
  status: "pending" | "accepted" | "rejected" | "more_info"; decisionNote: string | null;
  submittedAt: string; promoId: string | null; inviteCode: string | null;
};
type SubmitResult = { status: "submitted" | "pending" | "existing"; requestId?: string; promoId?: string; inviteCode?: string; label?: string };

const STORAGE_KEY = "kudo.promo-request.draft";
const empty: RequestForm = { firstName: "", email: "", etablissement: "", filiere: "", niveau: "", annee: "2026-2027", isAdult: false };

async function readBody<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error?.message ?? "Une erreur est survenue. Réessaie.");
  return body as T;
}

async function getMine(): Promise<RequestStatus | null> {
  const response = await fetch("/api/promo-requests/mine", { cache: "no-store" });
  if (response.status === 401) return null;
  return readBody<RequestStatus | null>(response);
}

async function submit(form: RequestForm): Promise<SubmitResult> {
  const response = await fetch("/api/promo-requests", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ firstName: form.firstName, etablissement: form.etablissement, filiere: form.filiere, niveau: form.niveau, annee: form.annee, isAdult: form.isAdult }),
  });
  return readBody<SubmitResult>(response);
}

function Field({ label, value, onChange, maxLength = 120, placeholder, type = "text", readOnly = false }: { label: string; value: string; onChange: (value: string) => void; maxLength?: number; placeholder?: string; type?: "text" | "email"; readOnly?: boolean }) {
  return (
    <label className="block text-[14px] font-medium text-fg">
      {label}
      <input required type={type} readOnly={readOnly} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="mt-1 block h-12 w-full rounded-[var(--r)] border border-line-strong bg-card px-3 text-[16px] text-fg placeholder:text-faint read-only:bg-surface" />
    </label>
  );
}

export function PromoRequestForm() {
  const [form, setForm] = useState(empty);
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [request, setRequest] = useState<RequestStatus | null>(null);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaRun, setCaptchaRun] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [responseText, setResponseText] = useState("");

  const loadStatus = useCallback(async () => {
    const [email, mine] = await Promise.all([getVerifiedEmail(), getMine().catch(() => null)]);
    setVerifiedEmail(email);
    setRequest(mine);
    if (email) setForm((f) => ({ ...f, email }));
    if (email && typeof window !== "undefined") {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        sessionStorage.removeItem(STORAGE_KEY);
        try {
          const draft = JSON.parse(raw) as RequestForm;
          setForm({ ...draft, email });
          const submitted = await submit(draft);
          setResult(submitted);
        } catch (e) {
          setError(e instanceof Error ? e.message : "La demande n’a pas pu être envoyée.");
        }
      }
    }
  }, []);

  useEffect(() => {
    trackPublic("promo_request_started");
    const timer = window.setTimeout(() => { void loadStatus(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadStatus]);
  useEffect(() => {
    const timer = window.setInterval(() => { void loadStatus(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadStatus]);

  const update = (key: keyof RequestForm, value: string | boolean) => setForm((f) => ({ ...f, [key]: value }));

  async function checkForDuplicate(values: RequestForm): Promise<SubmitResult | null> {
    const params = new URLSearchParams({ etablissement: values.etablissement, filiere: values.filiere, niveau: values.niveau, annee: values.annee });
    const response = await fetch(`/api/promos/search?${params.toString()}`, { cache: "no-store" });
    const rows = await readBody<Array<{ inviteCode: string; label: string; id: string }>>(response);
    const promo = rows.find((row) => row.label.toLowerCase().includes(values.annee.toLowerCase()));
    return promo ? { status: "existing", promoId: promo.id, inviteCode: promo.inviteCode, label: promo.label } : null;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMessage(null); setError(null); setResult(null);
    try {
      if (!form.isAdult) throw new Error("Confirme que tu as 18 ans ou plus pour continuer.");
      const duplicate = await checkForDuplicate(form);
      if (duplicate) { setResult(duplicate); return; }
      if (verifiedEmail) {
        setResult(await submit(form));
        setRequest(await getMine().catch(() => null));
        return;
      }
      if (TURNSTILE_SITE_KEY && !captcha) throw new Error("Termine la vérification anti-robots puis réessaie.");
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(form));
      await verifyPromoRequestEmail(form.email, captcha ?? undefined);
      setMessage("Le lien de vérification est envoyé. Ouvre-le sur cet appareil pour confirmer la demande.");
    } catch (e) {
      const text = e instanceof Error ? e.message : "La demande n’a pas pu être envoyée.";
      setError(text);
      if (/captcha|robots/i.test(text)) setCaptchaRun((n) => n + 1);
      sessionStorage.removeItem(STORAGE_KEY);
    } finally { setBusy(false); }
  }

  async function sendAdditionalInfo(e: FormEvent) {
    e.preventDefault(); if (!request) return;
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/promo-requests/mine/respond", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: request.id, response: responseText }),
      });
      await readBody(response);
      setResponseText("");
      setRequest(await getMine());
      setMessage("Tes informations ont été transmises à l’équipe Kudo.");
    } catch (e) { setError(e instanceof Error ? e.message : "Envoi impossible."); }
    finally { setBusy(false); }
  }

  if (request?.status === "accepted") return <Card><p className="text-[20px] text-fg-strong">Ta promotion est acceptée !</p><p className="mt-2 text-[15px] text-muted">Ta communauté est prête et tu en es l’ambassadeur.</p><Button href="/reglages" variant="primary" size="lg" className="mt-4">Inviter mes camarades</Button></Card>;
  if (request?.status === "rejected") return <Card><p className="text-[20px] text-fg-strong">La demande n’a pas été validée.</p><p className="mt-2 text-[15px] text-muted">{request.decisionNote || "Tu peux rechercher une communauté existante ou nous transmettre une nouvelle demande."}</p><Button href="/rejoindre" variant="secondary" size="lg" className="mt-4">Rechercher ma promotion</Button></Card>;
  if (request?.status === "more_info") return <Card><p className="text-[20px] text-fg-strong">L’équipe a besoin d’une précision.</p><p className="mt-2 text-[15px] text-muted">{request.decisionNote}</p><form onSubmit={sendAdditionalInfo} className="mt-4 space-y-3"><label className="block text-[14px] font-medium text-fg">Ta réponse<textarea required maxLength={500} value={responseText} onChange={(e) => setResponseText(e.target.value)} className="mt-1 min-h-28 w-full rounded-[var(--r)] border border-line-strong bg-card p-3 text-[16px] text-fg" /></label><Button type="submit" variant="primary" size="lg" loading={busy}>Envoyer les informations</Button></form>{error && <p role="alert" className="mt-3 text-danger">{error}</p>}</Card>;
  if (request?.status === "pending" || result?.status === "pending" || result?.status === "submitted") return <Card><p className="text-[20px] text-fg-strong">{result?.status === "submitted" ? "Ta demande a bien été envoyée !" : "Une demande est déjà en cours."}</p><p className="mt-2 text-[15px] leading-6 text-muted">L’équipe Kudo vérifie les informations. Cette page actualise le statut automatiquement quand elle reste ouverte.</p>{verifiedEmail && <Button href="/reglages" variant="secondary" size="lg" className="mt-4">Inviter mes amis sur Kudo</Button>}</Card>;
  if (result?.status === "existing" && result.inviteCode) return <Card><p className="text-[20px] text-fg-strong">Bonne nouvelle ! Ta promotion est déjà sur Kudo.</p><p className="mt-2 text-[15px] text-muted">Tu peux directement la rejoindre.</p><Button href={`/j/${encodeURIComponent(result.inviteCode)}`} variant="primary" size="lg" className="mt-4">Rejoindre ma promotion</Button></Card>;

  return (
    <Card>
      <form onSubmit={onSubmit} className="space-y-4">
        {verifiedEmail && <Link href="/reglages" className="fl-link inline-flex min-h-11 items-center text-[15px]">Mes réglages et mon lien d’invitation</Link>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Établissement" value={form.etablissement} onChange={(v) => update("etablissement", v)} placeholder="Université…" />
          <Field label="Filière ou département" value={form.filiere} onChange={(v) => update("filiere", v)} placeholder="Droit, Informatique…" />
          <Field label="Niveau d’études" value={form.niveau} onChange={(v) => update("niveau", v)} placeholder="L1, M2…" maxLength={40} />
          <Field label="Année académique" value={form.annee} onChange={(v) => update("annee", v)} placeholder="2026-2027" maxLength={20} />
          <Field label="Ton prénom" value={form.firstName} onChange={(v) => update("firstName", v)} maxLength={24} />
          <Field label="Ton e-mail vérifié" type="email" readOnly={!!verifiedEmail} value={form.email} onChange={(v) => update("email", v)} maxLength={254} placeholder="toi@exemple.com" />
        </div>
        <label className="flex min-h-12 items-start gap-3 text-[15px] leading-6 text-fg"><input type="checkbox" checked={form.isAdult} onChange={(e) => update("isAdult", e.target.checked)} className="mt-1 size-5 accent-[var(--acc)]" />Je confirme avoir 18 ans ou plus et j’accepte les <Link className="underline" href="/conditions">conditions d’utilisation</Link>.</label>
        {!verifiedEmail && TURNSTILE_SITE_KEY && <TurnstileWidget onToken={setCaptcha} resetKey={captchaRun} />}
        {verifiedEmail && <p className="text-[14px] text-muted">E-mail vérifié : {verifiedEmail}</p>}
        {message && <p role="status" className="rounded-[var(--r)] bg-success-bg p-3 text-[15px] text-fg">{message}</p>}
        {error && <p role="alert" className="rounded-[var(--r)] bg-danger-bg p-3 text-[15px] text-danger">{error}</p>}
        <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>{verifiedEmail ? "Envoyer ma demande" : "Vérifier mon e-mail et continuer"}</Button>
      </form>
      <p className="mt-4 text-[13px] leading-5 text-muted">Ton adresse vérifiée sert uniquement à relier la demande à ton compte et à te permettre de consulter son statut. Elle n’est pas affichée aux autres membres.</p>
    </Card>
  );
}
