/* =====================================================================
   SAU MỖI KỲ THI: tiền bảo lưu (vắng thi), VietQR, sao kê ngân hàng,
   chuyển Trượt/Vắng sang đợt mới, giấy hẹn, tin nhắn, biên bản lệ phí
   ===================================================================== */

/* ---------------- NGÂN HÀNG · VIETQR (chuẩn EMVCo / NAPAS) ---------------- */
const BANKS = [['970415','VietinBank'],['970436','Vietcombank'],['970418','BIDV'],['970405','Agribank'],['970422','MB Bank'],['970407','Techcombank'],['970416','ACB'],['970432','VPBank'],['970403','Sacombank'],['970423','TPBank'],['970441','VIB'],['970443','SHB'],['970448','OCB'],['970426','MSB'],['970437','HDBank'],['970431','Eximbank'],['970425','ABBANK'],['970449','LPBank'],['970454','Viet Capital Bank'],['970429','SCB']];
const BANK_DEFAULT = { bin: '970415', acc: '107882633015', owner: 'NGUYEN HO HOAI PHUC', branch: 'CN KCN Phú Tài - PGD Hoài Nhơn' };
const bankCfg = () => Object.assign({}, BANK_DEFAULT, S.cfg.bank || {});
const bankName = bin => (BANKS.find(b => b[0] === bin) || [0, 'Ngân hàng ' + bin])[1];
function crc16(s){ let c = 0xFFFF; for (const ch of new TextEncoder().encode(s)) { c ^= ch << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF; } return c.toString(16).toUpperCase().padStart(4, '0'); }
const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v;
const qrNote = s => fold(s).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 25);
function vietqr(amount, note){
  const b = bankCfg(), acct = tlv('00', 'A000000727') + tlv('01', tlv('00', b.bin) + tlv('01', b.acc)) + tlv('02', 'QRIBFTTA');
  const p = tlv('00', '01') + tlv('01', amount ? '12' : '11') + tlv('38', acct) + tlv('53', '704') + (amount ? tlv('54', String(Math.round(amount))) : '') + tlv('58', 'VN') + (note ? tlv('62', tlv('08', qrNote(note))) : '') + '6304';
  return p + crc16(p);
}
/* QR dạng vector (SVG): in bao nhiêu cũng sắc nét, không vỡ ảnh */
function qrSvg(text, size){
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 4, N = n + 2 * m; let d = '';
  for (let r = 0; r < n; r++) { let c = 0; while (c < n) { if (!q.isDark(r, c)) { c++; continue; } let e = c; while (e < n && q.isDark(r, e)) e++; d += `M${c + m} ${r + m}h${e - c}v1h-${e - c}z`; c = e; } }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" shape-rendering="crispEdges" style="width:${size || '100%'};height:${size || 'auto'};display:block;background:#fff" role="img" aria-label="Mã QR"><rect width="${N}" height="${N}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
const ddmm = d => d ? d.slice(8, 10) + d.slice(5, 7) : '';
const payNote = r => `A1 ${r.cccd} ${ddmm(r.examDate)}`.trim();
const bankLine = () => { const b = bankCfg(); return `${bankName(b.bin)} · STK ${b.acc} · ${b.owner}`; };
/* QR tĩnh của đợt (không số tiền) dùng trên phiếu thu, thẻ đợt */
const dotQrHtml = (date, size) => { const o = dotOf(date); if (o && o.qrMode === 'image' && o.qr) return `<img src="${o.qr}" style="width:${size};height:${size};object-fit:contain;image-rendering:pixelated;display:block;margin:0 auto" alt="QR">`; return qrSvg(vietqr(0, ''), size); };

/* ---------------- PHÂN BỔ TIỀN VÀO TỪNG KHOẢN ----------------
   Khoản có gắn mục (chuyển bảo lưu Hình / GPLX) vào đúng mục; phần còn lại theo thứ tự duyệt HS → LT → Hình → GPLX */
function allocPays(r){
  const keys = FEE_ORDER.filter(k => r.items[k]), due = {}, paid = {}, bl = {};
  keys.forEach(k => { due[k] = r.items[k]; paid[k] = 0; bl[k] = 0; });
  let adj = r.adjust || 0; for (const k of keys.slice().reverse()) { const d = Math.min(adj, due[k]); due[k] -= d; adj -= d; }
  let pool = 0;
  for (const p of S.pays) { if (p.regId !== r.id) continue;
    if (p.item && due[p.item] != null && p.amount > 0) { const a = Math.min(p.amount, due[p.item] - paid[p.item]); paid[p.item] += a; if (p.method === 'BL' && !holdCredit(p.creditId)) bl[p.item] += a; pool += p.amount - a; } else pool += p.amount; }
  for (const k of keys) { const a = Math.max(0, Math.min(pool, due[k] - paid[k])); paid[k] += a; pool -= a; }
  return { keys, due, paid, bl, extra: Math.max(0, pool) };
}

/* ---------------- TIỀN BẢO LƯU (VẮNG / TRƯỢT) ----------------
   Quy định của trung tâm:
   · Lệ phí LT (60k) và phí duyệt hồ sơ (50k): KHÔNG hoàn, KHÔNG bảo lưu.
   · Lệ phí Hình (70k): chỉ bảo lưu khi VẮNG CẢ 2 PHẦN, hoặc TRƯỢT LÝ THUYẾT ở đợt thi sau 25/07/2026 (thi tuần tự nên không được thi Hình).
     Đạt LT (hoặc chỉ đăng ký Hình) mà vắng Hình → không bảo lưu.
   · Phí thẻ GPLX (115k) đã nộp: bảo lưu cho tới khi thi đạt (vắng hay trượt đều giữ).
   Tiền ở đợt cũ đã bàn giao cho công ty → đợt sau chỉ thu phần học viên phải đóng thêm. */
const creditsOf = cccd => (S.credits || []).filter(c => c.cccd === cccd && c.status === 'open');
const creditLeft = (c, k) => Math.max(0, (c.items[k] || 0) - c.uses.filter(u => u.item === k).reduce((a, u) => a + u.amount, 0));
const creditTotalLeft = c => Object.keys(c.items).reduce((a, k) => a + creditLeft(c, k), 0);
const attemptAt = (cccd, date) => { const p = H.people.get(cccd); return p && p.attempts.find(a => a.date === date); };
const SEQ_FROM = () => S.cfg.seqDate || '2026-07-25'; /* thi tuần tự áp dụng cho đợt SAU ngày này */
function creditPlan(r, a){
  if (!a || a.kq === 'D') return null;
  const al = allocPays(r), items = {}, hTaken = a.h === 'D' || a.h === 'T', why = [];
  if (al.paid.H && !hTaken) {
    if (a.lt === 'V') { items.H = al.paid.H; why.push('vắng cả LT và Hình'); }
    else if (a.lt === 'T' && r.examDate > SEQ_FROM()) { items.H = al.paid.H; why.push('trượt LT nên chưa được thi Hình'); }
  }
  if (al.paid.GPLX115) { items.GPLX115 = al.paid.GPLX115; why.push('chưa đạt, giữ phí thẻ GPLX'); }
  return Object.keys(items).length ? { items, reason: `${C.RLABEL[a.lt] || '–'} LT / ${C.RLABEL[a.h] || '–'} Hình: ${why.join('; ')}` } : null;
}
function syncCredits(){
  S.credits = S.credits || []; const made = [];
  if (S.cfg.absentAsFail === false) return made; /* quy tắc "không thu lại phần vắng" đã chuyển lệ phí sẵn */
  /* Khoản tạo theo quy định cũ (v3.6.0) mà chưa dùng: tính lại theo quy định mới */
  for (const c of S.credits.slice()) { if (c.rule === 2 || c.status !== 'open' || !c.fromReg || c.manual) continue;
    const r = S.regs.find(x => x.id === c.fromReg), pl = r && creditPlan(r, attemptAt(r.cccd, r.examDate)), used = {};
    c.uses.forEach(u => used[u.item] = (used[u.item] || 0) + u.amount);
    const items = Object.assign({}, (pl || {}).items || {}); for (const [k, v] of Object.entries(used)) items[k] = Math.max(items[k] || 0, v);
    if (JSON.stringify(items) !== JSON.stringify(c.items)) logA('Tính lại tiền bảo lưu theo quy định mới', c.cccd, c.name, `${Object.entries(c.items).map(([k, v]) => ITEM[k] + ' ' + money(v)).join(', ')} → ${Object.entries(items).map(([k, v]) => ITEM[k] + ' ' + money(v)).join(', ') || 'không bảo lưu'}`);
    if (!Object.keys(items).length) { S.credits.splice(S.credits.indexOf(c), 1); continue; }
    c.items = items; c.reason = pl ? pl.reason : c.reason; c.rule = 2; }
  for (const r of S.regs) {
    if (r.kind !== 'lai' || !r.examDate) continue;
    const id = 'cr_' + r.id; if (S.credits.some(c => c.id === id)) continue;
    const pl = creditPlan(r, attemptAt(r.cccd, r.examDate)); if (!pl) continue;
    const c = { id, cccd: r.cccd, name: r.name, fromReg: r.id, fromExam: r.examDate, items: pl.items, uses: [], status: 'open', reason: pl.reason, rule: 2, createdAt: nowISO(), by: curUser() || 'tự động' };
    S.credits.push(c); made.push(c);
    logA('Bảo lưu tiền', r.cccd, r.name, `đợt ${fd(r.examDate)}: ${Object.entries(pl.items).map(([k, v]) => ITEM[k] + ' ' + money(v)).join(', ')} · ${pl.reason} (LT và phí duyệt hồ sơ không hoàn)`);
  }
  return made;
}
/* Trừ tiền bảo lưu vào đăng ký mới (đúng khoản Hình / GPLX, hoặc mọi khoản nếu là bảo lưu toàn bộ) */
function applyCredits(r, quiet){
  let total = 0; if (!r || r.cancelled) return 0;
  for (const c of creditsOf(r.cccd)) for (const k of Object.keys(c.items)) {
    if (!r.items[k]) continue; const al = allocPays(r), need = (al.due[k] || 0) - (al.paid[k] || 0), amt = Math.min(creditLeft(c, k), need);
    if (amt <= 0) continue;
    const p = addPay({ regId: r.id, cccd: r.cccd, date: todayISO(), amount: amt, method: 'BL', item: k, creditId: c.id, note: `Chuyển bảo lưu ${ITEM[k]} từ đợt ${fd(c.fromExam)}` });
    c.uses.push({ regId: r.id, item: k, amount: amt, payId: p.id, at: nowISO() }); total += amt;
    if (!creditTotalLeft(c)) c.status = 'used';
    logA('Dùng tiền bảo lưu', r.cccd, r.name, `${p.no} · ${ITEM[k]} ${money(amt)} từ đợt ${fd(c.fromExam)} → đợt ${fd(r.examDate)}`);
  }
  if (total && !quiet) toast(`Đã trừ tiền bảo lưu ${money(total)} đ`);
  return total;
}
window.useCredit = regId => { const r = S.regs.find(x => x.id === regId); if (!r) return;
  const rows = []; for (const c of creditsOf(r.cccd)) for (const k of Object.keys(c.items)) { const left = creditLeft(c, k); if (left) rows.push({ c, k, left, has: !!r.items[k] }); }
  if (!rows.length) return toast('Học viên không còn tiền bảo lưu');
  dialog(`<h2>Trừ tiền bảo lưu · ${esc(r.name)}</h2><p class="small">Đăng ký: ${esc(partsLbl(r))} · đợt ${fd(r.examDate)} · còn phải nộp ${money(regTotals(r).left)} đ</p>
    <table><tr><th></th><th>Khoản bảo lưu</th><th>Từ đợt</th><th class="num">Còn</th><th>Đăng ký này</th></tr>${rows.map((x, i) => `<tr><td><input type="checkbox" class="cuK" data-i="${i}" ${x.has ? 'checked' : ''}></td><td>${ITEM[x.k]}</td><td class="mono">${fd(x.c.fromExam)}</td><td class="num">${money(x.left)}</td><td class="small">${x.has ? 'đang thu khoản này → trừ vào' : '<span class="r-T">chưa thu khoản này</span> → thêm khoản (vd: đã đạt LT, nay thi Hình) rồi trừ'}</td></tr>`).join('')}</table>
    <p class="small muted">Chỉ tick khoản chưa thu khi học viên thật sự phải nộp khoản đó ở đợt này (ví dụ đã đạt lý thuyết, nay thi Hình).</p>`, () => {
    let n = 0; for (const cb of document.querySelectorAll('.cuK:checked')) { const x = rows[+cb.dataset.i];
      if (!r.items[x.k]) { r.items[x.k] = x.left; r.extra = r.extra || {}; r.extra[x.k] = (r.extra[x.k] || 0) + x.left; r.extraNote = ((r.extraNote || '') + ' chuyển bảo lưu ' + ITEM[x.k]).trim(); logA('Thêm khoản để trừ bảo lưu', r.cccd, r.name, `${ITEM[x.k]} ${money(x.left)}`); } }
    n = applyCredits(r); if (!n) return toast('Không trừ được khoản nào'); save(); renderAll(); if (curId === r.cccd) showPerson(r.cccd); }, 'Trừ tiền bảo lưu'); };
window.refundCredit = id => requireRole('ketoan', 'Hoàn tiền bảo lưu', () => { const c = S.credits.find(x => x.id === id), left = creditTotalLeft(c), src = S.regs.find(r => r.id === c.fromReg);
  if (!left) return toast('Khoản này đã dùng hết');
  dialog(`<h2>Hoàn tiền bảo lưu · ${esc(c.name)}</h2><p>Còn bảo lưu <b>${money(left)} đ</b> (${Object.keys(c.items).map(k => ITEM[k] + ' ' + money(creditLeft(c, k))).join(', ')}) từ đợt ${fd(c.fromExam)}.</p><div class="row">${methodHtml('cr')}</div><label class="f" style="margin-top:8px">Lý do<input id="crWhy" value="Học viên không thi nữa, hoàn tiền bảo lưu"></label>`, () => {
    const mt = readMethod('cr'); if (!mt) return; if (!src) return blockMsg('Không tìm thấy đăng ký gốc', '<p>Đăng ký gốc đã bị xoá, không ghi được phiếu chi.</p>');
    const p = addPay({ regId: src.id, cccd: c.cccd, date: todayISO(), amount: -left, method: mt.method, txn: mt.txn, note: 'Hoàn tiền bảo lưu: ' + $('#crWhy').value });
    c.status = 'refunded'; c.refund = { payId: p.id, at: nowISO(), by: curUser(), amount: left, why: $('#crWhy').value };
    logA('Hoàn tiền bảo lưu', c.cccd, c.name, `${p.no} · ${money(left)} đ`); save(); renderAll(); toast('Đã ghi phiếu chi ' + p.no); }, 'Ghi phiếu chi'); });
window.voidCredit = id => requireAdmin('Huỷ khoản bảo lưu', () => { const c = S.credits.find(x => x.id === id);
  dialog(`<h2>Huỷ khoản bảo lưu?</h2><p>${esc(c.name)} · còn ${money(creditTotalLeft(c))} đ. Tiền đã thu vẫn giữ nguyên ở đăng ký gốc, chỉ không còn được trừ vào đợt sau.</p><label class="f">Lý do<input id="cvWhy"></label>`, () => {
    const why = $('#cvWhy').value.trim(); if (why.length < 3) return blockMsg('Chưa ghi lý do', ''); c.status = 'void'; c.voided = { at: nowISO(), by: curUser(), why }; logA('Huỷ khoản bảo lưu', c.cccd, c.name, why); save(); renderAll(); }, 'Huỷ bảo lưu'); });
/* Đăng ký có kết quả "Không có tên" mà đã nộp tiền → chờ quyết định */
const pendingMoney = () => S.regs.filter(r => r.kind === 'lai' && !r.moneyAction && examOutcome(r).k === 'none' && regTotals(r).paid > 0);
window.moneyAction = (regId, type) => { const r = S.regs.find(x => x.id === regId), t = regTotals(r);
  if (type === 'credit') return requireRole('ketoan', 'Bảo lưu toàn bộ tiền đã nộp', () => { const al = allocPays(r), items = {}; for (const k of al.keys) if (al.paid[k]) items[k] = al.paid[k];
    S.credits.push({ id: 'cr_' + r.id, cccd: r.cccd, name: r.name, fromReg: r.id, fromExam: r.examDate, items, uses: [], status: 'open', reason: 'Không có tên trong kết quả', manual: true, rule: 2, createdAt: nowISO(), by: curUser() });
    r.moneyAction = { type, at: nowISO(), by: curUser() }; logA('Bảo lưu toàn bộ tiền (không có tên)', r.cccd, r.name, money(t.paid)); save(); renderAll(); });
  if (type === 'refund') return refundDlg(r.id);
  if (type === 'keep') return dialog(`<h2>Giữ, không xử lý tiền?</h2><p>${esc(r.name)} · đã nộp ${money(t.paid)} đ · đợt ${fd(r.examDate)}</p><label class="f">Ghi chú<input id="maWhy"></label>`, () => { r.moneyAction = { type, at: nowISO(), by: curUser(), note: $('#maWhy').value }; logA('Giữ tiền, không xử lý', r.cccd, r.name, $('#maWhy').value); save(); renderAll(); }, 'Xác nhận');
};
function renderCredits(){
  const el = $('#crTable'); if (!el) return;
  const all = (S.credits || []).slice().sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.createdAt.localeCompare(a.createdAt));
  const open = all.filter(c => c.status === 'open'), sum = open.reduce((a, c) => a + creditTotalLeft(c), 0);
  $('#crSum').innerHTML = `<b>${open.length}</b> học viên đang có tiền bảo lưu, tổng <b>${money(sum)} đ</b>. Quy định: LT ${money(S.cfg.prices.LT)} và phí duyệt ${money(S.cfg.prices.DUYET)} không hoàn; lệ phí Hình ${money(S.cfg.prices.H)} chỉ bảo lưu khi vắng cả 2 phần hoặc trượt LT (đợt sau ${fd(SEQ_FROM())}); phí thẻ GPLX ${money(S.cfg.prices.GPLX)} đã nộp giữ đến khi thi đạt. Đợt sau chỉ thu phần học viên đóng thêm.`;
  el.innerHTML = all.length ? `<table><tr><th>Học viên</th><th>CCCD</th><th>Từ đợt</th><th>Lý do</th><th class="num">Bảo lưu</th><th class="num">Đã dùng</th><th class="num">Còn lại</th><th>Tình trạng</th><th></th></tr>${all.map(c => { const tot = Object.values(c.items).reduce((a, b) => a + b, 0), left = creditTotalLeft(c), ar = activeReg(c.cccd);
    return `<tr class="${c.status === 'void' ? 'kdel' : ''}"><td><a href="#" data-q="${c.cccd}">${esc(c.name)}</a></td><td class="mono">${esc(mask(c.cccd))}</td><td class="mono">${fd(c.fromExam)}</td><td class="small">${esc(c.reason || '')}<div class="muted">${Object.entries(c.items).map(([k, v]) => ITEM[k] + ' ' + money(v)).join(' · ')}</div></td><td class="num">${money(tot)}</td><td class="num">${money(tot - left)}</td><td class="num"><b>${money(left)}</b></td>
      <td>${c.status === 'open' ? '<span class="pill p-part">Đang bảo lưu</span>' : c.status === 'used' ? '<span class="pill p-paid">Đã dùng hết</span>' : c.status === 'refunded' ? '<span class="pill p-cxl">Đã hoàn</span>' : c.status === 'passed' ? `<span class="pill p-paid">Đã thi đạt ${fd(c.passed)}</span>` : '<span class="pill p-due">Đã huỷ</span>'}${c.uses.length ? `<div class="small muted">${c.uses.map(u => { const r = S.regs.find(x => x.id === u.regId); return `→ đợt ${fd(r && r.examDate)} ${ITEM[u.item]} ${money(u.amount)}`; }).join('<br>')}</div>` : ''}</td>
      <td class="act">${c.status === 'open' ? `${ar && ar.id !== c.fromReg ? `<button class="b s p" onclick="useCredit('${ar.id}')">Trừ vào đợt ${fd(ar.examDate)}</button>` : ''}<button class="b s" onclick="refundCredit('${c.id}')">Hoàn tiền</button><button class="b s" onclick="voidCredit('${c.id}')">Huỷ</button>` : ''}</td></tr>`; }).join('')}</table>` : '<div class="empty">Chưa có khoản bảo lưu nào. Tool tự tạo khi nạp kết quả: người vắng cả 2 phần / trượt LT đã nộp lệ phí Hình, người chưa đạt đã nộp phí thẻ GPLX.</div>';
  const pm = pendingMoney();
  $('#pmTable').innerHTML = pm.length ? `<div class="alert" style="margin-bottom:8px">${pm.length} người đã đăng ký, đã nộp tiền nhưng <b>không có tên</b> trong file kết quả của Hội đồng (bị loại hồ sơ, sai đợt…). Chọn cách xử lý tiền cho từng người.</div><table><tr><th>Học viên</th><th>Đợt</th><th class="num">Đã nộp</th><th></th></tr>${pm.map(r => `<tr><td><a href="#" data-q="${r.cccd}">${esc(r.name)}</a></td><td class="mono">${fd(r.examDate)}</td><td class="num">${money(regTotals(r).paid)}</td><td class="act"><button class="b s p" onclick="moneyAction('${r.id}','credit')">Bảo lưu toàn bộ sang đợt sau</button><button class="b s" onclick="moneyAction('${r.id}','refund')">Hoàn tiền</button><button class="b s" onclick="moneyAction('${r.id}','keep')">Giữ, không xử lý</button></td></tr>`).join('')}</table>` : '<div class="empty">Không có khoản tiền nào cần xử lý.</div>';
}
document.addEventListener('click', e => { const a = e.target.closest('#crTable a[data-q], #pmTable a[data-q]'); if (a) { e.preventDefault(); switchTab('quay'); $('#q').value = a.dataset.q; showPerson(a.dataset.q); } });

/* ---------------- 1. CHUYỂN TRƯỢT / VẮNG SANG ĐỢT MỚI ---------------- */
function transferPlan(from, to, kinds, regDate){
  const out = [];
  for (const r of S.regs) {
    if (r.kind !== 'lai' || r.cancelled || r.examDate !== from) continue;
    const o = examOutcome(r); if (!kinds.includes(o.k)) continue;
    const x = { r, o, ok: false, why: '' }, ev = H.ev.get(r.cccd);
    if (!ev) x.why = 'Không có trong dữ liệu sát hạch';
    else if (ev.status === 'DAT') x.why = 'Đã đạt ở kỳ sau';
    else if (withdrawnOf(r.cccd)) x.why = 'Đã rút hồ sơ';
    else if (activeReg(r.cccd)) x.why = 'Đã có đăng ký ở ' + regWhere(activeReg(r.cccd));
    else { const e2 = evalFor(r.cccd, to);
      if (e2.status === 'DAT') x.why = 'Tại đợt mới không cần thi lại';
      else if (e2.uncertain && e2.uncertain.length) x.why = 'Không rõ ngày đạt gốc → đăng ký từng người ở Quầy';
      else { const f = C.fee(e2, S.cfg, regDate); x.ok = true; x.need = e2.need; x.fee = f.total; x.items = f.items;
        x.credit = creditsOf(r.cccd).reduce((a, c) => a + Object.keys(c.items).filter(k => f.items[k]).reduce((s, k) => s + Math.min(creditLeft(c, k), f.items[k]), 0), 0);
        x.hold = creditsOf(r.cccd).reduce((a, c) => a + creditTotalLeft(c), 0) - x.credit; } }
    out.push(x);
  }
  return out.sort((a, b) => (b.ok - a.ok) || C.viNameCmp(a.r.name, b.r.name));
}
window.transferDlg = from0 => {
  const doneDots = dotsSorted().filter(o => dotDone(o.date) && S.regs.some(r => r.kind === 'lai' && r.examDate === o.date)).map(o => o.date).reverse();
  if (!doneDots.length) return blockMsg('Chưa có đợt nào có kết quả', '<p>Nạp file kết quả sát hạch của đợt đã thi trước (Dữ liệu &amp; cài đặt).</p>');
  const from = doneDots.includes(from0) ? from0 : doneDots[0], to = regDot() || defaultDot();
  if (!to) return blockMsg('Chưa có đợt thi sắp tới', '<p>Thêm đợt mới ở tab Đợt thi trước.</p>');
  dialog(`<h2>Chuyển người Trượt / Vắng sang đợt mới</h2>
    <div class="row"><label class="f">Từ đợt (đã có kết quả)<select id="trFrom">${doneDots.map(d => `<option value="${d}"${d === from ? ' selected' : ''}>${esc(dotLabel(d))}</option>`).join('')}</select></label>
      <label class="f">Sang đợt${dotSelect('trTo', to, true)}</label><label class="f">Ngày đăng ký<input type="date" id="trReg" value="${todayISO()}"></label></div>
    <div class="chips" style="margin-top:8px"><label class="chip"><input type="checkbox" class="trK" value="T" checked> Trượt</label><label class="chip"><input type="checkbox" class="trK" value="V" checked> Vắng</label><label class="chip"><input type="checkbox" class="trK" value="none"> Không có tên trong KQ</label></div>
    <div id="trPrev" class="tw" style="margin-top:10px;max-height:46vh"></div>
    <p class="small muted">Phần thi và lệ phí được tính lại theo lần thi mới nhất và ngày thi của đợt mới. Tiền bảo lưu tự trừ vào khoản Hình / thẻ GPLX nếu đợt mới có thu; học viên chỉ đóng phần thêm. Đăng ký mới ở trạng thái chưa nộp, thu tiền sau.</p>`, () => {
    const plan = transferPlan($('#trFrom').value, $('#trTo').value, [...document.querySelectorAll('.trK:checked')].map(i => i.value), $('#trReg').value).filter(x => x.ok);
    if (!plan.length) return toast('Không có ai để chuyển');
    if (capBlock($('#trTo').value, plan.length)) return;
    let n = 0, sum = 0, cr = 0; const made = [];
    for (const x of plan) { const r = makeRetake(x.r.cccd, $('#trReg').value, $('#trTo').value, `Chuyển từ đợt ${fd(x.r.examDate)} (${x.o.l})`, x.r.phone || phoneOf(x.r.cccd), ''); if (!r) continue; n++; cr += r.creditApplied || 0; sum += regTotals(r).due; made.push(r); }
    setTimeout(() => capNotice($('#trTo').value), 0);
    rememberDot($('#trTo').value);
    logA('Chuyển Trượt/Vắng sang đợt mới', '', '', `${n} người · đợt ${fd($('#trFrom').value)} → ${fd($('#trTo').value)} · phải thu ${money(sum)}${cr ? ' · trừ bảo lưu ' + money(cr) : ''}`);
    save(); renderAll();
    dialog(`<h2>Đã chuyển ${n} người sang đợt ${fd($('#trTo').value)}</h2><p>Tổng phải thu <b>${money(sum)} đ</b>${cr ? `, đã trừ tiền bảo lưu <b>${money(cr)} đ</b>` : ''}. Tất cả đang ở trạng thái chưa nộp đủ.</p><p class="small">Bước tiếp theo: gửi tin nhắn nhắc nộp tiền và lịch thi cho họ.</p>`, () => msgDlg(made.map(r => r.id), 'no'), 'Tạo tin nhắn nhắc nộp tiền');
  }, 'Chuyển sang đợt mới');
  const prev = () => { const plan = transferPlan($('#trFrom').value, $('#trTo').value, [...document.querySelectorAll('.trK:checked')].map(i => i.value), $('#trReg').value), ok = plan.filter(x => x.ok);
    $('#trPrev').innerHTML = capLine($('#trTo').value, ok.length) + `<div class="small" style="margin-bottom:6px"><b>${ok.length}</b> người sẽ được chuyển · phải thu ${money(ok.reduce((a, x) => a + x.fee, 0))} đ${ok.some(x => x.credit) ? ` · trừ bảo lưu ${money(ok.reduce((a, x) => a + x.credit, 0))} đ` : ''}${plan.length - ok.length ? ` · bỏ qua ${plan.length - ok.length}` : ''}</div>
      <table><tr><th>Họ tên</th><th>KQ đợt cũ</th><th>Thi lại</th><th class="num">Lệ phí</th><th class="num">Trừ bảo lưu</th><th>Ghi chú</th></tr>${plan.map(x => `<tr class="${x.ok ? '' : 'kdel'}"><td>${esc(x.r.name)}</td><td>${esc(x.o.l)}</td><td>${x.ok ? ndLabel(x.need) : ''}</td><td class="num">${x.ok ? money(x.fee) : ''}</td><td class="num">${x.credit ? money(x.credit) : ''}</td><td class="small">${esc(x.why)}${x.hold ? `${x.why ? ' · ' : ''}giữ bảo lưu ${money(x.hold)} (Hình trừ khi thi Hình; thẻ GPLX giữ đến khi đạt)` : ''}</td></tr>`).join('')}</table>`; };
  ['trFrom', 'trTo', 'trReg'].forEach(i => $('#' + i).addEventListener('input', prev)); document.querySelectorAll('.trK').forEach(i => i.addEventListener('change', prev)); prev();
};

