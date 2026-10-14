/** Calls to the suite's local HTTP API (:3000) for features that live there rather than on the
 *  bridge (Twitch predictions, chat settings). Resolves { ok, data } and never throws. */
const BASE = "http://127.0.0.1:3000";

export async function api(method: string, path: string, body?: unknown): Promise<{ ok: boolean; data: any }> {
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000)
    });
    const data: any = await res.json().catch(() => ({}));
    return { ok: res.ok && data?.success !== false && !data?.error, data };
  } catch {
    return { ok: false, data: null };
  }
}
