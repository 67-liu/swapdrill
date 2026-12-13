// Never forward provider credentials to a redirect target. Route handlers reject non-2xx responses.
export async function fetch(url, options) {
  const { cache, ...init } = options;
  try {
    const response = await globalThis.fetch(url, { ...init, redirect: "manual" });
    if (!response.ok) console.warn("Provider response", new URL(url).hostname, response.status);
    return response;
  } catch (error) {
    // Limit diagnostics to origin and runtime errors. Never log headers or query strings.
    const reason = String(error.message)
      .replace(/https?:\/\/\S+/g, "[url]")
      .replace(/[\w-]{24,}/g, "[redacted]")
      .slice(0, 130);
    console.error("Provider request", new URL(url).hostname, error.name, reason);
    throw error;
  }
}
