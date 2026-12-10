import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";

// Page leases outlive a single HTTP request in local preview, as they do in
// hosted D1. Both adapters use the same SQL and transaction boundaries.
export function createPreviewFrameDB(){
  const db=new DatabaseSync(":memory:");
  const journal=JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json",import.meta.url),"utf8"));
  for(const {tag} of journal.entries)
    db.exec(readFileSync(new URL("../drizzle/"+tag+".sql",import.meta.url),"utf8"));
  function statement(sql,values=[]){
    const execute=()=>({results:db.prepare(sql).all(...values),success:true});
    return {bind:(...args)=>statement(sql,args),all:execute,run:execute,
      first:()=>execute().results[0]??null};
  }
  return {prepare:statement,close:()=>db.close(),batch(items){
    db.exec("BEGIN IMMEDIATE");
    try{
      const results=items.map(item=>item.all());
      db.exec("COMMIT");
      return results;
    }catch(error){db.exec("ROLLBACK");throw error;}
  }};
}
