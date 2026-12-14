import { receiveStudy } from "../../../lib/study.ts";
import { postJSON } from "../../../lib/post.ts";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site")
    return new Response(null, { status: 403 });
  return postJSON(request, "study", receiveStudy);
}
