"use strict";

const serviceKind={bulky:"Thu gom cồng kềnh",resale:"Đề nghị thu mua đồ cũ"};
const serviceState={
  new:["Mới · chờ xử lý","warn"],quoted:["Chờ hộ xác nhận","info"],
  scheduled:["Đã hẹn","info"],completed:["Đã hoàn tất",""],
  declined:["Hộ từ chối","neutral"],cancelled:["Đã hủy","neutral"],passed:["Tổ không thu mua","neutral"],
};
const unitType={ward:"Phường / xã",collector:"Đơn vị thu gom"};
const specialScope = () => role+"-special";

function localRequests() {
  const entries=S.requests(data);
  if (role==="resident") return entries.filter(r=>r.houseId===household);
  if (role==="crew") return entries.filter(r=>S.canVisit(r,operator));
  return entries;
}
function ownsRequest(r) {
  if (role==="resident") return r.houseId===household;
  if (role==="crew") return S.canVisit(r,operator);
  return ["dispatch","office","admin"].includes(role);
}
function specialActions(r) {
  const canQuote=(role==="dispatch" || (role==="crew" && r.kind==="resale")) && ["new","quoted"].includes(r.state);
  if (canQuote) return actions(
    button(r.appointment ? "Sửa đề nghị" : r.kind==="resale" ? "Đề nghị giá mua" : "Báo phí & hẹn", "special-quote",r.id),
    role==="crew" && r.state==="new" ? button("Không thu mua","special-pass",r.id,"secondary") : "");
  if (role==="resident" && r.state==="quoted") {
    return actions(button("Đồng ý & chốt lịch","special-respond",r.id),button("Từ chối đề nghị","special-decline",r.id,"secondary"));
  }
  if (role==="resident" && r.state==="new") {
    return actions(button("Hủy yêu cầu","special-withdraw",r.id,"secondary"));
  }
  if (role==="crew" && r.state==="scheduled" && r.appointment.collectorId===operator) {
    return actions(button(r.kind==="bulky" ? "Xác nhận đã thu gom" : "Xác nhận nhận đồ & đã trả tiền","special-finish",r.id));
  }
  const bill=r.billId && visibleBill(r.billId);
  if (bill && !L.paymentOf(data,bill.id)) {
    if (role==="resident") return residentPayment(bill);
    if (role==="crew") return actions(button("Thanh toán","crew-pay",bill.id));
  }
  const payment=bill && L.paymentOf(data,bill.id);
  return payment ? maybeReceipt(payment) : "";
}
function serviceDetail(r) {
  const h=L.home(data,r.houseId);
  const appointment=r.appointment;
  const proof=appointment ? `<h3>${r.kind==="bulky" ? "Báo phí dịch vụ" : "Đề nghị giá mua"}</h3>`+
    detail([[r.kind==="bulky" ? "Hộ trả" : "Hộ nhận",amount(appointment.amount)],
      ["Ngày hẹn",day(appointment.day)],["Giờ hẹn",appointment.start+" – "+appointment.end],
      ["Người phụ trách",operatorName(appointment.collectorId)]]) : "";
  const bill=r.billId && L.billById(data,r.billId);
  const quoteState=r.state==="quoted" ? '<p class="note info">Lịch được giữ sau khi hộ xác nhận đề nghị.</p>' : "";
  const payment=bill && L.paymentOf(data,bill.id);
  const collection=bill ? detail([["Phiếu phí riêng",bill.id],["Tình trạng thu phí",payment ? paidMethodBadge(payment) : openBillBadge(bill)],
    ...(payment ? [["Hình thức",paymentMethod(payment)],["Kênh thanh toán",esc(paymentChannel(payment))],[paymentTimeLabel(payment),clock(payment.at)]] : [])]) : "";
  const payout=r.paidOut ? detail([["Tiền đã chi mua đồ",amount(r.paidOut.amount)],["Người chi",operatorName(r.paidOut.operator)],["Thời điểm",clock(r.paidOut.at)]]) : "";
  return `<div class="special-view">${detail([["Yêu cầu",r.id],["Dịch vụ",serviceKind[r.kind]],["Trạng thái",badge(...serviceState[r.state])],
    ["Hộ",esc(h.name)+" · "+h.id],["Địa chỉ thu",esc(r.address)],
    ["Liên hệ",esc(r.contact)+" · "+esc(r.phone)]])}
    <h3>Mô tả</h3><p class="special-description">${esc(r.description)}</p>
    ${S.photoOK(r.photo) ? `<img class="special-photo" src="${r.photo}" alt="Ảnh món đồ trong yêu cầu ${r.id}">` : ""}
    ${proof}${quoteState}${collection}${payout}</div>`;
}
function renderSpecial() {
  const scope=specialScope(), q=reviewQuery(scope,{status:"pending",kind:"all",point:"all"});
  const records=localRequests();
  const rows=records.slice().reverse().filter(r=>{
    const h=L.home(data,r.houseId);
    const stateOk=q.status==="pending" ? S.pending(r) : matchesChoice(r.state,q.status);
    return stateOk && matchesChoice(r.kind,q.kind) && matchesChoice(r.point,q.point) &&
      matchesHouse(q.search,h,r.id,r.title,r.description,r.contact,r.phone,r.billId,serviceKind[r.kind],r.appointment?.collectorId,
        r.appointment ? operatorName(r.appointment.collectorId) : "");
  });
  const choices=[["status","Trạng thái",[["pending","Đang xử lý"],["all","Tất cả yêu cầu"],
    ...Object.entries(serviceState).map(([key,[label]])=>[key,label])]],["kind","Loại yêu cầu",allChoices(Object.entries(serviceKind))]];
  if (role!=="resident") choices.push(["point","Điểm thu gom",allChoices(pointChoices())]);
  const hotline=role==="resident" ? "Hẹn lấy đồ cồng kềnh hoặc hỏi tổ thu gom có nhận mua đồ cũ." :
    role==="crew" ? operatorName(operator)+" · Theo dõi các điểm có yêu cầu đặc biệt" : "Theo dõi báo phí, lịch hẹn và hoàn tất yêu cầu";
  const billed=rows.map(r=>r.billId && L.billById(data,r.billId)).filter(Boolean);
  const paid=billed.map(b=>L.paymentOf(data,b.id)).filter(Boolean);
  const payouts=rows.reduce((sum,r)=>sum+(r.paidOut?.amount ?? 0),0);
  const overview=role==="office" ? group([
    stat("Phí thu gom phát sinh",amount(billed.reduce((sum,b)=>sum+L.amountOf(b),0))),
    stat("Hộ đã trả",amount(L.totalPayments(paid))),
    stat("Đã chi mua đồ cũ",amount(payouts)),
  ]) : "";
  return title("Thu gom đặc biệt",hotline)+overview+
    `<section class="card ${overview ? "section" : ""}"><div class="card-head"><h2>Yêu cầu & lịch hẹn</h2>${role==="resident" ? button("Tạo yêu cầu","special-new") : ""}</div>
    ${reviewBar(scope,q,choices,records.length,rows.length,"Mã yêu cầu, hộ, món đồ hoặc liên hệ")}
    ${rows.length ? rows.map(r=>{
      const h=L.home(data,r.houseId);
      const a=r.appointment;
      const lines=[r.id,serviceKind[r.kind],esc(h.name),a ? day(a.day)+" · "+a.start+"–"+a.end : ""];
      return row(esc(r.title),lines.filter(Boolean).join(" · "),
        `<div class="pair">${badge(...serviceState[r.state])}${button("Xem yêu cầu","special-open",r.id,"secondary compact")}</div>`);
    }).join("") : noReviewMatches}</section>`;
}
function rolloutAdmin() {
  const scope="admin-rollout", q=reviewQuery(scope,{type:"all"});
  const records=data.rollout ?? [];
  const entries=records.slice().reverse().filter(entry=>matchesChoice(entry.type,q.type) &&
    matchesSearch(q.search,entry.id,entry.unit,entry.area,entry.person,entry.phone,unitType[entry.type]));
  return title("Triển khai địa phương","Gói dùng thử phần mềm miễn phí cho phường và đơn vị thu gom")+
    `<section class="card"><div class="card-head"><h2>Đơn vị đăng ký</h2>${button("Mở form đăng ký","rollout","", "secondary")}</div>
      ${reviewBar(scope,q,[["type","Loại đơn vị",allChoices(Object.entries(unitType))]],records.length,entries.length,"Đơn vị, địa bàn hoặc liên hệ")}
      ${entries.length ? entries.map(e=>row(esc(e.unit)+" · "+unitType[e.type],esc(e.area)+" · "+esc(e.person)+" · "+esc(e.phone),badge("Bản dùng thử","info"))).join("") : noReviewMatches}</section>`;
}
for (const key of Object.keys(sections)) {
  sections[key].special="Thu gom đặc biệt";
  views[key].special=renderSpecial;
}
sections.admin.rollout="Triển khai địa phương";
views.admin.rollout=rolloutAdmin;

