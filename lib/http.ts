import "server-only";
import { NextResponse } from "next/server";
import { ConfigError } from "./db";
import { Conflict, NotFound } from "./service";

// Tolerant request reading + consistent JSON errors. No route ever throws a raw 500 page.

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
}

export function fail(status: number, error: string, message: string, extra: Record<string, unknown> = {}) {
  return json({ ok: false, error, message, ...extra }, status);
}

export function handleError(e: unknown) {
  if (e instanceof NotFound) return fail(404, "not_found", e.message);
  if (e instanceof Conflict) return fail(409, "busy", e.message);
  if (e instanceof ConfigError) return fail(503, "not_configured", e.message);
  console.error(e);
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return fail(500, "internal_error", `Something went wrong, but the app is still running: ${msg}`);
}

export function cors() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  });
}

/** Reads JSON, urlencoded or multipart into a flat record of strings (first value wins). */
export async function readFields(req: Request): Promise<Record<string, string>> {
  const ct = req.headers.get("content-type") ?? "";
  const out: Record<string, string> = {};
  try {
    if (ct.includes("application/json")) {
      const j = await req.json();
      flatten(j, out);
    } else if (ct.includes("multipart/form-data") || ct.includes("application/x-www-form-urlencoded")) {
      const f = await req.formData();
      for (const [k, v] of f.entries()) if (typeof v === "string" && !(k in out)) out[k] = v;
    } else {
      const t = await req.text();
      if (t.trim().startsWith("{")) flatten(JSON.parse(t), out);
      else if (t.trim()) out.text = t;
    }
  } catch {
    /* empty or malformed body -> handled by caller as missing fields */
  }
  const url = new URL(req.url);
  for (const [k, v] of url.searchParams.entries()) if (!(k in out)) out[k] = v;
  return out;
}

function flatten(v: unknown, out: Record<string, string>, prefix = "") {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [k, val] of Object.entries(v)) {
      if (val && typeof val === "object" && !Array.isArray(val)) flatten(val, out, `${k}.`);
      else if (val !== null && val !== undefined && !(k in out)) out[k] = typeof val === "string" ? val : JSON.stringify(val);
      if (prefix && !(`${prefix}${k}` in out) && val !== null && typeof val !== "object") out[`${prefix}${k}`] = String(val);
    }
  }
}

export function first(f: Record<string, string>, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = f[k] ?? f[k.toLowerCase()];
    if (v !== undefined && String(v).trim() !== "") return String(v).trim();
  }
  return null;
}
