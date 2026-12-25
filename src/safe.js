/* =====================================================================
   AN TOÀN DỮ LIỆU
   - Trạng thái lưu trên tiêu đề: đã liên kết / đang lưu / đã lưu / lỗi + đồng bộ Cloud
   - Đồng bộ bản sao sang thư mục Cloud (Google Drive / OneDrive for Desktop) ngay sau mỗi lần lưu
   - Cấm xoá dữ liệu cấp cao: phải nhập mật khẩu bảo vệ
   - Đường lui cấp cứu: gói cứu hộ, tự ghi lại khi file chính bị xoá ngoài tool, khôi phục
   - Di chuyển dữ liệu sang ổ / thư mục khác: CHÉP + KIỂM TRA TỪNG BYTE trước, chuyển, rồi mới dọn chỗ cũ
   ===================================================================== */
const PROTECT_HASH = '195911334660b462d44fdc16debd633a1f7b640263fa8062b3ae6a54f7fbd3e2';
const checkProtectPw = pw => sha256('SoA1.baove|' + String(pw || '').trim()) === PROTECT_HASH;
function guardDelete(label, fn, danger){
  dialog(`<h2>🔒 Dữ liệu được bảo vệ</h2><p>Thao tác: <b>${esc(label)}</b></p>
    <div class="alert bad small">${danger || 'Thao tác này xoá dữ liệu cần giữ lại. Chỉ người có <b>mật khẩu bảo vệ dữ liệu</b> mới làm được; mọi lần nhập (đúng hay sai) đều ghi nhật ký.'}</div>
    <label class="f" style="margin-top:8px">Mật khẩu bảo vệ dữ liệu<input type="password" id="pgPw" autocomplete="off" inputmode="numeric"></label>`, () => {
    if (!checkProtectPw($('#pgPw').value)) { logA('Nhập sai mật khẩu bảo vệ dữ liệu', '', '', label); save(); return blockMsg('Sai mật khẩu bảo vệ', `<p>Không thực hiện: <b>${esc(label)}</b>.</p><p class="small muted">Lần nhập sai đã được ghi vào nhật ký.</p>`); }
    logA('Mở khoá thao tác được bảo vệ', '', '', label); fn();
  }, 'Xác nhận xoá');
  setTimeout(() => { const e = $('#pgPw'); if (e) e.focus(); }, 50);
}
/* Mức bảo vệ của từng thư mục con */
const PROTECT_LV = { '': 'core', 'sao_luu/thang': 'high', 'sao_luu/thu_cong': 'high', 'sao_luu/truoc_khoi_phuc': 'high', 'sao_luu/hong': 'high', 'sao_luu': 'high', 'nhat_ky': 'high', 'sao_luu/gio': 'norm', 'sao_luu/ngay': 'norm', 'sao_luu/ket_qua': 'norm', 'luu_tru': 'high' };
const PROTECT_TXT = { core: ['CẤM XOÁ', 'p-due'], high: ['CẤP CAO · cần mật khẩu', 'p-part'], norm: ['Tự xoay vòng · xoá tay cần mật khẩu', 'p-cxl'] };

/* ---------------- Trạng thái lưu ---------------- */
Object.assign(FS, { ver: 0, savedVer: 0, dirtySince: 0, errKind: '', missingAt: 0, moving: false });
const fsDirty = () => FS.ver > FS.savedVer;
{ const o = save; save = function(){ FS.ver++; if (!FS.dirtySince) FS.dirtySince = Date.now(); const r = o.apply(this, arguments); renderSaveChip(); return r; }; }
const errKindOf = m => /could not be found|NotFound|không tìm thấy/i.test(m || '') ? 'gone' : /permission|NotAllowed|not allowed|quyền/i.test(m || '') ? 'perm' : /quota|space|disk full|đầy/i.test(m || '') ? 'full' : m ? 'other' : '';
{ const o = FS.writeState;
  FS.writeState = async function(){
    if (this.moving) { this.again = true; return; }
    const was = this.writing, v = this.ver; if (!was) { this.busy = true; renderSaveChip(); }
    await o.call(this);
    if (was) return;
    this.busy = false; this.errKind = errKindOf(this.err);
    if (!this.err) { this.savedVer = Math.max(this.savedVer, v); if (!fsDirty()) this.dirtySince = 0; this.missingAt = 0; CLOUD.mirror(); folderReadme(); }
    renderFs();
  }; }
{ const o = FS.writeHist; FS.writeHist = async function(){ await o.call(this); if (!this.err) CLOUD.mirror(); }; }
{ const o = FS.schedule; FS.schedule = function(){ if (this.moving) return; return o.call(this); }; }
{ const o = FS.poll; FS.poll = async function(){ if (this.moving) return; return o.call(this); }; }

/* File chính bị xoá / thư mục bị đổi tên ngoài tool → ghi lại ngay từ dữ liệu đang mở + báo nguy hiểm */
async function checkPresence(){
  if (!FS.ready() || FS.writing || FS.moving || !FS.baseHash) return;
  try { await FS.dir.getFileHandle('so_thu.json'); return; } catch(e){ if (e.name !== 'NotFoundError') return; }
  let dirGone = false; try { for await (const k of FS.dir.keys()) break; } catch(e){ dirGone = true; }
  if (dirGone) { FS.err = 'Không tìm thấy thư mục dữ liệu ' + FS.dir.name + ' (could not be found): đã bị xoá, đổi tên hoặc chuyển đi'; FS.errKind = 'gone'; renderFs(); return; }
  if (FS.missingAt) return;
  FS.missingAt = Date.now(); logA('CẢNH BÁO: file dữ liệu chính bị xoá ngoài tool', '', '', FS.dir.name + '/so_thu.json — đã ghi lại từ dữ liệu đang mở');
  FS.ver++; await FS.writeState();
  blockMsg('⚠ File dữ liệu chính vừa bị xoá', `<p>File <span class="mono">so_thu.json</span> trong thư mục <b>${esc(FS.dir.name)}</b> vừa bị <b>xoá hoặc di chuyển bằng File Explorer / phần mềm khác</b> (không phải trong tool).</p>
    <p>${FS.err ? `<b class="r-T">Tool KHÔNG ghi lại được: ${esc(FS.err)}</b>` : 'Tool đã <b>ghi lại ngay</b> từ dữ liệu đang mở, không mất gì.'}</p>
    <p class="small">Lý do nguy hiểm: nếu tắt tool trước khi ghi lại, lần mở sau sẽ không còn dữ liệu trong thư mục. Đừng xoá các file / thư mục trong thư mục dữ liệu bằng tay — xem file <span class="mono">DOC_TRUOC_KHI_XOA.txt</span> trong thư mục.</p>`);
}
setInterval(checkPresence, 15e3);
/* Lưu ngay khi rời cửa sổ / thu nhỏ trình duyệt */
document.addEventListener('visibilitychange', () => { if (document.hidden && FS.ready() && fsDirty()) { clearTimeout(FS.t); FS.writeState(); } });
window.addEventListener('beforeunload', e => { if (FS.ready() && !FS.err && (fsDirty() || FS.writing || FS.moving)) { if (!FS.moving) FS.writeState(); e.preventDefault(); e.returnValue = 'Dữ liệu đang được lưu, chờ vài giây rồi đóng.'; } });

