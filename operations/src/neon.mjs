import {neon} from "@neondatabase/serverless";

const schema=[
  "SELECT pg_advisory_xact_lock(hashtext('rac-dung-lich-v1'))",
  "CREATE TABLE IF NOT EXISTS companies (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, write_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), email TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','dispatch','office','crew','resident')), household_id TEXT, salt TEXT NOT NULL, password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, UNIQUE(company_id,email))",
  "CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), email TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, household_id TEXT, token_hash TEXT NOT NULL UNIQUE, expires_at BIGINT NOT NULL, created_by TEXT NOT NULL, used_at TEXT)",
  "CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), expires_at BIGINT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS login_attempts (bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at BIGINT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS records (company_id TEXT NOT NULL REFERENCES companies(id), kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL CHECK (jsonb_typeof(data::jsonb) = 'object'), PRIMARY KEY(company_id,kind,id))",
  "CREATE INDEX IF NOT EXISTS members_company_role ON members (company_id,role,active)",
  "CREATE INDEX IF NOT EXISTS invites_company ON invites (company_id,expires_at)",
  "CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions (expires_at)",
];
const writeRecords="INSERT INTO records(company_id,kind,id,data) SELECT $1,j.value->>'kind',j.value->>'id',(j.value->'data')::text FROM jsonb_array_elements($2::jsonb) j(value) WHERE EXISTS(SELECT 1 FROM companies WHERE id=$3 AND write_id=$4) ON CONFLICT(company_id,kind,id) DO UPDATE SET data=excluded.data";
function convert(sql){
  if(sql.includes("json_each("))return writeRecords;
  let i=0;
  return sql.replace(/\?/g,()=>"$"+ ++i);
}
const result=value=>({results:value.rows,meta:{changes:value.rowCount??0}});
class Statement{
  constructor(driver,sql,params=[]){this.driver=driver;this.sql=sql;this.params=params;}
  bind(...params){return new Statement(this.driver,this.sql,params);}
  compiled(){return this.driver.query(convert(this.sql),this.params);}
  async all(){return result(await this.compiled());}
  run(){return this.all();}
  async first(){return (await this.all()).results[0]??null;}
}
let ready;
export async function neonDatabase(connection){
  if(!ready){
    ready=(async()=>{
      const driver=neon(connection,{fullResults:true});
      await driver.transaction(schema.map(statement=>driver.query(statement)));
      return {
        prepare(sql){return new Statement(driver,sql);},
        async batch(statements){return (await driver.transaction(statements.map(s=>s.compiled()))).map(result);},
      };
    })();
    ready.catch(()=>{ready=null;});
  }
  return ready;
}
