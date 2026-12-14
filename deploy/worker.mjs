import { GET as daily } from "../src/app/api/daily-challenge/route.ts";
import { GET as practice } from "../src/app/api/practice/route.ts";
import { GET as inspect } from "../src/app/api/inspect/route.ts";
import { GET as quote } from "../src/app/api/quote/route.ts";
import { POST as answer } from "../src/app/api/answer/route.ts";
import { POST as verify } from "../src/app/api/verify/route.ts";
import { POST as study } from "../src/app/api/study/route.ts";
import { configureStudyStore } from "../src/lib/study.ts";
import { configureSessionStore } from "../src/lib/sessions.ts";
import { d1Store, studyWriter } from "./d1.mjs";
import assets from "swapdrill:public";
import { env } from "cloudflare:workers";

configureSessionStore(d1Store(env.DB));
configureStudyStore(studyWriter(env.DB));

const routes = new Map([
  ["/api/daily-challenge", ["GET", daily]],
  ["/api/practice", ["GET", practice]],
  ["/api/inspect", ["GET", inspect]],
  ["/api/quote", ["GET", quote]],
  ["/api/answer", ["POST", answer]],
  ["/api/verify", ["POST", verify]],
  ["/api/study", ["POST", study]],
]);

const headers = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const route = routes.get(pathname);
    if (route) {
      if (request.method !== route[0]) return new Response(null, { status: 405, headers: { Allow: route[0] } });
      if (!env.DB || !env.SWAPDRILL_SCORE_SECRET)
        return Response.json(
          { error: { code: "INTERNAL_ERROR", message: "The session store is unavailable." } },
          { status: 503 },
        );
      const response = await route[1](request);
      for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      return response;
    }
    if (!Object.hasOwn(assets, pathname)) return new Response("Not found", { status: 404 });
    if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
    const [type, data] = assets[pathname];
    return new Response(request.method === "HEAD" ? null : Buffer.from(data, "base64"), {
      headers: {
        ...headers,
        "Content-Type": type,
        "Cache-Control": pathname.startsWith("/_next/") ? "public,max-age=31536000,immutable" : "no-cache",
      },
    });
  },
};