/* ---------------- 8. TÓM TẮT SAU KHI NẠP KẾT QUẢ ---------------- */
function afterResultsLoaded(dates){
  const made = syncCredits(); if (made.length) save();
  const rows = dates.filter(d => S.regs.some(r => r.kind === 'lai' && r.examDate === d)).sort().map(d => { const rs = S.regs.filter(r => r.kind === 'lai' && !r.cancelled && r.examDate === d), cnt = { D: 0, T: 0, V: 0, none: 0 };
    rs.forEach(r => { const k = examOutcome(r).k; if (cnt[k] != null) cnt[k]++; }); const cr = made.filter(c => c.fromExam === d); return { d, n: rs.length, ...cnt, crN: cr.length, crSum: cr.reduce((a, c) => a + creditTotalLeft(c), 0) }; });
  if (!rows.length) return;
  const pm = pendingMoney().filter(r => dates.includes(r.examDate)).length;
  dialog(`<h2>Kết quả các đợt vừa nạp</h2><div class="tw"><table><tr><th>Đợt</th><th class="num">Đăng ký</th><th class="num">Đạt</th><th class="num">Trượt</th><th class="num">Vắng</th><th class="num">Không có tên</th><th class="num">Tỷ lệ đạt</th><th class="num">Tiền bảo lưu</th></tr>${rows.map(x => `<tr><td>${esc(dotLabel(x.d))}</td><td class="num">${x.n}</td><td class="num r-D">${x.D}</td><td class="num r-T">${x.T}</td><td class="num">${x.V}</td><td class="num">${x.none}</td><td class="num">${x.n ? (x.D / x.n * 100).toFixed(1) + '%' : ''}</td><td class="num">${x.crN ? x.crN + ' người · ' + money(x.crSum) : ''}</td></tr>`).join('')}</table></div>
    ${made.length ? `<p class="small">Đã tự bảo lưu tiền cho <b>${made.length}</b> người (Hình: vắng cả 2 phần / trượt LT; thẻ GPLX: chưa đạt; LT và phí duyệt không hoàn). Xem ở tab Sổ thu → Tiền bảo lưu.</p>` : ''}
    ${pm ? `<div class="alert">${pm} người không có tên trong kết quả nhưng đã nộp tiền: xử lý ở tab Sổ thu → Tiền cần xử lý.</div>` : ''}
    <p class="small muted">Bấm nút bên dưới để đăng ký luôn người Trượt / Vắng vào đợt tiếp theo.</p>`, () => transferDlg(rows[rows.length - 1].d), 'Chuyển Trượt/Vắng sang đợt mới');
}
function kythiTodo(){
  const out = [];
  for (const o of dotsSorted().filter(o => dotDone(o.date))) { const n = S.regs.filter(r => r.kind === 'lai' && !r.cancelled && r.examDate === o.date && ['T', 'V'].includes(examOutcome(r).k) && !activeReg(r.cccd) && !withdrawnOf(r.cccd) && (H.ev.get(r.cccd) || {}).status !== 'DAT').length;
    if (n && o.date >= addDays(todayISO(), -120)) out.push(['warn', `${n} người trượt/vắng đợt ${fd(o.date)} chưa đăng ký lại`, 'tl']); }
  const pm = pendingMoney().length; if (pm) out.push(['bad', `${pm} khoản tiền của người không có tên trong kết quả chưa xử lý`, 'thu']);
  const cr = (S.credits || []).filter(c => c.status === 'open'); if (cr.length) out.push(['warn', `${cr.length} học viên đang có tiền bảo lưu (${money(cr.reduce((a, c) => a + creditTotalLeft(c), 0))} đ)`, 'thu']);
  return out;
}
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

/* ---------------- 4. ĐỐI CHIẾU SAO KÊ NGÂN HÀNG ---------------- */
let skRows = [];
const skNum = v => { if (typeof v === 'number') return v; const s = String(v ?? '').replace(/\s/g, ''); if (!s) return 0; const neg = /^-|\(.*\)/.test(s); const n = +s.replace(/[^\d,.]/g, '').replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.'); return neg ? -n : n || 0; };
function skDate(v){
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5); return d.toISOString().slice(0, 10); }
  const m = String(v || '').match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  const m2 = String(v || '').match(/(\d{4})-(\d{2})-(\d{2})/); return m2 ? m2[0] : '';
}
function parseStatement(rows){
  let hr = -1, col = {};
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const r = (rows[i] || []).map(x => fold(String(x ?? ''))), f = re => r.findIndex(x => re.test(x));
    const c = { date: f(/ngay (giao dich|gd|hach toan|thuc hien)|^ngay$|thoi gian|transaction date|^date/), desc: f(/noi dung|mo ta|dien giai|chi tiet|description|remark/), credit: f(/ghi co|so tien co|tien vao|^co$|credit/), debit: f(/ghi no|so tien no|tien ra|^no$|debit/), amount: f(/^so tien( giao dich)?$|^amount$/), ref: f(/so tham chieu|so giao dich|ma giao dich|so but toan|so ct|reference|ref/) };
    if (c.date >= 0 && c.desc >= 0 && (c.credit >= 0 || c.amount >= 0)) { hr = i; col = c; break; }
  }
  if (hr < 0) return { ok: false, err: 'Không tìm thấy dòng tiêu đề (cần có cột Ngày, Nội dung/Mô tả và Ghi có/Số tiền)' };
  const tx = [];
  for (let i = hr + 1; i < rows.length; i++) { const r = rows[i] || []; const date = skDate(r[col.date]), desc = C.norm(r[col.desc]);
    let amt = col.credit >= 0 ? skNum(r[col.credit]) : skNum(r[col.amount]); if (col.credit < 0 && col.debit >= 0 && skNum(r[col.debit])) amt = -Math.abs(skNum(r[col.debit]));
    if (!date || !desc || !(amt > 0)) continue;
    tx.push({ i, date, desc, amount: Math.round(amt), ref: C.norm(col.ref >= 0 ? r[col.ref] : '') || `${date}|${amt}|${desc.slice(0, 40)}` }); }
  return { ok: true, tx, header: hr };
}
function skMatch(t){
  const known = new Set(S.pays.filter(p => p.txn).map(p => p.txn));
  if (known.has(t.ref)) return { st: 'done', why: 'Đã ghi thu trước đó (trùng mã giao dịch)' };
  const ids = [...new Set((t.desc.match(/\d{12}/g) || []).concat((t.desc.match(/(?<!\d)\d{11}(?!\d)/g) || []).map(x => '0' + x)))];
  let cands = []; for (const id of ids) cands.push(...S.regs.filter(r => r.cccd === id && !r.cancelled && regTotals(r).left > 0));
  if (!cands.length) { const ph = (t.desc.match(/0\d{9}/g) || []); for (const p of ph) cands.push(...S.regs.filter(r => !r.cancelled && regTotals(r).left > 0 && (r.phone || phoneOf(r.cccd)) === p)); }
  if (!cands.length) return { st: 'none', why: ids.length ? 'Có CCCD ' + ids.join(', ') + ' nhưng không còn khoản nào phải thu' : 'Không thấy CCCD / SĐT trong nội dung' };
  if (cands.length > 1) { const dm = (t.desc.match(/\b(\d{4})\b/g) || []); const pick = cands.filter(r => dm.includes(ddmm(r.examDate))); if (pick.length === 1) cands = pick; }
  if (cands.length > 1) return { st: 'multi', cands, why: 'Học viên có nhiều khoản phải thu, chọn đúng đăng ký' };
  const r = cands[0], left = regTotals(r).left;
  if (t.amount > left) return { st: 'over', reg: r, why: `Chuyển ${money(t.amount)} > còn nợ ${money(left)}: ghi ${money(left)}, phần dư xử lý tay` };
  return { st: 'ok', reg: r, why: t.amount < left ? `Nộp một phần, còn nợ ${money(left - t.amount)}` : 'Khớp đủ' };
}
async function skLoad(file){
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, raw: true });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
  const res = parseStatement(rows); if (!res.ok) { $('#skOut').innerHTML = `<div class="alert bad">${esc(res.err)}</div>`; return; }
  skRows = res.tx.map(t => Object.assign(t, skMatch(t), { pick: null }));
  skRows.forEach(x => { if (x.st === 'ok' || x.st === 'over') x.pick = x.reg.id; });
  logA('Nạp sao kê ngân hàng', '', '', `${file.name}: ${skRows.length} giao dịch tiền vào`); save(); skRender(file.name);
}
function skRender(name){
  const c = s => skRows.filter(x => x.st === s).length, sel = skRows.filter(x => x.pick && x.st !== 'done');
  $('#skOut').innerHTML = `<div class="kpis" style="margin:8px 0"><div class="kpi ok"><span>Khớp</span><b>${c('ok') + c('over')}</b></div><div class="kpi warn"><span>Cần chọn</span><b>${c('multi')}</b></div><div class="kpi bad"><span>Không khớp</span><b>${c('none')}</b></div><div class="kpi"><span>Đã ghi trước đó</span><b>${c('done')}</b></div><div class="kpi ok"><span>Sẽ ghi thu</span><b>${money(sel.reduce((a, x) => a + Math.min(x.amount, regTotals(S.regs.find(r => r.id === x.pick)).left), 0))}</b></div></div>
    <div class="tw" style="max-height:60vh"><table><tr><th></th><th>Ngày</th><th>Mã GD</th><th>Nội dung chuyển khoản</th><th class="num">Số tiền</th><th>Học viên / đăng ký</th><th>Ghi chú</th></tr>${skRows.map((x, i) => `<tr class="${x.st === 'done' ? 'kdel' : ''}"><td>${x.st === 'done' ? '' : `<input type="checkbox" data-sk="${i}" ${x.pick ? 'checked' : ''} ${x.st === 'none' && !x.pick ? 'disabled' : ''}>`}</td><td class="mono">${fd(x.date)}</td><td class="mono small">${esc(x.ref)}</td><td class="small" style="white-space:normal;min-width:240px">${esc(x.desc)}</td><td class="num"><b>${money(x.amount)}</b></td>
      <td>${x.st === 'multi' ? `<select data-skp="${i}"><option value="">— chọn —</option>${x.cands.map(r => `<option value="${r.id}"${x.pick === r.id ? ' selected' : ''}>${esc(r.name)} · đợt ${fd(r.examDate)} · còn ${money(regTotals(r).left)}</option>`).join('')}</select>` : x.reg ? `${esc(x.reg.name)}<div class="small muted">${esc(partsLbl(x.reg))} · đợt ${fd(x.reg.examDate)} · còn ${money(regTotals(x.reg).left)}</div>` : x.st === 'none' ? `<button class="b s" data-skm="${i}">Chọn học viên…</button>` : ''}</td>
      <td class="small ${x.st === 'ok' ? 'r-D' : x.st === 'done' ? 'muted' : 'r-T'}">${esc(x.why)}</td></tr>`).join('')}</table></div>
    <div class="row" style="margin-top:10px"><button class="b p" id="skGo">Ghi thu ${sel.length} giao dịch đã chọn</button><button class="b" id="skExp">Xuất bảng đối chiếu (Excel)</button><span class="small muted">${esc(name || '')}</span></div>`;
  $('#skGo').onclick = skCommit; $('#skExp').onclick = skExport;
}
$('#skFile').onchange = e => { const f = e.target.files[0]; if (f) skLoad(f); e.target.value = ''; };
$('#skOut').addEventListener('change', e => { const cb = e.target.closest('[data-sk]'), sp = e.target.closest('[data-skp]');
  if (cb) { const x = skRows[+cb.dataset.sk]; x.pick = cb.checked ? (x.pick || (x.reg && x.reg.id) || null) : null; if (cb.checked && !x.pick) { cb.checked = false; toast('Chọn đăng ký trước'); } skRender(); }
  if (sp) { skRows[+sp.dataset.skp].pick = sp.value || null; skRender(); } });
$('#skOut').addEventListener('click', e => { const b = e.target.closest('[data-skm]'); if (!b) return; const x = skRows[+b.dataset.skm];
  const owe = S.regs.filter(r => !r.cancelled && regTotals(r).left > 0).sort((a, b) => C.viNameCmp(a.name, b.name));
  dialog(`<h2>Gán giao dịch cho học viên</h2><p class="small">${esc(x.desc)} · <b>${money(x.amount)} đ</b></p><label class="f">Học viên còn nợ<select id="skSel">${owe.map(r => `<option value="${r.id}">${esc(r.name)} · ${esc(r.cccd)} · đợt ${fd(r.examDate)} · còn ${money(regTotals(r).left)}</option>`).join('')}</select></label>`, () => { x.pick = $('#skSel').value; x.st = 'manual'; x.why = 'Gán tay'; skRender(); }, 'Gán'); });
function skCommit(){
  const sel = skRows.filter(x => x.pick && x.st !== 'done'); if (!sel.length) return toast('Chưa chọn giao dịch nào');
  requireRole('ketoan', `Ghi thu ${sel.length} giao dịch từ sao kê`, () => {
    let n = 0, sum = 0;
    for (const x of sel) { const r = S.regs.find(y => y.id === x.pick); if (!r) continue; const left = regTotals(r).left, amt = Math.min(x.amount, left); if (amt <= 0) continue;
      if (S.pays.some(p => p.txn === x.ref)) continue;
      const p = addPay({ regId: r.id, cccd: r.cccd, date: x.date > todayISO() ? todayISO() : x.date, amount: amt, method: 'CK', txn: x.ref, note: 'Sao kê NH: ' + x.desc.slice(0, 80) + (amt < x.amount ? ` (chuyển ${money(x.amount)}, dư ${money(x.amount - amt)})` : '') });
      logA('Thu tiền (sao kê)', r.cccd, r.name, `${p.no} · ${money(amt)} đ CK ${x.ref}`); n++; sum += amt; x.st = 'done'; x.why = 'Vừa ghi thu ' + p.no; }
    save(); renderAll(); skRender(); toast(`Đã ghi thu ${n} giao dịch, ${money(sum)} đ`);
  });
}
function skExport(){
  kWrite([['Doi chieu', kSheet('ĐỐI CHIẾU SAO KÊ NGÂN HÀNG', [`${bankLine()} · Lập ${fd(todayISO())}${curUser() ? ' · ' + curUser() : ''}`], [{ h: 'Ngày', w: 12, k: 'date' }, { h: 'Mã giao dịch', w: 18 }, { h: 'Nội dung', w: 50, wrap: 1 }, { h: 'Số tiền', w: 14, k: 'money' }, { h: 'Học viên', w: 26 }, { h: 'CCCD', w: 15, k: 'ctr' }, { h: 'Đợt', w: 12, k: 'date' }, { h: 'Kết quả', w: 40, wrap: 1 }],
    skRows.map(x => { const r = S.regs.find(y => y.id === (x.pick || (x.reg && x.reg.id))) || {}; return { c: [x.date, x.ref, x.desc, x.amount, r.name || '', r.cccd || '', r.examDate || '', x.why], color: { 7: x.st === 'none' || x.st === 'multi' ? 'A1261E' : undefined } }; })
    .concat([{ t: 't', c: ['', '', 'TỔNG TIỀN VÀO', skRows.reduce((a, x) => a + x.amount, 0), '', '', '', ''] }]), true), 8]], `DOI_CHIEU_SAO_KE_${todayISO()}.xlsx`);
}

/* ---------------- 5. GIẤY HẸN SÁT HẠCH (nửa A4, kèm QR nộp tiền đúng số còn nợ) ---------------- */
function henHtml(r){
  const t = regTotals(r), o = dotOf(r.examDate) || {}, ev = H.ev.get(r.cccd), al = allocPays(r), b = bankCfg();
  const nd = partsLbl(r).replace('LT → H', 'Lý thuyết (đạt rồi thi Hình)').replace('LT+H', 'Lý thuyết và Hình').replace(/^LT$/, 'Lý thuyết').replace(/^H$/, 'Hình');
  const bl = reservedDate(r);
  return `<div class="henpage"><div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:start"><div></div><div style="text-align:center;font-weight:bold;font-size:14px">${ORG}</div><div style="text-align:right;font-weight:bold">${ORG_SITE}</div></div>
    <div style="text-align:center;margin-top:3mm"><b style="font-size:17px">GIẤY HẸN SÁT HẠCH LẠI</b><br><i>Hạng A1 · Ngày lập ${fd(todayISO())}</i></div>
    <div style="display:flex;gap:5mm;margin-top:3mm"><div style="flex:1;min-width:0;line-height:1.6">
      Họ và tên: <b>${esc(r.name)}</b> &nbsp; Ngày sinh: ${esc(dobText(r.dob))}<br>CCCD: ${esc(r.cccd)}${r.phone || phoneOf(r.cccd) ? ' &nbsp; SĐT: ' + esc(r.phone || phoneOf(r.cccd)) : ''}<br>
      Nội dung sát hạch lại: <b>${esc(nd)}</b>${bl ? ` <i>(bảo lưu phần đã đạt ngày ${fd(bl)})</i>` : ''}<br>
      Ngày sát hạch: <b style="font-size:15px">${fd(r.examDate)}</b>${o.time ? ` &nbsp; Có mặt lúc: <b>${esc(o.time)}</b>` : ''}<br>
      Địa điểm: <b>${esc(o.place || S.cfg.henPlace || 'theo thông báo của Trung tâm')}</b><br>
      Mang theo: ${esc(S.cfg.henDocs || 'CCCD bản gốc; đến đúng giờ, trang phục gọn gàng')}<br>
      Lệ phí: ${al.keys.map(k => `${ITEM[k]} ${money(al.due[k])}`).join(' + ')} = <b>${money(t.due)} đ</b> · đã nộp ${money(t.paid)} đ · <b>${t.left ? 'CÒN PHẢI NỘP ' + money(t.left) + ' đ' : 'ĐÃ NỘP ĐỦ'}</b>
    </div>
    ${t.left ? `<div style="width:46mm;flex:none;text-align:center">${qrSvg(vietqr(t.left, payNote(r)), '44mm')}<div style="font-size:10.5px;line-height:1.3;margin-top:1mm">Quét để chuyển <b>${money(t.left)} đ</b><br>${esc(bankName(b.bin))} · ${esc(b.acc)}<br>${esc(b.owner)}<br>Nội dung: <b>${esc(qrNote(payNote(r)))}</b></div></div>` : ''}</div>
    <table style="width:100%;margin-top:3mm"><tr><td style="width:55%;font-size:11.5px"><i>Lệ phí lý thuyết và phí duyệt hồ sơ không hoàn. Lệ phí Hình chỉ bảo lưu khi vắng cả 2 phần hoặc trượt lý thuyết; phí thẻ GPLX đã nộp được giữ đến khi thi đạt.</i></td><td style="text-align:center"><b>Người lập</b><br><i>(Ký, ghi rõ họ tên)</i><div style="height:11mm"></div>${esc(curUser() || '')}</td></tr></table></div>`;
}
window.printHen = ids => { const regs = ids.map(id => S.regs.find(r => r.id === id)).filter(r => r && !r.cancelled); if (!regs.length) return toast('Không có đăng ký nào để in');
  regs.forEach(r => (r.henPrinted = r.henPrinted || []).push({ at: nowISO(), by: curUser() })); logA('In giấy hẹn sát hạch', '', '', `${regs.length} người`); save();
  printFull(regs.map(henHtml).join('')); };

/* ---------------- 6. TIN NHẮN HÀNG LOẠT ---------------- */
const MSG_TPL = {
  no: 'A1 CSHN thông báo: {TEN} đã đăng ký sát hạch lại {PHAN} ngày {DOT}. Lệ phí còn phải nộp {CONNO} đ. Chuyển khoản {NGANHANG} STK {STK} ({CHUTK}), nội dung: {NOIDUNG}. Hoặc nộp trực tiếp tại văn phòng Trung tâm. Xin cảm ơn!',
  lich: 'A1 CSHN thông báo: {TEN} sát hạch lại {PHAN} ngày {DOT}{GIO}{DIADIEM}. Vui lòng mang CCCD bản gốc và có mặt đúng giờ.{NHACNO}',
  kq: 'A1 CSHN thông báo: {TEN} chưa đạt / vắng kỳ sát hạch vừa qua. Trung tâm đã đăng ký cho anh/chị thi lại {PHAN} ngày {DOT}, lệ phí {PHAITHU} đ (còn phải nộp {CONNO} đ). Liên hệ văn phòng để xác nhận. Xin cảm ơn!'
};
function msgFill(tpl, r){ const t = regTotals(r), o = dotOf(r.examDate) || {}, b = bankCfg();
  const v = { TEN: r.name, PHAN: ndLabel(r.parts), DOT: fd(r.examDate), GIO: o.time ? ' lúc ' + o.time : '', DIADIEM: (o.place || S.cfg.henPlace) ? ' tại ' + (o.place || S.cfg.henPlace) : '', CONNO: money(t.left), PHAITHU: money(t.due), NGANHANG: bankName(b.bin), STK: b.acc, CHUTK: b.owner, NOIDUNG: qrNote(payNote(r)), SDT: r.phone || phoneOf(r.cccd), NHACNO: t.left ? ` Lệ phí còn phải nộp ${money(t.left)} đ, vui lòng nộp trước ngày thi.` : '' };
  return tpl.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m); }
window.msgDlg = (ids, kind) => { const regs = ids.map(id => S.regs.find(r => r.id === id)).filter(Boolean); if (!regs.length) return toast('Chưa chọn ai');
  dialog(`<h2>Tin nhắn cho ${regs.length} học viên</h2><div class="row"><label class="f">Mẫu<select id="msK"><option value="no">Nhắc nộp lệ phí</option><option value="lich">Nhắc lịch thi</option><option value="kq">Báo đã đăng ký thi lại</option></select></label><span class="small muted" style="flex:1">Chỗ trong ngoặc {…} tự điền: {TEN} {PHAN} {DOT} {GIO} {DIADIEM} {CONNO} {PHAITHU} {NGANHANG} {STK} {CHUTK} {NOIDUNG} {NHACNO}</span></div>
    <label class="f" style="margin-top:6px">Nội dung mẫu<textarea id="msT" rows="3"></textarea></label><div id="msL" class="tw" style="margin-top:8px;max-height:40vh"></div>
    <div class="row" style="margin-top:8px"><button type="button" class="b s" id="msCopy">Sao chép tất cả</button><button type="button" class="b s" id="msXls">Xuất Excel (SĐT + nội dung)</button><span class="small muted">Bấm “Ghi đã báo” để lưu vào lịch sử liên hệ từng người.</span></div>`, () => {
    regs.forEach(r => (S.contacts[r.cccd] = S.contacts[r.cccd] || []).push({ at: nowISO(), by: curUser(), result: 'Đã nhắn Zalo / SMS', note: $('#msK').selectedOptions[0].text, phone: (r.phone || phoneOf(r.cccd) || '').replace(/\D/g, '') }));
    logA('Gửi tin nhắn hàng loạt', '', '', `${regs.length} người · ${$('#msK').selectedOptions[0].text}`); save(); toast('Đã ghi lịch sử liên hệ cho ' + regs.length + ' người'); }, 'Ghi đã báo');
  const list = () => regs.map(r => ({ r, phone: r.phone || phoneOf(r.cccd), text: msgFill($('#msT').value, r) }));
  const draw = () => { $('#msL').innerHTML = `<table><tr><th>Họ tên</th><th>SĐT</th><th>Nội dung</th><th></th></tr>${list().map((x, i) => `<tr><td>${esc(x.r.name)}</td><td class="mono">${esc(x.phone || '—')}</td><td class="small" style="white-space:normal;min-width:320px">${esc(x.text)}</td><td><button type="button" class="b s" data-msc="${i}">Sao chép</button></td></tr>`).join('')}</table>`; };
  const setK = () => { $('#msT').value = MSG_TPL[$('#msK').value]; draw(); };
  $('#msK').value = kind || 'no'; setK(); $('#msK').onchange = setK; $('#msT').oninput = draw;
  const copy = t => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Đã sao chép'), () => toast('Trình duyệt chặn sao chép'));
  $('#msL').onclick = e => { const b = e.target.closest('[data-msc]'); if (b) copy(list()[+b.dataset.msc].text); };
  $('#msCopy').onclick = () => copy(list().map(x => `${x.r.name} - ${x.phone || ''}\n${x.text}`).join('\n\n'));
  $('#msXls').onclick = () => exportXlsx(`TIN_NHAN_${todayISO()}.xlsx`, [['Tin nhan', list().map((x, i) => ({ 'STT': i + 1, 'Họ và tên': x.r.name, 'SĐT': x.phone || '', 'Đợt thi': fd(x.r.examDate), 'Còn nợ': regTotals(x.r).left, 'Nội dung': x.text })), { title: 'Danh sách tin nhắn gửi học viên', wide: { 'Nội dung': 90 } }]]);
};

