import test from "node:test";
import assert from "node:assert/strict";
import config from "../src/firebase-config.mjs";
import {createMapUserVerifier} from "./map-auth.mjs";

const time = 1800000000, alg = {name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"};
const pair = await crypto.subtle.generateKey({...alg,modulusLength:2048, publicExponent:new Uint8Array([1,0,1])},
  true, ["sign","verify"]);
const jwk = {...await crypto.subtle.exportKey("jwk",pair.publicKey), kid:"test-key",alg:"RS256",use:"sig"};
const standard = {sub:"signed-in-player",iss:"https://securetoken.google.com/"+config.projectId,
  aud:config.projectId,exp:time+3600,iat:time-5,auth_time:time-10};
const response = (key = jwk, cache = "public, max-age=300", age=0) => Response.json({keys:[key]},
  {headers:{"Cache-Control":cache,Age:String(age)}});
const encode = obj => Buffer.from(JSON.stringify(obj)).toString("base64url");
async function bearer(patch={},header={}, alter=false) {
  const payload=encode({alg:"RS256",kid:"test-key",...header})+"."+encode({...standard,...patch});
  const signature = new Uint8Array(await crypto.subtle.sign(alg,pair.privateKey,new TextEncoder().encode(payload)));
  if(alter)signature[0]^=255;
  return new Request("https://game.example/api/map-page",{headers:{Authorization:"Bearer "+payload+"."+Buffer.from(signature).toString("base64url")}});
}

test("the map reader returns the uid only after verifying this project's complete signed ID token",async()=>{
  let count=0;
  const verify=createMapUserVerifier(async (url,init)=>{
    count++;assert.equal(url,"https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
    assert.equal(new Headers(init.headers).get("authorization"),null);
    assert.equal(init.credentials,"omit");assert.equal(init.redirect,"manual");return response();
  },()=>time*1000);
  assert.equal(await verify(await bearer()),"signed-in-player");
  await assert.rejects(verify(await bearer({}, {}, true)),{status:401});
  await assert.rejects(verify(await bearer({}, {kid:"unknown"})),{status:401});
  for(const p of [{iss:"https://other.example"}, {aud:"other-firebase"},{sub:""}, {sub:"x".repeat(129)}, {exp:time},
    {iat:time+1},{auth_time:time+1},{auth_time:undefined},{nbf:time+1},{exp:"9999999999"}])
    await assert.rejects(verify(await bearer(p)),{status:401});
  await assert.rejects(verify(await bearer({}, {alg:"none"})),{status:401});
  await assert.rejects(verify(new Request("https://game.example/")),{status:401});
  assert.equal(count,1);
});

test("Google keyset cache obeys remaining max-age and fails closed when expired",async()=>{
  let at=time*1000,count=0;
  const verify=createMapUserVerifier(async()=>++count===1?response(jwk,"public, max-age=120",90):new Response(null,{status:503}),()=>at);
  const token=await bearer();
  assert.equal(await verify(token),"signed-in-player");
  at+=29999;assert.equal(await verify(token),"signed-in-player");
  at++;await assert.rejects(verify(token),{status:503});assert.equal(count,2);
});

test("new signing keys can rotate during a cache lifetime, and no-store is honored",async()=>{
  let at=time*1000,count=0;
  const verify=createMapUserVerifier(async()=>++count===1?response():response({...jwk,kid:"rotated"},"no-store"),()=>at);
  assert.equal(await verify(await bearer()),"signed-in-player");
  const token=await bearer({},{kid:"rotated"});
  await assert.rejects(verify(token),{status:401});
  at+=60000;
  assert.equal(await verify(token),"signed-in-player");
  assert.equal(await verify(token),"signed-in-player");assert.equal(count,3);
});
