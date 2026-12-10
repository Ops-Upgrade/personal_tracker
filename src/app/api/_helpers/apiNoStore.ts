import { NextResponse } from "next/server";

/**
 * `NextResponse.json` with `Cache-Control: no-store` merged in.
 *
 * Every API response must declare no-store explicitly — relying on POSTs or
 * redirects not being cached "by accident" is how cache poisoning happens.
 * Any caller-supplied headers are preserved; this directive always wins.
 */
export function apiNoStoreJson(
  body: Parameters<typeof NextResponse.json>[0],
  init?: ResponseInit
): NextResponse {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
