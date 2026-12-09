"use client";

import { useMemo, useState } from "react";
import type { AdminQuestion, QuestionAudience, QuestionTheme } from "@/lib/contracts/types";
import { friendlyError } from "@/lib/api";
import { adminCreateQuestion, adminCreateQuestions, adminDeleteQuestion, adminListQuestions, adminUpdateQuestion, type NewAdminQuestion } from "@/lib/api/admin";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, ErrorState, Pill, SectionLabel, Skeleton } from "@/components/ui/Display";
import { Switch } from "@/components/ui/Form";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { Chip, SelectInput, TextInput } from "./fields";
import { AdminOnly, AdminTitle } from "./AdminShell";

const THEMES: Array<{ value: QuestionTheme; label: string }> = [
  { value: "style", label: "Style" },
  { value: "humour", label: "Humour" },
  { value: "ambiance", label: "Ambiance" },
  { value: "ambition", label: "Ambition" },
  { value: "entraide", label: "Entraide" },
];
const AUDIENCES: Array<{ value: QuestionAudience; label: string }> = [
  { value: "all", label: "Tout le monde" },
  { value: "boys", label: "Garçons" },
  { value: "girls", label: "Filles" },
];

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

function matchTheme(raw: string | undefined): QuestionTheme | null {
  if (!raw) return "ambiance";
  const n = norm(raw);
  return THEMES.find((t) => t.value === n || norm(t.label) === n)?.value ?? null;
}
function matchAudience(raw: string | undefined): QuestionAudience | null {
  if (!raw) return "all";
  const n = norm(raw);
  const map: Record<string, QuestionAudience> = {
    all: "all",
    tous: "all",
    "tout le monde": "all",
    boys: "boys",
    garcons: "boys",
    garcon: "boys",
    girls: "girls",
    filles: "girls",
    fille: "girls",
  };
  return map[n] ?? null;
}

/** Une question par ligne : `texte | thème | audience` (thème et audience facultatifs). */
export function parseBatch(raw: string): { items: NewAdminQuestion[]; errors: string[] } {
  const items: NewAdminQuestion[] = [];
  const errors: string[] = [];
  raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((line, i) => {
      const [text, theme, audience] = line.split("|").map((p) => p.trim());
      const t = matchTheme(theme);
      const a = matchAudience(audience);
      if (!text || text.length < 8) errors.push(`Ligne ${i + 1} : question trop courte.`);
      else if (text.length > 140) errors.push(`Ligne ${i + 1} : plus de 140 caractères.`);
      else if (!t) errors.push(`Ligne ${i + 1} : thème inconnu « ${theme} ».`);
      else if (!a) errors.push(`Ligne ${i + 1} : audience inconnue « ${audience} ».`);
      else items.push({ text, theme: t, audience: a, active: true });
    });
  return { items, errors };
}

function QuestionRow({ q, onToggle, onDelete }: { q: AdminQuestion; onToggle: (v: boolean) => void; onDelete: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const theme = THEMES.find((t) => t.value === q.theme)?.label ?? q.theme;
  const audience = AUDIENCES.find((a) => a.value === q.audience)?.label ?? q.audience;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className={`text-[16px] leading-snug ${q.active ? "text-fg" : "text-muted"}`}>{q.text}</p>
        <p className="mt-1.5 flex flex-wrap gap-1.5">
          <Pill>{theme}</Pill>
          {q.audience !== "all" && <Pill tone="flame">{audience}</Pill>}
        </p>
      </div>
      {confirm ? (
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="danger" size="sm" onClick={onDelete}>
            Supprimer
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setConfirm(false)}>
            Non
          </Button>
        </div>
      ) : (
        <div className="flex shrink-0 items-center gap-2">
          <Switch checked={q.active} onChange={onToggle} label={q.active ? "Désactiver la question" : "Activer la question"} />
          <button
            type="button"
            aria-label="Supprimer la question"
            onClick={() => setConfirm(true)}
            className="inline-flex size-11 items-center justify-center rounded-full text-muted hover:text-danger"
          >
            <Icon name="trash" size={18} />
          </button>
        </div>
      )}
    </li>
  );
}

