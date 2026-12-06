export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  res.setHeader("Cache-Control", "no-store");
  const key = process.env.GOOGLE_MAPS_API_KEY;
  let placeId = String(req.query.placeId || "");
  if (!key) return res.status(500).json({ error: "ยังไม่ได้ตั้งค่า GOOGLE_MAPS_API_KEY ใน Vercel" });
  try {
    if (!placeId) {
      const mapsUrl = String(req.query.mapsUrl || "").slice(0, 1000);
      const match = mapsUrl.match(/[?&]query_place_id=([^&]+)/) || mapsUrl.match(/!1s(ChIJ[A-Za-z0-9_-]+)/);
      if (match) placeId = decodeURIComponent(match[1]);
    }
    if (!placeId) {
      const name = String(req.query.name || "").trim().slice(0, 160);
      const address = String(req.query.address || "").trim().slice(0, 240);
      if (!name) return res.status(400).json({ error: "ไม่พบชื่อร้านสำหรับค้นหา Google Place ID" });
      const search = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress" },
        body: JSON.stringify({ textQuery: [name, address].filter(Boolean).join(" "), maxResultCount: 1, languageCode: "th", regionCode: "TH" })
      });
      const found = await search.json();
      if (!search.ok) return res.status(search.status).json({ error: found.error?.message || "ค้นหาร้านบน Google Maps ไม่สำเร็จ" });
      placeId = found.places?.[0]?.id || "";
      if (!placeId) return res.status(404).json({ error: "ไม่พบร้านนี้บน Google Maps" });
    }
    if (!/^[A-Za-z0-9_-]{10,200}$/.test(placeId)) return res.status(400).json({ error: "Google Place ID ไม่ถูกต้อง" });
    const upstream = await fetch("https://places.googleapis.com/v1/places/" + encodeURIComponent(placeId) + "?languageCode=th", {
      headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "id,displayName,rating,userRatingCount,reviews,googleMapsUri" }
    });
    const data = await upstream.json();
    if (!upstream.ok) return res.status(upstream.status).json({ error: data.error?.message || "Google Places ดึงรีวิวไม่สำเร็จ" });
    return res.status(200).json({
      id: data.id, displayName: data.displayName, rating: data.rating, userRatingCount: data.userRatingCount, googleMapsUri: data.googleMapsUri,
      reviews: (data.reviews || []).map(review => ({
        rating: review.rating, text: review.text, originalText: review.originalText,
        relativePublishTimeDescription: review.relativePublishTimeDescription, publishTime: review.publishTime,
        googleMapsUri: review.googleMapsUri, flagContentUri: review.flagContentUri, authorAttribution: review.authorAttribution
      }))
    });
  } catch (error) { return res.status(502).json({ error: "เชื่อมต่อ Google Places ไม่สำเร็จ" }); }
}