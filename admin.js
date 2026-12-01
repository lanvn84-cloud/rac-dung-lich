"use strict";

const adminStart=()=>role==="admin";
const openBills=()=>data.bills.filter(b=>!L.paymentOf(data,b.id));
const formString=(fields,key)=>String(fields.get(key) ?? "");
const adminPoints=()=>L.points.map(p=>[p.id,p.name+" · "+p.address]);


const adminFeeQuery=()=>reviewQuery("admin-fees",{period:L.activePeriod,point:"all",status:"all",method:"all",channel:"all"});
const adminDebtQuery=()=>reviewQuery("admin-debt",{period:"all",status:"all",reminder:"all"});
const householdTypeLabel = h => L.householdTypes[h.type] ?? "Chưa phân loại";

function adminHouseholds() {
  const scope="admin-households", q=reviewQuery(scope,{point:"all",type:"all",fee:"all"});
  const households=data.households.filter(h=>matchesChoice(h.point,q.point) &&
    matchesChoice(h.type || "unclassified",q.type) && matchesChoice(h.fee==null ? "default" : "custom",q.fee) &&
    matchesHouse(q.search,h,L.point(h.point)?.name,householdTypeLabel(h)));
  return title("Hồ sơ hộ dân","Quản trị · Khu phố Nắng Mới")+
    `<section class="card"><div class="card-head"><h2>${data.households.length} hộ trong tuyến T03</h2>${button("Thêm hộ dân","admin-home")}</div>
      ${reviewBar(scope,q,[["point","Điểm thu gom",allChoices(pointChoices())],
        ["type","Loại hộ/cơ sở",allChoices([...Object.entries(L.householdTypes),["unclassified","Chưa phân loại"]])],
        ["fee","Loại phí",allChoices([["default","Phí mặc định"],["custom","Phí riêng"]])]],data.households.length,households.length,"Mã hộ, tên hộ hoặc địa chỉ")}
      ${households.length ? households.map(h=>row(esc(h.name)+" · "+h.id,
        householdTypeLabel(h)+" · "+esc(h.address)+" · "+L.point(h.point).name+" · "+(h.fee==null ? "Dùng phí mặc định của kỳ" : "Phí riêng "+amount(h.fee)),
        button("Sửa hồ sơ & phí","admin-home",h.id,"secondary"))).join("") : noReviewMatches}</section>`;
}

function adminFees() {
  const scope="admin-fees", q=adminFeeQuery();
  const months=Array.from(new Set([L.activePeriod,...periods()])).sort().reverse();
  const records=data.households.map(h=>{
    const b=L.billById(data,L.billRef(h.id,q.period));
    return {h,b,p:b && L.paymentOf(data,b.id)};
  });
  const rows=records.filter(({h,b,p})=>matchesChoice(h.point,q.point) && matchesPayment(p,q) &&
    (b ? matchesBillSearch(q.search,b,p) : matchesHouse(q.search,h)) &&
    (b ? matchesBillStatus(b,p,q.status) : matchesChoice("missing",q.status)));
  return title("Biểu phí & kỳ thu","Phí riêng theo hộ được dùng khi lập kỳ mới. Phiếu chưa thanh toán có thể chỉnh riêng.")+
    `<section class="card"><div class="card-head"><h2>Phiếu phí theo hộ</h2>${button("Lập kỳ thu","issue-period")}</div>
    ${reviewBar(scope,q,[["period","Kỳ thu",months.map(v=>[v,periodText(v)])],["point","Điểm thu gom",allChoices(pointChoices())],
      ["status","Trạng thái",allChoices([...payerStatuses,["missing","Chưa lập phiếu"]])],
      ["method","Hình thức",allChoices(paymentMethodChoices())],["channel","Kênh thanh toán",allChoices(paymentChannelChoices())]],records.length,rows.length,"Mã hộ, tên, địa chỉ hoặc mã phiếu")}
    ${rows.length ? rows.map(({h,b,p})=>row(esc(h.name)+" · "+h.id,b ? b.id+" · "+(p ? esc(paymentChannel(p))+" · "+clock(p.at) : "Hạn "+day(b.due)) : "Chưa có phiếu cho kỳ này",
      b ? `<div class="pair"><strong>${amount(L.amountOf(b))}</strong>${p ? paidMethodBadge(p)+button("Xem phiếu thu","receipt",p.id,"secondary compact") : openBillBadge(b)+button("Chỉnh phí phiếu này","admin-fee",b.id,"secondary")}</div>`
        : button("Lập phiếu cho hộ","admin-issue-house",h.id,"secondary"))).join("") : noReviewMatches}</section>`;
}

