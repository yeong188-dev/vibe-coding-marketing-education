const events = new Set(["visit", "game_start", "game_complete", "product_click", "map_click", "share_click"]);
const sources = new Set(["direct", "qr", "sns", "share"]);
const gifts = new Set(["treat", "toy", "cushion"]);
const isId = (value) => typeof value === "string"
  && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

function validate(data) {
  if (!data || !events.has(data.event) || !sources.has(data.source)) return null;
  if (![data.eventId, data.visitorId, data.visitId].every(isId)) return null;
  if (data.source === "share" ? !isId(data.fromShare) : data.fromShare !== "") return null;
  if (data.event !== "visit" && (!isId(data.playId) || !gifts.has(data.gift))) return null;

  const result = {
    eventId: data.eventId,
    event: data.event,
    visitorId: data.visitorId,
    visitId: data.visitId,
    playId: data.event === "visit" ? "" : data.playId,
    source: data.source,
    fromShare: data.fromShare,
    gift: data.event === "visit" ? "" : data.gift,
  };
  if (data.event === "game_complete" || data.event === "share_click") {
    if (!Number.isInteger(data.score) || data.score < 0 || data.score > 500 || data.score % 10) return null;
    result.score = data.score;
  }
  if (data.event === "game_complete") {
    if (!Number.isInteger(data.caught) || data.caught < 0 || data.caught > 5) return null;
    result.caught = data.caught;
  }
  if (data.event === "share_click") {
    if (!isId(data.shareId)) return null;
    result.shareId = data.shareId;
  }
  if (data.event === "product_click" || data.event === "map_click") {
    if (typeof data.configured !== "boolean") return null;
    result.configured = data.configured;
  }
  return result;
}

export async function POST(request) {
  const endpoint = process.env.GAME_SHEETS_WEB_APP_URL;
  const secret = process.env.GAME_SHEETS_SECRET;
  if (!endpoint || !secret) return new Response(null, { status: 204 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return new Response(null, { status: 403 });
  }
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint) || secret.length < 32) {
    return new Response(null, { status: 503 });
  }

  let event;
  try {
    const body = await request.text();
    if (body.length > 2048) return new Response(null, { status: 413 });
    event = validate(JSON.parse(body));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!event) return new Response(null, { status: 400 });

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, event }),
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok && (await response.json()).ok === true) {
      return new Response(null, { status: 204 });
    }
  } catch {
    // A failed recording request must not hold up the game.
  }
  return new Response(null, { status: 502 });
}
