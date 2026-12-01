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
  const homes = [
    {id:"HG-028", name:"Hộ An", address:"28/12, Đường Nắng Mới", point:"D02"},
    {id:"HG-029", name:"Hộ Hạnh", address:"28/16, Đường Nắng Mới", point:"D02"},
    {id:"HG-016", name:"Hộ Lâm", address:"16/5, Đường Nắng Mới", point:"D01"},
    {id:"HG-042", name:"Hộ Phương", address:"42/7, Đường Nắng Mới", point:"D03"},
  ];
  const activePeriod = "2026-12";
  const visitDay = "2026-12-01";
  const feedbackTopics = ["Xe chưa đến theo lịch","Rác còn tại điểm hẹn","Rác rơi vãi sau khi thu"];
  const incidentTypes = ["Lối vào bị cản trở","Không tìm thấy vị trí đặt rác","Sự cố xe thu gom"];
  const collector = id => collectors.find(item => item.id === id);
  const home = id => homes.find(item => item.id === id);
  const point = id => points.find(item => item.id === id);
  const allows = (collectorId, houseId) => Boolean(collector(collectorId)?.points.includes(home(houseId)?.point));
  const billRef = (houseId, period) => "PT-" + period.slice(2).replace("-","") + "-" + houseId.slice(3);
  const billFor = (houseId, period, due=period+"-10", fee=45000) => ({
    id:billRef(houseId, period), houseId, period,
    due, items:[{label:"Dịch vụ thu gom rác sinh hoạt", amount:fee}],
  });
  const amountOf = bill => bill.items.reduce((total,item) => total+item.amount,0);
  const reference = (bill, method) => ({qr:"QR-",cash:"TM-",wallet:"VI-"})[method] + bill.id.slice(3);

  function seed() {
    const bills = [activePeriod,"2026-11","2026-10"].flatMap(period => homes.map(h => billFor(h.id, period)));
    const data = {
      bills, payments:[], batches:[],
      route:{start:"18:00",end:"19:30",changedAt:null,stops:{D01:"done",D02:"waiting",D03:"waiting"},incidents:{}},
      tickets:[{id:"PA-001", houseId:"HG-042", topic:1, note:"Rác còn ở đầu hẻm sau giờ thu gom.", status:"new", assignedTo:null, at:"2026-12-01T03:35:00Z", events:[]}],
    };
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

  const billById = (data,id) => data.bills.find(bill => bill.id===id);
  const paymentOf = (data,id) => data.payments.find(payment => payment.billId===id);
  const batchOf = (data,id) => data.batches.find(batch => batch.paymentIds.includes(id));
  const deposited = batch => batch.deposits.reduce((total,item)=>total+item.amount,0);
  const cashLoose = (data,id) => data.payments.filter(p=>p.method==="cash" && p.collectorId===id && !batchOf(data,p.id));
  const batchOfId = (data,id) => data.batches.find(batch=>batch.id===id);
  const paymentById = (data,id) => data.payments.find(payment=>payment.id===id);
  const totalPayments = payments => payments.reduce((total,p)=>total+p.amount,0);

  function issuePeriod(data,period,due,fee) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(due) || due<period+"-01" ||
        !Number.isSafeInteger(fee) || fee<=0) throw new Error("Kiểm tra lại kỳ thu, hạn đóng và mức thu.");
    if (data.bills.some(bill=>bill.period===period)) throw new Error("Kỳ này đã lập phiếu phí.");
    data.bills.unshift(...homes.map(h=>billFor(h.id,period,due,fee)));
  }

  function recordPayment(data,billId,method,operator,at) {
    const bill = billById(data,billId);
    if (!bill || !["qr","wallet","cash"].includes(method)) throw new Error("Phiếu thu không hợp lệ.");
    if (paymentOf(data,billId)) throw new Error("Phiếu này đã được thanh toán.");
    if ((method==="cash" || operator) && !allows(operator,bill.houseId)) {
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

  function reconciliation(data,payment) {
    if (!payment) return {state:"unpaid", at:null};
    if (payment.method!=="cash") return {state:"cleared", at:payment.at};
    const batch = batchOf(data,payment.id);
    if (!batch) return {state:"pending",at:null};
    if (deposited(batch)<batch.expected) return {state:"short",at:null,batch};
    return {state:"cleared",at:batch.deposits.at(-1)?.at ?? null,batch};
  }

  function cashSummary(data,id) {
    const payments = data.payments.filter(p=>p.method==="cash" && p.collectorId===id);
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
      if (!home(ticket.house)) continue;
      const migrated = {
        id:ticket.id,houseId:ticket.house,topic:Math.max(0,feedbackTopics.indexOf(ticket.reason)),
        note:ticket.note || "",status:ticket.status,at:null,events:[],
        assignedTo:ticket.status==="new" ? null : collectors.find(c=>allows(c.id,ticket.house))?.id ?? null,
      };
      const existing = data.tickets.find(t=>t.id===ticket.id);
      if (existing) Object.assign(existing,migrated);
      else data.tickets.push(migrated);
    }
    return data;
  }

  globalThis.Ledger = {
    collectors, points, homes, activePeriod, visitDay, feedbackTopics, incidentTypes,
    collector, home, point, allows, billRef, amountOf, seed, migrate, billById, paymentOf,
    batchOf, batchOfId, paymentById, deposited, cashLoose, totalPayments,
    issuePeriod, recordPayment, receiveCash, reconciliation, cashSummary,
  };
})();
