import { describe, expect, it, vi } from "vitest";
import { DbError, translateDbError, wrapRawRpc } from "@/lib/server/db";
import { ApiError, STATUS_BY_CODE } from "@/lib/server/errors";
import { classNicknameSchema, displayNameSchema, isNameAllowed, normalizeForbiddenWord } from "@/lib/server/names";
import { PHOTO_MAX_BYTES, sniffImage, stripJpegMetadata, validatePhoto } from "@/lib/server/photo";
import { loadConfig } from "@/lib/server/config";
import { isPreviewBot, readVisitorId, visitorSetCookie } from "@/lib/server/visitor";
import { fakeJpeg, fakePng } from "./helpers/app";

// La base garde les mots sous forme normalisée (lettres répétées réduites) : le test fait de même.
const FORBIDDEN = ["pute", "merde", "nique", "connard", "salope", "bite"].map(normalizeForbiddenWord);

describe("filtre de prénoms", () => {
  it("laisse passer les prénoms ordinaires, même quand un mot court est caché dedans", () => {
    for (const ok of ["Awa K.", "Koffi", "Jean-Marc", "N'Guessan", "Monique", "Cassandra", "Bitenya", "Yao", "Adjoua", "Hervé", "Élodie", "Mamadou Lamine", "Fatou D."]) {
      expect(isNameAllowed(ok, FORBIDDEN), ok).toBe(true);
    }
  });

  it("refuse les mots interdits, quelle que soit la casse, les accents, les séparateurs et les chiffres à la place des lettres", () => {
    for (const bad of ["Pute", "PUTE", "p.u.t.e", "p u t e", "pu-te", "Pvte".replace("v", "u"), "mèrde", "m3rde", "Merrrde", "N1que", "n!que", "Conn4rd", "c0nnard", "Sal0pe", "sa1ope"]) {
      expect(isNameAllowed(bad, FORBIDDEN), bad).toBe(false);
    }
  });

  it("les mots longs (6 lettres ou plus) sont aussi refusés à l'intérieur d'un autre mot ; les courts jamais", () => {
    expect(isNameAllowed("Grosconnard", FORBIDDEN)).toBe(false);
    expect(isNameAllowed("Moniquenique", FORBIDDEN)).toBe(true); // « nique » (5 lettres) accolé : toléré
    expect(isNameAllowed("Nique", FORBIDDEN)).toBe(false); // seul : refusé
    expect(isNameAllowed("Awa Nique", FORBIDDEN)).toBe(false); // mot isolé dans un nom composé
  });

  it("les mots enregistrés sont normalisés (minuscules, sans accents ni doublons de lettres)", () => {
    expect(normalizeForbiddenWord("Mèrrrde")).toBe("merde");
    expect(normalizeForbiddenWord(" C0NNARD ")).toBe("conard");
  });

  it("schémas : prénom 2 à 30 lettres, caractères restreints, espaces compactés ; surnom facultatif", () => {
    expect(displayNameSchema.parse("  Awa   K.  ")).toBe("Awa K.");
    for (const bad of ["A", "", "12", "<b>Awa</b>", "Awa😀", "a".repeat(31), "A.", "-Awa"]) {
      expect(displayNameSchema.safeParse(bad).success, bad).toBe(false);
    }
    expect(displayNameSchema.safeParse("Jean-Marc").success).toBe(true);
    expect(classNicknameSchema.parse("")).toBe("");
    expect(classNicknameSchema.parse("Le Pro")).toBe("Le Pro");
    expect(classNicknameSchema.safeParse("<script>").success).toBe(false);
    expect(classNicknameSchema.safeParse("x").success).toBe(false);
  });
});

