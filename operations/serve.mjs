import {createServer} from "node:http";
import {webcrypto} from "node:crypto";
import {sqlite} from "./test/sqlite.mjs";
import "./dist/server/index.js";
import app from "./dist/server/index.js";
globalThis.crypto??=webcrypto;
const port=Number(process.env.PORT||3210);
const host=process.env.RDL_HOST||"127.0.0.1";
const env={DB:sqlite(process.env.RDL_DB||"./rac-dung-lich.sqlite"),REGISTRATION_CODE:process.env.REGISTRATION_CODE};
const server=createServer(async (req,res)=>{
  const protocol=process.env.RDL_TLS_PROXY==="yes"&&req.headers["x-forwarded-proto"]==="https"?"https":"http";
  const headers=new Headers(req.headers);
  const origin=process.env.RDL_ORIGIN||protocol+"://"+req.headers.host;
  const init={method:req.method,headers};
  if(!["GET","HEAD"].includes(req.method)){
    const frames=[];let bytes=0;
    for await(const frame of req){bytes+=frame.length;if(bytes>360000){res.writeHead(413);res.end();return;}frames.push(frame);}
    init.body=Buffer.concat(frames);
  }
  try{
    const result=await app.fetch(new Request(new URL(req.url,origin),init),env);
    res.writeHead(result.status,Object.fromEntries(result.headers));
    res.end(Buffer.from(await result.arrayBuffer()));
  }catch(error){console.error(error.message);res.writeHead(500);res.end();}
});
server.listen(port,host,()=>console.log("Rác Đúng Lịch · http://"+host+":"+port));
for(const signal of ["SIGTERM","SIGINT"]) process.once(signal,()=>server.close(async()=>{await env.DB.close();process.exit(0);}));

