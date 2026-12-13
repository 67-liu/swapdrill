import assert from "node:assert/strict";
import { PublicKey } from "@solana/web3.js";

export const SOLANA_PATH = "/api/v3/onchain/networks/solana";

export function mintFor(id) {
  const bytes = Buffer.alloc(32);
  bytes.writeUInt32BE(id, 28);
  return new PublicKey(bytes).toBase58();
}

export function mockUpstreams(t, respond) {
  const env = {
    COINGECKO_API_KEY: "test-key",
    COINGECKO_API_BASE: "https://coingecko.example/api/v3",
    SOLANA_RPC_URL: "https://solana.example",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  return t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    if (url.hostname === "coingecko.example") {
      assert.equal(new Headers(options.headers).get("x-cg-demo-api-key"), "test-key");
    } else {
      assert.equal(url.hostname, "solana.example");
    }
    return respond(url, options);
  });
}
