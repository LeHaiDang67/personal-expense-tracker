# Personal Expense Tracker v4.1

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
5. Thêm đủ ba file Code.gs, Security.gs và Bcrypt.gs từ thư mục google-apps-script.
6. Trong đầu file, thay:
   - `SPREADSHEET_ID`: ID spreadsheet vừa copy.
   - `API_TOKEN`: tự tạo một chuỗi dài, ví dụ chuỗi ngẫu nhiên 32–64 ký tự.
7. Chọn hàm `setupSheets` ở thanh công cụ và bấm **Run**.
8. Cấp quyền cho Apps Script truy cập Google Sheets.
9. Quay lại spreadsheet, kiểm tra có các tab:
   - `Transactions`
   - `Categories`
   - `Users`

`Transactions` có các cột: `id`, `date`, `type`, `amount`, `category`, `note`, `createdAt`, `updatedAt`, `userId`.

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

## 4b. Cập nhật bảo mật v4 cho web đang dùng

Frontend và Apps Script cần được nâng cấp đồng bộ. Mã trên máy chưa tự cập nhật mã đang chạy trên Google. Chỉ Save, commit hoặc push Code.gs không cập nhật deployment Apps Script.

### Bước 1 — Sao lưu và chuẩn bị

- Tạo bản sao spreadsheet và lưu mã Apps Script hiện tại để đối chiếu. Không chuyển ứng dụng sang sheet sao lưu.
- Giữ Google Sheets ở quyền chia sẻ Restricted; không công khai các tab Users/Transactions.
- Chọn thời điểm tạm ngừng sử dụng web trong lúc đổi phiên bản.

### Bước 2 — Cập nhật đủ ba file Apps Script

Trong dự án mở từ sheet gốc, thay nội dung Code.gs và tạo thêm hai file Script tên Security và Bcrypt (trình chỉnh sửa tự thêm đuôi .gs):

| File trên máy | File trên Apps Script |
|---|---|
| google-apps-script/Code.gs | Code.gs |
| google-apps-script/Security.gs | Security.gs |
| google-apps-script/Bcrypt.gs | Bcrypt.gs |

Copy toàn bộ từng file; không dán nối mã mới vào mã cũ. Giữ SPREADSHEET_ID và API_TOKEN đúng cấu hình hiện có. Bcrypt.gs đã được tạo sẵn từ bcryptjs 3.0.3, có giấy phép BSD-3-Clause; không cần thêm thư viện ngoài trong giao diện Apps Script.

### Bước 3 — Kiểm tra Script Properties

Trong Project Settings → Script Properties:

| Property | Giá trị |
|---|---|
| APP_URL | https://personal-expense-tracker-delta-ebon.vercel.app/ |
| GOOGLE_CLIENT_ID | OAuth client ID của bạn, loại Web application |
| SESSION_SECRET | Giữ giá trị máy chủ đang có; không đưa sang Vercel |
| ALLOW_REGISTRATION | Tùy chọn: false để đóng đăng ký mới; mặc định cho phép đăng ký có xác minh |

Mặc định mọi người có thể đăng ký bằng email và xác minh quyền sở hữu trước khi đặt mật khẩu. Mỗi tài khoản chỉ xem/sửa giao dịch của mình. Nếu muốn đóng đăng ký, đặt ALLOW_REGISTRATION=false; tài khoản cũ vẫn có thể đăng nhập và dùng Quên mật khẩu. Không còn cấu hình giới hạn theo danh sách email.

Khi thử local, APP_URL có thể là http://localhost:5173/ hoặc http://127.0.0.1:5173/ (đúng cổng đang chạy). Mở email trên cùng máy đang chạy Vite. Một dự án Apps Script dùng chung một APP_URL cho mọi người; ưu tiên dự án thử riêng, hoặc đổi lại URL production sau khi thử. URL không chứa query hoặc fragment.

### Bước 4 — Chạy nâng cấp và kiểm tra trên Google

