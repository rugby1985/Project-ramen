export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(410).json({
    error: "ยกเลิกการเรียก Google Places Photos แล้ว กรุณาใช้รูปภาพที่ร้านหรือสมาชิกอัปโหลดใน Ramen Guide"
  });
}