# Trade.2026 Performance Report

Ứng dụng độc lập bằng Next.js và Chart.js. Không cần tài khoản, khóa API hay máy chủ dữ liệu.

## Chạy và xuất bản

Dùng Node.js 22. Chạy `npm install` rồi `npm run dev` và mở http://localhost:3000. Chạy `npm run build` để tạo thư mục tĩnh `out/`. Đưa toàn bộ nội dung thư mục này lên thư mục gốc của máy chủ tĩnh hoặc chạy `npx serve out`. Không mở bằng file://.

## Dữ liệu

Đổi `JOURNAL_URL` ở đầu `config.js` rồi dựng lại. URL có thể trỏ tới tệp cùng miền hoặc HTTPS công khai cho phép CORS. Không đặt bí mật trong URL. Ứng dụng đọc định dạng Trade.2026 có mảng `tinHieu`, định dạng cũ có mảng `journal` hoặc một mảng JSON trực tiếp.

Ví dụ tệp Trade.2026

```json
{"capNhat":"2026-09-02T00:00:00Z","tinHieu":[{"id":"a1","coin":"BTCUSDT","side":"long","tsVao":1788224400000,"giaVao":70000,"sl":69000,"tp":72000,"rr":2,"diem":85,"loai":"that","trangThai":"thang","ketQua":{"r":2,"netR":1.94,"giaKetThuc":72000}}]}
```

Dùng số cho thời gian mili giây Unix, giá, điểm và R. `side` nhận `long` hoặc `short`. Tệp Trade.2026 mặc định mở nhóm Thật (`that`), kể cả khi chỉ có tín hiệu Giấy (`giay`). Các bản ghi thiếu loại hoặc có loại khác nằm riêng trong nhóm Chưa phân loại. Không cộng gộp các nhóm.

Tệp mặc định `public/journal-sample.json` bật cả `sample: true` và `demoOverview: true` để mở chế độ Tất cả mẫu. Đây là chế độ tổng hợp riêng của dữ liệu mô phỏng, gồm 180 tín hiệu nhóm Thật và 60 tín hiệu nhóm Giấy. Cả hai nhóm dùng R gộp ban đầu. Chọn từng nhóm để xem riêng. Tên CSV mẫu luôn chứa `DEMO`. Khi dùng dữ liệu thật, bỏ hai cờ này. Định dạng `tinHieu` luôn tách nhóm.

Nếu tệp bị rút gọn, hãy cung cấp tổng số tín hiệu ban đầu bằng `total` hoặc đặt `truncated: true`. Báo cáo cũng kiểm tra `meta.banGhi` và tổng `thongKe.tong` cộng `thongKe.giay.tong` trước khi lọc. Khi không có tổng hoặc cờ, không thể xác định độ đầy đủ chỉ từ số dòng.

## Quy tắc tính

Chỉ tính kết quả có R hữu hạn và trạng thái kết thúc được nhận diện tại `trangThai`, `ketQua.trangThai` hoặc `ketQua.ketQua`. Bao gồm `thang`, `thua`, `het_han`, `tp`, `sl` và `closed`. Thiếu trạng thái, trạng thái lạ hoặc chỉ báo chưa đóng đều khiến kết quả bị loại, dù đã có R. Tín hiệu vẫn xuất hiện trong nhật ký.

Ưu tiên số `ketQua.netR` kể cả khi bằng 0, sau đó mới dùng `ketQua.r`. Kết quả hỗn hợp hiển thị riêng số dòng ròng và gộp. Phân tích điểm gồm cả nhóm dưới 70. Bảng, biểu đồ và CSV dùng cùng kết quả với KPI.

Tỷ lệ thắng là số kết quả dương chia n, kỳ vọng là tổng R chia n, Profit Factor là tổng lãi chia trị tuyệt đối tổng lỗ. Không có lỗ nhưng có lãi hiển thị ∞. R bằng 0 được tính vào n. Đường vốn cộng R theo thứ tự thời gian vào lệnh, không phải thời điểm thoát. Bộ lọc ngày tính từ tín hiệu cuối và áp dụng cho cả báo cáo cùng CSV. Bộ lọc bảng chỉ áp dụng cho bảng. Top 10 theo số tín hiệu kể cả đang mở. Mẫu dưới 10 chưa đủ ý nghĩa thống kê.

Chạy `npm test` để kiểm tra hai định dạng, điều kiện đóng, loại tín hiệu, độ đầy đủ và ranh giới điểm.

## Nhúng

Triển khai ở tên miền phụ riêng rồi dùng iframe trong trang hiện có, thay địa chỉ ví dụ bằng địa chỉ thật.

```html
<iframe src="https://report.example.org/" title="Báo cáo hiệu suất" style="width:100%;height:90vh;border:0"></iframe>
```

Nếu phục vụ dưới đường dẫn con, cấu hình basePath tương ứng trong next.config.mjs, dùng URL dữ liệu tuyệt đối và dựng lại.