export function QuestionsAdmin() {
  const toast = useToast();
  const list = useAsync(() => adminListQuestions(), "admin-questions");
  const [theme, setTheme] = useState<QuestionTheme | "all">("all");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("all");
  const [search, setSearch] = useState("");

  const [text, setText] = useState("");
  const [newTheme, setNewTheme] = useState<QuestionTheme>("ambiance");
  const [newAudience, setNewAudience] = useState<QuestionAudience>("all");
  const [adding, setAdding] = useState(false);

  const [batch, setBatch] = useState("");
  const [importing, setImporting] = useState(false);
  const parsed = useMemo(() => parseBatch(batch), [batch]);

  const items = useMemo(() => list.data ?? [], [list.data]);
  const visible = useMemo(() => {
    const s = norm(search);
    return items.filter(
      (q) =>
        (theme === "all" || q.theme === theme) &&
        (status === "all" || (status === "active" ? q.active : !q.active)) &&
        (!s || norm(q.text).includes(s)),
    );
  }, [items, theme, status, search]);
  const activeCount = items.filter((q) => q.active).length;

  async function add() {
    if (text.trim().length < 8) {
      toast("Écris une question d'au moins 8 caractères");
      return;
    }
    setAdding(true);
    try {
      const created = await adminCreateQuestion({ text: text.trim(), theme: newTheme, audience: newAudience, active: true });
      list.mutate((cur) => [created, ...(cur ?? [])]);
      setText("");
      toast("Question ajoutée");
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setAdding(false);
    }
  }

  async function importBatch() {
    if (!parsed.items.length) return;
    setImporting(true);
    try {
      const created = await adminCreateQuestions(parsed.items);
      list.mutate((cur) => [...created, ...(cur ?? [])]);
      setBatch("");
      toast(`${created.length} questions importées`);
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setImporting(false);
    }
  }

  async function toggle(q: AdminQuestion, active: boolean) {
    list.mutate((cur) => cur?.map((x) => (x.id === q.id ? { ...x, active } : x)));
    try {
      await adminUpdateQuestion(q.id, { active });
    } catch (e) {
      list.mutate((cur) => cur?.map((x) => (x.id === q.id ? { ...x, active: q.active } : x)));
      toast(friendlyError(e));
    }
  }

  async function remove(q: AdminQuestion) {
    try {
      await adminDeleteQuestion(q.id);
      list.mutate((cur) => cur?.filter((x) => x.id !== q.id));
      toast("Question supprimée");
    } catch (e) {
      toast(friendlyError(e));
    }
  }

  return (
    <AdminOnly>
      <AdminTitle
        title="Questions"
        subtitle={list.data ? `${activeCount} actives sur ${items.length}. Seules les questions positives et sans texte libre entrent dans les sondages.` : "Les questions posées dans les sondages."}
      />

      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <SectionLabel className="mb-3">Ajouter une question</SectionLabel>
          <TextInput label="Question" placeholder="Qui met toujours l'ambiance en promo ?" value={text} maxLength={140} onChange={(e) => setText(e.target.value)} />
          <div className="mt-3 grid grid-cols-2 gap-3">
            <SelectInput label="Thème" value={newTheme} onChange={setNewTheme} options={THEMES} />
            <SelectInput label="Pour" value={newAudience} onChange={setNewAudience} options={AUDIENCES} />
          </div>
          <div className="mt-4">
            <Button variant="primary" size="md" icon="plus" loading={adding} onClick={add}>
              Ajouter
            </Button>
          </div>
        </Card>

        <Card>
          <SectionLabel className="mb-3">Import en lot</SectionLabel>
          <label htmlFor="batch" className="mb-1.5 block text-[13px] font-medium text-muted">
            Une question par ligne : texte | thème | audience
          </label>
          <textarea
            id="batch"
            rows={5}
            value={batch}
            onChange={(e) => setBatch(e.target.value)}
            placeholder={"Qui a le plus beau sourire ? | style | tous\nQui rend la promo plus drôle ? | humour"}
            className="w-full rounded-[12px] border border-line bg-transparent px-3 py-2.5 text-[15px] leading-snug text-fg outline-none placeholder:text-muted focus-visible:border-[var(--focus)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]"
          />
          {batch.trim() && (
            <div className="mt-2 text-[13px]" aria-live="polite">
              <p className="text-muted">{parsed.items.length} question(s) prête(s).</p>
              {parsed.errors.slice(0, 4).map((e) => (
                <p key={e} className="text-danger">
                  {e}
                </p>
              ))}
              {parsed.errors.length > 4 && <p className="text-danger">… et {parsed.errors.length - 4} autres erreurs.</p>}
            </div>
          )}
          <div className="mt-3">
            <Button variant="secondary" size="md" icon="download" disabled={!parsed.items.length} loading={importing} onClick={importBatch}>
              Importer {parsed.items.length > 0 ? parsed.items.length : ""}
            </Button>
          </div>
        </Card>
      </div>

      <div className="mt-8 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-64">
          <TextInput label="Rechercher" type="search" placeholder="Mot de la question" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="fl-scroll-x flex gap-2 pb-0.5" role="group" aria-label="Filtrer par thème">
          <Chip active={theme === "all"} onClick={() => setTheme("all")}>
            Tous les thèmes
          </Chip>
          {THEMES.map((t) => (
            <Chip key={t.value} active={theme === t.value} onClick={() => setTheme(t.value)}>
              {t.label}
            </Chip>
          ))}
        </div>
        <div className="flex gap-2" role="group" aria-label="Filtrer par état">
          <Chip active={status === "all"} onClick={() => setStatus("all")}>
            Toutes
          </Chip>
          <Chip active={status === "active"} onClick={() => setStatus("active")}>
            Actives
          </Chip>
          <Chip active={status === "inactive"} onClick={() => setStatus("inactive")}>
            Inactives
          </Chip>
        </div>
      </div>

      <div className="mt-4">
        {list.error && !list.data ? (
          <ErrorState message={friendlyError(list.error)} onRetry={list.reload} />
        ) : !list.data ? (
          <div className="space-y-2" aria-busy="true" aria-label="Chargement">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-16 rounded-[18px]" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState icon="list" title="Aucune question">
            Aucune question ne correspond à ces filtres.
          </EmptyState>
        ) : (
          <Card className="!p-0">
            <ul className="divide-y divide-line">
              {visible.map((q) => (
                <QuestionRow key={q.id} q={q} onToggle={(v) => toggle(q, v)} onDelete={() => remove(q)} />
              ))}
            </ul>
          </Card>
        )}
      </div>
    </AdminOnly>
  );
}
