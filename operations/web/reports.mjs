const tz=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Ho_Chi_Minh",dateStyle:"short"});
const localTime=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Ho_Chi_Minh",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
export const byDay=value=>value?tz.format(new Date(value)):"";
export const cashReceived=(data,p)=>data.deposits.filter(d=>d.paymentId===p.id).reduce((n,d)=>n+d.amount,0);
export const money=value=>new Intl.NumberFormat("vi-VN").format(value)+" đ";
export const periodName=value=>value?.split("-").reverse().join("/")||"—";
export const kindLabel={done:"Đã gom",missed:"Bỏ sót",pending:"Chờ gom",confirming:"Đang xác nhận",self:"Đã tự thanh toán",paid:"Đã thanh toán",overdue:"Quá hạn",open:"Chờ thanh toán",matched:"Khớp sao kê",unmatched:"Chờ ghép giao dịch",partial:"Chuyển thiếu",excess:"Chuyển thừa",void:"Đã điều chỉnh"};
export const methodName=p=>p.method==="cash"?"Tiền mặt":"Chuyển khoản QR";
export const channelName=p=>({self:"Hộ tự thanh toán",assisted:"Nhân viên hỗ trợ QR",door:"Tổ thu tại cửa"})[p.channel]||"—";
const sum=(rows,k="amount")=>rows.reduce((total,row)=>total+Number(row[k]||0),0);
const within=(value,q)=>value&&(!q.from||value>=q.from)&&(!q.to||value<=q.to);
const byScope=(row,q)=>(!q.area||row.areaId===q.area)&&(!q.route||row.routeId===q.route);
const inPeriod=(value,q)=>!q.period||value===q.period;
const count=(id,title,rows)=>({id,title,value:String(rows.length),rows});
const amount=(id,title,rows,k="amount")=>({id,title,value:money(sum(rows,k)),rows});
export function shiftSummary(shift,now){
  const day=byDay(now),done=shift.stops.every(p=>p.state==="done");
  const late=shift.stops.some(p=>p.state==="done"&&(byDay(p.at)>shift.day||byDay(p.at)===shift.day&&localTime.format(new Date(p.at))>shift.end));
  const active=shift.stops.some(p=>p.state==="pending")&&(day>shift.day||day===shift.day&&localTime.format(new Date(now))>shift.end);
  if(active||late)return "Trễ";
  if(done)return "Hoàn thành";
  if(shift.stops.some(p=>p.state==="missed"))return "Có lượt bỏ sót";
  return "Đang theo kế hoạch";
}
export function reports(d,q){
  const billsById=new Map(d.bills.map(b=>[b.id,b])),routes=new Map(d.routes.map(r=>[r.id,r.name])),houses=new Map(d.households.map(h=>[h.id,h.name]));
  const routeName=id=>routes.get(id)||id||"—";
  const crews=new Map(d.members.map(u=>[u.id,u.name]));
  const employee=id=>crews.get(id)||"—";
  const employeeMatch=p=>!q.crew||p.employeeId===q.crew;
  const atLimit=p=>!q.to||byDay(p.at)<=q.to;
  const valid=d.payments.filter(p=>!p.voidAt||q.to&&byDay(p.voidAt)>q.to);
  const shifts=d.shifts.filter(s=>byScope(s,q)&&inPeriod(s.day.slice(0,7),q)&&within(s.day,q)&&(!q.crew||s.crewId===q.crew));
  const shiftsRows=shifts.map(s=>({date:s.day,route:routeName(s.routeId),employee:s.crew,reference:s.start+"–"+s.end,
    status:shiftSummary(s,d.now),complete:s.stops.every(t=>t.state==="done"),description:s.stops.filter(t=>t.state==="done").length+"/"+s.stops.length+" hộ đã gom",house:""}));
  const missed=shifts.flatMap(s=>s.stops.filter(t=>t.state==="missed").map(t=>({date:s.day,route:routeName(s.routeId),employee:s.crew,
    reference:s.start+"–"+s.end,status:"Bỏ sót",house:houses.get(t.householdId)||t.householdId,description:t.reason||""})));
  const ratedBills=d.bills.filter(b=>byScope(b,q)&&inPeriod(b.period,q)&&within(b.due,q)&&(!q.crew||
    valid.some(p=>p.billId===b.id&&p.employeeId===q.crew&&atLimit(p))||
    d.shifts.some(s=>s.crewId===q.crew&&s.day.slice(0,7)===b.period&&s.stops.some(stop=>stop.householdId===b.householdId))));
  const billRows=ratedBills.map(b=>{
    const collected=sum(valid.filter(p=>p.billId===b.id&&atLimit(p)));
    return {date:b.due,reference:b.receiptRef,house:b.name,route:routeName(b.routeId),employee:q.crew?employee(q.crew):"—",
      amount:b.amount,collected,balance:b.amount-collected,status:collected>=b.amount?"Đủ":b.due<(q.to||byDay(d.now))?"Quá hạn":"Còn phải thu"};
  });
  const achieved=sum(billRows,"collected"), billed=sum(billRows);
  const payRows=valid.filter(p=>{
    const b=billsById.get(p.billId);return b&&byScope(b,q)&&inPeriod(b.period,q)&&within(byDay(p.at),q)&&employeeMatch(p);
  }).map(p=>{const b=billsById.get(p.billId);return {date:byDay(p.at),reference:p.ref,house:b.name,route:routeName(b.routeId),
    employee:p.employee||"—",amount:p.amount,status:methodName(p),description:channelName(p),method:p.method};});
  const deposits=d.deposits.filter(p=>{
    const b=billsById.get(p.billId);return b&&byScope(b,q)&&inPeriod(b.period,q)&&within(byDay(p.at),q)&&employeeMatch(p);
  }).map(p=>{const b=billsById.get(p.billId),payment=d.payments.find(x=>x.id===p.paymentId);
    return {date:byDay(p.at),reference:payment?.ref??p.groupId,house:b.name,route:routeName(b.routeId),employee:employee(p.employeeId),
      amount:p.amount,status:payment?.voidAt?"Đã bàn giao · Phiếu đảo":"Đã bàn giao",description:p.receivedBy};});
  const held=valid.filter(p=>p.method==="cash"&&employeeMatch(p)&&atLimit(p)).flatMap(p=>{
    const b=billsById.get(p.billId);
    if(!b||!byScope(b,q)||!inPeriod(b.period,q)||!within(byDay(p.at),q))return [];
    const remaining=p.amount-sum(d.deposits.filter(t=>t.paymentId===p.id&&atLimit(t)));
    return remaining>0?[{date:byDay(p.at),reference:p.ref,house:b.name,route:routeName(b.routeId),employee:p.employee,amount:remaining,status:"Chưa bàn giao"}]:[];
  });
  const claims=d.claims.filter(c=>c.state==="pending"&&within(byDay(c.at),q)&&employeeMatch(c)).flatMap(c=>{
    const b=billsById.get(c.billId);
    if(!b||!byScope(b,q)||!inPeriod(b.period,q))return [];
    const remaining=b.amount-sum(valid.filter(p=>p.billId===b.id&&atLimit(p)));
    return [{date:byDay(c.at),reference:b.receiptRef,house:b.name,route:routeName(b.routeId),employee:c.employee||"—",
      amount:remaining,status:"Đang xác nhận"}];
  });
  const exceptions=d.bank.filter(v=>{
    if(v.state==="unmatched")return true;
    if(v.state==="excess")return !v.refundedAt;
    const bill=billsById.get(v.billId);
    return v.state==="partial"&&bill&&sum(valid.filter(p=>p.billId===bill.id&&atLimit(p)))<bill.amount;
  }).filter(v=>byScope(v,q)&&inPeriod(v.period,q)&&within(byDay(v.paidAt),q)&&employeeMatch(v))
    .map(v=>{const b=billsById.get(v.billId);return {date:byDay(v.paidAt),reference:v.bankRef,
      house:b?.name||"Chưa gắn hộ",route:routeName(b?.routeId),employee:employee(v.employeeId),amount:v.amount,
      status:kindLabel[v.state],description:v.memo};});
  for(const p of d.payments.filter(r=>r.voidAt&&r.method==="cash"&&!r.cashCorrection&&cashReceived(d,r)>0)){
    const b=billsById.get(p.billId);
    if(b&&byScope(b,q)&&inPeriod(b.period,q)&&employeeMatch(p)&&within(byDay(p.voidAt),q))exceptions.push({date:byDay(p.voidAt),reference:p.ref,house:b.name,route:routeName(b.routeId),employee:p.employee,
      amount:cashReceived(d,p),status:"Phiếu tiền mặt cần điều chỉnh",description:p.voidReason});
  }
  return [
    {name:"Thu gom",metrics:[count("planned","Ca theo kế hoạch",shiftsRows),count("done","Ca hoàn thành",shiftsRows.filter(r=>r.complete)),
      count("late","Ca trễ",shiftsRows.filter(r=>r.status==="Trễ")),count("missed","Lượt bỏ sót",missed)]},
    {name:"Thu phí và công nợ",metrics:[amount("billed","Tổng phải thu",billRows),amount("collected","Đã thu",billRows,"collected"),amount("balance","Còn phải thu",billRows.filter(x=>x.balance),"balance"),
      {id:"rate",title:"Tỷ lệ thu",value:billed?(achieved/billed).toLocaleString("vi-VN",{style:"percent",maximumFractionDigits:1}):"—",rows:billRows},
      count("debts","Phiếu quá hạn",billRows.filter(r=>r.status==="Quá hạn"))]},
    {name:"Thanh toán và đối soát",metrics:[amount("cash","Tiền mặt đã thu",payRows.filter(r=>r.method==="cash")),amount("handover","Tiền mặt đã bàn giao",deposits),
      amount("held","Tiền mặt chưa bàn giao",held),amount("transfer","Chuyển khoản đã xác nhận",payRows.filter(r=>r.method==="transfer")),
      amount("pending","Chuyển khoản đang chờ",claims),count("exceptions","Giao dịch chênh lệch",exceptions)]},
  ];
}
export function csv(headers,rows){
  const safe=value=>{let s=String(value??"");if(/^[\t\r\n ]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  return "\ufeff"+[headers,...rows].map(row=>row.map(safe).join(",")).join("\r\n");
}