describe("validation des photos", () => {
  it("accepte un JPEG et un PNG carrés, retire EXIF/GPS d'un JPEG sans toucher aux données image", () => {
    const jpeg = fakeJpeg(300);
    expect(Buffer.from(jpeg).includes(Buffer.from("GPS-SECRET-LOCATION"))).toBe(true);
    const ok = validatePhoto(jpeg);
    expect(ok).toMatchObject({ ext: "jpg", info: { mime: "image/jpeg", width: 300, height: 300 } });
    expect(Buffer.from(ok.bytes).includes(Buffer.from("GPS-SECRET-LOCATION"))).toBe(false);
    expect(ok.bytes.length).toBeLessThan(jpeg.length);
    expect(Array.from(ok.bytes.slice(0, 2))).toEqual([0xff, 0xd8]);
    expect(Array.from(ok.bytes.slice(-2))).toEqual([0xff, 0xd9]);
    expect(validatePhoto(fakePng(200, 200))).toMatchObject({ ext: "png", info: { mime: "image/png" } });
    expect(stripJpegMetadata(new Uint8Array([1, 2, 3]))).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("refuse : trop lourde, trop petite, trop grande, pas carrée, format inconnu, SVG/HTML, vide", () => {
    const rejects = (bytes: Uint8Array) => {
      try {
        validatePhoto(bytes);
      } catch (e) {
        expect(e).toBeInstanceOf(ApiError);
        expect((e as ApiError).code).toBe("photo_rejected");
        return true;
      }
      return false;
    };
    expect(rejects(fakeJpeg(256, PHOTO_MAX_BYTES))).toBe(true);
    expect(rejects(fakeJpeg(32))).toBe(true);
    expect(rejects(fakePng(2000, 2000))).toBe(true);
    expect(rejects(fakePng(400, 200))).toBe(true);
    expect(rejects(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'></svg>".repeat(2)))).toBe(true);
    expect(rejects(new TextEncoder().encode("<html><script>alert(1)</script></html>".repeat(3)))).toBe(true);
    expect(rejects(new Uint8Array(0))).toBe(true);
    expect(rejects(new Uint8Array(100))).toBe(true);
    // en-tête GIF : non accepté
    expect(rejects(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, ...new Array(60).fill(0)]))).toBe(true);
  });

  it("le type est lu dans les octets, jamais dans le nom ou le type déclaré", () => {
    expect(sniffImage(fakePng(128, 128)).mime).toBe("image/png");
    expect(sniffImage(fakeJpeg(128)).mime).toBe("image/jpeg");
  });
});

describe("traduction des erreurs de la base", () => {
  const quiet = () => vi.spyOn(console, "error").mockImplementation(() => undefined);

  it("les codes du contrat levés par SQL gardent leur statut et leur message", () => {
    const e = translateDbError(new DbError("shuffle_used", "P0001", "Tu as déjà mélangé."));
    expect(e).toMatchObject({ code: "shuffle_used", status: 409, message: "Tu as déjà mélangé." });
    expect(translateDbError(new DbError("pause_active", "P0001")).message).toContain("session");
    for (const code of Object.keys(STATUS_BY_CODE).filter((c) => c !== "internal")) {
      expect(translateDbError(new DbError(code, "P0001", "x")).status).toBe(STATUS_BY_CODE[code as keyof typeof STATUS_BY_CODE]);
    }
  });

  it("unicité -> 409, valeur invalide -> 422, référence -> 409 ; le reste -> 500 sans détail pour le client", () => {
    const spy = quiet();
    expect(translateDbError(new DbError("dup", "23505")).status).toBe(409);
    expect(translateDbError(new DbError("check", "23514")).status).toBe(422);
    expect(translateDbError(new DbError("text", "22P02")).status).toBe(422);
    expect(translateDbError(new DbError("fk", "23503")).status).toBe(409);
    const internal = translateDbError(new DbError('relation "profiles" secret detail', "42P01"));
    expect(internal).toMatchObject({ code: "internal", status: 500, message: "Erreur interne." });
    expect(translateDbError(new Error("boom")).status).toBe(500);
    // un message libre qui ressemble à un code mais levé par autre chose que P0001 n'est pas repris
    expect(translateDbError(new DbError("forbidden", "XX000")).status).toBe(500);
    spy.mockRestore();
  });

  it("wrapRawRpc convertit les erreurs et laisse passer les résultats", async () => {
    const db = wrapRawRpc(async (fn) => {
      if (fn === "ok") return { a: 1 };
      throw new DbError("not_found", "P0001");
    });
    expect(await db.rpc("ok")).toEqual({ a: 1 });
    await expect(db.rpc("ko")).rejects.toMatchObject({ code: "not_found", status: 404 });
  });
});

describe("configuration et cookie visiteur", () => {
  it("les valeurs factices (« placeholder ») ne comptent pas comme configurées", () => {
    const c = loadConfig({ NEXT_PUBLIC_SITE_URL: "https://x.test/", CRON_SECRET: "placeholder-secret", VAPID_PRIVATE_KEY: "placeholder", NEXT_PUBLIC_VAPID_PUBLIC_KEY: "placeholder", ADMIN_EMAILS: " A@x.test, b@x.test " } as unknown as NodeJS.ProcessEnv);
    expect(c).toMatchObject({ siteUrl: "https://x.test", cronSecret: null, vapid: null, singleAccountPerBrowser: true });
    expect([...c.adminEmails]).toEqual(["a@x.test", "b@x.test"]);
    const real = loadConfig({ CRON_SECRET: "s3cret-value", VAPID_PRIVATE_KEY: "priv", NEXT_PUBLIC_VAPID_PUBLIC_KEY: "pub", SINGLE_ACCOUNT_PER_BROWSER: "0" } as unknown as NodeJS.ProcessEnv);
    expect(real).toMatchObject({ cronSecret: "s3cret-value", singleAccountPerBrowser: false });
    expect(real.vapid).toMatchObject({ publicKey: "pub", privateKey: "priv" });
  });

  it("cookie fl_vid : HttpOnly, SameSite=Lax, Secure en production ; lecture stricte (uuid seulement)", () => {
    const id = crypto.randomUUID();
    expect(visitorSetCookie(id, { isProduction: true })).toMatch(/HttpOnly; SameSite=Lax; Secure$/);
    expect(visitorSetCookie(id, { isProduction: false })).not.toMatch(/Secure/);
    const req = (cookie: string) => new Request("https://x.test", { headers: { cookie } });
    expect(readVisitorId(req(`a=1; fl_vid=${id}; b=2`))).toBe(id);
    expect(readVisitorId(req("fl_vid=n-importe-quoi"))).toBeNull();
    expect(readVisitorId(new Request("https://x.test"))).toBeNull();
  });

  it("robots d'aperçu de lien exclus, navigateurs intégrés de TikTok/Instagram/WhatsApp Android comptés", () => {
    const ua = (s: string) => new Request("https://x.test", { headers: { "user-agent": s } });
    for (const bot of ["WhatsApp/2.23.20 A", "facebookexternalhit/1.1", "Googlebot/2.1", "curl/8.0", "Slackbot-LinkExpanding 1.0", "TelegramBot (like TwitterBot)"]) {
      expect(isPreviewBot(ua(bot)), bot).toBe(true);
    }
    expect(isPreviewBot(new Request("https://x.test"))).toBe(true); // pas d'user agent
    for (const human of [
      "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 musical_ly_2023 BytedanceWebview",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 300.0",
      "Mozilla/5.0 (Linux; Android 12; SM-A125F) AppleWebKit/537.36 Chrome/118 Mobile Safari/537.36",
    ]) {
      expect(isPreviewBot(ua(human)), human).toBe(false);
    }
  });
});