1. Save cả ba file, chọn setupSheets rồi Run và cấp quyền cần thiết.
2. Hàm giữ nguyên ID người dùng/giao dịch, thêm các cột emailVerifiedAt, passwordScheme, tokenPurpose ở cuối tab Users.
3. Nếu phát hiện công thức trong ba tab của ứng dụng, hàm thay công thức bằng văn bản bắt đầu bằng [Công thức đã bị chặn], giữ lại nội dung công thức để kiểm tra. Không giữ kết quả đã tính của công thức, vì kết quả có thể là dữ liệu bị đọc trái phép. Nên kiểm tra các ô được đánh dấu sau nâng cấp.
4. Script Property SECURITY_SCHEMA được đặt tự động thành 4 khi nâng cấp hoàn tất. Không tự đặt giá trị này để bỏ qua bước kiểm tra.
5. Chạy securitySelfTest. Xem Execution log có passed: true, bcryptCost: 12 và elapsedMs. Hàm không gửi email và không thay đổi dòng dữ liệu. Đây là bước kiểm tra thư viện trên V8 của Apps Script thật; kiểm thử local không thay thế được bước này.
6. Chạy authorizeGoogleSignIn bằng đúng tài khoản triển khai. Hàm tải khóa công khai của Google để yêu cầu/kiểm tra quyền script.external_request, không gửi dữ liệu tài khoản hoặc email. Tự hoàn tất Review permissions nếu Google yêu cầu; phải cấp quyền kết nối dịch vụ bên ngoài. securitySelfTest chỉ kiểm tra bcrypt, không kiểm tra quyền UrlFetchApp.

Nếu self-test thất bại, chưa triển khai. Nếu thời gian chạy quá chậm dẫn đến timeout đăng nhập, cần đánh giá môi trường thực trước khi mở lại web; không bỏ kiểm tra mật khẩu để né timeout.

### Bước 5 — Phát hành Apps Script và đóng các endpoint cũ

- Deploy → Manage deployments → chọn deployment đang dùng → Edit → New version → Deploy. Giữ URL /exec hiện tại; Execute as: Me, Who has access: Anyone.
- Kiểm tra mọi deployment khác trong cùng dự án. Archive các deployment Web app cũ không còn dùng; không archive deployment vừa cập nhật. Một URL cũ còn chạy mã dễ tổn thương vẫn có thể truy cập cùng spreadsheet và bỏ qua bản vá mới.
- Không khôi phục mã API cũ để xử lý lỗi đăng nhập sau nâng cấp. Mật khẩu/phiên cũ bị chặn là hành vi có chủ đích.

### Bước 6 — Cập nhật Vercel

1. Trên máy chạy npm ci, npm test, npm run build.
2. Vercel cần giữ ba biến Production: VITE_GOOGLE_SCRIPT_URL (URL /exec mới nhất), VITE_API_TOKEN (trùng Code.gs), VITE_GOOGLE_CLIENT_ID (trùng GOOGLE_CLIENT_ID trên máy chủ).
3. Đưa các thay đổi mã nguồn lên nhánh Production của repository liên kết với Vercel; đợi deployment mới Ready. Nếu chỉ đổi biến môi trường, redeploy deployment chứa mã v4.
4. Giữ nguyên domain hiện tại. Không đưa SESSION_SECRET vào frontend.

### Bước 7 — Kiểm tra sau triển khai

