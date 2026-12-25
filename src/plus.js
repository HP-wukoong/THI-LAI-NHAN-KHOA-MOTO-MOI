/* =====================================================================
   PLUS — Bảng quy tắc (giá theo ngày hiệu lực, quy tắc cố định khoá), chống thu trùng,
   kiểm tra file nạp kết quả, lưu trữ theo năm, hoàn tác, tìm nhanh Ctrl+K,
   dòng thời gian học viên, kiểm tra cuối ngày, báo "đã trượt ở đợt đã đăng ký"
   ===================================================================== */

/* Hoàn tác: khai báo trước vì adoptState (bọc bên dưới) dùng tới */
const UNDO = { stack: [], last: null, lastAt: 0, busy: false, max: 20 };
function undoReset(){ UNDO.stack = []; try { UNDO.last = JSON.stringify(S); } catch(e){ UNDO.last = null; } UNDO.lastAt = Date.now(); }

/* ---------------- 1. BẢNG QUY TẮC ---------------- */
/* Quy tắc cố định theo quy định — KHÔNG cho chỉnh trong tool (sửa sẽ làm sai phí đã thu) */
const FIXED_RULES = { cutoff: '2026-07-25', cutoffBoth: '2026-07-25', cutoffLT: '2026-07-25', seqDate: '2026-07-25', extraBatches: ['2026-07-02'], basis: 'exam', absentAsFail: true, reserveMonths: 12 };
const PRICE_KEYS = ['LT', 'H', 'GPLX', 'DUYET', 'HP'];
const PRICE_L = { LT: 'Lệ phí LT', H: 'Lệ phí Hình', GPLX: 'Phí cấp GPLX', DUYET: 'Phí duyệt hồ sơ', HP: 'Học phí (nạp mới)' };
function priceRows(){ const h = S.cfg.priceHist; return (Array.isArray(h) && h.length ? h : [Object.assign({ from: '2000-01-01', note: 'Giá ban đầu' }, S.cfg.prices)]).slice().sort((a, b) => a.from.localeCompare(b.from)); }
function pricesAt(d){ const rows = priceRows(); let p = rows[0]; for (const r of rows) if (r.from <= (d || todayISO())) p = r; const o = {}; for (const k of PRICE_KEYS) o[k] = +p[k] || 0; return o; }
function applyFixed(){ if (!S || !S.cfg) return; Object.assign(S.cfg, JSON.parse(JSON.stringify(FIXED_RULES)));
  if (!Array.isArray(S.cfg.priceHist) || !S.cfg.priceHist.length) S.cfg.priceHist = [Object.assign({ from: '2000-01-01', note: 'Giá ban đầu' }, S.cfg.prices)];
  S.cfg.prices = Object.assign({}, S.cfg.prices, pricesAt(todayISO())); }
{ const f0 = C.fee; C.fee = (res, cfg, regDate) => f0(res, Object.assign({}, cfg, { prices: pricesAt(regDate || todayISO()) }), regDate); }
{ const o = adoptState; adoptState = function(){ const r = o.apply(this, arguments); applyFixed(); if (!UNDO.busy) undoReset(); return r; }; }
applyFixed();

