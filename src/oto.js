/* =====================================================================
   THI LẠI Ô TÔ (hạng B, C1…) — dùng chung người, tiền, sổ thu, chốt quỹ, sao lưu với mô tô A1.
   Nội dung thi theo quy định hiện hành: Lý thuyết (L), Sa hình (H), Đường trường (ĐT) — không còn mô phỏng.
   Mỗi hạng có thẻ quy tắc riêng (nội dung thi, bảng giá theo ngày hiệu lực, thời hạn bảo lưu) — chỉnh trong tool, không cần sửa code.
   Đăng ký ô tô là kind 'oto' → không lẫn vào danh sách, số lượng, DS gửi Hội đồng của mô tô A1.
   ===================================================================== */
const OTO_PARTS = ['LT', 'H', 'DT'], OTO_PL = { LT: 'L', H: 'H', DT: 'ĐT' }, OTO_PN = { LT: 'Lý thuyết', H: 'Sa hình', DT: 'Đường trường' };
function isOtoCls(c){ c = String(c || '').trim().toUpperCase(); return !!c && !/^A/.test(c); }
function otoPartsLbl(parts){ return 'SH lại ' + OTO_PARTS.filter(p => (parts || []).includes(p)).map(p => OTO_PL[p]).join('+'); }
ITEM.DT = 'Lệ phí Đường trường';
const defRank = code => ({ code, name: 'Ô tô hạng ' + code, parts: OTO_PARTS.slice(), reserveMonths: 12, priceHist: [{ from: '2000-01-01', LT: 0, H: 0, DT: 0, DUYET: 0, note: 'Chưa nhập giá' }] });
const otoRanks = () => (S.ranks && Object.keys(S.ranks).length) ? S.ranks : { B: defRank('B') };
function rankPrices(code, d){ const rk = otoRanks()[code] || defRank(code), rows = (rk.priceHist || []).slice().sort((a, b) => a.from.localeCompare(b.from)); let p = rows[0] || {}; for (const r of rows) if (r.from <= (d || todayISO())) p = r; return { LT: +p.LT || 0, H: +p.H || 0, DT: +p.DT || 0, DUYET: +p.DUYET || 0 }; }
const otoDots = rank => (S.otoDots || []).filter(d => !rank || d.rank === rank).sort((a, b) => a.date.localeCompare(b.date));
function otoCap(rank, date){ const d = (S.otoDots || []).find(x => x.rank === rank && x.date === date), lim = d && +d.limit > 0 ? +d.limit : 0, n = S.regs.filter(r => r.kind === 'oto' && !r.cancelled && r.rank === rank && r.examDate === date).length; return { lim, n, full: !!lim && n >= lim }; }
const clsMatch = (cls, rank) => { const c = String(cls || '').trim().toUpperCase(); return c === rank || c.replace(/\s+/g, '') === rank; };
function otoAttempt(r){ const p = (H.oto || new Map()).get(r.cccd); return p && p.attempts.find(a => a.date === r.examDate && (!a.cls || clsMatch(a.cls, r.rank))); }
function otoOutcome(r){
  const a = otoAttempt(r) || r.manualKq;
  if (a) { const k = a.kq || ([a.lt, a.h, a.dt].filter(Boolean).every(v => v === 'V') ? 'V' : ''); return { k, l: (C.RLABEL[k] || '') + (r.manualKq && !otoAttempt(r) ? ' (ghi tay)' : '') }; }
  if (!r.examDate) return { k: 'wait', l: '' };
  if (H.otoMaxDate && r.examDate <= H.otoMaxDate) return { k: 'none', l: 'Không có tên' };
  return { k: 'wait', l: r.examDate < todayISO() ? 'Chờ nạp KQ / ghi KQ' : 'Chưa thi' };
}
const activeOto = (id, exceptId) => S.regs.find(r => r.kind === 'oto' && r.cccd === id && !r.cancelled && r.id !== exceptId && otoOutcome(r).k === 'wait');
/* Phần phải thi: phần chưa đạt, hoặc đạt nhưng hết hạn bảo lưu trước ngày thi */
function otoNeed(id, rank, examDate){
  const rk = otoRanks()[rank] || defRank(rank), at = [];
  const p = (H.oto || new Map()).get(id); if (p) for (const a of p.attempts) if (!a.cls || clsMatch(a.cls, rank)) at.push(a);
  for (const r of S.regs) if (r.kind === 'oto' && r.cccd === id && r.rank === rank && r.manualKq && !otoAttempt(r)) at.push(Object.assign({ date: r.examDate }, r.manualKq));
  at.sort((a, b) => a.date.localeCompare(b.date));
  const KEY = { LT: 'lt', H: 'h', DT: 'dt' }, lastPass = {}, info = [];
  for (const a of at) for (const k of rk.parts) if (a[KEY[k]] === 'D') lastPass[k] = a.date;
  if (at.some(a => a.kq === 'D')) return { dat: true, at, lastPass, need: [], info: ['Đã ĐẠT kỳ ' + fd(at.filter(a => a.kq === 'D').pop().date)] };
  const need = rk.parts.filter(k => { const lp = lastPass[k]; if (!lp) { info.push(`${OTO_PN[k]}: chưa đạt → phải thi`); return true; } const exp = C.addMonths(lp, rk.reserveMonths || 12);
    if (examDate && exp < examDate) { info.push(`${OTO_PN[k]}: đạt ${fd(lp)}, hết hạn bảo lưu ${fd(exp)} → phải thi lại`); return true; } info.push(`${OTO_PN[k]}: đạt ${fd(lp)}, bảo lưu đến ${fd(exp)}`); return false; });
  return { dat: false, at, lastPass, need, info, last: at[at.length - 1] || null };
}
function otoFee(rank, parts, regDate){ const pr = rankPrices(rank, regDate), items = {}; for (const k of parts) items[k] = pr[k]; if (pr.DUYET) items.DUYET = pr.DUYET; return { items, total: Object.values(items).reduce((a, b) => a + b, 0), zero: parts.some(k => !pr[k]) }; }

