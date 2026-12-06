export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).end("Method not allowed");
  const key = process.env.GOOGLE_MAPS_API_KEY, name = String(req.query.name || "");
  if (!key) return res.status(500).end("Google Maps API key is not configured");
  if (!/^places\/[^/]+\/photos\/[^/]+$/.test(name)) return res.status(400).end("Invalid photo name");
  try {
    const upstream = await fetch("https://places.googleapis.com/v1/" + name + "/media?maxWidthPx=800", { headers: { "X-Goog-Api-Key": key } });
    if (!upstream.ok) return res.status(upstream.status).end("Google photo request failed");
    const bytes = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "image/jpeg");
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(bytes);
  } catch (error) { return res.status(502).end("Google photo service unavailable"); }
}