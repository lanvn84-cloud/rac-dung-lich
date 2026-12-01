import {mkdir,copyFile,readFile,writeFile,cp} from "node:fs/promises";
const here=new URL("./",import.meta.url);
const path=p=>new URL(p,here);
await mkdir(path("dist/server"),{recursive:true});
await mkdir(path("dist/.openai"),{recursive:true});
for(const file of ["domain.mjs","api.mjs"])await copyFile(path("src/"+file),path("dist/server/"+file));
await copyFile(path("src/index.mjs"),path("dist/server/index.js"));
await copyFile(path(".openai/hosting.json"),path("dist/.openai/hosting.json"));
await cp(path("drizzle"),path("dist/.openai/drizzle"),{recursive:true});
const files={
  "/":["index.html","text/html; charset=utf-8"],"/huong-dan":["guide.html","text/html; charset=utf-8"],
  "/styles.css":["styles.css","text/css; charset=utf-8"],"/ui.mjs":["ui.mjs","text/javascript; charset=utf-8"],
  "/reports.mjs":["reports.mjs","text/javascript; charset=utf-8"],"/vietqr.mjs":["vietqr.mjs","text/javascript; charset=utf-8"],
  "/qr.js":["qr.js","text/javascript; charset=utf-8"],"/khu-pho.jpg":["khu-pho.jpg","image/jpeg","base64"],
};
const assets=Object.fromEntries(await Promise.all(Object.entries(files).map(async ([route,[filename,type,encoding]])=>
  [route,[type,await readFile(path("web/"+filename),encoding??"utf8"),encoding]])));
await writeFile(path("dist/server/assets.mjs"),"export const assets="+JSON.stringify(assets)+";\n");
console.log("Worker build ready.");

