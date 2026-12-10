// Run against isolated, loopback-only Auth and Realtime Database emulators.
import assert from "node:assert/strict";
import {isDeepStrictEqual} from "node:util";
import {setTimeout as delay} from "node:timers/promises";
import {initializeApp,deleteApp} from "firebase/app";
import {getAuth,connectAuthEmulator} from "firebase/auth";
import {getDatabase,connectDatabaseEmulator,get,set,ref,goOffline} from "firebase/database";
import {createRoomClient} from "../src/firebase-room.mjs";
import {normalizeSkin} from "../game/skin.mjs";

const project="demo-playfield-skins",stamp=Date.now(),clients=[],apps=[],cleanup=[];
function observe(client,uid){
  const values=[];
  const off=client.watchPlayerSkin(uid,value=>values.push(value));
  cleanup.push(off);
  return {values,off};
}
async function seen(watch,value){
  for(let n=0;n<150;n++){
    if(isDeepStrictEqual(watch.values.at(-1),value))return;
    await delay(20);
  }
  assert.deepEqual(watch.values.at(-1),value);
}
try{
  for(let i=0;i<3;i++){
    const app=initializeApp({projectId:project,apiKey:"emulator-only",databaseURL:"http://127.0.0.1:9442?ns="+project+"-default-rtdb"},"skin-test-"+i);
    connectAuthEmulator(getAuth(app),"http://127.0.0.1:9441",{disableWarnings:true});
    connectDatabaseEmulator(getDatabase(app),"127.0.0.1",9442);
    apps.push(app);clients.push(createRoomClient(app));
  }
  const [owner,peer,late]=clients;
  const pixels=Array.from({length:24*34},(_,i)=>i%24===11&&i>100&&i<680?"0":".").join("");
  const skin=normalizeSkin({v:1,palette:["#E16A31"],pixels});
  assert.ok(skin);
  await assert.rejects(owner.savePlayerSkin(skin),{status:401});
  assert.deepEqual(observe(owner,"someone").values,[null]);
  await Promise.all(clients.map((c,i)=>c.authenticate("register","skin"+i+"-"+stamp+"@example.test","local-test-only")));
  const uid=getAuth(apps[0]).currentUser.uid,peerUid=getAuth(apps[1]).currentUser.uid;
  const db=getDatabase(apps[0]),profilePath="playfield/v1/profiles/";
  const profile=ref(db,profilePath+uid+"/skin");
  assert.deepEqual(observe(owner,"other/private").values,[null]);

  const matchPath="playfield/v1/rooms/night-edition-2/rounds/matches/v0006";
  const seats=["skin-owner","skin-peer","skin-late"];
  const join=(i)=>clients[i].api({action:"join",color:"#db573c",seat:seats[i]});
  await join(0);await join(1);
  const ownWatch=observe(owner,uid),peerWatch=observe(peer,uid);
  const unchanged=await get(ref(db,matchPath));
  await Promise.all([seen(ownWatch,null),seen(peerWatch,null)]);
  await assert.rejects(owner.savePlayerSkin({...skin,pixels:"short"}),/avatar format/i);
  assert.equal((await get(profile)).exists(),false);
  await owner.savePlayerSkin(skin);
  await Promise.all([seen(ownWatch,skin),seen(peerWatch,skin)]);
  const secondWatch=observe(peer,uid);
  assert.deepEqual(secondWatch.values,[skin],"A second listener immediately receives the cached value");
  assert.deepEqual((await get(profile)).val(),skin);
  assert.equal((await get(ref(db,profilePath+peerUid+"/skin"))).exists(),false);
  assert.deepEqual((await get(ref(db,matchPath))).val(),unchanged.val(),"The profile write does not change the match");

  let serial=0,view;
  const end=Date.now()+8500;
  while(Date.now()<end){
    view=await owner.api({action:"pulse",seat:seats[0],serial:++serial,keys:{}});
    if(view.phase==="fight")break;
    await delay(60);
  }
  assert.equal(view.phase,"fight");
  const spectator=await join(2);
  assert.equal(spectator.players.find(p=>p.id===spectator.myId).lives,0);
  const lateWatch=observe(late,uid);await seen(lateWatch,skin);
  assert.ok(!JSON.stringify(spectator).includes(pixels));
  const warmState=(await get(ref(db,matchPath))).val().state;
  assert.ok(!warmState.includes(pixels)&&!warmState.includes('"palette"'));
  const inputs=(await get(ref(db,"playfield/v1/rooms/night-edition-2/rounds/inputs/v0006"))).val();
  assert.ok(!JSON.stringify(inputs).includes(pixels));

  peerWatch.off();peerWatch.off();
  const before=peerWatch.values.length;
  await owner.savePlayerSkin(null);
  await Promise.all([seen(ownWatch,null),seen(secondWatch,null),seen(lateWatch,null)]);
  assert.equal(peerWatch.values.length,before);
  assert.equal((await get(profile)).exists(),false);
  assert.equal((await get(ref(db,profilePath+uid+"/color"))).val(),"#db573c");

  // Previously stored malformed or unrecognized records render the default.
  await set(profile,{v:9,pixels:"unknown"});
  const malformed=observe(owner,uid);await seen(malformed,null);
  const lateCount=lateWatch.values.length;
  late.detach();
  await owner.savePlayerSkin(skin);await seen(secondWatch,skin);
  assert.equal(lateWatch.values.length,lateCount);
  await owner.savePlayerSkin(null);
  console.log("Three local Auth accounts: saved and cleared a validated pixel skin, shared it with a peer and late spectator, removed listeners, and kept all pixels outside the live match and controls.");
}finally{
  cleanup.forEach(off=>off());clients.forEach(c=>c.detach());
  apps.forEach(app=>goOffline(getDatabase(app)));
  await Promise.all(apps.map(deleteApp));
}

// The Firebase Node SDK keeps idle timers alive after all adapters close.
process.exit(0);
