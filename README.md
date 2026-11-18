# Personal Expense Tracker v3

Ứng dụng quản lý thu chi cá nhân: **ReactJS + Vite + Google Apps Script + Google Sheets**.

## 1. Yêu cầu

- Node.js 20 LTS trở lên (khuyến nghị).
- Tài khoản Google.
- Google Spreadsheet mới.
- Trình duyệt hiện đại.

## 2. Tạo Google Sheets

1. Tạo một Google Spreadsheet mới.
2. Đổi tên file tùy ý, ví dụ `Personal Expense Tracker`.
3. Copy Spreadsheet ID trong URL:

   `https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit`

4. Mở **Extensions → Apps Script**.
5. Xóa nội dung mẫu và dán toàn bộ nội dung file `google-apps-script/Code.gs`.
6. Trong đầu file, thay:
   - `SPREADSHEET_ID`: ID spreadsheet vừa copy.
   - `API_TOKEN`: tự tạo một chuỗi dài, ví dụ chuỗi ngẫu nhiên 32–64 ký tự.
7. Chọn hàm `setupSheets` ở thanh công cụ và bấm **Run**.
8. Cấp quyền cho Apps Script truy cập Google Sheets.
9. Quay lại spreadsheet, kiểm tra có hai tab:
   - `Transactions`
   - `Categories`

`Transactions` có các cột: `id`, `date`, `type`, `amount`, `category`, `note`, `createdAt`, `updatedAt`.

## 3. Deploy Google Apps Script thành API

1. Trong Apps Script, bấm **Deploy → New deployment**.
2. Chọn loại **Web app**.
3. Description: `Personal Expense Tracker API`.
4. **Execute as:** Me.
5. **Who has access:** Anyone.
6. Bấm Deploy và hoàn tất bước authorize nếu được hỏi.
7. Copy URL Web app kết thúc bằng `/exec`.

Nếu sửa code Apps Script sau này, cần vào **Deploy → Manage deployments → Edit → New version → Deploy** để cập nhật phiên bản đang chạy.

## 4. Cấu hình React app

Mở terminal tại thư mục dự án:

```bash
npm install
```

Tạo file `.env` từ `.env.example` (copy file, không đặt tên `.env.example`):

```env
VITE_GOOGLE_SCRIPT_URL=https://script.google.com/macros/s/DEPLOYMENT_ID/exec
VITE_API_TOKEN=chuoi-token-giong-trong-Code.gs
```

Hai giá trị phải khớp với cấu hình trong Apps Script. Không thêm dấu nháy quanh giá trị.

Chạy local:

```bash
npm run dev
```

Mở URL Vite hiển thị trong terminal, thường là `http://localhost:5173`.

Build production:

```bash
npm run build
npm run preview
```

File production nằm trong thư mục `dist/`. Có thể deploy thư mục này lên Vercel, Netlify, Cloudflare Pages hoặc static hosting khác. Khi deploy, khai báo hai biến môi trường `VITE_GOOGLE_SCRIPT_URL` và `VITE_API_TOKEN` trong phần Environment Variables của hosting, sau đó build lại.

## 4b. Đăng nhập / đăng ký (v3)

- Đăng ký và đăng nhập bằng email + mật khẩu (tối thiểu 6 ký tự). Tài khoản lưu ở tab `Users` trong Google Sheets (mật khẩu được hash + salt, không lưu dạng thô).
- Sau khi đăng nhập, phiên được lưu trong `localStorage` của trình duyệt đó (hiệu lực 365 ngày) cho tới khi bấm **Đăng xuất**.
- Mỗi người dùng chỉ thấy giao dịch của mình (cột `userId` mới trong tab `Transactions`).
- **Nâng cấp từ v2:** dán lại `Code.gs` mới, chạy lại `setupSheets()` (tạo tab `Users` và cột `userId`), rồi deploy version mới. Giao dịch cũ chưa có `userId`: copy `id` của user trong tab `Users` vào cột `userId` của các dòng cũ để gán cho tài khoản đó.
- Lưu ý: vì Apps Script bị giới hạn CORS, đăng nhập đi qua GET (JSONP) trên HTTPS. Đủ dùng cho app cá nhân; app nghiêm túc nên dùng backend riêng.

