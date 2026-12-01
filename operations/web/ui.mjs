import {vietqr} from "/vietqr.mjs";
import {money,periodName,byDay,methodName,channelName,kindLabel,cashReceived,shiftSummary,reports,csv} from "/reports.mjs";

const screen=document.querySelector("#app"),sheet=document.querySelector("#sheet"),session=document.querySelector("#session");
const roleName={admin:"Quản trị công ty",dispatch:"Điều phối",office:"Kế toán",crew:"Tổ thu gom",resident:"Hộ dân"};
const sections={
  admin:[["start","Thiết lập"],["houses","Hồ sơ hộ"],["crew","Tài khoản"],["route","Khu vực & ca"],["fees","Kỳ phí"],["bank","Đối soát"],["cash","Bàn giao"],["reports","Báo cáo"],["audit","Nhật ký"]],
  dispatch:[["route","Tuyến & ca"],["progress","Tiến độ"]],
  office:[["bank","Đối soát"],["fees","Kỳ phí"],["cash","Bàn giao"],["reports","Báo cáo"],["audit","Nhật ký"]],
  crew:[["today","Ca được giao"],["fees","Thu phí theo kỳ"],["cash","Tiền mặt của tôi"]],
  resident:[["home","Tổng quan"],["residentSchedule","Lịch thu gom"],["history","Lịch sử & phiếu thu"]],
};
let state,tab,viewFilter={},reportQuery={},reportDrill="",submitInFlight=false,refreshStamp;
const pendingInvite=location.hash.startsWith("#moi=")?location.hash.slice(5):"";
const dt=new Intl.DateTimeFormat("vi-VN",{dateStyle:"short",timeStyle:"short",timeZone:"Asia/Ho_Chi_Minh"});
const clock=v=>v?dt.format(new Date(v)):"—";
const clean=x=>String(x??"");
const e=x=>clean(x).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
const formattedDate=v=>v?v.split("-").reverse().join("/"):"—";
const inp=(name,title,type="text",value="",extra="required")=>'<label>'+title+'<input name="'+name+'" type="'+type+'" value="'+e(value)+'" '+extra+'></label>';
const note=text=>'<p class="note">'+text+'</p>';
const area=(name,title)=>'<label>'+title+'<textarea name="'+name+'" rows="3" maxlength="240" required></textarea></label>';
const opts=(choices,value)=>choices.map(([id,name])=>'<option value="'+e(id)+'" '+(id===value?"selected":"")+'>'+e(name)+'</option>').join("");
const sel=(name,title,choices,value="",extra="required")=>'<label>'+title+'<select name="'+name+'" '+extra+'>'+opts(choices,value)+'</select></label>';
const pick=(choices,title)=>[["",title],...choices];
const btn=(label,op,id="",style="")=>'<button type="button" class="btn '+style+'" data-op="'+op+'" data-id="'+e(id)+'">'+label+'</button>';
const actions=(...html)=>'<div class="actions">'+html.join("")+'</div>';
const pair=(...html)=>'<div class="pair">'+html.join("")+'</div>';
const pill=(name,tone="")=>'<span class="pill '+tone+'">'+name+'</span>';
const badge=id=>pill(kindLabel[id]||e(id),["overdue","missed","void","unmatched","excess"].includes(id)?"problem":id==="confirming"?"info":["open","pending","partial"].includes(id)?"warn":"");
const row=(title,desc="",end="")=>'<div class="row"><div><h3>'+title+'</h3>'+(desc?'<p class="sub">'+desc+'</p>':"")+'</div>'+end+'</div>';
const details=pairs=>'<dl class="detail">'+pairs.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join("")+'</dl>';
const header=(title,sub="")=>'<div class="intro"><h1>'+title+'</h1>'+(sub?'<p class="sub">'+sub+'</p>':"")+'</div>';
const card=(title,html,right="")=>'<section class="card"><div class="card-head"><h2>'+title+'</h2>'+right+'</div>'+html+'</section>';
const tiles=cards=>'<div class="tiles">'+cards.map(([label,value,id])=>id?'<button class="tile" data-op="drill" data-id="'+id+'">'+e(label)+'<strong>'+e(value)+'</strong></button>':'<div class="tile"><small>'+e(label)+'</small><strong>'+e(value)+'</strong></div>').join("")+'</div>';
const empty=(text="Chưa có dữ liệu phù hợp.")=>'<p class="empty">'+text+'</p>';
const find=(kind,id)=>state?.[kind]?.find(x=>x.id===id);
const routeName=id=>find("routes",id)?.name||id||"—";
const houseName=id=>find("households",id)?.name||id;
const companyRoutes=()=>state.routes.map(r=>[r.id,r.name+" · "+r.id]);
const companyAreas=()=>state.areas.map(r=>[r.id,r.name]);
const crewChoices=()=>state.members?.filter(u=>u.active&&u.role==="crew").map(u=>[u.id,u.name])??[];
const month=()=>byDay(state?.now??new Date().toISOString()).slice(0,7);
const oldest=(a,b)=>a.day.localeCompare(b.day)||a.start.localeCompare(b.start);
const billPays=b=>state.payments.filter(p=>p.billId===b.id&&!p.voidAt);
const balance=b=>b.remaining??b.amount-billPays(b).reduce((total,p)=>total+p.amount,0);
const claimOf=b=>state.claims?.find(c=>c.billId===b.id&&c.state==="pending");
const billState=b=>b.state??(balance(b)===0?billPays(b).every(p=>p.channel==="self")?"self":"paid":claimOf(b)?"confirming":b.due<byDay(state.now)?"overdue":"open");
const access=(...allowed)=>allowed.includes(state.me.role);
let toastTimer;
function inform(message){document.querySelector("#notice").textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>document.querySelector("#notice").textContent="",4300);}
function dialog(title,body){sheet.innerHTML='<div class="card-head"><h2 id="dialog-title">'+title+'</h2>'+btn("×","close","","secondary close")+'</div>'+body;if(!sheet.open)sheet.showModal();}
function form(name,fields,label,id=""){
  return '<form class="controls" data-form="'+name+'" data-id="'+e(id)+'">'+fields+'<p class="form-error" role="alert"></p><button class="btn" type="submit">'+label+'</button></form>';
}
async function api(path="/api/state",body){
  const options=body===undefined?{}:{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)};
  const response=await fetch(path,options);
  const value=await response.json().catch(()=>({error:"Máy chủ chưa phản hồi."}));
  if(!response.ok)throw Object.assign(Error(value.error||"Thao tác chưa thực hiện được."),{status:response.status});
  return value;
}
async function refresh(quiet=false){
  const data=await api(),stamp=JSON.stringify({...data,now:null});
  state=data;
  if(!tab||!sections[state.me.role].some(([id])=>id===tab))tab=sections[state.me.role][0][0];
  if(stamp!==refreshStamp||!quiet){refreshStamp=stamp;render();}
}
function formValue(f){return Object.fromEntries(new FormData(f));}
function go(id){tab=id;viewFilter={};reportDrill="";render();window.scrollTo(0,0);}
function draw(canvas,payload){
  const grid=globalThis.qrGrid(payload),ctx=canvas.getContext("2d"),size=6,quiet=4,w=(grid.length+quiet*2)*size;
  canvas.width=canvas.height=w;ctx.fillStyle="#fff";ctx.fillRect(0,0,w,w);ctx.fillStyle="#10251b";
  grid.forEach((line,y)=>line.forEach((dark,x)=>{if(dark)ctx.fillRect((quiet+x)*size,(quiet+y)*size,size,size);}));
}
function hero(title,sub){return '<section class="hero"><div><h1>'+title+'</h1><p>'+sub+'</p></div><div class="cover" role="img" aria-label="Đường phố xanh sạch"></div></section>';}
function auth(mode=pendingInvite?"accept":"login"){
  state=null;tab=null;refreshStamp=null;
  session.innerHTML="";document.querySelector("#workspace").textContent="Điều hành dịch vụ thu gom";
  const password=inp("password","Mật khẩu","password","","required minlength='12' maxlength='128' autocomplete='"+(mode==="login"?"current-password":"new-password")+"'");
  const account=inp("email","Email","email","","required autocomplete='username'");
  const slug=inp("slug","Mã công ty","text","","required pattern='[a-z0-9][a-z0-9-]{2,39}' placeholder='vi-du-nang-moi'");
  const fields=mode==="accept"?inp("token","Mã mời","text",pendingInvite,"required readonly")+password:
    mode==="register"?inp("company","Tên công ty")+inp("name","Tên người quản trị")+slug+account+password+
      inp("setupCode","Mã thiết lập nếu được cấp","password","","autocomplete='off'"):slug+account+password;
  const title=mode==="accept"?"Kích hoạt tài khoản":mode==="register"?"Thiết lập công ty mới":"Đăng nhập";
  screen.innerHTML='<div class="auth">'+hero("Khu phố sạch.<br>Thu gom đúng lịch.","Lên ca, thu phí và đối soát theo từng hộ trong cùng một hệ thống.")+
    card(title,form(mode,fields,title)+actions(mode!=="login"?btn("Về đăng nhập","auth","login","secondary"):btn("Thiết lập công ty mới","auth","register","secondary")))+"</div>";
}
function starting(){
  const steps=[
    [Boolean(state.config.length),"Tài khoản nhận tiền","Cấu hình ngân hàng và xem trước VietQR.","config",""],
    [Boolean(state.routes.length),"Khu vực và tuyến","Tạo khu vực, lịch tuyến và ca thu gom.","tab","route"],
    [Boolean(state.households.length),"Danh sách hộ","Nhập từng hộ hoặc nhập CSV, gán tuyến và phí riêng.","tab","houses"],
    [Boolean(state.members.some(m=>m.role==="crew"&&m.active)),"Đội vận hành","Mời điều phối, kế toán, nhân viên và hộ dân.","tab","crew"],
    [Boolean(state.shifts.length),"Ca được giao","Chọn tuyến, ngày và người phụ trách.","tab","route"],
    [Boolean(state.cycles.length),"Kỳ phí đầu tiên","Lập phiếu phí và hạn nộp cho các hộ đã nhập.","tab","fees"],
  ];
  const done=steps.filter(x=>x[0]).length;
  return header("Thiết lập "+e(state.company.name),"Hoàn thành những mục bên dưới để đưa tuyến đầu tiên vào vận hành.")+
    '<div class="section">'+card("Các bước thiết lập · "+done+"/"+steps.length,
      steps.map(([yes,title,desc,op,id])=>row(e(title),e(desc),pair(pill(yes?"Đã thiết lập":"Cần thiết lập",yes?"":"warn"),btn(yes?"Xem hoặc cập nhật":"Thiết lập",op,id,"secondary")))).join(""))+
    (state.config.length?card("VietQR nhận phí",details([["Ngân hàng",e(state.config[0].bank)],["Chủ tài khoản",e(state.config[0].holder)],
      ["Số tài khoản",e(state.config[0].account)],["Cập nhật",clock(state.config[0].updatedAt)]]),pair(btn("Xem trước QR","qr-preview","","secondary"),btn("Sửa cấu hình","config","","secondary"))):"")+"</div>";
}
function listFilter(name,fields,label="Lọc"){
  return '<form class="filters" data-form="'+name+'">'+fields+'<button class="btn secondary" type="submit">'+label+'</button>'+btn("Xóa lọc","filter-reset",name,"quiet")+'</form>';
}
const sf=(key,label,choices,value="")=>'<label class="filter">'+label+'<select name="'+key+'">'+opts(choices,value)+'</select></label>';
const ff=(key,label,value="",type="search")=>'<label class="filter">'+label+'<input type="'+type+'" name="'+key+'" value="'+e(value)+'"></label>';
const normalize=s=>clean(s).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replaceAll("đ","d");
const matches=(search,...fields)=>normalize(search).split(/\s+/).filter(Boolean).every(w=>normalize(fields.join(" ")).includes(w));
function houseView(){
  const q=viewFilter,rows=state.households.filter(h=>(!q.route||q.route===h.routeId)&&(!q.type||q.type===h.type)&&matches(q.search,h.id,h.name,h.address,h.type));
  return header("Hồ sơ hộ dân","Quản lý địa chỉ, tuyến thu gom và mức phí riêng.")+
    card("Danh sách hộ · "+rows.length+"/"+state.households.length,listFilter("filter",ff("search","Tìm hộ",q.search)+
    sf("route","Tuyến",pick(companyRoutes(),"Tất cả tuyến"),q.route)+sf("type","Loại hộ/cơ sở",pick(state.types.map(t=>[t,t]),"Tất cả loại"),q.type))+
    (rows.map(h=>row(e(h.name)+" · "+e(h.id),[h.type,h.address,routeName(h.routeId),h.fee?money(h.fee):"Phí theo kỳ"].map(e).join(" · "),
      pair(btn("Sửa hồ sơ","house",h.id,"secondary"),btn("Mời hộ","invite",h.id,"secondary")))).join("")||empty()),pair(btn("Thêm hộ","house"),btn("Nhập CSV","import","","secondary")));
}
function usersView(){
  return header("Tài khoản & vai trò","Tạo liên kết mời một lần. Người nhận liên kết tự đặt mật khẩu.")+
    card("Tài khoản trong công ty",state.members.map(u=>row(e(u.name),e(roleName[u.role])+" · "+e(u.email)+(u.householdId?" · "+e(u.householdId):""),
      pair(pill(u.active?"Đang hoạt động":"Đã ngừng",u.active?"":"neutral"),
        u.id!==state.me.id&&u.active?btn("Ngừng quyền","deactivate",u.id,"danger"):""))).join("")||empty(),btn("Tạo lời mời","invite"));
}
function routeView(){
  const planned=state.shifts.slice().sort(oldest).reverse();
  return header("Khu vực, tuyến và ca","Chọn tuyến và nhân viên để giao ca. Lịch tuyến là khung giờ đề xuất cho ca.")+
    '<div class="section"><div class="columns">'+card("Khu vực",state.areas.map(a=>row(e(a.name),e(a.id))).join("")||empty(),access("admin")?btn("Thêm khu vực","area"):"")+
    card("Tuyến thu gom",state.routes.map(r=>row(e(r.name)+" · "+e(r.id),e(find("areas",r.areaId)?.name)+" · "+r.weekdays.map(d=>d===0?"CN":"T"+(d+1)).join(", ")+" · "+e(r.start)+"–"+e(r.end))).join("")||empty(),btn("Thêm tuyến","route"))+"</div>"+
    card("Ca đã phân công",planned.map(s=>shiftRow(s,btn("Mở ca","open-shift",s.id,"secondary"))).join("")||empty(),btn("Phân công ca","shift"))+"</div>";
}
function shiftRow(s,end=""){
  return row(e(routeName(s.routeId))+" · "+e(formattedDate(s.day)),e(s.start)+"–"+e(s.end)+" · "+e(s.crew)+" · "+s.stops.filter(x=>x.state==="done").length+"/"+s.stops.length+" hộ đã gom",
    pair(pill(shiftSummary(s,state.now),shiftSummary(s,state.now)==="Trễ"?"problem":""),end));
}
function progressView(){
  return header("Tiến độ thu gom","Mở từng ca để kiểm tra lượt gom và phát sinh.")+
    card("Các ca",state.shifts.slice().sort(oldest).reverse().map(s=>shiftRow(s,btn("Mở ca","open-shift",s.id,"secondary"))).join("")||empty());
}
function billButtons(b){
  const p=billPays(b);
  if(access("admin","office"))return btn("Chi tiết phiếu","bill-office",b.id,"secondary");
  if(balance(b)===0)return btn("Xem phiếu thu","receipts",b.id,"secondary");
  const history=p.length?btn("Xem phiếu thu","receipts",b.id,"secondary"):"";
  return pair(history,billState(b)==="confirming"?"":btn("Thanh toán","pay",b.id));
}
function billLine(b,showName=true){
  const p=billPays(b).at(-1),description=[periodName(b.period),b.receiptRef,"Hạn "+formattedDate(b.due),
    p?methodName(p)+(p.employee?" · "+p.employee:""):""].filter(Boolean).join(" · ");
  return row(showName?e(b.name)+" · "+e(b.householdId):"Phí rác kỳ "+periodName(b.period),
    e(description),pair('<strong>'+money(balance(b)||b.amount)+'</strong>',badge(billState(b)),billButtons(b)));
}
function feeView(){
  const q=viewFilter,crew=access("crew");
  const rows=state.bills.filter(b=>(!q.period||b.period===q.period)&&(!q.state||billState(b)===q.state)&&matches(q.search,b.name,b.householdId,b.receiptRef));
  return header(crew?"Thu phí theo kỳ":"Kỳ phí và công nợ",crew?"Các phiếu của hộ thuộc ca bạn được giao.":"Phát hành theo kỳ và theo dõi từng phiếu.")+
    '<div class="section">'+(!crew?card("Kỳ đã phát hành",state.cycles.slice().sort((a,b)=>b.id.localeCompare(a.id)).map(c=>row(periodName(c.id),
      "Hạn "+formattedDate(c.due)+" · Phí mặc định "+money(c.fee)+(c.closedAt?" · Chốt bởi "+e(c.closedBy)+" · "+clock(c.closedAt):""),
      c.closedAt?pair(pill("Đã chốt"),btn("Xem số chốt","cycle-close-report",c.id,"secondary")):btn("Chốt đối soát","close-cycle",c.id,"secondary"))).join("")||empty(),btn("Phát hành kỳ phí","cycle")):"")+
    card("Phiếu phí · "+rows.length,listFilter("filter",ff("search","Tìm hộ hoặc mã phiếu",q.search)+sf("period","Kỳ phí",pick([...new Set(state.bills.map(b=>b.period))].sort().reverse().map(x=>[x,periodName(x)]),"Tất cả kỳ"),q.period)+
    sf("state","Trạng thái",pick(["open","overdue","confirming","self","paid"].map(x=>[x,kindLabel[x]]),"Tất cả trạng thái"),q.state))+
    (rows.slice(0,250).map(b=>billLine(b)).join("")||empty())+(rows.length>250?note("Hiển thị 250 dòng đầu. Dùng bộ lọc để thu hẹp. Tải toàn bộ kết quả ở Báo cáo."):""))+"</div>";
}
function crewToday(){
  const pending=state.shifts.slice().sort(oldest).reverse();
  return header("Ca được giao","Mở ca để cập nhật lượt gom và thu phí đúng hộ.")+
    card("Danh sách ca",pending.map(s=>shiftRow(s,btn("Mở ca","open-shift",s.id))).join("")||empty("Bạn chưa có ca được phân công."));
}
function home(){
  const h=state.households.find(h=>h.id===state.me.householdId),today=byDay(state.now);
  const next=state.shifts.filter(s=>s.day>=today&&s.stops.some(p=>p.state==="pending")).sort(oldest)[0];
  const outstanding=state.bills.filter(b=>balance(b)>0).sort((a,b)=>a.due.localeCompare(b.due)), active=outstanding[0]||state.bills.slice().sort((a,b)=>b.period.localeCompare(a.period))[0];
  return hero("Lịch rác khu phố",e(h?.name||state.me.name)+" · "+e(h?.address))+'<div class="columns">'+
    card("Lượt thu gom kế tiếp",next?"<p class='amount'>"+e(next.start)+"–"+e(next.end)+"</p><p>"+e(formattedDate(next.day))+" · "+e(routeName(next.routeId))+"</p>":empty("Chưa có lịch sắp tới."),btn("Xem lịch","tab","residentSchedule","secondary"))+
    card(active?"Phí rác kỳ "+periodName(active.period):"Phí dịch vụ",active?'<p class="amount">'+money(balance(active)||active.amount)+'</p>'+
      '<p class="sub">'+e(active.receiptRef)+" · Hạn "+formattedDate(active.due)+'</p>'+actions(billButtons(active)):empty("Chưa phát hành phí."),
      active?badge(billState(active)):"")+"</div>";
}
function residentSchedule(){
  return header("Lịch thu gom","Các ca ở địa chỉ đã liên kết với tài khoản của bạn.")+
    card("Lượt thu gom",state.shifts.slice().sort(oldest).reverse().map(s=>row(e(formattedDate(s.day))+" · "+e(s.start)+"–"+e(s.end),e(routeName(s.routeId)),
      badge(s.stops[0].state))).join("")||empty());
}
function history(){
  return header("Lịch sử thanh toán","Mở các phiếu thu đã xác nhận của hộ.")+
    card("Phí và phiếu thu",state.bills.slice().sort((a,b)=>b.period.localeCompare(a.period)).map(b=>billLine(b,false)).join("")||empty());
}