/* ---------------- 7. BIÊN BẢN NỘP LỆ PHÍ (từ Tổng kết) ---------------- */
function numWords(n){
  n = Math.round(Math.abs(n)); if (!n) return 'Không đồng';
  const d = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  const tri = (x, full) => { const h = Math.floor(x / 100), t = Math.floor(x % 100 / 10), u = x % 10; let s = [];
    if (h || full) s.push(d[h] + ' trăm');
    if (t > 1) { s.push(d[t] + ' mươi'); if (u === 1) s.push('mốt'); else if (u === 5) s.push('lăm'); else if (u) s.push(d[u]); }
    else if (t === 1) { s.push('mười'); if (u === 5) s.push('lăm'); else if (u) s.push(d[u]); }
    else if (u) { if (h || full) s.push('lẻ'); s.push(d[u]); }
    return s.join(' '); };
  const units = ['', ' nghìn', ' triệu', ' tỷ']; const parts = []; let i = 0, x = n;
  while (x > 0) { parts.unshift({ v: x % 1000, u: units[i % 4] + (i >= 4 ? ' tỷ' : '') }); x = Math.floor(x / 1000); i++; }
  const s = parts.map((p, j) => p.v ? tri(p.v, j > 0) + p.u : '').filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1) + ' đồng';
}
window.printBienBan = () => {
  const items = tkSel(), rows = tkRows; if (!rows.length || !items.length) return toast('Không có dữ liệu (chọn đợt và khoản ở trên)');
  const ag = tkAgg(rows, items), dot = $('#tkDot').value, dl = dot === '*' ? 'tất cả các đợt' : 'đợt sát hạch ' + dotLabel(dot), [y, m, d] = todayISO().split('-');
  const total = items.reduce((a, k) => a + ag.it[k].amt, 0), price = k => S.cfg.prices[k === 'GPLX115' ? 'GPLX' : k];
  printFull(`<div style="display:grid;grid-template-columns:1fr 1fr"><div style="text-align:center;font-weight:bold">${ORG}<br>${ORG_SITE}</div><div style="text-align:center;font-weight:bold">CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM<br><u>Độc lập - Tự do - Hạnh phúc</u></div></div>
    <div style="text-align:center;margin:7mm 0 4mm"><b style="font-size:18px">BIÊN BẢN BÀN GIAO LỆ PHÍ SÁT HẠCH LẠI</b><br><i>Hạng A1 · ${esc(dl)}</i></div>
    <p>Hôm nay, ngày ${d} tháng ${m} năm ${y}, tại ${ORG_SITE}, chúng tôi gồm:<br>BÊN GIAO: ${esc(curUser() || '................................................')}<br>BÊN NHẬN: ................................................................................................</p>
    <p>Cùng thống nhất bàn giao lệ phí sát hạch lại của <b>${ag.n}</b> học viên ${esc(dl)} như sau:</p>
    <table class="k" style="width:100%;border-collapse:collapse"><tr><th>STT</th><th style="text-align:left">Khoản</th><th>Số học viên đã nộp</th><th style="text-align:right">Đơn giá (đ)</th><th style="text-align:right">Thành tiền (đ)</th></tr>
    ${items.map((k, i) => `<tr><td style="text-align:center">${i + 1}</td><td>${TK_ITEMS[k]}</td><td style="text-align:center">${ag.it[k].n}</td><td style="text-align:right">${money(price(k))}</td><td style="text-align:right">${money(ag.it[k].amt)}</td></tr>`).join('')}
    <tr><td></td><td colspan="3"><b>TỔNG CỘNG</b></td><td style="text-align:right"><b>${money(total)}</b></td></tr></table>
    <p>Số tiền bằng chữ: <b><i>${numWords(total)}</i></b>.</p>
    ${ag.bl ? `<p style="font-size:12.5px">Ngoài số tiền trên, <b>${ag.nBl}</b> học viên được trừ tiền bảo lưu tổng <b>${money(ag.bl)} đ</b> (đã nộp và đã bàn giao ở đợt trước) — <b>không bàn giao lại</b>.</p>` : ''}
    ${(() => { const cr = (S.credits || []).filter(c => (dot === '*' || c.fromExam === dot) && c.status !== 'void'); const sm = cr.reduce((a, c) => a + Object.values(c.items).reduce((x, y) => x + y, 0), 0); return sm ? `<p style="font-size:12.5px">Trong tiền đã nộp ${dot === '*' ? '' : 'của đợt này '}có <b>${money(sm)} đ</b> của <b>${cr.length}</b> học viên vắng / chưa đạt được <b>bảo lưu</b> sang đợt sau (lệ phí Hình, thẻ GPLX): đợt sau không thu lại khoản này.</p>` : ''; })()}
    <p style="font-size:12.5px">Kèm theo: danh sách chi tiết ${ag.n} học viên (xuất từ “Tổng kết tiền thi lại”). Biên bản lập thành 02 bản, mỗi bên giữ 01 bản.</p>
    <table style="width:100%;margin-top:6mm"><tr><td style="text-align:center;width:50%"><b>BÊN GIAO</b><br><i>(Ký, ghi rõ họ tên)</i></td><td style="text-align:center"><b>BÊN NHẬN</b><br><i>(Ký, ghi rõ họ tên)</i></td></tr><tr><td style="height:24mm;text-align:center;vertical-align:bottom">${esc(curUser() || '')}</td><td></td></tr></table>`);
  logA('In biên bản nộp lệ phí', '', '', `${dl} · ${money(total)} đ`); save();
};

/* ---------------- 3. CÀI ĐẶT NGÂN HÀNG ---------------- */
function renderBankPanel(){
  const el = $('#bankPanel'); if (!el) return; const b = bankCfg();
  el.innerHTML = `<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start"><div style="flex:1;min-width:280px">
    <div class="row"><label class="f">Ngân hàng<select id="bkBin">${BANKS.map(([v, n]) => `<option value="${v}"${v === b.bin ? ' selected' : ''}>${n} (${v})</option>`).join('')}</select></label><label class="f">Số tài khoản<input id="bkAcc" class="mono" value="${esc(b.acc)}"></label></div>
    <div class="row" style="margin-top:8px"><label class="f" style="flex:1">Chủ tài khoản (không dấu)<input id="bkOwner" value="${esc(b.owner)}"></label><label class="f" style="flex:1">Chi nhánh<input id="bkBranch" value="${esc(b.branch)}"></label></div>
    <div class="row" style="margin-top:8px"><label class="f" style="flex:1">Địa điểm sát hạch (in trên giấy hẹn, tin nhắn)<input id="bkPlace" value="${esc(S.cfg.henPlace || '')}" placeholder="vd: Sân sát hạch …"></label></div>
    <div class="row" style="margin-top:8px"><label class="f" style="flex:1">Giấy tờ mang theo<input id="bkDocs" value="${esc(S.cfg.henDocs || 'CCCD bản gốc; đến đúng giờ, trang phục gọn gàng')}"></label><button class="b p" id="bkSave">Lưu</button></div>
    <p class="small muted">Mã QR được tạo theo chuẩn VietQR (NAPAS 247) dạng hình vector nên in ra luôn sắc nét. Mỗi học viên có QR riêng ghi sẵn <b>đúng số tiền còn nợ</b> và nội dung <span class="mono">A1 &lt;CCCD&gt; &lt;ngày tháng đợt&gt;</span> để đối chiếu sao kê tự động.</p></div>
    <div style="width:170px;text-align:center"><div class="small muted">QR tài khoản (thử quét)</div>${qrSvg(vietqr(0, ''), '160px')}<div class="small">${esc(bankName(b.bin))}<br><b class="mono">${esc(b.acc)}</b><br>${esc(b.owner)}</div></div></div>`;
  $('#bkSave').onclick = () => requireAdmin('Đổi tài khoản nhận tiền', () => { const acc = $('#bkAcc').value.replace(/\D/g, ''), owner = fold($('#bkOwner').value).toUpperCase().replace(/[^A-Z ]/g, '').trim();
    if (acc.length < 6) return blockMsg('Số tài khoản không hợp lệ', ''); if (!owner) return blockMsg('Thiếu tên chủ tài khoản', '');
    const nb = { bin: $('#bkBin').value, acc, owner, branch: C.norm($('#bkBranch').value) }; logA('Đổi tài khoản nhận tiền', '', '', `${bankName(b.bin)} ${b.acc} → ${bankName(nb.bin)} ${nb.acc}`);
    S.cfg.bank = nb; S.cfg.henPlace = C.norm($('#bkPlace').value); S.cfg.henDocs = C.norm($('#bkDocs').value); save(); renderBankPanel(); renderDots(); toast('Đã lưu'); });
}
function creditRecalc(){ for (const c of S.credits || []) { c.uses = S.pays.filter(p => p.creditId === c.id).map(p => ({ regId: p.regId, item: p.item, amount: p.amount, payId: p.id, at: p.createdAt }));
  if (c.status === 'open' || c.status === 'used') c.status = creditTotalLeft(c) ? 'open' : 'used';
  if (c.status === 'open') { const ev = H.ev.get(c.cccd); if (ev && ev.status === 'DAT' && ev.passDate && ev.passDate > c.fromExam) { c.status = 'passed'; c.passed = ev.passDate; } } } }
$('#tlBulkHen').onclick = () => printHen([...tlSel]);
$('#tlBulkSms').onclick = () => msgDlg([...tlSel], 'lich');
$('#tlTransfer').onclick = () => transferDlg($('#tlDot').value);
/* File sao kê mẫu theo bố cục sao kê tài khoản VietinBank (dữ liệu giả để tập dùng) */
function skSampleWb(){
  const b = bankCfg(), F = 'Arial', thin = { style: 'thin', color: { rgb: '9E9E9E' } }, B = { top: thin, bottom: thin, left: thin, right: thin }, RED = 'C8102E', BLUE = '005BAA';
  const owe = S.regs.filter(r => r.kind === 'lai' && !r.cancelled && regTotals(r).left > 0).slice(0, 3);
  const demo = owe.length ? owe.map(r => ({ id: r.cccd, name: fold(r.name).toUpperCase(), amt: regTotals(r).left, dd: ddmm(r.examDate) })) : [{ id: '052000000001', name: 'NGUYEN VAN A', amt: 295000, dd: '2711' }, { id: '052000000002', name: 'TRAN THI B', amt: 180000, dd: '2711' }, { id: '052000000003', name: 'LE VAN C', amt: 60000, dd: '2711' }];
  const t = todayISO(), d = (n) => fd(addDays(t, n)), tm = ['08:15:22', '09:02:41', '10:37:05', '13:20:18', '14:48:56', '16:05:33', '16:40:12'];
  let bal = 12500000; const tx = [
    [d(-2) + ' ' + tm[0], 'FT' + t.replace(/-/g, '').slice(2) + '10001', `CT DEN:${'4' + String(Date.now()).slice(-8)} ${demo[0].name} chuyen tien A1 ${demo[0].id} ${demo[0].dd}`, 0, demo[0].amt],
    [d(-2) + ' ' + tm[1], 'FT' + t.replace(/-/g, '').slice(2) + '10002', 'MBVCB.' + String(Date.now()).slice(-9) + `.${demo[1 % demo.length].name} nop le phi thi lai ${demo[1 % demo.length].id}.CT tu 1012345678 toi ${b.acc}`, 0, demo[1 % demo.length].amt],
    [d(-1) + ' ' + tm[2], 'FT' + t.replace(/-/g, '').slice(2) + '10003', 'CT DEN:' + String(Date.now()).slice(-9) + ' PHAM VAN D chuyen khoan', 0, 500000],
    [d(-1) + ' ' + tm[3], 'FT' + t.replace(/-/g, '').slice(2) + '10004', 'Phi SMS Banking thang ' + t.slice(5, 7), 11000, 0],
    [d(0) + ' ' + tm[4], 'FT' + t.replace(/-/g, '').slice(2) + '10005', `IBFT A1 ${demo[2 % demo.length].id} ${demo[2 % demo.length].dd} ${demo[2 % demo.length].name}`, 0, demo[2 % demo.length].amt],
    [d(0) + ' ' + tm[5], 'FT' + t.replace(/-/g, '').slice(2) + '10006', 'Rut tien mat tai quay', 2000000, 0]];
  const rows = tx.map((x, i) => { bal += x[4] - x[3]; return [i + 1, x[0], x[1], x[2], x[3] || '', x[4] || '', bal]; });
  const aoa = [['NGÂN HÀNG TMCP CÔNG THƯƠNG VIỆT NAM'], ['VIETNAM JOINT STOCK COMMERCIAL BANK FOR INDUSTRY AND TRADE'], [], ['SAO KÊ TÀI KHOẢN / ACCOUNT STATEMENT'], ['(BẢN MẪU ĐỂ TẬP ĐỐI CHIẾU – DỮ LIỆU GIẢ / SAMPLE – NOT A REAL STATEMENT)'], [],
    ['Chi nhánh / Branch:', '', '', b.branch], ['Số tài khoản / Account number:', '', '', b.acc], ['Tên tài khoản / Account name:', '', '', b.owner], ['Loại tiền / Currency:', '', '', 'VND'],
    ['Từ ngày / From date:', '', '', d(-2) + '   Đến ngày / To date: ' + d(0)], ['Số dư đầu kỳ / Opening balance:', '', '', 12500000], [],
    ['STT\nNo.', 'Ngày giao dịch\nTransaction date', 'Số giao dịch\nTransaction No.', 'Mô tả giao dịch\nTransaction description', 'Ghi nợ\nDebit', 'Ghi có\nCredit', 'Số dư\nBalance'], ...rows, [],
    ['', '', '', 'Tổng phát sinh / Total', rows.reduce((a, r) => a + (+r[4] || 0), 0), rows.reduce((a, r) => a + (+r[5] || 0), 0), ''], ['', '', '', 'Số dư cuối kỳ / Closing balance', '', '', bal]];
  const ws = XLSX.utils.aoa_to_sheet(aoa), HR = 13, cell = (r, c) => { const ref = XLSX.utils.encode_cell({ r, c }); if (!ws[ref]) ws[ref] = { t: 's', v: '' }; return ws[ref]; };
  cell(0, 0).s = { font: { name: F, sz: 13, bold: true, color: { rgb: BLUE } } }; cell(1, 0).s = { font: { name: F, sz: 9, color: { rgb: BLUE } } };
  cell(3, 0).s = { font: { name: F, sz: 15, bold: true, color: { rgb: RED } }, alignment: { horizontal: 'center' } }; cell(4, 0).s = { font: { name: F, sz: 9, italic: true, color: { rgb: '7A7A7A' } }, alignment: { horizontal: 'center' } };
  for (let r = 6; r <= 11; r++) { cell(r, 0).s = { font: { name: F, sz: 10, bold: true } }; cell(r, 3).s = { font: { name: F, sz: 10 }, numFmt: '#,##0', alignment: { horizontal: 'left' } }; }
  for (let c = 0; c < 7; c++) cell(HR, c).s = { font: { name: F, sz: 10, bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: BLUE } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: B };
  rows.forEach((x, i) => { for (let c = 0; c < 7; c++) { const e = cell(HR + 1 + i, c); e.s = { font: { name: F, sz: 10, color: c === 5 && x[5] ? { rgb: '1B7F3B' } : c === 4 && x[4] ? { rgb: RED } : undefined }, border: B, alignment: { horizontal: c >= 4 ? 'right' : c === 0 ? 'center' : 'left', vertical: 'center', wrapText: c === 3 }, fill: i % 2 ? { fgColor: { rgb: 'F2F6FA' } } : undefined }; if (c >= 4 && e.v !== '') { e.t = 'n'; e.z = '#,##0'; } } });
  for (const rr of [aoa.length - 2, aoa.length - 1]) for (let c = 3; c < 7; c++) { const e = cell(rr, c); e.s = { font: { name: F, sz: 10, bold: true }, alignment: { horizontal: c === 3 ? 'right' : 'right' } }; if (c > 3 && e.v !== '') { e.t = 'n'; e.z = '#,##0'; } }
  ws['!merges'] = [0, 1, 3, 4].map(r => ({ s: { r, c: 0 }, e: { r, c: 6 } })).concat([6, 7, 8, 9, 10, 11].map(r => ({ s: { r, c: 0 }, e: { r, c: 2 } })), [6, 7, 8, 9, 10, 11].map(r => ({ s: { r, c: 3 }, e: { r, c: 6 } })));
  ws['!cols'] = [{ wch: 6 }, { wch: 20 }, { wch: 18 }, { wch: 62 }, { wch: 14 }, { wch: 14 }, { wch: 16 }]; ws['!rows'] = []; ws['!rows'][HR] = { hpt: 30 };
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Sao ke'); return wb;
}
$('#skSample').onclick = () => { XLSX.writeFile(skSampleWb(), 'SAO_KE_MAU_VIETINBANK.xlsx'); toast('Đã tải file sao kê mẫu. Nạp thử bằng nút “Chọn file sao kê…”'); };

/* ---------------- CỘT "VẮNG THI GẦN NHẤT" TRONG DS THI LẠI ----------------
   Mục đích: biết học viên có dự đợt thi gần nhất không → tìm đúng biên bản lưu.
   · Đợt đăng ký đã có kết quả: ghi kết quả của chính đợt đó (Có thi / Vắng … / Không có tên).
   · Chưa thi: ghi lần VẮNG gần nhất trong lịch sử (ngày + phần vắng); nếu sau đó còn đợt có thi thì ghi kèm.
   · Trượt LT nên không được thi Hình (thi tuần tự) không tính là vắng. */
const isAbsent = a => { const vLT = a.lt === 'V', vH = a.h === 'V' && a.lt !== 'T'; return vLT || vH ? (vLT && vH ? 'LT+H' : vLT ? 'LT' : 'H') : ''; };
function lastAbsence(cccd, upto){
  const p = H.people.get(cccd); if (!p) return null;
  const at = p.attempts.filter(a => a.date && (!upto || a.date <= upto)).slice().sort((x, y) => y.date.localeCompare(x.date));
  const ab = at.find(a => isAbsent(a)); return ab ? { a: ab, part: isAbsent(ab), latest: at[0] } : null;
}
/* Cột 14 DS thi lại: có vắng tại đúng ngày "Thời gian trượt" (cột 8) không */
function absentAt(cccd, date){ if (!date) return ''; const a = attemptAt(cccd, date); return a && isAbsent(a) ? 'Vắng ' + isAbsent(a) : ''; }
function absentLabel(r){
  if (!r) return '';
  if (r.examDate && dotDone(r.examDate)) {
    const a = attemptAt(r.cccd, r.examDate); if (!a) return `Không có tên trong KQ ${fd(r.examDate)}`;
    const wantLT = r.parts.includes('LT'), wantH = r.parts.includes('H'), vLT = wantLT && a.lt === 'V', vH = wantH && a.h === 'V';
    if (vLT && vH) return `Vắng LT+H ${fd(a.date)}`;
    if (vLT) return `Vắng LT ${fd(a.date)}`;
    if (vH) return wantLT && a.lt === 'T' ? `Có thi LT ${fd(a.date)} (trượt, không thi H)` : `Vắng H ${fd(a.date)}`;
    return `Có thi ${fd(a.date)}`;
  }
  const x = lastAbsence(r.cccd); if (!x) return '';
  return `Vắng ${x.part} ${fd(x.a.date)}` + (x.latest && x.latest.date > x.a.date ? ` (đợt ${fd(x.latest.date)} có thi)` : '');
}

/* ---------------- KHUNG SỐ LƯỢNG ĐĂNG KÝ THEO ĐỢT (quầy) ---------------- */
let qsPrev = null;
function renderQSide(){
  const el = $('#qSide'); if (!el) return;
  const t = todayISO(), by = new Map();
  for (const r of S.regs) { if (r.cancelled || r.hold || !r.examDate) continue;
    const o = by.get(r.examDate) || { d: r.examDate, n: 0, LT: 0, H: 0, LH: 0, moi: 0, today: 0, last: '', owe: 0 }; by.set(r.examDate, o);
    if (r.kind === 'moi') o.moi++; else { o.n++; const lt = r.parts.includes('LT'), h = r.parts.includes('H'); if (lt && h) o.LH++; else if (lt) o.LT++; else if (h) o.H++; }
    const at = r.createdAt || r.regDate || ''; if (at > o.last) o.last = at; if ((r.regDate || '') === t || at.slice(0, 10) === t) o.today++;
    if (regTotals(r).left > 0) o.owe++; }
  for (const o of S.dots || []) if (!by.has(o.date) && o.date >= t) by.set(o.date, { d: o.date, n: 0, LT: 0, H: 0, LH: 0, moi: 0, today: 0, last: '', owe: 0 });
  /* Đợt vừa có người nộp thêm lên đầu; đợt đã thi xếp sau */
  /* Đợt đã qua ngày sát hạch thì ẩn (chỉ hiện đợt hôm nay và sắp tới) */
  for (const d of [...by.keys()]) if (d < t) by.delete(d);
  const list = [...by.values()].sort((a, b) => (dotDone(a.d) - dotDone(b.d)) || b.last.localeCompare(a.last) || b.d.localeCompare(a.d));
  const up = list.filter(o => !dotDone(o.d)), sum = k => up.reduce((s, o) => s + o[k], 0);
  const prev = qsPrev || {}, now = {}; list.forEach(o => now[o.d] = o.n + o.moi); qsPrev = now;
  const bump = d => qsPrev && prev[d] != null && now[d] > prev[d];
  const pct = (v, n) => n ? (v / n * 100).toFixed(1) + '%' : '0';
  const card = o => { const tot = o.n + o.moi, done = dotDone(o.d), dn = (dotOf(o.d) || {}).name;
    return `<div class="qs-dot${done ? ' done' : ''}${o.today && !done ? ' new' : ''}" data-qsd="${o.d}" title="Bấm để xem danh sách đợt này">
      <div class="qs-hd"><div><b>${fd(o.d)}</b>${dn ? ` <span class="small muted">${esc(dn)}</span>` : ''}<div class="small muted">${done ? 'Đã thi' : o.d < t ? 'Chờ nạp kết quả' : 'Còn ' + Math.round((new Date(o.d) - new Date(t)) / 864e5) + ' ngày'}</div></div><span class="n${bump(o.d) ? ' qs-bump' : ''}">${tot}${capOf(o.d).lim ? `<span class="small muted">/${capOf(o.d).lim}</span>` : ''}</span></div>
      ${capOf(o.d).lim && !done ? capBar(o.d) : ''}
      <div class="qs-grid"><div>Lại LT<b>${o.LT}</b></div><div>Lại Hình<b>${o.H}</b></div><div>Lại LT+H<b>${o.LH}</b></div></div>
      ${o.n ? `<div class="qs-bar"><i style="width:${pct(o.LT, o.n)};background:#3b82c4"></i><i style="width:${pct(o.H, o.n)};background:#d99a1e"></i><i style="width:${pct(o.LH, o.n)};background:#7a5cc2"></i></div>` : ''}
      <div class="qs-meta"><span>${o.moi ? `+ ${o.moi} nạp mới · ` : ''}${o.owe ? `<span class="r-T">${o.owe} chưa nộp đủ</span>` : o.n ? 'đã nộp đủ' : 'chưa có ai'}</span><span>${o.today ? `<b class="r-D">+${o.today} hôm nay</b>` : o.last ? 'mới nhất ' + fd(o.last.slice(0, 10)) : ''}</span></div></div>`; };
  const shown = list;
  el.innerHTML = `<h2>Số lượng đăng ký theo đợt</h2><div class="small muted">Cập nhật ngay khi nhập · đợt vừa có người nộp lên đầu</div>
    <div class="qs-tot"><div><span>Tổng sắp thi</span><b>${sum('n') + sum('moi')}</b></div><div><span>Lại LT</span><b>${sum('LT')}</b></div><div><span>Lại Hình</span><b>${sum('H')}</b></div><div><span>Lại LT+H</span><b>${sum('LH')}</b></div></div>
    <div class="qs-list">${shown.length ? shown.map(card).join('') : '<div class="empty">Không có đợt nào sắp thi. Thêm đợt ở tab Đợt thi.</div>'}</div>
    <div class="small muted" style="margin-top:4px"><span style="color:#3b82c4">■</span> LT <span style="color:#d99a1e">■</span> Hình <span style="color:#7a5cc2">■</span> LT+H · không tính đăng ký đã hủy</div>`;
}
$('#qSide').addEventListener('click', e => { const c = e.target.closest('[data-qsd]'); if (!c) return; switchTab('tl'); const s = $('#tlDot'); if ([...s.options].some(o => o.value === c.dataset.qsd)) { s.value = c.dataset.qsd; renderTL(); } });

/* ---------------- GIỚI HẠN SỐ NGƯỜI THI LẠI MỖI ĐỢT ----------------
   Đợt có điền giới hạn: nhắc khi còn ≤ "nhắc khi còn" chỗ, chặn nhập thêm khi đủ. Không điền = không giới hạn. */
function capOf(d){
  const o = dotOf(d), lim = o && +o.limit > 0 ? +o.limit : 0, warn = o && o.warnAt != null ? +o.warnAt : 10;
  const n = S.regs.filter(r => r.kind === 'lai' && !r.cancelled && !r.hold && r.examDate === d).length;
  return { lim, n, warn, left: lim ? Math.max(0, lim - n) : Infinity, full: !!lim && n >= lim, near: !!lim && n < lim && lim - n <= warn };
}
function capBlock(d, add){
  const c = capOf(d); if (!d || !c.lim || c.n + (add || 1) <= c.lim) return false;
  blockMsg('Đợt thi lại đã đủ số lượng', `<div class="alert bad">Đợt <b>${esc(dotLabel(d))}</b> giới hạn <b>${c.lim}</b> người thi lại, hiện đã có <b>${c.n}</b>${add > 1 ? `; không thêm được ${add} người (còn ${c.left} chỗ)` : ''}.</div><p class="small">Không nhập thêm được vào đợt này. Chọn đợt khác, hoặc nếu Hội đồng cho nhận thêm thì tăng giới hạn ở tab <b>Đợt thi → Sửa đợt</b> (cần quyền quản lý).</p>`);
  return true;
}
function capNotice(d){
  const c = capOf(d); if (!c.lim || !(c.full || c.near)) return;
  dialog(`<h2>${c.full ? 'Đợt đã ĐỦ số lượng' : 'Đợt sắp đủ số lượng'}</h2><div class="alert ${c.full ? 'bad' : ''}">Đợt <b>${esc(dotLabel(d))}</b>: <b>${c.n}/${c.lim}</b> người thi lại · ${c.full ? 'từ giờ tool <b>chặn</b> không cho nhập thêm vào đợt này.' : `chỉ còn <b>${c.left}</b> chỗ.`}</div>${capBar(d)}<p class="small muted">Người đến sau hãy đăng ký vào đợt kế tiếp.</p>`, () => {}, 'Đã hiểu');
}
function capLine(d, adding){
  const c = capOf(d); if (!d || !c.lim) return '';
  const after = c.n + (adding || 0), cls = c.full || after > c.lim ? 'bad' : c.near ? '' : 'ok';
  return `<div class="alert ${cls}" style="margin-bottom:8px">Đợt ${fd(d)}: <b>${c.n}/${c.lim}</b> người thi lại${adding ? ` → sau khi thêm: <b>${after}/${c.lim}</b>` : ''} · ${c.full ? '<b>ĐÃ ĐỦ, không nhận thêm</b>' : after > c.lim ? `<b>vượt ${after - c.lim} người, không chuyển được</b>` : `còn ${c.left} chỗ`}</div>`;
}
function capBar(d){
  const c = capOf(d); if (!c.lim) return ''; const p = Math.min(100, c.n / c.lim * 100), col = c.full ? 'var(--bad)' : c.near ? 'var(--warn)' : 'var(--ok)';
  return `<div style="margin:5px 0 2px"><div style="height:7px;border-radius:4px;background:var(--line);overflow:hidden"><div style="height:100%;width:${p}%;background:${col}"></div></div><div class="small" style="display:flex;justify-content:space-between"><span>${c.n}/${c.lim} người</span><b style="color:${col}">${c.full ? 'ĐÃ ĐỦ' : c.near ? 'sắp đủ · còn ' + c.left : 'còn ' + c.left + ' chỗ'}</b></div></div>`;
}

/* ---------------- DẤU "!" GIẢI THÍCH CHỨC NĂNG ----------------
   Bấm (hoặc rê chuột) vào dấu ! để đọc nhanh chức năng đó làm gì. Dấu ! cạnh tiêu đề trang: tóm tắt cả trang. */