/* Ghi hướng dẫn vào thư mục dữ liệu (người mở bằng File Explorer đọc được) */
let readmeDone = false;
async function folderReadme(){
  if (readmeDone || !FS.ready()) return; readmeDone = true;
  const txt = `THƯ MỤC DỮ LIỆU - SỔ SÁT HẠCH A1 (${ORG_SITE})\r\n\r\nKHÔNG XOÁ, KHÔNG ĐỔI TÊN, KHÔNG DI CHUYỂN CÁC FILE / THƯ MỤC TRONG ĐÂY BẰNG TAY.\r\nMuốn chuyển sang ổ khác: mở tool > Dữ liệu > "Di chuyển dữ liệu sang ổ / thư mục khác".\r\nMuốn xoá: làm trong tool, cần mật khẩu bảo vệ dữ liệu.\r\nTool chỉ chép / xoá file của chính nó; file của phần mềm khác để chung thư mục không bị đụng tới.\r\n\r\nCẤM XOÁ:\r\n  so_thu.json              hồ sơ, đăng ký, tiền thu, đợt thi (bản đang dùng)\r\n  ket_qua_sat_hach.json    kết quả sát hạch đã nạp\r\nCẤP CAO (giữ vĩnh viễn):\r\n  sao_luu\\thang  sao_luu\\thu_cong  sao_luu\\truoc_khoi_phuc  sao_luu\\hong  nhat_ky  luu_tru (đăng ký năm cũ đã lưu trữ)\r\nTỰ XOAY VÒNG (tool tự dọn):\r\n  sao_luu\\gio (72 bản)  sao_luu\\ngay (180 bản)  sao_luu\\ket_qua (15 bản)\r\nTẠM:\r\n  dang_mo    dấu máy đang mở tool\r\n\r\nCẤP CỨU: mở tool > Dữ liệu > Khôi phục, hoặc mở "gói cứu hộ" (CUU_HO_...json).\r\n`;
  try { const cur = await FS.readText(FS.dir, 'DOC_TRUOC_KHI_XOA.txt'); if (cur !== txt) await FS.writeText(FS.dir, 'DOC_TRUOC_KHI_XOA.txt', txt); } catch(e){}
}

/* ---------------- ĐỒNG BỘ CLOUD (thư mục Google Drive / OneDrive trên máy) ---------------- */
const CLOUD = { dir: null, perm: 'none', last: null, err: null, busy: false, again: false, histAt: null,
  ready(){ return !!(this.dir && this.perm === 'granted'); },
  async boot(){ if (!FS.supported) return; const d = await IDB.get('cloudDir'); if (!d) return; this.dir = d; try { this.perm = await d.queryPermission({ mode: 'readwrite' }); } catch(e){ this.perm = 'prompt'; } try { const l = localStorage.getItem('soA1.cloudLast'); if (l) this.last = new Date(l); } catch(e){} if (this.ready()) this.mirror(); },
  async reconnect(){ if (!this.dir) return this.pick(); try { this.perm = await this.dir.requestPermission({ mode: 'readwrite' }); } catch(e){ this.perm = 'denied'; } renderFs(); if (this.ready()) await this.mirror(true); },
  async pick(){
    if (!FS.ready()) return blockMsg('Chưa liên kết thư mục dữ liệu', '<p>Liên kết thư mục dữ liệu trên máy trước, sau đó mới liên kết Cloud (Cloud là bản sao của thư mục dữ liệu).</p>');
    let d; try { d = await window.showDirectoryPicker({ id: 'soA1cloud', mode: 'readwrite', startIn: this.dir || 'documents' }); } catch(e){ return; }
    if (await d.isSameEntry(FS.dir)) return blockMsg('Trùng thư mục dữ liệu', '<p>Thư mục Cloud phải <b>khác</b> thư mục dữ liệu. Chọn thư mục nằm trong Google Drive / OneDrive, ví dụ <span class="mono">G:\\My Drive\\SoSatHachA1_SaoLuu</span>.</p>');
    if (await FS.dir.resolve(d)) return blockMsg('Không chọn được', '<p>Thư mục Cloud đang nằm <b>bên trong</b> thư mục dữ liệu. Chọn thư mục nằm trong Google Drive / OneDrive.</p>');
    if (await d.resolve(FS.dir)) return blockMsg('Thư mục dữ liệu đã nằm trong thư mục này', '<p>Thư mục dữ liệu đã nằm trong thư mục bạn chọn, nên nếu đó là Google Drive / OneDrive thì dữ liệu <b>đã tự đồng bộ</b>. Muốn có thêm bản sao riêng, chọn một thư mục khác bên ngoài.</p>');
    const ex = await FS.readText(d, 'so_thu.json');
    if (ex) { const u = await unpackState(ex); if (u.ok && u.head.machine && u.head.machine !== MACHINE && (u.head.savedAt || '') > (S.savedAt || '')) return blockMsg('Thư mục Cloud đang chứa dữ liệu mới hơn', `<p>Trong thư mục này có <span class="mono">so_thu.json</span> do <b>${esc(u.head.machineName || u.head.machine)}</b> lưu lúc ${new Date(u.head.savedAt).toLocaleString('vi-VN')}, mới hơn dữ liệu đang mở.</p><p class="small">Tool không ghi đè để tránh mất dữ liệu. Chọn thư mục khác, hoặc mở dữ liệu đó bằng “Khôi phục”.</p>`); }
    this.dir = d; this.perm = 'granted'; this.err = null; await IDB.put('cloudDir', d);
    if (ex) { try { const s = await FS.subOf(d, 'sao_luu_ngay'); await FS.writeText(s, `so_thu_truoc_lien_ket_${stamp()}.json`, ex); } catch(e){} }
    logA('Liên kết thư mục Cloud', '', '', d.name); save(); await this.mirror(true); toast('Đã liên kết Cloud: ' + d.name);
  },
  unlink(){ dialog(`<h2>Bỏ liên kết Cloud?</h2><p class="small">Tool ngừng chép bản sao sang <b>${esc(this.dir ? this.dir.name : '')}</b>. Các file đã chép vẫn còn nguyên trong đó.</p>`, async () => { logA('Bỏ liên kết thư mục Cloud', '', '', this.dir ? this.dir.name : ''); this.dir = null; this.perm = 'none'; this.err = null; await IDB.put('cloudDir', null); save(); renderFs(); }, 'Bỏ liên kết'); },
  async mirror(force){
    if (!this.ready() || !FS.ready()) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true; renderSaveChip();
    try {
      if (encOn() && !CRY.key) throw new Error('đang bật mã hoá nhưng chưa nhập mật khẩu dữ liệu');
      const pk = await packState(S);
      await FS.writeText(this.dir, 'so_thu.json', pk.text);
      const back = await FS.readText(this.dir, 'so_thu.json'), chk = back && await unpackState(back);
      if (!chk || !chk.ok || chk.head.sha256 !== pk.hash) throw new Error('đọc lại bản trên Cloud không khớp mã kiểm tra');
      const sd = await FS.subOf(this.dir, 'sao_luu_ngay'); await FS.writeText(sd, `so_thu_${todayISO()}.json`, pk.text); await FS.prune(sd, 60);
      if (H.at && (force || this.histAt !== H.at)) { const ht = await FS.readText(FS.dir, 'ket_qua_sat_hach.json'); if (ht) await FS.writeText(this.dir, 'ket_qua_sat_hach.json', ht); this.histAt = H.at; }
      this.last = new Date(); this.err = null; try { localStorage.setItem('soA1.cloudLast', this.last.toISOString()); } catch(e){}
    } catch(e){ this.err = e.message; if (/permission|NotAllowed/i.test(e.message)) this.perm = 'prompt'; }
    this.busy = false; renderFs();
    if (this.again) { this.again = false; setTimeout(() => this.mirror(), 300); }
  }
};
FS.subOf = async (root, path, create = true) => { let d = root; for (const p of path.split('/').filter(Boolean)) d = await d.getDirectoryHandle(p, { create }); return d; };
setInterval(() => { if (CLOUD.ready() && FS.ready() && !FS.err && FS.last && (!CLOUD.last || CLOUD.last < FS.last)) CLOUD.mirror(); }, 60e3);

