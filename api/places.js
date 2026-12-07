export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return res.status(500).json({ error: "ยังไม่ได้ตั้งค่า GOOGLE_MAPS_API_KEY ใน Vercel" });
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const nearby = body.nearby === true;
    const lat = Number(body.lat), lng = Number(body.lng);
    if (nearby && (!Number.isFinite(lat) || !Number.isFinite(lng))) {
      return res.status(400).json({ error: "พิกัดไม่ถูกต้อง" });
    }
    const headers = {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.addressComponents,places.googleMapsUri,places.location,places.rating,places.userRatingCount,places.primaryType,places.primaryTypeDisplayName,places.types,places.photos"
    };
    const distanceKm = (point) => {
      if (!point || !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) return Infinity;
      const rad = n => n * Math.PI / 180;
      const dLat = rad(point.latitude - lat), dLng = rad(point.longitude - lng);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(point.latitude)) * Math.sin(dLng / 2) ** 2;
      return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };
    const searchText = async (textQuery, bias = false, allPages = false) => {
      const requestBody = { textQuery, pageSize: 20, languageCode: "th", regionCode: "TH" };
      if (nearby && bias) {
        requestBody.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: 30000 } };
      }
      const collected = [];
      // Text Search allows up to 60 results across three pages for one query.
      for (let page = 0; page < (allPages ? 3 : 1); page++) {
        const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
          method: "POST", headers, body: JSON.stringify(requestBody)
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Google Places ค้นหาไม่สำเร็จ");
        collected.push(...(data.places || []));
        if (!allPages || !data.nextPageToken) break;
        requestBody.pageToken = data.nextPageToken;
      }
      return collected;
    };
    let candidates = [];
    if (nearby) {
      // Run separate relevant searches so one broad result set cannot crowd out ramen shops.
      const queries = ["ramen", "ramen restaurant", "ราเมง", "Japanese ramen"];
      const batches = await Promise.all(queries.map(q => searchText(q, true)));
      candidates = batches.flat();
    } else if (body.nationwide === true) {
      // Broad nationwide coverage: search major regions separately, up to 60 Google results per region.
      // Results are deduplicated by Google Place ID before ranking on the client.
      const regionalQueries = [
        "ramen restaurant Bangkok Thailand",
        "ramen restaurant Central Thailand",
        "ramen restaurant Northern Thailand",
        "ramen restaurant Northeastern Thailand",
        "ramen restaurant Eastern Thailand",
        "ramen restaurant Southern Thailand"
      ];
      const batches = await Promise.all(regionalQueries.map(q => searchText(q, false, true)));
      candidates = batches.flat();
    } else {
      if (!String(body.query || "").trim()) return res.status(400).json({ error: "กรุณาระบุจังหวัดหรือพื้นที่ที่ต้องการค้นหา" });
      candidates = await searchText("ramen restaurant " + String(body.query).slice(0, 180), false, body.allPages === true);
    }
    const verifiedRamenPlaceIds = new Set([
      "ChIJo6XMPACTAjERfKwaN2lTrWY" // Menmusubi - เมนมุสุบิ (ยืนยันจาก Google Maps)
    ]);
    // ดึงรายละเอียดร้าน Menmusubi โดยตรง เพื่อให้มีหมุดบนแผนที่แน่นอน
    const menmusubiResponse = await fetch("https://places.googleapis.com/v1/places/ChIJo6XMPACTAjERfKwaN2lTrWY", {
      method: "GET",
      headers: {
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "id,displayName,formattedAddress,addressComponents,googleMapsUri,location,rating,userRatingCount,primaryType,primaryTypeDisplayName,types,photos"
      }
    });
    if (menmusubiResponse.ok) {
      const menmusubi = await menmusubiResponse.json();
      if (menmusubi?.id) candidates.push(menmusubi);
    }
    const ramenName = /ramen|ra[- ]?men|ราเมง|ราเมน|ラーメン|拉麺|menlabo/i;
    // Verify country from Google's structured address components. Google often omits
    // the country name from formattedAddress for Thai results, so do not filter by text alone.
    const isThailandPlace = (place) => {
      const components = Array.isArray(place.addressComponents) ? place.addressComponents : [];
      const country = components.find(component => (component.types || []).includes("country"));
      if (country) return country.shortText === "TH" || country.longText === "Thailand" || country.longText === "ประเทศไทย";
      // Conservative fallback for older/incomplete Place responses.
      return /ประเทศไทย|Thailand/i.test(String(place.formattedAddress || ""));
    };
    // Deduplicate repeated Google results by shop name + full address, not by name alone.
    // Branches with the same name at different addresses remain separate ranking entries.
    const normalizeIdentity = value => String(value || "").normalize("NFKC")
      .toLocaleLowerCase("th")
      .replace(/[\\s.,#()\\-_/]+/g, "")
      .replace(/ประเทศไทย|thailand/g, "");
    const unique = new Map();
    for (const place of candidates) {
      if (!place?.id) continue;
      if (!isThailandPlace(place)) continue;
      const types = Array.isArray(place.types) ? place.types : [];
      const isRamenType = place.primaryType === "ramen_restaurant" || types.includes("ramen_restaurant");
      const isJapaneseType = place.primaryType === "japanese_restaurant" || types.includes("japanese_restaurant");
      const name = place.displayName?.text || "";
      const isVerified = verifiedRamenPlaceIds.has(place.id);
      const nameSuggestsRamen = ramenName.test(name);
      // Require a ramen category, a ramen-specific name, or a known verified shop.
      if (!(isRamenType || isVerified || (isJapaneseType && nameSuggestsRamen))) continue;
      if (nearby && distanceKm(place.location) > 30) continue;
      const address = place.formattedAddress || "";
      const identity = normalizeIdentity(name) + "|" + normalizeIdentity(address);
      const key = address ? identity : "place:" + place.id;
      if (!unique.has(key)) unique.set(key, place);
    }
    let places = [...unique.values()];
    if (nearby) places.sort((a, b) => distanceKm(a.location) - distanceKm(b.location));
    const resultLimit = nearby ? 20 : (body.nationwide === true ? 360 : (body.allPages === true ? 60 : 20));
    return res.status(200).json({ places: places.slice(0, resultLimit), resultLimit, coverage: body.nationwide === true ? "six-regions" : "single-query" });
  } catch (error) {
    return res.status(500).json({ error: error.message || "ระบบค้นหาร้านราเมงขัดข้อง" });
  }
}
