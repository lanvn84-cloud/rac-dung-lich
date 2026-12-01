"use strict";
const L = globalThis.Ledger;
const S = globalThis.ServiceRequests;
const screen = document.querySelector("#view");
const workspace = document.querySelector("#workspace");
const rolePicker = document.querySelector("#role");
const sheet = document.querySelector("#sheet");
const notice = document.querySelector("#notice");
const storage = "rac-dung-lich-demo-v2";
const billName = b => b.specialId ? "Thu gom cồng kềnh" : "Phí rác kỳ "+periodText(b.period);
const periods = () => Array.from(new Set(data.bills.map(bill=>bill.period))).sort().reverse();
const sections = {
  resident:{home:"Tổng quan",schedule:"Lịch thu gom",history:"Lịch sử & hóa đơn",feedback:"Phản ánh"},
  crew:{today:"Ca hôm nay",collect:"Thu phí theo kỳ",cash:"Tiền mặt của tôi"},
  dispatch:{routes:"Lịch tuyến",queue:"Phản ánh hộ dân"},
  office:{overview:"Tổng quan",ledger:"Sổ thu & đối soát",handover:"Bàn giao tiền mặt"},
};
const labels = {qr:"QR ngân hàng mô phỏng",wallet:"Ví điện tử (giao dịch cũ)",cash:"Tiền mặt"};
const formatter = new Intl.NumberFormat("vi-VN");
const dateFormatter = new Intl.DateTimeFormat("vi-VN",{hour:"2-digit",minute:"2-digit",day:"2-digit",month:"2-digit",year:"numeric",timeZone:"Asia/Ho_Chi_Minh"});
const amount = value => formatter.format(value)+" đ";
const clock = value => value ? dateFormatter.format(new Date(value)) : "Chưa có mốc giờ";
const day = value => value.split("-").reverse().join("/");
const periodText = value => day(value);
const localDate = new Intl.DateTimeFormat("sv-SE",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:"Asia/Ho_Chi_Minh"});
const today = (now=new Date()) => localDate.format(new Date(now));
const overdueDays = (bill,asOf=today()) => Math.max(0, Math.floor((Date.parse(asOf)-Date.parse(bill.due))/86400000));
const slot = data => data.route.start+" – "+data.route.end;
const operatorName = id => L.collector(id)?.name ?? "Chưa xác định người thu";
const paymentState = {unpaid:["Chưa thanh toán","neutral"],pending:["Chờ bàn giao","warn"],review:["Chờ đối chiếu tiền mặt","warn"],short:["Lô thiếu tiền","problem"],cleared:["Đã gạch nợ",""]};
const stopState = {waiting:["Chờ gom rác","neutral"],issue:["Có sự cố","problem"],done:["Đã gom rác",""]};
const ticketState = {new:["Chờ phân công","warn"],assigned:["Đã giao tổ","info"],resolved:["Đã xử lý",""]};

function loadData() {
  const current = JSON.parse(localStorage.getItem(storage));
  if (current && Array.isArray(current.payments)) return L.hydrate(current);
  const legacy = JSON.parse(localStorage.getItem("rac-dung-lich-demo-v1"));
  return legacy?.bills ? L.migrate(legacy) : L.seed();
}

let data;
try { data=loadData(); } catch { data=L.seed(); }
let role = "resident";
let tab = "home";
let household = "HG-028";
let operator = "NV-01";
const reviewCriteria = new Map();
let toastTimer;
let previewAction = null;

