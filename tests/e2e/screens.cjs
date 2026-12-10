// QA / marque — captures mobile (390 px) du parcours joueur EN MODE SIMULÉ + contrôle « aucun texte Flamme visible ».
// Jeu de captures (marque « La Voix », jour + corail) : 01 accueil, 02 inscription, 03 séance, 04 pause, 05 Kudos (retournement),
// 06 carte de partage (écran) et 06b (image 1080×1920 telle que générée), puis 07 nuit et 08 thème bleu en preuve.
// Usage (le serveur doit tourner en mode simulé) :
//   NEXT_PUBLIC_API_MOCKS=1 npx next dev -p 3193      # dans un terminal
//   BASE=http://localhost:3193 node tests/e2e/screens.cjs
// Chromium et Playwright sont préinstallés dans l'environnement cloud (`require("playwright")`, aucune installation).
// `require` volontaire : Playwright est préinstallé dans l'environnement et n'est résolu que par `require` (pas par `import`).
/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require("playwright");
const path = require("node:path");

const BASE = process.env.BASE || "http://localhost:3193";
const OUT = path.join(__dirname, "screenshots");

/** Tout ce qu'une personne peut lire ou entendre : texte visible, titre, méta, alt, aria-label, placeholder, title. */
async function visibleStrings(page) {
  return page.evaluate(() => {
    const out = [document.title, document.body.innerText];
    document.querySelectorAll("meta[name=description],meta[property^='og:'],meta[name^='twitter:']").forEach((m) => out.push(m.content || ""));
    document.querySelectorAll("[alt],[aria-label],[placeholder],[title]").forEach((e) =>
      ["alt", "aria-label", "placeholder", "title"].forEach((a) => e.getAttribute(a) && out.push(e.getAttribute(a))));
    return out.join("\n");
  });
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: "fr-FR", colorScheme: "light" });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message.split("\n")[0]));
  page.on("console", (m) => m.type() === "error" && consoleErrors.push("console.error: " + m.text().split("\n")[0].slice(0, 160)));

  const results = [];
  const check = async (name, file, wait = 700) => {
    await page.waitForTimeout(wait); // laisse finir les animations d'entrée (~300 ms) : un débordement transitoire n'est pas un défilement
    // masque le bouton « Next.js Dev Tools » (mode développement uniquement, absent en production) pour des captures propres
    await page.addStyleTag({ content: "nextjs-portal{display:none !important}" });
    const text = await visibleStrings(page);
    const flamme = text.match(/flamme/gi) || [];
    const countedKudos = text.match(/\b\d+\s*(kudos?|flammes?)\s+(reçus?|re[cç]u)/gi) || [];
    const scrollsX = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    if (file) await page.screenshot({ path: path.join(OUT, file) });
    results.push({ écran: name, url: page.url().replace(BASE, ""), fichier: file || "-", mots_flamme: flamme.length, décomptes_kudos_reçus: countedKudos, défilement_horizontal: scrollsX });
  };

  // 1. accueil (lien d'invitation d'une communauté ouverte)
  await page.goto(`${BASE}/j/esatic-rt-l3`, { waitUntil: "networkidle" });
  await check("accueil", "01-accueil.png");

  // 2. inscription (formulaire rempli : prénom + case 18 ans)
  await page.getByText("Rejoindre ma communauté").first().click();
  await page.waitForURL("**/profil");
  await page.waitForLoadState("networkidle");
  await page.locator("input[type=text], input:not([type])").first().fill("Awa K.");
  // la case est un <input> masqué (sr-only) recouvert par une pastille : on clique le libellé, comme le ferait une personne
  await page.getByText("J'ai 18 ans ou plus").click();
  if (!(await page.getByRole("checkbox").isChecked())) throw new Error("la case « 18 ans ou plus » n'est pas cochée après le clic sur son libellé");
  await check("inscription", "02-inscription.png");

  // 3. séance de vote (question 1/12)
  await page.locator("form button").last().click();
  await page.waitForURL("**/sondage");
  await page.getByText(/QUESTION 1\/12/i).waitFor();
  await check("séance", "03-seance.png");

  // preuves de thème : la NUIT (choix libre dans Réglages, mémorisé sur l'appareil) puis la couleur BLEUE, avec un vote qui part (vague + remplissage)
  const reloadSeance = async () => { await page.reload({ waitUntil: "networkidle" }); await page.getByText(/QUESTION \d+\/12/i).waitFor(); };
  await page.evaluate(() => localStorage.setItem("fl_theme", "dark"));
  await reloadSeance();
  await page.getByRole("button", { name: /^Choisir / }).first().click();
  await check("séance (nuit, vote en cours)", "07-nuit-seance.png", 380);
  await page.evaluate(() => { localStorage.setItem("fl_theme", "light"); localStorage.setItem("fl_accent", "bleu"); });
  await reloadSeance();
  await page.getByRole("button", { name: /^Choisir / }).first().click();
  await check("séance (bleu, vote en cours)", "08-theme-bleu-seance.png", 380);
  await page.evaluate(() => localStorage.removeItem("fl_accent"));
  await reloadSeance();

  // 4. fin de séance : on vote jusqu'à la pause (compte à rebours), puis on écarte les invitations (installer, notifications)
  for (let i = 0; i < 14; i++) {
    const card = page.getByRole("button", { name: /^Choisir / }).first();
    if (!(await card.count())) break;
    await card.click();
    await page.waitForTimeout(1250);
  }
  await page.waitForTimeout(1900);
  for (const label of ["Plus tard", "Pas maintenant", "Fermer"]) {
    const b = page.getByRole("button", { name: label, exact: true }).first();
    if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); await page.waitForTimeout(500); }
  }
  await check("pause", "04-pause.png", 900);

  // 5. Kudos reçus (retournement + reflet des nouveaux : on attend la fin des 1000 + 1400 ms)
  await page.getByRole("link", { name: /Kudos/ }).first().click();
  await page.waitForURL("**/flammes");
  await page.waitForLoadState("networkidle");
  await check("Kudos", "05-kudos.png", 1800);

  // carte de partage : « Partager » est un lien vers /flammes/<id> (c'est l'écran de la carte « sans décompte »)
  const share = page.locator("a[href^='/flammes/']").first();
  if (!(await share.count())) throw new Error("aucun bouton « Partager » trouvé sur l'écran Kudos");
  await Promise.all([page.waitForURL(/\/flammes\/[^/]+$/), share.click()]);
  await page.waitForLoadState("networkidle");
  // l'image de la carte est générée à la demande (1re compilation lente en mode dev) : on attend qu'elle soit réellement affichée
  await page.waitForFunction(() => [...document.images].some((i) => i.complete && i.naturalWidth > 200), null, { timeout: 90000 });
  await check("carte de partage", "06-carte-partage.png");
  // la carte elle-même (1080×1920), telle que générée par la route d'aperçu simulé
  const cardSrc = await page.evaluate(() => [...document.images].find((i) => i.naturalWidth > 200)?.currentSrc || "");
  if (cardSrc) {
    const res = await ctx.request.get(cardSrc);
    if (res.ok()) require("node:fs").writeFileSync(path.join(OUT, "06b-carte-image.png"), await res.body());
  }

  // contrôles sans capture : réglages, pages légales, hors-ligne, manifeste
  for (const [name, url] of [["réglages", "/reglages"], ["conditions", "/conditions"], ["confidentialité", "/confidentialite"], ["suppression des données", "/suppression-donnees"], ["hors-ligne", "/offline.html"]]) {
    await page.goto(`${BASE}${url}`, { waitUntil: "networkidle" });
    await check(name, null);
  }
  // manifeste : seuls les champs AFFICHÉS comptent (les `url` de raccourcis, comme « /flammes », sont des routes techniques)
  const manifest = await (await ctx.request.get(`${BASE}/manifest.webmanifest`)).json();
  const shown = [manifest.name, manifest.short_name, manifest.description, ...(manifest.shortcuts || []).flatMap((x) => [x.name, x.short_name])].join("\n");
  results.push({ écran: "manifest.webmanifest (champs affichés)", url: "/manifest.webmanifest", fichier: "-", mots_flamme: (shown.match(/flamme/gi) || []).length, décomptes_kudos_reçus: [], défilement_horizontal: false });

  console.table(results);
  console.log("erreurs console :", JSON.stringify([...new Set(consoleErrors)], null, 1));
  const bad = results.filter((r) => r.mots_flamme > 0 || r.décomptes_kudos_reçus.length > 0 || r.défilement_horizontal);
  console.log(bad.length ? `ÉCHEC : ${JSON.stringify(bad)}` : "OK : aucun « Flamme » visible, aucun décompte de Kudos reçus, aucun défilement horizontal.");
  await browser.close();
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