function filterDebt(records,q,date=today()) {
  return records.bills.filter(b=>{
    if (L.paymentOf(records,b.id) || !matchesChoice(b.period,q.period)) return false;
    const statusOk=q.status==="reported" ? Boolean(cashReport(b,records)) :
      q.status==="pastdue" ? overdueDays(b,date)>0 : q.status==="current" ? overdueDays(b,date)===0 : true;
    const told=L.hasReminder(records,b.id,date);
    return statusOk && matchesChoice(told ? "sent" : "unsent",q.reminder) &&
      matchesHouse(q.search,L.home(records,b.houseId),b.id,b.specialId,billName(b));
  }).sort((a,b)=>a.due.localeCompare(b.due));
}
function adminReminders() {
  const scope="admin-debt", q=adminDebtQuery(), todayDate=today();
  const pending=openBills(), rows=filterDebt(data,q,todayDate);
  const past=rows.filter(b=>overdueDays(b,todayDate)>0);
  const ready=past.filter(b=>!L.hasReminder(data,b.id,todayDate));
  return title("Công nợ & nhắc phí","Quản trị · Thông báo gửi trong ứng dụng")+
    `<section class="card"><div class="card-head"><h2>Danh sách công nợ</h2>
      ${ready.length ? button("Nhắc phiếu quá hạn trong kết quả","admin-remind-overdue") : ""}</div>
      ${reviewBar(scope,q,[["period","Kỳ thu",allChoices(periodChoices(),"Tất cả kỳ")],
        ["status","Trạng thái",allChoices([["pastdue","Quá hạn"],["current","Chưa quá hạn"],["reported","Hộ báo đã nộp tiền mặt"]])],
        ["reminder","Nhắc phí",allChoices([["sent","Đã nhắc hôm nay"],["unsent","Chưa nhắc hôm nay"]])]],
        pending.length,rows.length,"Mã hộ, tên, địa chỉ hoặc mã phiếu")}
    </section>`+
    `<div class="section">${group([stat("Phiếu chưa trả",rows.length),stat("Tiền còn phải thu",amount(rows.reduce((sum,b)=>sum+L.amountOf(b),0))),
      stat("Phiếu quá hạn",past.length),stat("Nợ quá hạn",amount(past.reduce((sum,b)=>sum+L.amountOf(b),0)))])}</div>`+
    `<section class="card section">${rows.length ? rows.map(b=>{
      const h=L.home(data,b.houseId),sent=L.hasReminder(data,b.id,todayDate);
      return row(esc(h.name)+" · "+b.id,"Hạn "+day(b.due)+" · "+h.id,
        `<div class="pair"><strong>${amount(L.amountOf(b))}</strong>${openBillBadge(b)}
          ${sent ? badge("Đã nhắc hôm nay","info") : button("Nhắc trong app","admin-remind",b.id,"secondary")}</div>`);
    }).join("") : noReviewMatches}</section>`;
}
function residentNotifications() {
  const items=data.reminders.filter(item=>item.houseId===household).slice().reverse();
  return title("Thông báo phí rác",esc(L.home(data,household).name)+" · "+household)+
    `<section class="card"><h2>Nhắc thanh toán</h2>${items.length ? items.map(item=>{
      const b=L.billById(data,item.billId), p=L.paymentOf(data,b.id);
      return row("Phí rác kỳ "+periodText(b.period)+" · "+b.id,
        clock(item.at)+" · "+amount(L.amountOf(b))+" · Hạn "+day(b.due),
        `<div class="pair">${p ? badge("Đã thanh toán") : openBillBadge(b)}
          ${!p ? button(cashReport(b) ? "Xem báo nộp" : "Thanh toán","resident-pay",b.id,"compact") : ""}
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
        <label for="house-name">Tên hộ hoặc cơ sở</label><input id="house-name" name="house-name" maxlength="100" value="${esc(h?.name ?? "")}" required>
        <label for="house-type">Loại hộ/cơ sở</label>${select("house-type",[["",h ? "Chưa phân loại" : "Chọn loại hộ/cơ sở"],...Object.entries(L.householdTypes)],h?.type ?? "",!h)}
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
    const {period:adminPeriod}=adminFeeQuery();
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
    const count=filterDebt(data,adminDebtQuery()).filter(b=>overdueDays(b)>0 && !L.hasReminder(data,b.id,today())).length;
    if (!count) return;
    show("Nhắc các phiếu quá hạn",`<p class="note">${count} phiếu quá hạn chưa được nhắc hôm nay. Hộ dân nhận thông báo trong ứng dụng.</p>`,
      actions(button("Gửi thông báo quá hạn","admin-send-overdue")));
  },
  "admin-send-overdue"() {
    if (!adminStart()) return;
    const q=adminDebtQuery();
    return mutate((d,at)=>{
      const date=today(at);
      const eligible=filterDebt(d,q,date).filter(b=>overdueDays(b,date)>0 && !L.hasReminder(d,b.id,date));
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
      point:formString(fields,"house-point"),type:formString(fields,"house-type"),fee:fee ? Number(fee) : null,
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
  reviewCriteria.set("admin-fees",{period});
  render();
};

render();