function bankView(){
  const q=viewFilter;
  const claims=state.claims.filter(c=>c.state==="pending").filter(c=>{
    const b=find("bills",c.billId);
    return b&&matches(q.search,b.name,b.householdId,b.receiptRef,c.evidence);
  });
  const tx=state.bank.filter(x=>(!q.state||x.state===q.state)&&matches(q.search,x.bankRef,x.memo,find("bills",x.billId)?.name)).slice().sort((a,b)=>b.paidAt.localeCompare(a.paidAt));
  const corrected=state.payments.filter(p=>p.method==="cash"&&p.voidAt&&cashReceived(state,p)>0&&!p.cashCorrection);
  return header("Đối soát chuyển khoản","Nhập giao dịch từ sao kê. Chỉ ghi nhận đã thu khi có tiền trên sao kê.")+
    '<div class="section">'+card("Tìm giao dịch",listFilter("filter",ff("search","Hộ, mã phiếu hoặc mã ngân hàng",q.search)+
      sf("state","Trạng thái giao dịch",pick(["unmatched","partial","excess","matched"].map(x=>[x,kindLabel[x]]),"Tất cả"),q.state)))+
    card("Hộ báo đã chuyển · "+claims.length,claims.map(c=>{
      const b=find("bills",c.billId);
      return row(e(b.name)+" · "+e(b.receiptRef),money(balance(b))+" · "+clock(c.at)+" · "+e(c.employee||"Hộ tự chuyển")+(c.evidence?" · "+e(c.evidence):""),
        pair(badge("confirming"),btn("Đối soát sao kê","observe",b.id),btn("Đóng yêu cầu","cancel-claim",b.id,"secondary")));
    }).join("")||empty("Chưa có giao dịch hộ gửi chờ đối soát."),btn("Nhập giao dịch sao kê","observe"))+
    card("Giao dịch từ sao kê",tx.map(p=>row(e(p.bankRef)+" · "+money(p.amount),e(find("bills",p.billId)?.name||"Chưa gắn hộ")+" · "+clock(p.paidAt)+" · "+e(p.memo),
      pair(badge(p.state),p.state==="unmatched"?btn("Ghép giao dịch","match-bank",p.id):"",
        p.excess>0&&!p.refundedAt?btn("Ghi nhận hoàn tiền thừa","refund",p.id,"secondary"):"",
        p.refundedAt?pill("Đã ghi hoàn tiền"):"",p.billId?btn("Mở phiếu phí","bill-office",p.billId,"secondary"):""))).join("")||empty())+
    (corrected.length?card("Điều chỉnh tiền mặt đã bàn giao",corrected.map(p=>row(e(p.ref),money(cashReceived(state,p))+" · "+e(p.voidReason),
      btn("Ghi xử lý điều chỉnh","adjust-cash",p.id))).join("")):"")+"</div>";
}
function cashView(){
  const crew=access("crew"),q=viewFilter;
  const payments=state.payments.filter(p=>p.method==="cash"&&(!crew||p.employeeId===state.me.id));
  const valid=payments.filter(p=>!p.voidAt);
  const staff=(crew?[[state.me.id,state.me.name]]:crewChoices().concat(state.members.filter(u=>!u.active&&u.role==="crew"&&payments.some(p=>p.employeeId===u.id)).map(u=>[u.id,u.name])))
    .filter(([id])=>!q.crew||id===q.crew);
  const selected=p=>staff.some(([id])=>p.employeeId===id);
  const total=valid.filter(selected).reduce((n,p)=>n+p.amount,0);
  const received=payments.filter(selected).reduce((n,p)=>n+cashReceived(state,p),0);
  const held=valid.filter(selected).reduce((n,p)=>n+p.amount-cashReceived(state,p),0);
  return header(crew?"Tiền mặt của tôi":"Bàn giao tiền mặt","Theo dõi tổng tiền và số thực nhận theo từng phiếu.")+
    '<div class="section">'+tiles([["Tiền mặt đã thu",money(total)],["Tiền mặt đã bàn giao",money(received)],["Tiền còn giữ",money(held)]])+
    (!crew?card("Tìm người thu",listFilter("filter",sf("crew","Nhân viên",pick(staff.length&&q.crew?crewChoices():staff,"Tất cả"),q.crew))):"")+
    staff.map(([id,name])=>{
      const entries=payments.filter(p=>p.employeeId===id).slice().sort((a,b)=>b.at.localeCompare(a.at));
      const open=entries.filter(p=>!p.voidAt&&p.amount>cashReceived(state,p));
      const left=open.reduce((n,p)=>n+p.amount-cashReceived(state,p),0);
      return card(e(name)+" · Còn giữ "+money(left),entries.map(p=>row(e(find("bills",p.billId)?.name)+" · "+e(p.ref),
        e(clock(p.at))+" · Thu "+money(p.amount)+" · Đã giao "+money(cashReceived(state,p)),
        pair(p.voidAt?badge("void"):pill(p.amount===cashReceived(state,p)?"Đã bàn giao":"Còn phải giao",p.amount===cashReceived(state,p)?"":"warn"),
          btn("Xem phiếu","receipt",p.id,"secondary"),access("admin","office")&&!p.voidAt&&cashReceived(state,p)<p.amount?btn("Nhận từng phiếu","deposit-line",p.id,"secondary"):""))).join("")||empty(),
        !crew&&open.length?btn("Nhận hết tiền đang giữ","deposit-all",id):"");
    }).join("")+"</div>";
}
const reportFields=[["date","Ngày"],["reference","Mã đối chiếu"],["house","Hộ"],["route","Tuyến"],["employee","Nhân viên"],
  ["amount","Số tiền"],["collected","Đã thu"],["balance","Còn phải thu"],["status","Trạng thái"],["description","Diễn giải"]];
