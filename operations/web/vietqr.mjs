// NAPAS247 transfer to bank account. Tag 62/08 carries the invoice reference.
function tag(id,value){return id+String(value.length).padStart(2,"0")+value;}
export function crc16(value){
  let crc=0xffff;
  for(const ch of value){
    crc^=ch.charCodeAt(0)<<8;
    for(let i=0;i<8;i++)crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4,"0");
}
export function vietqr({bin,account},amount,reference){
  if(!/^\d{6}$/.test(bin)||!/^\d{4,19}$/.test(account)||!Number.isSafeInteger(amount)||amount<1||!/^[A-Z0-9]{1,25}$/.test(reference))throw Error("Thông tin QR không hợp lệ.");
  const accountInfo=tag("00",bin)+tag("01",account);
  const beneficiary=tag("00","A000000727")+tag("01",accountInfo)+tag("02","QRIBFTTA");
  const payload=tag("00","01")+tag("01","12")+tag("38",beneficiary)+tag("53","704")+tag("54",String(amount))+tag("58","VN")+tag("62",tag("08",reference))+"6304";
  return payload+crc16(payload);
}
