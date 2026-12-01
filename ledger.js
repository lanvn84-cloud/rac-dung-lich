(function () {
  "use strict";

  const collectors = [
    {id:"NV-01", name:"Nguyễn Văn Minh", points:["D01","D02"]},
    {id:"NV-02", name:"Trần Quốc Hòa", points:["D03"]},
  ];
  const points = [
    {id:"D01", name:"Điểm 01", address:"Hẻm 16"},
    {id:"D02", name:"Điểm 02", address:"Hẻm 28"},
    {id:"D03", name:"Điểm 03", address:"Hẻm 42"},
  ];
  const householdTypes = {
    residential:"Nhà ở",
    lodging:"Nhà trọ / Chung cư",
    eatery:"Quán ăn / Bếp ăn",
    restaurant:"Nhà hàng",
    cafe:"Quán cà phê / Đồ uống",
    retail:"Cửa hàng / Tạp hóa",
    market:"Chợ / Siêu thị",
    office:"Cơ quan / Văn phòng",
    school:"Trường học",
    hotel:"Khách sạn / Nhà nghỉ",
    other:"Cơ sở khác",
  };
  const sampleHomes = [
    {id:"HG-028", name:"Hộ An", address:"28/12, Đường Nắng Mới", point:"D02", type:"residential"},
    {id:"HG-029", name:"Hộ Hạnh", address:"28/16, Đường Nắng Mới", point:"D02", type:"retail"},
    {id:"HG-016", name:"Hộ Lâm", address:"16/5, Đường Nắng Mới", point:"D01", type:"eatery"},
    {id:"HG-042", name:"Hộ Phương", address:"42/7, Đường Nắng Mới", point:"D03", type:"restaurant"},
  ];
  const activePeriod = "2026-12";
  const visitDay = "2026-12-01";
  const feedbackTopics = ["Xe chưa đến theo lịch","Rác còn tại điểm hẹn","Rác rơi vãi sau khi thu"];
  const incidentTypes = ["Lối vào bị cản trở","Không tìm thấy vị trí đặt rác","Sự cố xe thu gom"];
  const collector = id => collectors.find(item => item.id === id);
  const home = (data,id) => data.households.find(item => item.id === id);
  const point = id => points.find(item => item.id === id);
  const allows = (data,collectorId,houseId) => Boolean(collector(collectorId)?.points.includes(home(data,houseId)?.point));
  const canCollectBill = (data,operator,bill) => bill.servicePoint ? Boolean(collector(operator)?.points.includes(bill.servicePoint)) : allows(data,operator,bill.houseId);
  const billRef = (houseId, period) => "PT-" + period.slice(2).replace("-","") + "-" + houseId.slice(3);
  const billFor = (houseId, period, due=period+"-10", fee=45000, household=sampleHomes.find(h=>h.id===houseId)) => ({
    id:billRef(houseId, period), houseId, period,
    householdName:household?.name, householdAddress:household?.address,
    due, items:[{label:"Dịch vụ thu gom rác sinh hoạt", amount:fee}],
  });
  const amountOf = bill => bill.items.reduce((total,item) => total+item.amount,0);
  const reference = (bill, method) => ({qr:"QR-",cash:"TM-"})[method] + bill.id.slice(3);

  function seed() {
    const bills = [activePeriod,"2026-11","2026-10"].flatMap(period => sampleHomes.map(h => billFor(h.id, period)));
    bills.push(billFor("HG-042","2026-09"));
    const data = {
      bills, payments:[], batches:[], households:[], reminders:[],
      route:{start:"18:00",end:"19:30",changedAt:null,stops:{D01:"done",D02:"waiting",D03:"waiting"},incidents:{}},
      tickets:[{id:"PA-001", houseId:"HG-042", topic:1, note:"Rác còn ở đầu hẻm sau giờ thu gom.", status:"new", assignedTo:null, at:"2026-12-01T03:35:00Z", events:[]}],
    };
    hydrate(data);
    const listed = [
      ["HG-016",activePeriod,"qr",null,"2026-12-01T04:18:00Z"],
      ["HG-042",activePeriod,"cash","NV-02","2026-12-01T05:12:00Z"],
      ["HG-028","2026-11","qr","NV-01","2026-11-05T11:46:00Z"],
      ["HG-029","2026-11","cash","NV-01","2026-11-05T11:55:00Z"],
      ["HG-016","2026-11","qr",null,"2026-11-06T02:37:00Z"],
      ["HG-042","2026-11","qr",null,"2026-11-07T13:08:00Z"],
      ["HG-028","2026-10","cash","NV-01","2026-10-07T11:05:00Z"],
      ["HG-029","2026-10","qr",null,"2026-10-07T11:20:00Z"],
      ["HG-016","2026-10","qr",null,"2026-10-08T08:29:00Z"],
      ["HG-042","2026-10","qr",null,"2026-10-09T06:45:00Z"],
    ];
    for (const [houseId,period,method,operator,at] of listed) {
      recordPayment(data,billRef(houseId,period),method,operator,at);
    }
    receiveCash(data,{collectorId:"NV-01", batchId:null, paymentIds:[reference(billFor("HG-028","2026-10"),"cash")], amount:45000, note:"Kiểm đủ tiền kỳ tháng 10."},"2026-10-07T13:26:00Z");
    return data;
  }

  function hydrate(data) {
    if (!data.households?.length) data.households=sampleHomes.map(h=>({...h,fee:null}));
    data.reminders ??= [];
    for (const [billId,at] of Object.entries(data.cashReports ?? {})) {
      if (billById(data,billId) && !paymentOf(data,billId) && typeof at==="string" && Number.isFinite(Date.parse(at))) {
        recordPayment(data,billId,"cash",null,at);
      }
    }
    delete data.cashReports;
    return data;
  }

  const billById = (data,id) => data.bills.find(bill => bill.id===id);
  const paymentOf = (data,id) => data.payments.find(payment => payment.billId===id);
  const batchOf = (data,id) => data.batches.find(batch => batch.paymentIds.includes(id));
  const deposited = batch => batch.deposits.reduce((total,item)=>total+item.amount,0);
  const isSelfPayment = p => p?.channel==="Hộ tự thanh toán";
  const isSelfCash = p => p?.method==="cash" && isSelfPayment(p);
  const isCollectedCash = p => p.method==="cash" && !isSelfCash(p);
  const cashLoose = (data,id) => data.payments.filter(p=>isCollectedCash(p) && p.collectorId===id && !batchOf(data,p.id));
  const batchOfId = (data,id) => data.batches.find(batch=>batch.id===id);
  const paymentById = (data,id) => data.payments.find(payment=>payment.id===id);
  const totalPayments = payments => payments.reduce((total,p)=>total+p.amount,0);

  function validateFee(fee) {
    if (!Number.isSafeInteger(fee) || fee<=0) throw new Error("Mức thu phải là số nguyên lớn hơn 0.");
  }

  function validateCycle(period,due,fee) {
    const date=new Date(due);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(due) || !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0,10)!==due || due<period+"-01") {
      throw new Error("Hạn đóng phải là ngày hợp lệ từ đầu kỳ trở đi.");
    }
    validateFee(fee);
  }

  function issuePeriod(data,period,due,fee) {
    validateCycle(period,due,fee);
    if (data.bills.some(bill=>bill.period===period && !bill.specialId)) throw new Error("Kỳ này đã lập phiếu phí.");
    const bills=data.households.map(h=>billFor(h.id,period,due,h.fee ?? fee,h));
    data.bills.unshift(...bills);
    return bills.length;
  }

  function issueForHouse(data,houseId,period,due,fee) {
    const h=home(data,houseId);
    if (!h) throw new Error("Hộ dân không hợp lệ.");
    validateCycle(period,due,fee);
    const id=billRef(h.id,period);
    if (billById(data,id)) throw new Error("Hộ này đã có phiếu trong kỳ.");
    data.bills.unshift(billFor(h.id,period,due,fee,h));
    return id;
  }

  function updateHouse(data,values,editing) {
    const record={
      id:values.id.trim().toUpperCase(),name:values.name.trim().slice(0,100),
      address:values.address.trim().slice(0,180),point:values.point,type:values.type || null,fee:values.fee,
    };
    if (!/^HG-\d{3,6}$/.test(record.id) || !record.name || !record.address || !point(record.point)) {
      throw new Error("Nhập mã hộ theo mẫu HG-030, tên hộ, địa chỉ và điểm thu gom.");
    }
    if ((!editing || record.type) && !Object.hasOwn(householdTypes,record.type)) {
      throw new Error("Chọn loại hộ/cơ sở hợp lệ.");
    }
    if (record.fee!==null) validateFee(record.fee);
    const existing=home(data,record.id);
    if (existing && !editing) throw new Error("Mã hộ đã tồn tại.");
    if (!existing && editing) throw new Error("Hồ sơ đã thay đổi. Vui lòng mở lại.");
    if (existing) {
      for (const bill of data.bills.filter(b=>b.houseId===existing.id)) {
        bill.householdName ??= existing.name;
        bill.householdAddress ??= existing.address;
      }
      Object.assign(existing,record);
    } else {
      data.households.push(record);
    }
    return record;
  }

  function updateBillFee(data,billId,fee) {
    validateFee(fee);
    const bill=billById(data,billId);
    if (!bill || paymentOf(data,bill.id)) throw new Error("Chỉ chỉnh được phiếu chưa thanh toán.");
    bill.items[0].amount=fee;
  }

  const hasReminder = (data,billId,day) => data.reminders.some(r=>r.billId===billId && r.day===day);

  function sendReminder(data,billId,at,day) {
    const bill=billById(data,billId);
    if (!bill || paymentOf(data,bill.id)) throw new Error("Chỉ nhắc các phiếu chưa thanh toán.");
    if (hasReminder(data,billId,day)) throw new Error("Phiếu đã được nhắc trong hôm nay.");
    const item={id:"NH-"+String(data.reminders.length+1).padStart(3,"0"),billId:bill.id,houseId:bill.houseId,at,day,readAt:null};
    data.reminders.push(item);
    return item;
  }

  function recordPayment(data,billId,method,operator,at) {
    const bill = billById(data,billId);
    if (!bill || !["qr","cash"].includes(method)) throw new Error("Phiếu thu không hợp lệ.");
    if (paymentOf(data,billId)) throw new Error("Phiếu này đã được thanh toán.");
    if (operator!==null && !canCollectBill(data,operator,bill)) {
      throw new Error("Nhân viên chỉ thu phí cho các hộ trong tuyến được giao.");
    }
    const payment = {
      id:reference(bill,method), billId, method, amount:amountOf(bill), at,
      collectorId:operator || null, channel:operator ? "Tại cửa" : "Hộ tự thanh toán",
    };
    data.payments.push(payment);
    return payment;
  }

  function receiveCash(data, input, at) {
    const {collectorId,batchId,paymentIds,amount,note} = input;
    const existing = batchId ? batchOfId(data,batchId) : null;
    if (batchId && (!existing || existing.collectorId!==collectorId)) throw new Error("Lô bàn giao đã thay đổi. Vui lòng mở lại.");
    if (!batchId && paymentIds.length===0) throw new Error("Chưa có phiếu để bàn giao.");
    const eligible = cashLoose(data,collectorId);
    if (!existing && (new Set(paymentIds).size!==paymentIds.length || paymentIds.some(id=>!eligible.some(item=>item.id===id)))) {
      throw new Error("Danh sách phiếu đã thay đổi. Vui lòng mở lại lô.");
    }
    const batch = existing ?? {
      id:"BG-" + String(data.batches.length+1).padStart(3,"0"),
      collectorId, paymentIds:paymentIds.slice(),
      expected:totalPayments(eligible.filter(p=>paymentIds.includes(p.id))), deposits:[],
    };
    const remaining = batch.expected - deposited(batch);
    if (!Number.isSafeInteger(amount) || amount<=0 || amount>remaining) {
      throw new Error("Nhập số thực nhận lớn hơn 0 và tối đa " + remaining.toLocaleString("vi-VN") + " đ.");
    }
    if (amount<remaining && !note.trim()) throw new Error("Nhập lý do khi số thực nhận thấp hơn số phải nộp.");
    batch.deposits.push({amount, note:note.trim(), at, actor:"Kế toán"});
    if (!existing) data.batches.push(batch);
    return batch;
  }

  function verifySelfCash(data,billId,at) {
    const payment=paymentOf(data,billId);
    if (!isSelfCash(payment) || payment.verifiedAt) throw new Error("Khoản tiền mặt này không còn chờ đối chiếu.");
    payment.verifiedAt=at;
  }

  function reconciliation(data,payment) {
    if (!payment) return {state:"unpaid", at:null};
    if (payment.method!=="cash") return {state:"cleared", at:payment.at};
    if (isSelfCash(payment)) return {state:payment.verifiedAt ? "cleared" : "review",at:payment.verifiedAt ?? null};
    const batch = batchOf(data,payment.id);
    if (!batch) return {state:"pending",at:null};
    if (deposited(batch)<batch.expected) return {state:"short",at:null,batch};
    return {state:"cleared",at:batch.deposits.at(-1)?.at ?? null,batch};
  }

  function cashSummary(data,id) {
    const payments = data.payments.filter(p=>isCollectedCash(p) && p.collectorId===id);
    const batches = data.batches.filter(batch=>batch.collectorId===id);
    const received = batches.reduce((total,batch)=>total+deposited(batch),0);
    return {collected:totalPayments(payments), received, remaining:totalPayments(payments)-received, payments, batches};
  }

  function migrate(old) {
    const data = seed();
    if (old.start && old.end) Object.assign(data.route,{start:old.start,end:old.end,changedAt:null});
    if (old.stops) Object.assign(data.route.stops,old.stops);
    if (old.incidents) Object.assign(data.route.incidents,old.incidents);
    for (const previous of old.bills ?? []) {
      if (!previous.payment) continue;
      const bill = billById(data,previous.id);
      if (!bill) continue;
      const seeded = paymentOf(data,previous.id);
      if (seeded) {
        if (seeded.method==="cash" && previous.reconciled && !batchOf(data,seeded.id)) {
          receiveCash(data,{collectorId:seeded.collectorId,paymentIds:[seeded.id],amount:seeded.amount,note:"Đã đối soát trong bản trước."},null);
        }
        continue;
      }
      const person = previous.payment==="cash" ? null : undefined;
      if (previous.payment==="cash") {
        data.payments.push({id:reference(bill,"cash"),billId:bill.id,method:"cash",amount:amountOf(bill),at:null,collectorId:person,channel:"Dữ liệu từ bản trước"});
        if (previous.reconciled) receiveCash(data,{collectorId:null,paymentIds:[reference(bill,"cash")],amount:amountOf(bill),note:"Đã đối soát trong bản trước."},null);
      } else if (previous.payment==="qr") {
        recordPayment(data,bill.id,"qr",null,null).channel = "Dữ liệu từ bản trước";
      }
    }
    for (const ticket of old.tickets ?? []) {
      if (!home(data,ticket.house)) continue;
      const migrated = {
        id:ticket.id,houseId:ticket.house,topic:Math.max(0,feedbackTopics.indexOf(ticket.reason)),
        note:ticket.note || "",status:ticket.status,at:null,events:[],
        assignedTo:ticket.status==="new" ? null : collectors.find(c=>allows(data,c.id,ticket.house))?.id ?? null,
      };
      const existing = data.tickets.find(t=>t.id===ticket.id);
      if (existing) Object.assign(existing,migrated);
      else data.tickets.push(migrated);
    }
    return data;
  }

  globalThis.Ledger = {
    collectors, points, householdTypes, activePeriod, visitDay, feedbackTopics, incidentTypes,
    collector, home, point, allows, canCollectBill, billRef, amountOf, seed, hydrate, migrate, billById, paymentOf,
    batchOf, batchOfId, paymentById, deposited, cashLoose, totalPayments,
    issuePeriod, issueForHouse, updateHouse, updateBillFee, hasReminder, sendReminder,
    recordPayment, verifySelfCash, isSelfPayment, isSelfCash, isCollectedCash, receiveCash, reconciliation, cashSummary,
  };
})();
