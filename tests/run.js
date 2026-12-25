/* Bộ kiểm tra tự động — chạy: python3 tests/gen_fake.py /tmp/fake && node tests/run.js
   Dùng dữ liệu GIẢ + ổ đĩa giả lập (mockfs.js). Thoát mã 1 nếu có phép thử hỏng. */
const { chromium } = require('playwright'), path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..'), FAKE = process.env.FAKE || '/tmp/fake';
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1600, height: 950 }, acceptDownloads: true }), p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => { if (!/thu trùng/.test(e.message)) errs.push(e.message); });
  let confirmAns = true; p.on('dialog', d => confirmAns ? d.accept() : d.dismiss());
  await p.addInitScript({ path: path.join(__dirname, 'mockfs.js') });
  await p.goto('file://' + path.join(ROOT, 'docs/index.html')); await sleep(1000);
  let pass = 0, fail = 0; const ok = (name, cond, info = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  → ' + info)); };
  const ev = (f, a) => p.evaluate(f, a), closeDlg = () => ev(() => { const d = $('#dlg'); if (d.open) d.close(); });
  ok('Khởi động không lỗi, hỏi chọn thư mục lần đầu', await ev(() => $('#dlg').open && /nơi lưu/i.test($('#dlgForm').innerText)));
  await ev(() => __pick.push(__mk('D/SoA1'))); await p.click('#dlgOk'); await sleep(1200); await closeDlg();
  ok('Liên kết thư mục → chip Đã liên kết', /Đã liên kết/.test(await ev(() => $('#saveChip').innerText)));
  const files = fs.readdirSync(FAKE).filter(f => f.endsWith('.xlsx')).map(f => path.join(FAKE, f));
  await p.setInputFiles('#hFile', files); await sleep(2500);
  ok('Nạp file → bảng kiểm tra dữ liệu vừa nạp', await ev(() => $('#dlg').open && /Kiểm tra dữ liệu vừa nạp/.test($('#dlgForm').innerText)));
  await ev(() => $('#dlgOk').previousElementSibling.click()); await sleep(800);
  ok('Huỷ lần nạp → trả lại như trước', await ev(() => H.attempts.length === 0), await ev(() => H.attempts.length));
  await p.setInputFiles('#hFile', files); await sleep(2500); await p.click('#dlgOk'); await sleep(300);
  ok('Giữ lần nạp → có dữ liệu mô tô', await ev(() => H.people.size >= 40), await ev(() => H.people.size));
  ok('Kết quả ô tô tách riêng khỏi mô tô', await ev(() => H.oto.size === 3 && !H.people.has('052000000070')), await ev(() => [H.oto && H.oto.size, H.people.has('052000000070')]));
  await ev(() => { S.dots.push({ date: '2026-11-21', name: 'T11', limit: 100 }, { date: '2026-12-27', name: 'T12', limit: 100 }, { date: '2027-01-20', name: 'T01' }); save(); renderAll(); });
  const fee = (i, reg = '2026-12-26', ex = '2026-12-27') => ev(([i, reg, ex]) => { const e = evalFor('0520000000' + String(i).padStart(2, '0'), ex); return e && e.status !== 'DAT' ? C.fee(e, S.cfg, reg).total / 1000 : 0; }, [i, reg, ex]);
  for (const [i, want, why] of [[1, 295, 'rớt L+H 13/06 (trước mốc) +GPLX'], [2, 110, 'trượt LT 29/08, thi tuần tự giữ Hình'], [3, 235, 'rớt Hình 25/07 (trong ngày mốc) +GPLX'], [4, 225, 'rớt LT 25/07 +GPLX'], [5, 235, 'rớt Hình đợt ngoại lệ 02/07'], [6, 110, 'vắng cả 2 ngày 29/08'], [14, 120, 'rớt Hình 29/08 (sau mốc)'], [13, 295, 'rớt LT, chưa thi Hình 25/07 (chưa áp thi tuần tự)'], [7, 0, 'đã đạt']]) { const got = await fee(i); ok(`Lệ phí P${i}: ${why} = ${want}`, got === want, got); }
  await ev(() => switchTab('data')); await sleep(300);
  ok('Bảng quy tắc hiện, quy tắc cố định khoá', await ev(() => /Quy tắc cố định/.test($('#rulesBox').textContent) && /A HOÀI/.test($('#rulesBox').innerText) && $('#cCut').closest('[hidden]') !== null));
  await ev(() => { S.cfg.cutoff = '2026-09-01'; S.cfg.extraBatches = []; adoptState(JSON.parse(JSON.stringify(S))); rebuild(); });
  ok('Quy tắc cố định không bị sửa (ép lại 25/07, 02/07)', await ev(() => S.cfg.cutoff === '2026-07-25' && S.cfg.extraBatches[0] === '2026-07-02'));
  await ev(() => { S.cfg.priceHist = priceRows().concat([{ from: '2027-01-01', LT: 80000, H: 90000, GPLX: 115000, DUYET: 50000, HP: 400000 }]); applyFixed(); save(); });
  ok('Giá theo ngày hiệu lực: ĐK 05/01/2027 dùng giá mới', (await fee(1, '2027-01-05', '2027-01-20')) === 80 + 90 + 115 + 50, await fee(1, '2027-01-05', '2027-01-20'));
  ok('Giá theo ngày hiệu lực: ĐK 26/12/2026 giữ giá cũ', (await fee(1)) === 295);
  ok('Xem trước ảnh hưởng của mức giá', await ev(() => Array.isArray(priceImpact({ from: '2026-01-01', LT: 1, H: 1, GPLX: 1, DUYET: 1, HP: 1 }))));
  await ev(() => { S.cfg.priceHist = priceRows().filter(r => r.from !== '2027-01-01'); applyFixed(); save(); });
  // Đăng ký + thu tiền
  await ev(() => { const r = makeRetake('052000000001', '2026-12-26', '2026-12-27', '', '0900000001'); addPay({ regId: r.id, cccd: r.cccd, date: todayISO(), amount: 100000, method: 'TM' }); save(); });
  confirmAns = false; const nPay = await ev(() => S.pays.length);
  await ev(() => { try { const r = S.regs.find(x => x.cccd === '052000000001'); addPay({ regId: r.id, cccd: r.cccd, date: todayISO(), amount: 100000, method: 'TM' }); } catch(e){} });
  confirmAns = true;
  ok('Chống thu trùng: khoản trùng trong 10 phút bị chặn', (await ev(() => S.pays.length)) === nPay, await ev(() => S.pays.length));
  await ev(() => payDlg(S.regs.find(x => x.cccd === '052000000001').id)); await sleep(400);
  ok('Hộp thu tiền báo khoản vừa thu', await ev(() => /vừa được thu/.test($('#dlgForm').innerText))); await closeDlg();
  // Hoàn tác
  await ev(() => { S.dots.push({ date: '2027-03-03', name: 'UNDO' }); logA('Thêm đợt thử', '', '', '03/03'); save(); });
  await ev(() => undoLast()); await sleep(100); ok('Hoàn tác hiện đúng thao tác', /Thêm đợt thử/.test(await ev(() => $('#dlgForm').innerText)));
  await p.click('#dlgOk'); await sleep(200); ok('Hoàn tác trả lại dữ liệu', await ev(() => !S.dots.some(d => d.name === 'UNDO')));
  // Ctrl+K
  await p.keyboard.press('Control+k'); await sleep(100); await p.fill('#palQ', 'PHÚC 12'); await sleep(150);
  ok('Ctrl+K tìm thấy học viên', /PHÚC 12/.test(await ev(() => $('#palL').innerText)), await ev(() => $('#palL').innerText.slice(0, 200)));
  await p.keyboard.press('Enter'); await sleep(300); ok('Ctrl+K mở hồ sơ ở Quầy', await ev(() => curId === '052000000012'));
  ok('Quầy có Dòng thời gian', /Dòng thời gian/.test(await ev(() => $('#qOut').innerText)));
  // Đã trượt ở đợt đã đăng ký
  await ev(() => { const r = makeRetake('052000000009', '2026-11-01', '2026-11-21', '', ''); r && save(); });
  await ev(() => { switchTab('quay'); showPerson('052000000009'); }); await sleep(200);
  ok('Quầy báo đã trượt ở đợt đã đăng ký', /đã đăng ký thi lại đợt 21\/11\/2026 và đã THI TRƯỢT/.test(await ev(() => $('#qOut').innerText)));
  await ev(() => openRetake('052000000009')); await sleep(300);
  ok('Hộp đăng ký lại ghi rõ đã trượt đợt trước', /THI TRƯỢT ở đợt đó/.test(await ev(() => $('#dlgForm').innerText)));
  await ev(() => { if ($('#cwOk')) $('#cwOk').checked = true; }); await p.click('#dlgOk'); await sleep(400);
  ok('Đăng ký mới lưu prevFail', await ev(() => { const r = S.regs.filter(x => x.cccd === '052000000009').pop(); return r.prevFail && r.prevFail.examDate === '2026-11-21' && r.prevFail.k === 'T'; }));
  ok('Tab Đăng ký thi lại có nhãn “Trượt đợt”', await ev(() => { switchTab('tl'); $('#tlDot').value = '*'; renderTL(); return /Trượt đợt 21\/11/.test($('#tlTable').innerText); }));
  // Ô tô
  ok('Ô tô: đề xuất chỉ thi lại ĐT cho O1', JSON.stringify(await ev(() => otoNeed('052000000070', 'B', '2026-12-30').need)) === '["DT"]');
  ok('Ô tô: O3 đã đạt', await ev(() => otoNeed('052000000072', 'B', '2026-12-30').dat));
  await ev(() => { S.ranks = { B: Object.assign(defRank('B'), { priceHist: [{ from: '2000-01-01', LT: 90000, H: 300000, DT: 400000, DUYET: 50000 }] }) }; S.otoDots = [{ id: 'od1', rank: 'B', date: '2026-12-30', name: 'B-T12', limit: 2 }]; save(); });
  await ev(() => otoRegDlg('052000000070')); await sleep(400);
  ok('Ô tô: hộp đăng ký tự điền & tick ĐT', await ev(() => $('#oName').value.length > 3 && [...document.querySelectorAll('.oP:checked')].map(x => x.value).join() === 'DT'));
  await p.fill('#oPaid', '200000'); await p.click('#dlgOk'); await sleep(400);
  const oreg = await ev(() => { const r = S.regs.find(x => x.kind === 'oto'); return r && { due: regTotals(r).due, paid: regTotals(r).paid, items: r.items }; });
  ok('Ô tô: đăng ký lưu đúng tiền (ĐT 400k + duyệt 50k)', oreg && oreg.due === 450000 && oreg.paid === 200000, JSON.stringify(oreg));
  ok('Ô tô không lẫn vào số lượng / danh sách mô tô', await ev(() => capOf('2026-12-30').n === 0 && !tlRows.some(x => x.r.kind === 'oto')));
  ok('Ô tô không chặn đăng ký mô tô (activeReg)', await ev(() => !activeReg('052000000070')));
  await ev(() => switchTab('oto')); await sleep(200); ok('Tab Thi lại ô tô hiện đăng ký', /SH lại ĐT/.test(await ev(() => $('#otoTable').innerText)));
  await ev(() => otoKqDlg(S.regs.find(x => x.kind === 'oto').id)); await ev(() => { $('#ok_dt').value = 'T'; }); await p.click('#dlgOk'); await sleep(200);
  ok('Ô tô: ghi KQ tay → Trượt', await ev(() => otoOutcome(S.regs.find(x => x.kind === 'oto')).k === 'T'));
  ok('Ô tô: lần sau báo đã trượt đợt trước', await ev(() => { S.regs.find(x => x.kind === 'oto').examDate = '2026-12-24'; return true; }) && await ev(() => !!prevFailOf('052000000070', '2027-02-01', 'oto', 'B')));
  // Kiểm tra cuối ngày
  await ev(() => eodDlg()); await sleep(200); ok('Kiểm tra cuối ngày hiện tiền thu hôm nay', /Tiền thu hôm nay/.test(await ev(() => $('#dlgForm').innerText)) && /100\.000|300\.000/.test(await ev(() => $('#dlgForm').innerText))); await closeDlg();
  // Lưu trữ theo năm
  await ev(() => { S.dots.push({ date: '2024-05-10', name: 'CU' }); const r = { id: 'old1', kind: 'lai', cccd: '052000000099', name: 'NGƯỜI CŨ 99', regDate: '2024-04-01', examDate: '2024-05-10', parts: ['LT'], items: { LT: 60000, DUYET: 50000 } }; S.regs.push(r); addPay({ regId: 'old1', cccd: r.cccd, date: '2024-04-01', amount: 110000, method: 'TM', __force: true }); save(); });
  const plan = await ev(() => { const x = archPlan('2024'); return [x.regs.length, x.pays.length]; });
  ok('Lưu trữ: năm 2024 đủ điều kiện', plan[0] === 1 && plan[1] === 1, JSON.stringify(plan));
  await ev(() => archGo('2024')); await sleep(200); await ev(() => { if ($('#rqPw')) $('#rqPw').value = ''; }); if (await ev(() => $('#dlg').open && /Lưu trữ năm/.test($('#dlgForm').innerText) && !/Đã lưu trữ/.test($('#dlgForm').innerText))) { await p.click('#dlgOk'); await sleep(400); }
  ok('Lưu trữ: đã chuyển ra file, gỡ khỏi dữ liệu đang dùng', await ev(async () => !S.regs.some(r => r.id === 'old1') && !!(await __read(__mk('D/SoA1'), 'luu_tru/luu_tru_2024.json'))), await ev(() => $('#dlgForm').innerText.slice(0, 200)));
  await closeDlg(); await ev(() => { switchTab('quay'); showPerson('052000000099'); }); await sleep(200);
  ok('Lưu trữ: Quầy vẫn báo có đăng ký trong lưu trữ', /lưu trữ năm 2024/.test(await ev(() => $('#qOut').innerText)));
  await ev(() => archRestore('2024')); await sleep(200); if (await ev(() => $('#dlg').open)) { await p.click('#dlgOk'); } await sleep(600);
  ok('Lưu trữ: khôi phục trả lại đăng ký + khoản thu', await ev(() => S.regs.some(r => r.id === 'old1') && S.pays.some(x => x.regId === 'old1')));
  // Chọn nhầm thư mục trống
  await ev(() => { __pick.push(__mk('E/Trong')); FS.pick(true); }); await sleep(400);
  ok('Chọn thư mục trống khi đang có dữ liệu → cảnh báo', /chưa có dữ liệu/.test(await ev(() => $('#dlgForm').innerText)));
  await ev(() => $('#dlgOk').previousElementSibling.click()); await sleep(200);
  ok('Huỷ → vẫn dùng thư mục cũ', await ev(() => FS.dir.name === 'SoA1'));
  // Xuất DS thu phí vẫn chạy
  await ev(() => { switchTab('tl'); $('#tlDot').value = '2026-12-27'; renderTL(); });
  const dl = await Promise.all([p.waitForEvent('download', { timeout: 8000 }).catch(() => null), ev(() => $('#tlExportFee').click())]);
  ok('Xuất DS thu phí vẫn chạy', !!dl[0]);
  await sleep(1200); ok('Lưu ra ổ đĩa: so_thu.json hợp lệ', await ev(async () => (await unpackState(await __read(__mk('D/SoA1'), 'so_thu.json'))).ok));
  ok('Không có lỗi JavaScript', !errs.length, errs.join(' | '));
  console.log(`\n${pass} đạt, ${fail} hỏng`); await b.close(); process.exit(fail ? 1 : 0);
})();
