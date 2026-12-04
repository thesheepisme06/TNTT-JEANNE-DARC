# Thiếu Nhi Thánh Thể · Giáo xứ Jeanne d’Arc

Web app tiếng Việt cho máy tính và trình duyệt trên Android, iPhone. Mã giao diện nằm trong `frontend/`, máy chủ Node.js và cơ sở dữ liệu SQLite nằm trong `backend/`.

## Mở ứng dụng và xem thử

Cài Node.js 24 trở lên. Từ thư mục dự án, chạy trên PowerShell:

```powershell
npm.cmd ci
npm.cmd run dev
```

Mở địa chỉ `localhost` in trong terminal để vào thẳng bản demo. Cổng mặc định là 3000. Nếu cổng đang bận, `dev` tự thử các cổng kế tiếp và in địa chỉ đã mở. Bản này dùng danh sách học sinh mẫu và cho phép thử điểm danh, nhập điểm, xem lịch giáo lý.

Chạy `npm.cmd run build:demo` để tạo `dist/demo/index.html`. Mở tệp bằng trình duyệt hoặc đưa thư mục `dist/demo` lên máy chủ tĩnh. Bản HTML vào ngay lớp Thiếu 3 mẫu và lưu điểm danh, điểm kiểm tra trong trình duyệt đang dùng.

Chạy `npm.cmd run preview:class` rồi mở <http://localhost:3001> để xem danh sách Thiếu 3 đã nhập bằng bản sao trên máy này. Bản xem thử lớp chỉ nghe kết nối localhost. Để mở trang đăng nhập Google, chạy `npm.cmd start` sau khi dừng tiến trình đang dùng cổng đã cấu hình. Nút đăng nhập bật khi có cấu hình OAuth trong `.env`.

## Kiểm tra nghiệp vụ nhiều năm trên localhost

```powershell
npm.cmd ci
npm.cmd run dev:academic
```

Mở địa chỉ in trong terminal và chọn **Cha Nghĩa** (Quản trị viên mẫu), **Anh Nhân** (Ban hành chính mẫu) hoặc **Anh Khôi** (Giáo lý viên lớp Thiếu 3). Màn hình **Hồ sơ giáo lý** dùng `data/academic-demo.sqlite`, có 150 thiếu nhi, hai năm, 40 buổi và sáu cột điểm mỗi lớp. Bản thử chỉ nghe trên localhost. Mục **Quản trị → Thành viên** cấp hoặc khóa tài khoản. Mục **Hồ sơ giáo lý → Thiếu nhi → Phân công quyền giáo lý viên** cấp quyền lớp theo năm.

- **Thiếu nhi** có mã hồ sơ ổn định. Dùng mã đó để ghi danh sang năm mới hoặc chọn chuyển lớp trong năm. Mục **Lịch sử** hiển thị từng lần ghi danh. Năm đã khóa cho phép xem lịch sử và báo cáo.
- **Buổi và điểm danh** nhận nhiều buổi trong cùng ngày. Ban hành chính hoặc quản trị viên đặt buổi thành **Đã diễn ra** trước khi giáo lý viên ghi nhận. Vắng cần lý do. Phiên bản từng ô giúp phát hiện người khác vừa lưu cùng ô. Tải lại và đối chiếu trước khi nhập lại.
- **Điểm kiểm tra** cho quản trị viên thêm hoặc sửa cột và thang điểm theo lớp. **Xét lên lớp** lưu phiên bản chính sách riêng. Hỗ trợ trung bình trọng số, nhỏ nhất hoặc lớn nhất và các nhóm điều kiện `all` / `any`. Điểm quy đổi về thang 10. Các giá trị mặc định trong seed là ví dụ để thử.
- **Báo cáo** xuất Excel và PDF theo thiếu nhi, lớp, ngành hoặc năm trong phạm vi được phân công. Excel có trang tổng hợp, điểm và lịch sử chuyên cần. PDF nhóm dùng bản tổng hợp, PDF cá nhân có chi tiết. Nếu máy thiếu phông chữ, đặt `PDF_FONT_PATH` tới tệp TrueType hỗ trợ tiếng Việt.
- **Nhật ký** dành cho quản trị viên, ghi nhận người dùng, thời điểm và loại thao tác. Sửa dữ liệu và ghi nhật ký dùng cùng một giao dịch. Nhật ký của giao diện hiển thị tối đa 150 mục gần nhất.

Chạy `npm.cmd test` và `npm.cmd run test:load` để kiểm tra nghiệp vụ và tải 20/50 phiên đồng thời. Xem [kế hoạch phát triển và hướng chuyển PostgreSQL](DEVELOPMENT_PLAN.md).

### Bản xem thử từ Sổ chủ nhiệm và Chương trình học

