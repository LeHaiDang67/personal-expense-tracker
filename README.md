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

## 4b. Nâng cấp tài khoản, Google và quên mật khẩu

Các thay đổi frontend và Apps Script phải được triển khai cùng nhau. Sao lưu spreadsheet trước khi nâng cấp.

1. Dán bản `google-apps-script/Code.gs` mới vào dự án Apps Script đang dùng, giữ nguyên `SPREADSHEET_ID` và `API_TOKEN` của bạn.
2. Trong **Project Settings → Script Properties**, thêm:
   - `APP_URL`: địa chỉ HTTPS của web frontend, ví dụ `https://thu-chi.example.com/`. Khi thử local có thể dùng `http://localhost:5173/` hoặc `http://127.0.0.1:5173/` (đúng cổng đang chạy). Giữ cả đường dẫn con nếu có; không chứa query hoặc fragment. Đây là địa chỉ mở từ email đặt lại mật khẩu. Khi dùng URL local, mở liên kết trên cùng máy đang chạy Vite. Một dự án Apps Script dùng chung một `APP_URL` cho mọi người dùng; dùng dự án thử riêng hoặc đổi lại URL production sau khi thử.
   - `GOOGLE_CLIENT_ID`: OAuth client ID loại **Web application** nếu muốn bật đăng nhập Google.
3. Chạy lại `setupSheets()` và cấp các quyền được yêu cầu, gồm gửi email và truy cập dịch vụ Google. Hàm không gửi email; chỉ kiểm tra hạn mức. Hàm giữ dữ liệu hiện có, bổ sung các cột `googleSub`, `authVersion`, `resetHash`, `resetExpires`, `resetSent` vào cuối tab `Users` và tự tạo `SESSION_SECRET` riêng trên máy chủ. Không đưa khóa này vào frontend và không đổi/xóa khóa sau mỗi lần deploy.
4. Deploy **New version** cho Apps Script, giữ URL `/exec` hiện có.
5. Thêm `VITE_GOOGLE_CLIENT_ID` vào môi trường build frontend, cùng giá trị `GOOGLE_CLIENT_ID` trên máy chủ. Build và triển khai lại frontend. Tải lại trang trên iPhone; người dùng cần đăng nhập lại một lần vì định dạng phiên cũ đã thay đổi.

Để lấy client ID, tạo OAuth client loại **Web application** trong Google Cloud / Google Auth Platform. Khai báo **Authorized JavaScript origins** gồm domain thực của frontend (và `http://localhost:5173` khi phát triển). Cấu hình màn hình consent và test users nếu ứng dụng còn ở chế độ thử nghiệm. Xem [hướng dẫn chính thức của Google](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).

- Khi `VITE_GOOGLE_CLIENT_ID` chưa có, nút Google được ẩn; đăng nhập email/mật khẩu vẫn dùng được.
- Google hỗ trợ Gmail và Google Workspace. Tài khoản có email trùng được liên kết với cùng `userId`, giữ nguyên giao dịch. Máy chủ kiểm tra token, audience, issuer, expiry và email đã xác minh; `googleSub` lưu định danh Google ổn định.
- **Quên mật khẩu** gửi liên kết qua `MailApp`, hết hạn sau 15 phút, dùng một lần. Cùng một tài khoản chỉ được gửi lại sau ít nhất 60 giây. Chỉ lưu hash của token trên sheet. Đổi mật khẩu thành công sẽ hủy các phiên cũ; người dùng đăng nhập lại bằng mật khẩu mới. Giới hạn gửi mail tùy hạn mức tài khoản Apps Script.
- Đăng ký và đăng nhập email dùng mật khẩu 6–100 ký tự; mật khẩu được hash + salt. Phiên lưu trong `localStorage`, hiệu lực tối đa 365 ngày.
- Mật khẩu và Google credential đi trong POST, không còn đưa vào URL JSONP.
- **Nâng cấp từ v2:** giao dịch cũ chưa có `userId` cần được gán đúng `id` người dùng trong tab `Users`.

## 5. Chức năng

- Thêm, chỉnh sửa, xóa giao dịch.
- Thu nhập và chi tiêu, danh mục mặc định.
- Lọc theo tháng, năm, tất cả.
- Dashboard tổng thu, tổng chi, số dư.
- Biểu đồ thu/chi 12 tháng.
- Phân tích chi tiêu theo danh mục.
- Tìm kiếm giao dịch và lọc loại giao dịch.
- Export Excel gồm hai sheet: `Giao dịch` và `Tổng quan`.
- Đăng ký, đăng nhập email hoặc Google, đặt lại mật khẩu qua email, đăng xuất; dữ liệu tách riêng theo tài khoản.
- Giao dịch dạng thẻ trên điện thoại, nút cảm ứng tối thiểu 44 px, ô nhập 16 px tránh Safari tự phóng to; modal cuộn theo chiều cao màn hình và hỗ trợ safe area.
- Dữ liệu đồng bộ qua Google Sheets.