const reportMetrics=()=>reports(state,reportQuery);
function activeReport(){return reportMetrics().flatMap(group=>group.metrics).find(m=>m.id===reportDrill);}
function reportView(){
  const q=reportQuery,groups=reportMetrics(),result=activeReport();
  const detailFields=reportFields.filter(([key])=>result?.rows.some(row=>row[key]!==undefined&&row[key]!==""));
  const detailTable=result?card(e(result.title)+" · "+result.rows.length+" dòng",
    result.rows.length?'<div class="table-space"><table><thead><tr>'+detailFields.map(([,label])=>"<th>"+label+"</th>").join("")+"</tr></thead><tbody>"+
      result.rows.slice(0,250).map(r=>"<tr>"+detailFields.map(([key])=>"<td>"+(typeof r[key]==="number"?money(r[key]):e(r[key]))+"</td>").join("")+"</tr>").join("")+"</tbody></table></div>"+
      (result.rows.length>250?note("Hiển thị 250 dòng đầu. CSV chứa toàn bộ kết quả."):""):empty(),btn("Xuất CSV","export-report","","secondary")):"";
  return header("Báo cáo vận hành","Bấm một chỉ số để xem dữ liệu gốc và xuất CSV.")+
    '<div class="section">'+card("Phạm vi báo cáo",listFilter("report-filter",ff("from","Từ ngày",q.from,"date")+ff("to","Đến ngày",q.to,"date")+
      sf("period","Kỳ phí",pick(state.cycles.map(c=>[c.id,periodName(c.id)]),"Tất cả kỳ"),q.period)+sf("area","Khu vực",pick(companyAreas(),"Tất cả khu vực"),q.area)+
      sf("route","Tuyến",pick(companyRoutes(),"Tất cả tuyến"),q.route)+sf("crew","Nhân viên",pick(state.members.filter(u=>u.role==="crew").map(u=>[u.id,u.name]),"Tất cả nhân viên"),q.crew))+
      note("Báo cáo phí lọc theo hạn nộp. Báo cáo thu gom lọc theo ngày ca. Sổ thanh toán và bàn giao lọc theo ngày giao dịch."))+
    groups.map(g=>card(g.name,tiles(g.metrics.map(x=>[x.title,x.value,x.id])))).join("")+
    '<div id="report-detail">'+detailTable+"</div></div>";
}
function auditView(){
  const q=viewFilter;
  const entries=state.audit.filter(a=>matches(q.search,a.actor,a.action,a.reason,a.target)).slice().sort((a,b)=>b.at.localeCompare(a.at));
  return header("Nhật ký thay đổi","Tra người thực hiện, thời điểm và lý do điều chỉnh.")+
    card("Nhật ký · "+entries.length,listFilter("filter",ff("search","Tìm người, mã hoặc thao tác",q.search))+
      (entries.slice(0,250).map(a=>row(e(a.action)+" · "+e(a.target),e(a.actor)+" · "+clock(a.at)+(a.reason?" · "+e(a.reason):""))).join("")||empty()),
      btn("Xuất nhật ký CSV","export-audit","","secondary"));
}
const views={start:starting,houses:houseView,crew:usersView,route:routeView,progress:progressView,fees:feeView,today:crewToday,
  home,residentSchedule,history,bank:bankView,cash:cashView,reports:reportView,audit:auditView};
