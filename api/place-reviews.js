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
      // Verified Google Place ID for Menmusubi; Google classifies it as japanese_restaurant.
      if (/men\s*musubi|menmusubi|เมนมุสุบิ/i.test(name)) {
        placeId = "ChIJo6XMPACTAjERfKwaN2lTrWY";
      } else {
        const search = await fetch("https://places.googleapis.com/v1/places:searchText", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.primaryType,places.types" },
          body: JSON.stringify({ textQuery: "ramen restaurant " + [name, address].filter(Boolean).join(" "), includedType: "ramen_restaurant", maxResultCount: 5, languageCode: "th", regionCode: "TH" })
        });
        const found = await search.json();
        if (!search.ok) return res.status(search.status).json({ error: found.error?.message || "ค้นหาร้านบน Google Maps ไม่สำเร็จ" });
        const normalize = value => String(value || "").normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        const ignored = new Set(["ramen", "restaurant", "restaurants", "shop", "ร้าน", "ราเมง", "ราเมน", "ร้านราเมง", "the", "and"]);
        const requestedTokens = normalize(name).split(/\s+/).filter(token => token.length > 1 && !ignored.has(token));
        const matchesRequestedName = place => {
          const returnedName = normalize(place.displayName?.text);
          if (!returnedName) return false;
          if (returnedName === normalize(name)) return true;
          return requestedTokens.length > 0 && requestedTokens.some(token => returnedName.split(/\s+/).includes(token));
        };
        const isRamenCandidate = place =>
          place.primaryType === "ramen_restaurant" ||
          (Array.isArray(place.types) && place.types.includes("ramen_restaurant")) ||
          /ramen|ราเมง|ราเมน|ラーメン|拉麺|menmusubi|menlabo/i.test(place.displayName?.text || "");
        let candidate = (found.places || []).find(place => isRamenCandidate(place) && matchesRequestedName(place));
        if (!candidate) {
          const fallback = await fetch("https://places.googleapis.com/v1/places:searchText", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.primaryType,places.types" },
            body: JSON.stringify({ textQuery: [name, address].filter(Boolean).join(" "), maxResultCount: 8, languageCode: "th", regionCode: "TH" })
          });
          const fallbackData = await fallback.json();
          if (!fallback.ok) return res.status(fallback.status).json({ error: fallbackData.error?.message || "ค้นหาร้านบน Google Maps ไม่สำเร็จ" });
          candidate = (fallbackData.places || []).find(place => isRamenCandidate(place) && matchesRequestedName(place));
        }
        placeId = candidate?.id || "";
        if (!placeId) return res.status(404).json({ error: "ไม่พบร้านนี้บน Google Maps หรือ Google ไม่ระบุประเภทร้านว่าเป็นราเมง" });
      }
    }
    if (!/^[A-Za-z0-9_-]{10,200}$/.test(placeId)) return res.status(400).json({ error: "Google Place ID ไม่ถูกต้อง" });
    const ratingOnly = String(req.query.summary || "") === "1";
    const upstream = await fetch("https://places.googleapis.com/v1/places/" + encodeURIComponent(placeId) + "?languageCode=th", {
      headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": ratingOnly ? "id,displayName,primaryType,types,rating,userRatingCount,googleMapsUri" : "id,displayName,primaryType,types,rating,userRatingCount,reviews,googleMapsUri" }
    });
    const data = await upstream.json();
    if (!upstream.ok) return res.status(upstream.status).json({ error: data.error?.message || "Google Places ดึงรีวิวไม่สำเร็จ" });
    const ramenName = /ramen|ราเมง|ราเมน|ラーメン|拉麺|menmusubi|menlabo/i;
    const isVerifiedRamen = placeId === "ChIJo6XMPACTAjERfKwaN2lTrWY";
    const isRamenPlace = data.primaryType === "ramen_restaurant" || (Array.isArray(data.types) && data.types.includes("ramen_restaurant")) || ramenName.test(data.displayName?.text || "") || isVerifiedRamen;
    if (!isRamenPlace) return res.status(422).json({ error: "ร้านนี้ไม่ได้ถูกระบุว่าเป็นร้านราเมงบน Google Maps จึงไม่แสดงรีวิวเพื่อป้องกันข้อมูลผิดร้าน" });
    if (ratingOnly) return res.status(200).json({ id: data.id, displayName: data.displayName, primaryType: data.primaryType, rating: data.rating, userRatingCount: data.userRatingCount, googleMapsUri: data.googleMapsUri, reviews: [] });
    const seenReviews = new Set();
    const reviews = (data.reviews || []).filter(review => {
      const author = String(review.authorAttribution?.displayName || "").normalize("NFKC").toLocaleLowerCase("th").trim();
      const text = String(review.originalText?.text || review.text?.text || "").normalize("NFKC").toLocaleLowerCase("th").replace(/\\s+/g, " ").trim();
      const published = String(review.publishTime || review.relativePublishTimeDescription || "");
      const signature = [author, text, published].join("|");
      if (seenReviews.has(signature)) return false;
      seenReviews.add(signature);
      return true;
    }).map(review => ({
      rating: review.rating, text: review.text, originalText: review.originalText,
      relativePublishTimeDescription: review.relativePublishTimeDescription, publishTime: review.publishTime,
      googleMapsUri: review.googleMapsUri, flagContentUri: review.flagContentUri, authorAttribution: review.authorAttribution
    }));
    return res.status(200).json({
      id: data.id, displayName: data.displayName, primaryType: data.primaryType, rating: data.rating, userRatingCount: data.userRatingCount, googleMapsUri: data.googleMapsUri,
      reviews
    });
  } catch (error) { return res.status(502).json({ error: "เชื่อมต่อ Google Places ไม่สำเร็จ" }); }
}