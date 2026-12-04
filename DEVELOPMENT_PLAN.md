# Kế hoạch phát triển hệ thống giáo lý Jeanne d’Arc

## Phạm vi đợt localhost

Mục tiêu mỗi năm là 150 thiếu nhi, 20 giáo lý viên, 40 buổi điểm danh và khoảng 6 cột điểm. Tải kiểm thử gồm 20 và 50 phiên HTTP độc lập. Giữ Node.js, SQLite, ExcelJS và giao diện hiện tại. Dùng một cơ sở dữ liệu giả lập riêng để thử nghiệp vụ. Bản `docs/` trên GitHub Pages tiếp tục chạy độc lập.

## Đánh giá mã nguồn hiện tại

| Thành phần | Đã có | Khoảng trống |
| --- | --- | --- |
| `backend/auth.mjs`, `members.mjs` | Google OAuth với state, PKCE, allowlist, cookie HttpOnly và phân quyền theo vai trò | Quyền đứng lớp gắn với lớp danh mục, chưa theo năm. Cần kiểm thử phiên và kiểm tra quyền ở mỗi API mới. |
| `backend/database.mjs` | SQLite WAL, khóa ngoại, giao dịch, một số chỉ mục, seed mẫu | Schema cũ khởi tạo trực tiếp. `students.class_id` chứa lớp hiện tại. `attendance(student_id,date)` không phân biệt hai buổi cùng ngày. `scores` chứa mảng 5 cột JSON không có năm. |
| `backend/server.mjs` | Tổng quan, tìm học sinh, lớp, lịch, thông báo, điểm danh tuần, lưu điểm, nhập Excel và cấu hình tài khoản | Nghiệp vụ và truy vấn SQL trộn trong HTTP handler. Thiếu phiên bản ô dữ liệu để báo ghi đè đồng thời, báo cáo, bộ máy xét lên lớp và audit. |
| `backend/import-parish.mjs`, `workbook.mjs` | Đọc chương trình, sổ chủ nhiệm và mẫu lịch Excel. Nhập giao dịch, có giới hạn tệp. | Dữ liệu cũ chưa có khóa năm. Cần cầu nối nhập theo năm được chỉ định, xác định rõ nguồn điểm không có năm. |
| `frontend/` | Giao diện tiếng Việt, đa thiết bị, các trang demo và trang quản lý | Màn hình cũ không chọn năm và cố định 5 cột điểm. Thêm màn hình nghiệp vụ riêng theo năm, dùng lại layout, API client và CSS. |
| `demo/`, `docs/` | HTML độc lập trên GitHub Pages, dữ liệu mẫu và lưu trong trình duyệt | Giữ bản xuất bản hiện hữu. Màn hình nghiệp vụ mới chỉ xuất hiện khi có API localhost. |

## Schema đích và bảo toàn lịch sử

- Tách danh mục ngành, năm giáo lý và lớp theo năm. Hồ sơ thiếu nhi có mã ổn định, mỗi lần học có một ghi danh thuộc lớp và năm. Lịch sử đọc qua ghi danh và mã thiếu nhi. Không nối hai hồ sơ chỉ vì trùng tên.
- Phân công giáo lý viên theo lớp của từng năm. Buổi học có mã riêng và cho phép nhiều buổi cùng ngày. Điểm danh khóa theo ghi danh và buổi, điểm kiểm tra khóa theo ghi danh và cột điểm. Khóa ngoại ghép bảo đảm các khóa cùng lớp.
- Dùng ràng buộc `CHECK`, `UNIQUE`, khóa ngoại, truy vấn tham số hóa, giao dịch ngắn và kiểm tra `version` theo từng ô. Ghi thay đổi và audit trong cùng giao dịch. Giữ phiên bản cả khi xóa giá trị để nhận ra yêu cầu cũ.
- Cấu hình công thức có phiên bản theo lớp và năm. Quản trị viên chọn cột, trọng số, cách xử lý điểm thiếu và cây điều kiện xét lên lớp. Dùng mô hình có cấu trúc với các toán tử được hỗ trợ. Khóa năm sau khi chốt. Học tiếp tạo ghi danh mới và giữ nguyên năm cũ.
- Bổ sung migration đánh số và cầu nối vào schema mới. Giữ bảng cũ trong giai đoạn chuyển tiếp. Chỉ quy điểm cũ cho năm và nguồn dữ liệu đã xác nhận. Lưu biên nhận nhập theo nguồn. Chạy nhập thử trên bản sao trước khi nhập SQLite chính.

