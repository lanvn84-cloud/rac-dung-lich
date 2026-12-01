import {api} from "./api.mjs";
import {assets} from "./assets.mjs";
const security={
  "content-security-policy":"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'",
  "x-content-type-options":"nosniff","referrer-policy":"no-referrer","x-frame-options":"DENY",
  "permissions-policy":"camera=(), microphone=(), geolocation=()",
};
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname.startsWith("/api/"))return api(request,env);
    const asset=assets[url.pathname]??(url.pathname==="/index.html"?assets["/"]:null);
    if(!asset)return new Response("Không tìm thấy trang.",{status:404,headers:security});
    if(!["GET","HEAD"].includes(request.method))return new Response(null,{status:405,headers:security});
    const [type,value,encoding]=asset;
    const body=request.method==="HEAD"?null:encoding==="base64"?Uint8Array.from(atob(value),c=>c.charCodeAt(0)):value;
    return new Response(body,{headers:{...security,"content-type":type,"cache-control":type.startsWith("image/")?"public, max-age=3600":"no-cache"}});
  },
};