/* ---------------- Đăng ký thi lại ô tô ---------------- */
window.otoRegDlg = (id0) => {
  const R = otoRanks(), codes = Object.keys(R);
  if (!otoDots().some(d => d.date >= todayISO())) return blockMsg('Chưa có đợt thi ô tô', '<p>Thêm đợt thi ô tô trước (nút <b>Đợt thi ô tô</b> ở tab Thi lại ô tô).</p><div class="row"><button type="button" class="b p" onclick="dcDo(otoDotDlg)">Thêm đợt thi ô tô</button></div>');
  dialog(`<h2>Đăng ký thi lại ô tô</h2>
    <div class="row"><label class="f">Số CCCD<input id="oCccd" class="mono" inputmode="numeric" value="${esc(id0 || '')}"></label><label class="f" style="flex:1;min-width:200px">Họ và tên<input id="oName"></label><label class="f">Ngày sinh<input id="oDob" placeholder="dd/mm/yyyy" style="width:120px"></label></div>
    <div class="row" style="margin-top:8px"><label class="f">Hạng<select id="oRank">${codes.map(c => `<option value="${c}">${esc(R[c].name || c)}</option>`).join('')}</select></label><label class="f">Đợt thi<select id="oDot"></select></label><label class="f">Ngày ĐK<input type="date" id="oReg" value="${todayISO()}"></label><label class="f">SĐT<input id="oPhone" inputmode="tel"></label></div>
    <div id="oInfo" style="margin-top:10px"></div>
    <div class="row" style="margin-top:6px" id="oParts">${OTO_PARTS.map(k => `<label class="small" style="display:flex;gap:4px;align-items:center"><input type="checkbox" class="oP" value="${k}"> ${OTO_PN[k]} (${OTO_PL[k]})</label>`).join('')}</div>
    <div id="oFee" style="margin-top:8px"></div>
    <div class="row" style="margin-top:8px"><label class="f">Thu ngay<input id="oPaid" class="mono" inputmode="numeric" placeholder="0 = nộp sau"></label>${methodHtml('o')}<label class="f" style="flex:1">Ghi chú<input id="oNote"></label></div>`, () => {
    const id = C.normCCCD($('#oCccd').value).id, rank = $('#oRank').value, ex = $('#oDot').value, parts = [...document.querySelectorAll('.oP:checked')].map(x => x.value);
    if (!C.normCCCD($('#oCccd').value).ok) return blockMsg('CCCD chưa đúng', '<p>Nhập đủ 12 số CCCD.</p>');
    if (!C.norm($('#oName').value)) return blockMsg('Thiếu họ tên', '<p>Nhập họ tên học viên.</p>');
    if (!ex) return blockMsg('Chưa chọn đợt', '<p>Chọn đợt thi ô tô.</p>');
    if (!parts.length) return blockMsg('Chưa chọn nội dung thi lại', '<p>Tick ít nhất một phần: Lý thuyết / Sa hình / Đường trường.</p>');
    const cur = activeOto(id); if (cur) return blockMsg('Đã có đăng ký ô tô chưa thi', `<p>${esc(cur.name)} đang đăng ký ${esc(partsLbl(cur))} đợt ${fd(cur.examDate)}.</p>`);
    if (otoCap(rank, ex).full) return blockMsg('Đợt đã đủ số lượng', `<p>Đợt ${fd(ex)} hạng ${rank} đã đủ ${otoCap(rank, ex).lim} người.</p>`);
    const paid0 = toNum($('#oPaid').value), mt = paid0 ? readMethod('o') : { method: 'TM' }; if (!mt) return;
    const nd = otoNeed(id, rank, ex), f = otoFee(rank, parts, $('#oReg').value), pf = prevFailOf(id, ex, 'oto', rank);
    const r = { id: uid(), kind: 'oto', rank, cccd: id, name: C.norm($('#oName').value).toUpperCase(), dob: C.parseDate($('#oDob').value) || C.norm($('#oDob').value), phone: C.norm($('#oPhone').value), regDate: $('#oReg').value, examDate: ex, parts, items: f.items, note: C.norm($('#oNote').value), createdAt: nowISO(), by: curUser() || '', calc: { need: nd.need, manual: parts.join() !== nd.need.join() } };
    if (pf) r.prevFail = { examDate: pf.r.examDate, k: pf.o.k, regId: pf.r.id };
    S.regs.push(r);
    if (paid0) addPay({ regId: r.id, cccd: id, date: todayISO(), amount: paid0, by: getBy(), note: 'Thu khi đăng ký ô tô', method: mt.method, txn: mt.txn });
    logA('Đăng ký thi lại ô tô', id, r.name, `${partsLbl(r)} · đợt ${fd(ex)} · phải thu ${money(f.total)}${r.calc.manual ? ' · chọn tay nội dung (tool tính: ' + (otoPartsLbl(nd.need) || 'không') + ')' : ''}${pf ? ' · ' + pfText(pf) : ''}${paid0 ? ' · thu ngay ' + money(paid0) : ''}`);
    save(); renderAll(); if ((document.querySelector('section.tab.on') || {}).id === 't-oto') renderOto(); toast('Đã đăng ký thi lại ô tô');
  }, 'Lưu đăng ký');
  $('#dlg').classList.add('wide'); $('#dlg').addEventListener('close', () => $('#dlg').classList.remove('wide'), { once: true });
  const fillDots = () => { const rk = $('#oRank').value, L = otoDots(rk).filter(d => d.date >= todayISO()); $('#oDot').innerHTML = L.map(d => { const c = otoCap(rk, d.date); return `<option value="${d.date}"${c.full ? ' disabled' : ''}>${fd(d.date)}${d.name ? ' · ' + esc(d.name) : ''}${c.lim ? ` (${c.n}/${c.lim})` : ''}${c.full ? ' ĐỦ' : ''}</option>`; }).join('') || '<option value="">(chưa có đợt cho hạng này)</option>'; const f = L.find(d => !otoCap(rk, d.date).full); if (f) $('#oDot').value = f.date; };
  let touched = false;
  const prefill = () => { const id = C.normCCCD($('#oCccd').value).id; if (id.length < 9) return;
    const p = (H.oto || new Map()).get(id) || H.people.get(id), r0 = S.regs.filter(r => r.cccd === id).pop();
    if (p || r0) { if (!$('#oName').value) $('#oName').value = (p || r0).name || ''; if (!$('#oDob').value) { const d = (p || r0).dob; $('#oDob').value = typeof d === 'string' && d.includes('-') ? fd(d) : d || ''; } if (!$('#oPhone').value && r0) $('#oPhone').value = r0.phone || ''; }
    const op = (H.oto || new Map()).get(id); if (op) { const cls = op.attempts.map(a => String(a.cls || '').toUpperCase()).filter(c => R[c]).pop(); if (cls && !touched) { $('#oRank').value = cls; fillDots(); } } upd(true); };
  const upd = (resetParts) => { const id = C.normCCCD($('#oCccd').value).id, rk = $('#oRank').value, ex = $('#oDot').value, nd = otoNeed(id, rk, ex), card = R[rk] || defRank(rk), pf = id.length >= 9 ? prevFailOf(id, ex || '9999', 'oto', rk) : null;
    document.querySelectorAll('.oP').forEach(x => { x.closest('label').hidden = !card.parts.includes(x.value); if (resetParts) x.checked = card.parts.includes(x.value) && (nd.at.length ? nd.need.includes(x.value) : false); });
    $('#oInfo').innerHTML = (pf ? `<div class="alert bad"><b>Lưu ý:</b> học viên ${esc(pfText(pf))}.</div>` : '') + (activeOto(id) ? `<div class="alert bad">Đang có đăng ký ô tô chưa thi: ${esc(partsLbl(activeOto(id)))} đợt ${fd(activeOto(id).examDate)}.</div>` : '') +
      (nd.dat ? `<div class="alert ok">${esc(nd.info.join('; '))} — không cần thi lại.</div>` : nd.at.length ? `<div class="alert small"><b>Theo kết quả đã nạp (${nd.at.length} lần thi, lần cuối ${fd(nd.last.date)}):</b><br>${nd.info.map(esc).join('<br>')}<br>→ tool đề xuất thi lại: <b>${otoPartsLbl(nd.need) || 'không'}</b></div>` : '<div class="alert small">Chưa có kết quả ô tô của người này trong tool → <b>tick tay</b> phần phải thi lại theo hồ sơ.</div>');
    const parts = [...document.querySelectorAll('.oP:checked')].map(x => x.value), f = otoFee(rk, parts, $('#oReg').value);
    $('#oFee').innerHTML = `<div class="fee">${money(f.total)} đ</div><div class="small muted">${Object.entries(f.items).map(([k, v]) => (ITEM[k] || k) + ' ' + money(v)).join(' + ') || '—'}</div>${f.zero ? `<div class="alert bad small">Hạng ${esc(rk)} chưa nhập giá cho phần đã chọn — vào <b>Quy tắc hạng ô tô</b> để nhập bảng giá.</div>` : ''}`; };
  $('#oRank').onchange = () => { touched = true; fillDots(); upd(true); }; $('#oDot').onchange = () => upd(true); $('#oReg').oninput = () => upd(false); $('#oCccd').onchange = prefill; $('#oCccd').onblur = prefill;
  document.querySelectorAll('.oP').forEach(x => x.onchange = () => upd(false));
  fillDots(); if (id0) prefill(); else upd(true); setTimeout(() => $(id0 ? '#oName' : '#oCccd').focus(), 50);
  attachQP($('#oPhone'), 'phone');
};
/* Ghi kết quả tay khi chưa có file kết quả ô tô */
window.otoKqDlg = id => { const r = S.regs.find(x => x.id === id); if (!r) return; const m = r.manualKq || {}, sel = k => `<select id="ok_${k}"><option value="">—</option>${['D', 'T', 'V'].map(v => `<option value="${v}"${m[k] === v ? ' selected' : ''}>${C.RLABEL[v]}</option>`).join('')}</select>`;
  dialog(`<h2>Ghi kết quả thi · ${esc(r.name)}</h2><p class="small">${esc(partsLbl(r))} · đợt ${fd(r.examDate)}. Dùng khi chưa có file kết quả ô tô; nạp file sau thì kết quả trong file được ưu tiên.</p>
    <div class="row">${['lt', 'h', 'dt'].map((k, i) => `<label class="f">${OTO_PN[OTO_PARTS[i]]}${sel(k)}</label>`).join('')}<label class="f">Kết quả chung<select id="ok_kq"><option value="">tự tính</option>${['D', 'T', 'V'].map(v => `<option value="${v}"${m.kq === v && m.kqManual ? ' selected' : ''}>${C.RLABEL[v]}</option>`).join('')}</select></label></div>`, () => {
    const o = { lt: $('#ok_lt').value, h: $('#ok_h').value, dt: $('#ok_dt').value }, KEY = { LT: 'lt', H: 'h', DT: 'dt' }, reg = r.parts.map(k => o[KEY[k]]);
    if (reg.some(v => !v) && !$('#ok_kq').value) return blockMsg('Thiếu kết quả', '<p>Ghi kết quả cho mọi phần đã đăng ký thi (hoặc chọn kết quả chung).</p>');
    o.kq = $('#ok_kq').value || (reg.every(v => v === 'V') ? 'V' : reg.every(v => v === 'D') ? 'D' : 'T'); o.kqManual = !!$('#ok_kq').value; o.at = nowISO(); o.by = curUser() || '';
    r.manualKq = o; logA('Ghi kết quả ô tô (tay)', r.cccd, r.name, `đợt ${fd(r.examDate)}: L ${C.RLABEL[o.lt] || '–'}, H ${C.RLABEL[o.h] || '–'}, ĐT ${C.RLABEL[o.dt] || '–'} → ${C.RLABEL[o.kq]}`); save(); renderOto(); toast('Đã ghi kết quả'); }, 'Lưu kết quả'); };