function openSpecial(id) {
  const r=S.find(data,id);
  if (!r || !ownsRequest(r)) return;
  show(esc(r.title),serviceDetail(r),specialActions(r));
}
function restrictedRequest(id) {
  const r=S.find(data,id);
  return r && ownsRequest(r) ? r : null;
}
function formValue(fields,key) {return String(fields.get(key) ?? "");}
function requestField(fields) {
  return {kind:formValue(fields,"request-kind"),title:formValue(fields,"request-title"),
    description:formValue(fields,"request-description"),contact:formValue(fields,"request-contact"),phone:formValue(fields,"request-phone")};
}

async function compressPhoto(file) {
  if (!file?.size) return null;
  if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(file.type) || file.size>20*1024*1024) {
    throw new Error("Chọn ảnh JPEG, PNG hoặc WebP dưới 20 MB.");
  }
  const location=URL.createObjectURL(file);
  try {
    const img=new Image();
    await new Promise((resolve,reject)=>{
      img.onload=resolve;
      img.onerror=()=>reject(new Error("Không đọc được ảnh. Hãy chọn ảnh JPEG hoặc PNG."));
      img.src=location;
    });
    const canvas=document.createElement("canvas");
    const context=canvas.getContext("2d");
    for (const limit of [800,540,360]) {
      const scale=Math.min(1,limit/Math.max(img.naturalWidth,img.naturalHeight));
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      context.fillStyle="#fff";
      context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(img,0,0,canvas.width,canvas.height);
      const photo=canvas.toDataURL("image/jpeg",0.73);
      if (S.photoOK(photo)) return photo;
    }
    throw new Error("Ảnh còn quá lớn. Chọn ảnh nhẹ hơn hoặc bỏ ảnh.");
  } finally {
    URL.revokeObjectURL(location);
  }
}

