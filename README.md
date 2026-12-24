# ClipMini Studio

Tool **tự động edit video TikTok theo yêu cầu** và **chỉnh sửa trực tiếp trên Timeline**, thiết kế dạng **PWA siêu nhẹ** (~135 KB gzipped) chạy mượt trên cả **điện thoại** và **laptop**.

## Tính năng chính
- **Xóa đoạn cụ thể theo lời thoại (TikTok):**
  - Tải file video TikTok (MP4/MOV) vào mục **Media**.
  - Mở **Tự động Edit → Cắt theo lời thoại (TikTok)**:
    - **Tự tách lời (STT):** Tự trích âm thanh mono 16kHz ngay trên trình duyệt (chỉ ~1.9 MB/phút) và gửi qua **Groq Whisper / OpenAI Whisper / Gemini Audio** để lấy phụ đề từng mốc thời gian.
    - **Hoặc miễn phí không cần API key:** Nhập/dán file `.SRT` / `.VTT` (từ CapCut/TikTok/YouTube) hoặc bấm **Nạp mẫu** để thử ngay.
  - Gõ yêu cầu như *"xóa đoạn nhân vật nói về giá tiền"*, *"xóa phần liên hệ zalo"*, *"xóa đoạn chào mở đầu"* → bấm **Tìm & đánh dấu xóa** (hoặc bật/tắt thủ công từng câu).
  - Bấm **Áp dụng cắt & đồng bộ**: tự động cắt bỏ đoạn đã chọn, nối khít video (không khoảng đen), **tự tạo lại phụ đề khớp chính xác lời thoại mới**, và **tự cắt/lặp nhạc nền vừa khít độ dài video**.
- **Chèn ảnh lên video (Overlay / Logo / Ảnh sản phẩm):**
  - Bấm nút **Chèn ảnh đè lên video** (biểu tượng `Layers`) trên từng ảnh trong mục **Media**.
  - Kéo trực tiếp ảnh trên màn hình **Preview**, chỉnh kích thước, độ mờ, bo góc, hiệu ứng Pop/Fade và mốc thời gian bắt đầu/kết thúc.
- **Khớp nhạc nền ↔ Video 1 chạm:**
  - Nút **Khớp nhạc** ngay trên thanh công cụ Timeline (tự cắt nếu nhạc dài hơn, tự lặp nếu nhạc ngắn hơn, kèm fade vào/ra).
- **Chỉnh sửa trực tiếp đa track:** `Chữ / Phụ đề` · `Ảnh chèn` · `Video / Ảnh` · `Nhạc nền`.
- **Xuất MP4 trực tiếp trên máy:** WebCodecs H.264/AAC (tăng tốc phần cứng, giải phóng bộ nhớ an toàn) + tự động dự phòng MediaRecorder.

## Chạy thử trên Laptop & Điện thoại

```bash
npm install
npm run dev
```

- **Laptop:** mở `http://localhost:5173`
- **Điện thoại** (cùng Wi-Fi): mở `http://<IP-máy-tính>:5173` → **Add to Home Screen** để cài như app.

## Deploy lên Cloudflare Pages + Cloudflare Worker (Gửi link dùng ngay)

Dự án đã tích hợp sẵn **cả 2 chế độ Cloudflare** dùng chung mã nguồn proxy tại [deploy/worker-proxy.js](deploy/worker-proxy.js):

### Cách A — Cloudflare Pages (Khuyên dùng, tự deploy mỗi khi push GitHub)
1. Vào **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
2. Chọn repo **`soinhocute/TOOL-EDIT-VIDEO`** (nhánh `main`).
3. Cấu hình build:
   - Framework preset: **Vite**
   - Build command: **`npm run build`**
   - Build output directory: **`dist`**
4. Nhờ có `functions/api/[[path]].js`, mọi API `/api/*` tự chạy ngay trên cùng tên miền (không lo CORS).
5. Vào **Settings → Variables & Secrets** của Pages project, thêm secret:
   - `GEMINI_API_KEY` (dùng cho cả AI Edit + Gemini Audio STT)
   - `GROQ_API_KEY` (tuỳ chọn — dùng cho **Groq Whisper** tách lời tiếng Việt siêu nhanh)
   - `OPENAI_API_KEY` (tuỳ chọn)
6. Mở link Pages → bấm **Tự động Edit → Cấu hình AI → CF Worker → Kiểm tra** để xác nhận kết nối!

### Cách B — Cloudflare Worker (Deploy 1 lệnh bằng Wrangler)
```bash
npm run build
npx wrangler login
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GROQ_API_KEY   # tuỳ chọn
npx wrangler deploy
```
File `wrangler.toml` đã cấu hình phục vụ cả static frontend `dist/` lẫn API proxy `/api/*` trên cùng 1 Cloudflare Worker!

### Đóng gói file .zip offline
```bash
npm run package
```
Tạo file `release/ClipMini-Studio-web.zip` (~135 KB) sẵn sàng gửi qua Zalo/Drive hoặc kéo thả lên Netlify Drop.
