// Shared operational rules. Every mutation is checked again against the latest company revision.
export const roles={admin:"Quản trị",dispatch:"Điều phối",office:"Kế toán",crew:"Thu gom",resident:"Hộ dân"};
export const householdTypes=["Nhà ở","Nhà trọ / Chung cư","Quán ăn / Bếp ăn","Nhà hàng","Quán cà phê / Đồ uống","Cửa hàng / Tạp hóa","Chợ / Siêu thị","Cơ quan / Văn phòng","Trường học","Khách sạn / Nhà nghỉ","Cơ sở khác"];
export const zone="Asia/Ho_Chi_Minh";
const dateFormat=new Intl.DateTimeFormat("sv-SE",{timeZone:zone,dateStyle:"short"});
export const localDay=(now=new Date())=>dateFormat.format(new Date(now));
export const uid=()=>crypto.randomUUID();
export class Fault extends Error { constructor(message,status=400){super(message);this.status=status;} }
export function requireThat(ok,message,status=400){if(!ok)throw new Fault(message,status);}
export const clean=(x,max=150)=>String(x??"").trim().slice(0,max);
export const key=x=>clean(x,36).toUpperCase();
export function code(x){const value=key(x);requireThat(/^[A-Z0-9][A-Z0-9-]{0,23}$/.test(value),"Mã dùng chữ in hoa, số hoặc dấu gạch ngang.");return value;}
export function text(x,label,max=150){const value=clean(x,max);requireThat(value,label+" là thông tin bắt buộc.");return value;}
export function vnd(x,{zero=false}={}){const n=Number(x);requireThat(Number.isSafeInteger(n)&&n>=(zero?0:1)&&n<=9999999999,"Số tiền phải là số nguyên VND hợp lệ.");return n;}
export function day(x){const s=clean(x,10),d=new Date(s);requireThat(/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(d.getTime())&&d.toISOString().slice(0,10)===s,"Ngày không hợp lệ.");return s;}
const time=x=>{requireThat(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x??""),"Giờ không hợp lệ.");return x;};
export const may=(u,...allowed)=>requireThat(allowed.includes(u.role),"Tài khoản không có quyền thực hiện thao tác này.",403);
export const empty=()=>({config:[],areas:[],routes:[],households:[],shifts:[],cycles:[],bills:[],payments:[],claims:[],bank:[],deposits:[],audit:[]});
export function item(s,kind,id){const v=s[kind].find(i=>i.id===id);requireThat(v,"Không tìm thấy hồ sơ trong công ty.",404);return v;}
export function paymentTotal(s,b){return s.payments.filter(p=>p.billId===b.id&&!p.voidAt).reduce((n,p)=>n+p.amount,0);}
export function due(s,b){return b.amount-paymentTotal(s,b);}
export function pending(s,b){return s.claims.find(c=>c.billId===b.id&&c.state==="pending");}
export function billStatus(s,b,at){
  if(due(s,b)===0)return s.payments.filter(p=>p.billId===b.id&&!p.voidAt).every(p=>p.channel==="self")?"self":"paid";
  if(pending(s,b))return "confirming";
  return b.due<localDay(at)?"overdue":"open";
}
const bankKey=x=>clean(x,64).toUpperCase().replace(/\s+/g,"");
export function canPay(u,s,b){
  if(u.role==="resident")return b.householdId===u.household_id;
  return u.role==="crew"&&s.shifts.some(x=>x.crewId===u.id&&x.stops.some(stop=>stop.householdId===b.householdId));
}
function audit(s,u,at,action,target,reason=""){
  s.audit.push({id:uid(),actorId:u.id,actor:u.name,at,action,target,reason});
}
function employee(users,id){const u=users.find(u=>u.id===id&&u.active&&u.role==="crew");requireThat(u,"Chọn một nhân viên thu gom đang hoạt động.");return u;}
function makeReceipt(s,u,b,at,amount,method,channel,employee,occurredAt=at,bankId=null){
  const id=uid(), ref="PT-"+id.slice(0,8).toUpperCase();
  const payment={id,ref,billId:b.id,amount,method,channel,employeeId:employee?.id??null,employee:employee?.name??null,
    at:occurredAt,recordedAt:at,recordedBy:u.name,bankId};
  s.payments.push(payment);
  audit(s,u,at,"Ghi nhận phiếu thu",ref);
  return payment;
}
function closeClaim(s,b,state,at){const claim=pending(s,b);if(claim){claim.state=state;claim.closedAt=at;}}