function renderRules(){
  const box = $('#rulesBox'); if (!box) return;
  const rows = priceRows(), cur = pricesAt(todayISO()), today = todayISO();
  box.innerHTML = `<h3 style="margin-top:0">Bảng giá thi lại mô tô A1 — theo ngày hiệu lực</h3>
    <p class="small muted" style="margin:0 0 6px">Giá áp dụng theo <b>ngày đăng ký</b>. Đổi giá: thêm một dòng “từ ngày …”, các đăng ký trước ngày đó giữ nguyên giá cũ.</p>
    <div class="tw"><table><tr><th>Từ ngày</th>${PRICE_KEYS.map(k => `<th class="num">${PRICE_L[k]}</th>`).join('')}<th>Ghi chú</th><th></th></tr>
    ${rows.map((r, i) => { const on = r.from <= today && (!rows[i + 1] || rows[i + 1].from > today);
      return `<tr${on ? ' style="background:var(--ok-bg,#e9f7ef)"' : ''}><td class="mono">${r.from === '2000-01-01' ? 'Ban đầu' : fd(r.from)}${on ? ' <span class="pill p-paid">đang áp dụng</span>' : r.from > today ? ' <span class="pill p-part">sắp áp dụng</span>' : ''}</td>${PRICE_KEYS.map(k => `<td class="num mono">${money(r[k])}</td>`).join('')}<td class="small">${esc(r.note || '')}${r.by ? ` <span class="muted">· ${esc(r.by)}</span>` : ''}</td><td>${i === rows.length - 1 && i > 0 ? `<button class="b s" onclick="delPriceRow()">Xoá</button>` : ''}</td></tr>`; }).join('')}</table></div>
    <div class="row" style="margin-top:8px"><button class="b p" onclick="addPriceRow()">Thêm mức giá mới…</button></div>
    <h3>🔒 Quy tắc cố định (theo quy định — không chỉnh trong tool)</h3>
    <div class="dc-warn">${[
      ['Mốc 25/07/2026', 'Thi rớt gần nhất trong ngày 25/07/2026 hoặc trước đó → thu thêm phí cấp GPLX ' + money(cur.GPLX) + '. Sau 25/07/2026 → hình thức mới, chỉ thu phần rớt.'],
      ['Đợt ngoại lệ 02/07/2026', 'Thi lại từ đợt 02/07/2026 luôn cộng phí GPLX (đợt này chưa đóng 115k).'],
      ['Thi tuần tự (đợt sau 25/07/2026)', 'Trượt / vắng LT thì chưa được thi Hình → chỉ thu lại LT, lệ phí Hình đã nộp được giữ.'],
      ['Căn cứ & người vắng', 'So mốc theo ngày thi rớt gần nhất. Vắng phần nào nộp lại lệ phí phần đó.'],
      ['Bảo lưu tiền', 'Chỉ bảo lưu Hình 70k khi vắng cả 2 phần hoặc trượt LT (đợt sau mốc); GPLX 115k giữ tới khi đạt. LT 60k và phí duyệt 50k không hoàn.'],
      ['Bảo lưu kết quả', '12 tháng kể từ ngày Đạt từng phần; dòng “X” không gia hạn.'],
      ['DS thu phí: L+H cũ / sau', 'L+H cũ = thi trước 01/07/2026 và 2 kỳ 02/07/2026, 25/07/2026. Còn lại là L+H sau.'],
      ['“' + FEE_RIENG + '”', 'Người có chữ “' + FEE_RIENG + '” ở cột SĐT / người nhận tự thanh toán riêng, không thu ở tool → tách sheet riêng trong DS thu phí, không tính vào danh sách nợ cuối ngày.']
    ].map(([t, d]) => `<div class="dc-w info"><b>🔒 ${esc(t)}</b><div class="small">${esc(d)}</div></div>`).join('')}</div>
    <h3>Chỉnh được</h3>
    <div class="row"><label class="f">Ngày sát hạch dự kiến (khi chưa có đợt)<input type="date" id="rExam" value="${S.cfg.examDate || ''}"></label><label class="f">Báo “sắp hết hạn bảo lưu” trước (ngày)<input id="rSoon" class="mono" inputmode="numeric" style="width:90px" value="${S.cfg.soonDays || 30}"></label><button class="b" onclick="saveRuleMisc()">Lưu</button></div>`;
}
window.saveRuleMisc = () => { S.cfg.examDate = $('#rExam').value || S.cfg.examDate; S.cfg.soonDays = Math.max(1, toNum($('#rSoon').value) || 30); logA('Đổi cài đặt', '', '', `ngày SH dự kiến ${fd(S.cfg.examDate)}, sắp hết hạn ${S.cfg.soonDays} ngày`); save(); rebuild(); toast('Đã lưu'); };
/* Ai bị ảnh hưởng nếu thêm dòng giá mới (đăng ký chưa thi, ngày đăng ký từ ngày hiệu lực) */
function priceImpact(row){
  const keep = S.cfg.priceHist; S.cfg.priceHist = priceRows().filter(r => r.from !== row.from).concat([row]);
  const out = [];
  try { for (const r of S.regs) { if (r.kind !== 'lai' || r.cancelled || r.hold || examOutcome(r).k !== 'wait' || (r.regDate || '') < row.from) continue;
    const ev = evalFor(r.cccd, r.examDate); if (!ev || ev.status === 'DAT') continue;
    const f = C.fee(ev, S.cfg, r.regDate), old = Object.values(r.items).reduce((a, b) => a + b, 0), extra = Object.values(r.extra || {}).reduce((a, b) => a + b, 0), nw = f.total + extra;
    if (nw !== old) out.push({ r, old, nw }); } } finally { S.cfg.priceHist = keep; }
  return out;
}
window.addPriceRow = () => requireAdmin('Thêm mức giá mới', () => {
  const cur = pricesAt(todayISO());
  dialog(`<h2>Thêm mức giá mới</h2><div class="row"><label class="f">Áp dụng cho đăng ký từ ngày<input type="date" id="prFrom" value="${todayISO()}"></label></div>
    <div class="row" style="margin-top:8px">${PRICE_KEYS.map(k => `<label class="f">${PRICE_L[k]}<input id="pr_${k}" class="mono" inputmode="numeric" value="${cur[k]}" style="width:120px"></label>`).join('')}</div>
    <label class="f" style="margin-top:8px">Căn cứ / ghi chú (số văn bản…)<input id="prNote"></label>
    <div id="prImp" style="margin-top:10px"></div>`, () => {
    const row = readRow(); if (!row) return;
    if (priceRows().some(r => r.from === row.from)) return blockMsg('Trùng ngày', '<p>Đã có mức giá bắt đầu đúng ngày này. Xoá dòng cũ hoặc chọn ngày khác.</p>');
    S.cfg.priceHist = priceRows().concat([row]); applyFixed();
    const imp = priceImpact(row);
    logA('Thêm mức giá mới', '', '', `từ ${fd(row.from)}: ${PRICE_KEYS.map(k => k + ' ' + money(row[k])).join(', ')}${row.note ? ' · ' + row.note : ''}`); save(); rebuild(); renderRules();
    if (imp.length) blockMsg('Đã lưu mức giá mới', `<p>${imp.length} đăng ký chưa thi (đăng ký từ ${fd(row.from)}) đang giữ số tiền theo giá cũ. Muốn áp giá mới cho họ, bấm <b>Tính lại lệ phí tất cả</b> ở tab Đăng ký thi lại (có xem trước từng người).</p>`); else toast('Đã lưu mức giá mới');
  }, 'Lưu mức giá');
  const readRow = () => { const from = $('#prFrom').value; if (!from) { toast('Chưa chọn ngày'); return null; } const r = { from, note: C.norm($('#prNote').value), at: nowISO(), by: curUser() || '' }; for (const k of PRICE_KEYS) r[k] = toNum($('#pr_' + k).value); return r; };
  const draw = () => { const row = readRow(); if (!row) return; const imp = priceImpact(row), diff = imp.reduce((a, x) => a + x.nw - x.old, 0);
    $('#prImp').innerHTML = `<div class="alert ${imp.length ? 'warn' : 'ok'} small"><b>Xem trước ảnh hưởng:</b> ${imp.length ? `${imp.length} đăng ký chưa thi (ĐK từ ${fd(row.from)}) sẽ có lệ phí khác, tổng chênh <b>${diff > 0 ? '+' : ''}${money(diff)} đ</b>. Số tiền của họ <b>không tự đổi</b>; muốn áp dụng thì dùng “Tính lại lệ phí tất cả”.` : 'không có đăng ký đang chờ nào bị đổi lệ phí.'}${row.from < todayISO() ? '<br>⚠ Ngày hiệu lực ở quá khứ: đăng ký mới ghi lùi ngày sẽ dùng giá này.' : ''}</div>
      ${imp.length ? `<div class="tw" style="max-height:30vh"><table><tr><th>Họ tên</th><th>Đợt</th><th>ĐK</th><th class="num">Đang thu</th><th class="num">Giá mới</th></tr>${imp.slice(0, 40).map(x => `<tr><td>${esc(x.r.name)}</td><td class="mono">${fd(x.r.examDate)}</td><td class="mono">${fd(x.r.regDate)}</td><td class="num">${money(x.old)}</td><td class="num"><b>${money(x.nw)}</b></td></tr>`).join('')}</table></div>` : ''}`; };
  document.querySelectorAll('#prFrom,' + PRICE_KEYS.map(k => '#pr_' + k).join(',')).forEach(e => e.addEventListener('input', draw)); draw();
});
window.delPriceRow = () => { const rows = priceRows(), last = rows[rows.length - 1]; if (rows.length < 2) return;
  guardDelete('Xoá mức giá từ ' + fd(last.from), () => { S.cfg.priceHist = rows.slice(0, -1); applyFixed(); logA('Xoá mức giá', '', '', 'từ ' + fd(last.from)); save(); rebuild(); renderRules(); toast('Đã xoá mức giá'); }, 'Đăng ký đã tạo theo mức giá này giữ nguyên số tiền; chỉ đăng ký mới bị ảnh hưởng.'); };