function esc(value) {
  const map = {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"};
  return String(value).replace(/[&<>"']/g,character=>map[character]);
}
function badge(text,tone="") {return `<span class="pill ${tone}">${text}</span>`;}
function button(text,op,id="",style="") {return `<button type="button" class="btn ${style}" data-op="${op}" data-id="${id}">${text}</button>`;}
function actions(...values) {return `<div class="actions">${values.join("")}</div>`;}
function title(name,detail) {return `<div class="intro"><h1>${name}</h1><p>${detail}</p></div>`;}
function row(name,detail,end="") {return `<div class="row"><div><h3>${name}</h3>${detail ? `<p class="small sub">${detail}</p>` : ""}</div>${end}</div>`;}
function stat(name,value) {return `<div class="card stat"><span class="small sub">${name}</span><strong>${value}</strong></div>`;}
function group(values) {return `<div class="stats">${values.join("")}</div>`;}
function options(elements,selected) {
  return elements.map(([key,label])=>`<option value="${key}"${key===selected ? " selected" : ""}>${esc(label)}</option>`).join("");
}
function select(id,entries,selected,required=false) {
  return `<span class="select-wrap"><select id="${id}" name="${id}"${required ? " required" : ""}>${options(entries,selected)}</select></span>`;
}
function reviewQuery(scope,defaults={}) {return {search:"",...defaults,...reviewCriteria.get(scope)};}
const allChoices = (choices,label="Tất cả") => [["all",label],...choices];
const periodChoices = () => periods().map(v=>[v,periodText(v)]);
const pointChoices = () => L.points.map(p=>[p.id,p.name+" · "+p.address]);
const collectorChoices = () => L.collectors.map(c=>[c.id,c.name]);
const paymentChannel = p => p.channel || "Chưa xác định kênh";
const paymentMethod = p => p.method==="qr" ? "QR" : labels[p.method] ?? "Chưa xác định hình thức";
const paidStatus = p => L.isSelfPayment(p) ? "Đã tự thanh toán" : "Đã thanh toán";
const paidMethodBadge = p => badge(L.isSelfPayment(p) ? paidStatus(p) : "Đã thu · "+paymentMethod(p));
const paymentCollector = p => L.isSelfPayment(p) ? "Hộ tự thanh toán" : operatorName(p.collectorId);
const paymentTimeLabel = p => L.isSelfCash(p) ? "Hộ ghi nhận lúc" : "Đã nhận lúc";
function paymentMethodChoices() {
  return [["qr","QR"],["cash","Tiền mặt"],
    ...(data.payments.some(p=>p.method==="wallet") ? [["wallet",labels.wallet]] : [])];
}
function paymentChannelChoices() {
  const channels=new Set(["Hộ tự thanh toán","Tại cửa",...data.payments.map(paymentChannel)]);
  return [...channels].map(channel=>[channel,channel]);
}
function matchesPayment(p,q) {
  return matchesChoice(p?.method,q.method) && matchesChoice(p ? paymentChannel(p) : undefined,q.channel);
}
const matchesChoice = (value,choice) => !choice || choice==="all" || value===choice;
const searchKey = value => String(value ?? "").normalize("NFD").toLocaleLowerCase("vi-VN").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d").replace(/[^a-z0-9]+/g," ").trim();
function matchesSearch(query,...values) {
  const words=searchKey(query).split(" ").filter(Boolean);
  const target=searchKey(values.join(" ")), parts=target.split(" "), compact=target.replaceAll(" ","");
  return words.every(word=>parts.some(part=>part.startsWith(word)) || /\d/.test(word) && compact.includes(word));
}
const matchesHouse = (q,h,...other) => matchesSearch(q,h?.id,h?.name,h?.address,...other);
function reviewBar(scope,q,filters,total,shown,hint) {
  const searchId=scope+"-search";
  return `<div class="review-controls"><form class="filters" data-form="review-filter" data-id="${scope}" aria-label="Tìm kiếm và lọc">
    <div class="search"><label for="${searchId}">Tìm kiếm</label><input id="${searchId}" name="search" type="search" maxlength="100" value="${esc(q.search)}" placeholder="${esc(hint)}"></div>
    ${filters.map(([key,label,items])=>{
      const id=scope+"-"+key;
      return `<div class="filter-field"><label for="${id}">${label}</label><span class="select-wrap"><select id="${id}" name="${key}">${options(items,q[key])}</select></span></div>`;
    }).join("")}
    <div class="filter-actions"><button class="btn secondary" type="submit">Lọc</button>${button("Xóa lọc","clear-review",scope,"secondary")}</div>
    </form><p class="small sub review-count" role="status">Hiển thị ${shown} / ${total} kết quả</p></div>`;
}
const noReviewMatches = '<p class="empty">Không có kết quả phù hợp.</p>';
const payerStatuses = [["paid","Đã thanh toán"],["unpaid","Chưa thanh toán"],["pastdue","Quá hạn"],["self","Đã tự thanh toán"]];
const reconcileStatuses = [["pending","Chờ bàn giao"],["short","Lô thiếu tiền"],["cleared","Đã gạch nợ"]];
function matchesBillStatus(b,p,choice) {
  if (!choice || choice==="all") return true;
  if (choice==="paid") return Boolean(p);
  if (choice==="unpaid") return !p;
  if (choice==="pastdue") return !p && overdueDays(b)>0;
  if (choice==="self") return L.isSelfPayment(p);
  return Boolean(p) && L.reconciliation(data,p).state===choice;
}
function matchesBillSearch(q,b,p) {
  return matchesHouse(q,L.home(data,b.houseId),b.id,b.householdName,b.householdAddress,billName(b),b.specialId,
    p?.id,p?.collectorId,p?.collectorId ? operatorName(p.collectorId) : "",p && paymentMethod(p),p && paymentChannel(p));
}
function applyReview(form,fields) {
  reviewCriteria.set(form.dataset.id,Object.fromEntries(fields));
  render();
}

function detail(pairs) {
  return `<dl class="detail">${pairs.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
}
function context() {
  if (role==="resident") return `<div class="context"><label for="household">Hộ dân</label>${select("household",data.households.map(h=>[h.id,h.name+" · "+h.id]),household)}</div>`;
  if (role==="crew") return `<div class="context"><label for="operator">Nhân viên</label>${select("operator",L.collectors.map(c=>[c.id,c.name]),operator)}</div>`;
  return "";
}
function render() {
  rolePicker.value=role;
  const count=S.requests(data).filter(r=>S.pending(r) && (
    role==="resident" ? r.houseId===household : role==="crew" ? S.canVisit(r,operator) : true
  )).length;
  workspace.innerHTML=`<nav class="tabs" aria-label="Nghiệp vụ">${Object.entries(sections[role]).map(([key,label])=>`<button data-op="tab" data-id="${key}"${tab===key ? ' aria-current="page"' : ""}>${label}${key==="special" && count ? `<span class="tab-count" aria-label="${count} yêu cầu đang xử lý">${count}</span>` : ""}</button>`).join("")}</nav>${context()}`;
  screen.innerHTML=views[role][tab]();
}
function move(nextRole,nextTab) {
  role=nextRole;
  tab=nextTab ?? Object.keys(sections[role])[0];
  sheet.close();
  render();
  window.scrollTo(0,0);
}
function go(name) {move(role,name);}
function billHead(bill) {
  const h=L.home(data,bill.houseId);
  return detail([["Phiếu phí",bill.id],["Hộ",esc(bill.householdName ?? h.name)+" · "+h.id],["Địa chỉ",esc(bill.householdAddress ?? h.address)],["Kỳ thu",periodText(bill.period)],["Số tiền",amount(L.amountOf(bill))]]);
}
function billLines(bill) {
  return bill.items.map(item=>row(item.label,"",`<strong>${amount(item.amount)}</strong>`)).join("");
}
function maybeReceipt(payment) {
  return actions(button("Xem phiếu thu","receipt",payment.id,"secondary compact"),button("Hóa đơn mẫu","invoice",payment.id,"secondary compact"));
}
function residentPayment(bill, includeDetail=false) {
  return actions(button("Thanh toán","resident-pay",bill.id),
    includeDetail ? button("Chi tiết phiếu phí","bill",bill.id,"secondary") : "");
}
function openBillBadge(bill) {
  const overdue=overdueDays(bill);
  return overdue ? badge("Quá hạn "+overdue+" ngày","problem") : badge("Chờ thanh toán","warn");
}
function routeSpecialLabel(pointId,person,existing) {
  const samePoint=S.requests(data).filter(r=>r.point===pointId && (!person || S.canVisit(r,person)));
  const agreed=samePoint.filter(r=>r.state==="scheduled" && (!person || r.appointment.collectorId===person));
  const awaiting=samePoint.filter(r=>["new","quoted"].includes(r.state)).length;
  const appointments=agreed.map(r=>day(r.appointment.day)+" "+r.appointment.start+"–"+r.appointment.end).join(", ");
  const mark=agreed.length ? badge("Hẹn đặc biệt · "+appointments,"info") : awaiting ? badge(awaiting+" yêu cầu đặc biệt đang chờ","warn") : "";
  return [existing,mark].filter(Boolean).join(" · ");
}
function paymentMenu(bill,atDoor) {
  const cash=atDoor ? button("Tiền mặt","cash-receive",bill.id) : button("Nộp tiền mặt","resident-cash",bill.id);
  const qr=button(atDoor ? "Quét QR thanh toán" : "Quét QR","qr",bill.id,"secondary");
  show(atDoor ? "Thanh toán tại cửa" : "Chọn cách thanh toán",billHead(bill)+`<p class="note">${billName(bill)}</p>`,
    `<div class="actions special-select">${cash}${qr}</div>`);
}
function scheduleRows(h) {
  const current=data.route.stops[h.point];
  return row("Thứ Ba, 01/12/2026",slot(data),badge(...stopState[current]))+
    row("Thứ Năm, 03/12/2026","18:00 – 19:30")+row("Thứ Bảy, 05/12/2026","18:00 – 19:30");
}
function houseTicketRow(ticket,extra="") {
  return row(ticket.id+" · "+L.feedbackTopics[ticket.topic],
    [clock(ticket.at),ticket.note ? esc(ticket.note) : "",ticket.assignedTo ? operatorName(ticket.assignedTo) : ""].filter(Boolean).join(" · "),
    `<div class="pair">${badge(...ticketState[ticket.status])}${extra}</div>`);
}
function houseBill() {return L.billById(data,L.billRef(household,L.activePeriod));}


function residentHome() {
  const h=L.home(data,household);
  const location=L.point(h.point);
  const bill=houseBill();
  const payment=bill && L.paymentOf(data,bill.id);
  const done=data.route.stops[h.point]==="done";
  const next=done ? "Thứ Năm, 03/12" : "Thứ Ba, 01/12";
  const nextSlot=done ? "18:00 – 19:30" : slot(data);
  const unread=data.reminders.filter(n=>n.houseId===household && !n.readAt).length;
  const fee=bill ? `<div class="card-head"><h2>Phí rác kỳ ${periodText(bill.period)}</h2>${payment ? badge(paidStatus(payment)) : openBillBadge(bill)}</div>
      <p class="number">${amount(L.amountOf(bill))}</p><p class="sub">${payment ? labels[payment.method]+" · "+clock(payment.at) : "Hạn thanh toán "+day(bill.due)+" · "+bill.id}</p>
      ${payment ? maybeReceipt(payment) : residentPayment(bill,true)}`
    : `<h2>Phí rác kỳ ${periodText(L.activePeriod)}</h2><p class="empty">Hộ chưa có phiếu kỳ này.</p>
       ${actions(button("Xem lịch sử & hóa đơn","tab","history","secondary"))}`;
  return `<section class="hero">
    <div class="hero-copy"><p class="eyebrow">${esc(h.name)} · ${h.id}</p><h1>Lịch rác khu phố</h1><p>${esc(h.address)}</p>
      ${actions(button("Xem lịch thu gom","tab","schedule"))}</div>
    <div class="scene" role="img" aria-label="Khu phố xanh với hàng cây, vỉa hè sạch và khu dân cư"></div>
  </section>
  <div class="grid equal">
    <section class="card"><div class="card-head"><h2>Lượt thu gom kế tiếp</h2>${badge(next,"info")}</div>
      <p class="number">${nextSlot}</p><p class="sub">${location.name} · ${location.address}</p>
      ${data.route.changedAt && !done ? '<p class="note info">Điều phối đã cập nhật khung giờ cho lượt này.</p>' : ""}</section>
    <section class="card">${fee}</section>
  </div>
  ${unread && sections.resident.notifications ? `<section class="card section"><div class="card-head"><h2>${unread} thông báo chưa đọc</h2>${button("Xem thông báo","tab","notifications","secondary")}</div></section>` : ""}`;
}
function residentSchedule() {
  const h=L.home(data,household);
  const location=L.point(h.point);
  return title("Lịch thu gom",`${esc(h.name)} · ${location.name}, ${location.address}`) +
    `<section class="card"><h2>Các lượt thu trong tuần</h2>${scheduleRows(h)}</section>`;
}
function residentHistory() {
  const scope="resident-history", q=reviewQuery(scope,{period:"all",status:"all"});
  const records=data.bills.filter(b=>b.houseId===household), bills=queryBills(q,records);
  return title("Lịch sử thanh toán & hóa đơn",esc(L.home(data,household).name)+" · "+household)+
    `<section class="card"><h2>Các kỳ thu phí</h2>
    ${reviewBar(scope,q,[["period","Kỳ thu",allChoices(periodChoices(),"Tất cả kỳ")],["status","Trạng thái",allChoices(payerStatuses)]],records.length,bills.length,"Mã phiếu hoặc loại phí")}
    ${bills.length ? bills.map(b=>{
      const p=L.paymentOf(data,b.id);
      return row(billName(b)+" · "+amount(L.amountOf(b)),b.id+" · "+(p ? labels[p.method]+" · "+clock(p.at) : "Hạn "+day(b.due)),
        `<div class="pair">${p ? badge(paidStatus(p))+maybeReceipt(p) : openBillBadge(b)+residentPayment(b)}</div>`);
    }).join("") : noReviewMatches}</section>`;
}

function residentFeedback() {
  const tickets=data.tickets.filter(t=>t.houseId===household).slice().reverse();
  return title("Phản ánh thu gom",esc(L.home(data,household).name)+" · "+household)+
    `<section class="card"><div class="card-head"><h2>Phản ánh của hộ</h2>${button("Gửi phản ánh","report")}</div>
      ${tickets.length ? tickets.map(t=>houseTicketRow(t)).join("") : '<p class="empty">Bạn chưa gửi phản ánh nào.</p>'}</section>`;
}

function crewBillRow(b,p,showPeriod=true) {
  const h=L.home(data,b.houseId);
  const summary=[esc(b.householdAddress ?? h.address),b.id];
  if (showPeriod || b.specialId) summary.push(billName(b));
  if (p) summary.push(L.isSelfPayment(p) ? paymentMethod(p) : esc(paymentChannel(p)),clock(p.at));
  return row(esc(h.name)+" · "+h.id+" · "+amount(L.amountOf(b)),summary.join(" · "),
    p ? `<div class="pair">${paidMethodBadge(p)}${button("Xem phiếu thu","receipt",p.id,"secondary compact")}</div>`
      : button("Thanh toán","crew-pay",b.id));
}
function crewToday() {
  const c=L.collector(operator);
  const assigned=data.tickets.filter(t=>t.assignedTo===operator && t.status==="assigned");
  const complete=c.points.filter(id=>data.route.stops[id]==="done").length;
  const shiftBills=data.bills.filter(b=>{
    if (!L.canCollectBill(data,operator,b)) return false;
    if (!b.specialId) return b.period===L.activePeriod;
    const appointment=S.find(data,b.specialId)?.appointment;
    return appointment?.day===L.visitDay && appointment.collectorId===operator;
  }).map(b=>({b,p:L.paymentOf(data,b.id),point:b.servicePoint ?? L.home(data,b.houseId).point}));
  const paid=shiftBills.filter(({p})=>p).length;
  return title("Ca thu gom T03",c.name+" · "+day(L.visitDay)+" · "+slot(data))+
    group([stat("Phiếu đã thu",paid+"/"+shiftBills.length),stat("Điểm đã gom rác",complete+"/"+c.points.length),
      stat("Phản ánh cần xử lý",assigned.length)])+
    `<section class="card section"><div class="card-head"><h2>Thu phí trong ca · ${periodText(L.activePeriod)}</h2>
      ${button("Xem các kỳ thu","tab","collect","secondary compact")}</div>
      ${shiftBills.length ? c.points.map(id=>{
        const point=L.point(id), bills=shiftBills.filter(entry=>entry.point===id);
        return bills.length ? `<section class="shift-fee-point"><h3>${point.name} · ${point.address}</h3>
          ${bills.map(({b,p})=>crewBillRow(b,p,false)).join("")}</section>` : "";
      }).join("") : '<p class="empty">Ca này chưa có phiếu phí.</p>'}</section>
    <div class="grid section"><section class="card"><h2>Tiến độ gom rác</h2>${c.points.map(id=>{
      const p=L.point(id),state=data.route.stops[id];
      return row(p.name+" · "+p.address,routeSpecialLabel(id,operator,data.route.incidents[id] ? esc(data.route.incidents[id]) : ""),
        `<div class="pair">${badge(...stopState[state])}
          ${state!=="done" ? button("Ghi nhận đã gom rác","collect-stop",id,"secondary compact") : ""}
          ${state==="waiting" ? button("Báo sự cố","incident",id,"secondary compact") : ""}</div>`);
    }).join("")}</section>
    <section class="card"><h2>Phản ánh được giao</h2>
      ${assigned.length ? assigned.map(t=>houseTicketRow(t,button("Đã xử lý","resolve",t.id,"compact"))).join("") : '<p class="empty">Chưa có phản ánh được giao.</p>'}</section></div>`;
}
function crewCollect() {
  const scope="crew-collect", q=reviewQuery(scope,{period:L.activePeriod,status:"all"});
  const c=L.collector(operator);
  const records=data.bills.filter(b=>L.canCollectBill(data,operator,b)), bills=queryBills(q,records);
  return title("Thu phí tại cửa",c.name+" · Tuyến T03")+
    `<section class="card"><h2>Phiếu phí trong tuyến</h2>
    ${reviewBar(scope,q,[["period","Kỳ thu",allChoices(periodChoices(),"Tất cả kỳ")],["status","Trạng thái",allChoices(payerStatuses)]],records.length,bills.length,"Mã hộ, tên, địa chỉ hoặc mã phiếu")}
    ${bills.length ? bills.map(b=>crewBillRow(b,L.paymentOf(data,b.id))).join("") : noReviewMatches}</section>`;
}

function dispatchRoute() {
  const scope="dispatch-route", q=reviewQuery(scope,{status:"all"});
  const points=L.points.filter(p=>matchesChoice(data.route.stops[p.id],q.status) && matchesSearch(q.search,p.id,p.name,p.address,data.route.incidents[p.id]));
  return title("Điều phối tuyến T03",day(L.visitDay)+" · Khu phố Nắng Mới")+
    `<section class="card"><div class="card-head"><h2>${slot(data)}</h2>${button("Đổi khung giờ","change-route","","secondary")}</div>
    ${reviewBar(scope,q,[["status","Trạng thái",allChoices(Object.entries(stopState).map(([key,[label]])=>[key,label]))]],L.points.length,points.length,"Mã điểm, tên điểm hoặc địa chỉ")}
    ${points.length ? points.map(p=>row(p.name+" · "+p.address,routeSpecialLabel(p.id,null,data.route.incidents[p.id] ? esc(data.route.incidents[p.id]) : "Tổ T03"),
      `<div class="pair">${badge(...stopState[data.route.stops[p.id]])}${data.route.stops[p.id]==="issue" ? button("Yêu cầu quay lại","retry-stop",p.id,"secondary compact") : ""}</div>`)).join("") : noReviewMatches}</section>`;
}
function dispatchQueue() {
  const scope="dispatch-queue", q=reviewQuery(scope,{status:"all",collector:"all"});
  const tickets=data.tickets.slice().reverse().filter(t=>matchesChoice(t.status,q.status) &&
    matchesChoice(t.assignedTo ?? "unassigned",q.collector) &&
    matchesHouse(q.search,L.home(data,t.houseId),t.id,t.note,L.feedbackTopics[t.topic],t.assignedTo ? operatorName(t.assignedTo) : ""));
  return title("Phân công phản ánh",day(L.visitDay)+" · Khu phố Nắng Mới")+
    `<section class="card"><h2>Phản ánh hộ dân</h2>
    ${reviewBar(scope,q,[["status","Trạng thái",allChoices(Object.entries(ticketState).map(([key,[label]])=>[key,label]))],
      ["collector","Người xử lý",allChoices([["unassigned","Chưa phân công"],...collectorChoices()])]],data.tickets.length,tickets.length,"Mã phản ánh, hộ hoặc nội dung")}
    ${tickets.length ? tickets.map(t=>houseTicketRow(t,t.status==="new" ? button("Giao người xử lý","assign",t.id) : "")).join("") : noReviewMatches}</section>`;
}
function queryBills(q,records=data.bills) {
  return records.filter(b=>{
    const p=L.paymentOf(data,b.id);
    const collector=p ? p.collectorId ?? (L.isSelfPayment(p) ? "self" : "unknown") : "";
    return matchesChoice(b.period,q.period) && matchesPayment(p,q) &&
      matchesChoice(collector,q.collector) && matchesBillStatus(b,p,q.status) && matchesBillSearch(q.search,b,p);
  });
}

function officeOverview() {
  const bills=queryBills({period:L.activePeriod,method:"all",search:""});
  const paid=bills.map(b=>L.paymentOf(data,b.id)).filter(Boolean);
  const qr=paid.filter(p=>p.method==="qr");
  const wallet=paid.filter(p=>p.method==="wallet");
  const cash=paid.filter(p=>p.method==="cash");
  const cashToVerify=cash.filter(p=>L.reconciliation(data,p).state==="review").length;
  const total=bills.reduce((sum,b)=>sum+L.amountOf(b),0);
  const cleared=paid.filter(p=>L.reconciliation(data,p).state==="cleared");
  const people=peopleForCash();
  const unhanded=people.reduce((sum,id)=>sum+L.cashSummary(data,id).remaining,0);
  return title("Thu phí & đối soát","Kế toán · Tuyến T03 · Kỳ "+periodText(L.activePeriod))+
    group([stat("Phát sinh kỳ này",amount(total)),stat("Hộ đã trả",amount(L.totalPayments(paid))),
      stat("Còn phải thu",amount(total-L.totalPayments(paid))),stat("Đã gạch nợ kỳ này",amount(L.totalPayments(cleared)))])+
    `<div class="grid equal section"><section class="card"><h2>Thu theo hình thức · Kỳ hiện tại</h2>
      ${row("QR ngân hàng mô phỏng",qr.length+" phiếu đã gạch nợ",`<strong>${amount(L.totalPayments(qr))}</strong>`)}
      ${wallet.length ? row(labels.wallet,wallet.length+" phiếu đã gạch nợ",`<strong>${amount(L.totalPayments(wallet))}</strong>`) : ""}
      ${row("Tiền mặt",cash.length+" phiếu đã ghi nhận"+(cashToVerify ? " · "+cashToVerify+" chờ đối chiếu" : ""),`<strong>${amount(L.totalPayments(cash))}</strong>`)}
      ${actions(button("Mở sổ thu","tab","ledger","secondary"))}</section>
      <section class="card"><h2>Tiền mặt còn phải nộp · Toàn bộ kỳ</h2>
      <p class="number">${amount(unhanded)}</p><p class="sub">${people.filter(id=>L.cashSummary(data,id).remaining>0).length} người còn phải nộp</p>
      ${actions(button("Xem theo người thu","tab","handover"))}</section></div>`;
}
function officeLedger() {
  const scope="office-ledger", q=reviewQuery(scope,{period:L.activePeriod,method:"all",channel:"all",status:"all",collector:"all"});
  const bills=queryBills(q);
  return title("Sổ thu & đối soát","Tra theo hộ, mã phiếu phí, giao dịch hoặc người thu")+
    `<section class="card"><div class="card-head"><h2>Các phiếu phí</h2>${button("Lập kỳ thu","issue-period","","secondary")}</div>
    ${reviewBar(scope,q,[["period","Kỳ thu",allChoices(periodChoices(),"Tất cả kỳ")],["method","Hình thức",allChoices(paymentMethodChoices())],
      ["channel","Kênh thanh toán",allChoices(paymentChannelChoices())],
      ["status","Trạng thái",allChoices([...payerStatuses,["review",paymentState.review[0]],...reconcileStatuses])],
      ["collector","Người thu",allChoices([["self","Hộ tự thanh toán"],["unknown","Chưa xác định"],...collectorChoices()])]],data.bills.length,bills.length,"Mã hộ, phiếu, giao dịch hoặc người thu")}
    ${bills.length ? `<div class="table-wrap"><table class="ledger"><thead><tr><th scope="col">Hộ và phiếu</th><th scope="col">Số tiền</th><th scope="col">Hình thức &amp; kênh</th><th scope="col">Thời điểm ghi nhận</th><th scope="col">Người thu</th><th scope="col">Đối soát</th></tr></thead>
    <tbody>${bills.map(b=>{
      const p=L.paymentOf(data,b.id), rec=L.reconciliation(data,p), h=L.home(data,b.houseId);
      return `<tr><td><strong>${esc(h.name)} · ${h.id}</strong><br><button class="text-button" data-op="audit" data-id="${b.id}">${b.id}</button>${b.specialId ? '<br><small>Thu gom cồng kềnh</small>' : ""}</td>
        <td><strong>${amount(L.amountOf(b))}</strong></td><td>${p ? `<strong>${paymentMethod(p)}</strong><br><small class="sub">${esc(paymentChannel(p))}</small>` : "Chưa trả"}</td><td>${p ? clock(p.at) : "—"}</td>
        <td>${p ? paymentCollector(p) : "—"}</td><td>${p ? badge(...paymentState[rec.state]) : openBillBadge(b)}</td></tr>`;
    }).join("")}</tbody></table></div>` : noReviewMatches}</section>`;
}

function peopleForCash() {
  return [...L.collectors.map(c=>c.id), ...(data.payments.some(p=>L.isCollectedCash(p) && !p.collectorId) ? [null] : [])];
}
function cashItems(value) {
  return value.map(p=>{
    const b=L.billById(data,p.billId);
    return row(esc(L.home(data,b.houseId).name)+" · "+b.id,periodText(b.period)+" · "+clock(p.at),
      `<div class="pair"><strong>${amount(p.amount)}</strong>${badge(...paymentState[L.reconciliation(data,p).state])}</div>`);
  }).join("");
}
function cashCard(id, canSettle) {
  const summary=L.cashSummary(data,id);
  const loose=L.cashLoose(data,id);
  const name=operatorName(id);
  const notable=summary.batches.slice().reverse();
  return `<section class="card cash-person"><div><div><h2>${name}</h2><p class="small sub">${id ?? "Dữ liệu từ bản trước"}${id ? " · Tuyến T03" : ""}</p></div>
      ${summary.remaining ? badge("Cần nộp","warn") : badge("Đã nộp đủ")}</div>
    <div><span class="small sub">Còn phải nộp</span><p class="number">${amount(summary.remaining)}</p></div>
    ${detail([["Tổng tiền mặt đã thu",amount(summary.collected)],["Kế toán thực nhận",amount(summary.received)]])}
    ${loose.length ? `<div class="note">Chưa lập lô · ${loose.length} phiếu · ${amount(L.totalPayments(loose))}</div>
      ${canSettle ? actions(button("Nhận tiền & lập lô","new-batch",id ?? "legacy")) : ""}` : ""}
    ${notable.map(batch=>{
      const owed=batch.expected-L.deposited(batch);
      return row(batch.id+" · "+(owed ? "Còn thiếu "+amount(owed) : "Đã chốt"),batch.paymentIds.length+" phiếu · Đã nhận "+amount(L.deposited(batch)),
        `<div class="pair">${button("Xem lô","inspect-batch",batch.id,"secondary compact")}
          ${owed && canSettle ? button("Nhận bổ sung","complete-batch",batch.id,"compact") : ""}</div>`);
    }).join("")}</section>`;
}
function officeHandover() {
  const scope="office-handover", q=reviewQuery(scope,{status:"all"});
  const people=peopleForCash();
  const shown=people.filter(id=>{
    const remaining=L.cashSummary(data,id).remaining;
    return matchesSearch(q.search,id,operatorName(id)) && matchesChoice(remaining>0 ? "owing" : "settled",q.status);
  });
  return title("Bàn giao tiền mặt","Theo từng người thu · Số còn phải nộp tính trên mọi kỳ")+
    `<section class="card">${reviewBar(scope,q,[["status","Trạng thái bàn giao",allChoices([["owing","Cần nộp"],["settled","Đã nộp đủ"]])]],people.length,shown.length,"Mã hoặc tên người thu")}</section>
    <div class="grid equal section">${shown.length ? shown.map(id=>cashCard(id,true)).join("") : noReviewMatches}</div>`;
}
function crewCash() {
  const scope="crew-cash", q=reviewQuery(scope,{period:"all",status:"all"});
  const summary=L.cashSummary(data,operator), records=summary.payments.slice().reverse();
  const shown=records.filter(p=>{
    const b=L.billById(data,p.billId);
    return matchesChoice(b.period,q.period) && matchesBillStatus(b,p,q.status) && matchesBillSearch(q.search,b,p);
  });
  return title("Tiền mặt của tôi",operatorName(operator)+" · Tuyến T03")+
    `<div class="grid">${cashCard(operator,false)}<section class="card"><h2>Phiếu đã thu tiền mặt</h2>
    ${reviewBar(scope,q,[["period","Kỳ thu",allChoices(periodChoices(),"Tất cả kỳ")],["status","Đối soát",allChoices(reconcileStatuses)]],records.length,shown.length,"Mã hoặc tên hộ, mã phiếu")}
    ${shown.length ? cashItems(shown) : noReviewMatches}</section></div>`;
}

const views = {
  resident:{home:residentHome,schedule:residentSchedule,history:residentHistory,feedback:residentFeedback},
  crew:{today:crewToday,collect:crewCollect,cash:crewCash},
  dispatch:{routes:dispatchRoute,queue:dispatchQueue},
  office:{overview:officeOverview,ledger:officeLedger,handover:officeHandover},
};

function show(name,body,buttons="") {
  sheet.innerHTML=`<div class="card-head"><h2 id="sheet-title">${name}</h2><button aria-label="Đóng" type="button" class="close" data-op="close">×</button></div>${body}${buttons}`;
  if (!sheet.open) sheet.showModal();
}
function confirmForm(name,body,label,ids={}) {
  const attrs=Object.entries(ids).map(([key,value])=>`data-${key}="${esc(value)}"`).join(" ");
  return `<form data-form="${name}" ${attrs}>${body}<p class="form-error" data-error role="alert"></p><div class="actions"><button class="btn" type="submit">${label}</button></div></form>`;
}
function toast(message) {
  clearTimeout(toastTimer);
  notice.textContent=message;
  toastTimer=setTimeout(()=>{notice.textContent="";},3300);
}
async function mutate(task,message) {
  const transaction=()=>{
    let latest, writable=true;
    try { latest=loadData(); } catch { latest=data; writable=false; }
    const result=task(latest,new Date().toISOString());
    if (writable) {
      try {localStorage.setItem(storage,JSON.stringify(latest));}
      catch (error) {throw new Error(error.name==="QuotaExceededError" ? "Bộ nhớ bản dùng thử đã đầy. Vui lòng thử lại với ảnh nhẹ hơn hoặc bỏ ảnh." : "Trình duyệt chưa lưu được thay đổi.");}
    }
    data=latest;
    return result;
  };
  const run=()=>globalThis.navigator?.locks ? navigator.locks.request(storage,transaction) : transaction();
  const result=await run();
  sheet.close();
  render();
  toast(typeof message==="function" ? message(result) : message);
  return result;
}
function visibleBill(id) {
  const b=L.billById(data,id);
  if (!b) return undefined;
  if (role==="crew" && L.canCollectBill(data,operator,b)) return b;
  if (role==="resident" && household===b.houseId) return b;
  if (role==="office" || role==="admin") return b;
  return undefined;
}
function showDoc(paymentId, invoice) {
  const p=L.paymentById(data,paymentId);
  const b=p && visibleBill(p.billId);
  if (!b) return;
  const heading=invoice ? "Hóa đơn minh họa" : "Phiếu thu";
  const documentId=invoice ? "HD-"+b.id.slice(3) : p.id;
  show(heading,`<article class="receipt"><p class="small sub">Khu phố Nắng Mới · Đơn vị minh họa</p><h2>${heading} ${documentId}</h2>
    <p class="number">${amount(p.amount)}</p>
    ${billHead(b)}${billLines(b)}
    ${detail([[paymentTimeLabel(p),clock(p.at)],["Hình thức",paymentMethod(p)],["Kênh thanh toán",esc(paymentChannel(p))],["Mã giao dịch",p.id],["Trạng thái hộ",paidStatus(p)],
      ...(L.isSelfCash(p) ? [["Đối soát tiền mặt",badge(...paymentState[L.reconciliation(data,p).state])]] : [])])}
    <p class="note">Chứng từ dùng thử · Dữ liệu mô phỏng.</p></article>`,
    actions(button("In / lưu PDF","print","","secondary")));
}
function drawQR(canvas,payload) {
  const grid=globalThis.qrGrid(payload);
  const quiet=4, size=6, width=(grid.length+quiet*2)*size;
  canvas.width=width;canvas.height=width;
  const c=canvas.getContext("2d");
  c.fillStyle="#fff";c.fillRect(0,0,width,width);
  c.fillStyle="#111";
  grid.forEach((row,y)=>row.forEach((black,x)=>{if (black) c.fillRect((x+quiet)*size,(y+quiet)*size,size,size);}));
}
function qrPayload(bill, person) {
  if (location.protocol==="https:") {
    const link=new URL(location.origin+location.pathname);
    link.searchParams.set("pay",bill.id);
    if (person) link.searchParams.set("by",person);
    return link.href;
  }
  return ["RDL-DEMO",bill.id,L.amountOf(bill),"VND",person ?? "TU-TRA"].join("|");
}
function qrPanel(bill,person,landed=false) {
  const paid=L.paymentOf(data,bill.id);
  if (paid) {showDoc(paid.id,false);return;}
  previewAction={billId:bill.id,person};
  sheet.dataset.preview="qr";
  show(landed ? "Xác nhận khoản QR mô phỏng" : "Quét mã QR theo phiếu phí",`
    ${billHead(bill)}
    ${landed ? "" : `<div class="qr-frame"><canvas id="pay-qr" aria-label="QR mô phỏng cho phiếu ${bill.id}" role="img"></canvas>
      <p class="small sub">Nội dung đối chiếu ${bill.id}</p></div>`}
    <p class="note info">QR mô phỏng · ${person ? "Hiện mã tại cửa bởi "+operatorName(person) : "Hộ tự thanh toán"}.</p>
    <p class="note">${location.protocol==="https:" ? "Quét mã bằng camera để mở trang thanh toán mẫu. Dữ liệu dùng thử lưu theo trình duyệt." : "Quét bằng camera để đọc mã tham chiếu mẫu. Bấm xác nhận để thử luồng gạch nợ."}</p>`,
    actions(button("Xác nhận giao dịch QR mô phỏng","confirm-qr")));
  const canvas=sheet.querySelector("#pay-qr");
  if (canvas) drawQR(canvas,qrPayload(bill,person));
}
function batchInfo(batch) {
  return detail([["Người bàn giao",operatorName(batch.collectorId)],["Mã lô",batch.id],
    ["Số phải nộp",amount(batch.expected)],["Đã nhận",amount(L.deposited(batch))],["Còn thiếu",amount(batch.expected-L.deposited(batch))]])+
    batch.deposits.map(record=>row(amount(record.amount)+" · "+record.actor,clock(record.at)+(record.note ? " · "+esc(record.note) : ""))).join("");
}
function batchForm(id,payments,batch) {
  const expected=batch ? batch.expected-L.deposited(batch) : L.totalPayments(payments);
  if (expected<=0) return;
  show(batch ? "Nhận tiền bổ sung" : "Nhận tiền & lập lô",detail([
    ["Người bàn giao",operatorName(id)],["Số cần nhận",amount(expected)],["Số phiếu",payments.length],
  ])+`<div class="note">${payments.map(p=>p.billId).join(" · ")}</div>`+
    confirmForm("post-deposit",`<label for="received">Số thực nhận (đ)</label><input type="number" id="received" name="received" min="1" max="${expected}" step="1" required value="${expected}">
    <label for="deposit-note">Ghi chú</label><textarea id="deposit-note" name="deposit-note" maxlength="200" placeholder="Nhập lý do nếu số thực nhận thấp hơn số phải nộp"></textarea>`,
    "Xác nhận số thực nhận",{collector:id ?? "legacy",batch:batch?.id ?? "",payments:payments.map(p=>p.id).join(",")}));
}
const commands = {
  "clear-review"(scope) {reviewCriteria.delete(scope);render();},
  tab(id) { if (Object.hasOwn(sections[role],id)) go(id); },
  close() {sheet.close();},
  print() {if(sheet.open) window.print();},
  reset() {show("Đặt lại dữ liệu dùng thử","<p class='note'>Các thao tác trong bản dùng thử trên trình duyệt này sẽ trở về dữ liệu ban đầu.</p>",actions(button("Đặt lại","confirm-reset")));},
  "confirm-reset"() {
    data=L.seed();
    try {localStorage.setItem(storage,JSON.stringify(data));} catch {}
    sheet.close();render();toast("Đã đặt lại dữ liệu.");
  },
  bill(id) {
    const b=visibleBill(id);
    if (b) show("Chi tiết phiếu phí",billHead(b)+billLines(b)+detail([["Hạn thanh toán",day(b.due)]]),
      role==="resident" && !L.paymentOf(data,b.id) ? residentPayment(b) : "");
  },
  qr(id) {
    if (!["resident","crew"].includes(role)) return;
    const b=visibleBill(id);
    if (b) qrPanel(b,role==="crew" ? operator : null);
  },
  async "confirm-qr"() {
    if (!previewAction || sheet.dataset.preview!=="qr") return;
    const {billId,person}=previewAction;
    const p=await mutate((d,at)=>L.recordPayment(d,billId,"qr",person,at),"Đã ghi nhận QR và gạch nợ đúng phiếu.");
    if (role==="resident") showDoc(p.id,false);
  },
  "resident-pay"(id) {
    const b=visibleBill(id);
    if (role!=="resident" || !b || L.paymentOf(data,id)) return;
    paymentMenu(b,false);
  },
  "resident-cash"(id) {
    const b=visibleBill(id);
    if (role!=="resident" || !b || L.paymentOf(data,id)) return;
    show("Nộp tiền mặt",billHead(b)+
      '<p class="note info">Sau khi đã nộp đủ tiền tại điểm thu của đơn vị, chọn <strong>Xác nhận đã nộp</strong> để ghi nhận và xem phiếu thu. Kế toán sẽ đối chiếu khoản tiền mặt.</p>',
      actions(button("Xác nhận đã nộp","confirm-resident-cash",b.id),button("Chọn cách khác","resident-pay",b.id,"secondary")));
  },
  async "confirm-resident-cash"(id) {
    if (role!=="resident" || !visibleBill(id)) return;
    const owner=household;
    const payment=await mutate((d,at)=>{
      const bill=L.billById(d,id);
      if (!bill || bill.houseId!==owner) throw new Error("Phiếu phí không hợp lệ.");
      return L.recordPayment(d,id,"cash",null,at);
    },"Đã ghi nhận tự thanh toán tiền mặt.");
    if (role==="resident" && household===owner) showDoc(payment.id,false);
  },
  "cash-receive"(id) {
    const b=visibleBill(id);
    if (role!=="crew" || !b || L.paymentOf(data,id)) return;
    show("Nhận tiền mặt tại cửa",billHead(b)+
      `<p class="note">Người thu ${operatorName(operator)}. Xác nhận sau khi đã nhận đủ tiền từ hộ.</p>`,
      actions(button("Xác nhận đã nhận đủ","confirm-cash",b.id)));
  },
  "confirm-cash"(id) {
    if (role!=="crew" || !visibleBill(id)) return;
    return mutate((d,at)=>L.recordPayment(d,id,"cash",operator,at),"Hộ đã trả. Tiền mặt vào sổ bàn giao của người thu.");
  },
  receipt(id) {showDoc(id,false);},
  invoice(id) {showDoc(id,true);},
  "issue-period"() {
    if (role!=="office" && role!=="admin") return;
    show("Lập phiếu phí theo kỳ",`<p class="note">Tạo phiếu cho tất cả hộ. Hộ có phí riêng sẽ dùng mức phí đã đặt.</p>`+confirmForm("issue",
      `<label for="issue-period">Tháng thu</label><input id="issue-period" name="issue-period" type="month" placeholder="YYYY-MM" required>
      <label for="issue-due">Hạn đóng</label><input id="issue-due" name="issue-due" type="date" required>
      <label for="issue-fee">Mức thu mặc định mỗi hộ (đ)</label><input id="issue-fee" name="issue-fee" type="number" min="1" step="1" value="45000" required>`,"Tạo phiếu phí"));
  },
  audit(id) {
    if (role!=="office") return;
    const b=visibleBill(id);
    if (!b) return;
    const p=L.paymentOf(data,id), rec=L.reconciliation(data,p);
    const audit=p ? detail([["Mã giao dịch",p.id],["Hình thức",paymentMethod(p)],["Kênh thanh toán",esc(paymentChannel(p))],
      ["Người thu",paymentCollector(p)],[paymentTimeLabel(p),clock(p.at)],
      ["Trạng thái hộ",paidStatus(p)],["Đối soát",badge(...paymentState[rec.state])],["Gạch nợ lúc",rec.at ? clock(rec.at) : "—"],
      ["Lô bàn giao",rec.batch?.id ?? "—"]]) : '<p class="note">Hộ chưa thanh toán phiếu này.</p>';
    const verify=rec.state==="review"
      ? '<p class="note">Chỉ xác nhận sau khi kiểm tra đã nhận đủ tiền mặt cho phiếu này.</p>'+
        actions(button("Xác nhận đã đối chiếu","verify-self-cash",b.id))
      : "";
    show("Tra soát phiếu phí",billHead(b)+audit+verify,p ? maybeReceipt(p) : "");
  },
  async "verify-self-cash"(id) {
    if (role!=="office") return;
    await mutate((d,at)=>L.verifySelfCash(d,id,at),"Đã đối chiếu tiền mặt và gạch nợ đúng phiếu.");
    if (role==="office") commands.audit(id);
  },
  "new-batch"(arg) {
    if (role!=="office") return;
    const id=arg==="legacy" ? null : arg;
    batchForm(id,L.cashLoose(data,id),null);
  },
  "complete-batch"(id) {
    if (role!=="office") return;
    const batch=L.batchOfId(data,id);
    if (batch) batchForm(batch.collectorId,batch.paymentIds.map(p=>L.paymentById(data,p)),batch);
  },
  "inspect-batch"(id) {
    const batch=L.batchOfId(data,id);
    if (batch && (role==="office" || (role==="crew" && batch.collectorId===operator))) {
      show("Chi tiết lô bàn giao",batchInfo(batch)+cashItems(batch.paymentIds.map(p=>L.paymentById(data,p))));
    }
  },
  report() {
    if (role!=="resident") return;
    show("Gửi phản ánh thu gom",confirmForm("report",
      `<label for="topic">Vấn đề gặp phải</label>${select("topic",L.feedbackTopics.map((name,i)=>[String(i),name]),"0")}
      <label for="report-note">Ghi chú</label><textarea id="report-note" name="report-note" maxlength="180"></textarea>`,"Gửi điều phối"));
  },
  assign(id) {
    if (role!=="dispatch") return;
    const ticket=data.tickets.find(t=>t.id===id && t.status==="new");
    if (!ticket) return;
    const people=L.collectors.filter(c=>L.allows(data,c.id,ticket.houseId));
    show("Giao người xử lý",`<p class="note">${ticket.id} · ${esc(L.home(data,ticket.houseId).name)}</p>`+confirmForm("assign",
      `<label for="assigned">Nhân viên phụ trách điểm thu</label>${select("assigned",people.map(p=>[p.id,p.name]),people[0]?.id)}`,"Xác nhận phân công",{id}));
  },
  resolve(id) {
    if (role!=="crew") return;
    return mutate((d,at)=>{
      const t=d.tickets.find(t=>t.id===id && t.assignedTo===operator && t.status==="assigned");
      if (!t) throw new Error("Phản ánh đã thay đổi.");
      t.status="resolved";
      t.events.push({at,operator,status:"resolved"});
    },"Đã cập nhật kết quả cho hộ dân.");
  },
  "collect-stop"(id) {
    if (role!=="crew" || !L.collector(operator).points.includes(id)) return;
    return mutate(d=>{
      d.route.stops[id]="done";delete d.route.incidents[id];
    },"Đã ghi nhận gom rác tại "+L.point(id).name+".");
  },
  incident(id) {
    if (role!=="crew" || !L.collector(operator).points.includes(id)) return;
    show("Báo sự cố tại điểm thu",confirmForm("incident",
      `<label for="incident-reason">Lý do</label>${select("incident-reason",L.incidentTypes.map((name,i)=>[String(i),name]),"0")}`,"Gửi điều phối",{id}));
  },
  "retry-stop"(id) {
    if (role!=="dispatch") return;
    return mutate(d=>{
      if (d.route.stops[id]!=="issue") throw new Error("Điểm thu đã được cập nhật.");
      d.route.stops[id]="waiting";delete d.route.incidents[id];
    },"Đã đưa điểm này về danh sách cần thu.");
  },
  "change-route"() {
    if (role!=="dispatch") return;
    show("Đổi giờ tuyến T03",confirmForm("route",
      `<div class="grid equal"><div><label for="route-start">Bắt đầu</label><input id="route-start" name="route-start" type="time" value="${data.route.start}" required></div>
        <div><label for="route-end">Kết thúc</label><input id="route-end" name="route-end" type="time" value="${data.route.end}" required></div></div>`,"Lưu lịch mới"));
  },
};
const forms = {
  async issue(form,fields) {
    if (role!=="office") return;
    const period=fields.get("issue-period");
    await mutate(d=>L.issuePeriod(d,period,fields.get("issue-due"),Number(fields.get("issue-fee"))),
      count=>"Đã lập "+count+" phiếu phí kỳ "+periodText(period)+".");
    reviewCriteria.set("office-ledger",{period});
    render();
  },
  "review-filter":applyReview,
  "post-deposit"(form,fields) {
    if (role!=="office") return;
    const {collector,batch,payments}=form.dataset;
    const receipt={collectorId:collector==="legacy" ? null : collector,batchId:batch || null,paymentIds:payments.split(","),
      amount:Number(fields.get("received")),note:String(fields.get("deposit-note")).slice(0,200)};
    return mutate((d,at)=>L.receiveCash(d,receipt,at),result=>L.deposited(result)===result.expected ? result.id+" đã chốt và gạch nợ." : result.id+" đã ghi nhận thực nhận, còn thiếu tiền.");
  },
  report(form,fields) {
    if (role!=="resident") return;
    const topic=Number(fields.get("topic"));
    const note=String(fields.get("report-note")).trim().slice(0,180);
    if (!L.feedbackTopics[topic]) return;
    return mutate((d,at)=>{
      const number=Math.max(0,...d.tickets.map(t=>Number(t.id.split("-").at(-1)) || 0))+1;
      d.tickets.push({id:"PA-"+String(number).padStart(3,"0"),houseId:household,topic,note,status:"new",assignedTo:null,events:[],at});
    },"Đã gửi phản ánh cho điều phối.");
  },
  assign(form,fields) {
    if (role!=="dispatch") return;
    const person=fields.get("assigned");
    return mutate((d,at)=>{
      const t=d.tickets.find(t=>t.id===form.dataset.id && t.status==="new");
      if (!t || !L.allows(d,person,t.houseId)) throw new Error("Phân công không hợp lệ.");
      t.status="assigned";t.assignedTo=person;t.events.push({at,operator:person,status:"assigned"});
    },"Đã giao phản ánh cho "+operatorName(person)+".");
  },
  incident(form,fields) {
    if (role!=="crew") return;
    const reason=L.incidentTypes[Number(fields.get("incident-reason"))], id=form.dataset.id;
    return mutate(d=>{
      if (!reason || !L.collector(operator).points.includes(id) || d.route.stops[id]!=="waiting") throw new Error("Điểm thu đã được cập nhật.");
      d.route.stops[id]="issue";d.route.incidents[id]=reason;
    },"Điều phối đã nhận sự cố.");
  },
  route(form,fields) {
    if (role!=="dispatch") return;
    const start=fields.get("route-start"), end=fields.get("route-end");
    if (!start || !end || start>=end) throw new Error("Giờ kết thúc phải sau giờ bắt đầu.");
    return mutate((d,at)=>Object.assign(d.route,{start,end,changedAt:at}),"Đã cập nhật lịch cho hộ dân và tổ thu gom.");
  },
};

document.addEventListener("click",async event=>{
  const control=event.target.closest("button[data-op]");
  if (!control || !Object.hasOwn(commands,control.dataset.op)) return;
  control.disabled=true;
  try {await commands[control.dataset.op](control.dataset.id);}
  catch (error) {toast(error.message);}
  finally {control.disabled=false;}
});
document.addEventListener("submit",async event=>{
  const form=event.target;
  if (!Object.hasOwn(forms,form.dataset.form)) return;
  event.preventDefault();
  const submit=form.querySelector('button[type="submit"]');
  submit.disabled=true;
  try {await forms[form.dataset.form](form,new FormData(form));}
  catch (error) {
    const target=form.querySelector("[data-error]");
    if (target) target.textContent=error.message; else toast(error.message);
  }
  finally {submit.disabled=false;}
});
document.addEventListener("change",event=>{
  const {id,value}=event.target;
  if (id==="role" && Object.hasOwn(sections,value)) move(value);
  if (id==="household" && L.home(data,value)) {household=value;render();}
  if (id==="operator" && L.collector(value)) {operator=value;render();}
  const form=event.target.form;
  if (event.target.tagName==="SELECT" && form?.dataset.form==="review-filter") {
    applyReview(form,new FormData(form));
    document.getElementById(id)?.focus({preventScroll:true});
  }
});
window.addEventListener("storage",event=>{
  if (event.key!==storage) return;
  try {data=loadData();} catch {return;}
  sheet.close();render();
});
sheet.addEventListener("close",()=>{
  if (!sheet.open) {previewAction=null;delete sheet.dataset.preview;}
});
function openScannedQR() {
  const query=new URLSearchParams(location.search);
  const bill=L.billById(data,query.get("pay"));
  if (!bill) return;
  const by=query.get("by");
  const person=L.canCollectBill(data,by,bill) ? by : null;
  household=bill.houseId;
  render();
  qrPanel(bill,person,true);
}
render();
openScannedQR();
