# Bộ kiểm tra tự động

Dữ liệu GIẢ (tên, CCCD 0520000000xx), ổ đĩa giả lập. Không chứa dữ liệu thật.

```
pip install openpyxl
python3 tests/gen_fake.py /tmp/fake
node tests/run.js        # cần playwright
```

50 phép thử: lệ phí theo mốc 25/07/2026 / 02/07/2026 / thi tuần tự, quy tắc cố định không sửa được, giá theo ngày hiệu lực, kiểm tra + huỷ lần nạp file, chống thu trùng, hoàn tác, Ctrl+K, dòng thời gian, báo đã trượt đợt trước, ô tô (tách kết quả, đề xuất phần thi, tiền, không lẫn mô tô), kiểm tra cuối ngày, lưu trữ theo năm, chọn nhầm thư mục trống, xuất DS thu phí, lưu ra ổ đĩa.
Phải đạt 100% trước khi phát hành bản mới.