/* ---------------- 3. CHỐNG THU TRÙNG GIỮA CÁC MÁY ---------------- */
const DUP_MIN = 10;
const recentPays = (cccd, min = DUP_MIN) => S.pays.filter(p => p.cccd === cccd && p.amount > 0 && p.method !== 'BL' && p.createdAt && Date.now() - Date.parse(p.createdAt) < min * 60e3);
{ const o = addPay; addPay = function(p){
  if (p && p.amount > 0 && p.method !== 'BL' && !p.__force) { const dup = recentPays(p.cccd).find(x => Math.round(x.amount) === Math.round(+p.amount) && (x.regId === p.regId || !p.regId));
    if (dup && !window.confirm(`CẢNH BÁO THU TRÙNG\n\nNgười này vừa được thu ${money(dup.amount)} đ lúc ${new Date(dup.createdAt).toLocaleTimeString('vi-VN')} (${dup.no || ''}, người thu ${dup.by || '?'}${dup.machine && dup.machine !== MACHINE ? ', MÁY KHÁC' : ''}).\n\nVẫn ghi thêm khoản ${money(p.amount)} đ nữa?`)) { logA('Chặn thu trùng', p.cccd, '', `${money(p.amount)} — trùng ${dup.no || ''}`); throw new Error('Đã huỷ ghi thu trùng'); } }
  delete p.__force; return o.apply(this, arguments); }; }