/* ---------------- CẢNH BÁO NGUY HIỂM (kèm lý do + cách xử lý) ---------------- */
function dangers(){
  const L = [], add = (lv, title, why, fix, act) => L.push({ lv, title, why, fix, act });
  const hhmm = d => d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  if (!FS.supported) add('bad', 'Trình duyệt này không lưu được ra ổ đĩa', 'Dữ liệu chỉ nằm trong trình duyệt: xoá lịch sử, đổi máy, cài lại Windows là mất.', 'Mở tool bằng Chrome hoặc Edge.');
  else if (!FS.dir) add('bad', 'Chưa liên kết thư mục dữ liệu', 'Hồ sơ, tiền thu đang chỉ nằm trong trình duyệt của máy này. Xoá lịch sử duyệt web hoặc hỏng máy là MẤT HẾT.', 'Chọn thư mục lưu (nên ở ổ D: hoặc ổ khác ổ C:).', 'FS.pick()');
  else if (FS.perm === 'locked') add('bad', 'Dữ liệu đang khoá (mã hoá)', 'Chưa nhập mật khẩu dữ liệu nên tool không đọc / ghi được thư mục.', 'Nhập mật khẩu dữ liệu.', 'FS.reconnect()');
  else if (FS.perm !== 'granted') add('bad', 'Chưa mở quyền ghi thư mục ' + FS.dir.name, 'Trình duyệt chưa cho phép tool ghi vào thư mục trong lần mở này: thay đổi chỉ nằm trong trình duyệt.', 'Bấm “Mở dữ liệu” và chọn “Cho phép”.', 'FS.reconnect()');
  if (FS.err) { const k = FS.errKind || errKindOf(FS.err);
    add('bad', k === 'gone' ? 'Thư mục dữ liệu đã bị xoá / đổi tên / chuyển đi' : k === 'full' ? 'Ổ đĩa đầy, không ghi được' : k === 'perm' ? 'Mất quyền ghi thư mục dữ liệu' : 'Lỗi ghi dữ liệu',
      (k === 'gone' ? 'Tool không còn tìm thấy thư mục đã liên kết (có thể bị xoá, đổi tên, rút USB / ổ mạng). ' : k === 'full' ? 'Ổ chứa thư mục dữ liệu hết chỗ trống. ' : '') + 'Thay đổi mới CHƯA được ghi ra ổ đĩa (vẫn còn trong trình duyệt). Chi tiết: ' + FS.err,
      k === 'gone' ? 'Cắm lại ổ / đổi lại tên cũ rồi bấm “Lưu ngay”, hoặc “Chọn lại thư mục” (thư mục mới): tool ghi lại toàn bộ từ dữ liệu đang mở.' : k === 'full' ? 'Giải phóng ổ đĩa hoặc Di chuyển dữ liệu sang ổ khác.' : 'Bấm “Thử lại”.', k === 'gone' ? 'FS.pick()' : 'FS.writeState()'); }
  if (FS.missingAt) add('bad', 'File so_thu.json vừa bị xoá ngoài tool lúc ' + hhmm(new Date(FS.missingAt)), 'Có người / phần mềm xoá file dữ liệu chính trong thư mục bằng File Explorer.', FS.err ? 'Tool chưa ghi lại được — xem lỗi phía trên.' : 'Tool đã ghi lại từ dữ liệu đang mở. Kiểm tra ai đã xoá.');
  if (FS.ready() && fsDirty() && FS.dirtySince && Date.now() - FS.dirtySince > 60e3 && !FS.writing) add('warn', 'Có thay đổi chưa ghi ra ổ đĩa hơn 1 phút', 'Thường do lỗi ghi hoặc thư mục bận.', 'Bấm “Lưu ngay”.', 'FS.writeState()');
  if (FS.newer) add('bad', 'Đang mở bản tool cũ hơn dữ liệu', `Dữ liệu do v${FS.newer} ghi; bản đang mở v${APP_VERSION} không ghi để tránh hỏng dữ liệu.`, 'Mở file tool mới nhất.');
  if (CLOUD.dir && CLOUD.perm !== 'granted') add('warn', 'Đồng bộ Cloud đang tạm dừng', 'Trình duyệt chưa cho phép ghi thư mục Cloud ' + CLOUD.dir.name + ' trong lần mở này.', 'Bấm “Bật lại Cloud”.', 'CLOUD.reconnect()');
  else if (CLOUD.err) add('bad', 'Lỗi đồng bộ Cloud', 'Bản sao trên Drive / OneDrive chưa cập nhật: ' + CLOUD.err + '. Nếu máy hỏng, bản trên Cloud sẽ cũ.', 'Kiểm tra Google Drive / OneDrive trên máy còn chạy, rồi “Đồng bộ ngay”.', 'CLOUD.mirror(true)');
  else if (CLOUD.ready() && FS.last && CLOUD.last && FS.last - CLOUD.last > 30 * 60e3) add('warn', 'Bản trên Cloud cũ hơn 30 phút', 'Lần đồng bộ Cloud cuối ' + CLOUD.last.toLocaleString('vi-VN') + '.', 'Đồng bộ ngay.', 'CLOUD.mirror(true)');
  if (FS.ready() && !CLOUD.dir) add('info', 'Chưa có bản sao trên Cloud', 'Toàn bộ dữ liệu chỉ nằm trên 1 ổ của máy này: hỏng ổ / mất máy / mã độc tống tiền là mất.', 'Liên kết 1 thư mục trong Google Drive / OneDrive (cài Google Drive cho máy tính).', 'CLOUD.pick()');
  let rs = ''; try { rs = localStorage.getItem('soA1.rescueAt') || ''; } catch(e){}
  if (S.regs.length && (!rs || ago(rs) > 30)) add('info', rs ? 'Gói cứu hộ đã cũ hơn 30 ngày' : 'Chưa tải gói cứu hộ lần nào', 'Gói cứu hộ là 1 file chứa toàn bộ dữ liệu, cất ở USB / email để cấp cứu khi cả máy lẫn thư mục đều hỏng.', 'Tải gói cứu hộ, cất ra USB.', 'rescueDownload()');
  if (FS.moving) add('warn', 'Đang di chuyển dữ liệu', 'Không tắt máy, không đóng tool cho tới khi xong.', '');
  return L;
}