/* ---------------- Đợt thi ô tô ---------------- */
window.otoDotDlg = () => { const R = otoRanks(), L = otoDots();
  dialog(`<h2>Đợt thi ô tô</h2><div class="tw" style="max-height:40vh"><table><tr><th>Hạng</th><th>Ngày thi</th><th>Tên đợt</th><th class="num">Đã ĐK / giới hạn</th><th></th></tr>${L.map(d => { const c = otoCap(d.rank, d.date); return `<tr><td>${esc(d.rank)}</td><td class="mono">${fd(d.date)}</td><td>${esc(d.name || '')}</td><td class="num">${c.n}${c.lim ? ' / ' + c.lim : ''}</td><td>${c.n ? '' : `<button type="button" class="b s" onclick="otoDotDel('${d.id}')">Xoá</button>`}</td></tr>`; }).join('') || '<tr><td colspan="5" class="muted">Chưa có đợt nào.</td></tr>'}</table></div>
    <h3>Thêm đợt</h3><div class="row"><label class="f">Hạng<select id="odR">${Object.keys(R).map(c => `<option>${c}</option>`).join('')}</select></label><label class="f">Ngày thi<input type="date" id="odD"></label><label class="f">Tên đợt<input id="odN" placeholder="vd: B-K12"></label><label class="f">Giới hạn<input id="odL" class="mono" inputmode="numeric" style="width:90px" placeholder="0 = không"></label></div>`, () => {
    const rank = $('#odR').value, date = $('#odD').value; if (!date) return toast('Chưa chọn ngày thi');
    if (otoDots(rank).some(d => d.date === date)) return blockMsg('Trùng đợt', `<p>Đã có đợt ${fd(date)} cho hạng ${esc(rank)}.</p>`);
    S.otoDots = (S.otoDots || []).concat([{ id: uid(), rank, date, name: C.norm($('#odN').value), limit: toNum($('#odL').value) || 0 }]); logA('Thêm đợt thi ô tô', '', '', `${rank} · ${fd(date)}`); save(); renderOto(); toast('Đã thêm đợt'); }, 'Thêm đợt'); };
