// Revue RLS / privilèges table par table (docs/DB-CONTRACT.md §6), encodée en test : toute nouvelle table ou
// colonne lisible par un client fait échouer ce fichier tant que la revue n'a pas été refaite.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { addQuestions, makeCrowd } from "./helpers/seed";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await addQuestions(t, 15, { prefix: "rls" });
});
afterAll(async () => {
  await t.close();
});

/** Colonnes lisibles par `authenticated` (SELECT colonne par colonne, jamais de `select *` sur une table sensible). */
const CLIENT_READABLE: Record<string, string[]> = {
  blocks: ["blocked_id", "blocker_id", "created_at"],
  flames: ["deliver_at", "id", "kind", "question_id", "recipient_id", "seen_at", "shared_at"],
  memberships: ["joined_at", "promo_id", "role", "status", "user_id"],
  poll_sessions: ["finished_at", "id", "promo_id", "started_at", "total", "user_id"],
  profiles: ["class_nickname", "created_at", "display_name", "id", "photo_status", "photo_updated_at"],
  promos: ["annee", "created_at", "etablissement", "filiere", "id", "niveau", "open_threshold", "opened_at", "scope", "scope_changed_at"],
  questions: ["audience", "id", "text", "theme"],
  relations: ["relation", "target_id", "updated_at", "user_id"],
};
/** Tables sans AUCUN accès client : tout passe par les fonctions fl_* (service_role). */
const SERVER_ONLY = [
  "activity_days", "admin_audit_log", "draw_counts", "events", "forbidden_names", "invite_unlocks", "invites", "promo_creation_requests", "discovery_referrals",
  "push_log", "push_subscriptions", "rate_limits", "reports", "session_items", "settings", "staff", "votes",
];
/** Colonnes qui ne doivent JAMAIS être lisibles par un client (identité du votant, vie privée, modération). */
const NEVER_READABLE: Array<[string, string]> = [
  ["votes", "voter_id"], ["votes", "candidate_id"], ["flames", "vote_id"], ["flames", "notified_at"],
  ["profiles", "gender"], ["profiles", "visitor_id"], ["profiles", "photo_path"], ["profiles", "notifications_enabled"],
  ["profiles", "hidden_from_polls"], ["profiles", "last_seen_at"], ["profiles", "adult_confirmed_at"], ["profiles", "secured_at"],
  ["memberships", "referrer_id"], ["memberships", "invite_id"], ["memberships", "via_player_link"],
  ["memberships", "quarantined_until"], ["memberships", "removed_reason"], ["memberships", "removed_at"],
  ["poll_sessions", "unlocked_by_invite"], ["reports", "reporter_id"], ["invites", "code"], ["events", "visitor_id"],
];

describe("revue RLS : inventaire des tables", () => {
  it("toutes les tables du schéma public ont la RLS activée, et la liste est celle qui a été revue", async () => {
    const rows = await t.q<{ t: string; rls: boolean }>(
      "select c.relname t, c.relrowsecurity rls from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') order by 1");
    expect(rows.filter((r) => !r.rls).map((r) => r.t)).toEqual([]);
    expect(rows.map((r) => r.t)).toEqual([...Object.keys(CLIENT_READABLE), ...SERVER_ONLY].sort());
  });

  it("aucune vue du schéma public (une vue contournerait la RLS de ses tables)", async () => {
    const rows = await t.q<{ v: string }>("select c.relname v from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('v','m')");
    expect(rows).toEqual([]);
  });
});

