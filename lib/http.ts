import "server-only";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "private, no-store",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

export function rejectCrossSite(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site")?.toLowerCase() ?? "";
  if (site === "same-origin" || site === "none") return null;
  if (site !== "") return json({ error: "请求被拒绝" }, 403);
  const origin = request.headers.get("origin");
  if (origin === null || origin.trim() === "" || origin === "null") {
    return json({ error: "请求被拒绝" }, 403);
  }
  return null;
}

export async function readJson(request: Request): Promise<unknown | Response> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > 8_000) return json({ error: "内容太长了" }, 413);
  let text = "";
  try {
    text = await request.text();
  } catch {
    return json({ error: "内容格式不对" }, 400);
  }
  if (text.length > 8_000) return json({ error: "内容太长了" }, 413);
  if (text.trim() === "") return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return json({ error: "内容格式不对" }, 400);
  }
}

export function field(payload: unknown, key: string): unknown {
  if (typeof payload !== "object" || payload === null) return undefined;
  return (payload as Record<string, unknown>)[key];
}
