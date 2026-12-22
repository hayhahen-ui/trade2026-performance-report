# Trade.2026 Performance Report

Ứng dụng độc lập bằng Next.js và Chart.js. Không cần tài khoản, khóa API hay máy chủ dữ liệu.

## Chạy và xuất bản

Dùng Node.js 22. Chạy `npm install` rồi `npm run dev` và mở http://localhost:3000. Chạy `npm run build` để tạo thư mục tĩnh `out/`. Đưa toàn bộ nội dung thư mục này lên thư mục gốc của máy chủ tĩnh hoặc chạy `npx serve out`. Không mở bằng file://.

## Dữ liệu

Đổi JOURNAL_URL ở đầu config.js rồi dựng lại. Mặc định public/journal-sample.json chứa 240 tín hiệu giả lập. URL có thể trỏ tới tệp cùng miền hoặc HTTPS công khai cho phép CORS. Không đặt bí mật trong URL. Chấp nhận mảng JSON hoặc đối tượng có thuộc tính journal là mảng. Đặt sample thành false hoặc bỏ thuộc tính này khi dùng dữ liệu thật.

Ví dụ một phần tử

```json
{"id":"a1","coin":"BTCUSDT","side":"long","tsVao":1788224400000,"giaVao":70000,"sl":69000,"tp":72000,"rr":2,"diem":85,"loai":"breakout","ketQua":{"trangThai":"tp","r":2}}
```

Dùng số cho thời gian mili giây Unix, giá, điểm và R. side nhận long hoặc short. Để r là null khi chưa có kết quả. Các trạng thái open, pending, dang_mo, cho và khong_hop_le không được tính vào n. Trạng thái khác có r dạng số được coi là đã đóng. Kiểm tra ánh xạ trạng thái trước khi thay nguồn.

Tỷ lệ thắng là số kết quả dương chia n, kỳ vọng là tổng R chia n, Profit Factor là tổng lãi chia trị tuyệt đối tổng lỗ. Không có lỗ nhưng có lãi hiển thị ∞. R bằng 0 được tính vào n. Đường vốn cộng R theo thứ tự thời gian vào lệnh, không phải thời điểm thoát. Bộ lọc ngày tính từ tín hiệu cuối và áp dụng cho cả báo cáo cùng CSV. Bộ lọc bảng chỉ áp dụng cho bảng. Top 10 theo số tín hiệu kể cả đang mở. Mẫu dưới 10 chưa đủ ý nghĩa thống kê.

## Nhúng

Triển khai ở tên miền phụ riêng rồi dùng iframe trong trang hiện có, thay địa chỉ ví dụ bằng địa chỉ thật.

```html
<iframe src="https://report.example.org/" title="Báo cáo hiệu suất" style="width:100%;height:90vh;border:0"></iframe>
```

Nếu phục vụ dưới đường dẫn con, cấu hình basePath tương ứng trong next.config.mjs, dùng URL dữ liệu tuyệt đối và dựng lại.
