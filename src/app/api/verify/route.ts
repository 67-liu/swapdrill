import { postJSON } from "../../../lib/post.ts";
import { verifyReceipt } from "../../../lib/receipt.ts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return postJSON(request, "verify", verifyReceipt);
}
