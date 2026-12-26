import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { parse } from "jsonc-parser";
import { expect, it } from "vitest";

it("exchanges the buyer code using native Worker fetch and stops on a provider redirect at either step", async () => {
  const web = fileURLToPath(new URL("../../", import.meta.url));
  const config = parse(readFileSync(web + "wrangler.jsonc", "utf8"));
  const bundle = await build({
    stdin: {
      resolveDir: web,
      contents: `
    import { exchangeLicense } from "./src/lib/billing/appsumo";
    export default { async fetch() {
      try { return new Response(await exchangeLicense("fixture-code","https://app.example.test/api/appsumo/callback",
        {APPSUMO_CLIENT_ID:"fixture-client",APPSUMO_CLIENT_SECRET:"fixture-secret"})); }
      catch { return new Response(null,{status:422}); }
    }};`,
    },
    bundle: true,
    format: "esm",
    write: false,
  });
  const key = crypto.randomUUID();
  const calls: string[] = [];
  let redirectPath = "";
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundle.outputFiles[0]!.text,
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      outboundService: async (request: Pick<Request, "url" | "method" | "text">) => {
        const url = new URL(request.url);
        expect(url.origin).toBe("https://appsumo.com");
        calls.push(url.pathname);
        if (url.pathname === redirectPath)
          return new Response(null, {
            status: 302,
            headers: { Location: "https://example.test/redirect" },
          });
        if (url.pathname === "/openid/token/") {
          expect(request.method).toBe("POST");
          expect(Object.fromEntries(new URLSearchParams(await request.text()))).toEqual({
            code: "fixture-code",
            client_id: "fixture-client",
            client_secret: "fixture-secret",
            redirect_uri: "https://app.example.test/api/appsumo/callback",
            grant_type: "authorization_code",
          });
          return Response.json({ access_token: "fixture-token" });
        }
        expect(url.pathname).toBe("/openid/license_key/");
        expect(url.searchParams.get("access_token")).toBe("fixture-token");
        return Response.json({ license_key: key, status: "active" });
      },
    }),
  );
  try {
    for (const path of ["", "/openid/token/", "/openid/license_key/"]) {
      redirectPath = path;
      calls.length = 0;
      const response = await mf.dispatchFetch("https://worker.example.test/");
      expect(response.status).toBe(path ? 422 : 200);
      if (!path) expect(await response.text()).toBe(key);
      expect(calls).toEqual(
        path === "/openid/token/" ? [path] : ["/openid/token/", "/openid/license_key/"],
      );
    }
  } finally {
    await mf.dispose();
  }
}, 30000);