const PAGE_HELP = {
  home: ['Việc cần làm: nợ, ca chưa chốt quỹ, đợt chưa nạp kết quả, người trượt/vắng chưa đăng ký lại, tiền bảo lưu… bấm vào từng dòng để đi tới nơi xử lý.', 'Đợt thi sắp tới, tiền thu hôm nay, tình trạng lưu trữ.'],
  quay: ['Gõ CCCD / họ tên rồi Enter, hoặc quét QR trên CCCD gắn chip.', 'Bên trái: hạn bảo lưu từng phần, lịch sử thi. Bên phải: phần phải thi lại, lệ phí, đăng ký, thu tiền, in phiếu, giấy hẹn, trừ tiền bảo lưu.', 'Khung bên phải màn hình: số lượng đăng ký từng đợt (tổng, lại LT, lại Hình, lại LT+H), giới hạn số người; đợt vừa có người nộp tự lên đầu. Bấm thẻ đợt để mở danh sách.', 'Phím tắt: F2 tra cứu · F4 thu tiền · F8 in phiếu.'],
  tl: ['Danh sách đăng ký thi lại theo đợt; lọc theo thanh toán, phần thi, kết quả đợt.', 'Tick nhiều dòng để: thu đủ, đổi đợt, xoá, in giấy hẹn, soạn tin nhắn.', '“Xuất DS thi lại (mẫu chuẩn)”: file gửi Hội đồng, có cột Ngày bảo lưu và cột Vắng thi gần nhất.', '“Chuyển Trượt/Vắng sang đợt mới”: đăng ký lại một lần cho cả đợt cũ.', 'Cuối trang “Đăng ký hàng loạt theo CCCD”: dán từ Excel / chọn file / quét QR → bảng kiểm tra từng dòng (xanh / vàng / đỏ kèm lý do) → gán SĐT, tiền hàng loạt → xác nhận → xuất file kết quả.'],
  mtl: ['Người chưa đạt, chưa đăng ký thi lại: lọc theo phần thi, tình trạng liên hệ, đợt mời.', 'Ghi lịch sử gọi điện / nhắn tin, soạn tin mời, xuất Excel để gọi.'],
  rut: ['Ghi nhận học viên rút hồ sơ (ngày, lý do, tiền hoàn, giấy tờ trả lại), in biên bản.', 'Người đã rút bị chặn đăng ký cho tới khi bấm “Nộp lại hồ sơ”.'],
  ds: ['Toàn bộ thí sinh trong dữ liệu kết quả: trạng thái, phần cần thi, hạn bảo lưu từng phần.', 'Lọc theo tình trạng, ngày thi lần cuối, phần cần thi; xuất Excel.'],
  dsoat: ['So kết quả kỳ thi của Hội đồng với danh sách đăng ký trong tool: ai thi mà chưa thu tiền (thu sót), ai đăng ký mà không có tên, lệch lệ phí.', 'Bổ sung đăng ký cho người thu sót ngay trên bảng.'],
  tk: ['Tổng kết tiền thi lại theo đợt / nhóm đối tượng / phần thi / từng khoản (duyệt HS, LT, Hình, thẻ GPLX).', 'Chỉ tính tiền học viên thực đóng thêm; tiền bảo lưu chuyển từ đợt trước (đã bàn giao) ghi riêng, không tính lại.', 'Xuất Excel tổng kết, in Biên bản bàn giao lệ phí (số tiền bằng chữ).'],
  thu: ['Sổ thu: phải thu, đã thu, còn nợ từng đăng ký; nhật ký phiếu thu / chi (chỉ ghi thêm, không sửa).', 'Đối chiếu sao kê ngân hàng: nạp file sao kê, tự ghép CCCD trong nội dung chuyển khoản, ghi thu hàng loạt không trùng.', 'Tiền bảo lưu: Hình 70k (vắng cả 2 phần / trượt LT sau 25/07/2026), thẻ GPLX 115k (giữ đến khi đạt). Tự trừ khi đăng ký đợt sau.', 'Tiền cần xử lý: người đã nộp nhưng không có tên trong kết quả.'],
  dot: ['Khai báo ngày sát hạch; chỉ đăng ký được vào đợt có trong danh sách.', 'Mỗi đợt: tên, giờ có mặt, địa điểm (in giấy hẹn), giới hạn số người thi lại (nhắc khi gần đủ, chặn khi đủ), mã QR.', 'Đợt đã có kết quả: nút “Chuyển Trượt/Vắng…”. Đợt sắp thi: “In giấy hẹn cả đợt”.'],
  data: ['1. Nạp file kết quả sát hạch của Hội đồng sau mỗi kỳ (nhiều file cùng lúc được).', '2. Chọn thư mục lưu dữ liệu (bắt buộc để thu tiền); sao lưu tự động và quản lý file sao lưu.', '3. Quy tắc tính phí, bảng giá. Tài khoản ngân hàng / QR / giấy hẹn. Người dùng và phân quyền. Thùng rác. Kiểm tra toàn vẹn.'],
  log: ['Nhật ký mọi thao tác: ai làm, lúc nào, nội dung. Dùng để tra lại khi có tranh chấp.'],
  khoa: ['Khóa mới dự kiến (không liên quan thi lại): đợt, ngày sát hạch dự kiến, giới hạn, các lần nhận hồ sơ, rút hồ sơ, ghi chú đối chiếu.', 'Thống kê, xuất Excel từng đợt hoặc toàn bộ.'],
  quy: ['Chốt quỹ cuối ca: đếm tiền mặt theo mệnh giá, so với sổ, ghi chênh lệch, in biên bản bàn giao.', 'Khoản đã chốt thì không sửa / xoá được nếu chưa huỷ chốt (cần quyền quản lý).'],
  bc: ['Báo cáo tháng / quý / năm: thu chi, đăng ký thi lại, kết quả sát hạch, rút hồ sơ, khóa mới; xuất Excel.'],
  hd: ['Quy trình làm việc, bảng lệ phí đang áp dụng (in dán ở quầy), phím tắt, các phiên bản đã cập nhật.']
};
const HINTS = [
  ['#qGo', 'Tra cứu theo CCCD (12 số) hoặc họ tên. Máy quét QR CCCD: quét thẳng vào ô, tool tự lấy CCCD, họ tên, ngày sinh, nơi cư trú.'],
  ['#qSide h2', 'Số lượng đăng ký thi lại từng đợt, cập nhật ngay khi nhập. Thẻ viền xanh = có người nộp hôm nay. Thanh màu = giới hạn số người (xanh còn chỗ, vàng sắp đủ, đỏ đã đủ). Bấm thẻ để mở danh sách đợt đó.'],
  ['#tlExportFee', 'File tổng hợp tiền của đợt đang lọc, 7 sheet: toàn bộ (tổng phí phát sinh, đã thu, chưa thu) · PHÚC thu (trừ ai có chữ A HOÀI ở cột SĐT) · SH lại L+H cũ (thi trước 01/07/2026 + 2 kỳ 02/07, 25/07) · SH lại L+H sau (từ 01/07/2026, trừ 2 kỳ đó) · SH lại H · SH lại L · A HOÀI (sheet riêng). Ô phí trống tô vàng, phí chưa thu chữ đỏ.'],
  ['#tlExportForm', 'File danh sách thí sinh dự sát hạch theo mẫu gửi Hội đồng (A4 ngang). Có cột Ngày bảo lưu và cột Vắng: học viên có vắng tại đúng ngày ở cột “Thời gian trượt” không (Vắng LT / Vắng H / Vắng LT+H; trống = có thi) → biết tìm biên bản thi nào.'],
  ['#tlExport', 'Bảng chi tiết đầy đủ: lệ phí từng khoản, đã thu, còn nợ, kết quả đợt, vắng thi gần nhất, hạn bảo lưu.'],
  ['#tlTransfer', 'Sau khi nạp kết quả: đăng ký lại một lần tất cả người Trượt / Vắng của đợt cũ sang đợt mới. Xem trước phần thi, lệ phí, người bị bỏ qua; tiền bảo lưu tự trừ. Kiểm tra giới hạn số người của đợt mới.'],
  ['#tlBulkHen', 'In giấy hẹn sát hạch (2 tờ / A4) cho các dòng đã tick: ngày, giờ, địa điểm, lệ phí còn nợ và QR chuyển khoản đúng số tiền.'],
  ['#tlBulkSms', 'Soạn tin nhắn hàng loạt (nhắc nộp tiền, nhắc lịch thi…), tự điền tên, số tiền, STK. Sao chép hoặc xuất Excel; “Ghi đã báo” lưu vào lịch sử liên hệ.'],
  [['#t-tl', 'Đăng ký hàng loạt'], 'Dành cho đăng ký hộ nhiều người. Copy vùng Excel (CCCD bắt buộc; Họ tên, SĐT / người nhận, Số tiền, Ngày ĐK nếu có) dán vào ô, hoặc chọn file. Tool kiểm tra: CCCD đủ 12 số (tự thêm 0 nếu Excel làm mất), mã tỉnh, năm sinh, họ tên khớp dữ liệu, trùng dòng, đã đạt / rút / đang có đăng ký, giới hạn đợt. Dòng vàng về CCCD / tên không chọn sẵn. Gán SĐT và tiền (chưa nộp / nộp đủ / theo cột / số cố định) cho cả danh sách rồi sửa từng dòng; xác nhận mới đăng ký và ghi thu.'],
  ['#tlBulkPay', 'Ghi thu đủ số còn nợ cho tất cả dòng đã tick (cùng ngày, cùng hình thức).'],
  [['#t-thu', 'Đối chiếu sao kê'], 'Nạp file Excel sao kê tài khoản. Tool lấy các khoản tiền vào, tìm CCCD (12 số) trong nội dung chuyển khoản để ghép học viên còn nợ, ghi thu dạng chuyển khoản kèm mã giao dịch. Nạp lại cùng file không bị ghi trùng. Nút “Tải file sao kê mẫu” để tập.'],
  [['#t-thu', 'Tiền bảo lưu'], 'LT 60k và phí duyệt 50k không hoàn. Hình 70k chỉ bảo lưu khi vắng cả 2 phần hoặc trượt LT (đợt sau 25/07/2026). Phí thẻ GPLX 115k đã nộp giữ đến khi thi đạt. Tool tự tạo khi nạp kết quả, tự trừ khi đăng ký đợt sau (phiếu BL, không vào tiền mặt). Có nút Hoàn tiền / Huỷ.'],
  [['#t-thu', 'Tiền cần xử lý'], 'Người đã nộp tiền nhưng file kết quả không có tên: chọn bảo lưu toàn bộ, hoàn tiền, hoặc giữ nguyên.'],
  [['#t-thu', 'Nhật ký thu'], 'Mọi phiếu thu (PT), phiếu chi (PC), phiếu chuyển bảo lưu (BL) có số liên tục, không sửa được; xoá nhầm vào Thùng rác.'],
  [['#t-dot', 'Các đợt sát hạch'], 'Thêm / sửa đợt: ngày, tên, giờ có mặt, địa điểm, giới hạn số người thi lại. Có giới hạn: tool nhắc khi còn ít chỗ (mặc định 10) và chặn nhập thêm khi đủ; để trống = không giới hạn. QR VietQR tự tạo (in sắc nét), có thể dùng ảnh QR riêng.'],
  ['#tkBB', 'Biên bản bàn giao lệ phí cho Hội đồng / công ty: số người, đơn giá, thành tiền từng khoản, tổng bằng chữ. Chỉ tính tiền thực thu; tiền bảo lưu từ đợt trước ghi riêng, không bàn giao lại.'],
  ['#tkExport', 'Xuất Excel tổng kết: sheet tổng hợp theo nhóm + danh sách chi tiết, có chỗ ký bàn giao.'],
  [['#t-data', '1. File kết quả'], 'Nạp file tổng hợp kết quả của Hội đồng (TongHop_…xlsx) sau mỗi kỳ. Tool tự cộng dồn, tự bảo lưu tiền cho người vắng/trượt và hiện bảng tóm tắt Đạt / Trượt / Vắng.'],
  [['#t-data', '2. Nơi lưu'], 'Chọn thư mục trên máy (vd D:\\SoSatHachA1) để lưu sổ thu và sao lưu tự động. Chưa chọn thì không thu tiền được.'],
  [['#t-data', 'Tài khoản nhận tiền'], 'Ngân hàng, số tài khoản, chủ tài khoản dùng tạo mã QR VietQR trên phiếu thu, giấy hẹn, hộp Thu tiền. Địa điểm sát hạch, giấy tờ mang theo in trên giấy hẹn. Đổi tài khoản cần quyền quản lý.'],
  [['#t-data', 'Người dùng'], 'Tạo người dùng có mã PIN và quyền: Quầy (thu tiền), Kế toán (hoàn tiền, chốt quỹ), Quản lý (xoá, đổi cài đặt).'],
  [['#t-data', '4. Thùng rác'], 'Đăng ký, khoản thu, rút hồ sơ đã xoá nằm ở đây, khôi phục được. Xoá vĩnh viễn cần quyền quản lý.'],
  ['#rSave', 'Lưu bản ghi rút hồ sơ; chọn in biên bản nếu cần học viên ký.'],
  ['#qyGo', 'Chốt ca: khoá các phiếu thu tiền mặt / chuyển khoản của người thu đến ngày đã chọn, in biên bản bàn giao quỹ.'],
  ['#kExportAll', 'Xuất bảng thống kê nhận hồ sơ mới các đợt đang lọc.'],
  ['#mtlExport', 'Xuất danh sách người cần mời thi lại (có SĐT, tình trạng liên hệ) để gọi điện.'],
  ['#dsExportX', 'Xuất bảng đối soát kỳ thi: khớp, thu sót, không có tên, lệch tiền.']
];
function hintFind(sel){
  if (typeof sel === 'string') return document.querySelector(sel);
  const [sec, txt] = sel; return [...document.querySelectorAll(sec + ' h2')].find(h => h.textContent.trim().startsWith(txt));
}
function installHints(){
  HINTS.forEach(([sel, txt], i) => { const el = hintFind(sel); if (!el || el.dataset.hinted) return; el.dataset.hinted = '1';
    const b = `<button type="button" class="hint" data-hint="${i}" aria-label="Giải thích chức năng" title="${esc(txt)}">!</button>`;
    if (el.tagName === 'H2') { el.insertAdjacentHTML('beforeend', ' ' + b); return; }
    const w = document.createElement('span'); w.className = 'hw'; el.parentNode.insertBefore(w, el); w.appendChild(el); w.insertAdjacentHTML('beforeend', b); });
  const t = $('#pgTitle'); if (t && !$('#pgHint')) t.insertAdjacentHTML('afterend', '<button type="button" class="hint hint-pg" id="pgHint" aria-label="Trang này có những chức năng gì">!</button>');
}
function hintShow(btn, html){
  let pop = $('#hintPop'); if (!pop) { pop = document.createElement('div'); pop.id = 'hintPop'; pop.setAttribute('role', 'tooltip'); document.body.appendChild(pop); }
  pop.innerHTML = html; pop.hidden = false; const r = btn.getBoundingClientRect(), w = Math.min(380, innerWidth - 24);
  pop.style.width = w + 'px'; pop.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left - 20)) + 'px';
  const below = r.bottom + 8 + pop.offsetHeight < innerHeight; pop.style.top = (below ? r.bottom + 8 : Math.max(8, r.top - pop.offsetHeight - 8)) + 'px';
}
document.addEventListener('click', e => {
  const b = e.target.closest('.hint');
  if (!b) { const pop = $('#hintPop'); if (pop && !e.target.closest('#hintPop')) pop.hidden = true; return; }
  e.preventDefault(); e.stopPropagation();
  if (b.id === 'pgHint') { const t = ((document.querySelector('section.tab.on') || {}).id || 't-quay').slice(2), L = PAGE_HELP[t] || [];
    return hintShow(b, `<b>${esc((PAGES[t] || ['Trang này'])[0])} — làm được gì?</b><ul>${L.map(x => `<li>${esc(x)}</li>`).join('')}</ul><div class="small muted">Các dấu <span class="hint" style="pointer-events:none">!</span> nhỏ trong trang giải thích từng nút. Xem đầy đủ ở tab Hướng dẫn.</div>`); }
  const h = HINTS[+b.dataset.hint]; if (h) hintShow(b, esc(h[1]));
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const pop = $('#hintPop'); if (pop) pop.hidden = true; } });
addEventListener('scroll', () => { const pop = $('#hintPop'); if (pop) pop.hidden = true; }, true);
installHints(); window.hintMissing = () => HINTS.filter(([sel]) => !hintFind(sel)).map(x => x[0]);

/* ---------------- ẢNH NỀN ----------------
   Lưu riêng từng máy (IndexedDB), không nằm trong file dữ liệu sổ thu nên không làm nặng sao lưu / đồng bộ.
   Chống giật: ảnh thu nhỏ ≤ 1920px + nén JPEG; làm mờ tính sẵn 1 lần bằng canvas (không dùng CSS blur / backdrop-filter);
   lớp nền cố định riêng (GPU layer) nên cuộn trang không phải vẽ lại; dùng blob URL thay vì chuỗi base64 trong CSS. */
const BG_DEF = { shade: 78, blur: 0, glass: false, fit: 'cover' };
let BG = { url: '', base: null, view: null, opt: Object.assign({}, BG_DEF), baked: '' };
const bgColor = () => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#f2f4f7';
function bgLayer(){ let el = $('#bgLayer'); if (!el) { el = document.createElement('div'); el.id = 'bgLayer'; el.setAttribute('aria-hidden', 'true'); el.innerHTML = '<i></i>'; document.body.prepend(el); } return el; }
function bgApply(live){
  const on = !!BG.url, h = document.documentElement, el = bgLayer();
  h.classList.toggle('hasbg', on); h.classList.toggle('bgglass', on && !!BG.opt.glass);
  el.style.backgroundImage = on ? `url("${BG.url}")` : ''; el.style.backgroundSize = BG.opt.fit === 'contain' ? 'contain' : 'cover';
  /* bình thường lớp phủ màu đã "nướng" sẵn vào ảnh → chỉ 1 lớp ảnh, cuộn nhẹ; lúc kéo thanh chỉnh thì dùng lớp phủ tạm để xem trước */
  el.firstChild.style.opacity = live ? String(BG.opt.shade / 100) : '0';
}
async function bgRender(){
  /* Tạo ảnh hiển thị 1 lần: làm mờ + phủ màu nền ngay trong ảnh (không tốn công khi cuộn) */
  if (!BG.base) return null; const o = BG.opt, col = bgColor();
  const bmp = await createImageBitmap(BG.base), cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
  const g = cv.getContext('2d'), pad = o.blur * 2;
  if (o.blur) { g.filter = `blur(${o.blur}px)`; g.drawImage(bmp, -pad, -pad, bmp.width + pad * 2, bmp.height + pad * 2); g.filter = 'none'; } else g.drawImage(bmp, 0, 0);
  bmp.close && bmp.close();
  if (o.shade) { g.globalAlpha = o.shade / 100; g.fillStyle = col; g.fillRect(0, 0, cv.width, cv.height); g.globalAlpha = 1; }
  BG.baked = col + '|' + o.shade + '|' + o.blur;
  return await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.85));
}
async function bgShrink(file){
  const bmp = await createImageBitmap(file), max = 1920, sc = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * sc); cv.height = Math.round(bmp.height * sc);
  const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close && bmp.close();
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.85)); return { blob, w: cv.width, h: cv.height };
}
async function bgSetView(blob, live){
  const old = BG.url; BG.view = blob; BG.url = blob ? URL.createObjectURL(blob) : '';
  if (blob) { const im = new Image(); im.src = BG.url; try { await im.decode(); } catch(e){} } /* giải mã trước khi gắn → không khựng khi hiện */
  bgApply(live); if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
}
let bgT = null;
function bgRebake(delay){ clearTimeout(bgT); bgT = setTimeout(async () => { if (BG.base) await bgSetView(await bgRender()); }, delay || 0); }
async function bgSave(){ await IDB.put('bg', BG.base ? { base: BG.base, view: BG.view, baked: BG.baked, opt: BG.opt } : null); }
async function bgBoot(){ try { const d = await IDB.get('bg'); if (!d || !d.base) return; BG.base = d.base; BG.opt = Object.assign({}, BG_DEF, d.opt || {});
    const key = bgColor() + '|' + BG.opt.shade + '|' + BG.opt.blur;
    if (d.view && d.baked === key) { BG.baked = key; await bgSetView(d.view); } else await bgSetView(await bgRender()); } catch(e){ console.warn('bg', e); } }
/* Đổi giao diện (tương phản cao, sáng / tối) → phủ lại đúng màu nền */
new MutationObserver(() => { if (BG.base && BG.baked.split('|')[0] !== bgColor()) bgRebake(150); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => BG.base && bgRebake(150)); } catch(e){}
window.bgDlg = () => {
  const o = BG.opt; let committed = false;
  dialog(`<h2>Ảnh nền</h2><p class="small muted">Ảnh chỉ lưu trên máy này (không vào file dữ liệu). Tool tự thu nhỏ và nén ảnh để chạy mượt.</p>
    <div class="row"><label class="b p" style="cursor:pointer">Chọn ảnh…<input type="file" id="bgFile" accept="image/*" hidden></label><button type="button" class="b" id="bgDel"${BG.base ? '' : ' disabled'}>Bỏ ảnh nền</button><span class="small muted" id="bgInfo">${BG.base ? `Ảnh hiện tại ${Math.round(BG.base.size / 1024)} KB` : 'Chưa có ảnh nền'}</span></div>
    <div class="row" style="margin-top:10px"><label class="f" style="flex:1">Độ phủ màu nền (dễ đọc chữ): <b id="bgShV">${o.shade}%</b><input type="range" id="bgSh" min="0" max="95" step="1" value="${o.shade}"></label>
      <label class="f" style="flex:1">Làm mờ ảnh: <b id="bgBlV">${o.blur}px</b><input type="range" id="bgBl" min="0" max="16" step="1" value="${o.blur}"></label></div>
    <div class="row" style="margin-top:6px"><label class="chip"><input type="checkbox" id="bgGl"${o.glass ? ' checked' : ''}> Khung trong suốt nhẹ (thấy ảnh sau khung)</label>
      <label class="f">Cách hiển thị<select id="bgFit"><option value="cover"${o.fit !== 'contain' ? ' selected' : ''}>Phủ kín màn hình</option><option value="contain"${o.fit === 'contain' ? ' selected' : ''}>Vừa khung (không cắt ảnh)</option></select></label></div>
    <p class="small muted">Gợi ý: độ phủ 70–85% để chữ luôn rõ. Thay đổi xem trước ngay; bấm Lưu để giữ.</p>`, async () => { committed = true; clearTimeout(bgT); if (BG.base) await bgSetView(await bgRender()); await bgSave(); logA('Đổi ảnh nền', '', '', BG.base ? `${Math.round(BG.base.size / 1024)} KB · phủ ${BG.opt.shade}% · mờ ${BG.opt.blur}px` : 'bỏ ảnh nền'); toast('Đã lưu ảnh nền'); }, 'Lưu');
  const d = $('#dlg');
  $('#bgFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; if (!/^image\//.test(f.type)) return toast('Không phải file ảnh');
    $('#bgInfo').textContent = 'Đang xử lý…'; const t0 = performance.now();
    try { const s = await bgShrink(f); BG.base = s.blob; await bgSetView(await bgRender()); $('#bgInfo').textContent = `${s.w}×${s.h}px · ${Math.round(s.blob.size / 1024)} KB (gốc ${Math.round(f.size / 1024)} KB) · xử lý ${Math.round(performance.now() - t0)} ms`; $('#bgDel').disabled = false; }
    catch(err){ $('#bgInfo').textContent = 'Không đọc được ảnh này'; } };
  $('#bgDel').onclick = async () => { BG.base = null; await bgSetView(null); $('#bgInfo').textContent = 'Đã bỏ ảnh nền (bấm Lưu)'; $('#bgDel').disabled = true; };
  $('#bgSh').oninput = e => { BG.opt.shade = +e.target.value; $('#bgShV').textContent = BG.opt.shade + '%'; bgRebake(120); };
  $('#bgBl').oninput = e => { BG.opt.blur = +e.target.value; $('#bgBlV').textContent = BG.opt.blur + 'px'; bgRebake(200); };
  $('#bgGl').onchange = e => { BG.opt.glass = e.target.checked; bgApply(); };
  $('#bgFit').onchange = e => { BG.opt.fit = e.target.value; bgApply(); };
  d.addEventListener('close', function once(){ d.removeEventListener('close', once);
    if (committed) return;
    IDB.get('bg').then(async saved => {
      /* chưa bấm Lưu → quay về bản đã lưu */ clearTimeout(bgT); if (!saved || !saved.base) { BG.base = null; await bgSetView(null); } else { BG.base = saved.base; BG.opt = Object.assign({}, BG_DEF, saved.opt); await bgSetView(await bgRender()); } }); });
};
/* Theo dõi độ mượt khi cuộn có ảnh nền: máy yếu (dưới ~30 khung hình/giây) thì tự tắt "khung trong suốt" rồi đo lại; vẫn chậm thì nhắc bỏ ảnh nền */
let bgWatch = { frames: [], on: false, last: 0, done: false };
addEventListener('scroll', () => {
  if (!BG.url || bgWatch.done || bgWatch.on) return; bgWatch.on = true; bgWatch.last = performance.now();
  const tick = now => { bgWatch.frames.push(now - bgWatch.last); bgWatch.last = now;
    if (bgWatch.frames.length < 90) return requestAnimationFrame(tick);
    bgWatch.on = false; const f = bgWatch.frames.slice(5).sort((a, b) => a - b), med = f[Math.floor(f.length / 2)]; bgWatch.frames = [];
    if (med <= 34) { bgWatch.done = true; return; }
    if (BG.opt.glass) { BG.opt.glass = false; bgApply(); bgSave(); toast('Máy hơi chậm khi cuộn: đã tắt “khung trong suốt” của ảnh nền cho mượt hơn'); logA('Ảnh nền: tự tắt khung trong suốt', '', '', `khung hình ~${Math.round(med)} ms`); return; }
    bgWatch.done = true; toast('Máy này cuộn hơi chậm khi có ảnh nền. Nếu thấy giật, bấm “Ảnh nền” → Bỏ ảnh nền.', 6000);
  };
  requestAnimationFrame(tick);
}, { passive: true });

/* ---------------- BẢNG ĐĂNG KÝ THI LẠI: đầu trang đứng yên, cuộn trong khung, cố định cột trái ---------------- */
function tlLayout(){
  const sec = $('#t-tl'), box = $('#tlTable'), head = $('#tlHead'); if (!sec || !box || !sec.classList.contains('on')) return;
  const tb = ($('.topbar') || {}).offsetHeight || 60; document.documentElement.style.setProperty('--tbH', tb + 'px');
  /* khung bảng cao vừa phần màn hình còn lại → thanh trượt ngang luôn thấy ở đáy màn hình */
  const tip = ($('.tl-tip') || {}).offsetHeight || 0;
  const top = box.getBoundingClientRect().top + scrollY; /* vị trí bảng trên trang (khi chưa cuộn trang) */
  box.style.maxHeight = Math.max(300, innerHeight - top - tip - 26) + 'px';
  const t = box.querySelector('table'); if (t && t.rows.length) {
    let left = 0; const n = 3, ws = [...t.rows[0].cells].slice(0, n).map(c => c.offsetWidth);
    for (const row of t.rows) { let l = 0; for (let i = 0; i < n; i++) { const c = row.cells[i]; if (!c) break; c.classList.add('frz'); c.classList.toggle('frz-last', i === n - 1); c.style.left = l + 'px'; l += ws[i]; } }
  }
  tlArrows();
}
function tlArrows(){ const b = $('#tlTable'); if (!b) return; const max = b.scrollWidth - b.clientWidth;
  $('#tlArrL').classList.toggle('on', max > 4 && b.scrollLeft > 4); $('#tlArrR').classList.toggle('on', max > 4 && b.scrollLeft < max - 4); }
{ const o = renderTL; renderTL = function(){ const r = o.apply(this, arguments); tlLayout(); return r; }; }
$('#tlTable').addEventListener('scroll', tlArrows, { passive: true });
const tlStep = d => { const b = $('#tlTable'); b.scrollBy({ left: d * Math.max(200, b.clientWidth * 0.6), behavior: 'smooth' }); };
$('#tlArrL').onclick = () => tlStep(-1); $('#tlArrR').onclick = () => tlStep(1);
addEventListener('resize', () => { clearTimeout(tlLayout.t); tlLayout.t = setTimeout(tlLayout, 120); });
try { new ResizeObserver(() => { clearTimeout(tlLayout.t); tlLayout.t = setTimeout(tlLayout, 60); }).observe($('#tlHead')); } catch(e){}
{ const o = switchTab; switchTab = function(t){ const r = o.apply(this, arguments); if (t === 'tl') tlLayout(); return r; }; }
{ const setTbH = () => { const h = ($('.topbar') || {}).offsetHeight; if (h) document.documentElement.style.setProperty('--tbH', h + 'px'); }; setTbH(); addEventListener('resize', setTbH); setTimeout(setTbH, 500); }
/* Khung số lượng ở Quầy luôn vừa màn hình (kể cả khi có dải thông báo phía trên) → thanh trượt danh sách đợt luôn thấy */
function qsFit(){ const el = $('#qSide'); if (!el || !el.offsetParent || innerWidth <= 1200) { if (el) el.style.maxHeight = ''; return; }
  const tb = ($('.topbar') || {}).offsetHeight || 60, top = Math.max(el.getBoundingClientRect().top, tb + 12); el.style.maxHeight = Math.max(260, innerHeight - top - 12) + 'px'; }
{ const o = renderQSide; renderQSide = function(){ const r = o.apply(this, arguments); requestAnimationFrame(qsFit); return r; }; }
addEventListener('resize', qsFit); addEventListener('scroll', () => requestAnimationFrame(qsFit), { passive: true });
{ const o = switchTab; switchTab = function(t){ const r = o.apply(this, arguments); if (t === 'quay') requestAnimationFrame(qsFit); return r; }; }

