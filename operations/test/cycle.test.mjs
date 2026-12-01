import test from "node:test";
import assert from "node:assert/strict";
import {createCipheriv,createPublicKey,publicEncrypt,randomBytes,constants} from "node:crypto";
import {localDay} from "../src/domain.mjs";

const origin="https://rac-dung-lich-pilot.vercel.app";
const requestURL=new URL(process.env.RDL_TEST_URL??origin);
const recipient=requestURL.searchParams.get("recipient");

function client(){
  let cookie="";
  return async(path,body)=>{
    const headers=new Headers(cookie?{cookie}:{});
    if(body!==undefined){headers.set("origin",origin);headers.set("content-type","application/json");}
    const response=await fetch(origin+path,{headers,method:body===undefined?"GET":"POST",
      ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:"error",signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error(path+" returned HTTP "+response.status);
    const next=response.headers.get("set-cookie");
    if(next)cookie=next.split(";")[0];
    return response.json();
  };
}
function seal(credential,key){
  const aes=randomBytes(32),iv=randomBytes(12);
  const cipher=createCipheriv("aes-256-gcm",aes,iv);
  const data=Buffer.concat([cipher.update(JSON.stringify(credential),"utf8"),cipher.final()]);
  return [publicEncrypt({key,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:"sha256"},aes),iv,cipher.getAuthTag(),data]
    .map(part=>part.toString("base64url")).join(".");
}

test("Tạo và xác minh tài khoản demo theo từng vai trò",{skip:!recipient},async()=>{
  assert.equal(requestURL.origin,origin);
  const key=createPublicKey({key:Buffer.from(recipient,"base64url"),format:"der",type:"spki"});
  assert.equal(key.asymmetricKeyType,"rsa");
  assert.ok(key.asymmetricKeyDetails.modulusLength>=2048);
  const slug="nang-moi-demo-"+randomBytes(3).toString("hex");
  const company="Khu Phố Nắng Mới · Demo";
  const accounts=[
    {role:"admin",label:"Quản trị",name:"Quản trị Nắng Mới",email:"quantri@example.test"},
    {role:"dispatch",label:"Điều phối",name:"Điều phối Nắng Mới",email:"dieuphoi@example.test"},
    {role:"crew",label:"Nhân viên thu gom",name:"Thu gom Nắng Mới",email:"thugom@example.test"},
    {role:"office",label:"Kế toán",name:"Kế toán Nắng Mới",email:"ketoan@example.test"},
    {role:"resident",label:"Hộ dân còn phí",name:"Hộ mẫu A",email:"hodan-a@example.test",householdId:"HG-A"},
    {role:"resident",label:"Hộ dân có phiếu thu",name:"Hộ mẫu B",email:"hodan-b@example.test",householdId:"HG-B"},
  ].map(entry=>({...entry,password:randomBytes(12).toString("base64url")}));
  const demo={slug,company,accounts};
  const packet=seal(demo,key);

  const admin=client();
  await admin("/api/register",{slug,company,...accounts[0]});
  const action=(session,name,body)=>session("/api/actions/"+name,body);
  await action(admin,"setup",{bank:"Ngân hàng mô phỏng · Không chuyển tiền",bin:"000000",account:"00000000000",holder:"TAI KHOAN MAU"});
  await action(admin,"area",{code:"K1",name:"Khu phố Nắng Mới"});
  await action(admin,"route",{code:"T01",areaId:"K1",name:"Tuyến Công viên",weekdays:[0,1,2,3,4,5,6],start:"18:00",end:"19:30"});
  await action(admin,"households",{rows:[
    {code:"HG-A",name:"Hộ mẫu A",type:"Nhà ở",address:"Địa chỉ mô phỏng A",routeId:"T01"},
    {code:"HG-B",name:"Hộ mẫu B",type:"Nhà ở",address:"Địa chỉ mô phỏng B",routeId:"T01",fee:55000},
    {code:"HG-C",name:"Quán mẫu C",type:"Quán ăn / Bếp ăn",address:"Địa chỉ mô phỏng C",routeId:"T01",fee:70000},
  ]});

  const sessions={admin};
  for(const account of accounts.slice(1)){
    const {password,...invite}=account;
    const {token}=await admin("/api/invite",invite);
    const session=client();
    await session("/api/accept",{token,password});
    sessions[account.email]=session;
  }
  const crewId=(await admin("/api/state")).members.find(m=>m.role==="crew").id;
  const today=localDay(),period=today.slice(0,7);
  const tomorrow=localDay(new Date(Date.now()+86400000));
  const due=localDay(new Date(Date.now()+10*86400000));

  const dispatch=sessions["dieuphoi@example.test"],crew=sessions["thugom@example.test"],office=sessions["ketoan@example.test"];
  const shift=await action(dispatch,"shift",{routeId:"T01",crewId,day:today});
  await action(dispatch,"shift",{routeId:"T01",crewId,day:tomorrow});
  await action(admin,"cycle",{period,due,fee:45000});
  const {bills}=await admin("/api/state");
  const paid=bills.find(b=>b.householdId==="HG-B");
  const receipt=await action(crew,"cash",{billId:paid.id,amount:55000});
  await action(office,"deposit",{crewId,items:[{id:receipt.id,amount:20000}],note:"Bàn giao mẫu, không phát sinh tiền thật"});
  await action(crew,"stop",{shiftId:shift.id,householdId:"HG-B",state:"done"});

  for(const account of accounts){
    const fresh=client();
    await fresh("/api/login",{slug,email:account.email,password:account.password});
    const state=await fresh("/api/state");
    assert.equal(state.me.role,account.role);
    if(account.householdId){
      assert.equal(state.me.householdId,account.householdId);
      assert.equal(state.bills.length,1);
      assert.equal(state.bills[0].householdId,account.householdId);
      assert.equal(state.payments.length,account.householdId==="HG-B"?1:0);
    }
    if(account.role==="crew")assert.equal(state.shifts.length,2);
    if(account.role==="dispatch")assert.equal(state.bills,undefined);
  }
  console.log("Demo accounts successfully verified: 6; households: 3; shifts: 2.");
  console.log("RDL_DEMO_SEALED="+packet);
});
