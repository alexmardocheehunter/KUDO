// Génère les icônes de l'application à partir du symbole KUDO « K en trois gestes » (docs/brand/KUDO-Systeme-de-marque.html).
//
//   node docs/brand/make-icons.cjs
//
// Écrit : public/icons/{icon.svg, icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png (180), badge-96.png}
// et src/app/favicon.ico (16, 32 et 48 px, PNG intégrés). Rendu avec Chromium via Playwright (préinstallé dans l'environnement
// cloud ; `require` volontaire : Playwright n'est résolu que par `require`). Aucun réseau, aucune dépendance à installer.
//
// Choix : fond chocolat 950 (#1A110D), fût et branches crème (#F7F1EC), point corail (#E0704F, thème par défaut). La géométrie
// du symbole (grille 200 u., fût 36 de large, point r = 16, branches à ±42,5°, trait 34) est reprise telle quelle de la marque.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const path = require("node:path");

let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("/opt/node-tools/node_modules/playwright"));
}

const ROOT = path.join(__dirname, "..", "..");
const CHOC_950 = "#1A110D";
const CREAM = "#F7F1EC";
const CORAIL = "#E0704F";

// Boîte englobante du symbole dans la grille 200 u. : x 30 → 191 (bout de branche 174 + demi-trait 17), y 11.5 → 188.5 ; hauteur 177, centre (110,5 ; 100).
const SYM_H = 177;
const CX = 110.5;
const CY = 100;

function symbol({ ink, dot }) {
  return (
    `<rect x="30" y="20" width="36" height="160" rx="18" fill="${ink}"/>` +
    `<circle cx="96" cy="100" r="16" fill="${dot}"/>` +
    `<path d="M132 67L174 28.5" stroke="${ink}" stroke-width="34" stroke-linecap="round" fill="none"/>` +
    `<path d="M132 133L174 171.5" stroke="${ink}" stroke-width="34" stroke-linecap="round" fill="none"/>`
  );
}

/** Icône carrée de `size` px : `fill` = part de la hauteur occupée par le symbole, `rx` = arrondi (0 = pleine page, pour maskable / iOS). */
function iconSvg(size, { fill, rx = 0, bg = CHOC_950, ink = CREAM, dot = CORAIL, transparentBg = false }) {
  const k = (fill * size) / SYM_H;
  const bgRect = transparentBg ? "" : `<rect width="${size}" height="${size}" rx="${rx}" fill="${bg}"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">` +
    bgRect +
    `<g transform="translate(${size / 2} ${size / 2}) scale(${k.toFixed(5)}) translate(${-CX} ${-CY})">${symbol({ ink, dot })}</g></svg>`
  );
}

function ico(pngs) {
  // ICO : en-tête 6 octets, une entrée de 16 octets par image, puis les PNG bruts.
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = 6 + 16 * pngs.length;
  const entries = pngs.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt16LE(1, 4); // plans
    e.writeUInt16LE(32, 6); // bits par pixel
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([head, ...entries, ...pngs.map((p) => p.data)]);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  async function png(svg, size, { transparent = false } = {}) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg}`);
    return page.screenshot({ type: "png", omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
  }
  const out = (rel, data) => {
    const file = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    console.log("écrit", rel, `(${data.length} octets)`);
  };

  // « any » : coins arrondis (rx 22 % de la taille), symbole = 62 % de la hauteur.
  const any = (s) => iconSvg(s, { fill: 0.62, rx: Math.round(s * 0.22) });
  out("public/icons/icon.svg", Buffer.from(any(512) + "\n"));
  out("public/icons/icon-192.png", await png(any(192), 192, { transparent: true }));
  out("public/icons/icon-512.png", await png(any(512), 512, { transparent: true }));
  // « maskable » : pleine page, symbole dans la zone de sécurité (cercle central de 80 %) → 50 % de la hauteur.
  out("public/icons/icon-maskable-512.png", await png(iconSvg(512, { fill: 0.5 }), 512));
  // iOS applique son propre masque : pleine page, 180 px.
  out("public/icons/apple-touch-icon.png", await png(iconSvg(180, { fill: 0.58 }), 180));
  // Badge de notification Android : monochrome (blanc sur transparent), point compris.
  out("public/icons/badge-96.png", await png(iconSvg(96, { fill: 0.78, transparentBg: true, ink: "#fff", dot: "#fff" }), 96, { transparent: true }));

  // Favicon : symbole plus grand pour rester lisible à 16 px.
  const fav = [];
  for (const s of [16, 32, 48]) fav.push({ size: s, data: await png(iconSvg(s, { fill: 0.78, rx: Math.round(s * 0.2) }), s, { transparent: true }) });
  out("src/app/favicon.ico", ico(fav));

  await browser.close();
})();