window.addEventListener('unhandledrejection', e => { if (e.reason && /thu trùng/.test(e.reason.message || '')) { e.preventDefault(); toast('Đã huỷ, không ghi thu trùng'); } });
window.addEventListener('error', e => { if (/thu trùng/.test(e.message || '')) { e.preventDefault(); toast('Đã huỷ, không ghi thu trùng'); } });
{ const o = window.payDlg; window.payDlg = async id => {
  if (FS.ready() && !FS.writing) { try { await FS.poll(); } catch(e){} }   /* lấy khoản thu mới nhất từ máy khác trước khi thu */
  o(id); const r = S.regs.find(x => x.id === id); if (!r) return;
  const rec = recentPays(r.cccd); if (rec.length && $('#dlg').open) $('#dlgForm h2').insertAdjacentHTML('afterend', `<div class="alert bad small">⚠ Người này vừa được thu: ${rec.map(p => `<b>${money(p.amount)} đ</b> lúc ${new Date(p.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} (${esc(p.no || '')}, ${esc(p.by || '?')}${p.machine && p.machine !== MACHINE ? ', <b>máy khác</b>' : ''})`).join('; ')}. Kiểm tra kỹ trước khi thu thêm.</div>`); }; }

/* ---------------- 4. KIỂM TRA FILE KẾT QUẢ SAU KHI NẠP (giữ hoặc huỷ) ---------------- */
{ const o = readFiles; readFiles = async function(files){
  const before = { attempts: H.attempts.slice(), issues: H.issues.slice(), files: H.files.slice(), addrBook: Object.assign({}, H.addrBook), fees: Object.assign({}, H.fees), at: H.at }, sBefore = JSON.stringify(S);
  const oldBy = new Map(); for (const a of H.attempts) { const m = oldBy.get(a.date) || { n: 0 }; m.n++; oldBy.set(a.date, m); }
  const iss0 = H.issues.length; await o.call(this, files);
  const newAt = H.attempts.filter(a => !before.attempts.includes(a)), dates = [...new Set(newAt.map(a => a.date))].sort();
  if (!dates.length) return;
  const nameOf = new Map(); for (const a of before.attempts) nameOf.set(a.cccd, a.name);
  const warn = [], rows = dates.map(d => { const L = newAt.filter(a => a.date === d), c = k => L.filter(a => (a.kq || (a.lt === 'V' && a.h === 'V' ? 'V' : '')) === k).length, old = oldBy.get(d), oto = L.filter(a => isOtoCls(a.cls)).length;
    const badName = L.filter(a => nameOf.has(a.cccd) && fold(nameOf.get(a.cccd)) !== fold(a.name)).length, noKq = L.filter(a => !a.kq && !(a.lt === 'V' && a.h === 'V')).length;
    if (old && Math.abs(L.length - old.n) > Math.max(3, old.n * 0.1)) warn.push(`Kỳ ${fd(d)}: lần trước có ${old.n} thí sinh, lần này ${L.length} — chênh nhiều, kiểm tra có nạp nhầm file / thiếu sheet không.`);
    if (d > todayISO()) warn.push(`Kỳ ${fd(d)} ở tương lai — kiểm tra ô “Ngày SH” trong file.`);
    if (noKq > L.length * 0.2) warn.push(`Kỳ ${fd(d)}: ${noKq}/${L.length} dòng không có cột Kết quả — có thể file đổi mẫu, tool đọc sai cột.`);
    if (badName) warn.push(`Kỳ ${fd(d)}: ${badName} người cùng CCCD nhưng khác tên so với dữ liệu cũ.`);
    return `<tr><td class="mono"><b>${fd(d)}</b></td><td class="num">${L.length}</td><td class="num r-D">${c('D')}</td><td class="num r-T">${c('T')}</td><td class="num">${c('V')}</td><td class="num">${noKq || ''}</td><td class="num">${oto || ''}</td><td class="small">${old ? `thay bản cũ (${old.n})` : 'kỳ mới'}</td></tr>`; });
  const iss = H.issues.length - iss0; if (iss) warn.push(`${iss} dòng có lỗi (CCCD sai độ dài, kết quả lạ…) — xem tab Dữ liệu → Lỗi dữ liệu.`);
  dialog(`<h2>Kiểm tra dữ liệu vừa nạp</h2><div class="tw"><table><tr><th>Kỳ</th><th class="num">Thí sinh</th><th class="num">Đạt</th><th class="num">Trượt</th><th class="num">Vắng</th><th class="num">Không KQ</th><th class="num">Ô tô</th><th></th></tr>${rows.join('')}</table></div>
    ${warn.length ? `<div class="dc-warn">${warn.map(w => `<div class="dc-w warn small">⚠ ${esc(w)}</div>`).join('')}</div>` : '<div class="alert ok small" style="margin-top:8px">Không thấy gì bất thường.</div>'}
    <p class="small muted">Đối chiếu số thí sinh / Đạt / Trượt với biên bản của Hội đồng. Sai thì bấm “Huỷ lần nạp này” để trả lại dữ liệu như trước.</p>`, () => toast('Đã giữ dữ liệu vừa nạp'), 'Giữ dữ liệu');
  const cancel = $('#dlgOk').previousElementSibling; cancel.textContent = 'Huỷ lần nạp này';
  cancel.onclick = async ev => { ev.preventDefault(); $('#dlg').close();
    Object.assign(H, before); UNDO.busy = true; adoptState(JSON.parse(sBefore)); UNDO.busy = false; rebuild();
    await IDB.put('hist', { attempts: H.attempts, issues: H.issues, files: H.files, addrBook: H.addrBook, fees: H.fees, at: H.at });
    logA('Huỷ lần nạp file kết quả', '', '', files.map(f => f.name).join(', ')); save(); await FS.writeHist(); renderAll(); $('#loadMsg').innerHTML = '<div class="alert">Đã huỷ lần nạp vừa rồi, dữ liệu như trước.</div>'; toast('Đã huỷ lần nạp'); };
}; }

/* ---------------- 6. LƯU TRỮ THEO NĂM ---------------- */
/* Chuyển đăng ký đã xong xuôi (đã thi, đủ tiền, không còn bảo lưu) của năm cũ ra file luu_tru/luu_tru_NĂM.json.
   Chỉ chuyển trọn gói: đăng ký + khoản thu + biên bản chốt quỹ + phiếu bảo lưu liên quan — không để lại tham chiếu treo. */
function archPlan(year){
  const lim = new Date(Date.now() - 365 * DAY).toISOString().slice(0, 10), why = new Map();
  let regs = S.regs.filter(r => (r.examDate || '').slice(0, 4) === year);
  regs = regs.filter(r => { const o = examOutcome(r).k, t = regTotals(r);
    const no = r.examDate >= lim ? 'đợt chưa đủ 12 tháng' : (o === 'wait' || o === 'hold') && !r.cancelled ? 'chưa có kết quả' : r.hold && holdState(r) === 'wait' ? 'đang hoãn' : !r.cancelled && t.left > 0 ? 'còn nợ' : (S.credits || []).some(c => c.fromReg === r.id && c.status === 'open') ? 'còn tiền bảo lưu' : '';
    if (no) why.set(no, (why.get(no) || 0) + 1); return !no; });
  let set = new Set(regs.map(r => r.id)), pays, closings, credits;
  for (let k = 0; k < 10; k++) {
    pays = S.pays.filter(p => set.has(p.regId)); const pIds = new Set(pays.map(p => p.id));
    closings = (S.closings || []).filter(c => c.payIds.some(id => pIds.has(id)));
    credits = (S.credits || []).filter(c => set.has(c.fromReg) || c.uses.some(u => set.has(u.regId)) || pays.some(p => p.creditId === c.id));
    const bad = new Set();
    for (const c of closings) if (!c.payIds.every(id => pIds.has(id))) c.payIds.forEach(id => { const p = pays.find(x => x.id === id); if (p) bad.add(p.regId); });
    for (const c of credits) if (c.status === 'open' || !(set.has(c.fromReg) || !S.regs.some(r => r.id === c.fromReg)) || !c.uses.every(u => set.has(u.regId))) { if (set.has(c.fromReg)) bad.add(c.fromReg); c.uses.forEach(u => bad.add(u.regId)); pays.filter(p => p.creditId === c.id).forEach(p => bad.add(p.regId)); }
    const before = set.size; bad.forEach(id => set.delete(id)); if (bad.size) why.set('dính chốt quỹ / bảo lưu với đăng ký khác', (why.get('dính chốt quỹ / bảo lưu với đăng ký khác') || 0) + (before - set.size));
    if (set.size === before) break;
  }
  regs = S.regs.filter(r => set.has(r.id)); pays = S.pays.filter(p => set.has(p.regId)); const pIds = new Set(pays.map(p => p.id));
  closings = (S.closings || []).filter(c => c.payIds.length && c.payIds.every(id => pIds.has(id)));
  credits = (S.credits || []).filter(c => set.has(c.fromReg) && c.status !== 'open' && c.uses.every(u => set.has(u.regId)));
  return { year, regs, pays, closings, credits, why: [...why] };
}
async function archRead(year){
  let o = null; if (FS.ready()) { try { const d = await FS.dir.getDirectoryHandle('luu_tru'); const t = await FS.readText(d, `luu_tru_${year}.json`); if (t) o = JSON.parse(t); } catch(e){} }
  if (!o) o = await IDB.get('arch:' + year);
  return o || { kind: 'luu_tru', year, regs: [], pays: [], closings: [], credits: [] };
}
async function archWrite(year, o){
  await IDB.put('arch:' + year, o);
  if (!FS.ready()) throw new Error('chưa liên kết thư mục dữ liệu');
  const d = await FS.sub('luu_tru'), txt = JSON.stringify(o); await FS.writeText(d, `luu_tru_${year}.json`, txt);
  const back = await FS.readText(d, `luu_tru_${year}.json`); if (back !== txt) throw new Error('đọc lại file lưu trữ không khớp');
  if (CLOUD.ready()) { try { const cd = await FS.subOf(CLOUD.dir, 'luu_tru'); await FS.writeText(cd, `luu_tru_${year}.json`, txt); } catch(e){} }
}
window.archDlg = () => {
  const years = [...new Set(S.regs.map(r => (r.examDate || '').slice(0, 4)).filter(y => y && y < todayISO().slice(0, 4)))].sort();
  const plans = years.map(archPlan), idx = S.archIdx || {};
  dialog(`<h2>Lưu trữ theo năm</h2><p class="small">Đăng ký đã thi, đủ tiền, không còn bảo lưu, đợt cũ hơn 12 tháng → chuyển sang file <span class="mono">luu_tru\\luu_tru_NĂM.json</span> (kèm khoản thu, chốt quỹ, phiếu bảo lưu liên quan). Tool nhẹ hơn; tra CCCD ở Quầy vẫn thấy, khôi phục lại được.</p>
    <div class="tw"><table><tr><th>Năm</th><th class="num">Chuyển được</th><th>Giữ lại vì</th><th></th></tr>${plans.map(p => `<tr><td class="mono"><b>${p.year}</b></td><td class="num">${p.regs.length} ĐK · ${p.pays.length} khoản thu</td><td class="small">${p.why.map(([k, n]) => `${n} ${esc(k)}`).join('; ') || '—'}</td><td>${p.regs.length ? `<button type="button" class="b s p" onclick="dcDo(()=>archGo('${p.year}'))">Lưu trữ</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Chưa có năm nào đủ điều kiện (cần đợt cũ hơn 12 tháng).</td></tr>'}</table></div>
    ${Object.keys(idx).length ? `<h3>Đã lưu trữ</h3><div class="tw"><table><tr><th>Năm</th><th class="num">Đăng ký</th><th class="num">Tiền</th><th>Lúc</th><th></th></tr>${Object.entries(idx).sort().map(([y, x]) => `<tr><td class="mono"><b>${y}</b></td><td class="num">${x.regs}</td><td class="num">${money(x.sum)}</td><td class="small">${new Date(x.at).toLocaleString('vi-VN')} · ${esc(x.by || '')}</td><td><button type="button" class="b s" onclick="dcDo(()=>archView('${y}'))">Xem</button><button type="button" class="b s" onclick="dcDo(()=>archRestore('${y}'))">Khôi phục</button></td></tr>`).join('')}</table></div>` : ''}`, () => {}, 'Đóng');
  const ok = $('#dlgOk'); if (ok) ok.previousElementSibling.remove();
};
window.archGo = year => requireAdmin('Lưu trữ năm ' + year, async () => {
  const p = archPlan(year); if (!p.regs.length) return toast('Không có gì để lưu trữ');
  try {
    const o = await archRead(year), have = new Set(o.regs.map(r => r.id));
    const add = (k, L) => { const ids = new Set(o[k].map(x => x.id)); for (const x of L) if (!ids.has(x.id)) o[k].push(JSON.parse(JSON.stringify(x))); };
    add('regs', p.regs); add('pays', p.pays); add('closings', p.closings); add('credits', p.credits); o.at = nowISO(); o.by = curUser() || ''; o.machine = machineName(); delete o.restoredAt;
    await archWrite(year, o);
    const rs = new Set(p.regs.map(x => x.id)), ps = new Set(p.pays.map(x => x.id)), cs = new Set(p.closings.map(x => x.id)), crs = new Set(p.credits.map(x => x.id));
    S.regs = S.regs.filter(r => !rs.has(r.id)); S.pays = S.pays.filter(x => !ps.has(x.id)); S.closings = (S.closings || []).filter(x => !cs.has(x.id)); S.credits = (S.credits || []).filter(x => !crs.has(x.id));
    S.archIdx = S.archIdx || {}; const ids = {}; for (const r of o.regs) ids[r.cccd] = (ids[r.cccd] || 0) + 1;
    S.archIdx[year] = { regs: o.regs.length, pays: o.pays.length, sum: o.pays.reduce((a, x) => a + x.amount, 0), at: o.at, by: o.by, ids };
    logA('Lưu trữ năm ' + year, '', '', `${p.regs.length} đăng ký, ${p.pays.length} khoản thu → luu_tru_${year}.json`); save(); renderAll();
    blockMsg('Đã lưu trữ năm ' + year, `<p>Đã chuyển ${p.regs.length} đăng ký, ${p.pays.length} khoản thu sang <span class="mono">luu_tru\\luu_tru_${year}.json</span> (đã đọc lại kiểm tra).</p>`);
  } catch(e){ blockMsg('Chưa lưu trữ được', `<p>${esc(e.message)}</p><p class="small">Dữ liệu chưa bị đụng tới.</p>`); }
});
window.archView = async year => { const o = await archRead(year);
  dialog(`<h2>Lưu trữ năm ${year}</h2><div class="tw" style="max-height:60vh"><table><tr><th>Họ tên</th><th>CCCD</th><th>Nội dung</th><th>Đợt</th><th class="num">Phải thu</th><th class="num">Đã thu</th><th>KQ</th></tr>${o.regs.slice().sort((a, b) => (a.examDate || '').localeCompare(b.examDate || '') || C.viNameCmp(a.name, b.name)).map(r => { const paid = o.pays.filter(p => p.regId === r.id).reduce((a, p) => a + p.amount, 0), due = Object.values(r.items).reduce((a, b) => a + b, 0) - (r.adjust || 0); return `<tr><td>${esc(r.name)}</td><td class="mono">${esc(mask(r.cccd))}</td><td>${esc(r.kind === 'moi' ? 'Nạp mới' : partsLbl(r))}</td><td class="mono">${fd(r.examDate)}</td><td class="num">${money(due)}</td><td class="num">${money(paid)}</td><td>${r.cancelled ? 'Huỷ' : esc(examOutcome(r).l)}</td></tr>`; }).join('')}</table></div>`, () => {}, 'Đóng');
  const ok = $('#dlgOk'); if (ok) ok.previousElementSibling.remove(); $('#dlg').classList.add('wide'); $('#dlg').addEventListener('close', () => $('#dlg').classList.remove('wide'), { once: true }); };
window.archRestore = year => requireAdmin('Khôi phục lưu trữ năm ' + year, async () => {
  const o = await archRead(year); if (!o.regs.length) return toast('File lưu trữ trống');
  const back = (k, L) => { S[k] = S[k] || []; const ids = new Set(S[k].map(x => x.id)); for (const x of L) if (!ids.has(x.id)) S[k].push(x); };
  back('regs', o.regs); back('pays', o.pays); back('closings', o.closings); back('credits', o.credits);
  if (S.archIdx) delete S.archIdx[year]; logA('Khôi phục lưu trữ năm ' + year, '', '', `${o.regs.length} đăng ký`); save(); await FS.writeState();
  if (!FS.err) { try { await archWrite(year, { kind: 'luu_tru', year, regs: [], pays: [], closings: [], credits: [], restoredAt: nowISO() }); } catch(e){} }
  renderAll(); toast(`Đã khôi phục ${o.regs.length} đăng ký năm ${year}`);
});
const archOf = id => Object.entries(S.archIdx || {}).filter(([, x]) => x.ids && x.ids[id]).map(([y, x]) => ({ year: y, n: x.ids[id] }));
{ const sec = $('#t-mem'); if (sec) sec.insertAdjacentHTML('beforeend', '<div class="panel"><h2>Lưu trữ theo năm</h2><p class="small muted">Chuyển đăng ký đã xong xuôi của năm cũ (đợt cũ hơn 12 tháng) ra file riêng cho tool nhẹ. Tra cứu vẫn thấy, khôi phục được.</p><button class="b" onclick="archDlg()">Lưu trữ theo năm…</button></div>'); }

/* ---------------- HOÀN TÁC (Ctrl+Z, 20 bước) ---------------- */
/* Mỗi lần lưu giữ lại bản trước đó. Khi vừa gộp dữ liệu từ máy khác thì xoá các bước cũ (hoàn tác lúc đó sẽ xoá nhầm thay đổi của máy kia) */
{ const o = save; save = function(){
  if (!UNDO.busy) { try { const now = JSON.stringify(S);
    if (UNDO.last && now !== UNDO.last) { const lg = (S.log || []).filter(l => Date.parse(l.at) >= UNDO.lastAt - 1000).pop();
      UNDO.stack.push({ json: UNDO.last, label: lg ? lg.action + (lg.name ? ' · ' + lg.name : '') + (lg.detail ? ' · ' + String(lg.detail).slice(0, 80) : '') : 'Thay đổi dữ liệu', at: Date.now() });
      if (UNDO.stack.length > UNDO.max) UNDO.stack.shift(); }
    UNDO.last = now; UNDO.lastAt = Date.now(); } catch(e){} }
  return o.apply(this, arguments); }; }
window.undoLast = () => {
  const u = UNDO.stack[UNDO.stack.length - 1]; if (!u) return toast('Không còn thao tác nào để hoàn tác');
  dialog(`<h2>Hoàn tác?</h2><p>Trả dữ liệu về <b>trước</b> thao tác:</p><div class="alert small"><b>${esc(u.label)}</b><br>lúc ${new Date(u.at).toLocaleTimeString('vi-VN')}</div><p class="small muted">Còn ${UNDO.stack.length - 1} bước nữa có thể hoàn tác. Thay đổi của máy khác không bị ảnh hưởng.</p>`, () => {
    UNDO.stack.pop(); UNDO.busy = true; try { adoptState(JSON.parse(u.json)); UNDO.last = u.json; logA('Hoàn tác', '', '', u.label); save(); UNDO.last = JSON.stringify(S); UNDO.lastAt = Date.now(); } finally { UNDO.busy = false; }
    rebuild(); if (curId) showPerson(curId); toast('Đã hoàn tác: ' + u.label);
  }, 'Hoàn tác');
};

/* ---------------- TÌM NHANH Ctrl+K ---------------- */
const PAL_ACT = [['Lưu ngay', () => FS.writeState()], ['Kiểm tra cuối ngày', () => eodDlg()], ['Hoàn tác thao tác vừa rồi (Ctrl+Z)', () => undoLast()], ['Dữ liệu & an toàn', () => dataCenter()], ['Tải gói cứu hộ', () => rescueDownload()], ['Bảng quy tắc / bảng giá', () => { switchTab('data'); setTimeout(() => $('#rulesBox').scrollIntoView({ block: 'start' }), 60); }], ['Đăng ký thi lại ô tô', () => otoRegDlg()], ['Lưu trữ theo năm', () => archDlg()], ['Di chuyển dữ liệu sang ổ khác', () => moveData()]];
function palOpen(){
  let ov = $('#palOv'); if (!ov) { ov = document.createElement('div'); ov.id = 'palOv'; ov.innerHTML = '<div class="pal"><input id="palQ" placeholder="Gõ tên, CCCD, SĐT, tên mục hoặc việc cần làm…" autocomplete="off"><div id="palL"></div><div class="small muted" style="padding:6px 10px">↑↓ chọn · Enter mở · Esc đóng</div></div>'; document.body.appendChild(ov);
    ov.addEventListener('mousedown', e => { if (e.target === ov) palClose(); });
    $('#palQ').addEventListener('input', palDraw);
    $('#palQ').addEventListener('keydown', e => { const L = [...document.querySelectorAll('#palL .pi')], i = L.findIndex(x => x.classList.contains('on'));
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const j = Math.max(0, Math.min(L.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))); L.forEach((x, k) => x.classList.toggle('on', k === j)); if (L[j]) L[j].scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter') { e.preventDefault(); const x = L[i >= 0 ? i : 0]; if (x) x.click(); } else if (e.key === 'Escape') palClose(); });
    $('#palL').addEventListener('click', e => { const x = e.target.closest('.pi'); if (!x) return; const it = PAL_ITEMS[+x.dataset.i]; palClose(); if (it) it.go(); }); }
  ov.hidden = false; $('#palQ').value = ''; palDraw(); setTimeout(() => $('#palQ').focus(), 10);
}
const palClose = () => { const ov = $('#palOv'); if (ov) ov.hidden = true; };
let PAL_ITEMS = [];
function palDraw(){
  const q = fold($('#palQ').value.trim()), dg = $('#palQ').value.replace(/\D/g, ''), out = [];
  const tabs = [...document.querySelectorAll('#nav button[data-t]')].map(b => ({ t: 'Mục', l: [...b.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(), go: () => switchTab(b.dataset.t) }));
  for (const x of tabs) if (!q || fold(x.l).includes(q)) out.push(x);
  for (const [l, go] of PAL_ACT) if (!q || fold(l).includes(q)) out.push({ t: 'Việc', l, go });
  const letters = /[a-zđ]/.test(q), byName = letters && q.length >= 2, byNum = !letters && dg.length >= 4;
  if (byName || byNum) { const seen = new Set(), add = (id, name, sub) => { if (seen.has(id) || out.length > 60) return; seen.add(id); out.push({ t: 'Học viên', l: name, sub, go: () => { switchTab('quay'); $('#q').value = id; showPerson(id); } }); };
    for (const r of S.regs) if ((byNum && (r.cccd.includes(dg) || String(r.phone || '').replace(/\D/g, '').includes(dg))) || (byName && (fold(r.name).includes(q) || fold(r.phone || '').includes(q)))) add(r.cccd, r.name, `${mask(r.cccd)} · ${r.kind === 'moi' ? 'nạp mới' : partsLbl(r)} · đợt ${fd(r.examDate)}${r.phone ? ' · ' + r.phone : ''}`);
    for (const m of [H.people, H.oto || new Map()]) for (const p of m.values()) { if (out.length > 60) break; if ((byNum && p.id.includes(dg)) || (byName && q.length >= 3 && fold(p.name).includes(q))) add(p.id, p.name, `${mask(p.id)} · ${typeof p.dob === 'string' && p.dob.includes('-') ? fd(p.dob) : p.dob || ''} · thi lần cuối ${fd(p.attempts[p.attempts.length - 1].date)}`); } }
  PAL_ITEMS = out.slice(0, 40);
  $('#palL').innerHTML = PAL_ITEMS.map((x, i) => `<div class="pi${i === 0 ? ' on' : ''}" data-i="${i}"><span class="pill p-cxl">${x.t}</span> <b>${esc(x.l)}</b>${x.sub ? ` <span class="small muted">${esc(x.sub)}</span>` : ''}</div>`).join('') || '<div class="muted" style="padding:10px">Không thấy gì.</div>';
}
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'k') { e.preventDefault(); palOpen(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey) { const t = e.target; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return; if ($('#dlg').open || ($('#palOv') && !$('#palOv').hidden)) return; e.preventDefault(); undoLast(); }
});

/* ---------------- DÒNG THỜI GIAN HỌC VIÊN + "ĐÃ TRƯỢT Ở ĐỢT ĐÃ ĐĂNG KÝ" ---------------- */
/* Đăng ký thi lại trước đó (đã qua ngày thi) mà kết quả là Trượt / Vắng / Không có tên */
function prevFailOf(id, beforeExam, kind = 'lai', rank){
  const L = S.regs.filter(r => r.cccd === id && r.kind === kind && (!rank || r.rank === rank) && !r.cancelled && r.examDate && r.examDate < (beforeExam || '9999') && r.examDate <= todayISO()).sort((a, b) => a.examDate.localeCompare(b.examDate));
  const r = L.pop(); if (!r) return null; const o = examOutcome(r); if (!['T', 'V', 'none'].includes(o.k)) return null;
  const p = (kind === 'oto' ? H.oto : H.people) || new Map(), a = p.get(id) && p.get(id).attempts.find(x => x.date === r.examDate);
  return { r, o, a: a || r.manualKq || null };
}
const pfText = pf => { const a = pf.a, part = a ? [['LT', a.lt], ['Hình', a.h]].concat(pf.r.kind === 'oto' ? [['ĐT', a.dt]] : []).filter(x => x[1]).map(([k, v]) => `${k} ${C.RLABEL[v] || v}`).join(', ') : '';
  return pf.o.k === 'none' ? `không có tên trong kết quả đợt ${fd(pf.r.examDate)} đã đăng ký` : `đã đăng ký thi lại đợt ${fd(pf.r.examDate)} và đã ${pf.o.k === 'V' ? 'VẮNG' : 'THI TRƯỢT'} ở đợt đó${part ? ' (' + part + ')' : ''}`; };
function prevFailTag(r){ const pf = prevFailOf(r.cccd, r.examDate, r.kind, r.kind === 'oto' ? r.rank : undefined); return pf ? ` <span class="pill p-due" title="${esc('Học viên ' + pfText(pf))}">${pf.o.k === 'V' ? 'Vắng' : pf.o.k === 'none' ? 'Không có tên' : 'Trượt'} đợt ${fd(pf.r.examDate).slice(0, 5)}</span>` : ''; }
{ const o = window.openRetake; window.openRetake = id => { o(id); const pf = prevFailOf(id); if (pf && $('#dlg').open && /^Đăng ký thi lại/.test($('#dlgForm h2').textContent)) $('#dlgForm h2').insertAdjacentHTML('afterend', `<div class="alert bad"><b>Lưu ý:</b> học viên ${esc(pfText(pf))}. Đăng ký này là lần thi lại tiếp theo.</div>`); }; }
{ const o = makeRetake; makeRetake = function(id){ const r = o.apply(this, arguments); if (r) { const pf = prevFailOf(id, r.examDate); if (pf) r.prevFail = { examDate: pf.r.examDate, k: pf.o.k, regId: pf.r.id }; } return r; }; }
function personTimeline(id){
  const ev = [];
  for (const m of [H.people, H.oto || new Map()]) { const p = m.get(id); if (p) for (const a of p.attempts) ev.push({ at: a.date + 'T12:00', t: 'Sát hạch' + (a.cls && isOtoCls(a.cls) ? ' ' + a.cls : ''), d: `LT ${C.RLABEL[a.lt] || '–'} · Hình ${C.RLABEL[a.h] || '–'}${a.dt ? ' · ĐT ' + (C.RLABEL[a.dt] || a.dt) : ''} → ${C.RLABEL[a.kq] || (a.lt === 'V' && a.h === 'V' ? 'Vắng' : '?')}`, by: 'Hội đồng' }); }
  for (const l of S.log || []) if (l.cccd === id) ev.push({ at: l.at, t: l.action, d: l.detail || '', by: l.by });
  for (const c of S.contacts[id] || []) ev.push({ at: c.at, t: 'Liên hệ', d: c.result + (c.note ? ' · ' + c.note : ''), by: c.by || '' });
  return ev.sort((a, b) => b.at.localeCompare(a.at));
}
{ const o = showPerson; showPerson = function(id){ o.apply(this, arguments);
  const out = $('#qOut'); if (!out || curId !== id) return;
  const pf = prevFailOf(id); if (pf && !activeReg(id)) out.insertAdjacentHTML('afterbegin', `<div class="alert bad" style="margin-bottom:8px"><b>Lưu ý:</b> học viên ${esc(pfText(pf))}. Khi đăng ký lại đợt tiếp theo, tool ghi rõ điều này trên đăng ký mới.</div>`);
  const ar = archOf(id); if (ar.length) out.insertAdjacentHTML('afterbegin', `<div class="alert small" style="margin-bottom:8px">Có ${ar.map(x => `<b>${x.n}</b> đăng ký cũ trong lưu trữ năm ${x.year} <button class="b s" onclick="archView('${x.year}')">Xem</button>`).join(' · ')}</div>`);
  const tl = personTimeline(id); if (!tl.length) return;
  out.insertAdjacentHTML('beforeend', `<details class="panel" style="margin-top:10px"><summary><b>Dòng thời gian</b> <span class="small muted">(${tl.length} sự kiện: sát hạch, đăng ký, thu tiền, bảo lưu, liên hệ…)</span></summary><div class="tw" style="max-height:50vh;margin-top:8px"><table><tr><th>Lúc</th><th>Việc</th><th>Chi tiết</th><th>Người làm</th></tr>${tl.map(e => `<tr><td class="mono small">${e.at.length > 16 && !e.at.endsWith('T12:00') ? new Date(e.at).toLocaleString('vi-VN') : fd(e.at.slice(0, 10))}</td><td><b>${esc(e.t)}</b></td><td class="small" style="white-space:normal">${esc(e.d)}</td><td class="small">${esc(e.by || '')}</td></tr>`).join('')}</table></div></details>`);
}; }

/* ---------------- KIỂM TRA CUỐI NGÀY ---------------- */
window.eodDlg = () => {
  const t = todayISO(), pays = S.pays.filter(p => p.date === t), by = {};
  for (const p of pays) { const k = p.by || '(không ghi)', o = by[k] = by[k] || { TM: 0, CK: 0, BL: 0, n: 0 }; o[p.method || 'TM'] += p.amount; o.n++; }
  const me = curUser() || '(không ghi)', myTM = (by[me] || { TM: 0 }).TM;
  const soon = S.regs.filter(r => !r.cancelled && !r.hold && r.examDate && r.examDate >= t && C.daysBetween(t, r.examDate) <= 7 && examOutcome(r).k === 'wait' && regTotals(r).left > 0 && !isRieng(r));
  const rieng = S.regs.filter(r => !r.cancelled && r.examDate >= t && regTotals(r).left > 0 && isRieng(r)).length;
  const full = S.dots.filter(d => d.date >= t && capOf(d.date).lim && (capOf(d.date).full || capOf(d.date).near));
  const cw = S.regs.filter(r => !r.cancelled && examOutcome(r).k === 'wait' && cccdIssues(r.cccd, (H.people.get(r.cccd) || r).dob).length && !(r.cccdChecked || ccChk(r.cccd)));
  const un = unclosedDays(), dz = dangers().filter(x => x.lv !== 'info');
  const line = (ok, txt) => `<div class="dc-w ${ok ? 'info' : 'warn'}"><b>${ok ? '✔' : '⚠'} ${txt}</b></div>`;
  dialog(`<h2>Kiểm tra cuối ngày ${fd(t)}</h2>
    <h3 style="margin-top:0">Tiền thu hôm nay</h3><div class="tw"><table><tr><th>Người thu</th><th class="num">Số khoản</th><th class="num">Tiền mặt</th><th class="num">Chuyển khoản</th><th class="num">Trừ bảo lưu</th></tr>${Object.entries(by).map(([k, o]) => `<tr><td>${esc(k)}</td><td class="num">${o.n}</td><td class="num"><b>${money(o.TM)}</b></td><td class="num">${money(o.CK)}</td><td class="num muted">${money(o.BL)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Chưa thu khoản nào hôm nay.</td></tr>'}</table></div>
    <div class="row" style="margin-top:8px;align-items:end"><label class="f">Tiền mặt thực đếm của ${esc(me)}<input id="eodCash" class="mono" inputmode="numeric" placeholder="${money(myTM)}"></label><div id="eodDiff" class="small"></div></div>
    <h3>Cần xem</h3><div class="dc-warn">
      ${line(!soon.length, soon.length ? `${soon.length} người thi trong 7 ngày tới còn nợ ${money(soon.reduce((a, r) => a + regTotals(r).left, 0))} đ` : 'Không ai sắp thi còn nợ')}
      ${rieng ? `<div class="dc-w info small">ℹ ${rieng} người “${FEE_RIENG}” chưa có tiền trong tool — tự thanh toán riêng, không tính nợ.</div>` : ''}
      ${line(!full.length, full.length ? `Đợt sắp đầy / đã đầy: ${full.map(d => `${fd(d.date)} (${capOf(d.date).n}/${capOf(d.date).lim})`).join(', ')}` : 'Không có đợt nào sắp đầy')}
      ${line(!cw.length, cw.length ? `${cw.length} học viên đang chờ thi có CCCD nghi sai, chưa đối chiếu` : 'CCCD đã đối chiếu đủ')}
      ${line(!un.length, un.length ? `${un.length} ca chưa chốt quỹ (${un.slice(0, 3).map(u => fd(u.date) + ' ' + u.cashier).join(', ')}${un.length > 3 ? '…' : ''})` : 'Đã chốt quỹ đủ')}
      ${line(!dz.length, dz.length ? 'An toàn dữ liệu: ' + dz.map(x => x.title).join('; ') : 'Dữ liệu đã lưu ra ổ đĩa' + (CLOUD.ready() ? ' và Cloud' : ''))}
    </div>
    ${soon.length ? `<details style="margin-top:8px"><summary class="small">Danh sách người sắp thi còn nợ</summary><div class="tw" style="max-height:30vh"><table><tr><th>Họ tên</th><th>SĐT</th><th>Đợt</th><th class="num">Còn nợ</th></tr>${soon.map(r => `<tr><td>${esc(r.name)}</td><td class="mono">${esc(r.phone || '')}</td><td class="mono">${fd(r.examDate)}</td><td class="num r-T">${money(regTotals(r).left)}</td></tr>`).join('')}</table></div></details>` : ''}`, () => {
    const c = $('#eodCash').value.trim(), diff = c ? toNum(c) - myTM : null;
    S.eod = S.eod || {}; S.eod[t + '|' + me] = { at: nowISO(), by: me, tm: myTM, counted: c ? toNum(c) : null, diff, debtSoon: soon.length, unclosed: un.length };
    logA('Kiểm tra cuối ngày', '', '', `tiền mặt sổ ${money(myTM)}${c ? `, thực đếm ${money(toNum(c))}, chênh ${money(diff)}` : ''} · nợ sắp thi ${soon.length} · chưa chốt ${un.length}`); save(); toast('Đã ghi nhận kiểm tra cuối ngày');
  }, 'Ghi nhận đã kiểm');
  $('#dlg').classList.add('wide'); $('#dlg').addEventListener('close', () => $('#dlg').classList.remove('wide'), { once: true });
  $('#eodCash').oninput = () => { const v = $('#eodCash').value.trim(); if (!v) return $('#eodDiff').innerHTML = ''; const d = toNum(v) - myTM; $('#eodDiff').innerHTML = d === 0 ? '<b class="r-D">Khớp sổ</b>' : `<b class="r-T">${d > 0 ? 'Thừa' : 'Thiếu'} ${money(Math.abs(d))} đ</b> so với sổ`; };
};
{ const h = $('#homeTodo'); if (h && h.previousElementSibling) h.previousElementSibling.insertAdjacentHTML('beforeend', ' <button class="b s p" style="float:right" onclick="eodDlg()">Kiểm tra cuối ngày</button>'); }

/* ---------------- Vẽ lại bảng quy tắc khi mở tab Dữ liệu ---------------- */
{ const o = renderAll; renderAll = function(){ const r = o.apply(this, arguments); try { if ((document.querySelector('section.tab.on') || {}).id === 't-data') renderRules(); } catch(e){ console.warn(e); } return r; }; }
{ const o = switchTab; switchTab = function(t){ o(t); if (t === 'data') renderRules(); }; }
PAGE_HELP.data = (PAGE_HELP.data || []).concat(['Bảng quy tắc: giá theo ngày hiệu lực (thêm dòng mới khi giá đổi, có xem trước ai bị ảnh hưởng). Các mốc 25/07/2026, 02/07/2026, thi tuần tự, bảo lưu, “A HOÀI” là quy tắc cố định, không chỉnh trong tool.']);