```powershell
npm.cmd run import:academic-review -- --program "$env:USERPROFILE\Downloads\Chương trình học 2026-2027.xlsx" --roster "$env:USERPROFILE\Downloads\SỔ CHỦ NHIỆM 2026-2027.xlsx"
npm.cmd run dev:academic-review
```

Bản xem này dùng `data/parish-review.sqlite`, nghe trên `localhost` và có cùng ba tài khoản thử. Họ tên thiếu nhi, danh sách huynh trưởng và chương trình học đến từ Excel. Điểm và chuyên cần có thể thử trong bản sao sau khi cấu hình cột điểm hoặc xác nhận buổi đã diễn ra. Thư mục `data/` được Git bỏ qua. Mở **Hồ sơ giáo lý → Buổi và điểm danh** để xem nội dung buổi. Bản GitHub Pages lấy dữ liệu từ `demo/api.mjs`.

### Sao lưu và nhập dữ liệu cũ

Sao lưu SQLite bằng lệnh quản trị. Phục hồi tạo tệp đích mới và xóa phiên đăng nhập khỏi bản phục hồi:

```powershell
npm.cmd run db:backup -- data/parish.sqlite data/backups/parish-snapshot.sqlite
npm.cmd run db:restore -- data/backups/parish-snapshot.sqlite data/parish-restore-test.sqlite
```

Để kiểm tra chuyển đổi, đặt `DATABASE_PATH` trỏ đến bản phục hồi rồi chạy `npm.cmd run db:migrate-legacy -- --year 2026`. Xem thống kê đã nhập, ngoài phạm vi năm và điểm danh mơ hồ. Thêm `--include-scores` khi đã xác nhận toàn bộ điểm JSON cũ thuộc năm chỉ định. Lệnh ghi biên nhận một lần và giữ nguyên các bảng cũ. Sau khi nhập, các thay đổi ghi danh, điểm và điểm danh thực hiện trong **Hồ sơ giáo lý**. Hãy đối chiếu bản sao trước khi chuyển cơ sở dữ liệu chính.

## Thiết lập cho giáo xứ