window.otoDotDel = id => { const d = (S.otoDots || []).find(x => x.id === id); if (!d || otoCap(d.rank, d.date).n) return; S.otoDots = S.otoDots.filter(x => x.id !== id); logA('Xoá đợt thi ô tô', '', '', `${d.rank} · ${fd(d.date)}`); save(); $('#dlg').close(); setTimeout(otoDotDlg, 0); };

/* ---------------- Thẻ quy tắc từng hạng ---------------- */
window.otoRankDlg = (code) => requireAdmin('Sửa quy tắc hạng ô tô', () => {
  const R = JSON.parse(JSON.stringify(otoRanks())); code = code && R[code] ? code : Object.keys(R)[0];
  const draw = () => { const rk = R[code], rows = rk.priceHist.slice().sort((a, b) => a.from.localeCompare(b.from));
    $('#rkBody').innerHTML = `<div class="row"><label class="f">Tên hạng<input id="rkName" value="${esc(rk.name)}"></label><label class="f">Bảo lưu kết quả (tháng)<input id="rkMon" class="mono" inputmode="numeric" style="width:90px" value="${rk.reserveMonths || 12}"></label>
      <div class="f"><span>Nội dung thi</span><div class="row" style="gap:10px">${OTO_PARTS.map(k => `<label class="small"><input type="checkbox" class="rkP" value="${k}"${rk.parts.includes(k) ? ' checked' : ''}> ${OTO_PN[k]}</label>`).join('')}</div></div></div>
      <h3>Bảng giá theo ngày hiệu lực (theo ngày đăng ký)</h3><div class="tw"><table><tr><th>Từ ngày</th><th class="num">Lý thuyết</th><th class="num">Sa hình</th><th class="num">Đường trường</th><th class="num">Phí duyệt HS</th><th>Ghi chú</th></tr>${rows.map(r => `<tr><td class="mono">${r.from === '2000-01-01' ? 'Ban đầu' : fd(r.from)}</td><td class="num">${money(r.LT)}</td><td class="num">${money(r.H)}</td><td class="num">${money(r.DT)}</td><td class="num">${money(r.DUYET)}</td><td class="small">${esc(r.note || '')}</td></tr>`).join('')}</table></div>
      <div class="row" style="margin-top:8px"><label class="f">Từ ngày<input type="date" id="rkF" value="${rows.length === 1 && !rows[0].LT ? '' : todayISO()}" title="Để trống = sửa dòng ban đầu"></label>${['LT', 'H', 'DT', 'DUYET'].map(k => `<label class="f">${k === 'DUYET' ? 'Phí duyệt' : OTO_PN[k]}<input id="rk_${k}" class="mono" inputmode="numeric" style="width:110px" value="${rows[rows.length - 1][k] || ''}"></label>`).join('')}<label class="f">Ghi chú<input id="rkNote"></label><button type="button" class="b" id="rkAdd">Thêm / sửa mức giá</button></div>`;
    $('#rkAdd').onclick = () => { const from = $('#rkF').value || '2000-01-01', row = { from, note: C.norm($('#rkNote').value), at: nowISO(), by: curUser() || '' }; for (const k of ['LT', 'H', 'DT', 'DUYET']) row[k] = toNum($('#rk_' + k).value); keepForm(); R[code].priceHist = R[code].priceHist.filter(r => r.from !== from).concat([row]); draw(); };
  };
  const keepForm = () => { const rk = R[code]; rk.name = C.norm($('#rkName').value) || rk.name; rk.reserveMonths = Math.max(1, toNum($('#rkMon').value) || 12); const ps = [...document.querySelectorAll('.rkP:checked')].map(x => x.value); if (ps.length) rk.parts = ps; };
  dialog(`<h2>Quy tắc hạng ô tô</h2><div class="row"><label class="f">Hạng<select id="rkSel">${Object.keys(R).map(c => `<option${c === code ? ' selected' : ''}>${c}</option>`).join('')}</select></label><label class="f">Thêm hạng mới<input id="rkNew" placeholder="vd: C1" style="width:90px"></label><button type="button" class="b" id="rkNewB">Thêm hạng</button></div><div id="rkBody" style="margin-top:10px"></div>
    <p class="small muted">Theo quy định hiện hành ô tô thi Lý thuyết, Sa hình, Đường trường (không còn mô phỏng). Kiểm tra mức lệ phí theo văn bản đang áp dụng trước khi lưu.</p>`, () => {
    keepForm(); S.ranks = R; logA('Sửa quy tắc hạng ô tô', '', '', Object.values(R).map(r => `${r.code}: ${r.parts.map(p => OTO_PL[p]).join('+')}, giá ${['LT', 'H', 'DT', 'DUYET'].map(k => money(rankPrices.call(null, r.code, todayISO())[k])).join('/')}`).join(' · ')); save(); renderOto(); toast('Đã lưu quy tắc hạng ô tô');
  }, 'Lưu quy tắc');
  $('#dlg').classList.add('wide'); $('#dlg').addEventListener('close', () => $('#dlg').classList.remove('wide'), { once: true });
  $('#rkSel').onchange = () => { keepForm(); code = $('#rkSel').value; draw(); };
  $('#rkNewB').onclick = () => { const c = C.norm($('#rkNew').value).toUpperCase().replace(/\s+/g, ''); if (!c || /^A/.test(c)) return toast('Mã hạng ô tô không hợp lệ (A… là mô tô)'); if (R[c]) return toast('Đã có hạng ' + c); keepForm(); R[c] = defRank(c); code = c; $('#rkSel').insertAdjacentHTML('beforeend', `<option>${c}</option>`); $('#rkSel').value = c; draw(); };
  draw();
});

