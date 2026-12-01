"use strict";

let adminPeriod=L.activePeriod;
let reminderFilter="all";
const adminStart=()=>role==="admin";
const openBills=()=>data.bills.filter(b=>!L.paymentOf(data,b.id));
const formString=(fields,key)=>String(fields.get(key) ?? "");
const adminPoints=()=>L.points.map(p=>[p.id,p.name+" · "+p.address]);

function adminHouseholds() {
  return title("Hồ sơ hộ dân","Quản trị · Khu phố Nắng Mới")+
    `<section class="card"><div class="card-head"><h2>${data.households.length} hộ trong tuyến T03</h2>${button("Thêm hộ dân","admin-home")}</div>
      ${data.households.map(h=>row(esc(h.name)+" · "+h.id,
        esc(h.address)+" · "+L.point(h.point).name+" · "+(h.fee===null ? "Dùng phí mặc định của kỳ" : "Phí riêng "+amount(h.fee)),
        button("Sửa hồ sơ & phí","admin-home",h.id,"secondary"))).join("")}</section>`;
}
function adminFees() {
  const months=Array.from(new Set([L.activePeriod,...periods()])).sort().reverse();
  return title("Biểu phí & kỳ thu","Phí riêng theo hộ được dùng khi lập kỳ mới. Phiếu chưa thanh toán có thể chỉnh riêng.")+
    `<section class="card"><div class="card-head"><h2>Phiếu phí theo hộ</h2>${button("Lập kỳ thu","issue-period")}</div>
    <div class="filters"><div><label for="admin-period">Kỳ thu</label>${select("admin-period",months.map(v=>[v,periodText(v)]),adminPeriod)}</div></div>
    ${data.households.map(h=>{
      const b=L.billById(data,L.billRef(h.id,adminPeriod)), p=b && L.paymentOf(data,b.id);
      return row(esc(h.name)+" · "+h.id,b ? b.id+" · Hạn "+day(b.due) : "Chưa có phiếu cho kỳ này",
        b ? `<div class="pair"><strong>${amount(L.amountOf(b))}</strong>${p ? badge("Đã thanh toán") : openBillBadge(b)+button("Chỉnh phí phiếu này","admin-fee",b.id,"secondary")}</div>`
          : button("Lập phiếu cho hộ","admin-issue-house",h.id,"secondary"));
    }).join("")}</section>`;
}
function adminReminders() {
  const pending=openBills();
  const past=pending.filter(b=>overdueDays(b)>0);
  const ready=past.filter(b=>!L.hasReminder(data,b.id,today()));
  const cutoff=pending.slice().sort((a,b)=>a.due.localeCompare(b.due));
  const rows=reminderFilter==="past" ? cutoff.filter(b=>overdueDays(b)>0) : cutoff;
  return title("Công nợ & nhắc phí","Quản trị · Thông báo gửi trong ứng dụng")+
    group([stat("Phiếu chưa trả",pending.length),stat("Tiền còn phải thu",amount(pending.reduce((sum,b)=>sum+L.amountOf(b),0))),
      stat("Phiếu quá hạn",past.length),stat("Nợ quá hạn",amount(past.reduce((sum,b)=>sum+L.amountOf(b),0)))])+
    `<section class="card section"><div class="card-head"><h2>Danh sách công nợ</h2>
      ${ready.length ? button("Nhắc các phiếu quá hạn","admin-remind-overdue") : ""}</div>
      <div class="filters"><div><label for="reminder-filter">Trạng thái</label>${select("reminder-filter",[["all","Tất cả chưa trả"],["past","Quá hạn"]],reminderFilter)}</div></div>
      ${rows.length ? rows.map(b=>{
        const h=L.home(data,b.houseId),sent=L.hasReminder(data,b.id,today());
        return row(esc(h.name)+" · "+b.id,"Hạn "+day(b.due)+" · "+h.id,
          `<div class="pair"><strong>${amount(L.amountOf(b))}</strong>${openBillBadge(b)}
            ${sent ? badge("Đã nhắc hôm nay","info") : button("Nhắc trong app","admin-remind",b.id,"secondary")}</div>`);
      }).join("") : '<p class="empty">Không có phiếu trong nhóm này.</p>'}</section>`;
}
function residentNotifications() {
  const items=data.reminders.filter(item=>item.houseId===household).slice().reverse();
  return title("Thông báo phí rác",esc(L.home(data,household).name)+" · "+household)+
    `<section class="card"><h2>Nhắc thanh toán</h2>${items.length ? items.map(item=>{
      const b=L.billById(data,item.billId), p=L.paymentOf(data,b.id);
      return row("Phí rác kỳ "+periodText(b.period)+" · "+b.id,
        clock(item.at)+" · "+amount(L.amountOf(b))+" · Hạn "+day(b.due),
        `<div class="pair">${p ? badge("Đã thanh toán") : openBillBadge(b)}
          ${!p ? button("Thanh toán","resident-pay",b.id,"compact") : ""}
          ${item.readAt ? "" : button("Đánh dấu đã đọc","read-reminder",item.id,"secondary compact")}</div>`);
    }).join("") : '<p class="empty">Chưa có thông báo nhắc phí.</p>'}</section>`;
}
sections.admin={households:"Hồ sơ hộ",fees:"Biểu phí & kỳ thu",reminders:"Công nợ & nhắc phí"};
sections.resident.notifications="Thông báo";
views.admin={households:adminHouseholds,fees:adminFees,reminders:adminReminders};
views.resident.notifications=residentNotifications;

