"""Sinh file kết quả sát hạch GIẢ (tên, CCCD giả 0520000000xx) đúng mẫu KQ_TONG_HOP của Hội đồng — dùng cho bộ kiểm tra tự động.
Không chứa dữ liệu thật. Chạy: python3 tests/gen_fake.py <thư_mục_ra>"""
import sys, os, openpyxl
out = sys.argv[1] if len(sys.argv) > 1 else 'tests/fake'
os.makedirs(out, exist_ok=True)
cc = lambda i: '0520000000%02d' % i
HO = ['NGUYỄN', 'TRẦN', 'LÊ', 'PHẠM', 'HUỲNH', 'VÕ', 'ĐẶNG', 'BÙI']; TEN = ['AN', 'BÌNH', 'CHÂU', 'DŨNG', 'ĐỨC', 'GIANG', 'HÀ', 'KHOA', 'LAN', 'MINH', 'NAM', 'OANH', 'PHÚC', 'QUÂN', 'SƠN', 'THẢO', 'UYÊN', 'VY']
name = lambda i: f'{HO[i % 8]} VĂN {TEN[i % 18]} {i:02d}'
def book(fn, date, rows, oto=False):
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'KQ_TONG_HOP'
    ws.append(['CÔNG AN TỈNH (GIẢ)', None, None, None, None, 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM'])
    ws.append(['HỘI ĐỒNG SÁT HẠCH']); ws.append(['-----']); ws.append(['KẾT QUẢ THÍ SINH THAM GIA KỲ SÁT HẠCH (DỮ LIỆU GIẢ)'])
    ws.append(['Ngày SH: ', None, date, None, 'Mã kỳ SH:   ', 'GIA-2026-TEST', 'Kết quả:', 'Tổng hợp', None, None, 'Tổng: ', len(rows)]); ws.append([])
    if oto:
        ws.append(['STT', 'SBD', 'Họ và tên', 'Ngày sinh', 'Số định danh', 'Nơi cư trú', 'Hạng GPLX', 'Nội dung \nsát hạch', 'Kết quả thi', None, None, 'Kết quả ']); ws.append([None] * 8 + ['LT', 'Hình', 'Đường trường'])
    else:
        ws.append(['STT', 'SBD', 'Họ và tên', 'Ngày sinh', 'Số định danh', 'Nơi cư trú', 'Hạng GPLX', 'Nội dung \nsát hạch', 'Kết quả thi', None, 'Kết quả ']); ws.append([None] * 8 + ['LT', 'Hình'])
    for k, r in enumerate(rows, 1):
        i, res = r[0], r[1:]
        base = [k, '%03d' % k, name(i), '01/01/2000', cc(i), 'Phường Test, Tỉnh Gia Lai', 'B' if oto else 'A1m', 'SH lần đầu']
        ws.append(base + list(res))
    wb.save(os.path.join(out, fn))
D, T, V = 'Đạt', 'Trượt', 'Vắng'
# Kịch bản cố định (i, LT, Hình, KQ)
book('KQ_2026-06-13.xlsx', '13/06/2026', [(1, T, T, T), (7, D, D, D), (10, D, T, T), (11, T, D, T)] + [(i, D, D, D) for i in range(20, 30)])
book('KQ_2026-07-02.xlsx', '02/07/2026', [(5, D, T, T), (12, V, V, V)] + [(i, D, D, D) for i in range(30, 36)])
book('KQ_2026-07-25.xlsx', '25/07/2026', [(3, D, T, T), (4, T, D, T), (13, T, None, T)] + [(i, D, D, D) for i in range(36, 40)])
book('KQ_2026-08-29.xlsx', '29/08/2026', [(2, T, None, T), (6, V, V, V), (14, D, T, T)] + [(i, D, D, D) for i in range(40, 46)])
book('KQ_2026-11-21.xlsx', '21/11/2026', [(9, T, None, T), (15, D, D, D)])
book('KQ_2026-06-20_lanTruoc_P09.xlsx', '20/06/2026', [(9, T, T, T)])
# Ô tô hạng B: O1 (70) đạt L, H trượt ĐT; O2 (71) trượt L; O3 (72) đạt cả
book('KQ_OTO_2026-10-10.xlsx', '10/10/2026', [(70, D, D, T, T), (71, T, None, None, T), (72, D, D, D, D)], oto=True)
print('ok', out)
