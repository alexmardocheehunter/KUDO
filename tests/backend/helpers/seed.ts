import { randomUUID } from "node:crypto";
import type { TestDb } from "./db";

const NAMES_B = ["Koffi", "Yao", "Kouame", "Ibrahim", "Moussa", "Serge", "Cedric", "Landry", "Aboubacar", "Franck", "Didier", "Romaric", "Eric", "Jean", "Marc", "Paul", "Hervé", "Boris", "Alain", "Noel"];
const NAMES_G = ["Awa", "Fatou", "Adjoua", "Mariam", "Aya", "Nadia", "Sandra", "Esther", "Grace", "Rosine", "Carine", "Nathalie", "Linda", "Estelle", "Flora", "Prisca", "Salimata", "Habiba", "Sylvie", "Chantal"];

export const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
export const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

export interface PromoFixture {
  id: string;
  code: string;
}

export async function makePromo(
  t: TestDb,
  opts: { etablissement?: string; filiere?: string; niveau?: string; annee?: string; openThreshold?: number | null } = {},
): Promise<PromoFixture> {
  const suffix = randomUUID().slice(0, 6);
  const row = await t.rpc<{ id: string }>("fl_admin_promo_create", {
    p_data: {
      etablissement: opts.etablissement ?? `Université ${suffix}`,
      filiere: opts.filiere ?? "Droit",
      niveau: opts.niveau ?? "L3",
      annee: opts.annee ?? "2026-2027",
      openThreshold: opts.openThreshold ?? undefined,
    },
  });
  const link = await t.rpc<{ code: string }>("fl_admin_invite_link", {
    p_actor: randomUUID(),
    p_is_admin: true,
    p_promo: row.id,
  });
  return { id: row.id, code: link.code };
}

export interface UserFixture {
  id: string;
  name: string;
  gender: "boy" | "girl";
}

/** Crée un compte auth + inscrit le joueur (ancienneté `ageHours`, 100 h par défaut = hors règle des 48 h). */
export async function joinUser(
  t: TestDb,
  code: string,
  opts: { name?: string; gender?: "boy" | "girl"; ageHours?: number; visitor?: string | null; id?: string } = {},
): Promise<UserFixture> {
  const id = opts.id ?? randomUUID();
  const gender = opts.gender ?? "boy";
  const name = opts.name ?? `${(gender === "boy" ? NAMES_B : NAMES_G)[Math.floor(Math.random() * 20)]} ${String.fromCharCode(65 + Math.floor(Math.random() * 26))}.`;
  // l'ancienneté du compte d'authentification (source de vérité de l'éligibilité d'un signaleur) suit `ageHours`
  await t.q("insert into auth.users (id, is_anonymous, created_at) values ($1, true, $2)", [id, hoursAgo(opts.ageHours ?? 100)]);
  await t.rpc("fl_join", {
    p_user: id,
    p_invite_code: code,
    p_display_name: name,
    p_gender: gender,
    p_class_nickname: null,
    p_visitor_id: opts.visitor ?? null,
    p_now: hoursAgo(opts.ageHours ?? 100),
  });
  return { id, name, gender };
}

/** Promo avec `boys` garçons et `girls` filles, tous anciens ; renvoie la promo et les joueurs. */
export async function makeCrowd(
  t: TestDb,
  boys: number,
  girls: number,
  opts: { openThreshold?: number; ageHours?: number } = {},
): Promise<{ promo: PromoFixture; users: UserFixture[] }> {
  const promo = await makePromo(t, { openThreshold: opts.openThreshold ?? 2 });
  const users: UserFixture[] = [];
  for (let i = 0; i < boys; i++) users.push(await joinUser(t, promo.code, { gender: "boy", name: `Boy${String.fromCharCode(97 + (i % 26))}${i} B.`, ageHours: opts.ageHours }));
  for (let i = 0; i < girls; i++) users.push(await joinUser(t, promo.code, { gender: "girl", name: `Girl${String.fromCharCode(97 + (i % 26))}${i} G.`, ageHours: opts.ageHours }));
  return { promo, users };
}

/** Insère des questions actives (audience tous par défaut) ; renvoie leurs identifiants. */
export async function addQuestions(
  t: TestDb,
  n: number,
  opts: { audience?: "all" | "boys" | "girls"; active?: boolean; prefix?: string } = {},
): Promise<string[]> {
  const themes = ["style", "humour", "ambiance", "ambition", "entraide"];
  const ids: string[] = [];
  const prefix = opts.prefix ?? randomUUID().slice(0, 6);
  for (let i = 0; i < n; i++) {
    const [r] = await t.q<{ id: string }>(
      "insert into questions (text, theme, audience, active) values ($1, $2, $3, $4) returning id",
      [`Question ${prefix} numéro ${i} ?`, themes[i % 5], opts.audience ?? "all", opts.active ?? true],
    );
    ids.push(r.id);
  }
  return ids;
}