- Mọi phiên trước v4 bị từ chối. Tài khoản email cũ chưa xác minh cần dùng Xác minh email hoặc Quên mật khẩu, mở liên kết và tự đặt mật khẩu mới. Mật khẩu tối thiểu 12 ký tự và không quá 72 byte UTF-8; bcrypt cost 12. Giao dịch giữ nguyên theo userId.
- Đăng ký mới chỉ gửi liên kết, không nhận/lưu mật khẩu từ người đăng ký trước khi xác minh email. Liên kết xác minh và reset khác mục đích, hết hạn sau 15 phút và dùng một lần. Link từ bản trước cần yêu cầu lại.
- Google vẫn hỗ trợ Gmail/Workspace. Khi nhận quyền sở hữu tài khoản cũ chưa xác minh, máy chủ xóa mật khẩu chưa tin cậy, thu hồi phiên cũ và token email cũ, giữ userId. Chỉ mật khẩu đã được chủ email xác minh theo v4 mới được giữ khi liên kết Google.
- Thử thêm/sửa/xóa giao dịch hợp lệ; nội dung bắt đầu bằng công thức phải bị chặn mà không thay đổi dữ liệu.
- Đăng xuất thu hồi mọi phiên của tài khoản trên máy chủ, kể cả bản sao token; nếu mất mạng phải thử lại để hoàn tất thu hồi.
- Chọn **Ghi nhớ đăng nhập 7 ngày trên thiết bị này** trước khi đăng nhập email hoặc Google để giữ phiên khi tải lại, đóng rồi mở trình duyệt. Phiên hết hạn tuyệt đối sau 7 ngày từ lúc đăng nhập, không tự gia hạn. Bỏ chọn dùng session cookie, máy chủ vẫn giới hạn 8 giờ. Đăng xuất hoặc đặt lại mật khẩu thu hồi các phiên trước đó.
- Phiên nằm trong cookie HttpOnly, Secure, SameSite=Strict do `/api/expense` trên Vercel đặt. JavaScript chỉ nhận email và thời điểm hết hạn. Không lưu bearer token trong localStorage; token v3 cũ được xóa.

### Giới hạn chống lạm dụng

Counter lưu trong Script Properties và kiểm tra dưới script lock, không phụ thuộc cache có thể bị thu hồi. Các giới hạn hiện tại dành cho ứng dụng cá nhân:

| Hoạt động | Giới hạn |
|---|---|
| POST toàn ứng dụng | 120/phút |
| Các thao tác xác thực toàn ứng dụng | 60/15 phút |
| Đăng nhập một email | 8/15 phút, tính cả thử thành công |
| Đăng ký hoặc quên mật khẩu một email | 3/giờ cho mỗi loại, gửi lại tối thiểu 60 giây |
| Tạo người dùng mới, gồm Google | 10/giờ toàn ứng dụng |
| Đăng nhập Google | 30/15 phút toàn ứng dụng |
| Gửi email xác minh + reset | 20/giờ, 80/24 giờ toàn ứng dụng, còn phụ thuộc quota Google |

Hết giới hạn cần chờ cửa sổ thời gian tương ứng. Không xóa counters để mở lại một ứng dụng đang bị tấn công; có thể tạm đóng đăng ký bằng ALLOW_REGISTRATION=false. Các giới hạn chung cũng có thể làm người dùng hợp lệ phải chờ khi bị lạm dụng.

Cấu hình OAuth giữ như trước: thêm origin thật vào Authorized JavaScript origins; nếu thử localhost, thêm http://localhost và http://localhost:5173. Khi VITE_GOOGLE_CLIENT_ID trống thì ẩn nút Google. Xem [thiết lập Google Identity Services](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).

## 5. Chức năng

- Thêm, chỉnh sửa, xóa giao dịch.
- Thu nhập và chi tiêu, danh mục mặc định.
- Lọc theo tháng, năm, tất cả.
- Dashboard tổng thu, tổng chi, số dư.
- Biểu đồ thu/chi 12 tháng.
- Phân tích chi tiêu theo danh mục.
- Tìm kiếm giao dịch và lọc loại giao dịch.
- Export Excel gồm hai sheet: `Giao dịch` và `Tổng quan`.
- Đăng ký có xác minh email, đăng nhập email hoặc Google, đặt lại mật khẩu qua email, đăng xuất và thu hồi phiên; dữ liệu tách riêng theo tài khoản.
- Giao dịch dạng thẻ trên điện thoại, nút cảm ứng tối thiểu 44 px, ô nhập 16 px tránh Safari tự phóng to; modal cuộn theo chiều cao màn hình và hỗ trợ safe area.
- Dữ liệu đồng bộ qua Google Sheets.

