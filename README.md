# ช่วยจด (ChuaiJod) — แอพจดรายรับรายจ่ายจากสลิปธนาคารไทย

แอพจดรายรับ-รายจ่ายสไตล์ **Warm Obsidian Dark Mode** สำหรับ **Android** (และเว็บเดสก์ท็อป) ที่เข้าไปอ่านรูปสลิป Mobile Banking ในอัลบั้มมือถือได้โดยตรงแบบออฟไลน์ 100%, แยกเดือนอัตโนมัติ, แยกการย้ายเงินระหว่างบัญชีของฉันไม่ให้นำมานับยอด และจัดหมวดหมู่แบบแม่นยำ

## ดาวน์โหลดติดตั้งบน Android (APK)
- ดาวน์โหลดเวอร์ชันล่าสุดได้ที่หน้า **[Releases](https://github.com/pakornsr/chuaijod-app/releases/latest)** (`ChuaiJod-v1.6.apk`)
- แตะเปิดไฟล์ `.apk` บนมือถือ Android เพื่อติดตั้งใช้งานแบบออฟไลน์ได้ทันที

## ฟีเจอร์หลัก
- **อ่านสลิปธนาคารไทยจากอัลบั้มอัตโนมัติบน Android (100% ออฟไลน์)**:
  - เอนจิน 3 ชั้นบนเครื่อง (`SlipAlbumPlugin.java`): **Google ML Kit Barcode** (ถอดรหัส BOT Mini-QR) + **Google ML Kit Text** (อ่านตัวเลขยอดเงินและชื่อภาษาอังกฤษ) + **Tesseract 5 (`tha+eng`)** แบบฝังในแอพ
  - รองรับสลิป K PLUS, SCB EASY, Krungthai NEXT, Krungsri (KMA), Bualuang (BBL), ttb, MyMo, MAKE by KBank, TrueMoney, PromptPay
  - สามารถใส่ **Gemini API Key (`gemini-helium`)** เพิ่มในหน้าตั้งค่าได้หากต้องการให้ AI ช่วยอ่านเพิ่มเติม
- **ไม่นับการย้ายเงินระหว่างบัญชีของฉัน (Self-Transfer Exclusion)**:
  - ตรวจจับอัตโนมัติทั้งชื่อไทย-ไทย, ข้ามภาษา **อังกฤษ ↔ ไทย** (เช่น สลิปกรุงศรีอังกฤษโอนเข้าบัญชีชื่อไทย), และจับคู่จาก **เลขท้ายบัญชี 4 หลัก**
  - มีปุ่ม **`⇄ ย้ายบัญชี`** บนการ์ดสลิปที่กดครั้งเดียวจำเลขท้ายบัญชีและตัดสลิปย้ายบัญชีคู่เดียวกันทั้งหมดออกทันที
  - รายการประเภท `ย้ายบัญชีตัวเอง` จะไม่ถูกนำไปรวมในยอดรายรับ รายจ่าย คงเหลือสุทธิ หรือกราฟบน Dashboard
- **แยกเดือนชัดเจน**:
  - หน้า **ภาพรวม (Dashboard)** สลับดูยอดรายเดือนพร้อมกราฟกระแสเงินสดและสัดส่วนหมวดหมู่
  - หน้า **สมุดรายการ** และ **คิวสลิปรอตรวจ** แบ่งกลุ่มตามเดือนพร้อมแถบเลือกเดือนและสรุป `รับ / จ่าย / สุทธิ` แยกทุกเดือน
- **จำแนกหมวดหมู่แม่นยำ (อันไหนไม่ชัวร์ → รายจ่ายอื่นๆ)**:
  - ตรวจเฉพาะชื่อผู้รับ/ร้านค้าและบันทึกช่วยจำด้วยขอบเขตคำ (word boundary) ป้องกันคำบนหัวสลิป (`จ่ายบิลสำเร็จ`, `ตรวจสอบสลิป`) หรือรหัสอ้างอิงทำให้จัดหมวดผิด
  - รองรับการสร้างหมวดหมู่เองและจดจำกฎร้านค้าเพื่อใช้ในครั้งถัดไป
- **รองรับปุ่ม Back เต็มรูปแบบบน Android และเว็บ (v1.6)**:
  - ดักปุ่ม Back / ท่าปัดขอบจอผ่าน `OnBackPressedCallback` ถอยกลับตามลำดับชั้น (ปิดรูปขยาย → ปิดหน้าต่างแก้ไข/ตั้งค่า/ตัวกรอง → ย้อนกลับตามแท็บ → กด Back ซ้ำ 2 ครั้งที่หน้าภาพรวมเพื่อออกจากแอพ) ไม่เด้งออกระหว่างใช้งาน
  - UI สไตล์ **Minimal Obsidian Dark Mode** เรียบ คลีน ลดกรอบซ้อน พร้อมหน้าต่างรายละเอียดแบบ bottom-sheet บนมือถือ
- **เป็นส่วนตัว 100%**: ข้อมูลและรูปสลิปเก็บไว้ในเครื่องของคุณทั้งหมด ส่งออก CSV เปิดใน Excel / Google Sheets ได้ทันที

## เทคโนโลยีที่ใช้
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide
- **Android Native**: Capacitor 8, Java (`SlipAlbumPlugin`), ML Kit Barcode & Text Recognition, Tesseract4Android (`tha.traineddata`, `eng.traineddata`)
- **Desktop / Preview Backend**: Node.js, Express, `node:sqlite`, `@google/genai`

## วิธีพัฒนาและสร้างไฟล์ Android APK

```bash
# 1. ติดตั้ง dependencies
npm install

# 2. รันโหมดพัฒนาบนเบราว์เซอร์
npm run dev

# 3. Build เว็บและ Sync ลงโปรเจกต์ Android
npm run build
npx cap sync android

# 4. Build ไฟล์ Android APK (ต้องมี JDK 21 และ Android SDK)
./scripts/build-apk.sh
# ไฟล์ APK จะอยู่ที่ android/app/build/outputs/apk/debug/app-debug.apk
```

## รันเวอร์ชันเว็บเดสก์ท็อป (Production)

```bash
npm run build
npm start
# เปิด http://127.0.0.1:3456
```