describe("revue RLS : privilèges des rôles client", () => {
  it("anon : aucun privilège sur aucune table, colonne ni séquence", async () => {
    const tb = await t.q<{ n: string }>("select count(*)::text n from information_schema.role_table_grants where table_schema='public' and grantee='anon'");
    const col = await t.q<{ n: string }>("select count(*)::text n from information_schema.column_privileges where table_schema='public' and grantee='anon'");
    expect([tb[0].n, col[0].n]).toEqual(["0", "0"]);
  });

  it("authenticated : lecture seule, colonnes exactement celles de la revue ; aucune écriture, aucun TRUNCATE", async () => {
    const rows = await t.q<{ t: string; c: string; p: string }>(
      "select table_name t, column_name c, privilege_type p from information_schema.column_privileges where table_schema='public' and grantee='authenticated' order by 1,2");
    expect(rows.filter((r) => r.p !== "SELECT")).toEqual([]);
    const byTable: Record<string, string[]> = {};
    for (const r of rows) (byTable[r.t] ??= []).push(r.c);
    expect(byTable).toEqual(CLIENT_READABLE);
    const tableLevel = await t.q<{ t: string; p: string }>(
      "select table_name t, privilege_type p from information_schema.role_table_grants where table_schema='public' and grantee='authenticated' and privilege_type <> 'SELECT'");
    expect(tableLevel).toEqual([]);
    const seq = await t.q<{ n: string }>("select count(*)::text n from information_schema.usage_privileges where object_schema='public' and grantee in ('anon','authenticated') and object_type='SEQUENCE'");
    expect(seq[0].n).toBe("0");
  });

  it("colonnes sensibles : jamais lisibles par un client, vérifié par une vraie requête sous le rôle authenticated", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    for (const [table, column] of NEVER_READABLE) {
      await expect(
        t.asUser(users[0].id, () => t.q(`select ${column} from public.${table} limit 1`)),
        `${table}.${column}`,
      ).rejects.toThrow(/permission denied/);
    }
    for (const table of SERVER_ONLY) {
      await expect(t.asUser(users[0].id, () => t.q(`select * from public.${table} limit 1`)), table).rejects.toThrow(/permission denied/);
    }
  });

  it("authenticated ne peut rien écrire, même sur ses propres lignes", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const me = users[0].id;
    for (const sql of [
      "update public.profiles set display_name = 'Pirate' where id = auth.uid()",
      "update public.memberships set role = 'ambassador' where user_id = auth.uid()",
      "update public.memberships set status = 'active', quarantined_until = null where user_id = auth.uid()",
      "delete from public.flames where recipient_id = auth.uid()",
      "update public.flames set seen_at = now() where recipient_id = auth.uid()",
      "insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), auth.uid())",
      "delete from public.relations where user_id = auth.uid()",
      "truncate public.profiles",
    ]) {
      await expect(t.asUser(me, () => t.q(sql)), sql).rejects.toThrow(/permission denied/);
    }
  });
});

describe("revue RLS : visibilité des lignes", () => {
  it("un membre en quarantaine ou retiré disparaît des profils et appartenances de ses camarades, pas de lui-même", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const [viewer, quarantined, removed, normal] = users;
    await t.q("update memberships set status='quarantined', quarantined_until = now() + interval '12 hours' where user_id=$1", [quarantined.id]);
    await t.q("update memberships set status='removed', removed_reason='moderator' where user_id=$1", [removed.id]);
    const ids = (sql: string, who: string) => t.asUser(who, () => t.q<{ id: string }>(sql)).then((r) => r.map((x) => x.id));
    const profiles = await ids("select id from public.profiles", viewer.id);
    const members = await ids("select user_id id from public.memberships", viewer.id);
    for (const list of [profiles, members]) {
      expect(list).toContain(normal.id);
      expect(list).not.toContain(quarantined.id);
      expect(list).not.toContain(removed.id);
    }
    // lui-même : il voit son propre profil et son statut (pour afficher l'écran « en vérification »)
    const self = await t.asUser(quarantined.id, () => t.q<{ status: string }>("select status from public.memberships where user_id = auth.uid()"));
    expect(self).toEqual([{ status: "quarantined" }]);
    // et il ne voit plus la promo ni ses camarades tant que la quarantaine dure
    expect(await ids("select user_id id from public.memberships where user_id <> auth.uid()", quarantined.id)).toEqual([]);
    expect(await ids("select id from public.promos", quarantined.id)).toEqual([]);
  });

  it("un Kudo n'est lisible que par son destinataire et seulement une fois livré ; sans lien vers le votant", async () => {
    const { promo, users } = await makeCrowd(t, 4, 4);
    const [a, b] = users;
    const [qid] = await t.q<{ id: string }>("select id from questions where active and not is_system limit 1");
    const [v] = await t.q<{ id: string }>(
      "insert into votes (voter_id, candidate_id, question_id, promo_id, ranked) values ($1,$2,$3,$4,true) returning id", [a.id, b.id, qid.id, promo.id]);
    await t.q("insert into flames (recipient_id, question_id, vote_id, kind, deliver_at) values ($1,$2,$3,'vote', now() + interval '2 hours')", [b.id, qid.id, v.id]);
    const mineBefore = await t.asUser(b.id, () => t.q<{ id: string; kind: string }>("select id, kind from public.flames where kind='vote'"));
    expect(mineBefore).toEqual([]); // pas encore livré : invisible, même pour son destinataire
    await t.q("update flames set deliver_at = now() - interval '1 minute' where vote_id=$1", [v.id]);
    const mine = await t.asUser(b.id, () => t.q<Record<string, unknown>>("select * from public.flames where kind='vote'").catch(() => null));
    expect(mine).toBeNull(); // `select *` est refusé : vote_id et notified_at ne sont pas lisibles
    const cols = await t.asUser(b.id, () => t.q<{ id: string }>("select id, question_id, deliver_at from public.flames where kind='vote'"));
    expect(cols).toHaveLength(1);
    const others = await t.asUser(a.id, () => t.q<{ id: string }>("select id from public.flames where kind='vote'"));
    expect(others).toEqual([]); // le votant ne voit pas le Kudo qu'il a envoyé
  });
});