### Cập nhật danh mục từ sheet Categories

Danh mục trong form thêm/sửa được đọc từ tab `Categories`, gồm cột A `type`
(`expense` cho chi tiêu, `income` cho thu nhập) và cột B `name` (tên danh mục).
Thêm dòng mới, sửa hoặc xóa tên trong sheet rồi bấm **Làm mới** trên website hoặc
tải lại trang để cập nhật danh sách. Ví dụ: `expense | Đổ xăng`, `income | Tiết kiệm`.
Giao dịch cũ vẫn giữ danh mục đã lưu, kể cả khi danh mục đó bị xóa khỏi sheet.

Để áp dụng bản sửa đồng bộ danh mục: chép `google-apps-script/Code.gs` mới vào
Apps Script, giữ đúng `SPREADSHEET_ID` và `API_TOKEN`, lưu rồi **Deploy → Manage
deployments → Edit → New version → Deploy** với URL hiện tại. Sau đó triển khai
frontend mới lên Vercel. Không cần chạy lại `setupSheets` hoặc nhập lại dữ liệu.

## 6. Ghi chú quan trọng về bảo mật và CORS

Frontend gọi `/api/expense` cùng origin bằng JSON. Vercel Function gọi Apps Script phía máy chủ và nhận phản hồi hoàn tất trực tiếp; trình duyệt không dùng JSONP hoặc polling receipt. Vite cũng cung cấp endpoint này khi chạy `npm run dev`.

Backend kiểm tra Origin, JSON Content-Type và Fetch Metadata để chặn yêu cầu khác nguồn; GET chỉ cho phép khôi phục phiên. Mọi phản hồi riêng tư có `Cache-Control: private, no-store`. Cookie production có prefix `__Host-`, HttpOnly, Secure, SameSite=Strict, Path=/, không Domain. Chỉ khi chọn ghi nhớ mới có Max-Age, tối đa 604800 giây. Khôi phục phiên luôn xác minh chữ ký, thời hạn và authVersion trên Apps Script, không tự cấp lại cookie.

Khi mất mạng, khôi phục phiên cho phép thử lại và đăng xuất chưa thành công giữ cookie để có thể hoàn tất thu hồi. Thử lại thao tác thêm trong cùng form dùng cùng ID, tránh tạo bản ghi trùng.

Backend đọc `GOOGLE_SCRIPT_URL`/`API_TOKEN`, hoặc các biến `VITE_GOOGLE_SCRIPT_URL`/`VITE_API_TOKEN` hiện có để tương thích cấu hình Vercel cũ. Frontend mới chỉ dùng VITE_GOOGLE_CLIENT_ID. API token từng được công khai ở bản trước, chỉ ngăn truy cập ngẫu nhiên; chữ ký phiên dùng SESSION_SECRET riêng trong Script Properties.

HttpOnly ngăn JavaScript đọc cookie nhưng XSS đang hoạt động vẫn có thể thao tác thay người dùng. Độ trễ và quota Apps Script/Sheets cùng hạn mức Vercel Functions vẫn phụ thuộc nhà cung cấp; giới hạn ứng dụng không chặn được việc làm cạn quota ngay ở hạ tầng Google. Google token vẫn được xác minh qua tokeninfo. Bản này chưa được kiểm toán bảo mật độc lập.

### Cập nhật từ v4 lên v4.1

1. Chép Code.gs và Security.gs mới vào Apps Script; Bcrypt.gs giữ nguyên. Không cần sửa Script Properties hay chạy lại setupSheets.
2. Lưu rồi **Deploy → Manage deployments → Edit → New version → Deploy**, giữ deployment URL cũ. Phải cập nhật Apps Script trước frontend để hỗ trợ POST session/list và cờ rememberMe.
3. Push main để Vercel build cả giao diện và api/expense.js. Giữ các biến môi trường hiện có, không cần thêm dịch vụ lưu phiên.
4. Mở web, tích ghi nhớ rồi đăng nhập một lần. Tải lại, đóng tab và mở lại cùng địa chỉ phải vẫn thấy tài khoản. Đăng xuất rồi mở lại phải thấy màn hình đăng nhập.