Object.assign(commands,{
  "crew-pay"(id) {
    const b=visibleBill(id);
    if (role!=="crew" || !b || L.paymentOf(data,id)) return;
    paymentMenu(b,true);
  },
  "special-open":openSpecial,
  "special-new"() {
    if (role!=="resident") return;
    const h=L.home(data,household);
    show("Tạo yêu cầu đặc biệt",`<p class="note">${esc(h.name)} · ${esc(h.address)} · Chỉ sử dụng liên hệ và ảnh mẫu trên demo.</p>`+
      confirmForm("special-new",`
        <label for="request-kind">Loại yêu cầu</label>${select("request-kind",Object.entries(serviceKind),"bulky")}
        <label for="request-title">Món đồ</label><input id="request-title" name="request-title" required maxlength="85" placeholder="Ví dụ: Bộ salon cũ">
        <label for="request-description">Mô tả</label><textarea id="request-description" name="request-description" required maxlength="650" placeholder="Số món, kích thước, tầng lầu và lối vào nếu có"></textarea>
        <label for="request-contact">Tên người liên hệ</label><input id="request-contact" name="request-contact" required maxlength="100" placeholder="Tên liên hệ mẫu">
        <label for="request-phone">Điện thoại liên hệ</label><input id="request-phone" name="request-phone" type="tel" required maxlength="26" placeholder="0900000000">
        <label for="request-upload">Chọn ảnh có sẵn (tùy chọn)</label><input id="request-upload" name="request-upload" type="file" accept="image/*">
        <label for="request-camera">Chụp ảnh bằng điện thoại (tùy chọn)</label><input id="request-camera" name="request-camera" type="file" accept="image/*" capture="environment">
        <p class="small sub">Tối đa một ảnh. Nếu chọn cả hai, ảnh chụp được dùng.</p>`,
      "Gửi yêu cầu"));
  },
  "special-quote"(id) {
    const r=restrictedRequest(id);
    if (!r || !["new","quoted"].includes(r.state) || !(role==="dispatch" || (role==="crew" && r.kind==="resale"))) return;
    const a=r.appointment;
    const people=L.collectors.filter(p=>S.canVisit(r,p.id) && (role==="dispatch" || operator===p.id));
    show(r.kind==="bulky" ? "Báo phí và hẹn thu" : "Đề nghị giá mua và lịch lấy đồ",
      `<p class="note">${r.id} · ${esc(r.title)}</p>`+confirmForm("special-quote",`
        <label for="quote-amount">${r.kind==="bulky" ? "Phí thu gom (đ)" : "Giá mua trả cho hộ (đ)"}</label><input id="quote-amount" name="quote-amount" type="number" required min="1" max="100000000" value="${a?.amount ?? ""}">
        <label for="quote-operator">Nhân viên phụ trách</label>${select("quote-operator",people.map(p=>[p.id,p.name]),a?.collectorId ?? people[0]?.id)}
        <label for="quote-day">Ngày hẹn</label><input id="quote-day" name="quote-day" type="date" required min="${today()}" value="${a?.day ?? today()}">
        <div class="grid equal"><div><label for="quote-start">Bắt đầu</label><input id="quote-start" name="quote-start" type="time" value="${a?.start ?? data.route.start}" required></div>
          <div><label for="quote-end">Kết thúc</label><input id="quote-end" name="quote-end" type="time" value="${a?.end ?? data.route.end}" required></div></div>`,
      "Gửi đề nghị cho hộ",{id}));
  },
  "special-respond"(id) {
    if (role!=="resident" || !restrictedRequest(id)) return;
    const who=household;
    return mutate((d,at)=>S.respond(d,id,who,true,at),"Đã chốt lịch với tổ thu gom.");
  },
  "special-decline"(id) {
    if (role!=="resident" || !restrictedRequest(id)) return;
    const who=household;
    return mutate((d,at)=>S.respond(d,id,who,false,at),"Đã ghi nhận hộ từ chối đề nghị.");
  },
  "special-withdraw"(id) {
    if (role!=="resident" || !restrictedRequest(id)) return;
    const who=household;
    return mutate((d,at)=>S.withdraw(d,id,who,at),"Đã hủy yêu cầu.");
  },
  "special-pass"(id) {
    if (role!=="crew" || !restrictedRequest(id)) return;
    const person=operator;
    return mutate((d,at)=>S.pass(d,id,person,at),"Đã báo hộ rằng tổ không thu mua.");
  },
  "special-finish"(id) {
    const r=restrictedRequest(id);
    if (role!=="crew" || !r || r.state!=="scheduled" || r.appointment.collectorId!==operator) return;
    show(r.kind==="bulky" ? "Hoàn tất lượt thu gom" : "Hoàn tất thu mua",
      `<p class="note">${r.id} · ${esc(r.title)} · ${amount(r.appointment.amount)}</p><p class="note">${r.kind==="bulky" ? "Phiếu phí riêng sẽ được tạo sau khi xác nhận đã lấy đồ." : "Xác nhận sau khi đã nhận đồ và trả đúng số tiền đã chốt cho hộ. Khoản chi ghi riêng."}</p>`,
      actions(button("Xác nhận hoàn tất","special-complete",id)));
  },
  async "special-complete"(id) {
    if (role!=="crew" || !restrictedRequest(id)) return;
    const person=operator;
    await mutate((d,at)=>S.complete(d,id,person,today(at),at),
      r=>r.billId ? "Đã thu gom. Phiếu phí "+r.billId+" đã sẵn sàng." : "Đã ghi nhận khoản chi mua đồ.");
    const scope=specialScope();
    reviewCriteria.set(scope,{...reviewQuery(scope),status:"all"});
    render();
    openSpecial(id);
  },
  rollout() {
    show("Dành cho phường và đơn vị thu gom",
      '<p class="note info">Dùng thử phần mềm miễn phí để quản lý lịch, thu phí và yêu cầu của hộ dân.</p>'+
      '<p class="note">Kịch bản thí điểm Khánh Hòa: phối hợp với địa phương và đơn vị thu gom để thử lối vào tiện ích từ ECO.</p>'+
      confirmForm("rollout",`
        <label for="rollout-type">Loại đơn vị</label>${select("rollout-type",Object.entries(unitType),"ward")}
        <label for="rollout-unit">Tên đơn vị</label><input id="rollout-unit" name="rollout-unit" required maxlength="130">
        <label for="rollout-area">Địa bàn đề xuất</label><input id="rollout-area" name="rollout-area" required maxlength="120">
        <label for="rollout-person">Người liên hệ mẫu</label><input id="rollout-person" name="rollout-person" required maxlength="100">
        <label for="rollout-phone">Điện thoại mẫu</label><input id="rollout-phone" name="rollout-phone" type="tel" required maxlength="26">
        <p class="small sub">Đăng ký mẫu hiện trong mục Triển khai địa phương của Quản trị trên trình duyệt này.</p>`,
      "Lưu đăng ký dùng thử"));
  },
});
Object.assign(forms,{
  async "special-new"(form,fields) {
    if (role!=="resident") return;
    const owner=household;
    const values=requestField(fields);
    const photo=fields.get("request-camera");
    values.photo=await compressPhoto(photo?.size ? photo : fields.get("request-upload"));
    if (role!=="resident" || owner!==household) throw new Error("Đã đổi hộ. Vui lòng gửi lại yêu cầu.");
    return mutate((d,at)=>S.create(d,owner,values,at),r=>"Đã gửi "+r.id+" cho điều phối và tổ thu gom.");
  },
  "special-quote"(form,fields) {
    if (role!=="dispatch" && role!=="crew") return;
    const actor=role==="dispatch" ? "Điều phối" : operator;
    const input={collectorId:formValue(fields,"quote-operator"),amount:Number(fields.get("quote-amount")),
      day:formValue(fields,"quote-day"),start:formValue(fields,"quote-start"),end:formValue(fields,"quote-end")};
    return mutate((d,at)=>S.quote(d,form.dataset.id,input,today(at),at,actor),"Đã gửi đề nghị chờ hộ xác nhận.");
  },
  rollout(form,fields) {
    const values={type:formValue(fields,"rollout-type"),area:formValue(fields,"rollout-area"),
      unit:formValue(fields,"rollout-unit"),person:formValue(fields,"rollout-person"),phone:formValue(fields,"rollout-phone")};
    return mutate((d,at)=>S.register(d,values,at),"Đã lưu đăng ký mẫu để Quản trị theo dõi.");
  },
});
render();