function render(){
  if(!state)return;
  document.querySelector("#workspace").textContent=state.company.name;
  session.innerHTML='<div><strong>'+e(state.me.name)+'</strong><small>'+roleName[state.me.role]+"</small></div>"+btn("Đăng xuất","logout","","secondary");
  screen.innerHTML='<nav class="tabs" aria-label="Nghiệp vụ">'+sections[state.me.role].map(([id,label])=>'<button type="button" data-op="tab" data-id="'+id+'" '+(tab===id?'aria-current="page"':"")+">"+label+"</button>").join("")+'</nav><div class="page">'+views[tab]()+"</div>";
}
function billDetail(b){
  return details([["Công ty",e(state.company.name)],["Hộ nộp phí",e(b.name)+" · "+e(b.householdId)],["Địa chỉ",e(b.address)],
    ["Kỳ phí",periodName(b.period)],["Mã phí",e(b.receiptRef)],["Số tiền",money(b.amount)],["Còn phải nộp",money(balance(b))]]);
}
function viewReceipt(p){
  const b=find("bills",p.billId);
  dialog("Phiếu thu "+e(p.ref),'<p class="amount">'+money(p.amount)+'</p>'+billDetail(b)+
    details([["Phương thức",methodName(p)],["Kênh",channelName(p)],["Thời điểm thanh toán",clock(p.at)],["Người thu hoặc hỗ trợ",e(p.employee||"—")]])+
    (p.voidAt?note("Đã điều chỉnh bởi "+e(p.voidBy)+" lúc "+clock(p.voidAt)+" · "+e(p.voidReason)):"")+
    actions(btn("In / Lưu PDF","print","","secondary"),btn("Xem các phiếu của kỳ","receipts",b.id,"secondary")));
}
function showReceiptList(b,office=false){
  const records=state.payments.filter(p=>p.billId===b.id&&(office||!p.voidAt));
  dialog(office?"Chi tiết phiếu phí":"Phiếu thu của hộ",billDetail(b)+badge(billState(b))+
    (records.map(p=>row(e(p.ref)+" · "+money(p.amount),methodName(p)+" · "+channelName(p)+" · "+clock(p.at),pair(
      btn("Mở phiếu","receipt",p.id,"secondary"),p.voidAt?badge("void"):office?btn("Điều chỉnh","correct",p.id,"danger"):""))).join("")||empty("Chưa có phiếu thu."))+
    (office?actions(btn("Nhập sao kê","observe",b.id,"secondary")):""));
}
function qrSheet(b,preview=false){
  const conf=state.config[0];
  if(!conf){dialog("Chưa có VietQR",note("Công ty chưa thiết lập tài khoản nhận chuyển khoản."));return;}
  const dueAmount=preview?45000:balance(b),ref=preview?"RDLXEMTRUOC":b.receiptRef;
  dialog(preview?"Xem trước VietQR":access("crew")?"Quét QR thanh toán tại hộ":"Chuyển khoản VietQR",
    (b?billDetail(b):"")+'<canvas class="qr" id="payment-qr" role="img" aria-label="Mã VietQR"></canvas>'+
    details([["Ngân hàng",e(conf.bank)],["Chủ tài khoản",e(conf.holder)],["Số tài khoản",e(conf.account)],
      ["Số tiền chuyển",money(dueAmount)],["Nội dung chuyển khoản",e(ref)]])+
    (preview?note("Mã dùng để kiểm tra cấu hình. Không chuyển khoản từ màn hình xem trước."):
      note("Giữ nguyên nội dung chuyển khoản để kế toán ghép đúng phiếu.")+
      form("claim",inp("bankRef","Mã giao dịch nếu có","text","","maxlength='64'"),access("crew")?"Hộ đã chuyển khoản":"Tôi đã chuyển khoản",b.id)));
  draw(document.querySelector("#payment-qr"),vietqr(conf,dueAmount,ref));
}
function openShift(s){
  dialog("Ca "+e(routeName(s.routeId)),details([["Ngày",e(formattedDate(s.day))],["Giờ",e(s.start)+"–"+e(s.end)],["Nhân viên",e(s.crew)]])+
    s.stops.map(stop=>{
      const h=find("households",stop.householdId);
      const b=state.bills?.filter(b=>b.householdId===stop.householdId).sort((a,b)=>b.period.localeCompare(a.period)).find(b=>b.period===s.day.slice(0,7));
      return row(e(h?.name||stop.householdId),e(h?.address||"")+(stop.reason?" · "+e(stop.reason):""),
        pair(badge(stop.state),btn("Cập nhật lượt gom","stop",s.id+"/"+stop.householdId,"secondary"),
          access("crew")&&b?billButtons(b):""))+
        (access("crew")&&b?'<p class="sub">Kỳ '+periodName(b.period)+" · "+money(balance(b)||b.amount)+" · "+badge(billState(b))+"</p>":"");
    }).join(""));
}
function csvRows(raw){
  const values=[];let row=[],cell="",quoted=false;
  for(let i=0;i<raw.length;i++){
    const c=raw[i];
    if(c==='"'){if(quoted&&raw[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
    else if(c===","&&!quoted){row.push(cell);cell="";}
    else if(c==="\n"&&!quoted){row.push(cell.trimEnd());values.push(row);row=[];cell="";}
    else cell+=c;
  }
  if(quoted)throw Error("Có trường CSV chưa đóng dấu nháy.");
  if(cell||row.length){row.push(cell.trimEnd());values.push(row);}
  const first=values.shift()?.map(x=>x.trim().replace(/^\ufeff/,""))??[];
  const names=["ma_ho","ten","dia_chi","ma_tuyen","loai","phi_rieng"];
  if(first.join()!==names.join())throw Error("Cột CSV cần đúng mẫu. Hãy tải file mẫu.");
  return values.filter(r=>r.some(cell=>cell.trim())).map((r,i)=>{
    if(r.length!==6)throw Error("Dòng "+(i+2)+" cần có đủ 6 cột.");
    const [code,name,address,routeId,type,fee]=r.map(x=>x.trim());
    return {code,name,address,routeId,type,fee};
  });
}
function download(filename,contents){
  const url=URL.createObjectURL(new Blob([contents],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),500);
}

const paymentOptions=b=>dialog("Thanh toán",billDetail(b)+actions(
  btn("Tiền mặt","pay-cash",b.id),btn("Quét QR thanh toán","pay-qr",b.id,"secondary")));
function houseForm(id){
  const h=find("households",id);
  const fields=(h?"":inp("code","Mã hộ","text","","required placeholder='HG-001'"))+inp("name","Tên hộ hoặc cơ sở","text",h?.name)+
    inp("address","Địa chỉ","text",h?.address)+sel("routeId","Tuyến",pick(companyRoutes(),"Chọn tuyến"),h?.routeId)+
    sel("type","Loại hộ/cơ sở",pick(state.types.map(t=>[t,t]),"Chọn loại"),h?.type)+inp("fee","Phí riêng mỗi kỳ (đ)","number",h?.fee,"min='1' step='1' placeholder='Để trống dùng phí chung'");
  dialog(h?"Sửa hồ sơ hộ":"Thêm hộ/cơ sở",form(h?"houseEdit":"households",fields,"Lưu hồ sơ",h?.id));
}
function pickBill(value){
  return sel("billId","Phiếu phí",pick(state.bills.map(b=>[b.id,b.name+" · "+periodName(b.period)+" · "+b.receiptRef]),"Chọn phiếu hoặc để trống"),value,"");
}
function timeVn(at){return new Date(new Date(at).getTime()+7*3600000).toISOString().slice(0,16);}
const ops={
  auth(id){auth(id);},
  tab(id){go(id);},
  close(){sheet.close();},
  print(){window.print();},
  async logout(){await api("/api/logout",{});auth("login");},
  config(){
    const c=state.config[0]??{};
    dialog("Tài khoản nhận tiền",form("setup",inp("bank","Tên ngân hàng","text",c.bank)+
      inp("bin","Mã BIN ngân hàng (6 số)","text",c.bin,"required inputmode='numeric' pattern='[0-9]{6}'")+
      inp("holder","Tên chủ tài khoản","text",c.holder)+inp("account","Số tài khoản","text",c.account,"required inputmode='numeric' pattern='[0-9]{4,19}'"),
      "Lưu và xem trước QR"));
  },
  "qr-preview"(){qrSheet(null,true);},
  house:houseForm,
  area(){dialog("Thêm khu vực",form("area",inp("code","Mã khu vực")+inp("name","Tên khu vực"),"Thêm khu vực"));},
  route(){
    const wd=[[1,"Thứ Hai"],[2,"Thứ Ba"],[3,"Thứ Tư"],[4,"Thứ Năm"],[5,"Thứ Sáu"],[6,"Thứ Bảy"],[0,"Chủ nhật"]];
    dialog("Thêm tuyến",form("route",sel("areaId","Khu vực",pick(companyAreas(),"Chọn khu vực"))+inp("code","Mã tuyến")+
      inp("name","Tên tuyến")+'<div class="checks">'+wd.map(([id,name])=>'<label><input type="checkbox" name="weekdays" value="'+id+'">'+name+'</label>').join("")+"</div>"+
      inp("start","Bắt đầu","time","18:00")+inp("end","Kết thúc","time","19:30"),"Lưu tuyến"));
  },
  shift(){
    dialog("Phân công ca",form("shift",sel("routeId","Tuyến",pick(companyRoutes(),"Chọn tuyến"))+
      sel("crewId","Nhân viên phụ trách",pick(crewChoices(),"Chọn nhân viên"))+inp("day","Ngày ca","date",byDay(state.now))+
      inp("start","Giờ bắt đầu nếu khác lịch tuyến","time","","")+inp("end","Giờ kết thúc nếu khác lịch tuyến","time","",""),"Giao ca"));
  },
  "open-shift"(id){openShift(find("shifts",id));},
  stop(id){
    const [shiftId,householdId]=id.split("/");
    const s=find("shifts",shiftId),stop=s.stops.find(p=>p.householdId===householdId);
    dialog("Cập nhật lượt gom",form("stop",sel("state","Kết quả",[["done","Đã gom"],["missed","Bỏ sót"],["pending","Mở lại"]],stop.state)+
      inp("reason","Lý do nếu bỏ sót hoặc mở lại","text",stop.reason,"maxlength='200'"),"Lưu kết quả",id));
  },
  import(){
    dialog("Nhập danh sách hộ từ CSV",note("Tạo tuyến trước. Mỗi lần nhập tối đa 300 hộ. Dùng UTF-8 và giữ nguyên hàng tiêu đề.")+
      actions(btn("Tải file CSV mẫu","sample-csv","","secondary"))+form("import",inp("file","File CSV","file","","required accept='.csv,text/csv'"),"Nhập hồ sơ"));
  },
  "sample-csv"(){download("mau-nhap-ho-rac-dung-lich.csv",csv(["ma_ho","ten","dia_chi","ma_tuyen","loai","phi_rieng"],
    [["HG-001","Hộ An","28/12 Đường Nắng Mới",state.routes[0]?.id||"T01","Nhà ở",""],["HG-002","Quán ăn Mẫu","12 Đường Nắng Mới",state.routes[0]?.id||"T01","Quán ăn / Bếp ăn",70000]]));},
  invite(id){
    const h=find("households",id),options=[["dispatch","Điều phối"],["office","Kế toán"],["crew","Nhân viên thu gom"],["resident","Hộ dân"],["admin","Quản trị công ty"]];
    dialog("Mời người dùng",form("invite",inp("name","Tên người dùng","text",h?.name)+inp("email","Email","email")+
      sel("role","Vai trò",options,h?"resident":"crew")+
      sel("householdId","Hộ liên kết nếu mời hộ dân",pick(state.households.map(h=>[h.id,h.name+" · "+h.id]),"Chọn hộ"),h?.id,""),"Tạo liên kết mời"));
  },
  deactivate(id){dialog("Ngừng quyền truy cập",form("deactivate",area("reason","Lý do"),"Ngừng quyền",id));},
  cycle(){dialog("Phát hành kỳ phí",form("cycle",inp("period","Tháng thu phí","month",month())+
    inp("due","Hạn nộp","date",month()+"-10")+inp("fee","Phí mặc định mỗi hộ (đ)","number","","required min='1' step='1'"),"Phát hành cho "+state.households.length+" hộ"));},
  "close-cycle"(id){dialog("Chốt đối soát kỳ "+periodName(id),
    note("Chốt sau khi đã bàn giao tiền mặt và xử lý giao dịch chờ. Công nợ chưa nộp vẫn theo dõi ở sổ phí." )+
    form("closeCycle",inp("note","Ghi chú chốt kỳ","text","","maxlength='240'"),"Xác nhận chốt đối soát",id));},
  "cycle-close-report"(id){
    const c=find("cycles",id),s=c.snapshot;
    dialog("Số liệu khi chốt kỳ "+periodName(id),details([["Phải thu",money(s.billed)],["Đã thu",money(s.collected)],
      ["Còn phải thu",money(s.balance)],["Tiền mặt đã bàn giao",money(s.cash)],["Chuyển khoản đã xác nhận",money(s.transfer)],
      ["Thời điểm chốt",clock(c.closedAt)],["Người thực hiện",e(c.closedBy)]]));
  },
  pay(id){paymentOptions(find("bills",id));},
  async "pay-qr"(id){
    const b=find("bills",id);
    if(access("crew")&&state.config.length){await api("/api/actions/assist",{billId:id});await refresh(true);}
    qrSheet(find("bills",id)||b);
  },
  "pay-cash"(id){
    const b=find("bills",id);
    dialog("Nộp tiền mặt",billDetail(b)+(access("resident")?
      note("Nộp trực tiếp cho nhân viên thu phí. Phiếu thu sẽ xuất hiện sau khi nhân viên ghi nhận đã nhận đủ.") :
      note("Chỉ xác nhận sau khi thực nhận đủ tiền.")+
      form("cash",inp("amount","Thực nhận (đ)","number",balance(b),"required readonly"),"Xác nhận đã nhận tiền",id)));
  },
  receipts(id){showReceiptList(find("bills",id));},
  receipt(id){viewReceipt(find("payments",id));},
  "bill-office"(id){showReceiptList(find("bills",id),true);},
  observe(id){
    const b=find("bills",id),c=b?claimOf(b):null;
    dialog("Đối soát giao dịch ngân hàng",form("observe",pickBill(id)+inp("bankRef","Mã giao dịch trên sao kê","text",c?.evidence)+
      inp("amount","Số tiền thực nhận (đ)","number",b?balance(b):"","required min='1' step='1'")+
      inp("paidAt","Ngày giờ giao dịch (giờ Việt Nam)","datetime-local",timeVn(state.now))+
      inp("memo","Nội dung trên sao kê","text","","required maxlength='180'"),"Ghi nhận sao kê"));
  },
  "match-bank"(id){const p=find("bank",id);dialog("Ghép giao dịch ngân hàng",note("Kiểm tra sao kê số "+e(p.bankRef)+" · "+money(p.amount))+
    form("matchBank",pickBill(p.billId)+area("reason","Căn cứ xác minh"),"Xác nhận ghép phiếu",id));},
  "cancel-claim"(id){dialog("Đóng yêu cầu chuyển khoản",note("Chỉ dùng sau khi kiểm tra giao dịch chưa ghi có cho phiếu.")+
    form("cancelClaim",area("reason","Lý do"),"Xác nhận đóng",id));},
  refund(id){
    const p=find("bank",id);dialog("Ghi nhận đã hoàn "+money(p.excess),note("Ghi lại khoản đã hoàn qua ngân hàng với mã đối chiếu.")+
      form("bankRefund",inp("ref","Mã giao dịch hoàn")+area("reason","Lý do"),"Lưu kết quả hoàn",id));
  },
  correct(id){
    const p=find("payments",id);dialog("Điều chỉnh phiếu "+e(p.ref),note("Đảo số đã ghi cho phiếu. Hệ thống lưu lý do và mở lại khoản còn phải thu.")+
      form("correct",area("reason","Lý do điều chỉnh"),"Xác nhận đảo phiếu",id));
  },
  "adjust-cash"(id){dialog("Điều chỉnh tiền mặt đã bàn giao",form("adjustCash",area("reason","Lý do và chứng từ xử lý"),"Lưu điều chỉnh",id));},
  "deposit-line"(id){
    const p=find("payments",id),left=p.amount-cashReceived(state,p);
    dialog("Nhận bàn giao · "+e(p.ref),form("deposit-line",inp("amount","Số thực nhận (đ)","number",left,"required min='1' max='"+left+"' step='1'")+
      inp("note","Ghi chú bàn giao","text","","maxlength='200'"),"Xác nhận thực nhận",id));
  },
  "deposit-all"(id){
    const open=state.payments.filter(p=>!p.voidAt&&p.method==="cash"&&p.employeeId===id&&p.amount>cashReceived(state,p)).slice(0,250);
    const total=open.reduce((n,p)=>n+p.amount-cashReceived(state,p),0);
    dialog("Nhận bàn giao tiền mặt",note("Đối chiếu đủ "+money(total)+" của "+open.length+" phiếu trước khi xác nhận.")+
      form("deposit-all",inp("note","Ghi chú bàn giao","text","","maxlength='200'"),"Xác nhận nhận "+money(total),id));
  },
  "filter-reset"(id){if(id==="report-filter")reportQuery={};else viewFilter={};render();},
  drill(id){reportDrill=id;render();document.querySelector("#report-detail").scrollIntoView({block:"nearest"});},
  "export-report"(){
    const report=activeReport();if(!report)return;
    const columns=reportFields.filter(([key])=>report.rows.some(r=>r[key]!==undefined&&r[key]!==""));
    download("bao-cao-"+report.id+".csv",csv(columns.map(([,label])=>label),report.rows.map(row=>columns.map(([key])=>row[key]))));
  },
  "export-audit"(){
    const rows=state.audit.filter(r=>matches(viewFilter.search,r.actor,r.action,r.reason,r.target));download("nhat-ky-rac-dung-lich.csv",
      csv(["Thời điểm","Người thao tác","Nghiệp vụ","Mã đối chiếu","Lý do"],rows.map(a=>[clock(a.at),a.actor,a.action,a.target,a.reason])));
  },
};
async function submit(f){
  const name=f.dataset.form,id=f.dataset.id,values=formValue(f);
  if(name==="filter"){viewFilter=values;render();return;}
  if(name==="report-filter"){
    if(values.from&&values.to&&values.from>values.to)throw Error("Ngày kết thúc phải từ ngày bắt đầu trở đi.");
    reportQuery=values;render();return;
  }
  if(["login","register","accept"].includes(name)){
    await api("/api/"+name,values);
    if(location.hash)historyReplace();
    await refresh();return;
  }
  if(name==="invite"){
    const invitation=await api("/api/invite",values);await refresh(true);
    const url=location.origin+"/#moi="+invitation.token;
    dialog("Liên kết mời đã tạo",note("Gửi riêng cho đúng người nhận. Liên kết dùng một lần và hết hạn "+clock(invitation.expiresAt)+".")+
      '<div class="controls">'+inp("url","Liên kết mời","url",url,"readonly")+'</div>');
    sheet.querySelector("input").select();return;
  }
  if(name==="deactivate"){await api("/api/members/deactivate",{...values,id});sheet.close();await refresh();inform("Đã ngừng quyền truy cập.");return;}
  let op=name,body={...values,id};
  if(name==="route")body.weekdays=new FormData(f).getAll("weekdays");
  if(name==="stop"){const [shiftId,householdId]=id.split("/");Object.assign(body,{shiftId,householdId});}
  if(name==="households")body={rows:[values]};
  if(name==="import"){op="households";body={rows:csvRows(await values.file.text())};}
  if(["cash","claim","cancelClaim"].includes(name))body.billId=id;
  if(name==="observe")body.paidAt=values.paidAt+":00+07:00";
  if(name==="deposit-line"){
    op="deposit";const p=find("payments",id);
    body={crewId:p.employeeId,items:[{id,amount:values.amount}],note:values.note};
  }
  if(name==="deposit-all"){
    op="deposit";const payments=state.payments.filter(p=>!p.voidAt&&p.method==="cash"&&p.employeeId===id&&p.amount>cashReceived(state,p)).slice(0,250);
    body={crewId:id,items:payments.map(p=>({id:p.id,amount:p.amount-cashReceived(state,p)})),note:values.note};
  }
  const result=await api("/api/actions/"+op,body);
  sheet.close();
  await refresh();
  if(name==="setup")qrSheet(null,true);
  if(name==="cash")viewReceipt(find("payments",result.id));
  if(name==="stop")openShift(find("shifts",body.shiftId));
  if(name==="claim")inform("Đang xác nhận chuyển khoản. Bạn xem lại trạng thái trong kỳ phí.");
  else if(name==="observe")inform(result.state==="unmatched"?"Đã nhận sao kê. Cần ghép đúng phiếu phí.":"Đã lưu đối soát chuyển khoản.");
  else inform("Đã lưu cập nhật.");
}
function historyReplace(){window.history.replaceState(null,"",location.pathname);}
document.addEventListener("click",async ev=>{
  const control=ev.target.closest("button[data-op]");
  if(!control||!Object.hasOwn(ops,control.dataset.op))return;
  if(!["tab","close","auth"].includes(control.dataset.op)&&submitInFlight)return;
  control.disabled=true;
  try{await ops[control.dataset.op](control.dataset.id);}
  catch(error){inform(error.message);}
  finally{control.disabled=false;}
});
document.addEventListener("submit",async ev=>{
  const f=ev.target;if(!f.dataset.form)return;
  ev.preventDefault();if(submitInFlight)return;
  submitInFlight=true;
  const button=f.querySelector('button[type="submit"]'),error=f.querySelector(".form-error");
  button.disabled=true;if(error)error.textContent="";
  try{await submit(f);}
  catch(e){if(error)error.textContent=e.message;else inform(e.message);}
  finally{button.disabled=false;submitInFlight=false;}
});
async function heartbeat(){
  if(!state||document.hidden||submitInFlight)return;
  try{await refresh(true);}
  catch(error){if(error.status===401){sheet.close();auth("login");inform("Phiên đã hết hạn. Đăng nhập lại.");}}
}
if(pendingInvite)auth("accept");
else refresh().catch(error=>{auth("login");if(error.status!==401)inform(error.message);});
document.addEventListener("visibilitychange",heartbeat);
setInterval(heartbeat,8000);

