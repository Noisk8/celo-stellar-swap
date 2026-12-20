import type { FullConfig } from "@playwright/test";

export default async function globalSetup(config: FullConfig) {
  const baseURL =
    config.projects[0]?.use?.baseURL ?? "http://127.0.0.1:3100";

  // Pre-warm key routes so the first Playwright test doesn't hit
  // Next.js dev-mode cold compilation timeouts.
  const endpoints = [
    { path: "/", method: "GET" },
    { path: "/api/config", method: "GET" },
    {
      path: "/api/quote",
      method: "POST",
      body: JSON.stringify({ amountInCopm: "100000" }),
    },
  ];

  for (const ep of endpoints) {
    try {
      await fetch(`${baseURL}${ep.path}`, {
        method: ep.method,
        headers: ep.body ? { "Content-Type": "application/json" } : undefined,
        body: ep.body,
        signal: AbortSignal.timeout(45_000),
      });
    } catch {
      // Best-effort warm-up; actual assertions happen in the specs.
    }
  }
}
