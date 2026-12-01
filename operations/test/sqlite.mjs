import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {fileURLToPath} from "node:url";
class Statement {
  constructor(db,sql,params=[]){this.db=db;this.sql=sql;this.params=params;}
  bind(...params){return new Statement(this.db,this.sql,params);}
  all(){return this.db.batch([this]).then(result=>result[0]);}
  run(){return this.all();}
  first(){return this.all().then(result=>result.results[0]??null);}
}
export function sqlite(filename){
  const running=spawn("python3",["-u",fileURLToPath(new URL("./sqlite.py",import.meta.url)),filename,
    fileURLToPath(new URL("../drizzle/0000_operations.sql",import.meta.url))],{stdio:["pipe","pipe","inherit"]});
  const queue=new Map();
  let id=0;
  createInterface({input:running.stdout}).on("line",line=>{
    const result=JSON.parse(line),request=queue.get(result.id);
    if(!request)return;
    queue.delete(result.id);
    if(result.error)request.reject(Error(result.error));else request.resolve(result.value);
  });
  running.once("exit",()=>{for(const request of queue.values())request.reject(Error("SQLite adapter stopped."));queue.clear();});
  return {
    prepare(sql){return new Statement(this,sql);},
    batch(statements){
      return new Promise((resolve,reject)=>{
        const key=++id;queue.set(key,{resolve,reject});
        running.stdin.write(JSON.stringify({id:key,sql:statements.map(({sql,params})=>[sql,params])})+"\n",(error)=>{
          if(error){queue.delete(key);reject(error);}
        });
      });
    },
    close(){running.stdin.end();return new Promise(resolve=>running.once("exit",resolve));},
  };
}

