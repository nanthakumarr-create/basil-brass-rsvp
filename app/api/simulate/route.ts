import { POST as upload, OPTIONS } from "../events/route";

export const maxDuration = 300;
export { OPTIONS };

/** POST /api/simulate — same as POST /api/events?mode=simulate. */
export async function POST(req: Request) {
  const url = new URL(req.url);
  url.searchParams.set("mode", "simulate");
  const init: RequestInit & { duplex?: string } = { method: "POST", headers: req.headers, body: req.body, duplex: "half" };
  return upload(new Request(url, init));
}
