import "server-only";
import * as identityModule from "../cursor/identity.js";
import { cleanName } from "@/lib/text";
import type { Viewer } from "@/lib/types";

type Raw =
  | { verified: false; reason?: string }
  | { verified: true; sub?: unknown; name?: unknown; stage?: unknown };

type IdentityApi = {
  getIdentity: (request: unknown) => Promise<Raw>;
  requireIdentity: (request: unknown) => Promise<Raw | Response>;
};

const identity = identityModule as IdentityApi;

function toViewer(raw: Raw): Viewer | null {
  if (!raw.verified) return null;
  if (typeof raw.sub !== "string" || raw.sub.length < 1 || raw.sub.length > 2000) return null;
  return {
    sub: raw.sub,
    name: cleanName(typeof raw.name === "string" ? raw.name : ""),
    stage: raw.stage === "preview" ? "preview" : "production",
  };
}

function withPrivateCache(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "private, no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function viewerFrom(request: Request): Promise<Viewer | Response> {
  const result = await identity.requireIdentity(request);
  if (result instanceof Response) return withPrivateCache(result);
  const viewer = toViewer(result);
  if (!viewer) {
    return Response.json(
      { error: "请重新登录后再试" },
      { status: 401, headers: { "cache-control": "private, no-store" } },
    );
  }
  return viewer;
}

export async function viewerFromHeaders(headerList: Headers): Promise<Viewer | null> {
  return toViewer(await identity.getIdentity(headerList));
}
