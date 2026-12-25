// The single place that talks to OpenAI. Nothing calls it without --live.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const endpoint = "https://api.openai.com/v1/responses";
/** Standard rates in dollars per million tokens, from OpenAI's pricing page on 2026-12-22. */
export const prices = {
  "gpt-6.3-astra": { input: 8, cached: 0.4, write: 10, output: 40 },
  "gpt-6.2-sol": { input: 2, cached: 0.1, write: 2.5, output: 10 },
  "gpt-6.1-terra": { input: 1, cached: 0.05, write: 1.25, output: 5 },
};

/** Cost from the token counts OpenAI returns. Reasoning is part of the output. */
export function costOf(model, usage) {
  const p = prices[model];
  if (!p) throw Error("No price on file for " + model);
  const details = usage.input_tokens_details ?? {};
  const cached = details.cached_tokens ?? 0,
    written = details.cache_write_tokens ?? 0;
  return (
    ((usage.input_tokens - cached - written) * p.input +
      cached * p.cached +
      written * p.write +
      usage.output_tokens * p.output) /
    1e6
  );
}

/** Reads the key saved by save-key.ps1. It stays in this process. */
export function loadKey(file = join(homedir(), ".aegis", "openai-key.txt")) {
  if (!existsSync(file))
    throw Error(
      "No OpenAI key is saved yet. Run scripts/plans/save-key.ps1 first.",
    );
  const run = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "[Net.NetworkCredential]::new('', ((Get-Content -Raw -LiteralPath $env:AEGIS_KEY_FILE).Trim() | ConvertTo-SecureString)).Password",
    ],
    {
      encoding: "utf8",
      windowsHide: true,
      env: { ...process.env, AEGIS_KEY_FILE: file },
    },
  );
  const key = run.stdout?.trim();
  if (run.status || !key)
    throw Error("The saved OpenAI key could not be read. Save it again.");
  return key;
}

/** One request, one plan. Errors never include the key or the request. */
export async function ask(request, { key, fetcher = fetch, timeout = 120000 }) {
  const began = performance.now();
  const response = await fetcher(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + key,
    },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(timeout),
  });
  const body = await response.json().catch(() => ({}));
  const seconds = (performance.now() - began) / 1000;
  if (!response.ok)
    throw Error(
      "OpenAI returned " +
        response.status +
        " (" +
        (body.error?.code ?? body.error?.type ?? "no code") +
        ")",
    );
  const usage = body.usage;
  const out = {
    seconds,
    usage,
    cost: usage ? costOf(request.model, usage) : undefined,
  };
  const parts = (body.output ?? [])
    .filter((o) => o.type === "message")
    .flatMap((o) => o.content ?? []);
  if (parts.some((p) => p.type === "refusal"))
    return { ...out, problem: "refused" };
  if (body.status !== "completed")
    return {
      ...out,
      problem: body.incomplete_details?.reason ?? body.status ?? "incomplete",
    };
  try {
    return {
      ...out,
      plan: JSON.parse(parts.map((p) => p.text ?? "").join("")),
    };
  } catch {
    return { ...out, problem: "unreadable reply" };
  }
}