/* ---------------- TIÊU ĐỀ: chip trạng thái ---------------- */
{ const sc = $('#saveChip'); sc.onclick = () => (FS.dir && FS.perm !== 'granted' && FS.perm !== 'locked') ? FS.reconnect() : dataCenter();
  sc.insertAdjacentHTML('afterend', '<button class="savechip" id="cloudChip" onclick="dataCenter()"></button><button class="savechip bad" id="dangerChip" onclick="dataCenter()" hidden></button>'); }
renderSaveChip = function(){
  const el = $('#saveChip'); if (!el) return;
  const t = d => d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  let cls = 'bad', txt = '', tip = '';
  if (!FS.supported) { txt = 'Trình duyệt không lưu ra ổ đĩa'; tip = 'Dùng Chrome hoặc Edge'; }
  else if (!FS.dir) { txt = 'CHƯA LIÊN KẾT DỮ LIỆU'; tip = 'Bấm để chọn thư mục lưu dữ liệu'; }
  else if (FS.perm === 'locked') { txt = 'Dữ liệu đang khoá'; tip = 'Nhập mật khẩu dữ liệu'; }
  else if (FS.perm !== 'granted') { txt = 'Chưa mở dữ liệu · bấm để mở'; tip = 'Cho phép tool ghi thư mục ' + FS.dir.name; }
  else if (FS.moving) { cls = 'busy'; txt = 'Đang di chuyển dữ liệu…'; }
  else if (FS.err) { txt = 'LỖI LƯU · bấm xem lý do'; tip = FS.err; }
  else if (FS.busy || FS.writing || fsDirty()) { cls = 'busy'; txt = `Đang lưu… · ${FS.dir.name}`; tip = 'Đang ghi vào thư mục ' + FS.dir.name; }
  else { cls = 'ok'; txt = `Đã liên kết ${FS.dir.name} · Đã lưu ${FS.last ? t(FS.last) : ''}`; tip = (dirPathOf() || FS.dir.name) + (FS.others.length ? ' · đang mở cùng: ' + FS.others.map(o => o.name).join(', ') : ''); }
  el.className = 'savechip ' + cls; el.innerHTML = `<i></i>${esc(txt)}${FS.others.length && FS.ready() ? ` <b>+${FS.others.length} máy</b>` : ''}`; el.title = tip;
  const cc = $('#cloudChip'); if (cc) { let c = 'off', x = '☁ Chưa có Cloud', tp = 'Bấm để liên kết thư mục Google Drive / OneDrive';
    if (CLOUD.dir && CLOUD.perm !== 'granted') { c = 'warn'; x = '☁ Cloud tạm dừng'; tp = 'Bấm “Bật lại Cloud” trong bảng dữ liệu'; }
    else if (CLOUD.err) { c = 'bad'; x = '☁ Lỗi Cloud'; tp = CLOUD.err; }
    else if (CLOUD.busy) { c = 'busy'; x = '☁ Đang đồng bộ…'; }
    else if (CLOUD.ready()) { c = 'ok'; x = '☁ Cloud ' + (CLOUD.last ? CLOUD.last.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : 'đã liên kết'); tp = 'Bản sao tại ' + CLOUD.dir.name; }
    cc.className = 'savechip ' + c; cc.innerHTML = `<i></i>${esc(x)}`; cc.title = tp; }
  const dc = $('#dangerChip'); if (dc) { const d = dangers().filter(x => x.lv !== 'info'); dc.hidden = !d.length; dc.innerHTML = `⚠ ${d.length} cảnh báo`; dc.title = d.map(x => x.title).join('\n'); }
};
setInterval(renderSaveChip, 5e3);
{ const o = renderFs; renderFs = function(){ o.apply(this, arguments);
  const top = dangers().find(x => x.lv === 'bad'), bar = $('#fsBar');
  if (top && bar) { bar.className = 'err'; bar.innerHTML = `<b>⚠ ${esc(top.title)}.</b> <span>${esc(top.why)}</span>${top.act ? ` <button class="b s w" onclick="${top.act}">${esc(dangerBtn(top.act))}</button>` : ''}<button class="b s" onclick="dataCenter()">Xem chi tiết</button>`; }
  if ($('#dcPanel')) $('#dcPanel').innerHTML = dcHtml(false);
}; }
const dangerBtn = a => ({ 'FS.pick()': FS.dir ? 'Chọn lại thư mục' : 'Chọn thư mục', 'FS.reconnect()': 'Mở dữ liệu', 'FS.writeState()': 'Thử lại / Lưu ngay', 'CLOUD.reconnect()': 'Bật lại Cloud', 'CLOUD.mirror(true)': 'Đồng bộ ngay', 'CLOUD.pick()': 'Liên kết Cloud', 'rescueDownload()': 'Tải gói cứu hộ' })[a] || 'Xử lý';

