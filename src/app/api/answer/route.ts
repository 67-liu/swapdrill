import { postJSON } from "../../../lib/post.ts";
import { answer } from "../../../lib/sessions.ts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return postJSON(request, "answer", answer);
}