## Thứ tự triển khai

1. Migration SQLite bổ sung, tách repository, seed hai năm, giữ API và dữ liệu hiện hữu.
2. Bảo vệ API theo session và phân công từng năm. Chạy với tài khoản giả lập trên loopback để thử các vai trò.
3. Quản lý năm, ngành, lớp, hồ sơ, ghi danh và lịch sử. Thêm buổi, điểm danh và thống kê, cột điểm và ghi điểm.
4. Grading engine có cấu hình và điều kiện xét lên lớp. Xuất báo cáo Excel/PDF theo thiếu nhi, lớp, ngành, năm. Thêm audit và chốt năm.
5. Kiểm thử quy tắc tính điểm, giao dịch rollback, phạm vi quyền, xung đột nhiều người dùng, migration, backup và restore. Mở localhost cho người dùng kiểm tra.
6. Sau khi chốt nghiệp vụ, thử migration sang PostgreSQL trên một môi trường kiểm thử riêng. Công việc cloud chỉ thực hiện khi có yêu cầu triển khai.

## Hướng chuẩn bị PostgreSQL

Ưu tiên PostgreSQL khi cần nhiều tiến trình máy chủ hoặc muốn nhà cung cấp quản lý sao lưu. Giữ dịch vụ nghiệp vụ và hợp đồng API. Thay repository bằng driver PostgreSQL với connection pool, câu lệnh tham số hóa, `DATE` cho ngày giáo lý, `TIMESTAMPTZ` cho mốc audit, `NUMERIC` cho điểm và `JSONB` cho chính sách. Giữ các khóa ngoại ghép, khóa duy nhất và bản ghi có `version`. Với ghi đồng thời cần giữ cùng quy tắc so phiên bản và retry có giới hạn khi có lỗi tuần tự hóa. [Ràng buộc PostgreSQL](https://www.postgresql.org/docs/current/ddl-constraints.html) · [Cô lập giao dịch](https://www.postgresql.org/docs/current/transaction-iso.html)

Quy trình chuyển gồm snapshot SQLite, nạp bảng cha trước bảng con, đối chiếu số hàng, bản ghi trùng, phân công, điểm và lịch sử theo năm, rồi chạy lại kiểm thử phân quyền và tải. Chốt thời điểm khóa ghi trước khi chuyển dữ liệu cuối cùng. Tập phục hồi PostgreSQL bằng `pg_dump -Fc` và `pg_restore` trên môi trường thử trước khi chuyển đường dẫn hệ thống. [Tài liệu pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html)

## Kết quả đợt localhost

- Màn hình **Hồ sơ giáo lý** dùng các module migration, repository, nghiệp vụ, grading engine và báo cáo trong `backend/academic/`. Màn hình cũ tiếp tục phục vụ dữ liệu legacy. Sau khi nhập nguồn cũ, thao tác ghi nghiệp vụ chuyển sang màn hình theo năm.
- Seed trong cơ sở dữ liệu riêng có 150 thiếu nhi, hai năm, mười lớp mỗi năm, 40 buổi và sáu cột điểm mỗi lớp. Kiểm thử HTTP khởi tạo 20 và 50 phiên tài khoản độc lập, đọc và thử ghi đồng thời. Mỗi lớp có một lần ghi thành công trong lô sửa cùng ô. Các lần ghi với phiên bản cũ trả về `409`.
- Các bài kiểm thử xác nhận phân quyền lớp, thu hồi phiên khi khóa tài khoản, rollback, giữ lịch sử khi ghi danh năm sau, kết quả công thức, xuất báo cáo bốn phạm vi, nhập SQLite cũ và phục hồi snapshot. Đây là kết quả trên localhost với dữ liệu giả lập.
- Các việc trước khi vận hành thật gồm xác nhận năm của điểm cũ, đối chiếu những dòng điểm danh không xác định được buổi, cấu hình và chạy thử OAuth với tài khoản thật, chốt chính sách xét lên lớp của Xứ đoàn và xác nhận đầy đủ quy trình phục hồi. Repository mới vẫn chạy SQLite. Adapter PostgreSQL là bước sau.