describe("revue RLS : bucket des photos et fonctions volatiles", () => {
  it("le bucket `avatars` est privé et verrouillé par une politique RESTRICTIVE, même si une politique permissive large est ajoutée", async () => {
    const [b] = await t.q<{ public: boolean }>("select public from storage.buckets where id='avatars'");
    expect(b.public).toBe(false);
    const pol = await t.q<{ permissive: string; roles: string }>(
      "select permissive, roles::text roles from pg_policies where schemaname='storage' and tablename='objects' and policyname='avatars_server_only'");
    expect(pol).toEqual([{ permissive: "RESTRICTIVE", roles: "{anon,authenticated}" }]);
    // simulation du pire cas : un développeur ajoute plus tard « tout le monde peut tout » sur storage.objects
    const { users } = await makeCrowd(t, 3, 3);
    await t.q("insert into storage.buckets (id, name, public) values ('autre', 'autre', false) on conflict do nothing");
    await t.q("insert into storage.objects (bucket_id, name) values ('avatars', 'x/avatar-1.jpg'), ('autre', 'y/doc.txt')");
    await t.q("create policy zz_tout_permis on storage.objects for all to anon, authenticated using (true) with check (true)");
    // (sur Supabase, anon et authenticated ont l'usage du schéma storage ; le stub de test ne l'accorde pas)
    await t.q("grant usage on schema storage to anon, authenticated");
    await t.q("grant select, insert, delete on storage.objects to anon, authenticated");
    try {
      const seen = await t.asUser(users[0].id, () => t.q<{ bucket_id: string }>("select bucket_id from storage.objects order by 1"));
      expect(seen.map((r) => r.bucket_id)).toEqual(["autre"]); // `avatars` reste invisible
      await expect(t.asUser(users[0].id, () => t.q("insert into storage.objects (bucket_id, name) values ('avatars', 'z/avatar-2.jpg')"))).rejects.toThrow(/row-level security/);
      expect(await t.asAnon(() => t.q<{ bucket_id: string }>("select bucket_id from storage.objects where bucket_id='avatars'"))).toEqual([]);
    } finally {
      await t.q("drop policy zz_tout_permis on storage.objects");
      await t.q("revoke select, insert, delete on storage.objects from anon, authenticated");
      await t.q("revoke usage on schema storage from anon, authenticated");
    }
  });

  it("aucune fonction STABLE/IMMUTABLE n'appelle une fonction qui écrit (quarantaine paresseuse, audit, activité)", async () => {
    const r = await t.q<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public' and p.provolatile <> 'v'
         and p.prosrc ~* 'fl_active_membership|fl_quarantine_expire|fl_audit\\(|fl_promo_for_member|fl_housekeeping|fl_touch'`);
    expect(r).toEqual([]);
  });
});