## 6. Ghi chú quan trọng về bảo mật và CORS

Apps Script ContentService có giới hạn CORS/redirect khi được gọi từ frontend trên domain khác. Dự án dùng:
- JSONP cho thao tác đọc (`GET`) để tránh CORS.
- `POST` dạng `text/plain` với `mode: no-cors` cho thao tác ghi, tránh preflight.
- Sau POST, frontend đọc một xác nhận nhỏ qua JSONP theo `requestId` ngẫu nhiên. Máy chủ hoàn tất ghi rồi lưu kết quả hoặc lỗi trong cache tối đa 10 phút. Frontend chỉ cập nhật giao dịch liên quan sau xác nhận thành công, không chờ cố định 900 ms và không tải lại toàn bộ danh sách hai lần.
- Nếu cache bị thu hồi sớm hoặc mất kết nối, ứng dụng báo chưa xác nhận được, không báo thành công giả. Hãy làm mới để kiểm tra. Thử lại thao tác thêm trong cùng form dùng cùng ID, tránh tạo bản ghi trùng.

**API token được nhúng vào frontend khi build Vite nên người xem source/bundle có thể đọc được.** Token này chỉ ngăn truy cập ngẫu nhiên. Phiên người dùng được ký bằng `SESSION_SECRET` riêng trong Script Properties; không dùng API token công khai làm khóa ký như bản cũ. API token không cho phép tự tạo phiên hợp lệ.

Kiến trúc vẫn dành cho ứng dụng cá nhân: JSONP thực thi mã từ Apps Script, phiên lưu trong localStorage, hash mật khẩu hiện có chưa phải thuật toán chuẩn hiện đại, và độ trễ Apps Script/Sheets vẫn phụ thuộc Google. Google token được xác minh qua `tokeninfo`, phù hợp bản triển khai nhỏ; Google khuyến nghị thư viện xác minh JWT phía backend cho production ([tài liệu xác minh ID token](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)). Khi mở rộng hoặc lưu dữ liệu nhạy cảm, nên chuyển xác thực sang dịch vụ chuyên dụng và dùng backend HTTPS/CORS chuẩn, thay vì coi bản nâng cấp này là một hệ thống đã được kiểm toán bảo mật.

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
- **Lưu không được xác nhận:** bấm Làm mới để kiểm tra; bảo đảm đã triển khai bản Apps Script mới cùng frontend. Không tạo lại bằng form mới trước khi kiểm tra giao dịch đã tồn tại chưa.
- **Google báo origin/client không hợp lệ:** kiểm tra loại OAuth client, Authorized JavaScript origins, và hai client ID frontend/backend khớp nhau.
- **Không nhận email đặt lại:** kiểm tra thư rác, `APP_URL`, quyền MailApp, hạn mức gửi mail và mục Executions trong Apps Script. Chờ ít nhất 60 giây trước khi yêu cầu lại.
- **Ngày bị lệch:** trong Apps Script vào Project Settings, đặt Time zone phù hợp, ví dụ `Asia/Ho_Chi_Minh`.

## 10. Kiểm tra thay đổi

`npm test` chạy kiểm thử API và Apps Script bằng dịch vụ giả trong bộ nhớ, không truy cập spreadsheet thật hoặc gửi email. `npm run build` kiểm tra bản production.

Để xem giao diện bằng dữ liệu giả: chạy `node tests/mock-server.mjs`, rồi mở Vite ở một terminal khác với `VITE_GOOGLE_SCRIPT_URL=http://127.0.0.1:5180` và `VITE_API_TOKEN=local-test-token` (biến môi trường của tiến trình, không sửa `.env` production). Đăng nhập `demo@example.com` / `demo-password`. Dữ liệu chỉ tồn tại trong bộ nhớ và mất khi dừng máy chủ thử.

Đã kiểm tra giao diện ở độ rộng 320 px, 390 px và 1280 px bằng trình duyệt máy tính. Cần kiểm tra thêm Safari trên iPhone thật, đăng nhập Google thật và email reset sau khi triển khai cấu hình Google.