## 5. Chức năng

- Thêm, chỉnh sửa, xóa giao dịch.
- Thu nhập và chi tiêu, danh mục mặc định.
- Lọc theo tháng, năm, tất cả.
- Dashboard tổng thu, tổng chi, số dư.
- Biểu đồ thu/chi 12 tháng.
- Phân tích chi tiêu theo danh mục.
- Tìm kiếm giao dịch và lọc loại giao dịch.
- Export Excel gồm hai sheet: `Giao dịch` và `Tổng quan`.
- Đăng ký, đăng nhập, đăng xuất; dữ liệu tách riêng theo tài khoản.
- Dữ liệu đồng bộ qua Google Sheets.

## 6. Ghi chú quan trọng về bảo mật và CORS

Apps Script ContentService có giới hạn CORS/redirect khi được gọi từ frontend trên domain khác. Dự án dùng:
- JSONP cho thao tác đọc (`GET`) để tránh CORS.
- `POST` dạng `text/plain` với `mode: no-cors` cho thao tác ghi, tránh preflight.
- Sau khi gửi POST, frontend đọc lại danh sách để cập nhật UI. Vì phản hồi POST là opaque, giao diện không thể đọc trực tiếp lỗi server của request ghi; nếu có lỗi, hãy tải lại dữ liệu và kiểm tra tab `Transactions`.

**API token được nhúng vào frontend khi build Vite nên người xem source/bundle có thể đọc được.** Token này chỉ ngăn truy cập ngẫu nhiên, không phải xác thực mạnh. Với ứng dụng cá nhân, không chứa dữ liệu nhạy cảm, có thể chấp nhận nếu bạn hiểu rủi ro. Không dùng thiết kế này cho ứng dụng nhiều người dùng, dữ liệu tài chính nhạy cảm hoặc dữ liệu khách hàng.

Để bảo mật đúng nghĩa, nên đặt một backend/proxy riêng (ví dụ ASP.NET Core API, Cloudflare Worker hoặc Firebase Functions) làm trung gian, giữ credential phía server và xác thực người dùng. Khi đó không public token trong frontend.

## 7. Sao lưu

Google Sheets là nơi lưu dữ liệu chính. Bạn có thể:
- Dùng File → Download → Microsoft Excel trong Google Sheets.
- Tạo bản sao spreadsheet định kỳ.
- Export Excel ngay trong ứng dụng.

## 8. Cấu trúc dự án

```text
personal-expense-tracker-v3/
├── google-apps-script/
│   └── Code.gs
├── src/
│   ├── lib/
│   │   └── api.js
│   ├── App.jsx
│   ├── main.jsx
│   └── styles.css
├── .env.example
├── .gitignore
├── index.html
├── package.json
└── vite.config.js
```

## 9. Xử lý lỗi thường gặp

- **Chưa cấu hình URL/token:** kiểm tra file `.env`, restart `npm run dev`.
- **Unauthorized:** token trong `.env` phải giống `API_TOKEN` trong Apps Script; sau khi đổi Apps Script, deploy version mới.
- **Transactions sheet not found:** chạy `setupSheets()` một lần.
- **Không kết nối được:** kiểm tra URL `/exec`, quyền deploy là `Anyone`, Apps Script đã deploy version mới.
- **Ghi xong nhưng chưa thấy dữ liệu:** bấm Làm mới; do POST no-cors nên app phải đọc lại dữ liệu để xác nhận trạng thái.
- **Ngày bị lệch:** trong Apps Script vào Project Settings, đặt Time zone phù hợp, ví dụ `Asia/Ho_Chi_Minh`.
