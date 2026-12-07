(function () {
  "use strict";
  var C = window.CLASSMATE_CONFIG || {};
  var $app = document.getElementById("app");
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var cfgOk = function () { return /^https:\/\//.test(C.SUPABASE_URL || "") && !!C.SUPABASE_KEY && !/DÁN/.test(String(C.SUPABASE_URL) + String(C.SUPABASE_KEY)); };
  var base = String(C.SUPABASE_URL || "").replace(/\/rest\/v1\/?$/, "").replace(/\/+$/, "");
  var session = null;
  try { session = JSON.parse(localStorage.getItem("cm_session") || "null"); } catch (e) { session = null; }
  var S = { profile: null, schools: [], classes: [], students: [], joinRequests: [], cur: localStorage.getItem("cm_cur") || "", tab: "lop", edit: null, q: "", arch: false, authTab: "in", authType: "teacher", info: "", ready: false };

  var VI = [
    ["Invalid login credentials", "Email hoặc mật khẩu không đúng"],
    ["User already registered", "Email này đã được đăng ký"],
    ["Email not confirmed", "Email chưa được xác nhận. Hãy mở thư xác nhận trong hộp thư của bạn"],
    ["Password should be at least", "Mật khẩu cần ít nhất 6 ký tự"],
    ["rate limit", "Gửi quá nhiều yêu cầu, hãy thử lại sau ít phút"],
    ["duplicate key", "Dữ liệu này đã tồn tại (trùng tên)"],
    ["Failed to fetch", "Không kết nối được máy chủ. Kiểm tra mạng và địa chỉ dự án trong config.js"]
  ];
  function vi(m) { m = String(m || ""); for (var i = 0; i < VI.length; i++) if (m.toLowerCase().indexOf(VI[i][0].toLowerCase()) >= 0) return VI[i][1]; return m; }

  function toast(msg, err) {
    var t = document.createElement("div"); t.className = "t" + (err ? " err" : ""); t.textContent = msg;
    document.getElementById("toast").appendChild(t); setTimeout(function () { t.remove(); }, err ? 5000 : 2600);
  }

  async function raw(path, o) {
    o = o || {};
    var h = { apikey: C.SUPABASE_KEY, "Content-Type": "application/json" };
    if (o.auth !== false && session) h.Authorization = "Bearer " + session.access_token;
    if (o.prefer) h.Prefer = o.prefer;
    var r = await fetch(base + path, { method: o.method || "GET", headers: h, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
    var t = await r.text(), d = null;
    try { d = t ? JSON.parse(t) : null; } catch (e) { d = t; }
    return { r: r, d: d };
  }
  function mkErr(x) {
    var d = x.d, m = d && typeof d === "object" ? (d.msg || d.message || d.error_description || d.error) : null;
    if (d && d.code === "23505") m = "duplicate key";
    var e = new Error(vi(m || ("Lỗi " + x.r.status))); e.status = x.r.status; return e;
  }
  async function api(path, o) {
    var x = await raw(path, o);
    if (x.r.status === 401 && (o || {}).auth !== false && session && session.refresh_token) { if (await refresh()) x = await raw(path, o); }
    if (!x.r.ok) throw mkErr(x);
    return x.d;
  }
  function setSession(d) {
    session = { access_token: d.access_token, refresh_token: d.refresh_token, user: d.user };
    localStorage.setItem("cm_session", JSON.stringify(session));
  }
  function clearSession() { session = null; S.profile = null; localStorage.removeItem("cm_session"); }
  async function refresh() {
    try {
      var x = await raw("/auth/v1/token?grant_type=refresh_token", { method: "POST", auth: false, body: { refresh_token: session.refresh_token } });
      if (!x.r.ok) throw new Error("x"); setSession(x.d); return true;
    } catch (e) { clearSession(); return false; }
  }

  async function loadProfile() { var d = await api("/rest/v1/profiles?select=*&id=eq." + encodeURIComponent(session.user.id)); S.profile = d && d[0] ? d[0] : null; }
  async function loadStudents() {
    S.students = S.cur ? await api("/rest/v1/students?select=*&class_id=eq." + encodeURIComponent(S.cur) + "&order=team.asc,full_name.asc") : [];
    localStorage.setItem("cm_cur", S.cur || "");
  }
    async function loadJoinRequests() {
    if (!S.cur) { S.joinRequests = []; return; }
    S.joinRequests = await api("/rest/v1/class_join_requests?select=*&class_id=eq." + encodeURIComponent(S.cur) + "&status=eq.pending&order=created_at.desc");
  }
  async function loadStudentAccount() {
    S.studentRecord = null;
    try {
      var rows = await api("/rest/v1/students?select=*&user_id=eq." + encodeURIComponent(session.user.id) + "&archived=eq.false");
      S.studentRecord = rows && rows[0] ? rows[0] : null;
    } catch (e) { /* Chờ giáo viên duyệt liên kết tài khoản */ }
  }
  async function loadTeacher() {
    S.schools = await api("/rest/v1/schools?select=*&order=name.asc");
    S.classes = await api("/rest/v1/classes?select=*,schools(name)&order=name.asc");
    if (!S.classes.some(function (c) { return c.id === S.cur; })) S.cur = S.classes[0] ? S.classes[0].id : "";
    await loadStudents();
    await loadJoinRequests();
  }
  async function boot() {
    if (!cfgOk() || !session) { S.ready = true; return render(); }
    try { await loadProfile(); if (S.profile && S.profile.role === "teacher") await loadTeacher(); else if (S.profile && S.profile.role === "student") await loadStudentAccount(); }
    catch (e) { if (e.status === 401) clearSession(); else toast(e.message, true); }
    S.ready = true; render();
  }

  var cls = function () { return S.classes.filter(function (c) { return c.id === S.cur; })[0]; };
  var schoolName = function (c) { return (c && c.schools && c.schools.name) || "(chưa có trường)"; };
  var clsLabel = function (c) { return "Lớp " + c.name + " · " + schoolName(c) + " · " + c.school_year; };

  // ---------- Giao diện ----------
  function setupView() {
    return '<div class="wrap"><div class="banner"><h1>CLASSMATE</h1><div class="k">Website chưa được nối với database</div></div><div class="card"><p>Mở file <b>config.js</b> trên GitHub và dán 2 giá trị: địa chỉ dự án Supabase và khóa công khai (<b>sb_publishable_...</b>). Sau đó lưu (Commit) và chờ Vercel cập nhật khoảng 1 phút.</p></div></div>';
  }
  function authView() {
    var up = S.authTab === "up";
    return '<div class="auth"><div class="aside"><div class="logo">CLASS<b>MATE</b></div><h2>Lớp học gọn gàng,<br>tiến bộ mỗi ngày</h2><div>Quản lý lớp, theo dõi điểm và rèn luyện.</div></div>' +
      '<form class="box" data-form="auth"><h1>' + (up ? "Tạo tài khoản" : "Đăng nhập") + '</h1>' +
      '<div class="tabs"><a data-act="authtab" data-v="in" class="' + (up ? "" : "on") + '">Đăng nhập</a><a data-act="authtab" data-v="up" class="' + (up ? "on" : "") + '">Đăng ký</a></div>' +
      (up ? '<input name="name" placeholder="Họ và tên" required><div class="tabs"><a data-act="authtype" data-v="teacher" class="' + (S.authType === "teacher" ? "on" : "") + '">Giáo viên</a><a data-act="authtype" data-v="student" class="' + (S.authType === "student" ? "on" : "") + '">Học sinh</a></div>' : "") +
      '<input name="email" type="email" placeholder="Email" required autocomplete="email" value="' + esc(S.lastEmail || "") + '"><input name="password" type="password" placeholder="Mật khẩu (từ 6 ký tự)" minlength="6" required autocomplete="' + (up ? "new-password" : "current-password") + '">' +
      (S.info ? '<div class="note">' + esc(S.info) + '</div>' : "") +
      '<button class="p">' + (up ? "Đăng ký" : "Đăng nhập") + '</button><a class="k" href="demo.html">Xem thử giao diện đầy đủ (dữ liệu mẫu, không được lưu)</a></form></div>';
  }
  function studentView() {
    var linked = S.studentRecord;
    return head() + '<div class="wrap"><div class="banner"><h1>Xin chào, ' + esc(S.profile.full_name) + '</h1><div class="k">Tài khoản học sinh</div></div>' +
      (linked ? '<div class="card"><h2>Đã tham gia lớp</h2><p>Tài khoản của bạn đã được giáo viên liên kết với danh sách lớp.</p><p><b>Họ tên:</b> ' + esc(linked.full_name) + '</p><p><b>Tổ:</b> ' + esc(linked.team || "Chưa phân tổ") + '</p></div>' :
      '<div class="card"><h2>Tham gia lớp</h2><p>Nhập mã tham gia do giáo viên cung cấp và họ tên đúng như trong danh sách lớp.</p><form class="g" data-form="join-class"><input name="code" placeholder="Mã tham gia lớp" autocomplete="off" required><input name="student_name" placeholder="Họ và tên của bạn" required><button class="p">Gửi yêu cầu tham gia</button></form></div>' +
      '<div class="card"><p class="k">Sau khi gửi, giáo viên sẽ kiểm tra và duyệt yêu cầu. Bạn chỉ được liên kết vào lớp sau khi giáo viên chấp thuận.</p></div>') + '</div>';
  }
  function head() {
    var sel = "";
    if (S.profile && S.profile.role === "teacher" && S.classes.length)
      sel = '<select data-change="cur">' + S.classes.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === S.cur ? " selected" : "") + ">" + esc(clsLabel(c)) + "</option>"; }).join("") + "</select>";
    return '<div class="top"><div class="logo">CLASS<b>MATE</b></div>' + sel + '<a class="k" href="demo.html" style="color:#cbd5ee">Xem thử đầy đủ</a><span class="k" style="color:#cbd5ee">' + esc(S.profile ? S.profile.full_name : "") + '</span><button data-act="logout">Đăng xuất</button></div>';
  }
  function schoolEditForm(s) {
    return '<form class="g" data-form="school-edit" data-id="' + esc(s.id) + '"><div class="two"><input name="name" value="' + esc(s.name) + '" required><input name="address" value="' + esc(s.address) + '" placeholder="Địa chỉ"></div><div class="two"><input name="phone" value="' + esc(s.phone) + '" placeholder="Số điện thoại"><input name="note" value="' + esc(s.note) + '" placeholder="Ghi chú"></div><div class="row"><button class="p">Lưu</button><button type="button" data-act="cancel">Hủy</button></div></form>';
  }
  function classEditForm(c) {
    return '<form class="g" data-form="class-edit" data-id="' + esc(c.id) + '"><div class="two"><input name="name" value="' + esc(c.name) + '" required><select name="school">' + schoolOpts(c.school_id) + '</select></div><input name="year" value="' + esc(c.school_year) + '" required><div class="row"><button class="p">Lưu</button><button type="button" data-act="cancel">Hủy</button></div></form>';
  }
  function schoolOpts(sel) { return S.schools.map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === sel ? " selected" : "") + ">" + esc(s.name) + "</option>"; }).join(""); }
  function lopView() {
    var me = S.profile.id, bySchool = S.schools.map(function (s) {
            var L = S.classes.filter(function (c) { return c.school_id === s.id; });
      var editing = S.edit && S.edit.t === "school" && S.edit.id === s.id;
      return '<div class="card"><div class="row sp"><b style="font-size:16px">' + esc(s.name) + '</b>' + (s.created_by === me ? '<button data-act="edit" data-t="school" data-id="' + esc(s.id) + '">Sửa thông tin trường</button>' : '<span class="k">(trường do giáo viên khác tạo)</span>') + '</div>' +
        '<div class="k" style="margin:4px 0 8px">' + esc(s.address || "Chưa có địa chỉ") + (s.phone ? " · " + esc(s.phone) : "") + (s.note ? " · " + esc(s.note) : "") + '</div>' +
        (editing ? schoolEditForm(s) : "") +
        (L.length ? L.map(function (c) {
          var ce = S.edit && S.edit.t === "class" && S.edit.id === c.id;
          return '<div style="border-top:1px solid var(--bd);padding:8px 0"><div class="row sp"><span><b>Lớp ' + esc(c.name) + "</b> · " + esc(c.school_year) + (c.id === S.cur ? ' <span class="tag">Đang xem</span>' : "") + '</span><span class="row"><button class="p" data-act="enter" data-id="' + esc(c.id) + '">Vào lớp</button><button data-act="edit" data-t="class" data-id="' + esc(c.id) + '">Sửa lớp</button></span></div>' +
            (c.join_code ? '<div class="k" style="margin:6px 0">Mã tham gia lớp: <b style="letter-spacing:1px;color:var(--tx)">' + esc(c.join_code) + '</b> · Gửi mã này cho học sinh</div>' : '<div class="k">Lớp chưa có mã tham gia. Kiểm tra cột join_code trong bảng classes.</div>') +
            (ce ? classEditForm(c) : "") + "</div>";
        }).join("") : '<div class="k">Chưa có lớp ở trường này</div>') + "</div>";
    }).join("");
    return (bySchool || '<div class="card"><p>Bạn chưa có trường nào. Hãy tạo trường trước, rồi tạo lớp.</p></div>') +
      '<div class="card"><h2>Tạo trường mới</h2><form class="g" data-form="school-new"><div class="two"><input name="name" placeholder="Tên trường" required><input name="address" placeholder="Địa chỉ"></div><div class="two"><input name="phone" placeholder="Số điện thoại"><input name="note" placeholder="Ghi chú"></div><button class="p">Tạo trường</button></form></div>' +
      '<div class="card"><h2>Tạo lớp mới</h2>' + (S.schools.length ? '<form class="g" data-form="class-new"><div class="two"><input name="name" placeholder="Tên lớp (VD: 8A2, 7B1)" required><select name="school">' + schoolOpts("") + '</select></div><input name="year" placeholder="Năm học (VD: 2026–2027)" required><button class="p">Tạo lớp</button></form>' : '<div class="k">Hãy tạo trường trước.</div>') + "</div>";
  }
  function stuRows() {
    var q = S.q.trim().toLowerCase(), L = S.students.filter(function (s) { return (S.arch || !s.archived) && (!q || s.full_name.toLowerCase().indexOf(q) >= 0); });
    if (!L.length) return '<tr><td colspan="4" class="k">Chưa có học sinh phù hợp</td></tr>';
    return L.map(function (s, i) {
      if (S.edit && S.edit.t === "stu" && S.edit.id === s.id)
        return '<tr><td>' + (i + 1) + '</td><td colspan="3"><form class="row" data-form="stu-edit" data-id="' + esc(s.id) + '"><input name="name" value="' + esc(s.full_name) + '" required><select name="team">' + teamOpts(s.team) + '</select><button class="p">Lưu</button><button type="button" data-act="cancel">Hủy</button></form></td></tr>';
      return '<tr style="' + (s.archived ? "opacity:.55" : "") + '"><td>' + (i + 1) + "</td><td>" + esc(s.full_name) + (s.archived ? ' <span class="tag">đã lưu trữ</span>' : "") + "</td><td>Tổ " + s.team + '</td><td><button data-act="edit" data-t="stu" data-id="' + esc(s.id) + '">Sửa</button> <button data-act="' + (s.archived ? "restore" : "archive") + '" data-id="' + esc(s.id) + '">' + (s.archived ? "Khôi phục" : "Lưu trữ") + "</button></td></tr>";
    }).join("");
  }
  function teamOpts(sel) { var o = ""; for (var i = 1; i <= 6; i++) o += '<option value="' + i + '"' + (i === sel ? " selected" : "") + ">Tổ " + i + "</option>"; return o; }
  function hsView() {
    var c = cls();
    if (!c) return '<div class="card"><p>Bạn chưa có lớp. Hãy tạo lớp ở mục "Trường & lớp".</p></div>';
    var n = S.students.filter(function (s) { return !s.archived; }).length;
    return '<div class="banner"><h1>Lớp ' + esc(c.name) + '</h1><div class="k">' + esc(schoolName(c)) + " · Năm học " + esc(c.school_year) + " · " + n + " học sinh</div></div>" +
      '<div class="card"><h2>Thêm học sinh</h2><form class="g" data-form="stu-new"><div class="two"><input name="name" placeholder="Họ và tên" required><select name="team">' + teamOpts(1) + '</select></div><button class="p">Thêm</button></form></div>' +
      '<div class="card"><h2>Thêm nhiều học sinh cùng lúc</h2><form class="g" data-form="stu-bulk"><textarea name="names" placeholder="Mỗi dòng một họ tên (có thể dán từ Excel)"></textarea><div class="row"><select name="team">' + teamOpts(1) + '</select><span class="k">Tổ áp dụng cho cả danh sách</span></div><button class="p">Thêm danh sách</button></form></div>' +
      '<div class="card"><div class="row sp"><h2 style="margin:0">Danh sách học sinh</h2><span class="row"><input id="q" placeholder="Tìm theo tên" value="' + esc(S.q) + '"><label class="k"><input type="checkbox" data-change="arch"' + (S.arch ? " checked" : "") + '> Hiện cả đã lưu trữ</label></span></div><table><thead><tr><th>STT</th><th>Họ và tên</th><th>Tổ</th><th></th></tr></thead><tbody id="rows">' + stuRows() + "</tbody></table></div>";
  }
  function requestsView() {
    if (!cls()) return '<div class="card"><p>Hãy tạo hoặc chọn lớp trước.</p></div>';
    if (!S.joinRequests.length) return '<div class="card"><h2>Yêu cầu tham gia lớp</h2><p class="k">Hiện chưa có yêu cầu đang chờ duyệt.</p></div>';
    return '<div class="card"><h2>Yêu cầu tham gia lớp</h2><div class="k">Lớp ' + esc(cls().name) + '</div>' +
      S.joinRequests.map(function (r) {
        return '<div class="row sp" style="border-top:1px solid var(--bd);padding:12px 0"><div><b>' + esc(r.student_name || r.full_name || "Học sinh") + '</b><div class="k">Đang chờ giáo viên duyệt</div></div><span class="row"><button class="p" data-act="approve-join" data-id="' + esc(r.id) + '">Duyệt</button><button data-act="reject-join" data-id="' + esc(r.id) + '">Từ chối</button></span></div>';
      }).join("") + '</div>';
  }
  function teacherView() {
    return head() + '<div class="wrap"><div class="tabs"><a data-act="tab" data-v="lop" class="' + (S.tab === "lop" ? "on" : "") + '">Trường & lớp</a><a data-act="tab" data-v="hs" class="' + (S.tab === "hs" ? "on" : "") + '">Học sinh</a><a data-act="tab" data-v="yeucau" class="' + (S.tab === "yeucau" ? "on" : "") + '">Yêu cầu tham gia' + (S.joinRequests.length ? ' (' + S.joinRequests.length + ')' : '') + '</a></div>' + (S.tab === "lop" ? lopView() : S.tab === "hs" ? hsView() : requestsView()) + "</div>";
  }
  function render() {
    if (!S.ready) { $app.innerHTML = '<div class="wrap"><div class="k">Đang tải...</div></div>'; return; }
    if (!cfgOk()) { $app.innerHTML = setupView(); return; }
    if (!session || !S.profile) { $app.innerHTML = authView(); return; }
    $app.innerHTML = S.profile.role === "teacher" ? teacherView() : studentView();
  }

  // ---------- Thao tác ----------
  async function run(fn, okMsg) {
    try { await fn(); if (okMsg) toast(okMsg); } catch (e) { toast(e.message, true); } finally { render(); }
  }
  var fv = function (f, k) { return String(f.get(k) || "").trim(); };
  async function handleForm(name, f, el) {
    var id = el.getAttribute("data-id");
        if (name === "auth") return run(async function () {
      var email = fv(f, "email"), pw = String(f.get("password") || ""); S.lastEmail = email;
      if (S.authTab === "up") {
        var x = await raw("/auth/v1/signup", { method: "POST", auth: false, body: { email: email, password: pw, data: { full_name: fv(f, "name"), account_type: S.authType } } });
        if (!x.r.ok) throw mkErr(x);
        if (x.d && x.d.access_token) setSession(x.d);
        else { S.info = "Đã gửi thư xác nhận tới " + email + ". Hãy mở thư, bấm xác nhận rồi quay lại đăng nhập."; S.authTab = "in"; return; }
      } else {
        var y = await raw("/auth/v1/token?grant_type=password", { method: "POST", auth: false, body: { email: email, password: pw } });
        if (!y.r.ok) throw mkErr(y); setSession(y.d);
      }
      S.info = ""; await loadProfile(); if (S.profile && S.profile.role === "teacher") await loadTeacher(); else if (S.profile && S.profile.role === "student") await loadStudentAccount();
    });
    if (name === "join-class") return run(async function () {
      if (!fv(f, "code") || !fv(f, "student_name")) throw new Error("Hãy nhập mã lớp và họ tên");
      await api("/rest/v1/rpc/cm_submit_join_request", { method: "POST", body: { p_join_code: fv(f, "code").toUpperCase(), p_student_name: fv(f, "student_name") } });
      toast("Đã gửi yêu cầu. Hãy chờ giáo viên duyệt.");
    });
    if (name === "school-new") return run(async function () {
      if (!fv(f, "name")) throw new Error("Cần nhập tên trường");
      if (S.schools.some(function (s) { return s.name.toLowerCase() === fv(f, "name").toLowerCase(); })) throw new Error("Bạn đã có trường này");
      await api("/rest/v1/schools", { method: "POST", prefer: "return=minimal", body: { name: fv(f, "name"), address: fv(f, "address"), phone: fv(f, "phone"), note: fv(f, "note") } });
      await loadTeacher();
    }, "Đã tạo trường");
    if (name === "school-edit") return run(async function () {
      await api("/rest/v1/schools?id=eq." + encodeURIComponent(id), { method: "PATCH", body: { name: fv(f, "name"), address: fv(f, "address"), phone: fv(f, "phone"), note: fv(f, "note") } });
      S.edit = null; await loadTeacher();
    }, "Đã lưu thông tin trường");
    if (name === "class-new") return run(async function () {
      var cid = await api("/rest/v1/rpc/create_class", { method: "POST", body: { p_school: fv(f, "school"), p_name: fv(f, "name"), p_year: fv(f, "year") } });
      S.cur = cid; S.tab = "hs"; await loadTeacher();
    }, "Đã tạo lớp. Hãy thêm học sinh");
    if (name === "class-edit") return run(async function () {
      await api("/rest/v1/classes?id=eq." + encodeURIComponent(id), { method: "PATCH", body: { name: fv(f, "name"), school_year: fv(f, "year"), school_id: fv(f, "school") } });
      S.edit = null; await loadTeacher();
    }, "Đã lưu thông tin lớp");
    if (name === "stu-new") return run(async function () {
      await api("/rest/v1/students", { method: "POST", prefer: "return=minimal", body: { class_id: S.cur, full_name: fv(f, "name"), team: +fv(f, "team") } });
      await loadStudents();
    }, "Đã thêm học sinh");
    if (name === "stu-bulk") return run(async function () {
      var have = {}; S.students.forEach(function (s) { have[s.full_name.toLowerCase()] = 1; });
      var rows = [], skip = 0;
      fv(f, "names").split(/\r?\n/).forEach(function (l) { l = l.trim().replace(/\s+/g, " "); if (!l) return; var k = l.toLowerCase(); if (have[k]) { skip++; return; } have[k] = 1; rows.push({ class_id: S.cur, full_name: l, team: +fv(f, "team") }); });
      if (!rows.length) throw new Error("Không có tên mới để thêm" + (skip ? " (" + skip + " tên đã có trong lớp)" : ""));
      await api("/rest/v1/students", { method: "POST", prefer: "return=minimal", body: rows });
      await loadStudents(); toast("Đã thêm " + rows.length + " học sinh" + (skip ? ", bỏ qua " + skip + " tên đã có" : ""));
    });
    if (name === "stu-edit") return run(async function () {
      await api("/rest/v1/students?id=eq." + encodeURIComponent(id), { method: "PATCH", body: { full_name: fv(f, "name"), team: +fv(f, "team") } });
      S.edit = null; await loadStudents();
    }, "Đã lưu");
  }
  async function handle(act, d) {
    if (act === "authtab") { S.authTab = d.v; S.info = ""; return render(); }
    if (act === "authtype") { S.authType = d.v; return render(); }
    if (act === "tab") { S.tab = d.v; S.edit = null; return render(); }
    if (act === "edit") { S.edit = { t: d.t, id: d.id }; return render(); }
    if (act === "cancel") { S.edit = null; return render(); }
    if (act === "enter") return run(async function () { S.cur = d.id; S.tab = "hs"; await loadStudents(); await loadJoinRequests(); });
    if (act === "approve-join" || act === "reject-join") return run(async function () {
      await api("/rest/v1/rpc/cm_review_join_request", { method: "POST", body: { p_request_id: d.id, p_approve: act === "approve-join" } });
      await loadTeacher();
    }, act === "approve-join" ? "Đã duyệt yêu cầu tham gia lớp" : "Đã từ chối yêu cầu");
        if (act === "archive" || act === "restore") return run(async function () {
      await api("/rest/v1/students?id=eq." + encodeURIComponent(d.id), { method: "PATCH", body: { archived: act === "archive" } }); await loadStudents();
    }, act === "archive" ? "Đã lưu trữ (dữ liệu vẫn được giữ)" : "Đã khôi phục");
    if (act === "logout") { try { await raw("/auth/v1/logout", { method: "POST" }); } catch (e) { } clearSession(); S.classes = []; S.schools = []; S.students = []; S.cur = ""; localStorage.removeItem("cm_cur"); return render(); }
  }
  document.addEventListener("click", function (e) { var a = e.target.closest("[data-act]"); if (a) handle(a.getAttribute("data-act"), { v: a.getAttribute("data-v"), t: a.getAttribute("data-t"), id: a.getAttribute("data-id") }); });
  document.addEventListener("submit", function (e) { var f = e.target; if (f.getAttribute("data-form")) { e.preventDefault(); handleForm(f.getAttribute("data-form"), new FormData(f), f); } });
  document.addEventListener("change", function (e) {
    var t = e.target, k = t.getAttribute && t.getAttribute("data-change");
    if (k === "cur") run(async function () { S.cur = t.value; S.edit = null; await loadStudents(); await loadJoinRequests(); });
    if (k === "arch") { S.arch = t.checked; render(); }
  });
  document.addEventListener("input", function (e) { if (e.target.id === "q") { S.q = e.target.value; var r = document.getElementById("rows"); if (r) r.innerHTML = stuRows(); } });
  boot();
})();