/* ---------------- Tab Thi lại ô tô ---------------- */
PAGES.oto = ['Thi lại ô tô', 'Đăng ký thi lại ô tô (Lý thuyết, Sa hình, Đường trường) theo từng hạng — dùng chung sổ thu, chốt quỹ'];
ICONS.car = '<path d="M5 16h14l-1.5-5a2 2 0 0 0-2-1.5h-7a2 2 0 0 0-2 1.5z"/><circle cx="8" cy="17" r="1.6"/><circle cx="16" cy="17" r="1.6"/>';
{ const hb = document.querySelector('#nav button[data-t="hoan"]'); if (hb) hb.insertAdjacentHTML('afterend', `<button data-t="oto" data-i="car"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.car}</svg>Thi lại ô tô<span class="n" id="nOto" hidden></span></button>`);
  const sec = document.getElementById('t-hoan'); if (sec) sec.insertAdjacentHTML('afterend', `<section class="tab" id="t-oto"><div class="kpis" id="otoKpi"></div><div class="panel"><div class="row">
    <label class="f">Hạng<select id="otoR"></select></label><label class="f">Đợt<select id="otoD"></select></label><label class="f">Tiền<select id="otoM"><option value="">Tất cả</option><option value="due">Còn nợ</option><option value="paid">Đã nộp đủ</option></select></label>
    <label class="f" style="flex:1;min-width:160px">Tìm<input id="otoQ" placeholder="CCCD / tên / SĐT"></label>
    <button class="b p" onclick="otoRegDlg()">Đăng ký thi lại ô tô</button><button class="b" onclick="otoDotDlg()">Đợt thi ô tô</button><button class="b" onclick="otoRankDlg()">Quy tắc hạng ô tô</button><button class="b" id="otoExp">Xuất danh sách</button></div></div>
    <div class="panel"><div class="tw" id="otoTable"></div></div></section>`); }
{ const o = switchTab; switchTab = function(t){ o(t); if (t === 'oto') renderOto(); }; }
let otoRows = [];
function renderOto(){
  const R = otoRanks(), all = S.regs.filter(r => r.kind === 'oto'), rs = $('#otoR'), ds = $('#otoD'), cr = rs.value, cd = ds.value;
  rs.innerHTML = '<option value="">Tất cả</option>' + Object.keys(R).map(c => `<option value="${c}">${esc(R[c].name || c)}</option>`).join(''); rs.value = cr;
  const dl = [...new Set(all.filter(r => !rs.value || r.rank === rs.value).map(r => r.examDate))].sort().reverse(); ds.innerHTML = '<option value="">Tất cả</option>' + dl.map(d => `<option value="${d}">${fd(d)}</option>`).join(''); ds.value = dl.includes(cd) ? cd : '';
  const q = fold($('#otoQ').value), qd = $('#otoQ').value.replace(/\D/g, ''), m = $('#otoM').value;
  otoRows = all.filter(r => (!rs.value || r.rank === rs.value) && (!ds.value || r.examDate === ds.value) && (!m || (m === 'due' ? regTotals(r).left > 0 && !r.cancelled : regTotals(r).st === 'paid'))
    && (!q || (qd.length >= 3 ? r.cccd.includes(qd) || String(r.phone || '').replace(/\D/g, '').includes(qd) : fold(r.name).includes(q)))).sort((a, b) => (b.examDate || '').localeCompare(a.examDate || '') || C.viNameCmp(a.name, b.name));
  const live = otoRows.filter(r => !r.cancelled), sum = k => live.reduce((a, r) => a + regTotals(r)[k], 0);
  $('#otoKpi').innerHTML = [['Đăng ký', live.length], ['Phải thu', money(sum('due')) + ' đ'], ['Đã thu', money(sum('paid')) + ' đ'], ['Còn nợ', money(sum('left')) + ' đ', sum('left') ? 'warn' : 'ok'], ['Chờ thi', live.filter(r => otoOutcome(r).k === 'wait').length]].map(([l, v, c]) => `<div class="kpi ${c || ''}"><span>${l}</span><b>${v}</b></div>`).join('');
  $('#otoTable').innerHTML = otoRows.length ? `<table><tr><th class="num">STT</th><th>Họ tên</th><th>CCCD</th><th>SĐT</th><th>Hạng</th><th>Nội dung</th><th>Đợt</th><th class="num">Phải thu</th><th class="num">Đã thu</th><th class="num">Còn</th><th>Kết quả</th><th></th></tr>${otoRows.map((r, i) => { const t = regTotals(r), o = otoOutcome(r);
    return `<tr${r.cancelled ? ' class="muted"' : ''}><td class="num">${i + 1}</td><td><a href="#" data-oq="${r.cccd}">${esc(r.name)}</a></td><td class="mono">${esc(mask(r.cccd))}</td><td class="mono">${esc(r.phone || '')}</td><td>${esc(r.rank)}</td><td><b>${esc(otoPartsLbl(r.parts))}</b>${prevFailTag(r)}${r.calc && r.calc.manual ? ' <span class="small muted" title="Nội dung chọn tay, khác đề xuất của tool">(chọn tay)</span>' : ''}</td><td class="mono">${fd(r.examDate)}</td>
      <td class="num">${money(t.due)}</td><td class="num">${money(t.paid)}</td><td class="num ${t.left ? 'r-T' : ''}">${t.left ? money(t.left) : ''}</td><td>${o.k === 'D' || o.k === 'T' || o.k === 'V' ? `<span class="r-${o.k}">${esc(o.l)}</span>` : `<span class="small muted">${esc(o.l)}</span>`}</td>
      <td class="act">${r.cancelled ? '' : `${t.left > 0 ? `<button class="b s p" onclick="payDlg('${r.id}')">Thu</button>` : ''}<button class="b s" onclick="otoKqDlg('${r.id}')">Ghi KQ</button><button class="b s" onclick="delReg('${r.id}')">Xoá</button>`}</td></tr>`; }).join('')}</table>` : `<div class="empty">${all.length ? 'Không có ai khớp bộ lọc.' : 'Chưa có đăng ký thi lại ô tô. Bấm “Đợt thi ô tô” để thêm đợt, “Quy tắc hạng ô tô” để nhập giá, rồi “Đăng ký thi lại ô tô”.'}</div>`;
  const n = all.filter(r => !r.cancelled && otoOutcome(r).k === 'wait').length, nb = $('#nOto'); if (nb) { nb.hidden = !n; nb.textContent = n; }
}
['otoR', 'otoD', 'otoM', 'otoQ'].forEach(i => $('#' + i).addEventListener('input', renderOto));
$('#otoTable').addEventListener('click', e => { const a = e.target.closest('[data-oq]'); if (!a) return; e.preventDefault(); switchTab('quay'); $('#q').value = a.dataset.oq; showPerson(a.dataset.oq); });
$('#otoExp').onclick = () => { if (!otoRows.length) return toast('Không có dòng nào');
  exportXlsx(`DS_THI_LAI_OTO_${todayISO()}.xlsx`, [['Thi lai o to', otoRows.filter(r => !r.cancelled).map((r, i) => { const t = regTotals(r), nd = otoNeed(r.cccd, r.rank, r.examDate), o = otoOutcome(r);
    return { 'STT': i + 1, 'Họ và tên': r.name, 'Ngày sinh': typeof r.dob === 'string' && r.dob.includes('-') ? fd(r.dob) : r.dob || '', 'Số định danh': r.cccd, 'Hạng': r.rank, 'Lần thi trước': nd.last ? fd(nd.last.date) : '', 'Nội dung SH lại': otoPartsLbl(r.parts), 'Lệ phí LT': r.items.LT || '', 'Lệ phí Sa hình': r.items.H || '', 'Lệ phí ĐT': r.items.DT || '', 'Phí duyệt HS': r.items.DUYET || '', 'Phải thu': t.due, 'Đã thu': t.paid, 'Còn nợ': t.left, 'SĐT': r.phone || '', 'Đợt thi': fd(r.examDate), 'Kết quả': o.l, 'Ghi chú': [r.note, r.prevFail ? `${r.prevFail.k === 'V' ? 'Vắng' : 'Trượt'} đợt ${fd(r.prevFail.examDate)}` : ''].filter(Boolean).join(' · ') }; }), { title: 'Danh sách thi lại ô tô', wide: { 'Họ và tên': 28, 'Ghi chú': 30 } }]]); };
