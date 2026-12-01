import {api} from "../src/api.mjs";
import {neonDatabase} from "../src/neon.mjs";
const databaseUrl=process.env.DATABASE_URL||process.env.POSTGRES_URL;
export default {
  async fetch(request){
    const target=new URL(request.url);
    const path=target.searchParams.get("_path");
    if(!path||!/^([a-zA-Z]+)(\/[a-zA-Z]+)?$/.test(path))return Response.json({error:"Không tìm thấy nghiệp vụ."},{status:404});
    target.pathname="/api/"+path;target.search="";
    try{
      const env={DB:databaseUrl?await neonDatabase(databaseUrl):null,REGISTRATION_CODE:process.env.REGISTRATION_CODE};
      return api(new Request(target,request),env);
    }catch(error){
      console.error("Rac Dung Lich database",error.name);
      return Response.json({error:"Cơ sở dữ liệu chưa sẵn sàng."},{status:503});
    }
  },
};
