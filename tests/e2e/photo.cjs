// QA photo de profil — EN MODE SIMULÉ : ajout, recadrage (glisser + zoom), enregistrement, affichage de la photo à la place de l'initiale,
// refus d'un fichier non image, suppression, puis revue admin (valider / retirer). Captures : tests/e2e/screenshots/photo-*.png.
// Usage : NEXT_PUBLIC_API_MOCKS=1 npx next dev -p 3198 puis BASE=http://localhost:3198 PHOTO=/chemin/portrait.jpg node tests/e2e/photo.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require("playwright");
const path = require("node:path");
const BASE = process.env.BASE || "http://localhost:3198";
const PHOTO = process.env.PHOTO;
const OUT = path.join(__dirname, "screenshots");
const DEV_NOISE = /instant navigation|instant-unrendered-segment/;

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "fr-FR", hasTouch: true })).newPage();
  const issues = [];
  const steps = [];
  page.on("pageerror", (e) => issues.push("pageerror: " + e.message.split("\n")[0]));
  page.on("console", (m) => m.type() === "error" && !DEV_NOISE.test(m.text()) && issues.push("console.error: " + m.text().split("\n")[0].slice(0, 200)));
  page.on("response", (r) => r.status() >= 400 && issues.push(`http ${r.status()} ${r.url().replace(BASE, "")}`));
  const ok = (n, c, d = "") => steps.push({ étape: n, résultat: c ? "OK" : "ÉCHEC", détail: String(d).slice(0, 80) });
  const hide = () => page.addStyleTag({ content: "nextjs-portal{display:none !important}" });

  await page.goto(`${BASE}/j/esatic-rt-l3`, { waitUntil: "networkidle" });
  await page.getByText("Rejoindre ma communauté").first().click();
  await page.waitForURL("**/profil"); await page.waitForLoadState("networkidle");
  await page.locator("input[type=text], input:not([type])").first().fill("Awa K.");
  await page.getByText("J'ai 18 ans ou plus").click();
  await page.locator("form button").last().click();
  await page.waitForURL("**/sondage");

  await page.goto(`${BASE}/reglages`, { waitUntil: "networkidle" }); await hide();
  ok("réglages : « Ajouter ma photo » proposé", await page.getByRole("button", { name: "Ajouter ma photo" }).first().isVisible());
  await page.screenshot({ path: path.join(OUT, "photo-01-reglages-sans-photo.png") });

  await page.getByRole("button", { name: "Ajouter ma photo" }).first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, "photo-02-choisir.png") });

  // fichier non image : refusé avec un message clair
  const fake = path.join(__dirname, "..", "..", "package.json");
  await page.locator("input[type=file]").setInputFiles(fake);
  await page.waitForTimeout(400);
  ok("fichier non image refusé avec message", /JPEG, PNG ou WebP|Impossible de lire/.test(await page.locator("body").innerText()));

  await page.locator("input[type=file]").setInputFiles(PHOTO);
  await page.getByText("Recadre ta photo").waitFor();
  await page.waitForTimeout(400);
  ok("zone de recadrage affichée", await page.getByRole("group", { name: /recadrage/i }).isVisible());
  await page.screenshot({ path: path.join(OUT, "photo-03-recadrage.png") });

  // zoom + déplacement (glisser)
  await page.locator("input[type=range]").fill("2");
  const box = await page.getByRole("group", { name: /recadrage/i }).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 30, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, "photo-04-zoom-glisse.png") });

  await page.getByRole("button", { name: "Enregistrer ma photo" }).click();
  await page.getByText("Photo enregistrée").waitFor({ timeout: 8000 });
  await page.waitForTimeout(600);
  const src = await page.locator("img[src^='data:image/jpeg']").first().getAttribute("src");
  ok("l'avatar affiche la photo (plus l'initiale)", !!src, `${Math.round((src || "").length / 1366)} Ko env.`);
  const bytes = Buffer.from((src || "").split(",")[1] || "", "base64");
  ok("photo envoyée ≤ 300 Ko, JPEG", bytes.length > 0 && bytes.length <= 300 * 1024 && bytes[0] === 0xff && bytes[1] === 0xd8, `${Math.round(bytes.length / 1024)} Ko`);
  ok("photo envoyée sans métadonnées EXIF", !bytes.includes(Buffer.from("Exif")));
  await hide();
  await page.screenshot({ path: path.join(OUT, "photo-05-reglages-avec-photo.png") });

  // la photo apparaît dans le sondage (profil courant non candidat : on contrôle surtout l'absence d'erreur) puis revue admin
  await page.goto(`${BASE}/admin/photos?fl_role=admin`, { waitUntil: "networkidle" }); await hide();
  ok("admin : la photo est dans « À vérifier »", /Awa K\./.test(await page.locator("body").innerText()) && (await page.getByRole("img", { name: /Photo de Awa/ }).count()) === 1);
  await page.screenshot({ path: path.join(OUT, "photo-06-admin-a-verifier.png") });
  await page.getByRole("button", { name: "Valider" }).click(); await page.waitForTimeout(700);
  ok("admin : valider fait sortir la photo de la file", /Rien à vérifier/.test(await page.locator("body").innerText()));
  await page.getByRole("button", { name: "Validées" }).click(); await page.waitForTimeout(600);
  ok("admin : la photo est dans « Validées »", (await page.getByRole("img", { name: /Photo de Awa/ }).count()) === 1);
  await page.getByRole("button", { name: "Retirer", exact: true }).click(); await page.getByRole("button", { name: "Retirer la photo" }).click(); await page.waitForTimeout(700);
  ok("admin : retirer supprime la photo", /Aucune photo validée/.test(await page.locator("body").innerText()));
  await page.goto(`${BASE}/admin/journal?fl_role=admin`, { waitUntil: "networkidle" });
  const j = await page.locator("body").innerText();
  ok("journal : photo validée et retirée inscrites", /Photo validée/.test(j) && /Photo retirée/.test(j));

  // suppression par l'utilisateur
  await page.goto(`${BASE}/reglages?fl_role=player`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Ajouter ma photo" }).first().click();
  await page.locator("input[type=file]").setInputFiles(PHOTO);
  await page.getByRole("button", { name: "Enregistrer ma photo" }).click(); await page.getByText("Photo enregistrée").waitFor({ timeout: 8000 });
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Modifier ma photo" }).first().click(); await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Supprimer ma photo" }).click(); await page.getByText("Photo supprimée").waitFor({ timeout: 8000 });
  await page.waitForTimeout(500);
  ok("suppression : retour à l'initiale", (await page.locator("img[src^='data:image']").count()) === 0 && (await page.getByRole("button", { name: "Ajouter ma photo" }).count()) > 0);

  console.table(steps);
  console.log(issues.length ? "PROBLÈMES :\n" + [...new Set(issues)].join("\n") : "Aucune erreur console / HTTP / page.");
  await browser.close();
})().catch((e) => { console.error("ERREUR SCRIPT :", e.message.split("\n").slice(0, 6).join("\n")); process.exit(1); });