/* =====================================================================
   ĐĂNG KÝ HÀNG LOẠT THEO CCCD: nhập (dán / file / quét QR) → kiểm tra từng dòng → gán SĐT, tiền → xác nhận
   ===================================================================== */
const PROV = new Set('001 002 004 006 008 010 011 012 014 015 017 019 020 022 024 025 026 027 030 031 033 034 035 036 037 038 040 042 044 045 046 048 049 051 052 054 056 058 060 062 064 066 067 068 070 072 074 075 077 079 080 082 083 084 086 087 089 091 092 093 094 095 096'.split(' '));
let BKL = null; /* { rows, exam, reg, src } */
const bkHdr = {
  cccd: /cccd|cmnd|can cuoc|dinh danh|so cc|so the/, name: /ho (va )?ten|ten hoc vien|^ho ten|^ten$/, phone: /sdt|dien thoai|so dt|nguoi nhan|lien he|^dt$|nguoi dk|nguoi dang ky/,
  amount: /so tien|tien nop|da nop|da thu|tien thu|^tien$|le phi/, date: /ngay (dang ky|dk|nop)|ngay$/
};
function bkCellType(v){
  const s = C.norm(v); if (!s) return '';
  const d = s.replace(/\D/g, ''), compact = s.replace(/[\s.\-]/g, '');
  if (/^\d{11,12}$/.test(compact) && !/^0[35789]\d{8}$/.test(compact) && !/^84\d{9}$/.test(compact)) return 'cccd';
  if (/^(\+?84|0)\d{9}$/.test(compact.replace(/[()]/g, ''))) return 'phone';
  if (/^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}$/.test(s)) return 'date';
  if (/^\d{1,3}([.,]\d{3})+(đ|d|vnd)?$/i.test(compact) || (/^\d{4,8}(đ|d)?$/i.test(compact) && +d % 1000 === 0)) return 'amount';
  if (/[a-zA-ZÀ-ỹ]/.test(s)) return 'text';
  return 'other';
}
function bkParse(table){
  /* table: mảng các dòng, mỗi dòng mảng ô. Tìm dòng tiêu đề (nếu có) để biết cột; không có thì đoán theo nội dung ô */
  let map = null, start = 0;
  for (let i = 0; i < Math.min(table.length, 15); i++) {
    const f = (table[i] || []).map(x => fold(String(x ?? '')).trim()), m = {};
    f.forEach((h, j) => { if (!h || h.length > 40) return; for (const [k, re] of Object.entries(bkHdr)) if (m[k] == null && re.test(h)) { m[k] = j; break; } });
    if (m.cccd != null && !(table[i] || []).some(x => bkCellType(x) === 'cccd')) { map = m; start = i + 1; break; }
  }
  const out = [];
  for (let i = start; i < table.length; i++) {
    const cells = (table[i] || []).map(x => x == null ? '' : String(x)); if (!cells.some(c => C.norm(c))) continue;
    const row = { line: i + 1, raw: cells.map(C.norm).filter(Boolean).join(' | '), cccd: '', name: '', phone: '', amount: null, date: '' };
    if (map) {
      row.cccd = C.norm(cells[map.cccd]); if (map.name != null) row.name = C.norm(cells[map.name]); if (map.phone != null) row.phone = C.norm(cells[map.phone]);
      if (map.amount != null && C.norm(cells[map.amount])) row.amount = skNum(cells[map.amount]); if (map.date != null) row.date = skDate(cells[map.date]);
    } else {
      const texts = [];
      for (const c of cells) { const t = bkCellType(c), v = C.norm(c);
        if (t === 'cccd' && !row.cccd) row.cccd = v; else if (t === 'phone' && !row.phone) row.phone = v; else if (t === 'date' && !row.date) row.date = skDate(v);
        else if (t === 'amount' && row.amount == null) row.amount = skNum(v); else if (t === 'text') texts.push(v);
        else if (t === 'cccd' || (t === 'other' && /\d{9,}/.test(v))) row.extraId = v; }
      row.texts = texts;
    }
    if (!row.cccd && !map) { const m = row.raw.match(/(?<!\d)\d{11,12}(?!\d)/); if (m) row.cccd = m[0]; }
    if (!row.cccd && !row.raw.match(/[a-zA-ZÀ-ỹ]{2}/) && !row.raw.match(/\d{6,}/)) continue; /* dòng trống / số thứ tự lẻ */
    out.push(row);
  }
  return { rows: out, header: !!map, map };
}
function bkTextToTable(text){
  return text.replace(/\r/g, '').split('\n').map(l => l.includes('\t') ? l.split('\t') : l.split(/\s{2,}|;|\s\|\s/));
}
/* Kiểm tra 1 dòng; trả về các thông tin để hiển thị + mức: ok / warn / bad */
function bkCheck(row, exam, regDate, seen){
  const notes = [], warn = [], x = Object.assign(row, { lvl: 'ok', notes, warn, idWarn: false });
  const bad = m => { x.lvl = 'bad'; notes.push(m); return x; };
  let id = String(row.cccd || '').replace(/\D/g, '');
  if (!id) return bad('Không thấy số CCCD trong dòng');
  let susp = false; if (id.length === 11) { id = '0' + id; notes.push('CCCD 11 số (Excel mất số 0 đầu) → đã thêm 0'); susp = true; }
  if (id.length !== 12) return bad(`CCCD có ${id.length} số, phải đủ 12 số`);
  x.id = id;
  if (!PROV.has(id.slice(0, 3))) return bad(`Mã tỉnh “${id.slice(0, 3)}” trong CCCD không tồn tại — kiểm tra gõ nhầm`);
  if (!'0123'.includes(id[3])) return bad(`Số thứ 4 của CCCD là “${id[3]}” (chỉ có 0–3) — kiểm tra gõ nhầm`);
  if (seen.has(id)) return bad(`Trùng với dòng ${seen.get(id)} trong danh sách`); seen.set(id, row.line);
  const ev = H.ev.get(id), p = H.people.get(id); if (!ev) return bad('Không có trong dữ liệu kết quả sát hạch (chưa thi lần nào / gõ sai số)');
  x.ev = ev; x.dname = ev.name;
  /* năm sinh trong CCCD (số 4 = thế kỷ, số 5–6 = năm) phải khớp ngày sinh trong dữ liệu */
  const yr = (+id[3] < 2 ? 1900 : 2000) + +id.slice(4, 6), dob = String((p && p.dob) || ''), dy = (dob.match(/(19|20)\d{2}/) || [])[0];
  if (dy && +dy !== yr && yr > +todayISO().slice(0, 4)) x.idWarn = true; /* CCCD cho năm sinh tương lai: luôn bắt xem lại */
  if (dy && +dy !== yr) { warn.push(yr > +todayISO().slice(0, 4) ? `Số CCCD cho năm sinh ${yr} (không hợp lý), dữ liệu ghi ${dobText(dob)} — kiểm tra lại số CCCD` : `Năm sinh theo CCCD ${yr} ≠ ngày sinh trong dữ liệu ${dobText(dob)}`); susp = true; }
  /* họ tên: lấy từ cột tên, hoặc ô chữ khớp tên; ô chữ còn lại coi là người nhận */
  if (row.texts) { const t = row.texts, hit = t.find(s => fold(s) === fold(ev.name)); if (hit) { row.name = hit; const o = t.filter(s => s !== hit); if (!row.phone && o.length) row.phone = o[0]; }
    else if (t.length) { const nm = t.find(s => s.trim().split(/\s+/).length >= 2 && s.length > 6); if (nm) { row.name = nm; const o = t.filter(s => s !== nm); if (!row.phone && o.length) row.phone = o[0]; } else if (!row.phone) row.phone = t[0]; } }
  const nameOk = row.name && fold(row.name).replace(/\s+/g, ' ') === fold(ev.name).replace(/\s+/g, ' ');
  if (row.name && !nameOk) { warn.push(`Tên trong danh sách “${row.name}” khác tên trong dữ liệu`); x.idWarn = true; }
  else if (susp && !nameOk) { warn.push('Danh sách không ghi họ tên để đối chiếu — kiểm tra đúng người'); x.idWarn = true; } /* CCCD đã sửa / năm sinh lệch mà tên khớp thì vẫn chọn sẵn */
  if (ev.status === 'DAT') return bad('Đã đạt, không cần thi lại');
  { const w = withdrawnOf(id); if (w) return bad(`Đã rút hồ sơ ngày ${fd(w.date)}`); }
  { const cur = activeReg(id); if (cur) return bad(`Đã có đăng ký ở ${regWhere(cur)}`); }
  const e2 = evalFor(id, exam);
  if (e2.status === 'DAT') return bad('Tại đợt này không cần thi lại (còn bảo lưu)');
  if (e2.uncertain && e2.uncertain.length) return bad(`Không rõ ngày đạt gốc phần ${e2.uncertain.join(', ')} → đăng ký từng người ở Quầy để đối chiếu`);
  const f = C.fee(e2, S.cfg, row.date || regDate);
  x.need = e2.need; x.fee = f.total; x.items = f.items;
  x.credit = creditsOf(id).reduce((a, c) => a + Object.keys(c.items).filter(k => f.items[k]).reduce((s2, k) => s2 + Math.min(creditLeft(c, k), f.items[k]), 0), 0);
  x.due = f.total - x.credit;
  if (x.credit) notes.push(`Trừ tiền bảo lưu ${money(x.credit)}`);
  if (row.date && row.date > todayISO()) { warn.push('Ngày đăng ký trong danh sách sau hôm nay → dùng hôm nay'); row.date = todayISO(); }
  if (warn.length) x.lvl = 'warn';
  return x;
}
function bkLoad(table, src){
  const exam = $('#tlBulkExam').value, regDate = $('#tlBulkReg').value || todayISO();
  if (!exam) return blockMsg('Chưa có đợt thi', '<p>Thêm ngày sát hạch dự kiến ở tab <b>Đợt thi</b> trước.</p>');
  if (!H.people.size) return blockMsg('Chưa có dữ liệu sát hạch', '<p>Nạp file kết quả sát hạch ở tab Dữ liệu &amp; cài đặt trước.</p>');
  const pr = bkParse(table); if (!pr.rows.length) return blockMsg('Không đọc được dòng nào', '<p>Kiểm tra lại: mỗi dòng phải có số CCCD 12 số.</p>');
  const seen = new Map(); pr.rows.forEach(r => bkCheck(r, exam, regDate, seen));
  for (const r of pr.rows) { r.on = r.lvl === 'ok' || (r.lvl === 'warn' && !r.idWarn); r.pay = r.amount != null ? Math.max(0, Math.round(r.amount)) : 0; r.ph = r.phone || ''; }
  rememberDot(exam);
  BKL = { rows: pr.rows, exam, regDate, src, header: pr.header, payMode: pr.rows.some(r => r.amount != null) ? 'col' : 'none' };
  logA('Kiểm tra danh sách đăng ký hàng loạt', '', '', `${src} · ${pr.rows.length} dòng · đợt ${fd(exam)}`);
  bkRender(); $('#bkOut').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
window.bulkCheck = () => { const t = $('#tlBulk').value; if (!C.norm(t)) return toast('Dán danh sách vào ô trước (hoặc chọn file Excel)'); bkLoad(bkTextToTable(t), 'dán ' + t.split('\n').filter(l => l.trim()).length + ' dòng'); };
$('#bkFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', raw: false });
  let best = null; for (const n of wb.SheetNames) { const t = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' }); const k = t.filter(r => r.some(c => /(?<!\d)\d{11,12}(?!\d)/.test(String(c).replace(/[\s.]/g, '')))).length; if (!best || k > best.k) best = { n, t, k }; }
  bkLoad(best.t, `file ${f.name} (sheet ${best.n})`); };
$('#bkClear').onclick = () => { $('#tlBulk').value = ''; BKL = null; $('#bkOut').innerHTML = ''; };
function bkCap(){ /* dòng được chọn vượt số chỗ còn lại của đợt → đánh dấu */
  const c = capOf(BKL.exam); let left = c.lim ? c.left : Infinity;
  for (const r of BKL.rows) { r.over = false; if (r.lvl === 'bad' || !r.on) continue; if (left <= 0) { r.over = true; } else left--; }
}
function bkRender(){
  const el = $('#bkOut'); if (!BKL) { el.innerHTML = ''; return; } bkCap();
  const R = BKL.rows, sel = R.filter(r => r.on && r.lvl !== 'bad' && !r.over), cnt = l => R.filter(r => r.lvl === l).length, c = capOf(BKL.exam), b = bankCfg();
  const sumDue = sel.reduce((a, r) => a + r.due, 0), sumPay = sel.reduce((a, r) => a + Math.min(r.pay, r.due), 0);
  const col = { ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)' };
  el.innerHTML = `<div class="bk-wrap">
   <div class="row" style="align-items:baseline;gap:14px;margin:10px 0 6px"><b style="font-size:15px">Kiểm tra trước khi đăng ký · đợt ${esc(dotLabel(BKL.exam))}</b><span class="small muted">${esc(BKL.src)}${BKL.header ? ' · có dòng tiêu đề' : ''} · ngày ĐK ${fd(BKL.regDate)}</span></div>
   <div class="kpis" style="margin:4px 0 8px"><div class="kpi ok"><span>Đăng ký được</span><b>${cnt('ok')}</b></div><div class="kpi warn"><span>Cần xem lại</span><b>${cnt('warn')}</b></div><div class="kpi bad"><span>Bỏ qua</span><b>${cnt('bad')}</b></div><div class="kpi"><span>Đang chọn</span><b>${sel.length}${c.lim ? `<span class="small muted"> / còn ${c.left} chỗ</span>` : ''}</b></div><div class="kpi"><span>Phải thu · sẽ ghi thu</span><b style="font-size:15px">${money(sumDue)} · ${money(sumPay)}</b></div></div>
   <div class="bk-assign">
     <div class="row" style="gap:8px;align-items:flex-end"><label class="f" style="min-width:200px">SĐT / người nhận cho cả danh sách<input id="bkPh" placeholder="vd: KIỆT hoặc 0900000000"></label>
       <label class="f">Áp dụng<select id="bkPhMode"><option value="empty">Chỉ dòng còn trống</option><option value="all">Ghi đè tất cả dòng đang chọn</option></select></label><button type="button" class="b s p" id="bkPhGo">Gán SĐT</button></div>
     <div class="row" style="gap:8px;align-items:flex-end"><label class="f">Tiền nộp<select id="bkPayMode"><option value="none">Chưa nộp (đăng ký trước, thu sau)</option><option value="full">Nộp đủ lệ phí tại chỗ</option><option value="col"${R.some(r => r.amount != null) ? '' : ' disabled'}>Theo cột số tiền trong danh sách</option><option value="fixed">Mỗi người nộp số tiền…</option></select></label>
       <label class="f" id="bkFixL" hidden>Số tiền mỗi người<input id="bkFix" inputmode="numeric" placeholder="vd: 110000"></label><button type="button" class="b s p" id="bkPayGo">Gán tiền cho dòng đang chọn</button>
       ${methodHtml('bk')}</div>
   </div>
   <div class="row small" style="gap:10px;margin:6px 0"><button type="button" class="b s" data-bks="ok">Chọn tất cả dòng xanh</button><button type="button" class="b s" data-bks="warn">+ chọn dòng vàng</button><button type="button" class="b s" data-bks="none">Bỏ chọn hết</button><span class="muted">Dòng vàng có cảnh báo về CCCD / tên chưa được chọn sẵn — kiểm tra rồi tick nếu đúng người.</span></div>
   <div class="tw bk-tw"><table><tr><th></th><th class="num">Dòng</th><th>CCCD</th><th>Họ tên (dữ liệu)</th><th>Thi lại</th><th class="num">Lệ phí</th><th>SĐT / người nhận</th><th class="num">Tiền nộp</th><th class="num">Còn nợ</th><th>Kiểm tra</th></tr>
   ${R.map((r, i) => `<tr style="box-shadow:inset 4px 0 0 ${r.over ? col.bad : col[r.lvl]}" class="${r.lvl === 'bad' ? 'kdel' : ''}">
     <td>${r.lvl === 'bad' ? '' : `<input type="checkbox" data-bki="${i}" ${r.on ? 'checked' : ''} aria-label="Chọn dòng ${r.line}">`}</td><td class="num">${r.line}</td>
     <td class="mono">${esc(r.id || r.cccd || '—')}</td><td>${r.dname ? esc(r.dname) : '<span class="muted">' + esc(r.name || '') + '</span>'}${r.name && r.dname && fold(r.name) !== fold(r.dname) ? `<div class="small r-T">DS ghi: ${esc(r.name)}</div>` : ''}</td>
     <td>${r.need ? ndLabel(r.need) : ''}</td><td class="num">${r.due != null ? money(r.due) : ''}</td>
     <td>${r.lvl === 'bad' ? esc(r.ph) : `<input class="bk-in" data-bkph="${i}" value="${esc(r.ph)}" style="width:130px">`}</td>
     <td class="num">${r.lvl === 'bad' ? '' : `<input class="bk-in num" data-bkpay="${i}" inputmode="numeric" value="${r.pay ? money(r.pay) : ''}" placeholder="0" style="width:96px">`}</td>
     <td class="num ${r.due - Math.min(r.pay, r.due) > 0 ? 'r-T' : ''}">${r.due != null ? money(r.due - Math.min(r.pay, r.due)) : ''}</td>
     <td class="small" style="white-space:normal;min-width:240px">${r.over ? `<b class="r-T">Vượt giới hạn đợt (${c.lim} người)</b><br>` : ''}${r.notes.map(n => r.lvl === 'bad' ? `<b class="r-T">${esc(n)}</b>` : esc(n)).join('<br>')}${r.warn.length ? `<div style="color:#9a6700">⚠ ${r.warn.map(esc).join('<br>⚠ ')}</div>` : ''}${r.pay > (r.due ?? 0) && r.lvl !== 'bad' ? `<div style="color:#9a6700">⚠ Nộp ${money(r.pay)} > lệ phí: chỉ ghi ${money(r.due)}</div>` : ''}${r.lvl === 'ok' && !r.notes.length && !r.over ? '<span class="r-D">Hợp lệ</span>' : ''}</td></tr>`).join('')}</table></div>
   <div class="row" style="margin-top:10px;gap:10px"><button type="button" class="b p" id="bkGo"${sel.length ? '' : ' disabled'}>Đăng ký ${sel.length} người đã chọn${sumPay ? ` · ghi thu ${money(sumPay)} đ` : ''}</button><button type="button" class="b" id="bkExp">Xuất bảng kiểm tra (Excel)</button><button type="button" class="b" id="bkCancel">Huỷ</button>
     <span class="small muted">${sumPay && ($('#bkMt') || {}).value === 'CK' ? 'Chuyển khoản: ghi mã giao dịch chung ở ô bên trên.' : ''}</span></div></div>`;
  if (BKL.ph) $('#bkPh').value = BKL.ph; $('#bkPayMode').value = BKL.payMode;
  attachQP($('#bkPh'), 'phone'); attachQP($('#bkFix'), 'amount'); $('#bkFixL').hidden = BKL.payMode !== 'fixed'; if (BKL.fix) $('#bkFix').value = BKL.fix;
  if (BKL.mt) { $('#bkMt').value = BKL.mt; $('#bkTxL').hidden = BKL.mt !== 'CK'; $('#bkTx').value = BKL.tx || ''; }
}
const bkMoney = v => Math.max(0, Math.round(skNum(v) || 0));
$('#bkOut').addEventListener('change', e => { if (!BKL) return; const t = e.target;
  if (t.dataset.bki != null) { BKL.rows[+t.dataset.bki].on = t.checked; bkRender(); }
  else if (t.dataset.bkph != null) { BKL.rows[+t.dataset.bkph].ph = C.norm(t.value); }
  else if (t.dataset.bkpay != null) { BKL.rows[+t.dataset.bkpay].pay = bkMoney(t.value); bkRender(); }
  else if (t.id === 'bkPayMode') { BKL.payMode = t.value; $('#bkFixL').hidden = t.value !== 'fixed'; }
  else if (t.id === 'bkMt' || t.id === 'bkTx') { BKL.mt = $('#bkMt').value; BKL.tx = $('#bkTx').value; }
});
$('#bkOut').addEventListener('input', e => { if (!BKL) return; const t = e.target; if (t.id === 'bkPh') BKL.ph = t.value; if (t.id === 'bkFix') BKL.fix = t.value; if (t.id === 'bkTx') BKL.tx = t.value; if (t.dataset.bkph != null) BKL.rows[+t.dataset.bkph].ph = C.norm(t.value); });
$('#bkOut').addEventListener('click', e => { if (!BKL) return; const b = e.target.closest('button'); if (!b) return;
  const live = () => BKL.rows.filter(r => r.lvl !== 'bad' && r.on);
  if (b.dataset.bks) { for (const r of BKL.rows) if (r.lvl !== 'bad') r.on = b.dataset.bks === 'none' ? false : b.dataset.bks === 'ok' ? r.lvl === 'ok' : (r.on || r.lvl === 'warn' || r.lvl === 'ok'); bkRender(); }
  else if (b.id === 'bkPhGo') { const v = C.norm($('#bkPh').value); if (!v) return toast('Nhập SĐT hoặc tên người nhận'); const all = $('#bkPhMode').value === 'all'; let n = 0;
    for (const r of live()) if (all || !r.ph) { r.ph = v; n++; } bkRender(); toast(`Đã gán “${v}” cho ${n} dòng`); }
  else if (b.id === 'bkPayGo') { const m = $('#bkPayMode').value; BKL.payMode = m; const fix = bkMoney($('#bkFix').value); if (m === 'fixed') { if (!fix) return toast('Nhập số tiền mỗi người'); BKL.fix = $('#bkFix').value; }
    let n = 0; for (const r of live()) { r.pay = m === 'none' ? 0 : m === 'full' ? r.due : m === 'col' ? (r.amount != null ? bkMoney(r.amount) : 0) : fix; n++; } bkRender(); toast(`Đã gán tiền cho ${n} dòng`); }
  else if (b.id === 'bkCancel') { BKL = null; bkRender(); }
  else if (b.id === 'bkExp') bkExport();
  else if (b.id === 'bkGo') bkCommit();
});
function bkCommit(){
  const sel = BKL.rows.filter(r => r.on && r.lvl !== 'bad' && !r.over); if (!sel.length) return;
  const payN = sel.filter(r => r.pay > 0).length; let mt = { method: 'TM', txn: '' };
  if (payN) { mt = readMethod('bk'); if (!mt) return; }
  const go = () => {
    const done = [], skip = []; let sumDue = 0, sumPay = 0;
    for (const x of sel) {
      /* kiểm tra lại ngay lúc ghi (phòng khi máy khác vừa đăng ký) */
      if (activeReg(x.id)) { skip.push([x, 'Vừa có đăng ký khác']); continue; }
      const r = makeRetake(x.id, x.date || BKL.regDate, BKL.exam, 'Đăng ký hàng loạt' + (BKL.src ? ' · ' + BKL.src : ''), x.ph, '');
      if (!r) { skip.push([x, makeRetake.full ? 'Đợt đã đủ số lượng giới hạn' : 'Không cần thi lại tại đợt này']); continue; }
      { const is = cccdIssues(x.id, (H.people.get(x.id) || {}).dob); if (is.length) { r.cccdChecked = { at: nowISO(), by: curUser() || '', issues: is, bulk: true }; logA('Đăng ký dù CCCD có dấu hiệu sai (hàng loạt)', x.id, r.name, is.join('; ')); } }
      let p = null; const amt = Math.min(x.pay || 0, regTotals(r).left);
      if (amt > 0) p = addPay({ regId: r.id, cccd: r.cccd, date: todayISO(), amount: amt, method: mt.method, txn: mt.txn, note: 'Thu khi đăng ký hàng loạt' });
      const t = regTotals(r); sumDue += cashTotals(r).due; sumPay += amt; done.push({ x, r, p, t });
    }
    logA('Đăng ký hàng loạt', '', '', `${done.length} người · đợt ${fd(BKL.exam)} · phải thu ${money(sumDue)} · đã thu ${money(sumPay)}${payN ? ' (' + PM[mt.method] + (mt.txn ? ' ' + mt.txn : '') + ')' : ''}${skip.length ? ` · bỏ qua lúc ghi ${skip.length}` : ''}`);
    save(); renderAll();
    const bad = BKL.rows.filter(r => r.lvl === 'bad' || r.over || !r.on).map(r => [r, r.over ? 'Vượt giới hạn đợt' : r.lvl === 'bad' ? r.notes.join('; ') : 'Không chọn (' + (r.warn.join('; ') || 'bỏ tick') + ')']).concat(skip);
    BKL.result = { done, bad, sumDue, sumPay };
    $('#bkOut').innerHTML = `<div class="alert ok" style="margin-top:10px"><b>Đã đăng ký ${done.length} người</b> vào đợt ${esc(dotLabel(BKL.exam))} · phải thu ${money(sumDue)} đ · đã ghi thu ${money(sumPay)} đ · còn nợ ${money(sumDue - sumPay)} đ.${bad.length ? `<br>Không đăng ký: ${bad.length} dòng (xem trong file kết quả).` : ''}</div>
      <div class="row" style="margin-top:8px"><button type="button" class="b p" id="bkRes">Xuất file kết quả (Excel)</button><button type="button" class="b" id="bkNew">Nhập danh sách khác</button><button type="button" class="b" onclick="switchTab('tl');$('#tlDot').value='${BKL.exam}';renderTL()">Xem danh sách đợt</button></div>`;
    $('#bkRes').onclick = bkResultExport; $('#bkNew').onclick = () => { $('#tlBulk').value = ''; BKL = null; bkRender(); $('#tlBulk').focus(); };
    $('#tlBulk').value = ''; toast(`Đã đăng ký ${done.length} người`); capNotice(BKL.exam);
  };
  const label = `Đăng ký hàng loạt ${sel.length} người${payN ? `, ghi thu ${payN} người` : ''}`;
  guardStorage(label, go);
}
function bkExport(){
  exportXlsx(`KIEM_TRA_DS_DANG_KY_${todayISO()}.xlsx`, [['Kiem tra', BKL.rows.map(r => ({ 'Dòng': r.line, 'CCCD': r.id || r.cccd || '', 'Họ tên (dữ liệu)': r.dname || '', 'Họ tên (danh sách)': r.name || '', 'Thi lại': r.need ? ndLabel(r.need) : '', 'Lệ phí': r.due ?? '', 'SĐT / người nhận': r.ph || '', 'Tiền nộp': r.pay || '', 'Kết quả kiểm tra': r.over ? 'BỎ QUA: vượt giới hạn đợt' : r.lvl === 'bad' ? 'BỎ QUA: ' + r.notes.join('; ') : r.lvl === 'warn' ? 'XEM LẠI: ' + r.warn.join('; ') : 'Hợp lệ', 'Chọn': r.on && r.lvl !== 'bad' && !r.over ? 'x' : '' })), { title: `Kiểm tra danh sách đăng ký hàng loạt · đợt ${dotLabel(BKL.exam)}`, wide: { 'Kết quả kiểm tra': 60 } }]]);
}
function bkResultExport(){
  const R = BKL.result;
  exportXlsx(`KET_QUA_DANG_KY_HANG_LOAT_${(BKL.exam || '').replace(/-/g, '')}_${todayISO()}.xlsx`, [
    ['Da dang ky', R.done.map(({ x, r, p, t }, i) => ({ 'STT': i + 1, 'Họ và tên': r.name, 'CCCD': r.cccd, 'SĐT / người nhận': r.phone || '', 'Nội dung SH lại': ndLabel(r.parts), 'Lệ phí': cashTotals(r).due, 'Đã nộp': cashTotals(r).paid, 'Còn nợ': t.left, 'Số phiếu thu': p ? p.no : '', 'Hình thức': p ? PM[p.method] : '' })), { title: `Đã đăng ký thi lại đợt ${dotLabel(BKL.exam)} (${R.done.length} người)` }],
    ['Khong dang ky', R.bad.map(([x, why], i) => ({ 'STT': i + 1, 'Dòng trong DS': x.line, 'CCCD': x.id || x.cccd || '', 'Họ tên': x.dname || x.name || '', 'Lý do': why })), { title: 'Các dòng không đăng ký', wide: { 'Lý do': 70 } }]]);
}