Object.assign(commands,{
  "admin-home"(id) {
    if (!adminStart()) return;
    const h=id ? L.home(data,id) : null;
    if (id && !h) return;
    show(h ? "Sửa hồ sơ và phí riêng" : "Thêm hộ dân",
      '<p class="note">Nhập dữ liệu mẫu cho bản dùng thử. Phí riêng áp dụng cho các kỳ lập sau.</p>'+
      confirmForm("admin-house",`
        <label for="house-id">Mã hộ</label><input id="house-id" name="house-id" maxlength="9" placeholder="HG-030" value="${h?.id ?? ""}" ${h ? "readonly" : "required"}>
        <label for="house-name">Tên hộ</label><input id="house-name" name="house-name" maxlength="100" value="${esc(h?.name ?? "")}" required>
        <label for="house-address">Địa chỉ</label><input id="house-address" name="house-address" maxlength="180" value="${esc(h?.address ?? "")}" required>
        <label for="house-point">Điểm thu gom</label>${select("house-point",adminPoints(),h?.point ?? "D02")}
        <label for="house-fee">Mức phí riêng (đ)</label><input id="house-fee" name="house-fee" type="number" min="1" step="1" placeholder="Để trống để dùng phí mặc định" value="${h?.fee ?? ""}">`,
        "Lưu hồ sơ",{id:h?.id ?? ""}));
  },
  "admin-fee"(id) {
    if (!adminStart()) return;
    const b=L.billById(data,id);
    if (!b || L.paymentOf(data,id)) return;
    show("Chỉnh phí phiếu này",billHead(b)+confirmForm("admin-fee",
      `<label for="bill-fee">Số tiền mới (đ)</label><input id="bill-fee" name="bill-fee" type="number" min="1" step="1" value="${L.amountOf(b)}" required>`,
      "Cập nhật phiếu",{id}));
  },
  "admin-issue-house"(id) {
    if (!adminStart()) return;
    const h=L.home(data,id);
    if (!h) return;
    const example=data.bills.find(b=>b.period===adminPeriod);
    show("Lập phiếu cho hộ",detail([["Hộ",esc(h.name)+" · "+h.id],["Kỳ thu",periodText(adminPeriod)]])+confirmForm("admin-issue-house",
      `<label for="single-due">Hạn đóng</label><input type="date" id="single-due" name="single-due" value="${example?.due ?? adminPeriod+"-10"}" required>
      <label for="single-fee">Mức phí (đ)</label><input type="number" id="single-fee" name="single-fee" min="1" step="1" value="${h.fee ?? (example ? L.amountOf(example) : 45000)}" required>`,
      "Lập phiếu",{id,period:adminPeriod}));
  },
  "admin-remind"(id) {
    if (!adminStart()) return;
    const b=L.billById(data,id);
    if (!b || L.paymentOf(data,id)) return;
    show("Nhắc thanh toán trong app",billHead(b)+detail([["Hạn đóng",day(b.due)],["Trạng thái",openBillBadge(b)]]),
      actions(button("Gửi thông báo","admin-send-reminder",id)));
  },
  "admin-send-reminder"(id) {
    if (!adminStart()) return;
    return mutate((d,at)=>L.sendReminder(d,id,at,today(at)),"Đã thêm thông báo cho hộ dân.");
  },
  "admin-remind-overdue"() {
    if (!adminStart()) return;
    const count=openBills().filter(b=>overdueDays(b)>0 && !L.hasReminder(data,b.id,today())).length;
    if (!count) return;
    show("Nhắc các phiếu quá hạn",`<p class="note">${count} phiếu quá hạn chưa được nhắc hôm nay. Hộ dân nhận thông báo trong ứng dụng.</p>`,
      actions(button("Gửi thông báo quá hạn","admin-send-overdue")));
  },
  "admin-send-overdue"() {
    if (!adminStart()) return;
    return mutate((d,at)=>{
      const date=today(at);
      const eligible=d.bills.filter(b=>!L.paymentOf(d,b.id) && overdueDays(b,date)>0 && !L.hasReminder(d,b.id,date));
      for (const b of eligible) L.sendReminder(d,b.id,at,date);
      return eligible.length;
    },count=>count ? "Đã gửi nhắc "+count+" phiếu quá hạn." : "Các phiếu đủ điều kiện đã được nhắc.");
  },
  "read-reminder"(id) {
    if (role!=="resident") return;
    const targetHouse=household;
    return mutate((d,at)=>{
      const item=d.reminders.find(r=>r.id===id && r.houseId===targetHouse);
      if (!item) throw new Error("Thông báo chưa có sẵn.");
      item.readAt ??= at;
    },"Đã đánh dấu đã đọc.");
  },
});