Chạy local bằng http://localhost hoặc http://127.0.0.1: Vite đặt cookie HttpOnly không Secure với tên expense_session_dev. Truy cập IP LAN qua HTTP không được hỗ trợ cho phiên; dùng HTTPS khi thử trực tiếp từ iPhone. `vite preview` chỉ phục vụ bản tĩnh, cần Vercel hoặc `npm run dev` để có API. Safari riêng tư/xóa dữ liệu web hoặc đăng xuất sẽ kết thúc phiên lưu.

## 7. Sao lưu

Google Sheets là nơi lưu dữ liệu chính. Bạn có thể:
- Dùng File → Download → Microsoft Excel trong Google Sheets.
- Tạo bản sao spreadsheet định kỳ.
- Export Excel ngay trong ứng dụng.

## 8. Cấu trúc dự án

```text
personal-expense-tracker/
├── google-apps-script/
│   ├── Code.gs
│   ├── Security.gs
│   └── Bcrypt.gs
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
- **UrlFetchApp.fetch thiếu quyền script.external_request:** thêm/chạy authorizeGoogleSignIn trong trình chỉnh sửa bằng tài khoản Execute as: Me và tự cấp quyền Google yêu cầu. Nếu appsscript.json có oauthScopes được khai báo thủ công, thêm https://www.googleapis.com/auth/script.external_request vào danh sách hiện có (giữ các scope khác), cấp quyền lại và deploy New version. Nếu scope do Apps Script suy ra tự động, thường chỉ cần cấp lại quyền rồi thử đăng nhập Google.
- **Không nhận email đặt lại:** kiểm tra thư rác, `APP_URL`, quyền MailApp, hạn mức gửi mail và mục Executions trong Apps Script. Chờ ít nhất 60 giây trước khi yêu cầu lại.
- **Ngày bị lệch:** trong Apps Script vào Project Settings, đặt Time zone phù hợp, ví dụ `Asia/Ho_Chi_Minh`.

## 10. Kiểm tra thay đổi

`npm test` chạy kiểm thử API, bảo mật, xuất Excel và Apps Script bằng dịch vụ giả trong bộ nhớ, không truy cập spreadsheet thật hoặc gửi email. `npm run build` kiểm tra bản production. `npm audit` kiểm tra các cảnh báo phụ thuộc đã công bố.

Để xem giao diện bằng dữ liệu giả: chạy `node tests/mock-server.mjs`, rồi mở Vite ở một terminal khác với `VITE_GOOGLE_SCRIPT_URL=http://127.0.0.1:5180` và `VITE_API_TOKEN=local-test-token` (biến môi trường của tiến trình, không sửa `.env` production). Đăng nhập `demo@example.com` / `demo-password-strong`. Dữ liệu chỉ tồn tại trong bộ nhớ và mất khi dừng máy chủ thử.

Đã kiểm tra giao diện ở độ rộng 320 px, 390 px và 1280 px bằng trình duyệt máy tính. Cần chạy securitySelfTest trên Apps Script thật và kiểm tra Safari trên iPhone, Google thật, email xác minh/reset sau khi triển khai.

Bcrypt.gs được đồng bộ bằng npm run vendor:bcrypt; kiểm tra nguồn ghim bằng node scripts/vendor-bcrypt.mjs --check. SheetJS đã cập nhật lên 0.20.3 từ [nguồn phân phối chính thức](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/). Các kiểm thử dùng sheet giả có chặn đọc giá trị công thức; chúng không phải kiểm thử xâm nhập hạ tầng Google/Vercel.