/* ---------------- KIỂM TRA SỐ CCCD CÓ DẤU HIỆU SAI ----------------
   CCCD 12 số: 3 số đầu = mã tỉnh nơi khai sinh, số thứ 4 = giới tính + thế kỷ (0/1: 1900–1999, 2/3: 2000–2099), số 5–6 = 2 số cuối năm sinh. */
function cccdIssues(id, dob){
  id = String(id || ''); const out = []; if (!/^\d{12}$/.test(id)) return id.length === 9 ? [] : ['CCCD không đủ 12 số'];
  if (!PROV.has(id.slice(0, 3))) out.push(`mã tỉnh “${id.slice(0, 3)}” không tồn tại`);
  if (!'0123'.includes(id[3])) { out.push(`số thứ 4 là “${id[3]}” (chỉ có 0–3)`); return out; }
  const yr = (+id[3] < 2 ? 1900 : 2000) + +id.slice(4, 6), dy = (String(dob || '').match(/(19|20)\d{2}/) || [])[0], now = +todayISO().slice(0, 4);
  if (yr > now) out.push(`số CCCD cho năm sinh ${yr} (không hợp lý)${dy ? `, dữ liệu ghi năm ${dy}` : ''}`);
  else if (dy && +dy !== yr) out.push(`năm sinh theo CCCD là ${yr}, dữ liệu ghi năm ${dy}`);
  return out;
}
function cccdWarnHtml(id, dob, withCheck){
  const is = cccdIssues(id, dob); if (!is.length) return '';
  return `<div class="alert bad" style="margin:8px 0"><b>⚠ Số CCCD ${esc(id)} có dấu hiệu sai:</b> ${is.map(esc).join('; ')}.<br><span class="small">Đối chiếu với thẻ CCCD gốc của học viên. Nếu số trong dữ liệu Hội đồng sai thì báo Hội đồng sửa để khỏi lệch hồ sơ khi sát hạch / cấp GPLX.</span>${ccChk(id) ? `<div class="small r-D" style="margin-top:4px">✓ Đã đối chiếu ${fd(ccChk(id).at.slice(0, 10))}${ccChk(id).by ? ' · ' + esc(ccChk(id).by) : ''}: ${esc(ccChk(id).note || '')}</div>` : ''}${withCheck ? `<label class="small" style="display:flex;gap:6px;margin-top:6px;font-weight:600"><input type="checkbox" id="cwOk"${ccChk(id) ? ' checked' : ''}> Đã đối chiếu CCCD gốc, vẫn đăng ký cho người này</label>` : ''}</div>`;
}

/* =====================================================================
   MỤC "SAI SÓT CCCD": tự động lọc tất cả trường hợp CCCD có dấu hiệu sai
   ===================================================================== */
const ccChk = id => (S.cccdChk || []).find(c => c.id === id && !c.off);
function ccMark(id, note, quiet){ S.cccdChk = S.cccdChk || []; let c = S.cccdChk.find(x => x.id === id);
  if (!c) { c = { id }; S.cccdChk.push(c); } Object.assign(c, { off: false, at: nowISO(), by: curUser() || '', note: note || '' });
  if (!quiet) { const p = H.people.get(id); logA('Đã đối chiếu CCCD gốc', id, p ? p.name : '', note || ''); save(); renderAll(); } }
let ccCache = { key: '', list: [] };
function ccScan(){
  const key = [H.people.size, H.at, (H.issues || []).length].join('|');
  if (ccCache.key !== key) ccCache = { key, list: ccScanPeople() };
  const out = ccCache.list.slice(), add = (type, id, name, dob, detail, extra) => out.push(Object.assign({ type, id, name, dob, detail }, extra || {}));
  const seenReg = new Set();
  for (const r of S.regs) if (!r.cancelled && !H.people.has(r.cccd) && !seenReg.has(r.cccd)) { seenReg.add(r.cccd); add('Đăng ký có CCCD không có trong dữ liệu', r.cccd, r.name, r.dob, `${r.kind === 'lai' ? 'Đăng ký thi lại' : 'Hồ sơ'} đợt ${fd(r.examDate)} — CCCD không khớp ai trong kết quả sát hạch`); }
  return out;
}
function ccScanPeople(){
  const out = [], add = (type, id, name, dob, detail, extra) => out.push(Object.assign({ type, id, name, dob, detail }, extra || {}));
  const byNd = new Map();
  for (const p of H.people.values()) {
    const is = cccdIssues(p.id, p.dob); if (is.length) add('Số CCCD sai quy tắc', p.id, p.name, p.dob, is.join('; '));
    if (p.names && p.names.size > 1) add('Một CCCD nhiều tên', p.id, p.name, p.dob, 'Các tên trong dữ liệu: ' + [...p.names].join(' / '));
    const k = fold(p.name).replace(/\s+/g, ' ').trim() + '|' + String(p.dob || '').trim(); if (p.dob) (byNd.get(k) || byNd.set(k, []).get(k)).push(p);
  }
  for (const g of byNd.values()) if (g.length > 1) { const ids = g.map(p => p.id);
    for (const p of g) { const o = ids.filter(x => x !== p.id), diff = o.map(x => [...x].filter((ch, i) => ch !== p.id[i]).length);
      const near = Math.min(...diff) <= 2;
      add(near ? 'Nghi gõ nhầm CCCD (cùng tên + ngày sinh, lệch 1–2 số)' : 'Cùng tên + ngày sinh, khác CCCD (có thể 2 người)', p.id, p.name, p.dob, `Cùng tên, cùng ngày sinh với CCCD ${o.join(', ')}${near ? ' — chỉ lệch ' + Math.min(...diff) + ' số, nghi một người bị nhập 2 số CCCD' : ''}`, { group: ids.slice().sort().join(',') }); } }
  for (const x of H.issues || []) if (x.type === 'CCCD sai độ dài') add('Dòng kết quả bị loại vì CCCD sai', x.cccd, x.name, '', `${x.detail}${x.where ? ' · ' + x.where : ''} — dòng này không được đưa vào dữ liệu`, { noMark: true });
  return out;
}
function ccBadge(){ const n = ccScan().filter(x => !x.noMark && !ccChk(x.id)).length, b = $('#nCccd'); if (b) { b.hidden = !n; b.textContent = n; b.title = n + ' trường hợp CCCD chưa đối chiếu'; } return n; }
function ccRows(){
  const type = $('#ccType').value, st = $('#ccState').value, sc = $('#ccScope').value, q = fold($('#ccSearch').value), qd = $('#ccSearch').value.replace(/\D/g, '');
  return ccScan().filter(x => (!type || x.type === type) && (!st || (st === 'done' ? !!ccChk(x.id) : !ccChk(x.id) && !x.noMark))
    && (!sc || (sc === 'reg' ? !!activeReg(x.id) : ((H.ev.get(x.id) || {}).status || 'X') !== 'DAT'))
    && (!q || (qd.length >= 3 ? String(x.id).includes(qd) : fold(x.name || '').includes(q))));
}
window.renderCccd = () => {
  const all = ccScan(), types = [...new Set(all.map(x => x.type))], cur = $('#ccType').value;
  $('#ccType').innerHTML = '<option value="">Tất cả</option>' + types.map(t => `<option value="${esc(t)}">${esc(t)} (${all.filter(x => x.type === t).length})</option>`).join('');
  $('#ccType').value = types.includes(cur) ? cur : '';
  const open = all.filter(x => !x.noMark && !ccChk(x.id)), reg = open.filter(x => activeReg(x.id));
  $('#ccKpi').innerHTML = [['Tổng trường hợp', all.length, ''], ['Chưa đối chiếu', open.length, open.length ? 'bad' : 'ok'], ['Đang có đăng ký thi lại · chưa đối chiếu', reg.length, reg.length ? 'warn' : 'ok'], ['Đã đối chiếu', all.filter(x => ccChk(x.id)).length, 'ok']]
    .map(([l, v, c]) => `<div class="kpi ${c}"><span>${l}</span><b>${v}</b></div>`).join('');
  const rows = ccRows().sort((a, b) => (!!ccChk(a.id) - !!ccChk(b.id)) || (!!activeReg(b.id) - !!activeReg(a.id)) || C.viNameCmp(a.name || '', b.name || '')); /* chưa đối chiếu + đang đăng ký lên đầu */
  $('#ccTable').innerHTML = rows.length ? `<table><tr><th class="num">STT</th><th>Loại</th><th>Họ tên</th><th>CCCD</th><th>Ngày sinh</th><th>Chi tiết</th><th>Thi lần cuối</th><th>Đăng ký thi lại</th><th>Đối chiếu</th><th></th></tr>${rows.map((x, i) => { const ev = H.ev.get(x.id), ar = activeReg(x.id), c = ccChk(x.id);
    return `<tr><td class="num">${i + 1}</td><td class="small">${esc(x.type)}</td><td>${H.people.has(x.id) ? `<a href="#" data-ccq="${esc(x.id)}">${esc(x.name || '')}</a>` : esc(x.name || '')}</td><td class="mono">${esc(mask(x.id || ''))}</td><td class="mono">${esc(dobText(x.dob))}</td>
      <td class="small" style="white-space:normal;min-width:260px;color:var(--bad)">${esc(x.detail)}</td><td class="mono">${ev ? fd(ev.lastDate) : ''}</td><td class="small">${ar ? `đợt ${fd(ar.examDate)}` : ''}</td>
      <td class="small">${c ? `<span class="r-D">✓ ${fd(c.at.slice(0, 10))}${c.by ? ' · ' + esc(c.by) : ''}</span>${c.note ? `<div class="muted">${esc(c.note)}</div>` : ''}` : x.noMark ? '<span class="muted">sửa trong file kết quả</span>' : '<span class="r-T">Chưa</span>'}</td>
      <td class="act">${x.noMark ? '' : c ? `<button class="b s" data-ccun="${esc(x.id)}">Bỏ đánh dấu</button>` : `<button class="b s p" data-ccok="${esc(x.id)}">Đã đối chiếu…</button>`}</td></tr>`; }).join('')}</table>`
    : `<div class="empty">${all.length ? 'Không có trường hợp nào khớp bộ lọc.' : H.people.size ? '✓ Không phát hiện sai sót CCCD nào trong dữ liệu.' : 'Chưa nạp dữ liệu kết quả sát hạch.'}</div>`;
  ccBadge();
};
['ccType', 'ccState', 'ccScope', 'ccSearch'].forEach(i => $('#' + i).addEventListener('input', renderCccd));
$('#ccTable').addEventListener('click', e => {
  const q = e.target.closest('[data-ccq]'); if (q) { e.preventDefault(); switchTab('quay'); $('#q').value = q.dataset.ccq; showPerson(q.dataset.ccq); return; }
  const ok = e.target.closest('[data-ccok]'); if (ok) { const id = ok.dataset.ccok, p = H.people.get(id) || {};
    return dialog(`<h2>Đã đối chiếu CCCD · ${esc(p.name || id)}</h2><p class="small">CCCD <span class="mono">${esc(id)}</span> · ngày sinh ${esc(dobText(p.dob))}</p>
      <label class="f">Kết quả đối chiếu<select id="ccRes"><option>Số CCCD đúng, dữ liệu Hội đồng sai ngày sinh / tên — đã báo sửa</option><option>Số CCCD trong dữ liệu sai — đã báo Hội đồng sửa</option><option>Đúng người, không sai (trường hợp đặc biệt)</option><option>Hai CCCD là hai người khác nhau</option><option>Khác (ghi chú bên dưới)</option></select></label>
      <label class="f" style="margin-top:8px">Ghi chú<input id="ccNote" placeholder="vd: thẻ CCCD gốc ghi …"></label>`, () => ccMark(id, $('#ccRes').value + ($('#ccNote').value.trim() ? ' · ' + $('#ccNote').value.trim() : '')), 'Lưu'); }
  const un = e.target.closest('[data-ccun]'); if (un) { const c = (S.cccdChk || []).find(x => x.id === un.dataset.ccun); if (c) { c.off = true; c.at = nowISO(); logA('Bỏ đánh dấu đối chiếu CCCD', c.id, '', ''); save(); renderAll(); } }
});
$('#ccExport').onclick = () => { const rows = ccRows(); if (!rows.length) return toast('Không có dòng nào');
  exportXlsx(`SAI_SOT_CCCD_${todayISO()}.xlsx`, [['Sai sot CCCD', rows.map((x, i) => { const ev = H.ev.get(x.id), ar = activeReg(x.id), c = ccChk(x.id);
    return { 'STT': i + 1, 'Loại sai sót': x.type, 'Họ và tên': x.name || '', 'CCCD': x.id || '', 'Ngày sinh': dobText(x.dob), 'Chi tiết': x.detail, 'Thi lần cuối': ev ? fd(ev.lastDate) : '', 'Đăng ký thi lại': ar ? fd(ar.examDate) : '', 'Đã đối chiếu': c ? 'x' : '', 'Kết quả đối chiếu': c ? c.note : '', 'Người / ngày đối chiếu': c ? `${c.by || ''} ${fd(c.at.slice(0, 10))}`.trim() : '' }; }),
    { title: 'Danh sách CCCD có dấu hiệu sai cần đối chiếu', wide: { 'Chi tiết': 60, 'Kết quả đối chiếu': 45 } }]]); };
{ const o = renderAll; renderAll = function(){ const r = o.apply(this, arguments); try { ccBadge(); if ((document.querySelector('section.tab.on') || {}).id === 't-cccd') renderCccd(); } catch(e){ console.warn(e); } return r; }; }
PAGE_HELP.cccd = ['Tự động quét toàn bộ dữ liệu sát hạch và đăng ký, lọc ra mọi trường hợp CCCD có dấu hiệu sai: sai mã tỉnh, sai số thứ 4, năm sinh theo CCCD lệch / không hợp lý; một CCCD nhiều tên; cùng tên + ngày sinh nhưng 2 CCCD (nghi trùng người); đăng ký có CCCD không có trong dữ liệu; dòng kết quả bị loại vì CCCD sai.', 'Đối chiếu thẻ CCCD gốc rồi bấm “Đã đối chiếu…”, chọn kết quả, ghi chú. Số trên menu = số trường hợp chưa đối chiếu.', 'Xuất Excel để báo Hội đồng sửa một lượt.'];

/* =====================================================================
   CHỌN NHANH SĐT / NGƯỜI NHẬN VÀ SỐ TIỀN (giá trị đã nhập từ 2 lần trở lên)
   Lấy từ chính sổ (đăng ký, phiếu thu) → không lưu thêm, đổi máy cùng thư mục dữ liệu vẫn có.
   ===================================================================== */
let qpCache = { k: '', ph: [], am: [] };
function qpStats(){
  const k = S.regs.length + '|' + S.pays.length + '|' + (S.savedAt || ''); if (qpCache.k === k) return qpCache;
  const ph = new Map(), am = new Map();
  for (const r of S.regs) { const v = C.norm(r.phone); if (!v) continue; const key = phoneKey(v), o = ph.get(key) || { v, n: 0, last: '' }; o.n++; const at = r.createdAt || r.regDate || ''; if (at >= o.last) { o.last = at; o.v = v; } ph.set(key, o); }
  for (const p of S.pays) { if (!(p.amount > 0) || p.method === 'BL') continue; const o = am.get(p.amount) || { v: p.amount, n: 0, last: '' }; o.n++; if ((p.createdAt || p.date || '') >= o.last) o.last = p.createdAt || p.date || ''; am.set(p.amount, o); }
  const pick = m => [...m.values()].filter(o => o.n >= 2).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last));
  qpCache = { k, ph: pick(ph), am: pick(am) }; return qpCache;
}
/* Lệ phí còn phải nộp nếu đăng ký người này vào đợt ex (đã trừ tiền bảo lưu) */
function dueFor(id, ex, regDate){ const e2 = evalFor(id, ex); if (!e2 || e2.status === 'DAT') return 0; const f = C.fee(e2, S.cfg, regDate || todayISO());
  const cr = creditsOf(id).reduce((a, c) => a + Object.keys(c.items).filter(k => f.items[k]).reduce((s2, k) => s2 + Math.min(creditLeft(c, k), f.items[k]), 0), 0); return Math.max(0, f.total - cr); }
function attachQP(inp, kind, getDue, fullLabel){
  if (!inp) return; inp.setAttribute('autocomplete', 'off'); inp.setAttribute('autocorrect', 'off');
  let box = inp.nextElementSibling; if (!box || !box.classList.contains('qp')) { box = document.createElement('div'); box.className = 'qp'; inp.insertAdjacentElement('afterend', box); }
  const draw = () => {
    const st = qpStats(), html = [];
    if (kind === 'phone') { const q = fold(inp.value).trim(), qd = inp.value.replace(/\D/g, '');
      const list = st.ph.filter(o => !q || (qd.length >= 3 ? o.v.replace(/\D/g, '').includes(qd) : fold(o.v).includes(q))).filter(o => phoneKey(o.v) !== phoneKey(inp.value)).slice(0, 8);
      list.forEach(o => html.push(`<button type="button" class="qp-c" data-v="${esc(o.v)}" title="Đã dùng ${o.n} lần">${esc(o.v)}<i>${o.n}</i></button>`)); }
    else { const due = getDue ? getDue() : null, cur = toNum(inp.value);
      if (due) html.push(`<button type="button" class="qp-c full" data-v="${due}" title="Điền đúng số còn phải nộp">${fullLabel || 'Nộp đủ'} ${money(due)}</button>`);
      st.am.filter(o => o.v !== due).slice(0, 6).forEach(o => { const over = due != null && o.v > due;
        html.push(`<button type="button" class="qp-c${over ? ' off' : ''}" data-v="${o.v}" ${over ? 'disabled title="Lớn hơn số phải nộp"' : `title="Đã dùng ${o.n} lần"`}>${money(o.v)}<i>${o.n}</i></button>`); });
      if (cur) html.push(`<button type="button" class="qp-c clr" data-v="" title="Xoá số tiền (nộp sau)">✕</button>`); }
    box.innerHTML = html.join(''); box.hidden = !html.length;
  };
  box.onmousedown = e => e.preventDefault(); /* không làm mất focus ô nhập */
  box.onclick = e => { const b = e.target.closest('.qp-c'); if (!b || b.disabled) return; inp.value = kind === 'amount' && b.dataset.v ? money(+b.dataset.v) : b.dataset.v;
    inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); draw(); };
  inp.addEventListener('input', draw); inp.qpDraw = draw; draw();
}

/* =====================================================================
   BỘ NHỚ & DỌN DẸP: đo dung lượng, phân loại giữ / dọn, dọn rác an toàn, kiểm tra hoạt động
   ===================================================================== */
