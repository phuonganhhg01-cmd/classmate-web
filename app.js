/* CLASSMATE – ứng dụng Supabase, dùng schema class_members/reports hiện có */
(() => {
  "use strict";
  const C = window.CLASSMATE_CONFIG || {};
  const $ = (s, r=document) => r.querySelector(s);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const validConfig = () => /^https:\/\/.+/.test(C.SUPABASE_URL||"") && (C.SUPABASE_ANON_KEY||"").length > 15 && !String(C.SUPABASE_ANON_KEY).includes("DAN_");
  const app = $("#app");
  let db=null, user=null, profile=null, schools=[], classes=[], members=[], reports=[], requests=[], currentClass=null;
  let page="overview", authMode="login", authRole="student", period="week", aiHistory=[];
  const roles = ["Lớp trưởng","Phó học tập","Phó trật tự","Phó lao động","Tổ trưởng","Thành viên"];
  const officerCanReport = p => ["Lớp trưởng","Phó học tập","Phó trật tự","Phó lao động"].includes(p||"");
  const notify = (msg, bad=false) => { const el=document.createElement("div"); el.className="toast"+(bad?" error":""); el.textContent=msg; $("#toast").append(el); setTimeout(()=>el.remove(),4200); };
  const errText = e => {
    const m=e?.message||String(e);
    if(/Invalid login credentials/i.test(m)) return "Email hoặc mật khẩu không đúng.";
    if(/Email not confirmed/i.test(m)) return "Bạn cần xác nhận email trước khi đăng nhập.";
    if(/duplicate key|unique constraint/i.test(m)) return "Dữ liệu đã tồn tại.";
    if(/Failed to fetch/i.test(m)) return "Không kết nối được Supabase. Kiểm tra mạng và config.js.";
    return m;
  };
  const dateISO = d => { const x=new Date(d); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,"0")}-${String(x.getDate()).padStart(2,"0")}`; };
  const startOfWeek = (d=new Date()) => { const x=new Date(d); const day=(x.getDay()+6)%7; x.setDate(x.getDate()-day); return dateISO(x); };
  const periodStart = () => { const now=new Date(); if(period==="week") return startOfWeek(now); if(period==="month") return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-01`; return `${now.getFullYear()}-01-01`; };
  const roleOf = m => m?.position || "Thành viên";
  const isTeacher = () => profile?.role==="teacher";
  const myMember = () => members.find(m=>m.user_id===user?.id && !m.archived);
  const canReport = () => isTeacher() || officerCanReport(roleOf(myMember()));
  const cls = () => classes.find(c=>c.id===currentClass);
  const supa = () => db;

  function renderAuth(){
    app.innerHTML=`<main class="auth-wrap"><section class="auth-intro"><div class="brand">CLASS<span>MATE</span></div><h1>Lớp học gọn gàng,<br>tiến bộ mỗi ngày.</h1><p>Nền tảng quản lý lớp học, theo dõi nề nếp, ghi nhận điểm cộng và hỗ trợ học sinh tiến bộ.</p><div class="notice">Giáo viên tạo lớp và chia sẻ mã tham gia. Học sinh dùng mã đó để gửi yêu cầu vào lớp; giáo viên là người duyệt.</div></section><section class="auth-card"><div class="tabs"><button data-auth="login" class="${authMode==="login"?"active":""}">Đăng nhập</button><button data-auth="signup" class="${authMode==="signup"?"active":""}">Đăng ký</button></div><h2>${authMode==="login"?"Chào mừng trở lại":"Tạo tài khoản CLASSMATE"}</h2><form id="authForm" class="form-grid">
      ${authMode==="signup"?`<div class="field"><label>Họ và tên</label><input name="full_name" required maxlength="100" placeholder="Nhập họ và tên"></div><div class="field"><label>Loại tài khoản</label><select name="role"><option value="student" ${authRole==="student"?"selected":""}>Học sinh</option><option value="teacher" ${authRole==="teacher"?"selected":""}>Giáo viên</option></select></div>`:""}
      <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="email" placeholder="example@email.com"></div>
      <div class="field"><label>Mật khẩu</label><input name="password" type="password" required minlength="6" autocomplete="${authMode==="signup"?"new-password":"current-password"}" placeholder="Ít nhất 6 ký tự"></div>
      <button class="primary" type="submit">${authMode==="login"?"Đăng nhập":"Tạo tài khoản"}</button></form><p class="footer-note">Không chia sẻ mật khẩu hoặc khóa bí mật Supabase cho bất kỳ ai.</p></section></main>`;
    $$("[data-auth]").forEach(b=>b.onclick=()=>{authMode=b.dataset.auth;renderAuth();});
    $("#authForm").onsubmit=authSubmit;
  }
  const $$ = (s,r=document)=>Array.from(r.querySelectorAll(s));
  async function authSubmit(e){
    e.preventDefault(); const f=new FormData(e.currentTarget), email=String(f.get("email")).trim(), password=String(f.get("password"));
    try{
      if(authMode==="signup"){
        const full_name=String(f.get("full_name")).trim(), role=String(f.get("role"));
        const {data,error}=await supa().auth.signUp({email,password,options:{data:{full_name,account_type:role}}});
        if(error) throw error;
        if(!data.session){notify("Đã tạo tài khoản. Hãy xác nhận email rồi đăng nhập.");authMode="login";renderAuth();return;}
        user=data.user; await loadAll(); render();
      }else{
        const {data,error}=await supa().auth.signInWithPassword({email,password}); if(error)throw error; user=data.user; await loadAll(); render();
      }
    }catch(e){notify(errText(e),true);}
  }
  async function loadAll(){
    if(!user) return;
    const {data:p,error:pe}=await supa().from("profiles").select("*").eq("id",user.id).maybeSingle();
    if(pe) throw pe; profile=p;
    if(!profile) throw new Error("Chưa tìm thấy hồ sơ tài khoản. Kiểm tra trigger tạo profiles trong Supabase.");
    if(isTeacher()){
      const {data:s,error:se}=await supa().from("schools").select("*").order("name"); if(se)throw se; schools=s||[];
      const {data:c,error:ce}=await supa().from("classes").select("*,schools(name)").order("created_at",{ascending:false}); if(ce)throw ce; classes=c||[];
      if(!currentClass || !classes.some(x=>x.id===currentClass)) currentClass=classes[0]?.id||null;
    }else{
      const {data:m,error:me}=await supa().from("class_members").select("*,classes(id,name,school_year,join_code,schools(name))").eq("user_id",user.id).eq("archived",false);
      if(me)throw me; members=m||[]; currentClass=members[0]?.class_id||null;
      classes=members.map(m=>m.classes).filter(Boolean);
      if(currentClass && officerCanReport(members[0]?.position)){
        const {data:all,error:ae}=await supa().from("class_members").select("*").eq("class_id",currentClass).order("team").order("student_name");
        if(ae)throw ae; members=all||[];
      }
    }
    await loadClassData();
  }
  async function loadClassData(){
    if(!currentClass){members=[];reports=[];requests=[];return;}
    if(isTeacher()){
      const {data:m,error:me}=await supa().from("class_members").select("*").eq("class_id",currentClass).order("team").order("student_name"); if(me)throw me; members=m||[];
    }
    const {data:r,error:re}=await supa().from("reports").select("*").eq("class_id",currentClass).order("occurred_on",{ascending:false}).limit(500); if(re)throw re; reports=r||[];
    if(isTeacher()){
      const {data:q,error:qe}=await supa().from("cm_class_join_requests").select("*").eq("class_id",currentClass).eq("status","pending").order("created_at"); if(qe && qe.code!=="42P01") throw qe; requests=q||[];
    }else{
      const {data:m,error:me}=await supa().from("class_members").select("*").eq("user_id",user.id).eq("class_id",currentClass).eq("archived",false).maybeSingle(); if(me)throw me; if(m && !members.some(x=>x.id===m.id))members.push(m);
    }
  }
  function shell(content){
    const current=cls();
    app.innerHTML=`<div class="shell"><header class="topbar"><div class="brand">CLASS<span>MATE</span></div><div class="top-right"><span>${esc(profile?.full_name||"")}</span><button id="logout">Đăng xuất</button></div></header><main class="container">${current?`<div class="hero"><div class="between"><div><h1>${esc(current.name||"Lớp học")}</h1><p>${esc(current.schools?.name||"")} · ${esc(current.school_year||"")}</p></div>${isTeacher()?`<div><div class="small">MÃ THAM GIA LỚP</div><div class="code">${esc(current.join_code||"Chưa có mã")}</div></div>`:""}</div></div>`:`<div class="hero"><h1>Xin chào ${esc(profile?.full_name||"")}</h1><p>${isTeacher()?"Tạo trường và lớp để bắt đầu quản lý.":"Bạn chưa tham gia lớp nào."}</p></div>`}<nav class="nav">${navItems().map(([id,label])=>`<button data-page="${id}" class="${page===id?"active":""}">${label}</button>`).join("")}</nav>${content}</main></div>`;
    $("#logout").onclick=logout; $$("[data-page]").forEach(b=>b.onclick=async()=>{page=b.dataset.page;await reload();render();});
  }
  function navItems(){
    if(isTeacher()) return [["overview","Tổng quan"],["school","Trường & lớp"],["students","Học sinh"],["requests","Duyệt tham gia"],["reports","Báo cáo"],["scores","Bảng điểm"],["officers","Ban cán sự"],["assistant","Trợ lý"]];
    return [["overview","Tổng quan"],["join","Tham gia lớp"],["myreports","Báo cáo của tôi"],...(canReport()?[["submit","Gửi báo cáo"]]:[]),["scores","Kết quả lớp"],["assistant","Trợ lý"]];
  }
  async function reload(){await loadClassData();}
  function classPicker(){return isTeacher()&&classes.length?`<div class="field"><label>Chọn lớp đang quản lý</label><select id="classPicker">${classes.map(c=>`<option value="${c.id}" ${c.id===currentClass?"selected":""}>${esc(c.name)} – ${esc(c.schools?.name||"")}</option>`).join("")}</select></div>`:"";}
  function render(){
    if(!user||!profile){renderAuth();return;}
    let body="";
    if(page==="overview") body=overview();
    else if(page==="school") body=schoolPage();
    else if(page==="students") body=studentsPage();
    else if(page==="requests") body=requestsPage();
    else if(page==="reports") body=reportsPage();
    else if(page==="join") body=joinPage();
    else if(page==="myreports") body=myReportsPage();
    else if(page==="submit") body=submitPage();
    else if(page==="scores") body=scoresPage();
    else if(page==="officers") body=officersPage();
    else if(page==="assistant") body=assistantPage();
    shell(classPicker()+body);
    const cp=$("#classPicker"); if(cp)cp.onchange=async()=>{currentClass=cp.value;await reload();render();};
    bindForms();
  }
  function overview(){
    if(!currentClass) return isTeacher()?schoolPage():joinPage();
    const approved=reports.filter(r=>r.status==="approved"), pending=reports.filter(r=>r.status==="pending");
    const active=members.filter(m=>!m.archived);
    return `<div class="grid"><div class="stat"><div class="muted">Sĩ số</div><div class="num">${active.length}</div></div><div class="stat"><div class="muted">Báo cáo chờ duyệt</div><div class="num">${pending.length}</div></div><div class="stat"><div class="muted">Báo cáo đã duyệt</div><div class="num">${approved.length}</div></div></div><section class="card"><div class="between"><h2>Hoạt động gần đây</h2><span class="muted small">${isTeacher()?"Tổng quan lớp học":"Thông tin tài khoản học sinh"}</span></div>${reports.slice(0,6).map(reportCard).join("")||`<div class="empty">Chưa có báo cáo nào.</div>`}</section>`;
  }
  function schoolPage(){
    return `<section class="card"><h2>Tạo trường</h2><form id="schoolForm" class="form-grid"><div class="two"><div class="field"><label>Tên trường</label><input name="name" required></div><div class="field"><label>Địa chỉ (không bắt buộc)</label><input name="address"></div></div><button class="primary">Tạo trường</button></form></section><section class="card"><h2>Tạo lớp</h2><form id="classForm" class="form-grid"><div class="two"><div class="field"><label>Trường</label><select name="school_id" required>${schools.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></div><div class="field"><label>Tên lớp</label><input name="name" required placeholder="Ví dụ: 9A5"></div></div><div class="field"><label>Năm học</label><input name="school_year" required placeholder="2026–2027"></div><button class="primary" ${schools.length?"":"disabled"}>Tạo lớp và sinh mã tham gia</button></form>${!schools.length?`<p class="notice">Bạn cần tạo trường trước.</p>`:""}</section><section class="card"><h2>Danh sách lớp</h2>${classes.map(c=>`<div class="report-card"><div class="between"><div><b>${esc(c.name)}</b><div class="muted small">${esc(c.schools?.name||"")} · ${esc(c.school_year)}</div></div><div class="row"><span class="code">${esc(c.join_code)}</span><button data-copy="${esc(c.join_code)}">Sao chép mã</button><button data-select-class="${c.id}">Mở lớp</button></div></div></div>`).join("")||`<div class="empty">Chưa có lớp.</div>`}</section>`;
  }
  function studentsPage(){
    if(!currentClass)return `<div class="card empty">Hãy tạo hoặc chọn lớp trước.</div>`;
    return `<section class="card"><h2>Thêm học sinh</h2><form id="memberForm" class="form-grid"><div class="two"><div class="field"><label>Họ tên</label><input name="student_name" required></div><div class="field"><label>Tổ</label><select name="team"><option value="1">Tổ 1</option><option value="2">Tổ 2</option></select></div></div><button class="primary">Thêm học sinh</button></form><hr><h2>Thêm nhanh nhiều học sinh</h2><form id="bulkForm" class="form-grid"><textarea name="names" placeholder="Mỗi dòng một họ tên"></textarea><div class="field"><label>Tổ mặc định</label><select name="team"><option value="1">Tổ 1</option><option value="2">Tổ 2</option></select></div><button>Thêm danh sách</button></form></section><section class="card"><h2>Danh sách học sinh (${members.filter(m=>!m.archived).length})</h2><div class="table-wrap"><table><thead><tr><th>Họ tên</th><th>Tổ</th><th>Chức vụ</th><th>Tài khoản</th><th></th></tr></thead><tbody>${members.map(m=>`<tr><td>${esc(m.student_name)}</td><td>${m.team}</td><td><select data-position="${m.id}">${roles.map(p=>`<option ${roleOf(m)===p?"selected":""}>${p}</option>`).join("")}</select></td><td>${m.user_id?"Đã liên kết":"Chưa liên kết"}</td><td><button class="danger" data-archive="${m.id}">${m.archived?"Khôi phục":"Lưu trữ"}</button></td></tr>`).join("")}</tbody></table></div></section>`;
  }
  function requestsPage(){
    return `<section class="card"><h2>Yêu cầu tham gia đang chờ (${requests.length})</h2>${requests.map(q=>`<div class="report-card"><div class="between"><div><b>${esc(members.find(m=>m.id===q.class_member_id)?.student_name||"Học sinh")}</b><div class="muted small">Gửi lúc ${new Date(q.created_at).toLocaleString("vi-VN")}</div></div><div class="actions"><button class="primary" data-review-join="${q.id}" data-approve="true">Duyệt</button><button class="danger" data-review-join="${q.id}" data-approve="false">Từ chối</button></div></div></div>`).join("")||`<div class="empty">Không có yêu cầu mới.</div>`}</section>`;
  }
  function reportsPage(){
    const list=reports.filter(r=>r.status==="pending");
    return `<section class="card"><h2>Báo cáo chờ giáo viên duyệt (${list.length})</h2>${list.map(reportCard).join("")||`<div class="empty">Không có báo cáo chờ duyệt.</div>`}</section><section class="card"><h2>Lịch sử báo cáo</h2>${reports.filter(r=>r.status!=="pending").map(reportCard).join("")||`<div class="empty">Chưa có báo cáo đã xử lý.</div>`}</section>`;
  }
  function reportCard(r){
    const name=r.class_members?.student_name||members.find(m=>m.id===r.student_id)?.student_name||"Học sinh";
    const state=r.status==="approved"?'<span class="pill good">Đã duyệt</span>':r.status==="rejected"?'<span class="pill bad">Từ chối</span>':'<span class="pill wait">Chờ duyệt</span>';
    return `<article class="report-card"><div class="between"><b>${esc(name)}</b>${state}</div><p>${esc(r.category)} · ${r.score_group==="A"?"Học tập & thái độ":"Vệ sinh"}</p><p>${esc(r.description)}</p><div class="between"><span class="muted small">${esc(r.occurred_on)} · ${Number(r.proposed_points)>0?"+":""}${r.proposed_points} điểm đề xuất</span>${isTeacher()&&r.status==="pending"?`<div class="actions"><button class="primary" data-review-report="${r.id}" data-status="approved">Duyệt</button><button class="danger" data-review-report="${r.id}" data-status="rejected">Từ chối</button></div>`:""}</div></article>`;
  }
  function joinPage(){
    const own=members.find(m=>m.user_id===user.id&&!m.archived);
    return `<section class="card"><h2>Tham gia lớp học</h2>${own?`<div class="notice success">Bạn đã được liên kết với lớp ${esc(classes[0]?.name||"")}. Mã lớp do GVCN cung cấp chỉ cần nhập một lần.</div>`:`<p class="muted">Nhập mã tham gia do giáo viên chủ nhiệm cung cấp và họ tên đúng như trong danh sách lớp.</p><form id="joinForm" class="form-grid"><div class="field"><label>Mã tham gia lớp</label><input name="join_code" required maxlength="10" placeholder="Ví dụ: A8K3Q2" style="text-transform:uppercase"></div><div class="field"><label>Họ và tên trong danh sách lớp</label><input name="student_name" required></div><button class="primary">Gửi yêu cầu tham gia</button></form>`}</section><section class="card"><h2>Trạng thái yêu cầu</h2><p class="muted">Sau khi gửi, giáo viên sẽ kiểm tra và duyệt. Không cần mã xác nhận thứ hai.</p></section>`;
  }
  function myReportsPage(){return `<section class="card"><h2>Báo cáo liên quan đến bạn</h2>${reports.filter(r=>r.student_user_id===user.id||r.student_id===myMember()?.id).map(reportCard).join("")||`<div class="empty">Chưa có báo cáo.</div>`}</section>`;}
  function submitPage(){
    return `<section class="card"><h2>Gửi báo cáo tình hình lớp</h2><p class="muted">Báo cáo sẽ ở trạng thái chờ duyệt. Điểm chỉ được tính sau khi giáo viên phê duyệt.</p><form id="reportForm" class="form-grid"><div class="field"><label>Học sinh</label><select name="student_id" required>${members.filter(m=>!m.archived).map(m=>`<option value="${m.id}">${esc(m.student_name)}</option>`).join("")}</select></div><div class="two"><div class="field"><label>Nhóm điểm</label><select name="score_group"><option value="A">Học tập & thái độ (60 điểm)</option><option value="B">Vệ sinh (40 điểm)</option></select></div><div class="field"><label>Loại</label><select name="category"><option>Học tập</option><option>Thái độ</option><option>Vệ sinh</option><option>Thành tích</option><option>Khác</option></select></div></div><div class="field"><label>Nội dung</label><textarea name="description" required minlength="2" maxlength="1000"></textarea></div><div class="two"><div class="field"><label>Điểm đề xuất (+/-)</label><input name="proposed_points" type="number" min="-20" max="20" value="-1" required></div><div class="field"><label>Ngày xảy ra</label><input name="occurred_on" type="date" value="${dateISO(new Date())}" required></div></div><button class="primary">Gửi giáo viên duyệt</button></form></section>`;
  }
  function scoresPage(){
    const start=periodStart(), list=members.filter(m=>!m.archived).map(m=>{
      const rr=reports.filter(r=>r.student_id===m.id&&r.status==="approved"&&r.occurred_on>=start);
      const a=rr.filter(r=>r.score_group==="A").reduce((s,r)=>s+Number(r.proposed_points||0),0);
      const b=rr.filter(r=>r.score_group==="B").reduce((s,r)=>s+Number(r.proposed_points||0),0);
      const A=Math.max(0,Math.min(60,60+a)), B=Math.max(0,Math.min(40,40+b));
      return {m,A,B,total:A+B};
    }).sort((x,y)=>y.total-x.total);
    return `<section class="card"><div class="between"><h2>Bảng điểm & xếp hạng</h2><select id="period"><option value="week" ${period==="week"?"selected":""}>Tuần hiện tại</option><option value="month" ${period==="month"?"selected":""}>Tháng hiện tại</option><option value="year" ${period==="year"?"selected":""}>Năm hiện tại</option></select></div><p class="muted small">Điểm nền 100 = 60 điểm học tập & thái độ + 40 điểm vệ sinh. Các báo cáo đã duyệt được cộng/trừ theo nhóm, điểm nhóm không vượt mức tối đa.</p><div class="table-wrap"><table><thead><tr><th>Hạng</th><th>Họ tên</th><th>Học tập & thái độ /60</th><th>Vệ sinh /40</th><th>Tổng /100</th><th>Xếp loại</th></tr></thead><tbody>${list.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x.m.student_name)}</td><td>${x.A.toFixed(1)}</td><td>${x.B.toFixed(1)}</td><td><b>${x.total.toFixed(1)}</b></td><td>${x.total>=95?"A+":x.total>=90?"A":x.total>=80?"B+":x.total>=70?"B":x.total>=60?"C":"D"}</td></tr>`).join("")}</tbody></table></div></section>`;
  }
  function officersPage(){
    return `<section class="card"><h2>Phân công ban cán sự</h2><p class="muted">Chọn chức vụ cho từng học sinh. Chỉ bốn chức vụ đầu được gửi báo cáo; các quyền xem thống kê được giới hạn theo chính sách cơ sở dữ liệu.</p><div class="table-wrap"><table><thead><tr><th>Học sinh</th><th>Chức vụ</th><th>Quyền gửi báo cáo</th></tr></thead><tbody>${members.filter(m=>!m.archived).map(m=>`<tr><td>${esc(m.student_name)}</td><td><select data-position="${m.id}">${roles.map(p=>`<option ${roleOf(m)===p?"selected":""}>${p}</option>`).join("")}</select></td><td>${officerCanReport(roleOf(m))?"Có":"Không"}</td></tr>`).join("")}</tbody></table></div></section>`;
  }
  function assistantPage(){
    return `<section class="card"><h2>CLASSMATE – Trợ lý học tập và rèn luyện</h2><div class="notice">Bản này có trợ lý gợi ý dựa trên dữ liệu đang tải và bộ quy tắc có sẵn. Đây chưa phải mô hình AI tạo sinh; muốn kết nối AI thật cần máy chủ trung gian, không đặt API key bí mật trong app.js.</div><div class="chat" id="chat">${aiHistory.map(x=>`<div class="bubble ${x.me?"me":""}">${esc(x.text)}</div>`).join("")||`<div class="muted">Bạn có thể hỏi về điểm số, báo cáo hoặc cách cải thiện nề nếp.</div>`}</div><form id="aiForm" class="row"><input name="question" placeholder="Nhập câu hỏi..." required><button class="primary">Gửi</button></form></section>`;
  }
  function bindForms(){
    const sf=$("#schoolForm"); if(sf)sf.onsubmit=async e=>{e.preventDefault();const f=new FormData(sf);try{const {error}=await supa().from("schools").insert({name:f.get("name"),address:f.get("address"),owner_id:user.id});if(error)throw error;await loadAll();page="school";render();notify("Đã tạo trường.");}catch(x){notify(errText(x),true);}};
    const cf=$("#classForm"); if(cf)cf.onsubmit=async e=>{e.preventDefault();const f=new FormData(cf);try{const {data,error}=await supa().from("classes").insert({school_id:f.get("school_id"),name:f.get("name"),school_year:f.get("school_year"),created_by:user.id,join_code:makeCode()}).select().single();if(error)throw error;currentClass=data.id;await loadAll();page="students";render();notify("Đã tạo lớp và mã tham gia.");}catch(x){notify(errText(x),true);}};
    const mf=$("#memberForm"); if(mf)mf.onsubmit=async e=>{e.preventDefault();const f=new FormData(mf);try{const {error}=await supa().from("class_members").insert({class_id:currentClass,student_name:f.get("student_name").trim(),team:Number(f.get("team"))});if(error)throw error;await reload();render();notify("Đã thêm học sinh.");}catch(x){notify(errText(x),true);}};
    const bf=$("#bulkForm"); if(bf)bf.onsubmit=async e=>{e.preventDefault();const f=new FormData(bf), names=String(f.get("names")).split(/\r?\n/).map(x=>x.trim().replace(/\s+/g," ")).filter(Boolean);if(!names.length)return;try{const rows=names.map(student_name=>({class_id:currentClass,student_name,team:Number(f.get("team"))}));const {error}=await supa().from("class_members").insert(rows);if(error)throw error;await reload();render();notify("Đã thêm "+rows.length+" học sinh.");}catch(x){notify(errText(x),true);}};
    const jf=$("#joinForm"); if(jf)jf.onsubmit=async e=>{e.preventDefault();const f=new FormData(jf);try{const {error}=await supa().rpc("cm_submit_member_join_request",{p_join_code:String(f.get("join_code")).trim().toUpperCase(),p_student_name:String(f.get("student_name")).trim()});if(error)throw error;notify("Đã gửi yêu cầu. Chờ GVCN duyệt nhé.");jf.reset();}catch(x){notify(errText(x),true);}};
    const rf=$("#reportForm"); if(rf)rf.onsubmit=async e=>{e.preventDefault();const f=new FormData(rf);try{const {error}=await supa().from("reports").insert({class_id:currentClass,student_id:f.get("student_id"),student_user_id:members.find(m=>m.id===f.get("student_id"))?.user_id||null,reporter_id:user.id,score_group:f.get("score_group"),category:f.get("category"),description:f.get("description"),proposed_points:Number(f.get("proposed_points")),status:"pending",occurred_on:f.get("occurred_on")});if(error)throw error;await reload();render();notify("Đã gửi báo cáo cho giáo viên.");}catch(x){notify(errText(x),true);}};
    const af=$("#aiForm"); if(af)af.onsubmit=e=>{e.preventDefault();const q=String(new FormData(af).get("question")).trim();if(!q)return;aiHistory.push({me:true,text:q},{me:false,text:assistantAnswer(q)});render();};
    const p=$("#period"); if(p)p.onchange=()=>{period=p.value;render();};
    $$("[data-copy]").forEach(b=>b.onclick=async()=>{await navigator.clipboard.writeText(b.dataset.copy);notify("Đã sao chép mã lớp.");});
    $$("[data-select-class]").forEach(b=>b.onclick=async()=>{currentClass=b.dataset.selectClass;await loadClassData();page="overview";render();});
    $$("[data-review-join]").forEach(b=>b.onclick=()=>reviewJoin(b.dataset.reviewJoin,b.dataset.approve==="true"));
    $$("[data-review-report]").forEach(b=>b.onclick=()=>reviewReport(b.dataset.reviewReport,b.dataset.status));
    $$("[data-position]").forEach(s=>s.onchange=()=>updatePosition(s.dataset.position,s.value));
    $$("[data-archive]").forEach(b=>b.onclick=()=>archiveMember(b.dataset.archive));
  }
  function makeCode(){const chars="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";let out="";for(let i=0;i<7;i++)out+=chars[Math.floor(Math.random()*chars.length)];return out;}
  async function reviewJoin(id,approve){try{const {error}=await supa().rpc("cm_review_member_join_request",{p_request_id:id,p_approve:approve});if(error)throw error;await loadAll();page="requests";render();notify(approve?"Đã duyệt học sinh.":"Đã từ chối yêu cầu.");}catch(e){notify(errText(e),true);}}
  async function reviewReport(id,status){try{const {error}=await supa().from("reports").update({status,reviewed_by:user.id,reviewed_at:new Date().toISOString()}).eq("id",id);if(error)throw error;await reload();render();notify(status==="approved"?"Đã duyệt báo cáo.":"Đã từ chối báo cáo.");}catch(e){notify(errText(e),true);}}
  async function updatePosition(id,position){try{const {error}=await supa().from("class_members").update({position}).eq("id",id);if(error)throw error;await reload();render();notify("Đã cập nhật chức vụ.");}catch(e){notify(errText(e),true);}}
  async function archiveMember(id){const m=members.find(x=>x.id===id);if(!m)return;try{const {error}=await supa().from("class_members").update({archived:!m.archived}).eq("id",id);if(error)throw error;await reload();render();notify(m.archived?"Đã khôi phục học sinh.":"Đã lưu trữ học sinh.");}catch(e){notify(errText(e),true);}}
  function assistantAnswer(q){const s=q.toLowerCase();const mine=myMember();if(/điểm|xếp hạng|học lực/.test(s)){const rr=reports.filter(r=>r.student_id===mine?.id&&r.status==="approved");return `Mình tìm thấy ${rr.length} báo cáo đã được giáo viên duyệt liên quan đến bạn. Hãy xem mục Bảng điểm để theo dõi điểm theo từng nhóm. Điểm số là công cụ hỗ trợ tiến bộ, không phải đánh giá con người bạn.`;}if(/vệ sinh|trực nhật/.test(s))return "Bạn có thể chia công việc trực nhật thành nhiệm vụ nhỏ, phân công rõ người – việc – thời gian và kiểm tra lại trước khi kết thúc buổi học.";if(/học tập|học bài/.test(s))return "Hãy chọn một mục tiêu nhỏ cho tuần này, chia nội dung thành các phần 20–25 phút và hỏi giáo viên/bạn học khi gặp phần chưa hiểu.";return "Bạn hãy mô tả tình huống cụ thể hơn. CLASSMATE khuyến khích trao đổi bình tĩnh, ghi nhận sự việc khách quan và để giáo viên xem xét trước khi tính điểm.";}
  async function logout(){await supa().auth.signOut();user=null;profile=null;schools=[];classes=[];members=[];reports=[];requests=[];currentClass=null;renderAuth();}
  async function start(){
    if(!validConfig()){app.innerHTML=`<main class="container"><section class="card"><h1>CLASSMATE chưa được cấu hình</h1><p>Mở <b>config.js</b>, điền Supabase URL và Publishable key của dự án. Không dùng service_role hoặc sb_secret key.</p></section></main>`;return;}
    if(!window.supabase?.createClient){app.innerHTML=`<div class="container card">Không tải được thư viện Supabase. Hãy kiểm tra kết nối mạng.</div>`;return;}
    db=window.supabase.createClient(C.SUPABASE_URL,C.SUPABASE_ANON_KEY);
    const {data}=await db.auth.getSession();user=data.session?.user||null;
    if(user){try{await loadAll();render();}catch(e){notify(errText(e),true);renderAuth();}}else renderAuth();
    db.auth.onAuthStateChange(async(_event,session)=>{if(session?.user&&!user){user=session.user;try{await loadAll();render();}catch(e){notify(errText(e),true);}}});
  }
  start();
})();
