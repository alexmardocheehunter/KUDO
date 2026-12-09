import { describe, expect, it } from "vitest";
import nextConfig, { buildCsp, buildSecurityHeaders } from "../../next.config";

const env = (over: Record<string, string | undefined> = {}) =>
  ({ NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: "https://abcd1234.supabase.co", ...over }) as unknown as NodeJS.ProcessEnv;

const header = (list: Array<{ key: string; value: string }>, key: string) => list.find((h) => h.key.toLowerCase() === key.toLowerCase())?.value;
const directive = (csp: string, name: string) =>
  csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith(`${name} `) || d === name);

describe("en-têtes de sécurité (next.config.ts)", () => {
  it("headers() s'applique à toutes les routes et porte les 6 en-têtes exigés", async () => {
    const rules = await nextConfig.headers!();
    expect(rules).toHaveLength(1);
    expect(rules[0].source).toBe("/:path*");
    const keys = rules[0].headers.map((h) => h.key);
    for (const k of ["Content-Security-Policy", "Strict-Transport-Security", "X-Frame-Options", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy"]) {
      expect(keys, k).toContain(k);
    }
  });

  it("valeurs : HSTS 2 ans, DENY, nosniff, referrer, permissions fermées", () => {
    const h = buildSecurityHeaders(env());
    expect(header(h, "Strict-Transport-Security")).toMatch(/^max-age=63072000; includeSubDomains/);
    expect(header(h, "X-Frame-Options")).toBe("DENY");
    expect(header(h, "X-Content-Type-Options")).toBe("nosniff");
    expect(header(h, "Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    const perms = header(h, "Permissions-Policy")!;
    for (const f of ["camera=()", "microphone=()", "geolocation=()", "payment=()"]) expect(perms).toContain(f);
  });

  it("CSP : compatible Supabase (URL du projet), Turnstile et Google OAuth ; polices locales ; aucun cadre autorisé", () => {
    const csp = buildCsp(env());
    expect(directive(csp, "default-src")).toBe("default-src 'self'");
    // Supabase : l'URL du projet (HTTP et WebSocket), pas un joker large
    expect(directive(csp, "connect-src")).toContain("https://abcd1234.supabase.co");
    expect(directive(csp, "connect-src")).toContain("wss://abcd1234.supabase.co");
    expect(directive(csp, "connect-src")).not.toContain("*.supabase.co");
    // Turnstile : script, cadre et connexion
    expect(directive(csp, "script-src")).toContain("https://challenges.cloudflare.com");
    expect(directive(csp, "frame-src")).toBe("frame-src https://challenges.cloudflare.com");
    expect(directive(csp, "connect-src")).toContain("https://challenges.cloudflare.com");
    // Google OAuth : redirection de formulaire autorisée, aucun script Google
    expect(directive(csp, "form-action")).toContain("https://accounts.google.com");
    expect(csp).not.toMatch(/script-src[^;]*google/);
    // polices locales uniquement, pas de fournisseur de polices tiers
    expect(directive(csp, "font-src")).toBe("font-src 'self' data:");
    expect(csp).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    // pas de cadre, pas de plugin, base fixée, mise à niveau HTTPS
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("CSP : jamais `unsafe-eval` en production, ni source générique (*) ou http: en production", () => {
    const csp = buildCsp(env());
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/(^|[\s;])\*([\s;]|$)/);
    expect(csp).not.toMatch(/\shttp:(\s|;|$)/);
    expect(directive(csp, "script-src")).not.toContain("*");
  });

  it("sans NEXT_PUBLIC_SUPABASE_URL : retombe sur *.supabase.co ; URL locale http : ws:// accepté", () => {
    const fallback = buildCsp(env({ NEXT_PUBLIC_SUPABASE_URL: undefined }));
    expect(directive(fallback, "connect-src")).toContain("https://*.supabase.co");
    expect(directive(fallback, "connect-src")).toContain("wss://*.supabase.co");
    const local = buildCsp(env({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }));
    expect(directive(local, "connect-src")).toContain("http://127.0.0.1:54321");
    expect(directive(local, "connect-src")).toContain("ws://127.0.0.1:54321");
    const broken = buildCsp(env({ NEXT_PUBLIC_SUPABASE_URL: "pas une url" }));
    expect(directive(broken, "connect-src")).toContain("https://*.supabase.co");
  });

  it("en développement : `unsafe-eval` et WebSocket local autorisés, pas de HSTS ni de mise à niveau HTTPS", () => {
    const dev = env({ NODE_ENV: "development" });
    const csp = buildCsp(dev);
    expect(directive(csp, "script-src")).toContain("'unsafe-eval'");
    expect(directive(csp, "connect-src")).toContain("ws://localhost:*");
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(header(buildSecurityHeaders(dev), "Strict-Transport-Security")).toBeUndefined();
  });
});