const jsz = v => { try { return new Blob([JSON.stringify(v ?? null)]).size; } catch(e){ return 0; } };
const IDBX = {
  keys(){ return new Promise(r => { if (!IDB.db) return r([]); try { const out = []; const q = IDB.db.transaction('kv').objectStore('kv').openCursor(); q.onsuccess = () => { const c = q.result; if (!c) return r(out); out.push({ k: String(c.key), nul: c.value == null, size: c.value instanceof Blob ? c.value.size : (c.value && c.value.base instanceof Blob) ? c.value.base.size + ((c.value.view && c.value.view.size) || 0) : jsz(c.value) }); c.continue(); }; q.onerror = () => r(out); } catch(e){ r([]); } }); },
  del(k){ return new Promise(r => { if (!IDB.db) return r(false); try { const t = IDB.db.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = () => r(true); t.onerror = () => r(false); } catch(e){ r(false); } }); }
};
const DAY = 864e5, ago = iso => iso ? (Date.now() - new Date(iso).getTime()) / DAY : 0;
/* Các việc dọn: tính ra số lượng / dung lượng sẽ giải phóng; run() thực hiện */
function memJobs(ctx){
  const J = [];
  /* Ảnh QR tải lên không còn dùng (đợt dùng QR tự tạo, hoặc đợt đã thi xong hơn 30 ngày) */
  const qrDots = (S.dots || []).filter(o => o.qr && (o.qrMode !== 'image' || (dotDone(o.date) && ago(o.date) > 30)));
  J.push({ id: 'qr', lv: 'g', name: 'Ảnh QR tải lên không còn dùng', n: qrDots.length, size: qrDots.reduce((a, o) => a + (o.qr || '').length, 0),
    why: 'Đợt đang dùng QR VietQR tự tạo (nét hơn) hoặc đã thi xong trên 30 ngày; ảnh cũ chỉ chiếm chỗ trong file sổ.', run: () => { qrDots.forEach(o => { o.qr = ''; o.qrMode = 'auto'; }); return qrDots.length; } });
  /* Dấu xoá đồng bộ (tombstone) cũ hơn 180 ngày */
  const oldT = Object.entries(S.tomb || {}).filter(([, at]) => ago(at) > 180), oldR = Object.entries(S.revive || {}).filter(([, at]) => ago(at) > 180);
  J.push({ id: 'tomb', lv: 'w', name: 'Dấu xoá đồng bộ cũ hơn 180 ngày', n: oldT.length + oldR.length, size: jsz(Object.fromEntries(oldT.concat(oldR))),
    why: 'Dùng để máy khác biết bản ghi đã bị xoá. Sau 180 ngày mọi máy đã đồng bộ; chỉ cần giữ nếu có máy nửa năm chưa mở tool.', run: () => { oldT.forEach(([k]) => delete S.tomb[k]); oldR.forEach(([k]) => delete S.revive[k]); return oldT.length + oldR.length; } });
  /* Thùng rác cũ hơn 90 ngày */
  const oldTr = (S.trash || []).filter(t => ago(t.at) > 90);
  J.push({ id: 'trash', lv: 'w', name: 'Thùng rác cũ hơn 90 ngày', n: oldTr.length, size: jsz(oldTr),
    why: 'Bản ghi đã xoá từ lâu, không khôi phục nữa. Xoá vĩnh viễn: số phiếu của khoản thu bị xoá được ghi lại trong nhật ký để đối chiếu.',
    run: () => { for (const t of oldTr) { const nos = (t.pays || (t.pay ? [t.pay] : [])).map(p => p.no).filter(Boolean); logA('Xoá vĩnh viễn (dọn dẹp)', (t.reg || t.pay || t.rut || {}).cccd, (t.reg || t.rut || {}).name, t.type + (nos.length ? ' · số phiếu ' + nos.join(', ') : '')); }
      const ids = new Set(oldTr.map(t => t.id)); S.trash = S.trash.filter(t => !ids.has(t.id)); return oldTr.length; } });
  /* Nhật ký cũ → chuyển sang lưu trữ theo tháng (không mất) */
  const keep = +(S.cfg.logKeepMonths || 6), cutD = new Date(); cutD.setMonth(cutD.getMonth() - keep); const cut = cutD.toISOString().slice(0, 7), oldL = (S.log || []).filter(l => l.at.slice(0, 7) < cut);
  J.push({ id: 'log', lv: 'g', name: `Nhật ký cũ hơn ${keep} tháng → chuyển sang lưu trữ`, n: oldL.length, size: jsz(oldL),
    why: 'Không xoá: chuyển sang file nhật ký theo tháng (thư mục nhat_ky) và vẫn xem được ở tab Nhật ký → “Xem lưu trữ”. File sổ nhẹ hơn, lưu nhanh hơn.', run: async () => { await FS.archiveLog(); return oldL.length; } });
  /* Bộ nhớ trình duyệt */
  const arcIdb = ctx.idb.filter(x => x.k.startsWith('logArc:') && ctx.nhatky.includes(`nhat_ky_${x.k.slice(7)}.json`)); /* chỉ bản sao đã có file trong thư mục */
  J.push({ id: 'idbArc', lv: ctx.fsReady ? 'g' : 'w', name: 'Bản sao nhật ký lưu trữ trong trình duyệt', n: arcIdb.length, size: arcIdb.reduce((a, x) => a + x.size, 0),
    why: ctx.fsReady ? 'Chỉ tính các tháng đã có file trong thư mục dữ liệu (nhat_ky). Bản sao trong trình duyệt chỉ để xem nhanh; xem lưu trữ vẫn đọc từ thư mục.' : 'Chưa mở thư mục dữ liệu: đây có thể là bản duy nhất — chỉ dọn khi đã chọn thư mục.',
    run: async () => { if (!FS.ready()) return 0; for (const x of arcIdb) await IDBX.del(x.k); return arcIdb.length; }, need: () => FS.ready() });
  const nulK = ctx.idb.filter(x => x.nul);
  J.push({ id: 'idbNull', lv: 'g', name: 'Khoá rỗng trong bộ nhớ trình duyệt', n: nulK.length, size: nulK.reduce((a, x) => a + x.k.length * 2 + 4, 0),
    why: 'Bản chụp sổ cũ đã bị xoá nội dung nhưng còn để lại tên khoá. Xoá cho gọn, không ảnh hưởng gì.', run: async () => { for (const x of nulK) await IDBX.del(x.k); return nulK.length; } });
  const stale = ctx.dangMo.filter(f => Date.now() - f.at > DAY && !f.name.startsWith('_'));
  J.push({ id: 'dangmo', lv: 'g', name: 'Dấu “máy đang mở” cũ (thư mục dang_mo)', n: stale.length, size: stale.reduce((a, f) => a + f.size, 0),
    why: 'Máy đóng tool đột ngột để lại dấu này, làm tool báo nhầm “có máy khác đang mở”. Chỉ xoá dấu cũ hơn 1 ngày.', run: async () => { const d = await FS.sub('dang_mo'); for (const f of stale) await d.removeEntry(f.name).catch(() => {}); return stale.length; } });
  const hong = ctx.hong.filter(f => Date.now() - f.at > 180 * DAY);
  J.push({ id: 'hong', lv: 'w', name: 'File hỏng đã cất cũ hơn 180 ngày (sao_luu/hong)', n: hong.length, size: hong.reduce((a, f) => a + f.size, 0),
    why: 'File dữ liệu lỗi / bị sửa tay tool đã cất lại để điều tra. Sau 180 ngày thường không cần nữa.', run: async () => { const d = await FS.sub('sao_luu/hong'); for (const f of hong) await d.removeEntry(f.name).catch(() => {}); return hong.length; } });
  return J;
}
/* Các mục phải giữ (để hiển thị dung lượng + lý do) */
function memKeepRows(){
  const dotsNoQr = (S.dots || []).map(o => Object.assign({}, o, { qr: '' }));
  return [
    ['Đăng ký thi lại / hồ sơ', S.regs.length, jsz(S.regs), 'Ai đăng ký đợt nào, phần thi, lệ phí — gốc của mọi danh sách, tổng kết.'],
    ['Khoản thu, chi, chuyển bảo lưu', S.pays.length, jsz(S.pays), 'Tiền thật đã thu / hoàn; số phiếu liên tục. Xoá là mất chứng từ.'],
    ['Chốt quỹ, bộ đếm số phiếu', (S.closings || []).length, jsz(S.closings) + jsz(S.seq), 'Biên bản bàn giao quỹ; số phiếu PT/PC/BL không được nhảy lùi.'],
    ['Tiền bảo lưu', (S.credits || []).length, jsz(S.credits), 'Tiền học viên vắng / trượt còn giữ để trừ đợt sau.'],
    ['Đợt thi (không tính ảnh QR)', (S.dots || []).length, jsz(dotsNoQr), 'Ngày, tên, giới hạn, giờ, địa điểm từng đợt.'],
    ['Rút hồ sơ', (S.withdrawals || []).length, jsz(S.withdrawals), 'Biên bản rút, tiền hoàn, giấy tờ trả lại.'],
    ['Khóa mới dự kiến', (S.khoa || []).length, jsz(S.khoa), 'Số liệu nhận hồ sơ khóa mới để đối chiếu.'],
    ['Lịch sử liên hệ, đối chiếu CCCD', Object.values(S.contacts || {}).reduce((a, l) => a + l.length, 0) + (S.cccdChk || []).length, jsz(S.contacts) + jsz(S.cccdChk), 'Ai đã gọi / nhắn, ai đã đối chiếu CCCD gốc.'],
    ['Người dùng, cài đặt, tài khoản ngân hàng', (S.users || []).length, jsz(S.users) + jsz(S.cfg), 'Quyền, mã PIN, bảng giá, quy tắc tính phí.'],
    ['Nhật ký thao tác (đang giữ trong sổ)', (S.log || []).length, jsz(S.log), 'Bằng chứng khi có tranh chấp; phần cũ chuyển sang lưu trữ, không xoá.'],
    ['Kết quả sát hạch đã nạp', H.attempts.length, jsz(H.attempts), 'Lịch sử thi của ' + H.people.size.toLocaleString('vi-VN') + ' người — tính bảo lưu, lệ phí. Nạp lại được từ file gốc nhưng mất thời gian.']];
}
let memCtx = null;
async function memMeasure(){
  const ctx = { idb: await IDBX.keys(), fsReady: FS.ready(), dirs: [], dangMo: [], hong: [], nhatky: [], est: null, persisted: null };
  try { ctx.est = await navigator.storage.estimate(); } catch(e){} try { ctx.persisted = await navigator.storage.persisted(); } catch(e){}
  if (ctx.fsReady) { for (const [path, name, desc, keep] of BM_DIRS) { const fs = await listDir(path); const files = (fs || []).filter(f => path || /\.json$/.test(f.name)); ctx.dirs.push({ path, name, keep, n: files.length, size: files.reduce((a, f) => a + f.size, 0) }); }
    ctx.dangMo = (await listDir('dang_mo')) || []; ctx.hong = (await listDir('sao_luu/hong')) || []; ctx.nhatky = ((await listDir('nhat_ky')) || []).filter(f => f.size > 20).map(f => f.name); }
  ctx.sState = jsz(S); ctx.lsSize = (() => { let n = 0; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + (localStorage.getItem(k) || '').length; } } catch(e){} return n * 2; })();
  return ctx;
}
window.renderMem = async () => {
  const el = $('#memTable'); if (!el) return; el.innerHTML = '<div class="small muted">Đang đo…</div>';
  const ctx = memCtx = await memMeasure(), jobs = memJobs(ctx), keepR = memKeepRows();
  const used = ctx.est ? ctx.est.usage : 0, quota = ctx.est ? ctx.est.quota : 0, folder = ctx.dirs.reduce((a, d) => a + d.size, 0), clean = jobs.filter(j => j.n).reduce((a, j) => a + j.size, 0);
  $('#memKpi').innerHTML = [
    ['Trình duyệt (máy này)', used ? `${fmtSize(used)}<span class="small muted"> / ${fmtSize(quota)}</span>` : 'không đo được', used / quota > .8 ? 'bad' : 'ok'],
    ['File sổ (so_thu.json)', fmtSize(ctx.sState), ctx.sState > 8 * 1048576 ? 'warn' : 'ok'],
    ['Thư mục dữ liệu + sao lưu', ctx.fsReady ? fmtSize(folder) : 'chưa mở thư mục', ctx.fsReady ? 'ok' : 'warn'],
    ['Dọn được', clean ? fmtSize(clean) : 'không có rác', clean ? 'warn' : 'ok'],
    ['Lưu trữ bền vững', ctx.persisted ? 'Đã bật' : 'Chưa bật', ctx.persisted ? 'ok' : 'warn']].map(([l, v, c]) => `<div class="kpi ${c}"><span>${l}</span><b style="font-size:17px">${v}</b></div>`).join('');
  /* Biểu đồ dung lượng file sổ theo mục */
  const parts = keepR.filter(r => r[0] !== 'Kết quả sát hạch đã nạp').map(r => [r[0], r[2], 'k']).concat([['Ảnh QR đợt', (S.dots || []).reduce((a, o) => a + (o.qr || '').length, 0), 'q'], ['Thùng rác', jsz(S.trash), 't'], ['Dấu xoá đồng bộ', jsz(S.tomb) + jsz(S.revive), 's']]).filter(p => p[1] > 64).sort((a, b) => b[1] - a[1]);
  const tot = parts.reduce((a, p) => a + p[1], 0) || 1, pal = ['#2f6fb2', '#3f8f5a', '#7a5cc2', '#c07a1a', '#b23a48', '#2a9d9d', '#8a8f3a', '#6b6f78', '#d06aa0', '#4f5bd5', '#9c6b3f', '#5a7d2a', '#a05cc2', '#777'];
  const blk = (title, arr, total) => `<div class="small" style="margin-top:6px"><b>${title}</b> · ${fmtSize(total)}</div><div class="mbar">${arr.map((p, i) => `<i style="width:${(p[1] / total * 100).toFixed(2)}%;background:${p[3] || pal[i % pal.length]}" title="${esc(p[0])}: ${fmtSize(p[1])} (${(p[1] / total * 100).toFixed(1)}%)"></i>`).join('')}</div>
    <div class="mleg">${arr.map((p, i) => `<span><b style="background:${p[3] || pal[i % pal.length]}"></b>${esc(p[0])} <span class="muted">${fmtSize(p[1])}</span></span>`).join('')}</div>`;
  const brw = ctx.idb.map(x => [x.k === 'state' ? 'Bản sao sổ (dùng khi chưa mở thư mục)' : x.k === 'hist' ? 'Kết quả sát hạch' : x.k === 'bg' ? 'Ảnh nền' : x.k.startsWith('snap') ? 'Bản chụp sổ để khôi phục khẩn (tự xoay vòng)' : x.k === 'logArcIdx' ? 'Nhật ký lưu trữ (bản sao)' : x.k.startsWith('logArc') ? 'Nhật ký lưu trữ ' + x.k.slice(7) : x.k === 'fsBase' ? 'Bản gốc để gộp dữ liệu nhiều máy' : x.k, x.size]).filter(p => p[1] > 0).sort((a, b) => b[1] - a[1]);
  const brwG = []; brw.forEach(p => { const g = p[0].startsWith('Nhật ký lưu trữ') ? 'Nhật ký lưu trữ (bản sao)' : p[0]; const f = brwG.find(x => x[0] === g); f ? f[1] += p[1] : brwG.push([g, p[1]]); });
  $('#memBar').innerHTML = blk('File sổ thu (so_thu.json)', parts, tot) + (brwG.length ? blk('Bộ nhớ trình duyệt của máy này', brwG, brwG.reduce((a, p) => a + p[1], 0)) : '')
    + (ctx.fsReady ? blk('Thư mục dữ liệu trên ổ đĩa', ctx.dirs.filter(d => d.size).map(d => [d.name, d.size]), folder || 1) : '<div class="alert" style="margin-top:8px">Chưa mở thư mục dữ liệu nên chưa đo được dung lượng trên ổ đĩa.</div>');
  /* Bảng chi tiết */
  const lvl = { k: '<span class="mlv k">PHẢI GIỮ</span>', w: '<span class="mlv w">DỌN CÓ ĐIỀU KIỆN</span>', g: '<span class="mlv g">DỌN AN TOÀN</span>' };
  el.innerHTML = `<table><tr><th>Mức</th><th>Mục</th><th class="num">Số lượng</th><th class="num">Dung lượng</th><th>Vì sao</th><th></th></tr>
    ${jobs.map(j => `<tr><td>${lvl[j.lv]}</td><td><b>${esc(j.name)}</b></td><td class="num">${j.n}</td><td class="num mono">${j.n ? fmtSize(j.size) : '—'}</td><td class="small" style="white-space:normal;min-width:280px">${esc(j.why)}</td>
      <td class="act">${j.n && (!j.need || j.need()) ? `<button class="b s${j.lv === 'g' ? ' p' : ''}" data-mj="${j.id}">Dọn</button>` : '<span class="small muted">không có</span>'}</td></tr>`).join('')}
    ${keepR.map(r => `<tr><td>${lvl.k}</td><td>${esc(r[0])}</td><td class="num">${r[1].toLocaleString('vi-VN')}</td><td class="num mono">${fmtSize(r[2])}</td><td class="small" style="white-space:normal">${esc(r[3])}</td><td class="small muted">giữ</td></tr>`).join('')}
    ${ctx.fsReady ? ctx.dirs.filter(d => d.n).map(d => `<tr><td>${d.path.startsWith('sao_luu') || d.path === 'nhat_ky' ? lvl.k : lvl.k}</td><td>Thư mục: ${esc(d.name)} <span class="small mono muted">${esc(d.path || '(gốc)')}</span></td><td class="num">${d.n}</td><td class="num mono">${fmtSize(d.size)}</td><td class="small">${esc(d.keep)} — tool tự xoay vòng, không cần dọn tay</td><td class="small muted">tự quản</td></tr>`).join('') : ''}
    ${ctx.idb.some(x => x.k === 'bg') ? `<tr><td>${lvl.g}</td><td>Ảnh nền (máy này)</td><td class="num">1</td><td class="num mono">${fmtSize(ctx.idb.find(x => x.k === 'bg').size)}</td><td class="small">Chỉ để trang trí; bỏ ở nút “Ảnh nền” nếu máy chậm.</td><td class="act"><button class="b s" onclick="bgDlg()">Ảnh nền…</button></td></tr>` : ''}</table>`;
  /* Kiểm tra hoạt động */
  const rep = integrityReport(), bad = rep.filter(x => x.lv === 'bad').length, warn = rep.filter(x => x.lv === 'warn').length, chk = [];
  chk.push([!bad, `Toàn vẹn dữ liệu: ${bad ? bad + ' lỗi' : 'không có lỗi'}${warn ? ', ' + warn + ' cảnh báo' : ''}`, bad || warn ? `<button class="b s" onclick="switchTab('data');setTimeout(()=>$('#intOut').scrollIntoView({behavior:'smooth'}),200)">Xem chi tiết</button>` : '']);
  chk.push([ctx.fsReady, ctx.fsReady ? `Thư mục dữ liệu đang mở: ${esc(FS.dir.name)} · lưu lần cuối ${FS.last ? FS.last.toLocaleString('vi-VN') : '—'}` : 'Chưa mở thư mục dữ liệu — dữ liệu chỉ nằm trong trình duyệt, dễ mất khi xoá lịch sử duyệt web', ctx.fsReady ? '' : `<button class="b s p" onclick="switchTab('data')">Chọn thư mục</button>`]);
  chk.push([!!ctx.persisted, ctx.persisted ? 'Trình duyệt đã cam kết không tự xoá dữ liệu của tool' : 'Trình duyệt có thể tự dọn dữ liệu của tool khi ổ đầy', ctx.persisted ? '' : `<button class="b s" id="memPersist">Xin giữ lâu dài</button>`]);
  chk.push([!(quota && used / quota > .8), quota ? `Bộ nhớ trình duyệt dùng ${(used / quota * 100).toFixed(1)}% hạn mức` : 'Không đo được hạn mức trình duyệt', '']);
  chk.push([ctx.sState < 8 * 1048576, `File sổ ${fmtSize(ctx.sState)} ${ctx.sState < 8 * 1048576 ? '(nhẹ, lưu nhanh)' : '(nặng — nên dọn ảnh QR / chuyển nhật ký cũ)'}`, '']);
  const t0 = performance.now(); renderAll(); const ms = performance.now() - t0;
  chk.push([ms < 400, `Tốc độ: mỗi thao tác vẽ lại màn hình mất ${ms.toFixed(0)} ms ${ms < 400 ? '(mượt)' : '(hơi chậm)'}`, '']);
  $('#memCheck').innerHTML = `<table>${chk.map(([ok, t, a]) => `<tr><td style="width:28px;font-size:16px">${ok ? '<span class="r-D">✓</span>' : '<span class="r-T">!</span>'}</td><td>${t}</td><td class="act">${a}</td></tr>`).join('')}</table>`;
  if ($('#memPersist')) $('#memPersist').onclick = async () => { let ok = false; try { ok = await navigator.storage.persist(); } catch(e){} toast(ok ? 'Đã bật lưu trữ lâu dài' : 'Trình duyệt chưa cho phép (cài tool thành ứng dụng hoặc dùng thường xuyên sẽ được cấp)'); renderMem(); };
  const nb = $('#nMem'), nWarn = jobs.filter(j => j.lv === 'g' && j.n).length + (bad ? 1 : 0); if (nb) { nb.hidden = !nWarn; nb.textContent = nWarn; }
};
async function memRun(ids, title){
  const jobs = memJobs(memCtx || await memMeasure()).filter(j => ids.includes(j.id) && j.n && (!j.need || j.need())); if (!jobs.length) return toast('Không có gì để dọn');
  const touchS = jobs.some(j => ['qr', 'tomb', 'trash', 'log'].includes(j.id));
  const go = async () => {
    /* sao lưu trước khi dọn dữ liệu sổ */
    if (touchS && FS.ready()) { try { const pk = await packState(S), dir = await FS.sub('sao_luu/thu_cong'), name = `truoc_don_dep_${stamp()}.json`; await FS.writeText(dir, name, pk.text); logA('Sao lưu trước khi dọn dẹp', '', '', 'sao_luu/thu_cong/' + name); } catch(e){ return blockMsg('Không sao lưu được', '<p>Chưa dọn gì. Kiểm tra thư mục dữ liệu rồi thử lại.</p>'); } }
    const res = []; let freed = 0;
    for (const j of jobs) { try { const n = await j.run(); res.push(`${j.name}: ${n}`); freed += j.size; } catch(e){ res.push(`${j.name}: lỗi (${e.message})`); } }
    logA('Dọn dẹp bộ nhớ', '', '', res.join(' · ') + ` · giải phóng ~${fmtSize(freed)}`); save(); renderAll(); memCtx = null; await renderMem();
    toast(`Đã dọn, giải phóng khoảng ${fmtSize(freed)}`);
  };
  dialog(`<h2>${esc(title)}</h2><table>${jobs.map(j => `<tr><td>${j.lv === 'g' ? '<span class="mlv g">AN TOÀN</span>' : '<span class="mlv w">CÓ ĐIỀU KIỆN</span>'}</td><td>${esc(j.name)}</td><td class="num">${j.n}</td><td class="num mono">${fmtSize(j.size)}</td></tr>`).join('')}</table>
    <p class="small" style="margin-top:8px">${touchS ? (FS.ready() ? 'Tool sẽ <b>tự sao lưu sổ</b> vào sao_luu/thu_cong trước khi dọn.' : '<b class="r-T">Chưa mở thư mục dữ liệu nên không sao lưu trước được.</b>') : ''} Mọi việc dọn được ghi vào nhật ký. Không đụng tới đăng ký, khoản thu, chốt quỹ, tiền bảo lưu.</p>`,
    () => { jobs.some(j => j.lv === 'w') ? requireAdmin('Dọn dẹp dữ liệu', go) : go(); }, 'Dọn');
}
$('#memTable').addEventListener('click', e => { const b = e.target.closest('[data-mj]'); if (!b) return; const j = memJobs(memCtx).find(x => x.id === b.dataset.mj); memRun([j.id], 'Dọn: ' + j.name); });
$('#memRefresh').onclick = () => { memCtx = null; renderMem(); };
$('#memClean').onclick = async () => { memCtx = await memMeasure(); const ids = memJobs(memCtx).filter(j => j.lv === 'g' && j.n && (!j.need || j.need())).map(j => j.id); if (!ids.length) return toast('Không có rác cần dọn'); memRun(ids, 'Dọn rác an toàn'); };
PAGE_HELP.mem = ['Đo bộ nhớ tool đang dùng: trình duyệt máy này, file sổ, thư mục dữ liệu + sao lưu; biểu đồ từng phần.', 'PHẢI GIỮ: đăng ký, khoản thu, chốt quỹ, tiền bảo lưu, kết quả sát hạch… tool không cho dọn. DỌN CÓ ĐIỀU KIỆN: thùng rác > 90 ngày, dấu xoá đồng bộ > 180 ngày, file hỏng > 180 ngày (cần quyền quản lý). DỌN AN TOÀN: ảnh QR không dùng, nhật ký cũ (chuyển sang lưu trữ, không mất), bản sao nhật ký trong trình duyệt, dấu “máy đang mở” cũ.', '“Dọn rác an toàn…” dọn hết mục an toàn một lần; tool tự sao lưu sổ trước và ghi nhật ký.', 'Phần cuối kiểm tra tool hoạt động chính xác: toàn vẹn dữ liệu, thư mục, lưu trữ lâu dài, dung lượng, tốc độ.'];

/* ---------------- TÍNH LẠI LỆ PHÍ TẤT CẢ (đăng ký chưa thi) theo quy tắc hiện hành ---------------- */
function recalcPlan(){
  const out = [];
  for (const r of S.regs) {
    if (r.kind !== 'lai' || r.cancelled || !r.examDate || examOutcome(r).k !== 'wait' || dotDone(r.examDate)) continue;
    const ev = evalFor(r.cccd, r.examDate); if (!ev || ev.status === 'DAT' || (ev.uncertain && ev.uncertain.length && !r.uncertainOk)) continue;
    const f = C.fee(ev, S.cfg, r.regDate), extra = Object.values(r.extra || {}).reduce((a, b) => a + b, 0), t = regTotals(r);
    const newDue = f.total + extra - (r.adjust || 0), partsCh = ev.need.join('+') !== r.parts.join('+'), feeCh = newDue !== t.due;
    if (!partsCh && !feeCh) continue;
    out.push({ r, ev, f, oldDue: t.due, newDue, paid: t.paid, diff: newDue - t.paid, partsCh, why: f.rule });
  }
  return out.sort((a, b) => (b.diff > 0) - (a.diff > 0) || (a.r.examDate || '').localeCompare(b.r.examDate || '') || C.viNameCmp(a.r.name, b.r.name));
}
window.recalcAllDlg = () => {
  const P = recalcPlan();
  if (!P.length) { S.cfg.mocV2Pending = false; save(); return dialog('<h2>Lệ phí đã đúng quy tắc</h2><p>Tất cả đăng ký chưa thi đều đã tính đúng theo quy tắc hiện hành. Không ai phải thu thêm.</p>', () => {}, 'Đóng'); }
  const more = P.filter(x => x.diff > 0), over = P.filter(x => x.diff < 0), sumMore = more.reduce((a, x) => a + x.diff, 0), sumOver = over.reduce((a, x) => a - x.diff, 0);
  dialog(`<h2>Tính lại lệ phí theo quy tắc hiện hành</h2>
    <p class="small">Mốc +GPLX: thi gần nhất từ <b>${fd(S.cfg.cutoffBoth)}</b> trở về trước → cộng ${money(S.cfg.prices.GPLX)}; thi tuần tự áp dụng sau ${fd(S.cfg.seqDate)}. Chỉ xét đăng ký <b>chưa thi</b> (đợt đã thi giữ nguyên vì tiền đã bàn giao).</p>
    <div class="kpis" style="margin:8px 0"><div class="kpi"><span>Đăng ký đổi lệ phí / phần thi</span><b>${P.length}</b></div><div class="kpi bad"><span>Phải thu thêm</span><b>${more.length} người · ${money(sumMore)}</b></div><div class="kpi warn"><span>Thu thừa</span><b>${over.length} người · ${money(sumOver)}</b></div></div>
    <div class="tw" style="max-height:48vh"><table><tr><th>Họ tên</th><th>Đợt</th><th>Đang ghi</th><th>Tính lại</th><th class="num">Đã thu</th><th class="num">Chênh lệch</th><th>Căn cứ</th></tr>
    ${P.map(x => `<tr><td>${esc(x.r.name)}<div class="small muted mono">${esc(mask(x.r.cccd))}</div></td><td class="mono">${fd(x.r.examDate)}</td><td>${ndLabel(x.r.parts)}<div class="small mono">${money(x.oldDue)}</div></td><td>${ndLabel(x.ev.need)}<div class="small mono"><b>${money(x.newDue)}</b></div></td><td class="num mono">${money(x.paid)}</td>
      <td class="num mono ${x.diff > 0 ? 'r-T' : x.diff < 0 ? 'r-D' : ''}"><b>${x.diff > 0 ? 'thu thêm ' + money(x.diff) : x.diff < 0 ? 'thừa ' + money(-x.diff) : 'đủ'}</b></td><td class="small" style="white-space:normal;min-width:220px">${esc(x.why)}</td></tr>`).join('')}</table></div>
    <div class="row" style="margin-top:8px"><button type="button" class="b s" id="rcExp">Xuất danh sách (Excel)</button><span class="small muted">Áp dụng: cập nhật phần thi + lệ phí, tiền đã thu giữ nguyên → người thiếu hiện “còn nợ”, thừa thì hoàn ở Sổ thu.</span></div>`,
    () => requireAdmin('Tính lại lệ phí tất cả', () => {
      let n = 0; for (const x of P) if (fixReg(x.r, 'Tính lại tất cả theo quy tắc hiện hành:')) n++;
      S.cfg.mocV2Pending = false; logA('Tính lại lệ phí tất cả', '', '', `${n} đăng ký · thu thêm ${more.length} người ${money(sumMore)} · thừa ${over.length} người ${money(sumOver)}`); save();
      $('#tlDot').value = '*'; $('#tlPay').value = 'owe'; $('#tlKq').value = ''; switchTab('tl'); renderAll();
      toast(`Đã tính lại ${n} đăng ký — đang lọc những người còn thiếu tiền`, 5000); }), `Áp dụng cho ${P.length} đăng ký`);
  $('#rcExp').onclick = () => exportXlsx(`TINH_LAI_LE_PHI_${todayISO()}.xlsx`, [['Tinh lai', P.map((x, i) => ({ 'STT': i + 1, 'Họ và tên': x.r.name, 'CCCD': x.r.cccd, 'SĐT / người nhận': x.r.phone || '', 'Đợt thi': fd(x.r.examDate), 'Đang ghi': ndLabel(x.r.parts), 'Lệ phí cũ': x.oldDue, 'Tính lại': ndLabel(x.ev.need), 'Lệ phí mới': x.newDue, 'Đã thu': x.paid, 'Phải thu thêm': x.diff > 0 ? x.diff : '', 'Thu thừa': x.diff < 0 ? -x.diff : '', 'Căn cứ': x.why })), { title: 'Tính lại lệ phí theo quy tắc hiện hành', wide: { 'Căn cứ': 60 } }]]);
};
$('#tlRecalc').onclick = () => recalcAllDlg();
/* Vừa đổi mốc 25/07/2026: nhắc tính lại một lần */
setTimeout(() => { try { if (S.cfg.mocV2Pending && H.people.size && recalcPlan().length) toast('Mốc phí GPLX đã đổi sang 25/07/2026 — bấm “Tính lại lệ phí tất cả…” ở tab Đăng ký thi lại để xem ai cần thu thêm', 8000); } catch(e){} }, 3000);

/* =====================================================================
   HOÃN – KHÔNG THI – LOẠI
   Đăng ký bị rút khỏi đợt (r.hold) nhưng KHÔNG xoá: tiền đã nộp chuyển thành khoản bảo lưu (credit fromHold),
   đăng ký lại đợt sau thì tự trừ. Tiền này chưa bàn giao ở đợt cũ → khi trừ vào đợt mới được tính là tiền thu của đợt mới.
   ===================================================================== */
const HOLD_T = { lienlac: 'Không liên lạc được', hoan: 'Hoãn thi', khongthi: 'Không thi', quahan: 'Quá hạn nộp phí', ban: 'Bận, không tham gia', loai: 'Loại (lý do khác)' };
const holdCredit = cid => { if (!cid) return false; const c = (S.credits || []).find(x => x.id === cid); return !!(c && c.fromHold); };
const holdCreditsOf = r => (S.credits || []).filter(c => c.fromHold && c.fromReg === r.id);
function holdState(r){ if (!r.hold) return ''; if (r.hold.resolved) return 'back';
  const cs = holdCreditsOf(r); if (cs.length && cs.every(c => c.status === 'refunded' || c.status === 'void')) return 'refund'; return 'wait'; }
const HOLD_ST = { wait: 'Đang chờ', back: 'Đã đăng ký lại', refund: 'Đã hoàn tiền' };
/* Người đăng ký lại đợt mới → đánh dấu khoản hoãn cũ là đã giải quyết */
function holdResolve(nr){ if (!nr || nr.kind !== 'lai') return; for (const r of S.regs) if (r !== nr && r.hold && !r.hold.resolved && r.cccd === nr.cccd) { r.hold.resolved = { at: nowISO(), regId: nr.id, examDate: nr.examDate, by: curUser() || '' }; logA('Đăng ký lại sau khi hoãn', r.cccd, r.name, `${HOLD_T[r.hold.type]} (đợt ${fd(r.hold.prevExam)}) → đợt ${fd(nr.examDate)}`); } }
function holdRegs(ids, type, note, date){
  let n = 0, money0 = 0; const skip = [];
  for (const id of ids) { const r = S.regs.find(x => x.id === id);
    if (!r || r.kind !== 'lai' || r.cancelled) { skip.push(r ? r.name + ': đã huỷ' : id); continue; }
    if (r.hold) { skip.push(r.name + ': đã ở mục Hoãn'); continue; }
    if (examOutcome(r).k !== 'wait') { skip.push(r.name + ': đợt đã có kết quả'); continue; }
    const al = allocPays(r), cash = {}, blI = {};
    for (const k of al.keys) { const c = (al.paid[k] || 0) - (al.bl[k] || 0); if (c > 0) cash[k] = c; if (al.bl[k] > 0) blI[k] = al.bl[k]; }
    const base = { cccd: r.cccd, name: r.name, fromReg: r.id, fromExam: r.examDate, uses: [], status: 'open', rule: 2, manual: true, createdAt: nowISO(), by: curUser() || '' };
    if (Object.keys(cash).length) S.credits.push(Object.assign({ id: 'crh_' + r.id, items: cash, fromHold: true, reason: HOLD_T[type] + ' — tiền đã nộp, chưa bàn giao' }, base));
    if (Object.keys(blI).length) S.credits.push(Object.assign({ id: 'crhb_' + r.id, items: blI, reason: HOLD_T[type] + ' — tiền bảo lưu chuyển tiếp' }, base));
    r.hold = { type, note: note || '', at: date || todayISO(), by: curUser() || '', prevExam: r.examDate, paid: regTotals(r).paid };
    money0 += regTotals(r).paid; n++;
    logA('Chuyển Hoãn – Không thi', r.cccd, r.name, `${HOLD_T[type]} · đợt ${fd(r.examDate)}${note ? ' · ' + note : ''}${regTotals(r).paid ? ' · bảo lưu ' + money(regTotals(r).paid) : ''}`);
  }
  return { n, money0, skip };
}
window.holdDlg = ids => { const regs = ids.map(id => S.regs.find(r => r.id === id)).filter(Boolean); if (!regs.length) return toast('Chưa chọn ai');
  const ok = regs.filter(r => r.kind === 'lai' && !r.cancelled && !r.hold && examOutcome(r).k === 'wait'), paid = ok.reduce((a, r) => a + regTotals(r).paid, 0);
  if (!ok.length) return blockMsg('Không chuyển được', '<p>Các đăng ký đã chọn đã huỷ, đã ở mục Hoãn, hoặc đợt đã có kết quả thi.</p>');
  dialog(`<h2>Chuyển sang Hoãn – Không thi – Loại</h2><p class="small">${ok.length === 1 ? `<b>${esc(ok[0].name)}</b> · ${esc(partsLbl(ok[0]))} · đợt ${fd(ok[0].examDate)}` : `<b>${ok.length}</b> học viên`}${regs.length > ok.length ? ` (bỏ qua ${regs.length - ok.length} dòng không hợp lệ)` : ''}</p>
    <div class="row"><label class="f">Lý do<select id="hoT">${Object.entries(HOLD_T).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><label class="f">Ngày<input type="date" id="hoD" value="${todayISO()}"></label></div>
    <label class="f" style="margin-top:8px">Ghi chú (ai báo, gọi mấy lần, hẹn đợt nào…)<input id="hoN" placeholder="vd: gọi 3 lần không nghe máy"></label>
    <div class="alert ${paid ? 'ok' : ''}" style="margin-top:10px">${paid ? `Tiền đã nộp <b>${money(paid)} đ</b> được <b>bảo lưu nguyên</b>: khi lên đăng ký lại tool tự trừ vào đợt mới; nếu rút hẳn thì hoàn tiền ở tab Hoãn – Không thi.` : 'Chưa nộp tiền: chỉ rút khỏi đợt, không phát sinh khoản bảo lưu.'} Học viên được rút khỏi danh sách đợt ${[...new Set(ok.map(r => fd(r.examDate)))].join(', ')} (không tính số lượng, không vào DS gửi Hội đồng, không tính nợ).</div>`, () => {
    const res = holdRegs(ok.map(r => r.id), $('#hoT').value, C.norm($('#hoN').value), $('#hoD').value);
    tlSel.clear(); save(); renderAll(); toast(`Đã chuyển ${res.n} học viên sang ${HOLD_T[$('#hoT').value]}${res.money0 ? ' · bảo lưu ' + money(res.money0) + ' đ' : ''}`);
    if (curId) showPerson(curId); }, 'Chuyển');
};
window.unholdReg = id => { const r = S.regs.find(x => x.id === id); if (!r || !r.hold) return;
  if (r.hold.resolved) return blockMsg('Đã đăng ký lại', `<p>Học viên đã đăng ký đợt ${fd(r.hold.resolved.examDate)}. Muốn đổi đợt thì sửa đăng ký mới.</p>`);
  const cs = holdCreditsOf(r).concat((S.credits || []).filter(c => c.id === 'crhb_' + r.id)), used = cs.some(c => c.uses.length || c.status === 'refunded');
  if (used) return blockMsg('Không đưa lại được', '<p>Tiền bảo lưu của lần hoãn này đã được dùng hoặc đã hoàn. Đăng ký mới cho học viên ở Quầy.</p>');
  if (dotDone(r.examDate) || r.examDate < todayISO()) return blockMsg('Đợt cũ đã qua', `<p>Đợt ${fd(r.examDate)} đã thi. Bấm <b>Đăng ký lại</b> để chọn đợt mới (tiền bảo lưu tự trừ).</p>`);
  if (activeReg(r.cccd)) return blockMsg('Đang có đăng ký khác', `<p>${esc(regWhere(activeReg(r.cccd)))}</p>`);
  if (capBlock(r.examDate, 1)) return;
  dialog(`<h2>Đưa ${esc(r.name)} trở lại đợt ${fd(r.examDate)}?</h2><p class="small">Bỏ trạng thái ${esc(HOLD_T[r.hold.type])}; tiền đã nộp quay về đăng ký này như cũ.</p>`, () => {
    cs.forEach(c => { const i = S.credits.indexOf(c); if (i >= 0) S.credits.splice(i, 1); });
    logA('Đưa trở lại đợt (bỏ hoãn)', r.cccd, r.name, `${HOLD_T[r.hold.type]} → đợt ${fd(r.examDate)}`); delete r.hold; save(); renderAll(); if (curId) showPerson(curId); toast('Đã đưa trở lại đợt ' + fd(r.examDate)); }, 'Đưa trở lại');
};
window.reRegHold = id => { const r = S.regs.find(x => x.id === id); if (!r) return; switchTab('quay'); $('#q').value = r.cccd; showPerson(r.cccd); setTimeout(() => openRetake(r.cccd), 50); };
window.refundHold = id => { const r = S.regs.find(x => x.id === id), c = r && holdCreditsOf(r).find(c => c.status === 'open'); if (!c) return toast('Không còn tiền bảo lưu để hoàn'); refundCredit(c.id); };
function holdNote(r){ const st = holdState(r), cs = holdCreditsOf(r), left = cs.reduce((a, c) => a + (c.status === 'open' ? creditTotalLeft(c) : 0), 0);
  return `<div class="alert ${st === 'wait' ? 'warn' : ''}" style="margin-top:6px"><b>${esc(HOLD_T[r.hold.type])}</b> từ ${fd(r.hold.at)} (rút khỏi đợt ${fd(r.hold.prevExam)}) · <b>${HOLD_ST[st]}</b>${r.hold.resolved ? ` đợt ${fd(r.hold.resolved.examDate)}` : ''}${r.hold.note ? `<br><span class="small">Ghi chú: ${esc(r.hold.note)}</span>` : ''}${left ? `<br>Tiền bảo lưu còn <b>${money(left)} đ</b> — tự trừ khi đăng ký lại.` : r.hold.paid ? '' : '<br><span class="small">Chưa nộp tiền.</span>'}</div>`; }
