import {mkdir,copyFile} from "node:fs/promises";
const base=new URL("./",import.meta.url);
await mkdir(new URL("public",base),{recursive:true});
for(const filename of ["index.html","styles.css","ui.mjs","reports.mjs","vietqr.mjs","qr.js","khu-pho.jpg","guide.html"]){
  await copyFile(new URL("web/"+filename,base),new URL("public/"+(filename==="guide.html"?"huong-dan.html":filename),base));
}
