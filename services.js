(function () {
  "use strict";

  const L=globalThis.Ledger;
  const requests=d=>d.specialRequests || [];
  const find=(d,id)=>requests(d).find(r=>r.id===id);
  const canVisit=(r,id)=>Boolean(L.collector(id)?.points.includes(r.point));
  const pending=r=>["new","quoted","scheduled"].includes(r.state);
  const photoOK=p=>typeof p==="string" && p.length<=205000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(p);
  const text=(v,size)=>String(v ?? "").trim().slice(0,size);

  function validDay(value) {
    const date=new Date(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value;
  }
  const validTime=v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  const validPhone=v=>/^\+?[0-9() .-]+$/.test(v) && /^\d{8,15}$/.test(v.replace(/\D/g,""));

  function create(data,owner,input,at) {
    const h=L.home(data,owner);
    const title=text(input.title,85), description=text(input.description,650);
    const contact=text(input.contact,100), phone=text(input.phone,26);
    if (!h || !["bulky","resale"].includes(input.kind) || !title || !description || !contact || !validPhone(phone)) {
      throw new Error("Nhập tên món đồ, mô tả và thông tin liên hệ hợp lệ.");
    }
    if (input.photo && !photoOK(input.photo)) throw new Error("Ảnh chưa hợp lệ. Chọn ảnh JPEG, PNG hoặc WebP và thử lại.");
    data.specialRequests ??= [];
    const number=data.specialRequests.length+1;
    const r={
      id:"YC-"+String(number).padStart(4,"0"), number, kind:input.kind,
      houseId:h.id, point:h.point, address:h.address, title, description, contact, phone,
      photo:input.photo || null, state:"new", createdAt:at, appointment:null, billId:null, paidOut:null,
      events:[{type:"new", at, actor:h.id}],
    };
    data.specialRequests.push(r);
    return r;
  }

  function quote(data,id,input,today,at,actor) {
    const r=find(data,id);
    if (!r || !["new","quoted"].includes(r.state)) throw new Error("Yêu cầu đã thay đổi. Hãy mở lại.");
    const person=input.collectorId;
    if (!canVisit(r,person) || (actor!=="Điều phối" && (r.kind!=="resale" || actor!==person))) {
      throw new Error("Chọn nhân viên phụ trách đúng điểm thu gom.");
    }
    if (!Number.isSafeInteger(input.amount) || input.amount<=0 || input.amount>100000000) {
      throw new Error("Nhập mức phí hoặc giá thu mua hợp lệ.");
    }
    if (!validDay(input.day) || input.day<today || !validTime(input.start) || !validTime(input.end) || input.start>=input.end) {
      throw new Error("Chọn ngày hẹn hợp lệ và giờ kết thúc sau giờ bắt đầu.");
    }
    r.appointment={day:input.day,start:input.start,end:input.end,collectorId:person,amount:input.amount,quotedAt:at};
    r.state="quoted";
    r.events.push({type:"quoted",at,actor,amount:input.amount});
    return r;
  }

  function respond(data,id,owner,accept,at) {
    const r=find(data,id);
    if (!r || r.houseId!==owner || r.state!=="quoted") throw new Error("Đề nghị đã thay đổi. Hãy mở lại.");
    r.state=accept ? "scheduled" : "declined";
    r.events.push({type:r.state,at,actor:owner});
    return r;
  }

  function withdraw(data,id,owner,at) {
    const r=find(data,id);
    if (!r || r.houseId!==owner || !["new","quoted"].includes(r.state)) throw new Error("Chỉ hủy được yêu cầu chưa chốt lịch.");
    r.state="cancelled";
    r.events.push({type:"cancelled",at,actor:owner});
  }

  function pass(data,id,operator,at) {
    const r=find(data,id);
    if (!r || r.kind!=="resale" || r.state!=="new" || !canVisit(r,operator)) throw new Error("Yêu cầu này đã thay đổi.");
    r.state="passed";
    r.events.push({type:"passed",at,actor:operator});
  }

  function complete(data,id,operator,localDay,at) {
    const r=find(data,id);
    if (!r || r.state!=="scheduled" || r.appointment.collectorId!==operator) {
      throw new Error("Chỉ nhân viên đã được phân công mới hoàn tất lượt hẹn.");
    }
    if (r.kind==="bulky") {
      const h=L.home(data,r.houseId);
      const billId="PT-DB-"+String(r.number).padStart(4,"0");
      if (L.billById(data,billId)) throw new Error("Phiếu phí đã tồn tại.");
      data.bills.unshift({
        id:billId, houseId:r.houseId, period:localDay.slice(0,7), due:localDay,
        householdName:h.name, householdAddress:r.address, servicePoint:r.point,
        specialId:r.id, items:[{label:"Thu gom cồng kềnh",amount:r.appointment.amount}],
      });
      r.billId=billId;
    } else {
      r.paidOut={amount:r.appointment.amount, at, operator};
    }
    r.state="completed";
    r.events.push({type:"completed",at,actor:operator});
    return r;
  }

  function register(data,input,at) {
    const area=text(input.area,120), unit=text(input.unit,130), person=text(input.person,100), phone=text(input.phone,26);
    if (!["ward","collector"].includes(input.type) || !area || !unit || !person || !validPhone(phone)) {
      throw new Error("Nhập địa bàn, đơn vị và thông tin liên hệ hợp lệ.");
    }
    data.rollout ??= [];
    if (data.rollout.some(item=>item.unit.toLocaleLowerCase("vi-VN")===unit.toLocaleLowerCase("vi-VN") && item.phone===phone)) {
      throw new Error("Đơn vị này đã có đăng ký trong bản dùng thử.");
    }
    data.rollout.push({id:"DK-"+String(data.rollout.length+1).padStart(3,"0"),type:input.type,area,unit,person,phone,at});
  }

  globalThis.ServiceRequests={requests,find,canVisit,pending,photoOK,create,quote,respond,withdraw,pass,complete,register};
})();
