# Thiếu Nhi Thánh Thể · Giáo xứ Jeanne d’Arc

Web app tiếng Việt cho máy tính và trình duyệt trên Android, iPhone. Mã giao diện nằm trong `frontend/`, máy chủ Node.js và cơ sở dữ liệu SQLite nằm trong `backend/`.

## Mở bản dùng thử

Cài Node.js 24 trở lên. Từ thư mục dự án, chạy trên PowerShell:

```powershell
npm.cmd ci
npm.cmd run dev
```

Mở <http://localhost:3000>. Bản dùng thử mở với vai trò quản trị viên và dữ liệu mẫu. Bấm ảnh đại diện để thử vai trò **Ban hành chính** hoặc **Huynh trưởng**. Dữ liệu dùng thử lưu trong `data/demo.sqlite`.

Để thử trên điện thoại cùng Wi-Fi, đặt `HOST=0.0.0.0` và `APP_ORIGIN=http://<địa-chỉ-IP-máy-tính>:3000` trong `.env`, chạy lại rồi mở địa chỉ đó trên điện thoại. Máy tính cần cho phép kết nối đến cổng 3000 từ mạng nội bộ.

## Thiết lập cho giáo xứ

1. Sao chép `.env.example` thành `.env`. Đặt `APP_ORIGIN` bằng địa chỉ truy cập thực tế. Khi triển khai cho nhiều thiết bị, dùng tên miền HTTPS và lưu cơ sở dữ liệu trên ổ đĩa bền vững của máy chủ.
2. Tạo OAuth Client loại **Web application** trong Google Cloud Console. Ở **Authorized redirect URIs**, thêm chính xác `{APP_ORIGIN}/auth/google/callback`, ví dụ `http://localhost:3000/auth/google/callback` khi thử trên máy. Điền `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET` vào `.env`. Nếu Google đặt ứng dụng ở chế độ Testing, thêm Gmail thử nghiệm trong Google Cloud Console. [Tài liệu Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)
3. Điền Gmail của quản trị viên ban đầu vào `ADMIN_EMAILS`, phân cách bằng dấu phẩy. Chạy `npm.cmd start` để khởi động với cơ sở dữ liệu chính `data/parish.sqlite`. Có thể đặt `DATABASE_PATH` để dùng đường dẫn khác.
4. Đăng nhập rồi vào **Quản trị → Thành viên** để cấp quyền Gmail cho Cha, ban quản trị, ban hành chính và huynh trưởng. Chọn lớp phụ trách khi cấp quyền huynh trưởng.

| Vai trò | Quyền trong ứng dụng |
| --- | --- |
| Quản trị viên | Cấp quyền thành viên, phân công lớp, quản lý học sinh và lịch, điểm danh và nhập điểm tất cả lớp |
| Ban hành chính | Thêm học sinh, tạo và nhập lịch giáo lý, cập nhật tên lễ |
| Huynh trưởng | Tìm học sinh, xem lịch, điểm danh theo Chúa nhật và nhập 5 cột điểm của các lớp được phân công |

## Sử dụng

- **Tổng quan** hiển thị Chúa nhật sắp tới (hoặc hôm nay nếu là Chúa nhật) theo giờ Việt Nam, tên lễ và bài học của các lớp được quyền xem. Tên lễ tính từ lịch Rôma với các lễ chuyển sang Chúa nhật phổ biến. Ban hành chính hoặc quản trị viên có thể cập nhật theo lịch thực tế của giáo xứ. [Hội đồng Giám mục Việt Nam](https://hdgmvietnam.com/chi-tiet/doi-net-ve-nam-phung-vu-cua-giao-hoi-48849)
- **Lớp của tôi** có điểm danh theo tuần với dấu tích xanh, vòng tròn vàng và dấu X đỏ. Trạng thái vắng bắt buộc ghi lý do. Bấm lại trạng thái đã chọn để bỏ đánh dấu. Năm cột kiểm tra dùng thang 0–10, chấp nhận dấu phẩy thập phân và có thể để trống.
- **Lịch giáo lý → Nhập Excel → Tải mẫu Excel** cung cấp tệp `.xlsx` với các cột tiếng Việt. Điền trang tính **Lịch giáo lý**. Một tệp có dòng lỗi sẽ được báo số dòng để sửa, rồi có thể nhập lại. Cùng lớp, ngày và số buổi sẽ cập nhật buổi đã có.
- Khi thêm học sinh, huynh trưởng được phân công lớp sẽ thấy thông báo trong biểu tượng chuông sau khi mở app. Có thể xem và sửa lịch dạy từng buổi trong **Lịch giáo lý**.

Ảnh cửa sổ kính màu trên trang chủ được tạo bằng ImageGen cho dự án này.
