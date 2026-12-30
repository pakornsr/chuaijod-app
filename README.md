# ช่วยจด (ChuaiJod)

แอปจดรายรับรายจ่ายสำหรับ Android และเว็บเดสก์ท็อป อ่านรูปสลิปธนาคารไทยจากอัลบั้มในมือถือได้แบบออฟไลน์ แยกยอดรายเดือน ตัดรายการโอนระหว่างบัญชีของตัวเองไม่ให้มานับซ้ำ และช่วยจัดหมวดหมู่รายจ่าย

## ดาวน์โหลด (Android APK)

ดาวน์โหลดเวอร์ชันล่าสุด (`ChuaiJod-v1.6.apk`) ได้ที่ [Releases](https://github.com/pakornsr/chuaijod-app/releases/latest) แล้วเปิดไฟล์ `.apk` บนมือถือ Android เพื่อติดตั้ง

## ความสามารถหลัก

- **อ่านสลิปธนาคารไทยจากอัลบั้มแบบออฟไลน์**:
  - ใช้เอนจิน 3 ชั้นในเครื่อง (`SlipAlbumPlugin.java`): Google ML Kit Barcode (อ่าน BOT Mini-QR), Google ML Kit Text (อ่านตัวเลขและชื่ออังกฤษ) และ Tesseract 5 (`tha+eng`) ที่ฝังในแอป
  - รองรับสลิป K PLUS, SCB EASY, Krungthai NEXT, Krungsri (KMA), Bualuang (BBL), ttb, MyMo, MAKE by KBank, TrueMoney และ PromptPay
  - ตั้งค่า Gemini API Key (`gemini-helium`) ในหน้าตั้งค่าเพิ่มเติมได้หากต้องการให้ AI ช่วยอ่าน
- **ตัดรายการย้ายเงินระหว่างบัญชีของตัวเอง**:
  - จับคู่ชื่อไทย-ไทย ชื่อข้ามภาษาอังกฤษกับไทย และเลขท้ายบัญชี 4 หลัก
  - กดปุ่ม `⇄ ย้ายบัญชี` บนการ์ดสลิปครั้งเดียว ระบบจะจำเลขท้ายบัญชีและตัดสลิปคู่เดียวกันทั้งหมด
  - รายการ `ย้ายบัญชีตัวเอง` จะไม่ถูกรวมในยอดรายรับ รายจ่าย คงเหลือสุทธิ หรือกราฟบน Dashboard
- **แยกดูตามเดือน**:
  - หน้าภาพรวมสลับดูรายเดือนพร้อมกราฟกระแสเงินสดและสัดส่วนหมวดหมู่
  - หน้าสมุดรายการและคิวสลิปรอตรวจแบ่งตามเดือน พร้อมสรุป `รับ / จ่าย / สุทธิ`
- **จัดหมวดหมู่จากผู้รับและบันทึกช่วยจำ**:
  - ตรวจเฉพาะชื่อผู้รับ/ร้านค้าและบันทึกช่วยจำแบบ word boundary เพื่อไม่ให้คำบนหัวสลิป (`จ่ายบิลสำเร็จ`, `ตรวจสอบสลิป`) หรือรหัสอ้างอิงทำให้จัดหมวดผิด รายการที่ไม่แน่ใจจะถูกจัดเป็นรายจ่ายอื่นๆ
  - สร้างหมวดหมู่เองและตั้งกฎจำร้านค้าได้
- **รองรับปุ่ม Back บน Android และเว็บ (v1.6)**:
  - ดักปุ่ม Back และท่าปัดขอบจอผ่าน `OnBackPressedCallback` ให้ถอยกลับตามลำดับชั้น (ปิดรูปขยาย > ปิดหน้าต่างแก้ไข/ตั้งค่า/ตัวกรอง > ย้อนแท็บ > กด Back ซ้ำ 2 ครั้งที่หน้าภาพรวมเพื่อออก)
- **เก็บข้อมูลในเครื่อง**: ข้อมูลและรูปสลิปไม่ถูกส่งออกนอกเครื่อง และส่งออกเป็น CSV เพื่อเปิดใน Excel หรือ Google Sheets ได้

## เทคโนโลยีที่ใช้

- Frontend: React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide
- Android Native: Capacitor 8, Java (`SlipAlbumPlugin`), ML Kit Barcode & Text Recognition, Tesseract4Android (`tha.traineddata`, `eng.traineddata`)
- Desktop / Preview Backend: Node.js, Express, `node:sqlite`, `@google/genai`

## การพัฒนาและ build Android APK

```bash
# 1. ติดตั้ง dependencies
npm install

# 2. รันโหมดพัฒนาบนเบราว์เซอร์
npm run dev

# 3. Build เว็บและ sync ลงโปรเจกต์ Android
npm run build
npx cap sync android

# 4. Build ไฟล์ APK (ต้องมี JDK 21 และ Android SDK)
./scripts/build-apk.sh
# ไฟล์ APK จะอยู่ที่ android/app/build/outputs/apk/debug/app-debug.apk
```

## รันเวอร์ชันเว็บเดสก์ท็อป

```bash
npm run build
npm start
# เปิด http://127.0.0.1:3456
```