Object.assign(forms,{
  "admin-house"(form,fields) {
    if (!adminStart()) return;
    const fee=formString(fields,"house-fee").trim();
    const values={
      id:form.dataset.id || formString(fields,"house-id"),
      name:formString(fields,"house-name"),address:formString(fields,"house-address"),
      point:formString(fields,"house-point"),fee:fee ? Number(fee) : null,
    };
    return mutate(d=>L.updateHouse(d,values,Boolean(form.dataset.id)),h=>"Đã lưu hộ "+h.id+".");
  },
  "admin-fee"(form,fields) {
    if (!adminStart()) return;
    return mutate(d=>L.updateBillFee(d,form.dataset.id,Number(fields.get("bill-fee"))),"Đã cập nhật phí trên phiếu.");
  },
  "admin-issue-house"(form,fields) {
    if (!adminStart()) return;
    return mutate(d=>L.issueForHouse(d,form.dataset.id,form.dataset.period,fields.get("single-due"),Number(fields.get("single-fee"))),
      id=>"Đã phát hành "+id+".");
  },
});

const issueFromLedger=forms.issue;
forms.issue=async(form,fields)=>{
  if (!adminStart()) return issueFromLedger(form,fields);
  const period=fields.get("issue-period");
  await mutate(d=>L.issuePeriod(d,period,fields.get("issue-due"),Number(fields.get("issue-fee"))),
    count=>"Đã lập "+count+" phiếu phí kỳ "+periodText(period)+".");
  adminPeriod=period;
  render();
};

document.addEventListener("change",event=>{
  const {id,value}=event.target;
  if (id==="admin-period" && role==="admin") {adminPeriod=value;render();}
  if (id==="reminder-filter" && role==="admin") {reminderFilter=value;render();}
});
render();
