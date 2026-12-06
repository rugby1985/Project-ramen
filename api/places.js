export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return res.status(500).json({ error: "ยังไม่ได้ตั้งค่า GOOGLE_MAPS_API_KEY ใน Vercel" });
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const nearby = body.nearby === true;
    const endpoint = "https://places.googleapis.com/v1/places:searchText";
    const requestBody = nearby
      ? {
          // Search by the actual menu item/query, not broad business categories.
          textQuery: "ramen",
          maxResultCount: 20,
          rankPreference: "DISTANCE",
          languageCode: "th",
          regionCode: "TH",
          locationBias: {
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
    // For nearby search, retain only places inside 20 km, ordered by distance.
    // Text search for "ramen" finds places whose names/descriptions/menu relevance
    // indicate ramen, without admitting every generic restaurant in the area.
    let places = data.places || [];
    if (nearby) {
      const lat = Number(body.lat), lng = Number(body.lng);
      const distanceKm = (point) => {
        if (!point || !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) return Infinity;
        const rad = (n) => n * Math.PI / 180;
        const dLat = rad(point.latitude - lat), dLng = rad(point.longitude - lng);
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(point.latitude)) * Math.sin(dLng / 2) ** 2;
        return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      };
      places = places
        .map(place => ({ place, distance: distanceKm(place.location) }))
        .filter(item => item.distance <= 20)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 20)
        .map(item => item.place);
    }
    return res.status(200).json({ places });
  } catch (error) {
    return res.status(500).json({ error: "ระบบค้นหาร้านราเมงขัดข้อง" });
  }
}