/* ---------------- BẢNG DỮ LIỆU (bấm chip trên tiêu đề, và đầu tab Dữ liệu) ---------------- */
function dcHtml(inDlg){
  const D = dangers(), p = dirPathOf(), act = (fn, label, cls) => `<button type="button" class="b s ${cls || ''}" onclick="${inDlg ? `dcDo(()=>${fn})` : fn}">${label}</button>`;
  const st = (ok, txt) => `<span class="pill ${ok === true ? 'p-paid' : ok === false ? 'p-due' : 'p-part'}">${txt}</span>`;
  const fsOk = FS.ready() && !FS.err, clOk = CLOUD.ready() && !CLOUD.err;
  return `<div class="dc">
    <div class="dc-card ${fsOk ? 'ok' : 'bad'}"><div class="dc-h">💾 Thư mục dữ liệu ${fsOk ? st(true, 'ĐÃ LIÊN KẾT') : st(false, FS.dir ? 'CHƯA GHI ĐƯỢC' : 'CHƯA LIÊN KẾT')}</div>
      <div class="dc-v mono">${FS.dir ? esc(p || FS.dir.name) : '—'}</div>
      <div class="small muted">${FS.last ? 'Đã lưu lúc ' + FS.last.toLocaleString('vi-VN') : 'Chưa lưu ra ổ đĩa'}${fsDirty() && FS.ready() && !FS.err ? ' · đang lưu…' : ''}</div>
      <div class="row">${!FS.dir ? act('FS.pick()', 'Chọn thư mục lưu', 'p') : FS.perm !== 'granted' ? act('FS.reconnect()', 'Mở dữ liệu', 'p') : act('FS.writeState()', 'Lưu ngay') + act("openDataFolder()", 'Mở thư mục') + (p ? act('copyDirPath()', 'Chép đường dẫn') : act('setDirPath()', 'Ghi đường dẫn')) + act('moveData()', 'Di chuyển sang ổ / thư mục khác', 'w')}</div></div>
    <div class="dc-card ${clOk ? 'ok' : CLOUD.dir ? 'bad' : ''}"><div class="dc-h">☁ Cloud / Drive ${clOk ? st(true, 'ĐÃ ĐỒNG BỘ') : CLOUD.dir ? st(false, CLOUD.err ? 'LỖI' : 'TẠM DỪNG') : st(null, 'CHƯA LIÊN KẾT')}</div>
      ${CLOUD.dir ? `<div class="dc-v mono">${esc(CLOUD.dir.name)}</div>` : '<div class="small" style="margin:6px 0 2px">Chọn 1 thư mục trong Google Drive / OneDrive trên máy</div>'}
      <div class="small muted">${CLOUD.last ? 'Đồng bộ lúc ' + CLOUD.last.toLocaleString('vi-VN') : 'Tự chép bản sao ngay sau mỗi lần lưu'}</div>
      <div class="row">${!CLOUD.dir ? act('CLOUD.pick()', 'Liên kết thư mục Cloud', FS.ready() ? 'p' : '') : CLOUD.perm !== 'granted' ? act('CLOUD.reconnect()', 'Bật lại Cloud', 'p') + act('CLOUD.unlink()', 'Bỏ liên kết') : act('CLOUD.mirror(true)', 'Đồng bộ ngay') + act('CLOUD.pick()', 'Đổi thư mục Cloud') + act('CLOUD.unlink()', 'Bỏ liên kết')}</div></div>
    <div class="dc-card"><div class="dc-h">🛟 Cấp cứu</div>
      <div class="small muted" style="margin:4px 0 8px">Gói cứu hộ = 1 file chứa toàn bộ dữ liệu. Cất ra USB / email. Khôi phục luôn tự cất bản hiện tại trước.</div>
      <div class="row">${act('dcBackupNow()', 'Sao lưu ngay')}${act('rescueDownload()', 'Tải gói cứu hộ', 'p')}${act('rescueOpen()', 'Mở gói cứu hộ')}${act("switchTab('data');setTimeout(()=>{$('#rsLoad').click();$('#rsList').scrollIntoView({block:'center'})},50)", 'Khôi phục bản trước')}</div></div>
  </div>
  ${D.length ? `<div class="dc-warn">${D.map(x => `<div class="dc-w ${x.lv}"><b>${x.lv === 'bad' ? '⛔' : x.lv === 'warn' ? '⚠' : 'ℹ'} ${esc(x.title)}</b><div class="small"><b>Lý do:</b> ${esc(x.why)}${x.fix ? ` <b>Cách xử lý:</b> ${esc(x.fix)}` : ''}</div>${x.act ? act(x.act, dangerBtn(x.act), x.lv === 'bad' ? 'p' : '') : ''}</div>`).join('')}</div>` : '<div class="alert ok small" style="margin-top:10px">An toàn: dữ liệu đã lưu ra ổ đĩa' + (clOk ? ' và Cloud' : '') + ', không có cảnh báo.</div>'}`;
}
window.dcDo = fn => { $('#dlg').close(); setTimeout(fn, 0); };
window.dataCenter = () => { dialog(`<h2>Dữ liệu &amp; an toàn</h2>${dcHtml(true)}`, () => {}, 'Đóng'); const ok = $('#dlgOk'); if (ok) ok.previousElementSibling.remove(); const d = $('#dlg'); d.classList.add('wide'); d.addEventListener('close', () => d.classList.remove('wide'), { once: true }); };
window.openDataFolder = () => { switchTab('data'); setTimeout(() => { if (typeof renderBkManager === 'function') renderBkManager(); const el = $('#bmHead'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60); };
window.dcBackupNow = () => { switchTab('data'); setTimeout(() => $('#bmNow').click(), 60); };

/* ---------------- GÓI CỨU HỘ ---------------- */
window.rescueDownload = async () => {
  try { const pk = await packState(S), o = JSON.parse(pk.text); o.kind = 'cuu_ho'; o.hist = H.attempts.length ? { attempts: H.attempts, issues: H.issues, files: H.files, addrBook: H.addrBook, fees: H.fees, at: H.at } : null;
    const name = `CUU_HO_SoSatHachA1_${stamp()}.json`, url = URL.createObjectURL(new Blob([JSON.stringify(o)], { type: 'application/json' })), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    try { localStorage.setItem('soA1.rescueAt', nowISO()); } catch(e){} logA('Tải gói cứu hộ', '', '', `${name} · ${S.regs.length} đăng ký, ${S.pays.length} khoản thu`); save(); renderFs();
    toast('Đã tải ' + name + ' — cất ra USB / email', 5000);
  } catch(e){ blockMsg('Không tạo được gói cứu hộ', `<p>${esc(e.message)}</p>`); }
};
window.rescueOpen = () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json';
  inp.onchange = async () => { const f = inp.files[0]; if (!f) return; const txt = await f.text(), u = await unpackState(txt);
    if (!u.ok) return blockMsg('Không mở được gói cứu hộ', `<p>${esc(u.err || 'File không hợp lệ')}</p>`);
    let o = null; try { o = JSON.parse(txt); } catch(e){}
    if (o && o.hist && o.hist.attempts && (!H.attempts.length || (o.hist.at || '') > (H.at || ''))) { Object.assign(H, { attempts: o.hist.attempts, issues: o.hist.issues || [], files: o.hist.files || [], addrBook: o.hist.addrBook || {}, fees: o.hist.fees || {}, at: o.hist.at }); IDB.put('hist', o.hist); if (FS.ready()) FS.writeHist(); rebuild(); toast('Đã nạp kết quả sát hạch từ gói cứu hộ'); }
    previewBackupObj({ src: 'disk', path: f.name, name: f.name, kind: 'Gói cứu hộ', at: (u.head && u.head.savedAt) || new Date(f.lastModified).toISOString(), size: f.size, h: { getFile: async () => f } }); };
  inp.click(); };

/* ---------------- CHỌN / ĐỔI THƯ MỤC: mở thẳng thư mục đang dùng; đổi thư mục phải qua cảnh báo ---------------- */
const RISKY_DIR = /^(downloads|tải xuống|desktop|màn hình nền|documents|tài liệu|temp|tmp)$/i;
{ const o = FS.pick;
  FS.pick = async function(force){
    if (this.dir && !force && this.perm === 'granted' && !this.err) return new Promise(res => dialog(`<h2>Đổi thư mục dữ liệu?</h2><p>Đang dùng <b>${esc(dirPathOf() || this.dir.name)}</b>.</p>
      <div class="alert small"><b>Muốn chuyển dữ liệu sang ổ / thư mục khác</b> → dùng “Di chuyển dữ liệu”: tool chép và kiểm tra đủ rồi mới chuyển, không mất gì.<br>“Chọn thư mục khác” chỉ dùng khi muốn mở một bộ dữ liệu có sẵn ở nơi khác (tool sẽ gộp với dữ liệu đang mở).</div>
      <div class="row" style="margin-top:10px"><button type="button" class="b p" onclick="dcDo(moveData)">Di chuyển dữ liệu (khuyên dùng)</button><button type="button" class="b" onclick="dcDo(()=>FS.pick(true))">Chọn thư mục khác</button></div>`, () => res(), 'Huỷ'));
    if (this.dir && this.err) force = true;
    if (!this.supported) return toast('Trình duyệt này không hỗ trợ. Hãy mở tool bằng Chrome hoặc Edge.');
    let d; try { d = await window.showDirectoryPicker({ id: 'soSatHachA1', mode: 'readwrite', startIn: this.dir || 'documents' }); } catch(e){ return; }
    if (CLOUD.dir && await d.isSameEntry(CLOUD.dir)) return blockMsg('Đây là thư mục Cloud', '<p>Thư mục này đang dùng làm bản sao Cloud. Thư mục dữ liệu phải là thư mục khác.</p>');
    if (RISKY_DIR.test(d.name)) { const ok = await new Promise(r => dialog(`<h2>⚠ Không nên lưu dữ liệu ở “${esc(d.name)}”</h2><p class="small">Lý do: các thư mục Tải xuống / Desktop / Tài liệu / Temp hay bị dọn dẹp, đồng bộ hoặc xoá nhầm, và nằm trên ổ C: — cài lại Windows là mất.</p><p class="small">Nên tạo thư mục riêng, vd. <span class="mono">D:\\SoSatHachA1</span>.</p>`, () => r(true), 'Vẫn dùng thư mục này')); if (!ok) return; }
    /* Chọn nhầm thư mục trống / thư mục khác trong khi tool đang có dữ liệu → hỏi rõ trước khi ghi */
    { const ex = await FS.readText(d, 'so_thu.json'), nReg = S.regs.length, nPay = S.pays.length;
      if (!ex && (nReg || nPay)) { const ok = await new Promise(r => dialog(`<h2>⚠ Thư mục “${esc(d.name)}” chưa có dữ liệu</h2><p>Tool đang có <b>${nReg} đăng ký, ${nPay} khoản thu</b> (bản trong trình duyệt${S.savedAt ? ', lưu lúc ' + new Date(S.savedAt).toLocaleString('vi-VN') : ''}).</p><div class="alert small">Nếu dữ liệu thật đang nằm ở <b>thư mục khác</b> (vd. Chrome vừa mất quyền, cài lại trình duyệt), hãy bấm Huỷ và chọn <b>đúng thư mục đó</b>. Chỉ bấm “Dùng thư mục mới này” khi muốn lưu dữ liệu hiện có vào thư mục trống này.</div>`, () => r(true), 'Dùng thư mục mới này')); if (!ok) return; }
      if (ex) { const u = await unpackState(ex); if (u.ok && u.data) { const a = (u.data.regs || []).length, b = (u.data.pays || []).length; if (Math.abs(a - nReg) > 20 || Math.abs(b - nPay) > 20) { const ok = await new Promise(r => dialog(`<h2>So sánh dữ liệu</h2><div class="tw"><table><tr><th></th><th class="num">Đăng ký</th><th class="num">Khoản thu</th><th>Lưu lúc</th></tr><tr><td>Trong thư mục “${esc(d.name)}”</td><td class="num">${a}</td><td class="num">${b}</td><td class="small">${u.head && u.head.savedAt ? new Date(u.head.savedAt).toLocaleString('vi-VN') : ''}</td></tr><tr><td>Đang mở trong tool</td><td class="num">${nReg}</td><td class="num">${nPay}</td><td class="small">${S.savedAt ? new Date(S.savedAt).toLocaleString('vi-VN') : ''}</td></tr></table></div><p class="small">Tiếp tục: tool <b>gộp</b> hai bên (không mất bên nào). Chọn nhầm thì bấm Huỷ.</p>`, () => r(true), 'Gộp và dùng thư mục này')); if (!ok) return; } } } }
    this.dir = d; this.perm = 'granted'; this.err = null; this.errKind = ''; this.missingAt = 0; readmeDone = false; await IDB.put('dir', d);
    { const p = dirPathOf(); if (p && !p.replace(/[\\/]+$/, '').toLowerCase().endsWith(d.name.toLowerCase())) try { localStorage.removeItem('soA1.dirPath'); } catch(e){} }
    logA('Chọn thư mục lưu dữ liệu', '', '', d.name); await this.sync(); FS.ver++; await this.writeState();
    if (!dirPathOf()) setTimeout(() => setDirPath(), 400);
  }; }
{ const o = FS.reconnect; FS.reconnect = async function(){ await o.call(this); if (CLOUD.dir && CLOUD.perm !== 'granted') { try { CLOUD.perm = await CLOUD.dir.requestPermission({ mode: 'readwrite' }); } catch(e){} if (CLOUD.ready()) CLOUD.mirror(true); } renderFs(); }; }

/* ---------------- DI CHUYỂN DỮ LIỆU SANG Ổ / THƯ MỤC KHÁC ---------------- */
/* Chỉ liệt kê file / thư mục của tool này (TOOL_FILES); file, thư mục của tool khác bỏ qua hoàn toàn */
const TOOL_DIRS = Object.keys(TOOL_FILES).filter(p => p && p !== 'dang_mo');
async function walkDir(dir, base = '', out = []){
  for await (const [n, h] of dir.entries()) { const p = base ? base + '/' + n : n;
    if (h.kind === 'directory') { if (TOOL_DIRS.includes(p)) { out.push({ dir: true, p, h }); await walkDir(h, p, out); } }
    else if (isToolFile(base, n)) out.push({ p, h }); }
  return out;
}
const sameBytes = (a, b) => { if (a.byteLength !== b.byteLength) return false; const x = new Uint8Array(a), y = new Uint8Array(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false; return true; };
function mvShow(html){ let ov = $('#mvOv'); if (!ov) { ov = document.createElement('div'); ov.id = 'mvOv'; document.body.appendChild(ov); } ov.hidden = !html; ov.innerHTML = html ? `<div class="mv-box">${html}</div>` : ''; }
const pickErr = e => e && e.name === 'AbortError' ? null : `<p>Trình duyệt không mở được hộp chọn thư mục.</p><p class="small mono">${esc((e && (e.name + ': ' + e.message)) || e)}</p><p class="small">Thường do: mở tool bằng trình duyệt không phải Chrome / Edge, hoặc chọn thư mục hệ thống bị Chrome chặn (gốc ổ C:, Windows, Program Files, thư mục người dùng). Hãy tạo một thư mục con riêng, vd. <span class="mono">E:\SoSatHachA1</span>, rồi chọn thư mục đó.</p>`;
window.moveData = () => {
  if (FS.others.length) return blockMsg('Đang có máy khác mở cùng thư mục', `<p>Các máy đang mở: <b>${FS.others.map(o => esc(o.name + (o.user ? ' (' + o.user + ')' : ''))).join(', ')}</b>.</p><p class="small">Lý do chặn: nếu chuyển lúc này, máy kia vẫn ghi vào thư mục cũ → dữ liệu bị tách làm 2 nơi. Đóng tool ở các máy đó, đợi 3 phút rồi làm lại. Sau khi chuyển, các máy khác phải chọn lại thư mục mới.</p>`);
  if (!FS.ready() || FS.err) return blockMsg('Chưa di chuyển được', `<p>${FS.err ? 'Thư mục hiện tại đang lỗi: ' + esc(FS.err) + '. Xử lý lỗi trước (hoặc chọn lại thư mục).' : 'Chưa mở thư mục dữ liệu.'}</p>`);
  dialog(`<h2>Di chuyển dữ liệu sang ổ / thư mục khác</h2>
    <p class="small">Đang dùng: <b class="mono">${esc(dirPathOf() || FS.dir.name)}</b></p>
    <ol class="small" style="padding-left:18px;margin:6px 0"><li>Bấm nút bên dưới, chọn thư mục mới (nên là thư mục trống, vd. <span class="mono">E:\\SoSatHachA1</span>) rồi bấm <b>Cho phép / Lưu thay đổi</b> khi Chrome hỏi quyền.</li><li>Tool <b>chép toàn bộ</b> dữ liệu + sao lưu sang đó, <b>đọc lại so từng byte</b> với bản gốc.</li><li>Đủ và khớp 100% mới chuyển sang dùng thư mục mới, rồi mới dọn thư mục cũ.</li></ol>
    <div class="alert small">Lỗi hoặc mất điện giữa chừng: thư mục cũ vẫn nguyên vẹn và vẫn là nơi đang dùng.</div>
    <label class="small" style="display:flex;gap:6px;margin-top:8px"><input type="checkbox" id="mvClean" checked> Sau khi chuyển thành công, dọn các file đã chép khỏi thư mục cũ (cần mật khẩu bảo vệ)</label>
    <div class="row" style="margin-top:12px"><button type="button" class="b p" id="mvPickBtn" onclick="mvPick()">📁 Chọn thư mục mới…</button></div>`, () => {}, 'Huỷ');
  const ok = $('#dlgOk'); if (ok) ok.previousElementSibling.remove();
};
/* Gọi thẳng trong sự kiện bấm nút → trình duyệt chắc chắn cho mở hộp chọn thư mục */
window.mvPick = () => {
  const clean = $('#mvClean').checked;
  window.showDirectoryPicker({ id: 'soA1move', mode: 'readwrite', startIn: FS.dir }).catch(e => { if (e && e.name === 'TypeError') return window.showDirectoryPicker({ id: 'soA1move', mode: 'readwrite' }); throw e; })
    .then(async nd => {
      try { if ((await nd.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await nd.requestPermission({ mode: 'readwrite' })) !== 'granted') { $('#dlg').close(); return blockMsg('Chưa có quyền ghi', `<p>Chrome chưa cho phép ghi vào <b>${esc(nd.name)}</b>. Làm lại và bấm <b>Cho phép</b> / <b>Lưu thay đổi</b> khi được hỏi.</p>`); } } catch(e){}
      $('#dlg').close(); setTimeout(() => mvConfirm(nd, clean), 0);
    }, e => { const m = pickErr(e); if (m) { $('#dlg').close(); setTimeout(() => blockMsg('Không mở được hộp chọn thư mục', m), 0); } });
};
async function mvConfirm(nd, clean){
  const od = FS.dir, odName = dirPathOf() || od.name;
  if (await nd.isSameEntry(od)) return blockMsg('Trùng thư mục', '<p>Thư mục mới trùng thư mục đang dùng. Chọn thư mục khác.</p>');
  if (await od.resolve(nd)) return blockMsg('Không chọn được', '<p>Thư mục mới nằm <b>bên trong</b> thư mục dữ liệu hiện tại. Chọn thư mục ở chỗ khác.</p>');
  if (await nd.resolve(od)) return blockMsg('Không chọn được', '<p>Thư mục hiện tại đang nằm <b>bên trong</b> thư mục mới. Chọn hoặc tạo một thư mục riêng.</p>');
  if (CLOUD.dir && await nd.isSameEntry(CLOUD.dir)) return blockMsg('Đây là thư mục Cloud', '<p>Chọn thư mục khác thư mục Cloud.</p>');
  if (await FS.readText(nd, 'so_thu.json')) return blockMsg('Thư mục mới đã có dữ liệu', `<p>Trong <b>${esc(nd.name)}</b> đã có <span class="mono">so_thu.json</span>. Tool không chép đè để tránh mất dữ liệu. Chọn thư mục trống.</p>`);
  let other = 0; for await (const [n] of nd.entries()) if (n !== '_DANG_CHUYEN_DU_LIEU.json') other++;
  const list = await walkDir(od), files = list.filter(x => !x.dir); let size = 0, foreign = 0; for await (const [n, h] of od.entries()) if (h.kind === 'file' ? !isToolFile('', n) : !TOOL_DIRS.includes(n) && n !== 'dang_mo') foreign++; for (const f of files) { try { size += (await f.h.getFile()).size; } catch(e){} }
  dialog(`<h2>Xác nhận di chuyển dữ liệu</h2>
    <table><tr><td>Từ</td><td class="mono"><b>${esc(odName)}</b></td></tr><tr><td>Sang</td><td class="mono"><b>${esc(nd.name)}</b></td></tr><tr><td>Sẽ chép</td><td>${files.length} file của tool · ${fmtSize(size)}${foreign ? ` <span class="small muted">(bỏ qua ${foreign} mục không phải của tool)</span>` : ''}</td></tr><tr><td>Thư mục cũ</td><td>${clean ? '<b class="r-T">dọn sau khi chép khớp 100%</b>' : 'giữ nguyên'}</td></tr></table>
    ${other ? `<div class="alert small" style="margin-top:8px">Thư mục mới đang có ${other} mục khác: tool chỉ thêm file của mình, không đụng tới.</div>` : ''}
    ${clean ? '<label class="f" style="margin-top:10px">Mật khẩu bảo vệ dữ liệu (để dọn thư mục cũ)<input type="password" id="pgPw" autocomplete="off" inputmode="numeric"></label>' : ''}
    <p class="small r-T" style="margin-top:8px">Trong lúc chạy: không tắt máy, không đóng tool, không rút ổ.</p>`, () => {
    if (clean && !checkProtectPw($('#pgPw').value)) { logA('Nhập sai mật khẩu bảo vệ dữ liệu', '', '', 'Di chuyển dữ liệu + dọn thư mục cũ'); save(); return blockMsg('Sai mật khẩu bảo vệ', '<p>Chưa di chuyển gì. Làm lại, hoặc bỏ chọn “dọn thư mục cũ” nếu không có mật khẩu.</p>'); }
    if (clean) logA('Mở khoá thao tác được bảo vệ', '', '', 'Di chuyển dữ liệu + dọn thư mục cũ');
    doMove(nd, clean);
  }, 'Bắt đầu di chuyển');
  setTimeout(() => { const e = $('#pgPw'); if (e) e.focus(); }, 50);
}
async function doMove(nd, clean){
  const od = FS.dir, odName = dirPathOf() || od.name;
  FS.moving = true; renderSaveChip(); const t0 = Date.now(); let step = 'chuẩn bị';
  try {
    mvShow('<h3>Đang lưu bản mới nhất…</h3>');
    FS.moving = false; FS.ver++; await FS.writeState(); FS.moving = true; if (FS.err) throw new Error('không lưu được bản mới nhất: ' + FS.err);
    await FS.writeText(nd, '_DANG_CHUYEN_DU_LIEU.json', JSON.stringify({ from: odName, at: nowISO(), state: 'dang_chep', machine: machineName() }));
    step = 'liệt kê file'; const list = await walkDir(od), files = list.filter(x => !x.dir); let bytes = 0, done = 0;
    for (const f of files) { step = 'chép ' + f.p;
      const src = await f.h.getFile(), buf = await src.arrayBuffer(), parts = f.p.split('/'), name = parts.pop();
      const dd = await FS.subOf(nd, parts.join('/')), fh = await dd.getFileHandle(name, { create: true }), w = await fh.createWritable(); await w.write(buf); await w.close();
      step = 'kiểm tra ' + f.p; const back = await (await fh.getFile()).arrayBuffer();
      if (!sameBytes(buf, back)) throw new Error('bản chép không khớp bản gốc: ' + f.p);
      f.ok = true; done++; bytes += buf.byteLength;
      if (done % 5 === 0 || done === files.length) mvShow(`<h3>Đang chép và kiểm tra… ${done}/${files.length} file</h3><div class="mv-bar"><i style="width:${Math.round(done / files.length * 100)}%"></i></div><p class="small">${fmtSize(bytes)} · từ <b>${esc(odName)}</b> sang <b>${esc(nd.name)}</b></p><p class="small r-T">Không tắt máy, không đóng tool.</p>`);
    }
    step = 'kiểm tra so_thu.json'; const chk = await unpackState(await FS.readText(nd, 'so_thu.json') || '');
    if (!chk.ok || chk.head.sha256 !== FS.baseHash) throw new Error('so_thu.json ở thư mục mới không hợp lệ (' + (chk.err || 'mã kiểm tra khác') + ')');
    step = 'chuyển sang thư mục mới';
    FS.dir = nd; await IDB.put('dir', nd); try { localStorage.removeItem('soA1.dirPath'); } catch(e){} readmeDone = false;
    await FS.writeText(nd, '_DANG_CHUYEN_DU_LIEU.json', JSON.stringify({ from: odName, at: nowISO(), state: 'da_chuyen' }));
    try { await nd.removeEntry('_DANG_CHUYEN_DU_LIEU.json'); } catch(e){}
    logA('DI CHUYỂN DỮ LIỆU', '', '', `${odName} → ${nd.name} · ${files.length} file, ${fmtSize(bytes)}, đã kiểm tra từng byte`);
    let cleanMsg = '';
    if (clean) { mvShow('<h3>Đã chuyển xong · đang dọn thư mục cũ…</h3>'); let del = 0, keep = 0;
      for (const f of files.slice().reverse()) { if (!f.ok) { keep++; continue; } const parts = f.p.split('/'), name = parts.pop(); try { const dd = parts.length ? await FS.subOf(od, parts.join('/'), false) : od; await dd.removeEntry(name); del++; } catch(e){ keep++; } }
      for (const x of list.filter(x => x.dir).sort((a, b) => b.p.split('/').length - a.p.split('/').length)) { const parts = x.p.split('/'), name = parts.pop(); try { const dd = parts.length ? await FS.subOf(od, parts.join('/'), false) : od; await dd.removeEntry(name); } catch(e){} }
      try { const dm = await od.getDirectoryHandle('dang_mo'); for await (const [n, h] of dm.entries()) if (h.kind === 'file' && isToolFile('dang_mo', n)) await dm.removeEntry(n).catch(() => {}); await od.removeEntry('dang_mo').catch(() => {}); } catch(e){}
      try { await FS.writeText(od, 'DA_CHUYEN_DU_LIEU.txt', `Dữ liệu Sổ sát hạch A1 đã được chuyển sang thư mục "${nd.name}" lúc ${new Date().toLocaleString('vi-VN')} (${machineName()}).\r\nThư mục này có thể xoá.\r\n`); } catch(e){}
      cleanMsg = `Đã dọn ${del} file của tool ở thư mục cũ (file của phần mềm khác giữ nguyên)${keep ? `, ${keep} file không xoá được (vẫn để nguyên)` : ''}.`; logA('Dọn thư mục cũ sau khi di chuyển', '', '', cleanMsg); }
    FS.moving = false; FS.ver++; await FS.writeState(); mvShow('');
    blockMsg('✔ Đã di chuyển dữ liệu', `<p>Đang dùng thư mục mới <b>${esc(nd.name)}</b>. Đã chép ${files.length} file (${fmtSize(bytes)}), kiểm tra khớp từng byte, trong ${Math.round((Date.now() - t0) / 1000)} giây.</p><p class="small">${cleanMsg || 'Thư mục cũ giữ nguyên, có thể tự xoá sau khi kiểm tra.'}</p><p class="small">Máy khác dùng chung dữ liệu: mở tool ở máy đó → Chọn lại thư mục mới. Hãy ghi đường dẫn đầy đủ của thư mục mới để dễ tìm.</p>`);
    setTimeout(() => { if (!$('#dlg').open) setDirPath(); }, 200);
  } catch(e){
    FS.moving = false; FS.dir = od; mvShow('');
    try { await FS.writeText(nd, '_DANG_CHUYEN_DU_LIEU.json', JSON.stringify({ from: odName, at: nowISO(), state: 'loi', step, err: e.message })); } catch(_){}
    logA('Di chuyển dữ liệu THẤT BẠI', '', '', `${odName} → ${nd.name} · ${step}: ${e.message}`); save();
    blockMsg('⛔ Di chuyển dữ liệu không thành công', `<p>Dừng ở bước: <b>${esc(step)}</b>.</p><p>Lý do: ${esc(e.message)}</p><p class="small"><b>Dữ liệu an toàn:</b> tool vẫn dùng thư mục cũ <b>${esc(odName)}</b>, không xoá gì. Các file đã chép dở ở <b>${esc(nd.name)}</b> có thể xoá đi rồi thử lại (kiểm tra ổ mới còn chỗ trống, không bị khoá ghi).</p>`);
  }
  renderFs();
}

/* ---------------- Các thao tác xoá được bảo vệ ---------------- */
{ const o = window.purgeTrash; window.purgeTrash = id => guardDelete('Xoá vĩnh viễn khỏi thùng rác', () => o(id)); }
{ const o = memRun; memRun = async function(ids, title){ const js = memJobs(memCtx || await memMeasure()).filter(j => ids.includes(j.id) && j.n); if (js.some(j => j.lv !== 'g')) return guardDelete(title + ' (có mục cần cân nhắc)', () => o(ids, title)); return o(ids, title); }; }

/* ---------------- Lần đầu mở tool: chọn nơi lưu ---------------- */
function firstRun(){
  if (!FS.supported || FS.dir) return;
  dialog(`<h2>Chọn nơi lưu dữ liệu (lần đầu)</h2><p>Tool sẽ <b>tự lưu ngay mỗi khi có thay đổi</b> vào thư mục bạn chọn, kèm sao lưu theo giờ / ngày / tháng.</p>
    <ul class="small" style="padding-left:18px"><li>Nên tạo thư mục riêng ở ổ khác ổ C:, vd. <span class="mono">D:\\SoSatHachA1</span>.</li><li>Không chọn Tải xuống, Desktop, Tài liệu.</li><li>Sau đó có thể liên kết thêm 1 thư mục trong Google Drive / OneDrive để có bản sao trên Cloud.</li></ul>
    <div class="alert bad small">Chưa chọn thư mục = dữ liệu chỉ nằm trong trình duyệt, xoá lịch sử duyệt web là mất.</div>`, () => FS.pick(), 'Chọn thư mục…');
}
