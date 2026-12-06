export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  res.setHeader("Cache-Control", "no-store");
  const key = process.env.GOOGLE_MAPS_API_KEY, placeId = String(req.query.placeId || "");
  if (!key) return res.status(500).json({ error: "ยังไม่ได้ตั้งค่า GOOGLE_MAPS_API_KEY ใน Vercel" });
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(placeId)) return res.status(400).json({ error: "Google Place ID ไม่ถูกต้อง" });
  try {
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