const actions={
  setup(s,u,x,at){
    may(u,"admin");
    const account=clean(x.account,19),bin=clean(x.bin,6);
    requireThat(/^\d{6}$/.test(bin)&&/^\d{4,19}$/.test(account),"Nhập BIN ngân hàng 6 số và số tài khoản từ 4 đến 19 chữ số.");
    const change={id:"payment",bank:text(x.bank,"Ngân hàng",70),bin,account,holder:text(x.holder,"Chủ tài khoản",100),updatedAt:at,updatedBy:u.name};
    const index=s.config.findIndex(c=>c.id==="payment");
    if(index>=0)s.config[index]=change;else s.config.push(change);
    audit(s,u,at,"Cập nhật tài khoản nhận tiền","payment");
    return change;
  },
  area(s,u,x,at){
    may(u,"admin");
    const id=code(x.code);requireThat(!s.areas.some(r=>r.id===id),"Mã khu vực đã tồn tại.");
    const row={id,name:text(x.name,"Tên khu vực")};s.areas.push(row);audit(s,u,at,"Thêm khu vực",id);return row;
  },
  route(s,u,x,at){
    may(u,"admin","dispatch");
    const id=code(x.code);item(s,"areas",x.areaId);
    requireThat(!s.routes.some(r=>r.id===id),"Mã tuyến đã tồn tại.");
    const weekdays=[...new Set((Array.isArray(x.weekdays)?x.weekdays:[]).map(Number))].sort();
    requireThat(weekdays.length&&weekdays.every(d=>Number.isInteger(d)&&d>=0&&d<7),"Chọn ít nhất một ngày lịch thu gom.");
    const start=time(x.start),end=time(x.end);
    requireThat(start<end,"Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày.");
    const row={id,name:text(x.name,"Tên tuyến"),areaId:x.areaId,weekdays,start,end};
    s.routes.push(row);audit(s,u,at,"Thêm tuyến thu gom",id);return row;
  },
  households(s,u,x,at){
    may(u,"admin");
    requireThat(Array.isArray(x.rows)&&x.rows.length>0&&x.rows.length<=300,"Nhập từ 1 đến 300 hồ sơ mỗi lần.");
    const ids=new Set(s.households.map(h=>h.id));
    const rows=x.rows.map(r=>{
      const id=code(r.code);requireThat(!ids.has(id),"Mã hộ đã có hoặc bị trùng trong file: "+id);
      ids.add(id);item(s,"routes",r.routeId);
      requireThat(householdTypes.includes(r.type),"Chọn loại hộ/cơ sở hợp lệ cho "+id+".");
      return {id,name:text(r.name,"Tên hộ hoặc cơ sở"),address:text(r.address,"Địa chỉ",220),routeId:r.routeId,
        type:r.type,fee:r.fee!==""&&r.fee!=null?vnd(r.fee):null};
    });
    s.households.push(...rows);audit(s,u,at,"Thêm hồ sơ hộ",String(rows.length));
    return {count:rows.length};
  },
  houseEdit(s,u,x,at){
    may(u,"admin");
    const h=item(s,"households",x.id);item(s,"routes",x.routeId);
    requireThat(householdTypes.includes(x.type),"Chọn loại hộ/cơ sở hợp lệ.");
    Object.assign(h,{name:text(x.name,"Tên hộ hoặc cơ sở"),address:text(x.address,"Địa chỉ",220),routeId:x.routeId,
      type:x.type,fee:x.fee!==""&&x.fee!=null?vnd(x.fee):null});
    audit(s,u,at,"Cập nhật hồ sơ hộ",h.id);return h;
  },
  shift(s,u,x,at,users){
    may(u,"admin","dispatch");
    const route=item(s,"routes",x.routeId),crew=employee(users,x.crewId),date=day(x.day);
    const start=time(x.start||route.start),end=time(x.end||route.end);
    requireThat(start<end,"Giờ kết thúc phải sau giờ bắt đầu.");
    requireThat(!s.shifts.some(t=>t.day===date&&t.start<end&&t.end>start&&(t.routeId===route.id||t.crewId===crew.id)),
      "Tuyến hoặc nhân viên đã có ca trùng giờ.");
    const houses=s.households.filter(h=>h.routeId===route.id);
    requireThat(houses.length,"Tuyến chưa có hộ được giao.");
    const row={id:uid(),routeId:route.id,areaId:route.areaId,crewId:crew.id,crew:crew.name,day:date,start,end,
      stops:houses.map(h=>({householdId:h.id,state:"pending"}))};
    s.shifts.push(row);audit(s,u,at,"Phân công ca",row.id);return row;
  },
  stop(s,u,x,at){
    may(u,"admin","dispatch","crew");
    const shift=item(s,"shifts",x.shiftId);
    if(u.role==="crew")requireThat(shift.crewId===u.id,"Ca chưa được giao cho bạn.",403);
    const stop=shift.stops.find(p=>p.householdId===x.householdId);
    requireThat(stop,"Hộ không thuộc ca này.",404);
    requireThat(["done","missed","pending"].includes(x.state),"Trạng thái lượt gom không hợp lệ.");
    const reason=x.state==="done"?clean(x.reason,200):text(x.reason,"Lý do",200);
    Object.assign(stop,{state:x.state,at,actor:u.name,reason});
    audit(s,u,at,"Cập nhật điểm gom",shift.id+"/"+stop.householdId,reason||x.state);
    return stop;
  },
  cycle(s,u,x,at){
    may(u,"admin","office");
    const id=clean(x.period,7),start=day(id+"-01"),deadline=day(x.due),fee=vnd(x.fee);
    requireThat(deadline>=start,"Hạn nộp phải từ ngày đầu kỳ trở đi.");
    requireThat(s.households.length,"Chưa có hộ để lập phiếu.");
    requireThat(!s.cycles.some(c=>c.id===id),"Kỳ phí đã phát hành.");
    const cycle={id,due:deadline,fee,createdAt:at,createdBy:u.name};
    s.cycles.push(cycle);
    for(const h of s.households){
      const route=item(s,"routes",h.routeId);
      s.bills.push({id:uid(),period:id,receiptRef:"RDL"+uid().replaceAll("-","").slice(0,14).toUpperCase(),
        householdId:h.id,name:h.name,address:h.address,routeId:route.id,areaId:route.areaId,due:deadline,
        amount:h.fee??fee,issuedAt:at});
    }
    audit(s,u,at,"Phát hành kỳ phí",id,String(s.households.length)+" phiếu");
    return {count:s.households.length,period:id};
  },
  closeCycle(s,u,x,at){
    may(u,"office","admin");
    const cycle=item(s,"cycles",x.id);
    requireThat(!cycle.closedAt,"Kỳ đã chốt đối soát.",409);
    const bills=s.bills.filter(b=>b.period===cycle.id),ids=new Set(bills.map(b=>b.id));
    const active=s.payments.filter(p=>ids.has(p.billId)&&!p.voidAt);
    const receipts=active.filter(p=>p.method==="cash");
    const sum=rows=>rows.reduce((n,row)=>n+row.amount,0);
    requireThat(!s.claims.some(c=>ids.has(c.billId)&&c.state==="pending"),"Kỳ còn phiếu chuyển khoản đang xác nhận.",409);
    requireThat(!s.bank.some(b=>b.period===cycle.id&&(b.state==="unmatched"||b.excess>0&&!b.refundedAt)),
      "Kỳ còn giao dịch sao kê cần xử lý.",409);
    requireThat(receipts.every(p=>cashDeposited(s,p)===p.amount),"Kỳ còn tiền mặt chưa bàn giao đủ.",409);
    requireThat(!s.payments.some(p=>p.method==="cash"&&ids.has(p.billId)&&p.voidAt&&cashDeposited(s,p)>0&&!p.cashCorrection),
      "Kỳ còn tiền mặt của phiếu đã đảo cần điều chỉnh.",409);
    cycle.closedAt=at;
    cycle.closedBy=u.name;
    cycle.snapshot={billed:sum(bills),collected:sum(active),balance:sum(bills)-sum(active),
      cash:sum(receipts),transfer:sum(active.filter(p=>p.method==="transfer"))};
    audit(s,u,at,"Chốt đối soát kỳ",cycle.id,clean(x.note,240));
    return cycle;
  },
  assist(s,u,x,at){
    may(u,"crew");
    const b=item(s,"bills",x.billId);
    requireThat(canPay(u,s,b),"Hộ chưa được giao cho bạn.",403);
    requireThat(due(s,b)>0&&!pending(s,b),"Phiếu đã thanh toán hoặc chờ xác nhận.",409);
    requireThat(s.config.some(c=>c.id==="payment"),"Công ty chưa cấu hình nhận chuyển khoản.");
    b.assistance={id:u.id,name:u.name,at};
    audit(s,u,at,"Hiện QR tại hộ",b.id);
    return {billId:b.id};
  },
  claim(s,u,x,at){
    may(u,"resident","crew");
    const b=item(s,"bills",x.billId);
    requireThat(canPay(u,s,b),"Bạn không được thao tác phiếu phí này.",403);
    requireThat(s.config.some(c=>c.id==="payment"),"Công ty chưa cấu hình nhận chuyển khoản.");
    requireThat(due(s,b)>0,"Phiếu đã thanh toán đủ.",409);
    const existing=pending(s,b);
    if(existing)return existing;
    const helper=u.role==="crew"?u:recentHelper(b,at);
    const row={id:uid(),billId:b.id,state:"pending",channel:helper?"assisted":"self",
      employeeId:helper?.id??null,employee:helper?.name??null,
      evidence:clean(x.bankRef,64),at,createdBy:u.name};
    s.claims.push(row);audit(s,u,at,"Gửi chuyển khoản chờ xác nhận",b.id);return row;
  },
  cancelClaim(s,u,x,at){
    may(u,"office","admin");
    const b=item(s,"bills",x.billId);requireThat(pending(s,b),"Phiếu chưa có chuyển khoản chờ đối soát.");
    const reason=text(x.reason,"Lý do đóng yêu cầu",240);
    closeClaim(s,b,"cancelled",at);audit(s,u,at,"Đóng yêu cầu chuyển khoản",b.id,reason);return {id:b.id};
  },
  cash(s,u,x,at){
    may(u,"crew");
    const b=item(s,"bills",x.billId);
    requireThat(canPay(u,s,b),"Hộ chưa được giao cho bạn.",403);
    requireThat(!pending(s,b),"Phiếu đang chờ đối soát chuyển khoản.",409);
    const value=vnd(x.amount),remaining=due(s,b);
    requireThat(remaining>0&&value===remaining,"Số tiền thay đổi hoặc phiếu đã thanh toán. Mở lại phiếu để kiểm tra.",409);
    return makeReceipt(s,u,b,at,value,"cash","door",u);
  },
  observe(s,u,x,at,users){
    may(u,"office","admin");
    const bankRef=bankKey(text(x.bankRef,"Mã giao dịch ngân hàng",64));
    requireThat(/^[A-Z0-9./_-]{4,64}$/.test(bankRef),"Mã ngân hàng không hợp lệ.");
    requireThat(!s.bank.some(m=>m.bankRef===bankRef),"Mã ngân hàng đã ghi nhận. Mở lại giao dịch để xử lý.",409);
    const paidAt=clean(x.paidAt,35);
    requireThat(/^\d{4}-\d{2}-\d{2}T/.test(paidAt)&&Number.isFinite(Date.parse(paidAt))&&Date.parse(paidAt)<=Date.parse(at)+300000,
      "Thời điểm giao dịch ngân hàng không hợp lệ.");
    const memo=text(x.memo,"Nội dung sao kê",180);
    const references=s.bills.filter(b=>memo.toUpperCase().includes(b.receiptRef));
    const b=x.billId?item(s,"bills",x.billId):references.length===1?references[0]:null;
    const row={id:uid(),bankRef,amount:vnd(x.amount),memo,paidAt:new Date(paidAt).toISOString(),
      billId:b?.id??null,areaId:b?.areaId??null,routeId:b?.routeId??null,period:b?.period??null,employeeId:null,state:"unmatched",applied:0,excess:0,at,actor:u.name};
    s.bank.push(row);
    audit(s,u,at,"Ghi giao dịch sao kê",row.id);
    if(b&&row.memo.toUpperCase().includes(b.receiptRef))applyBank(s,u,row,b,at,users);
    return row;
  },
  matchBank(s,u,x,at,users){
    may(u,"office","admin");
    const row=item(s,"bank",x.id),b=item(s,"bills",x.billId);
    requireThat(row.state==="unmatched","Giao dịch đã được xử lý.",409);
    const reason=text(x.reason,"Căn cứ xác minh giao dịch",240);
    applyBank(s,u,row,b,at,users);
    audit(s,u,at,"Ghép giao dịch thủ công",row.id,reason);
    return row;
  },
  bankRefund(s,u,x,at){
    may(u,"office","admin");
    const row=item(s,"bank",x.id);
    requireThat(row.state==="excess"&&row.excess>0&&!row.refundedAt,"Giao dịch không còn chênh lệch thừa.");
    const refundRef=text(x.ref,"Mã giao dịch hoàn tiền",64);
    requireThat(!s.bank.some(b=>b.refunds?.some(r=>r.ref===refundRef)),"Mã hoàn tiền đã ghi nhận.",409);
    row.refunds??=[];
    row.refunds.push({ref:refundRef,amount:row.excess,at,by:u.name});
    row.refundedAt=at;row.refundRef=refundRef;
    audit(s,u,at,"Ghi nhận đã hoàn tiền thừa",row.id,text(x.reason,"Lý do hoàn tiền",240));
    return row;
  },
  correct(s,u,x,at){
    may(u,"office","admin");
    const row=item(s,"payments",x.id);
    requireThat(!row.voidAt,"Phiếu thu đã được điều chỉnh.",409);
    const reason=text(x.reason,"Lý do điều chỉnh",240);
    row.voidAt=at;row.voidBy=u.name;row.voidReason=reason;
    if(row.bankId){
      const bank=item(s,"bank",row.bankId);
      bank.applied=0;
      bank.excess=0;
      delete bank.refundedAt;
      delete bank.refundRef;
      bank.state="unmatched";
    }
    audit(s,u,at,"Đảo phiếu thu",row.ref,reason);
    return row;
  },
  deposit(s,u,x,at){
    may(u,"office","admin");
    const values=Array.isArray(x.items)?x.items:[];
    requireThat(values.length&&values.length<=250&&new Set(values.map(p=>p.id)).size===values.length,"Chọn các phiếu tiền mặt để bàn giao.");
    const groupId=uid(),lines=values.map(p=>{
      const payment=item(s,"payments",p.id),amount=vnd(p.amount);
      requireThat(payment.method==="cash"&&!payment.voidAt&&payment.employeeId===x.crewId,
        "Phiếu không thuộc tiền mặt của người bàn giao.");
      requireThat(amount<=payment.amount-cashDeposited(s,payment),"Khoản bàn giao vượt tiền còn giữ.",409);
      return {id:uid(),groupId,paymentId:payment.id,billId:payment.billId,employeeId:payment.employeeId,amount,at,receivedBy:u.name};
    });
    s.deposits.push(...lines);
    audit(s,u,at,"Nhận bàn giao tiền mặt",groupId,clean(x.note,200));
    return {id:groupId,total:lines.reduce((n,p)=>n+p.amount,0)};
  },
  adjustCash(s,u,x,at){
    may(u,"office","admin");
    const payment=item(s,"payments",x.id);
    requireThat(payment.method==="cash"&&payment.voidAt&&!payment.cashCorrection&&cashDeposited(s,payment)>0,
      "Phiếu không còn khoản tiền mặt cần điều chỉnh.");
    const reason=text(x.reason,"Lý do và chứng từ điều chỉnh",240);
    payment.cashCorrection={at,by:u.name,amount:cashDeposited(s,payment),reason};
    audit(s,u,at,"Xử lý tiền đã bàn giao của phiếu đảo",payment.ref,reason);
    return payment;
  },
};
function recentHelper(b,at){
  const h=b.assistance,elapsed=h?Date.parse(at)-Date.parse(h.at):Infinity;
  return elapsed>=0&&elapsed<=30*60*1000?h:null;
}
function applyBank(s,u,row,b,at,users){
  const available=row.amount-(row.refunds??[]).reduce((n,r)=>n+r.amount,0);
  requireThat(available>0,"Giao dịch đã hoàn toàn bộ số tiền.");
  const claim=pending(s,b),amount=Math.min(available,due(s,b));
  const helper=claim ? claim.employeeId?{id:claim.employeeId,name:claim.employee??users.find(x=>x.id===claim.employeeId)?.name}:null : recentHelper(b,row.paidAt);
  Object.assign(row,{billId:b.id,areaId:b.areaId,routeId:b.routeId,period:b.period,employeeId:helper?.id??null,
    applied:amount,excess:available-amount,verifiedAt:at,verifiedBy:u.name});
  row.state=row.excess?"excess":amount<due(s,b)?"partial":"matched";
  if(amount>0)makeReceipt(s,u,b,at,amount,"transfer",helper?"assisted":"self",helper,row.paidAt,row.id);
  closeClaim(s,b,"confirmed",at);
  audit(s,u,at,"Đối soát chuyển khoản",row.id,row.state);
}
export const cashDeposited=(s,p)=>s.deposits.filter(d=>d.paymentId===p.id).reduce((n,d)=>n+d.amount,0);
export function mutate(s,u,name,body,at,users){
  requireThat(Object.hasOwn(actions,name),"Không tìm thấy nghiệp vụ.",404);
  return actions[name](s,u,body??{},at,users);
}
export function privateState(s,u,company,users,now){
  const identity={id:u.id,role:u.role,name:u.name,email:u.email,householdId:u.household_id??null};
  const common={me:identity,company:{name:company.name,slug:company.slug},now,types:householdTypes};
  const cleanStops=shifts=>shifts.map(shift=>({...shift,stops:shift.stops.filter(stop=>stop.householdId===u.household_id)}));
  if(["admin","office"].includes(u.role))return {...common,...s,members:users.map(({id,name,email,role,active,household_id})=>({id,name,email,role,active,householdId:household_id}))};
  if(u.role==="dispatch")return {...common,areas:s.areas,routes:s.routes,shifts:s.shifts,households:s.households,
    members:users.filter(x=>x.role==="crew"&&x.active).map(({id,name,role,active})=>({id,name,role,active}))};
  const shifts=u.role==="crew"?s.shifts.filter(x=>x.crewId===u.id):cleanStops(s.shifts).filter(x=>x.stops.length);
  const ids=new Set(u.role==="resident"?[u.household_id]:shifts.flatMap(x=>x.stops.map(stop=>stop.householdId)));
  const bills=s.bills.filter(x=>ids.has(x.householdId)).map(b=>({...b,remaining:due(s,b),state:billStatus(s,b,now)}));
  const billIds=new Set(bills.map(x=>x.id));
  const households=s.households.filter(x=>ids.has(x.id)).map(({id,name,address,routeId,type})=>({id,name,address,routeId,type}));
  const routeIds=new Set([...shifts.map(x=>x.routeId),...households.map(x=>x.routeId)]);
  const areas=s.areas.filter(a=>s.routes.some(r=>routeIds.has(r.id)&&r.areaId===a.id));
  const config=s.config.map(({id,bank,bin,account,holder})=>({id,bank,bin,account,holder}));
  return {...common,shifts,bills,households,routes:s.routes.filter(x=>routeIds.has(x.id)),areas,config,
    payments:s.payments.filter(x=>billIds.has(x.billId)),claims:s.claims.filter(x=>billIds.has(x.billId)).map(({id,billId,state,channel,at})=>({id,billId,state,channel,at})),
    deposits:u.role==="crew"?s.deposits.filter(x=>x.employeeId===u.id):[]};
}

