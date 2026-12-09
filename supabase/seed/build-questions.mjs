// Génère, à partir de questions-candidates.json (SEULE source de vérité) :
//   - supabase/seed/questions-candidates.sql  (insertion, questions INACTIVES)
//   - docs/QUESTIONS-A-VALIDER.md             (liste lisible pour Alex)
// Utilisation : node supabase/seed/build-questions.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const THEMES = ["style", "humour", "ambiance", "ambition", "entraide"];
const THEME_LABEL = {
  style: "Style",
  humour: "Humour",
  ambiance: "Ambiance",
  ambition: "Ambition",
  entraide: "Entraide",
};
const AUDIENCE_LABEL = { all: "Tous", boys: "Garçons", girls: "Filles" };

const sqlString = (s) => `'${s.replaceAll("'", "''")}'`;

/** @param {Array<{theme: string, audience: string, text: string}>} questions */
export function buildSql(questions) {
  const rows = questions.map((q) => `  (${sqlString(q.text)}, ${sqlString(q.theme)}, ${sqlString(q.audience)}, false)`);
  return [
    "-- =====================================================================",
    "-- Kudo — 100 questions CANDIDATES (inactives).",
    "-- FICHIER GÉNÉRÉ par supabase/seed/build-questions.mjs à partir de questions-candidates.json : ne pas éditer.",
    "-- Elles ne sont jamais servies tant qu'Alex ne les a pas validées et activées",
    "-- (espace admin > Questions, ou : update public.questions set active = true where id = '...').",
    "-- Rejouable sans risque : un texte déjà présent est ignoré.",
    "-- =====================================================================",
    "insert into public.questions (text, theme, audience, active) values",
    rows.join(",\n"),
    "on conflict do nothing;",
    "",
  ].join("\n");
}

/** @param {Array<{theme: string, audience: string, text: string}>} questions */
export function buildMarkdown(questions) {
  const lines = [
    "# Questions à valider (100 candidates)",
    "",
    "Fichier généré : ne pas le modifier à la main. La source est `supabase/seed/questions-candidates.json`",
    "(puis `node supabase/seed/build-questions.mjs`).",
    "",
    "Les 100 questions sont chargées **inactives** : aucune n'est posée aux joueurs tant que tu ne l'as pas activée.",
    "Pour chaque question, coche « OK » ou barre-la, puis active les bonnes dans l'espace admin (écran « Questions »).",
    "Processus d'ajout de nouvelles questions : voir `docs/QUESTIONS-PROCESS.md`.",
    "",
    "Règles suivies : 100 % positives, aucune question amoureuse ni sur le physique, français avec une touche de nouchi",
    "(enjaillé, sapé, grin, boss, maquis, garba, coupé-décalé). Public : **Tous** (plus aucune question réservée à un genre).",
    "",
  ];
  let n = 0;
  for (const theme of THEMES) {
    const list = questions.filter((q) => q.theme === theme);
    lines.push(`## ${THEME_LABEL[theme]} (${list.length})`, "", "| N° | Question | Public | OK ? |", "| --- | --- | --- | --- |");
    for (const q of list) {
      n += 1;
      lines.push(`| ${n} | ${q.text} | ${AUDIENCE_LABEL[q.audience]} | ☐ |`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function loadQuestions(dir = path.dirname(fileURLToPath(import.meta.url))) {
  return JSON.parse(readFileSync(path.join(dir, "questions-candidates.json"), "utf8"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const questions = loadQuestions(dir);
  writeFileSync(path.join(dir, "questions-candidates.sql"), buildSql(questions));
  writeFileSync(path.join(dir, "../../docs/QUESTIONS-A-VALIDER.md"), buildMarkdown(questions));
  console.log(`${questions.length} questions écrites.`);
}
