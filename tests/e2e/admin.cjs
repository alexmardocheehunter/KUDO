// QA admin — parcourt les 6 pages admin EN MODE SIMULÉ (rôle « admin » puis « ambassadeur » puis « joueur »), relève les erreurs
// console, les réponses HTTP ≥ 400 et les débordements horizontaux, et capture des écrans dans tests/e2e/screenshots/admin-*.png.
// Usage (le serveur doit tourner en mode simulé) :
//   NEXT_PUBLIC_API_MOCKS=1 npx next dev -p 3197      # dans un terminal
//   BASE=http://localhost:3197 node tests/e2e/admin.cjs
// Limite assumée : le mode simulé ne prouve ni la connexion Google réelle, ni les politiques RLS, ni les données réelles.
/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require("playwright");
const path = require("node:path");

const BASE = process.env.BASE || "http://localhost:3197";
const OUT = path.join(__dirname, "screenshots");
// Avertissement de développement Next (validation « instant navigation »), non bloquant et absent du build : présent aussi sur les écrans joueur.
const DEV_NOISE = /instant navigation|instant-unrendered-segment/;
const PAGES = [
  ["tableau de bord", "/admin"],
  ["signalements", "/admin/signalements"],
  ["communautés", "/admin/promos"],
  ["questions", "/admin/questions"],
  ["réglages", "/admin/reglages"],
  ["journal", "/admin/journal"],
];

(async () => {
  const browser = await chromium.launch();
  const issues = [];
  const rows = [];

  async function session(role, viewport, tag) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: "fr-FR", colorScheme: "light" });
    const page = await ctx.newPage();
    let current = "";
    const note = (kind, msg) => !DEV_NOISE.test(msg) && issues.push(`[${tag}/${role}] ${current} — ${kind}: ${msg}`);
    page.on("pageerror", (e) => note("pageerror", e.message.split("\n")[0]));
    page.on("console", (m) => m.type() === "error" && note("console.error", m.text().split("\n")[0].slice(0, 200)));
    page.on("response", (r) => r.status() >= 400 && note("http " + r.status(), r.url().replace(BASE, "")));
    page.on("requestfailed", (r) => note("requestfailed", r.url().replace(BASE, "") + " " + (r.failure()?.errorText || "")));

    // inscription simulée (crée la session locale), puis on force le rôle
    current = "inscription";
    await page.goto(`${BASE}/j/esatic-rt-l3`, { waitUntil: "networkidle" });
    await page.getByText("Rejoindre ma communauté").first().click();
    await page.waitForURL("**/profil");
    await page.waitForLoadState("networkidle");
    await page.locator("input[type=text], input:not([type])").first().fill("Awa K.");
    await page.getByText("J'ai 18 ans ou plus").click();
    await page.locator("form button").last().click();
    await page.waitForURL("**/sondage");

    for (const [i, [name, url]] of PAGES.entries()) {
      current = name;
      await page.goto(`${BASE}${url}?fl_role=${role}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(700);
      await page.addStyleTag({ content: "nextjs-portal{display:none !important}" });
      const info = await page.evaluate(() => ({
        h1: [...document.querySelectorAll("h1")].map((h) => h.textContent.trim()).join(" | "),
        text: document.body.innerText.length,
        scrollX: document.documentElement.scrollWidth > window.innerWidth + 1,
        flamme: (document.body.innerText.match(/flamme/gi) || []).length,
        denied: /accès réservé/i.test(document.querySelector("h1")?.textContent || ""),
        path: location.pathname,
      }));
      rows.push({ rôle: role, vue: tag, page: name, chemin: info.path, h1: info.h1.slice(0, 40), caractères: info.text, débordement_h: info.scrollX, mots_flamme: info.flamme, refus_affiché: info.denied });
      if (role === "admin" || i === 0) await page.screenshot({ path: path.join(OUT, `admin-${tag}-${role}-${String(i + 1).padStart(2, "0")}-${url.split("/").pop() || "tableau"}.png`), fullPage: false });
    }
    await ctx.close();
  }

  await session("admin", { width: 1280, height: 800 }, "bureau");
  await session("admin", { width: 390, height: 844 }, "mobile");
  await session("ambassador", { width: 1280, height: 800 }, "bureau");
  await session("player", { width: 1280, height: 800 }, "bureau");

  console.table(rows);
  console.log(issues.length ? "PROBLÈMES (" + issues.length + ") :\n" + [...new Set(issues)].join("\n") : "Aucune erreur console / HTTP / page.");
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