/* Quầy: hiện lịch sử ô tô + nút đăng ký ô tô */
{ const o = showPerson; showPerson = function(id){ o.apply(this, arguments); const out = $('#qOut'); if (!out || curId !== id) return;
  const p = (H.oto || new Map()).get(id), regs = S.regs.filter(r => r.kind === 'oto' && r.cccd === id);
  out.insertAdjacentHTML('beforeend', `<div class="panel" style="margin-top:10px"><div class="row" style="justify-content:space-between;align-items:center"><h3 style="margin:0">Ô tô</h3><button class="b s${p || regs.length ? ' p' : ''}" onclick="otoRegDlg('${id}')">Đăng ký thi lại ô tô</button></div>
    ${p ? `<div class="tw" style="margin-top:6px"><table><tr><th>Ngày</th><th>Hạng</th><th>LT</th><th>Sa hình</th><th>ĐT</th><th>Kết quả</th></tr>${p.attempts.slice().reverse().map(a => `<tr><td class="mono">${fd(a.date)}</td><td>${esc(a.cls)}</td><td>${rcell(a.lt)}</td><td>${rcell(a.h)}</td><td>${rcell(a.dt)}</td><td>${rcell(a.kq)}</td></tr>`).join('')}</table></div>` : ''}
    ${regs.length ? regs.map(r => { const t = regTotals(r); return `<div class="small" style="margin-top:6px">• ${esc(partsLbl(r))} · đợt ${fd(r.examDate)} · phải thu ${money(t.due)}, đã thu ${money(t.paid)}${t.left ? `, <b class="r-T">còn ${money(t.left)}</b> <button class="b s p" onclick="payDlg('${r.id}')">Thu</button>` : ''} · ${esc(otoOutcome(r).l)}${prevFailTag(r)}</div>`; }).join('') : (p ? '' : '<div class="small muted" style="margin-top:4px">Chưa có kết quả / đăng ký ô tô.</div>')}</div>`);
}; }
PAGE_HELP.oto = ['Đăng ký thi lại ô tô theo hạng (B, C1…). Nội dung thi: Lý thuyết, Sa hình, Đường trường.', 'Mỗi hạng có thẻ quy tắc: nội dung thi, bảng giá theo ngày hiệu lực, thời hạn bảo lưu — sửa ở “Quy tắc hạng ô tô”.', 'Nạp file kết quả ô tô ở tab Dữ liệu như mô tô (cột Hạng B/C1…, cột Đường trường): tool tự tách khỏi mô tô và đề xuất phần phải thi lại. Chưa có file thì bấm “Ghi KQ” để ghi tay.', 'Tiền ô tô vào chung sổ thu, chốt quỹ, phiếu thu với mô tô. Học viên đã trượt ở đợt đã đăng ký được ghi rõ khi đăng ký lại.'];
