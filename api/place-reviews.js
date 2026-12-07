export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return res.status(500).json({ error: "Supabase environment is not configured" });
  try {
    const shopId = String(req.query.placeId || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(shopId)) return res.status(400).json({ error: "ไม่พบรหัสร้านในฐานข้อมูล Ramen Guide" });
    const headers = { apikey: key, Authorization: "Bearer " + key };
    const response = await fetch(url.replace(/\/$/, "") + "/rest/v1/ramen_reviews?shop_id=eq." + encodeURIComponent(shopId) + "&status=eq.approved&select=id,rating,comment,reviewer_name,created_at&order=created_at.desc&limit=50", { headers });
    const rows = await response.json();
    if (!response.ok) throw new Error(rows.message || "อ่านรีวิวสมาชิกไม่สำเร็จ");
    const reviews = (rows || []).map(row => ({
      rating: row.rating,
      text: { text: row.comment || "" },
      originalText: { text: row.comment || "" },
      relativePublishTimeDescription: new Date(row.created_at).toLocaleDateString("th-TH"),
      authorAttribution: { displayName: row.reviewer_name || "สมาชิก Ramen Guide" }
    }));
    const count = reviews.length;
    const rating = count ? Number((reviews.reduce((sum, item) => sum + Number(item.rating || 0), 0) / count).toFixed(1)) : null;
    return res.status(200).json({ id: shopId, rating, userRatingCount: count, reviews, source: "ramen-guide-members" });
  } catch (error) {
    return res.status(500).json({ error: error.message || "โหลดรีวิวสมาชิกไม่สำเร็จ" });
  }
}