function holdBtns(r){ const st = holdState(r); return st === 'wait' ? `<button class="b s p" onclick="reRegHold('${r.id}')">Đăng ký lại đợt mới</button><button class="b s" onclick="unholdReg('${r.id}')">Đưa lại đợt cũ</button>${holdCreditsOf(r).some(c => c.status === 'open') ? `<button class="b s" onclick="refundHold('${r.id}')">Hoàn tiền</button>` : ''}<button class="b s" onclick="contactDlg('${r.cccd}')">Ghi liên hệ</button>` : `<button class="b s" onclick="contactDlg('${r.cccd}')">Ghi liên hệ</button>`; }
function hoRows(){
  const ty = $('#hoType').value, st = $('#hoState').value, dt = $('#hoDot').value, q = fold($('#hoSearch').value), qd = $('#hoSearch').value.replace(/\D/g, '');
  return S.regs.filter(r => r.hold && (!ty || r.hold.type === ty) && (!st || holdState(r) === st) && (!dt || r.hold.prevExam === dt)
    && (!q || (qd.length >= 3 ? (r.cccd.includes(qd) || String(r.phone || '').replace(/\D/g, '').includes(qd)) : fold(r.name).includes(q) || fold(r.phone || '').includes(q))))
    .sort((a, b) => b.hold.at.localeCompare(a.hold.at) || C.viNameCmp(a.name, b.name));
}
window.renderHoan = () => {
  const all = S.regs.filter(r => r.hold), wait = all.filter(r => holdState(r) === 'wait');
  const tySel = $('#hoType'), cur = tySel.value; tySel.innerHTML = '<option value="">Tất cả</option>' + Object.entries(HOLD_T).map(([k, v]) => `<option value="${k}">${v} (${all.filter(r => r.hold.type === k && holdState(r) === 'wait').length})</option>`).join(''); tySel.value = cur;
  const dSel = $('#hoDot'), curD = dSel.value, ds = [...new Set(all.map(r => r.hold.prevExam))].sort().reverse(); dSel.innerHTML = '<option value="">Tất cả</option>' + ds.map(d => `<option value="${d}">${fd(d)}</option>`).join(''); dSel.value = ds.includes(curD) ? curD : '';
  const kept = wait.reduce((a, r) => a + holdCreditsOf(r).reduce((s, c) => s + (c.status === 'open' ? creditTotalLeft(c) : 0), 0), 0);
  $('#hoKpi').innerHTML = [['Đang chờ', wait.length, wait.length ? 'warn' : 'ok'], ['Tiền đang bảo lưu', money(kept) + ' đ', ''], ['Đã đăng ký lại', all.filter(r => holdState(r) === 'back').length, 'ok'], ['Đã hoàn tiền', all.filter(r => holdState(r) === 'refund').length, '']]
    .concat(Object.entries(HOLD_T).map(([k, v]) => [v, wait.filter(r => r.hold.type === k).length, ''])).filter((x, i) => i < 4 || x[1]).map(([l, v, c]) => `<div class="kpi ${c}"><span>${l}</span><b>${v}</b></div>`).join('');
  const rows = hoRows(), lastC = id => { const l = (S.contacts[id] || []).slice(-1)[0]; return l ? `${fd(l.at.slice(0, 10))}: ${l.result}` : ''; };
  $('#hoTable').innerHTML = rows.length ? `<table><tr><th class="num">STT</th><th>Họ tên</th><th>CCCD</th><th>SĐT</th><th>Đợt cũ</th><th>Thi lại</th><th>Loại</th><th>Ngày</th><th>Ghi chú / liên hệ gần nhất</th><th class="num">Đã nộp</th><th class="num">Bảo lưu còn</th><th>Tình trạng</th><th></th></tr>${rows.map((r, i) => { const st = holdState(r), left = holdCreditsOf(r).reduce((a, c) => a + (c.status === 'open' ? creditTotalLeft(c) : 0), 0);
    return `<tr><td class="num">${i + 1}</td><td><a href="#" data-hq="${r.cccd}">${esc(r.name)}</a></td><td class="mono">${esc(mask(r.cccd))}</td><td class="mono">${esc(r.phone || phoneOf(r.cccd) || '')}</td><td class="mono">${fd(r.hold.prevExam)}</td><td>${esc(partsLbl(r))}</td>
      <td><span class="pill ${st === 'wait' ? 'p-part' : 'p-cxl'}">${esc(HOLD_T[r.hold.type])}</span></td><td class="mono">${fd(r.hold.at)}</td><td class="small" style="white-space:normal;min-width:200px">${esc(r.hold.note || '')}${lastC(r.cccd) ? `<div class="muted">${esc(lastC(r.cccd))}</div>` : ''}</td>
      <td class="num mono">${money(r.hold.paid || 0)}</td><td class="num mono"><b>${left ? money(left) : ''}</b></td><td class="small">${HOLD_ST[st]}${r.hold.resolved ? ' đợt ' + fd(r.hold.resolved.examDate) : ''}</td><td class="act">${holdBtns(r)}</td></tr>`; }).join('')}</table>`
    : `<div class="empty">${all.length ? 'Không có ai khớp bộ lọc.' : 'Chưa có học viên nào trong mục này.'}</div>`;
  const nb = $('#nHoan'); if (nb) { nb.hidden = !wait.length; nb.textContent = wait.length; }
};
['hoType', 'hoState', 'hoDot', 'hoSearch'].forEach(i => $('#' + i).addEventListener('input', renderHoan));
$('#hoTable').addEventListener('click', e => { const a = e.target.closest('[data-hq]'); if (!a) return; e.preventDefault(); switchTab('quay'); $('#q').value = a.dataset.hq; showPerson(a.dataset.hq); });
$('#tlBulkHold').onclick = () => holdDlg([...tlSel]);
$('#hoExport').onclick = () => { const rows = hoRows(); if (!rows.length) return toast('Không có dòng nào');
  exportXlsx(`HOAN_KHONG_THI_${todayISO()}.xlsx`, [['Hoan - khong thi', rows.map((r, i) => ({ 'STT': i + 1, 'Họ và tên': r.name, 'CCCD': r.cccd, 'SĐT / người nhận': r.phone || phoneOf(r.cccd) || '', 'Đợt cũ': fd(r.hold.prevExam), 'Nội dung SH lại': ndLabel(r.parts), 'Loại': HOLD_T[r.hold.type], 'Ngày chuyển': fd(r.hold.at), 'Ghi chú': r.hold.note || '', 'Đã nộp': r.hold.paid || 0, 'Bảo lưu còn': holdCreditsOf(r).reduce((a, c) => a + (c.status === 'open' ? creditTotalLeft(c) : 0), 0), 'Tình trạng': HOLD_ST[holdState(r)] + (r.hold.resolved ? ' đợt ' + fd(r.hold.resolved.examDate) : '') })), { title: 'Danh sách Hoãn – Không thi – Loại', wide: { 'Ghi chú': 40 } }]]); };
/* Tìm người đăng ký đã lâu mà chưa nộp đồng nào → chuyển "Quá hạn nộp phí" */
$('#hoLate').onclick = () => {
  dialog(`<h2>Tìm người quá hạn nộp phí</h2><div class="row"><label class="f">Đăng ký quá (ngày) mà chưa nộp đồng nào<input id="hlDays" type="number" min="1" value="7" style="width:90px"></label><label class="f">hoặc đợt thi còn ≤ (ngày)<input id="hlExam" type="number" min="0" value="3" style="width:90px"></label></div><div id="hlOut" class="tw" style="margin-top:8px;max-height:46vh"></div>`, () => {
    const ids = [...document.querySelectorAll('.hlK:checked')].map(x => x.value); if (!ids.length) return toast('Chưa chọn ai');
    const res = holdRegs(ids, 'quahan', 'Đăng ký nhưng quá hạn nộp phí', todayISO()); save(); renderAll(); toast(`Đã chuyển ${res.n} người sang “Quá hạn nộp phí”`); }, 'Chuyển các người đã chọn');
  const draw = () => { const dd = +$('#hlDays').value || 7, de = +$('#hlExam').value, t = todayISO();
    const L = S.regs.filter(r => r.kind === 'lai' && !r.cancelled && !r.hold && examOutcome(r).k === 'wait' && regTotals(r).paid <= 0 && (ago(r.regDate) >= dd || (r.examDate && (new Date(r.examDate) - new Date(t)) / DAY <= de))).sort((a, b) => (a.examDate || '').localeCompare(b.examDate || '') || C.viNameCmp(a.name, b.name));
    $('#hlOut').innerHTML = L.length ? `<table><tr><th><input type="checkbox" id="hlAll" checked></th><th>Họ tên</th><th>SĐT</th><th>Đợt</th><th>Ngày ĐK</th><th class="num">Phải nộp</th></tr>${L.map(r => `<tr><td><input type="checkbox" class="hlK" value="${r.id}" checked></td><td>${esc(r.name)}</td><td class="mono">${esc(r.phone || '')}</td><td class="mono">${fd(r.examDate)}</td><td class="mono">${fd(r.regDate)} <span class="small muted">(${Math.floor(ago(r.regDate))} ngày)</span></td><td class="num">${money(regTotals(r).due)}</td></tr>`).join('')}</table>` : '<div class="empty">Không có ai quá hạn nộp phí.</div>';
    const a = $('#hlAll'); if (a) a.onchange = () => document.querySelectorAll('.hlK').forEach(k => k.checked = a.checked); };
  $('#hlDays').oninput = draw; $('#hlExam').oninput = draw; draw();
};
PAGE_HELP.hoan = ['Nơi giữ học viên đã đăng ký nhưng không liên lạc được, hoãn thi, không thi, quá hạn nộp phí, bận, hoặc bị loại — rút khỏi đợt nhưng không xoá.', 'Tiền đã nộp được bảo lưu nguyên: khi họ lên, bấm “Đăng ký lại đợt mới” (hoặc đăng ký ở Quầy) → tool tự trừ tiền bảo lưu. Rút hẳn thì “Hoàn tiền”. Nhầm thì “Đưa lại đợt cũ”.', 'Chuyển vào từ tab Đăng ký thi lại (nút Hoãn/Không thi ở từng dòng, hoặc tick nhiều dòng → Chuyển Hoãn/Không thi…) hoặc từ Quầy. “Tìm người quá hạn nộp phí” lọc người đăng ký lâu mà chưa nộp đồng nào.', 'Người ở đây không tính số lượng đợt, không vào DS gửi Hội đồng, không tính nợ, không vào tổng kết đợt cũ. Tra cứu CCCD ở Quầy hiện rõ trạng thái, lý do, tiền bảo lưu.'];
{ const o = renderAll; renderAll = function(){ const r = o.apply(this, arguments); try { const n = S.regs.filter(x => x.hold && holdState(x) === 'wait').length, b = $('#nHoan'); if (b) { b.hidden = !n; b.textContent = n; } if ((document.querySelector('section.tab.on') || {}).id === 't-hoan') renderHoan(); } catch(e){ console.warn(e); } return r; }; }

/* =====================================================================
   DS THU PHÍ (tổng hợp tiền đợt thi lại) — 7 sheet theo mẫu DS_THI_LAI_A1m_..._THUPHI.xlsx
   Sheet 1 = toàn bộ; các sheet sau lọc từ sheet 1 (giữ STT sheet 1, xếp theo Thời gian trượt).
   "A HOÀI" (cột SĐT / người nhận) tách sheet riêng, đánh số lại.
   ===================================================================== */
const FEE_RIENG = 'A HOÀI';
const isRieng = rec => fold(String(rec.phone || '')).replace(/\s+/g, '').includes(fold(FEE_RIENG).replace(/\s+/g, ''));   // có chữ "A HOÀI" là tính (vd "A HOÀI ( LỖI TB XE)")
/* L+H cũ: trượt trước 01/07/2026, hoặc đúng 2 kỳ 02/07/2026 và 25/07/2026. Còn lại (từ 01/07/2026) là mới */
const FEE_NEW_FROM = '2026-07-01', FEE_OLD_EXTRA = ['2026-07-02', '2026-07-25'];
const feeOld = (fail, r) => fail ? (fail < FEE_NEW_FROM || FEE_OLD_EXTRA.includes(fail)) : !!r.items.GPLX115;
function feeRecs(regs){
  const rows = regs.slice().sort((a, b) => C.viNameCmp(a.name, b.name) || a.cccd.localeCompare(b.cccd));
  return rows.map((r, i) => { const a = allocPays(r), fail = lastFailDate(r.cccd), f = {}, red = {};
    for (const k of ['DUYET', 'LT', 'H', 'GPLX115']) { const due = a.due[k] || 0; if (due > 0) { f[k] = due; red[k] = (a.paid[k] || 0) < due; } }
    return { stt: i + 1, r, name: C.norm(r.name).toUpperCase(), dob: dobText(r.dob), cccd: r.cccd, fail, f, red, nd: ndLabel(r.parts), phone: r.phone || phoneOf(r.cccd) || '', bl: reservedDate(r), vang: absentAt(r.cccd, fail),
      lh: r.parts.includes('LT') && r.parts.includes('H'), old: feeOld(fail, r) }; });
}
function buildFeeSheet(recs, title, note, renumber){
  const F = 'Times New Roman', thin = { style: 'thin', color: { rgb: '000000' } }, B = { top: thin, bottom: thin, left: thin, right: thin };
  const YEL = { patternType: 'solid', fgColor: { rgb: 'FFFF00' } }, KEYS = ['DUYET', 'LT', 'H', 'GPLX115'], P = S.cfg.prices, k = n => money(n);
  const aoa = [['CÔNG TY CỔ PHẦN ĐÀO TẠO VÀ DỊCH VỤ', '', '', '', note || ''], ['GIAO THÔNG VẬN TẢI BÌNH ĐỊNH'], [title], [], [], [], [],
    ['STT', 'Họ và tên', 'Ngày tháng năm sinh', 'Số định danh', 'Thời gian trượt', `phí kiểm duyệt ${k(P.DUYET)}`, `lệ phí LT ${k(P.LT)}`, `lệ phí H ${k(P.H)}`, `Phí GPLX ${k(P.GPLX)}`, 'Nội dung SH lại', 'Số điện thoại', 'Ngày bảo lưu', 'Vắng (ngày ở cột 8)'],
    [], [], ['(1)', '(2)', '(3)', '(4)', '(8)', '', '', '(10)', '', '(11)', '(12)', '(13)', '(14)']];
  recs.forEach((x, i) => aoa.push([renumber ? i + 1 : x.stt, x.name, x.dob, x.cccd, x.fail, ...KEYS.map(q => x.f[q] ?? ''), x.nd, x.phone, x.bl, x.vang]));
  const n = recs.length, first = 12, last = 11 + n, tot = last + 1;
  const sumK = (q, onlyRed) => recs.reduce((s, x) => s + (x.f[q] && (onlyRed == null || x.red[q] === onlyRed) ? x.f[q] : 0), 0);
  aoa.push(['', 'Tổng cộng từng khoản', '', '', '', ...KEYS.map(q => sumK(q)), '', '', '', '']);
  aoa.push(['', 'TỔNG PHÍ PHÁT SINH', '', '', '', KEYS.reduce((s, q) => s + sumK(q), 0)]);
  aoa.push(['', 'Đã thu', '', '', '', ...KEYS.map(q => sumK(q, false)), `= ${money(KEYS.reduce((s, q) => s + sumK(q, false), 0))} đ`]);
  aoa.push(['', 'Chưa thu (chữ đỏ)', '', '', '', ...KEYS.map(q => sumK(q, true)), `= ${money(KEYS.reduce((s, q) => s + sumK(q, true), 0))} đ`]);
  const ws = XLSX.utils.aoa_to_sheet(aoa), ctr = { horizontal: 'center', vertical: 'center', wrapText: true };
  const st = (r, c, s) => { const ref = XLSX.utils.encode_cell({ r, c }); if (!ws[ref]) ws[ref] = { t: 's', v: '' }; ws[ref].s = s; return ws[ref]; };
  const toDate = cell => { if (!cell.v) return; const [y, m, d] = String(cell.v).split('-').map(Number); if (!d) return; cell.t = 'n'; cell.v = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000); cell.z = 'dd/mm/yyyy'; };
  for (let c = 0; c < 13; c++) {
    st(0, c, { font: { name: F, sz: 12, bold: true }, alignment: ctr }); st(1, c, { font: { name: F, sz: 12, bold: true }, alignment: ctr }); st(2, c, { font: { name: F, sz: 16, bold: true }, alignment: ctr });
    for (let r = 7; r <= 9; r++) st(r, c, { font: { name: F, sz: 10, bold: true }, alignment: ctr, border: B });
    st(10, c, { font: { name: F, sz: 10 }, alignment: ctr, border: B });
  }
  recs.forEach((x, i) => { const r = 11 + i;
    for (let c = 0; c < 13; c++) {
      const cell = st(r, c, { font: { name: F, sz: c === 1 ? 13 : 11 }, alignment: { vertical: 'center', horizontal: [0, 2, 3, 4, 10, 11, 12].includes(c) ? 'center' : c >= 5 && c <= 8 ? 'right' : 'left' }, border: B });
      if (c === 2 || c === 3 || c === 10) { cell.t = 's'; cell.v = String(cell.v ?? ''); }
      if (c === 4 || c === 11) toDate(cell);
      if (c === 12 && /^Vắng/.test(cell.v || '')) cell.s.font = { name: F, sz: 11, bold: true, color: { rgb: 'C00000' } };
      if (c >= 5 && c <= 8) { const q = KEYS[c - 5];
        if (cell.v === '' || cell.v == null) { cell.t = 's'; cell.v = ''; cell.s.fill = YEL; }
        else { cell.t = 'n'; cell.z = '#,##0'; if (x.red[q]) cell.s.font = { name: F, sz: 11, bold: true, color: { rgb: 'FF0000' } }; } }
      if ((c === 9 || c === 10) && !String(cell.v ?? '').trim()) cell.s.fill = YEL;
    } });
  const col = c => XLSX.utils.encode_col(c);
  for (let c = 0; c < 13; c++) for (let r = tot - 1; r <= tot + 2; r++) {
    const cell = st(r, c, { font: { name: F, sz: 11, bold: true, color: r === tot + 2 && c >= 5 ? { rgb: 'FF0000' } : undefined }, alignment: { vertical: 'center', horizontal: c >= 5 && c <= 8 ? 'right' : 'left' }, border: c >= 1 && c <= 8 ? B : undefined });
    if (c >= 5 && c <= 8 && typeof cell.v === 'number') cell.z = '#,##0';
  }
  if (n) { for (let c = 5; c <= 8; c++) { const ref = col(c) + (tot); ws[ref].f = `SUM(${col(c)}${first}:${col(c)}${last})`; } ws['F' + (tot + 1)].f = `SUM(F${tot}:I${tot})`; }
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }, { s: { r: 0, c: 4 }, e: { r: 0, c: 12 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 3 } }, { s: { r: 1, c: 4 }, e: { r: 1, c: 12 } }, { s: { r: 2, c: 0 }, e: { r: 2, c: 12 } },
    ...Array.from({ length: 13 }, (_, c) => ({ s: { r: 7, c }, e: { r: 9, c } })), { s: { r: tot, c: 5 }, e: { r: tot, c: 8 } }];
  ws['!cols'] = [6.3, 32.9, 12.3, 14.3, 11.3, 10.5, 10.5, 11.9, 11, 11.3, 13.3, 12.3, 13.9].map(wch => ({ wch }));
  ws['!rows'] = [{ hpt: 18 }, { hpt: 18 }, { hpt: 26 }, { hidden: true }, { hidden: true }, { hidden: true }, { hidden: true }, { hpt: 26 }, { hpt: 26 }, { hpt: 26 }, { hpt: 18 }, ...recs.map(() => ({ hpt: 19 })), { hpt: 20 }, { hpt: 20 }, { hpt: 20 }, { hpt: 20 }];
  if (n) ws['!autofilter'] = { ref: `A11:M${last}` };
  ws['!margins'] = { left: 0.35, right: 0.35, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 };
  ws['!ref'] = `A1:M${tot + 3}`;
  return ws;
}
function exportFeeBook(){
  const regs = tlRows.filter(x => !x.r.cancelled && !x.r.hold).map(x => x.r);
  if (!regs.length) return toast('Danh sách đang lọc không có ai để xuất');
  const dots = [...new Set(regs.map(r => r.examDate))], dd = dots.length === 1 && dots[0] ? dots[0].split('-').reverse().join('-') : todayISO();
  const go = () => {
    const all = feeRecs(regs), byFail = (a, b) => (a.fail || '').localeCompare(b.fail || '') || a.stt - b.stt;
    const phuc = all.filter(x => !isRieng(x)).sort(byFail), rieng = all.filter(isRieng).sort((a, b) => (a.fail || '').localeCompare(b.fail || '') || a.stt - b.stt);
    const cut = fd(S.cfg.cutoff), cutU = S.cfg.cutoff.split('-').reverse().join('_');
    const lhOld = phuc.filter(x => x.lh && x.old), lhNew = phuc.filter(x => x.lh && !x.old), onlyH = phuc.filter(x => x.r.parts.length === 1 && x.r.parts[0] === 'H'), onlyL = phuc.filter(x => x.r.parts.length === 1 && x.r.parts[0] === 'LT');
    const sum = L => money(L.reduce((s, x) => s + Object.values(x.f).reduce((a, b) => a + b, 0), 0)) + ' đ';
    const sheets = [
      [`A1m_${dd} (${all.length})`, all, 'DANH SÁCH THÍ SINH THI LẠI', `Đợt ${dots.map(fd).join(', ')} · ${all.length} thí sinh · phát sinh ${sum(all)}`, false],
      [`PHÚC thu (${phuc.length})`, phuc, 'DANH SÁCH THÍ SINH TL', `${phuc.length} thí sinh (trừ ${FEE_RIENG}) · ${sum(phuc)}`, false],
      [`SH lại L+H cũ (${lhOld.length})`, lhOld, 'DANH SÁCH THÍ SINH SH lại L+H Cũ', `${lhOld.length} · thi trước 01/07/2026 + 2 kỳ 02/07/2026, 25/07/2026`, false],
      [`SH lại L+H sau ${cutU} (${lhNew.length})`, lhNew, 'DANH SÁCH THÍ SINH SH lại L+H', `${lhNew.length}    - từ 01/07/2026 (trừ kỳ 02/07, 25/07) (thu lại LT)`, false],
      [`SH lại H (${onlyH.length})`, onlyH, 'DANH SÁCH THÍ SINH SH lại H', `${onlyH.length}`, false],
      [`SH lại L (${onlyL.length})`, onlyL, 'DANH SÁCH THÍ SINH SH lại L', `${onlyL.length}`, false],
      [`${FEE_RIENG} (${rieng.length})`, rieng, 'DANH SÁCH THÍ SINH DỰ SÁT HẠCH', `${rieng.length} thí sinh · ${sum(rieng)}`, true]];
    const wb = XLSX.utils.book_new(); sheets.forEach(([nm, L, t, note, ren]) => XLSX.utils.book_append_sheet(wb, buildFeeSheet(L, t, note, ren), nm.slice(0, 31)));
    writeXlsxPrint(wb, `DS_THI_LAI_A1m_${dd}_THUPHI.xlsx`, null, sheets.map(() => ({ titles: '$8:$11' })));
    const red = all.reduce((s, x) => s + Object.keys(x.f).reduce((a, q) => a + (x.red[q] ? x.f[q] : 0), 0), 0);
    toast(`Đã xuất ${all.length} thí sinh · phát sinh ${sum(all)}${red ? ' · chưa thu ' + money(red) + ' đ' : ''}`);
  };
  if (dots.length > 1) return dialog(`<h2>Danh sách gồm ${dots.length} đợt</h2><p>${dots.map(d => esc(dotLabel(d))).join('<br>')}</p><p class="small muted">Thường mỗi đợt xuất một file. Chọn đợt ở ô “Đợt thi” rồi xuất lại, hoặc xuất chung.</p>`, go, 'Vẫn xuất chung');
  go();
}
$('#tlExportFee').onclick = () => exportFeeBook();
