export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return res.status(500).json({ error: "ยังไม่ได้ตั้งค่า GOOGLE_MAPS_API_KEY ใน Vercel" });
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const nearby = body.nearby === true;
    const endpoint = nearby
      ? "https://places.googleapis.com/v1/places:searchNearby"
      : "https://places.googleapis.com/v1/places:searchText";
    const requestBody = nearby
      ? {
          // Include Japanese restaurants too: Google often misclassifies ramen specialists.
          includedTypes: ["ramen_restaurant", "japanese_restaurant"],
          maxResultCount: 20,
          rankPreference: "DISTANCE",
          languageCode: "th",
          regionCode: "TH",
          locationRestriction: {
            circle: {
              center: { latitude: Number(body.lat), longitude: Number(body.lng) },
              radius: 20000
            }
          }
        }
      : {
          textQuery: "ramen restaurant " + String(body.query || "").slice(0, 180),
          includedType: "ramen_restaurant",
          maxResultCount: 20,
          languageCode: "th",
          regionCode: "TH"
        };
    if (nearby && (!Number.isFinite(requestBody.locationRestriction.circle.center.latitude) || !Number.isFinite(requestBody.locationRestriction.circle.center.longitude))) {
      return res.status(400).json({ error: "พิกัดไม่ถูกต้อง" });
    }
    if (!nearby && !String(body.query || "").trim()) return res.status(400).json({ error: "กรุณาระบุจังหวัดหรือพื้นที่ที่ต้องการค้นหา" });
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.googleMapsUri,places.location,places.rating,places.primaryType,places.primaryTypeDisplayName,places.types,places.photos"
      },
      body: JSON.stringify(requestBody)
    });
    const data = await upstream.json();
    if (!upstream.ok) return res.status(upstream.status).json({ error: data.error?.message || "ค้นหาร้านราเมงบน Google Maps ไม่สำเร็จ" });
    // Keep all explicitly classified ramen shops. Google also classifies many real
    // ramen specialists as Japanese restaurants, so admit those only when the name
    // clearly identifies ramen in common scripts/transliterations.
    const ramenName = /ramen|ra[- ]?men|ราเมง|ราเมน|拉麺|ラーメン/i;
    const places = (data.places || []).filter(place => {
      const types = Array.isArray(place.types) ? place.types : [];
      const isRamen = place.primaryType === "ramen_restaurant" || types.includes("ramen_restaurant");
      const isJapanese = place.primaryType === "japanese_restaurant" || types.includes("japanese_restaurant");
      const name = place.displayName?.text || "";
      return isRamen || (isJapanese && ramenName.test(name));
    });
    return res.status(200).json({ places });
  } catch (error) {
    return res.status(500).json({ error: "ระบบค้นหาร้านราเมงขัดข้อง" });
  }
}