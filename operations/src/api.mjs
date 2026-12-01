import {Fault,clean,text,uid,requireThat,empty,mutate,privateState,may} from "./domain.mjs";

const enc=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
const secret=(n=32)=>hex(crypto.getRandomValues(new Uint8Array(n)));
const sha=async value=>hex(await crypto.subtle.digest("SHA-256",enc.encode(value)));
const lifetime=12*60*60*1000;
const finiteDuration=7*24*60*60*1000;
const responseHeaders={"cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"same-origin"};
function json(body,status=200,headers={}){
  return new Response(JSON.stringify(body),{status,headers:{...responseHeaders,"content-type":"application/json; charset=utf-8",...headers}});
}
function slug(value){
  const s=clean(value,40).toLowerCase();
  requireThat(/^[a-z0-9][a-z0-9-]{2,39}$/.test(s),"Mã công ty cần 3–40 ký tự thường, số hoặc gạch ngang.");
  return s;
}
function email(value){
  const s=clean(value,155).toLowerCase();
  requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s),"Email không hợp lệ.");
  return s;
}
function pass(value){
  requireThat(typeof value==="string"&&value.length>=12&&value.length<=128,"Mật khẩu cần từ 12 đến 128 ký tự.");
  return value;
}
function secureEqual(a,b){
  if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
async function passwordHash(password,salt){
  const raw=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
  let bytes=enc.encode(salt);
  // Separate salt for each block lets this work within the Worker iteration limit.
  for(let i=0;i<6;i++){
    const key=i===0?raw:await crypto.subtle.importKey("raw",bytes,"PBKDF2",false,["deriveBits"]);
    bytes=new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",salt:enc.encode(salt+"."+i),iterations:100000,hash:"SHA-256"},key,256));
  }
  return hex(bytes);
}
const bind=(db,sql,...params)=>db.prepare(sql).bind(...params);
const first=(db,q,...p)=>bind(db,q,...p).first();
const all=async(db,q,...p)=>(await bind(db,q,...p).all()).results;
const run=(db,q,...p)=>bind(db,q,...p).run();
async function limit(db,key,cap=20){
  const now=Date.now(),period=15*60*1000;
  const bucket=await sha(key+"|"+Math.floor(now/period));
  const row=await first(db,"INSERT INTO login_attempts(bucket,attempts,expires_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=login_attempts.attempts+1 RETURNING attempts",bucket,now+period);
  requireThat(row.attempts<=cap,"Thao tác quá nhiều lần. Thử lại sau 15 phút.",429);
}
function ip(request){return request.headers.get("cf-connecting-ip")??request.headers.get("x-vercel-forwarded-for")??"local";}
function sessionToken(request){return /(?:^|; )rdl_session=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get("cookie")??"")?.[1];}
function cookie(request,token,age){
  const secure=new URL(request.url).protocol==="https:"?"; Secure":"";
  return "rdl_session="+token+"; Path=/; Max-Age="+age+"; HttpOnly; SameSite=Strict"+secure;
}
async function session(db,request,memberId){
  const token=secret();
  await run(db,"INSERT INTO sessions VALUES (?,?,?)",await sha(token),memberId,Date.now()+lifetime);
  return json({ok:true},200,{"set-cookie":cookie(request,token,lifetime/1000)});
}
async function actor(db,request){
  const token=sessionToken(request);
  requireThat(token,"Đăng nhập hoặc mở liên kết mời để tiếp tục.",401);
  const u=await first(db,"SELECT m.* FROM sessions s JOIN members m ON m.id=s.member_id WHERE s.token_hash=? AND s.expires_at>? AND m.active=1",await sha(token),Date.now());
  requireThat(u,"Phiên đã hết hạn. Vui lòng đăng nhập lại.",401);
  return u;
}
async function login(db,request,body){
  await limit(db,"login-ip|"+ip(request),45);
  const site=slug(body.slug),account=email(body.email);
  await limit(db,"login-account|"+site+"|"+account,12);
  const given=pass(body.password);
  const row=await first(db,"SELECT m.id,m.password_hash,m.salt FROM members m JOIN companies c ON c.id=m.company_id WHERE c.slug=? AND m.email=? AND m.active=1",site,account);
  const derived=await passwordHash(given,row?.salt??"no-account-salt");
  requireThat(row&&secureEqual(derived,row.password_hash),"Thông tin đăng nhập không đúng.",401);
  return session(db,request,row.id);
}
async function register(db,request,body,env,at){
  await limit(db,"register|"+ip(request),10);
  if(env.REGISTRATION_CODE)requireThat(secureEqual(clean(body.setupCode,120),env.REGISTRATION_CODE),"Mã thiết lập công ty không đúng.",403);
  const workspace=slug(body.slug),name=text(body.company,"Tên công ty"),owner=text(body.name,"Tên người quản trị"),account=email(body.email);
  const password=pass(body.password),salt=secret(16),hash=await passwordHash(password,salt);
  const id=uid(),memberId=uid();
  try{
    await db.batch([
      bind(db,"INSERT INTO companies(id,slug,name,created_at) VALUES (?,?,?,?)",id,workspace,name,at),
      bind(db,"INSERT INTO members(id,company_id,email,name,role,salt,password_hash) VALUES (?,?,?,?,'admin',?,?)",memberId,id,account,owner,salt,hash),
    ]);
  }catch(e){
    if(/unique constraint/i.test(String(e.message)))throw new Fault("Mã công ty đã có. Hãy chọn mã khác.",409);
    throw e;
  }
  return session(db,request,memberId);
}
async function accept(db,request,body,at){
  await limit(db,"accept|"+ip(request),20);
  const token=clean(body.token,64),password=pass(body.password);
  requireThat(/^[0-9a-f]{64}$/.test(token),"Liên kết mời không hợp lệ.");
  const digest=await sha(token),id=uid(),salt=secret(16),hash=await passwordHash(password,salt),now=Date.now();
  const results=await db.batch([
    bind(db,"INSERT INTO members(id,company_id,email,name,role,household_id,salt,password_hash) SELECT ?,company_id,email,name,role,household_id,?,? FROM invites WHERE token_hash=? AND used_at IS NULL AND expires_at>? ON CONFLICT(company_id,email) DO NOTHING",id,salt,hash,digest,now),
    bind(db,"UPDATE invites SET used_at=? WHERE token_hash=? AND used_at IS NULL AND EXISTS(SELECT 1 FROM members WHERE id=?)",at,digest,id),
  ]);
  requireThat(results[0].meta.changes===1,"Lời mời đã dùng, hết hạn hoặc tài khoản đã tồn tại.",409);
  return session(db,request,id);
}
async function invite(db,u,body,at,state){
  may(u,"admin");
  const account=email(body.email),role=clean(body.role,12),name=text(body.name,"Tên người dùng");
  requireThat(["admin","dispatch","office","crew","resident"].includes(role),"Chọn vai trò hợp lệ.");
  const householdId=role==="resident"?clean(body.householdId,24):null;
  if(role==="resident")requireThat(state.households.some(h=>h.id===householdId),"Chọn hộ cần liên kết.");
  requireThat(!await first(db,"SELECT id FROM members WHERE company_id=? AND email=?",u.company_id,account),"Tài khoản đã tồn tại.",409);
  const token=secret(),id=uid(),expiresAt=Date.now()+finiteDuration;
  const record={id,action:"Tạo lời mời",actorId:u.id,actor:u.name,at,target:account,reason:role};
  await db.batch([
    bind(db,"UPDATE invites SET expires_at=0 WHERE company_id=? AND email=? AND used_at IS NULL",u.company_id,account),
    bind(db,"INSERT INTO invites (id,company_id,email,name,role,household_id,token_hash,expires_at,created_by) VALUES (?,?,?,?,?,?,?,?,?)",id,u.company_id,account,name,role,householdId,await sha(token),expiresAt,u.id),
    bind(db,"INSERT INTO records VALUES (?,'audit',?,?)",u.company_id,record.id,JSON.stringify(record)),
  ]);
  return {token,expiresAt};
}
async function deactivate(db,u,body,at){
  may(u,"admin");
  requireThat(body.id!==u.id,"Không thể ngừng tài khoản đang đăng nhập.");
  const entry=await first(db,"SELECT id,name FROM members WHERE company_id=? AND id=? AND active=1",u.company_id,body.id);
  requireThat(entry,"Tài khoản không có trong công ty.",404);
  const record={id:uid(),action:"Ngừng quyền truy cập",actorId:u.id,actor:u.name,at,target:entry.name,reason:text(body.reason,"Lý do",240)};
  await db.batch([
    bind(db,"UPDATE members SET active=0 WHERE company_id=? AND id=?",u.company_id,entry.id),
    bind(db,"DELETE FROM sessions WHERE member_id=?",entry.id),
    bind(db,"INSERT INTO records VALUES (?,'audit',?,?)",u.company_id,record.id,JSON.stringify(record)),
  ]);
  return {ok:true};
}
async function snapshot(db,id){
  const [c,r,m]=await db.batch([
    bind(db,"SELECT * FROM companies WHERE id=?",id),
    bind(db,"SELECT kind,id,data FROM records WHERE company_id=?",id),
    bind(db,"SELECT id,email,name,role,household_id,active FROM members WHERE company_id=?",id),
  ]);
  const company=c.results[0],state=empty(),before=new Map();
  for(const row of r.results){
    const data=JSON.parse(row.data);
    state[row.kind].push(data);
    before.set(row.kind+"/"+row.id,JSON.stringify(data));
  }
  return {company,state,before,members:m.results};
}
async function save(db,u,action,body,at){
  for(let tries=0;tries<5;tries++){
    const {company,members,state,before}=await snapshot(db,u.company_id);
    requireThat(members.some(m=>m.id===u.id&&m.active),"Quyền truy cập đã thay đổi.",403);
    const value=mutate(state,u,action,body,at,members);
    const changes=[];
    for(const [kind,items] of Object.entries(state))for(const data of items){
      if(before.get(kind+"/"+data.id)!==JSON.stringify(data))changes.push({kind,id:data.id,data});
    }
    if(!changes.length)return value;
    const token=uid();
    const result=await db.batch([
      bind(db,"UPDATE companies SET revision=revision+1,write_id=? WHERE id=? AND revision=? AND EXISTS(SELECT 1 FROM members WHERE id=? AND active=1)",token,u.company_id,company.revision,u.id),
      bind(db,"INSERT INTO records(company_id,kind,id,data) SELECT ?,json_extract(j.value,'$.kind'),json_extract(j.value,'$.id'),json_extract(j.value,'$.data') FROM json_each(?) j WHERE EXISTS(SELECT 1 FROM companies WHERE id=? AND write_id=?) ON CONFLICT(company_id,kind,id) DO UPDATE SET data=excluded.data",u.company_id,JSON.stringify(changes),u.company_id,token),
    ]);
    if(result[0].meta.changes===1)return value;
  }
  throw new Fault("Dữ liệu vừa thay đổi. Thử lại thao tác.",409);
}
export async function api(request,env){
  const db=env.DB,url=new URL(request.url),at=new Date().toISOString();
  try{
    requireThat(db,"Cơ sở dữ liệu chưa kết nối.",503);
    if(request.method==="GET"&&url.pathname==="/api/health"){await first(db,"SELECT id FROM companies LIMIT 1");return json({ok:true});}
    if(request.method==="GET"&&url.pathname==="/api/state"){
      const u=await actor(db,request),{company,state,members}=await snapshot(db,u.company_id);
      requireThat(members.some(m=>m.id===u.id&&m.active),"Quyền truy cập đã thay đổi.",403);
      return json(privateState(state,u,company,members,at));
    }
    if(request.method!=="POST")return json({error:"Không tìm thấy nghiệp vụ."},404);
    requireThat(request.headers.get("origin")===url.origin,"Yêu cầu cần gửi từ chính ứng dụng.",403);
    requireThat(request.headers.get("content-type")?.split(";")[0]==="application/json","Yêu cầu cần dữ liệu JSON.",415);
    const raw=await request.text();
    requireThat(raw.length<=350000,"Dữ liệu gửi lớn hơn giới hạn.",413);
    let body;
    try{body=JSON.parse(raw);}catch{throw new Fault("Dữ liệu gửi không hợp lệ.");}
    requireThat(body&&typeof body==="object"&&!Array.isArray(body),"Dữ liệu gửi không hợp lệ.");
    if(url.pathname==="/api/register")return await register(db,request,body,env,at);
    if(url.pathname==="/api/login")return await login(db,request,body);
    if(url.pathname==="/api/accept")return await accept(db,request,body,at);
    if(url.pathname==="/api/logout"){
      const token=sessionToken(request);
      if(token)await run(db,"DELETE FROM sessions WHERE token_hash=?",await sha(token));
      return json({ok:true},200,{"set-cookie":cookie(request,"",0)});
    }
    const u=await actor(db,request);
    if(url.pathname==="/api/invite"){
      const {state}=await snapshot(db,u.company_id);
      return json(await invite(db,u,body,at,state));
    }
    if(url.pathname==="/api/members/deactivate")return json(await deactivate(db,u,body,at));
    const name=/^\/api\/actions\/([A-Za-z]+)$/.exec(url.pathname)?.[1];
    requireThat(name,"Không tìm thấy nghiệp vụ.",404);
    return json(await save(db,u,name,body,at));
  }catch(error){
    if(error instanceof Fault)return json({error:error.message},error.status);
    console.error("Rac Dung Lich server error",String(error.message).slice(0,180));
    return json({error:"Hệ thống chưa thể xử lý. Vui lòng thử lại."},500);
  }
}