1. Sao chép `.env.example` thành `.env`. Đặt `APP_ORIGIN` bằng địa chỉ truy cập thực tế. Khi triển khai cho nhiều thiết bị, dùng tên miền HTTPS và lưu cơ sở dữ liệu trên ổ đĩa bền vững của máy chủ.
2. Tạo OAuth Client loại **Web application** trong Google Cloud Console. Ở **Authorized redirect URIs**, thêm chính xác `{APP_ORIGIN}/auth/google/callback`, ví dụ `http://localhost:3000/auth/google/callback` khi thử trên máy. Điền `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET` vào `.env`. Nếu Google đặt ứng dụng ở chế độ Testing, thêm các tài khoản thử nghiệm trong Google Cloud Console. Địa chỉ ngoài `gmail.com` phải là tài khoản Google Workspace được Google xác nhận. [Tài liệu Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) · [Tài khoản Google Workspace](https://developers.google.com/identity/sign-in/web/backend-auth)
3. Có thể đặt `ADMIN_EMAILS` để cấp thêm tài khoản quản trị ban đầu. Chạy `npm.cmd start` để khởi động với cơ sở dữ liệu chính `data/parish.sqlite`. Có thể đặt `DATABASE_PATH` để dùng đường dẫn khác.
4. Đăng nhập rồi vào **Quản trị → Thành viên** để cấp quyền và chọn lớp phụ trách. Khi một người có lớp phụ trách, giao diện dùng màu pastel của ngành. Nếu phụ trách nhiều ngành, giao diện dùng màu của lớp đang mở hoặc lớp phụ trách đầu tiên. Tài khoản quản lý chưa đứng lớp dùng màu đỏ.

| Vai trò | Quyền trong ứng dụng |
| --- | --- |
| Quản trị viên, Cha | Cấp quyền thành viên, phân công lớp, quản lý học sinh và lịch, điểm danh và nhập điểm tất cả lớp |
| Ban hành chính | Thêm học sinh, tạo và nhập lịch giáo lý, cập nhật tên lễ, điểm danh và nhập điểm lớp mình đứng nếu có. Có thể cấp thêm quyền quản trị trực tiếp cho từng tài khoản. |
| Huynh trưởng | Tìm học sinh, xem lịch, điểm danh theo Chúa nhật và nhập 5 cột điểm của các lớp được phân công |

## Nhập dữ liệu giáo xứ năm học 2026–2027

Lệnh sau đọc **Chương trình học** theo từng cột lớp và **Sổ chủ nhiệm** theo từng trang lớp. Phần nhập từ sổ gồm tên huynh trưởng, chức vụ xứ đoàn và họ tên học sinh của lớp chỉ định bằng `--students`. Lịch được nhập vào SQLite, bao gồm các hoạt động chung ghi trong ô gộp. Các tệp trong `data/` được Git bỏ qua.

```powershell
npm.cmd run import:parish -- --program "$env:USERPROFILE\Downloads\Chương trình học 2026-2027.xlsx" --roster "$env:USERPROFILE\Downloads\SỔ CHỦ NHIỆM 2026-2027.xlsx" --students thieu-3 --accounts data/accounts.local.json
npm.cmd run import:parish -- --program "$env:USERPROFILE\Downloads\Chương trình học 2026-2027.xlsx" --roster "$env:USERPROFILE\Downloads\SỔ CHỦ NHIỆM 2026-2027.xlsx" --students thieu-3 --accounts data/accounts.local.json --class-preview
```

`--accounts` là tùy chọn để nhập quyền từ tệp JSON riêng. Mỗi mục gồm `email`, `name`, `role` và `classes` (ví dụ `["thieu-3"]` cho lớp Thiếu 3). Với Ban hành chính, có thể dùng `"admin_access": true` để cấp thêm quyền quản trị. Khi chuyển máy, sao lưu cơ sở dữ liệu chính hoặc chạy lại lệnh với các tệp nguồn và tệp quyền tương ứng.

## Chia sẻ bản demo qua GitHub Pages

GitHub Pages phục vụ bản demo trong `docs/`. `docs/index.html` chứa sẵn giao diện, JavaScript và ảnh. Cha có thể mở link trên máy tính hoặc điện thoại để xem lịch, điểm danh và nhập điểm với dữ liệu mẫu. Các thao tác được lưu trong trình duyệt đang dùng.

Khi có thay đổi giao diện, tạo lại bản demo rồi cập nhật tệp xuất bản bằng PowerShell:

```powershell
npm.cmd run build:demo
Copy-Item -LiteralPath dist/demo/index.html -Destination docs/index.html
```

Commit và push các tệp xuất bản từ nhánh `main`:

```powershell
git switch main
git add -- .gitignore README.md docs/index.html docs/.nojekyll
git diff --cached --name-only
git commit -m "Publish interactive demo on GitHub Pages"
git push origin main
```

Trên GitHub, mở **Settings → Pages**. Trong **Build and deployment**, chọn **Deploy from a branch**, rồi chọn **main** và **/docs** và bấm **Save**. Khi triển khai xong, bấm **Visit site** để lấy link gửi Cha. [Hướng dẫn GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

URL dự kiến của repo hiện tại là <https://thesheepisme06.github.io/TNTT-JEANNE-DARC/>. `docs/` chỉ dùng dữ liệu mẫu. Giữ hồ sơ thật, workbook và khóa cấu hình trong nơi lưu riêng hoặc trong `data/` và `.env` đã được Git bỏ qua.

## Sử dụng

- **Tổng quan** hiển thị Chúa nhật sắp tới (hoặc hôm nay nếu là Chúa nhật) theo giờ Việt Nam, tên lễ và bài học của các lớp được quyền xem. Tên lễ tính từ lịch Rôma với các lễ chuyển sang Chúa nhật phổ biến. Ban hành chính hoặc quản trị viên có thể cập nhật theo lịch thực tế của giáo xứ. [Hội đồng Giám mục Việt Nam](https://hdgmvietnam.com/chi-tiet/doi-net-ve-nam-phung-vu-cua-giao-hoi-48849)
- **Lớp của tôi** có điểm danh theo tuần với dấu tích xanh, vòng tròn vàng và dấu X đỏ. Trạng thái vắng bắt buộc ghi lý do. Bấm lại trạng thái đã chọn để bỏ đánh dấu. Năm cột kiểm tra dùng thang 0–10, chấp nhận dấu phẩy thập phân và có thể để trống.
- **Lịch giáo lý** có chế độ **Cả năm học** từ tháng 8 đến hết tháng 7 năm sau. Buổi học từ chương trình 2026–2027 được điền sẵn nhóm phụ trách theo lớp, trừ các ngày đã ghi nghỉ. Khi có người báo vắng, mở buổi học, bấm **Sửa buổi học**, xóa tên trong ô **Huynh trưởng đứng lớp** rồi lưu. Chỉnh sửa này thuộc riêng buổi đó.
- **Lịch giáo lý → Nhập Excel → Tải mẫu Excel** cung cấp tệp `.xlsx` với các cột tiếng Việt. Điền trang tính **Lịch giáo lý**. Một tệp có dòng lỗi sẽ được báo số dòng để sửa, rồi có thể nhập lại. Cùng lớp, ngày và số buổi sẽ cập nhật buổi đã có.
- Khi thêm học sinh, huynh trưởng được phân công lớp sẽ thấy thông báo trong biểu tượng chuông sau khi mở app. Có thể xem và sửa lịch dạy từng buổi trong **Lịch giáo lý**.

Ảnh cửa sổ kính màu trên trang chủ được tạo bằng ImageGen cho dự án này.
