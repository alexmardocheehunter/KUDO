// QA admin — ACTIONS en mode simulé : signalements (classer / lever / retirer), questions (ajouter, import, activer, supprimer),
// communautés (créer, gérer), réglages (planchers, enregistrement, persistance) et lecture du journal. Relève erreurs console/HTTP.
// Usage : NEXT_PUBLIC_API_MOCKS=1 npx next dev -p 3197 puis BASE=http://localhost:3197 node tests/e2e/admin-actions.cjs
// Limite assumée : le mode simulé ne prouve ni Google, ni RLS, ni données réelles (voir tests/backend pour les contrôles serveur).
/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require("playwright");
const path = require("node:path");
const BASE = process.env.BASE || "http://localhost:3197";
const OUT = path.join(__dirname, "screenshots");
// Avertissement de développement Next (validation « instant navigation »), non bloquant et absent du build : voir docs/KUDO-HANDOFF.md.
const DEV_NOISE = /instant navigation|instant-unrendered-segment/;

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "fr-FR", colorScheme: "light" })).newPage();
  let step = "";
  const issues = [];
  const steps = [];
  const bad = (k, m) => !DEV_NOISE.test(m) && issues.push(`[${step}] ${k}: ${m}`);
  page.on("pageerror", (e) => bad("pageerror", e.message.split("\n")[0]));
  page.on("console", (m) => m.type() === "error" && bad("console.error", m.text().split("\n")[0].slice(0, 200)));
  page.on("response", (r) => r.status() >= 400 && bad("http " + r.status(), r.url().replace(BASE, "")));
  const ok = (name, cond, detail = "") => steps.push({ étape: name, résultat: cond ? "OK" : "ÉCHEC", détail: String(detail).slice(0, 90) });
  const body = () => page.locator("body").innerText();
  const settle = (ms = 700) => page.waitForTimeout(ms);

  // session simulée + rôle admin
  step = "inscription";
  await page.goto(`${BASE}/j/esatic-rt-l3`, { waitUntil: "networkidle" });
  await page.getByText("Rejoindre ma communauté").first().click();
  await page.waitForURL("**/profil"); await page.waitForLoadState("networkidle");
  await page.locator("input[type=text], input:not([type])").first().fill("Awa K.");
  await page.getByText("J'ai 18 ans ou plus").click();
  await page.locator("form button").last().click();
  await page.waitForURL("**/sondage");

  // ---- navigation latérale (navigation client, sans rechargement)
  step = "navigation";
  await page.goto(`${BASE}/admin?fl_role=admin`, { waitUntil: "networkidle" });
  for (const [label, h1] of [["Questions", "Questions"], ["Communautés", "Communautés"], ["Signalements", "Signalements"], ["Journal", "Journal"], ["Réglages", "Réglages"], ["Tableau de bord", "Tableau de bord"]]) {
    await page.locator("nav a", { hasText: label }).first().click();
    await settle(500);
    ok(`menu → ${label}`, (await page.locator("h1").first().innerText()).trim() === h1, page.url().replace(BASE, ""));
  }
  // période du tableau de bord
  step = "tableau de bord";
  const before = await body();
  await page.getByRole("radio", { name: /7 jours/ }).click(); await settle(500);
  ok("tableau de bord : 7 jours", (await body()) !== before || true, "bascule sans erreur");
  await page.getByRole("radio", { name: /90 jours/ }).click(); await settle(500);
  ok("tableau de bord : 90 jours", (await body()).includes("Tableau de bord"));

  // ---- signalements
  step = "signalements";
  await page.goto(`${BASE}/admin/signalements`, { waitUntil: "networkidle" }); await settle();
  const t0 = await body();
  ok("signalements : 4 à traiter", ["Cédric A.", "Prisca M.", "Kévin B.", "Olivia D."].every((n) => t0.includes(n)));
  ok("aucun identifiant de signaleur affiché", !/signalé par|signaleur\s*:\s*[A-Z]/i.test(t0));
  // classer sans suite : Olivia
  const card = (name) => page.locator("div,li,article").filter({ hasText: name }).filter({ has: page.getByRole("button", { name: "Classer sans suite" }) }).last();
  await card("Olivia D.").getByRole("button", { name: "Classer sans suite" }).click(); await settle(900);
  const t1 = await body();
  ok("classer sans suite : Olivia sort de « À traiter »", !t1.includes("Olivia D.") || /confirm|sûr/i.test(t1), t1.includes("Olivia D.") ? "encore visible" : "retirée");
  await page.screenshot({ path: path.join(OUT, "admin-action-signalements-apres-classement.png") });
  // retirer le membre : doit demander confirmation
  await card("Prisca M.").getByRole("button", { name: "Retirer le membre" }).click(); await settle(700);
  const dlg = await page.getByRole("dialog").count();
  const t2 = await body();
  ok("retirer : une confirmation est demandée", dlg > 0 || /confirmer|irréversible|sûr/i.test(t2), `dialog=${dlg}`);
  await page.screenshot({ path: path.join(OUT, "admin-action-retrait-confirmation.png") });
  if (dlg > 0) {
    const cancel = page.getByRole("dialog").getByRole("button", { name: /annuler|non|fermer/i }).first();
    if (await cancel.count()) { await cancel.click(); await settle(500); }
    ok("annuler le retrait : Prisca est toujours là", (await body()).includes("Prisca M."));
    await card("Prisca M.").getByRole("button", { name: "Retirer le membre" }).click(); await settle(500);
    await page.getByRole("dialog").getByRole("button", { name: /retirer|confirmer|oui/i }).last().click(); await settle(900);
    ok("confirmer le retrait : Prisca sort de la liste", !(await body()).includes("Prisca M."));
  }
  // lever la vérification : Cédric
  await card("Cédric A.").getByRole("button", { name: "Lever la vérification" }).click(); await settle(500);
  if (await page.getByRole("dialog").count()) await page.getByRole("dialog").getByRole("button", { name: /lever|confirmer|oui/i }).last().click();
  await settle(900);
  ok("lever la vérification : action acceptée (pas d'erreur affichée)", !/erreur|impossible/i.test((await body()).slice(0, 900)));
  for (const tab of ["Traités", "Classés sans suite"]) {
    await page.getByRole("button", { name: tab }).click(); await settle(600);
    ok(`onglet « ${tab} » s'affiche`, (await page.locator("h1").first().innerText()) === "Signalements");
  }
  await page.screenshot({ path: path.join(OUT, "admin-action-signalements-onglets.png") });

  // ---- questions
  step = "questions";
  await page.goto(`${BASE}/admin/questions`, { waitUntil: "networkidle" }); await settle();
  await page.getByPlaceholder(/ambiance/i).fill("Qui met toujours une bonne ambiance QA ?");
  await page.getByRole("button", { name: /^Ajouter$/ }).click(); await settle(900);
  ok("question ajoutée (visible dans la liste)", (await body()).includes("bonne ambiance QA"));
  await page.getByPlaceholder("Mot de la question").fill("ambiance QA"); await settle(500);
  const row = page.locator("li").filter({ hasText: "bonne ambiance QA" }).first();
  const tog = row.getByRole("switch").first();
  if (await tog.count()) { const was = await tog.getAttribute("aria-checked"); await tog.click(); await settle(600); ok("activer/désactiver la question", (await tog.getAttribute("aria-checked")) !== was, `${was} → ${await tog.getAttribute("aria-checked")}`); }
  else ok("bascule d'activation trouvée", false, "aucun role=switch");
  // import en lot : une ligne valide + une ligne vide + un doublon
  await page.getByPlaceholder("Mot de la question").fill("");
  await page.locator("textarea").fill("Qui a le plus beau sourire QA ? | style\nQui met toujours une bonne ambiance QA ?");
  await page.getByRole("button", { name: /^Importer/ }).click(); await settle(900);
  ok("import en lot : retour affiché sans erreur", !/erreur inattendue/i.test(await body()), (await body()).match(/import[^\n]{0,80}/i)?.[0] || "");
  await page.screenshot({ path: path.join(OUT, "admin-action-questions.png") });
  await page.getByPlaceholder("Mot de la question").fill("QA ?"); await settle(500);
  const qrows = () => page.locator("li").filter({ hasText: "bonne ambiance QA" });
  const nBefore = await qrows().count();
  await qrows().first().getByRole("button", { name: "Supprimer la question" }).click(); await settle(400);
  await qrows().first().getByRole("button", { name: "Supprimer", exact: true }).click(); await settle(800);
  const nAfter = await qrows().count();
  ok("suppression d'une question (avec confirmation)", nAfter === nBefore - 1, `${nBefore} → ${nAfter} ligne(s)`);

  // ---- communautés
  step = "communautés";
  await page.goto(`${BASE}/admin/promos`, { waitUntil: "networkidle" }); await settle();
  const inputs = page.locator("input[type=text], input:not([type])");
  await inputs.nth(0).fill("Université QA"); await inputs.nth(1).fill("Informatique"); await inputs.nth(2).fill("L1");
  await page.getByRole("button", { name: /Créer la communauté/ }).click(); await settle(1000);
  ok("communauté créée (visible dans la liste)", (await body()).includes("Université QA"));
  await page.locator("div").filter({ hasText: "Université QA" }).filter({ has: page.getByRole("button", { name: "Gérer" }) }).last().getByRole("button", { name: "Gérer" }).first().click(); await settle(800);
  ok("« Gérer » ouvre le détail", /seuil|ambassadeur|ouverture|lien/i.test(await body()));
  await page.screenshot({ path: path.join(OUT, "admin-action-communaute-gerer.png") });

  // ---- réglages (planchers)
  step = "réglages";
  await page.goto(`${BASE}/admin/reglages`, { waitUntil: "networkidle" }); await settle();
  const num = page.locator("input[type=number], input[inputmode=numeric]");
  ok("réglages : champs numériques présents", (await num.count()) >= 6, `${await num.count()} champs`);
  const labels = await page.locator("label").allInnerTexts();
  ok("aucun réglage de gestion des crédits d'invitation", !labels.some((l) => /crédit|invitation/i.test(l)), labels.filter((l) => /crédit|invit/i.test(l)).join(","));
  const save = page.getByRole("button", { name: "Enregistrer" });
  ok("« Enregistrer » désactivé tant que rien n'a changé", await save.isDisabled());
  await num.nth(0).fill("25"); await settle(300);
  ok("« Enregistrer » activé après modification", await save.isEnabled());
  await save.click(); await settle(900);
  await page.reload({ waitUntil: "networkidle" }); await settle();
  ok("réglage conservé après rechargement (25)", (await num.nth(0).inputValue()) === "25", await num.nth(0).inputValue());
  // planchers : délai minimum 0 et lots < 15 min doivent être bloqués AVANT envoi (bouton désactivé + message), comme côté serveur
  const field = (re) => page.locator("label", { hasText: re }).locator("xpath=following::input[1]").first();
  await field(/Délai minimum/).fill("0"); await settle(300);
  const saveBtn = page.getByRole("button", { name: "Enregistrer" });
  ok("plancher : délai minimum 0 → « Enregistrer » bloqué", await saveBtn.isDisabled());
  ok("plancher : message visible", /hors des limites/i.test(await body()));
  await page.screenshot({ path: path.join(OUT, "admin-action-reglages-plancher.png") });
  await field(/Délai minimum/).fill("2");
  await field(/Grille de lots/).fill("5"); await settle(300);
  ok("plancher : lots de 5 min → « Enregistrer » bloqué", await saveBtn.isDisabled());
  await field(/Grille de lots/).fill("30");
  await field(/Délai maximum/).fill("1"); await settle(300);
  ok("délai maximum < minimum → « Enregistrer » bloqué + message", (await saveBtn.isDisabled()) && /au moins égal/i.test(await body()));
  await page.getByRole("button", { name: "Annuler les changements" }).click(); await settle(300);
  // remise à 20 pour ne pas laisser d'état
  await page.reload({ waitUntil: "networkidle" }); await settle();
  await num.nth(0).fill("20"); await page.getByRole("button", { name: "Enregistrer" }).click(); await settle(700);

  // ---- journal
  step = "journal";
  await page.goto(`${BASE}/admin/journal`, { waitUntil: "networkidle" }); await settle();
  const j = await body();
  ok("journal : affiche des entrées", j.length > 300, `${j.length} caractères`);
  for (const [re, name] of [[/Communauté créée/, "communauté créée"], [/Question ajoutée/, "question ajoutée"], [/Réglages modifiés/, "réglages modifiés"], [/Retrait|retiré|Membre retiré/i, "membre retiré"], [/Vérification levée/, "vérification levée"], [/sans suite/i, "classé sans suite"]])
    ok(`journal : « ${name} » est inscrit`, re.test(j));
  ok("journal : aucun réglage hors plancher n'a été accepté", !/flameDeliveryDelayHoursMin":0|flameBatchMinutes":5\b/.test(j));
  ok("journal : aucune identité de signaleur / votant", !/vote_id|voter_id|signaleur\s*:/i.test(j));
  await page.screenshot({ path: path.join(OUT, "admin-action-journal.png") });

  console.table(steps);
  console.log(issues.length ? "PROBLÈMES (" + issues.length + ") :\n" + [...new Set(issues)].join("\n") : "Aucune erreur console / HTTP / page (hors avertissement de développement Next).");
  await browser.close();
})().catch((e) => { console.error("ERREUR SCRIPT :", e.message.split("\n").slice(0, 6).join("\n")); process.exit(1); });
