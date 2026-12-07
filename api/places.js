export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return res.status(500).json({ error: "Supabase environment is not configured" });
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const headers = { apikey: key, Authorization: "Bearer " + key };
    const base = url.replace(/\/$/, "");
    const shopsResponse = await fetch(base + "/rest/v1/ramen_shops?status=eq.approved&select=id,name,province,area,address,description,google_maps_url,image_urls,created_at&order=created_at.desc", { headers });
    const shopsData = await shopsResponse.json();
    if (!shopsResponse.ok) throw new Error(shopsData.message || "อ่านฐานข้อมูลร้านไม่สำเร็จ");
    const reviewsResponse = await fetch(base + "/rest/v1/ramen_reviews?status=eq.approved&select=shop_id,rating", { headers });
    const reviewsData = await reviewsResponse.json();
    if (!reviewsResponse.ok) throw new Error(reviewsData.message || "อ่านคะแนนสมาชิกไม่สำเร็จ");
    const stats = new Map();
    for (const review of reviewsData || []) {
      if (!review.shop_id) continue;
      const item = stats.get(review.shop_id) || { sum: 0, count: 0 };
      item.sum += Number(review.rating) || 0;
      item.count += 1;
      stats.set(review.shop_id, item);
    }
    const query = String(body.query || "").trim().toLocaleLowerCase("th");
    const shops = (shopsData || []).filter(shop => {
      if (!query || body.nationwide === true || body.nearby === true) return true;
      return [shop.name, shop.province, shop.area, shop.address, shop.description]
        .filter(Boolean).some(value => String(value).toLocaleLowerCase("th").includes(query));
    }).map(shop => {
      const score = stats.get(shop.id) || { sum: 0, count: 0 };
      return {
        id: shop.id,
        displayName: { text: shop.name },
        formattedAddress: [shop.address, shop.area, shop.province].filter(Boolean).join(" · "),
        googleMapsUri: shop.google_maps_url || "",
        rating: score.count ? Number((score.sum / score.count).toFixed(1)) : null,
        userRatingCount: score.count,
        photos: [],
        location: null,
        primaryTypeDisplayName: { text: "ร้านราเมง" },
        types: ["ramen_restaurant"],
        imageUrls: shop.image_urls || [],
        description: shop.description || ""
      };
    });
    return res.status(200).json({ places: shops, resultLimit: shops.length, coverage: "independent-database", source: "ramen-guide-supabase" });
  } catch (error) {
    return res.status(500).json({ error: error.message || "ค้นหาร้านจากฐานข้อมูล Ramen Guide ไม่สำเร็จ" });
  }
}