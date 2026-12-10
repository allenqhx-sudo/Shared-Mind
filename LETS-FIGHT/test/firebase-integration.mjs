// Use exclusively with the local demo-playfield emulators.
import assert from "node:assert/strict";
import {initializeApp,deleteApp} from "firebase/app";
import {connectAuthEmulator,getAuth} from "firebase/auth";
import {connectDatabaseEmulator,getDatabase,goOffline,ref,get,set} from "firebase/database";
import {createRoomClient} from "../src/firebase-room.mjs";
import {randomUUID} from "node:crypto";
import {finishDocumentMap} from "../src/import-map.mjs";
import {LOCAL_HTML_SOURCE} from "../src/map-input.mjs";
import {DEFAULT_ROOM_ID,DEFAULT_MAP_ID,DEFAULT_MAP_SOURCE,LEGACY_EDITION_ROOM_ID,EDITION_URL} from "../src/default-edition.mjs";
import mdnMap from "../editions/mdn-bears/map.json" with {type:"json"};
import {colors,tiles,layout,landingY} from "../game/arena.mjs";
const apps=[],clients=[],salt=Date.now().toString(36);
const matchPath="/rounds/matches/v0006",impactPath="/rounds/impact-v3/match",avatarPath="/rounds/avatar-v2/match";
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const previousBearInvite="aa418731-a239-4ea4-a64c-a854eebe3266";

function checkBundledForm(snapshot){
 const {map}=snapshot,surface=layout(snapshot);
 const controls=["Search query","Go!"].map(label=>{
  const text=map.scene.nodes.find(n=>n.kind==="text"&&n.text===label);
  assert.ok(text,"the frozen page includes "+label);
  const box=map.scene.nodes.filter(n=>n.kind==="box"&&n.x<=text.x&&n.y<=text.y&&
   n.x+n.w>=text.x+text.w&&n.y+n.h>=text.y+text.h).sort((a,b)=>a.w*a.h-b.w*b.h)[0];
  const tile=map.tiles.find(t=>t.id===box?.tileId);
  assert.ok(tile,label+" owns a platform");
  assert.deepEqual([tile.x,tile.y,tile.x+tile.w],[Math.round(box.x),Math.round(box.y),Math.round(box.x+box.w)]);
  assert.equal(landingY(surface,tile.x+tile.w/2,tile.y-.1,tile.y+.1,.5),tile.y);
  return tile;
 });
 const [field,button]=controls;
 assert.notEqual(field.id,button.id);
 assert.equal(field.y,button.y);
 assert.ok(field.x+field.w<button.x);
 const gap=(field.x+field.w+button.x)/2;
 assert.equal(landingY(surface,gap,field.y-.1,field.y+.1,.5),Infinity);
 return controls;
}

function textLandings(map){
 return map.scene.nodes.flatMap((node,nodeIndex)=>{
  if(!node.relay||node.kind!=="text")return [];
  const [first,end]=node.tileGlyphs;
  const start=first?node.glyphs[3*first-3]:0;
  const label=node.text.slice(start,node.glyphs[3*end-3]);
  const tile=map.tiles.find(t=>t.id===node.tileId);
  assert.ok(tile&&label.trim());
  return [{node,nodeIndex,tile,first,end,label}];
 });
}

function landingSamples(snapshot,tiles){
 const surfaces=layout(snapshot);
 return tiles.flatMap(t=>Array.from({length:t.w},(_,i)=>
  landingY(surfaces,t.x+i+.5,t.y-.1,t.y+.1,.25)===t.y));
}

async function verifyTextRoom(){
 const nodes=[[100,100],[640,400]].map(([x,y])=>({kind:"box",tag:"section",x,y,w:140,h:40,bg:"#333333"}));
 const line="A quiet bear follows a trail through the valley today";
 const glyphs=Array.from(line).flatMap((_,i)=>[i+1,i*10,(i+1)*10]);
 nodes.push({kind:"text",tag:"p",x:270,y:250,w:line.length*10,h:24,text:line,size:18,color:"#222222",family:"serif",weight:400,glyphs});
 const scene={version:2,width:1100,height:900,scale:1,offsetX:0,offsetY:0,background:"#ffffff",images:[],nodes};
 // A saved page has no public source URL. Both seats must restore the
 // frozen map from the invitation without the file or a request to its origin.
 const map=await finishDocumentMap(LOCAL_HTML_SOURCE,"Printed trail",[],scene);
 assert.ok(map.tiles.every(t=>t.id.startsWith("web-")));
 const [run]=textLandings(map);
 assert.ok(run&&run.label.length<line.length,"this document uses only part of its printed line for the crossing");
 const {node,tile,first,end,nodeIndex}=run;
 const textTiles=[tile],span=node.glyphs;
 assert.equal(tile.x,node.x+span[3*first+1]);assert.equal(tile.x+tile.w,node.x+span[(end-1)*3+2]);
 assert.equal(tile.y,node.y);assert.ok(tile.w<node.w);
 const [host,peer]=clients,roomId=randomUUID();
 const join=(client,seat,offer,id=roomId)=>client.api({action:"join",roomId:id,seat,color:colors[0],map:offer});
 const moved=structuredClone(map);moved.tiles.find(t=>t.id===tile.id).x++;
 const overflow=structuredClone(map);overflow.scene.nodes[nodeIndex].tileGlyphs=[first,span.length/3+1];
 const shared=structuredClone(map);shared.scene.nodes.push({...node});
 for(const invalid of [moved,overflow,shared])await assert.rejects(join(host,"cards-host",invalid),/invalid room map/i);
 const owner=await join(host,"cards-host",map),guest=await join(peer,"cards-peer");
 for(const s of [owner,guest]){
  assert.deepEqual(s.map,map);assert.deepEqual(s.craters,[]);
  assert.ok(landingSamples(s,textTiles).every(Boolean));
  const outside=first>0?tile.x-2:tile.x+tile.w+2;
  assert.equal(landingY(layout(s),outside,tile.y-.1,tile.y+.1,.25),Infinity);
 }
 const base="playfield/v1/privateRooms/",db=getDatabase(apps[0]);
 const cold=ref(db,base+roomId+"/map"),hot=ref(db,base+roomId+matchPath);
 const frozen=(await get(cold)).val();
 let current=owner,seen,serial=0;
 const off=peer.watchMatch(s=>{seen=s;});
 try{
  const until=Date.now()+11500;
  while(Date.now()<until){
   current=await host.api({action:"pulse",seat:"cards-host",serial:++serial,keys:current.phase==="fight"?{bomb:1}:{}});
   if(current.craters.length&&seen?.craters.length)break;
   await wait(35);
  }
  const [hole]=current.craters;assert.equal(hole?.r,85);
  assert.equal(current.players.find(p=>p.id===owner.myId).grenades,4);
  const cut=landingSamples(current,textTiles);
  assert.ok(cut.includes(false)&&cut.includes(true),"the real grenade cut part of the selected text platform");
  assert.deepEqual(cut,Array.from({length:tile.w},(_,i)=>Math.hypot(tile.x+i+.5-hole.x,tile.y-hole.y)>=hole.r));
  const reconnect=await join(peer,"cards-reconnected");
  assert.equal(reconnect.myId,guest.myId);
  for(const s of [seen,reconnect]){
   assert.deepEqual(s.map,map);assert.deepEqual(s.craters,[hole]);assert.deepEqual(landingSamples(s,textTiles),cut);
  }
  assert.deepEqual((await get(cold)).val(),frozen);
  console.log("Printed text platform \""+run.label+"\": two accounts and a replacement seat agreed on "+tile.w+" columns; a real K throw removed "+cut.filter(v=>!v).length+".");
 }finally{off();}
 // Load a saved room with historical glyph damage. A normal pistol shot does
 // not write these marks. Both an inside and outside mark must round-trip.
 const archive=randomUUID(),record=(await get(hot)).val(),state=JSON.parse(record.state);
 const ink=i=>node.text.slice(i?span[i*3-3]:0,span[i*3]).trim();
 const inside=Array.from({length:end-first},(_,i)=>first+i).find(i=>i>first&&i+1<end&&ink(i-1)&&ink(i)&&ink(i+1));
 const outer=first>0?0:end;
 assert.ok(Number.isInteger(inside),"test an interior letter flanked by surviving ink");
 assert.ok(outer<span.length/3);
 const marks=[nodeIndex*512+inside,nodeIndex*512+outer];
 state.craters=[];state.damagedGlyphs=marks;state.time=Date.now();
 for(const p of Object.values(state.people))p.seen=state.time;
 await set(ref(db,base+archive+"/map"),frozen);
 await set(ref(db,base+archive+matchPath),{...record,at:state.time,state:JSON.stringify(state)});
 for(const saved of [await join(host,"archive-text-host",undefined,archive),await join(peer,"archive-text-peer",undefined,archive),await join(peer,"archive-text-reconnect",undefined,archive)]){
  assert.deepEqual(saved.damagedGlyphs,marks);assert.deepEqual(saved.map,map);
  const left=node.x+span[inside*3+1],right=node.x+span[inside*3+2];
  assert.deepEqual(landingSamples(saved,textTiles),Array.from({length:tile.w},(_,i)=>tile.x+i+.5<left||tile.x+i+.5>=right));
 }
 await peer.api({action:"leave",seat:"archive-text-reconnect"});
 await host.api({action:"leave",seat:"archive-text-host"});
}

// Exercise the public edition through its old invitation, its current invitation,
// and a replacement seat. An ordinary movement input walks from the field to Go!.
async function verifyBundledFormRoom(){
 const [host,peer]=clients;
 const join=(client,seat,roomId)=>client.api({action:"join",seat,roomId,color:colors[0]});
 const first=await join(host,"public-host",previousBearInvite);
 const second=await join(peer,"public-peer",DEFAULT_ROOM_ID);
 const [field,button]=checkBundledForm(first);
 const passages=textLandings(mdnMap).map(r=>r.tile);
 assert.ok(passages.length&&mdnMap.tiles.every(t=>t.id.startsWith("web-")));
 for(const s of [first,second]){
  assert.equal(s.roomId,DEFAULT_ROOM_ID);assert.deepEqual(s.map,mdnMap);
  checkBundledForm(s);assert.ok(landingSamples(s,passages).every(Boolean));
 }
 const walker=s=>s.players.find(p=>p.id===first.myId);
 assert.ok(walker(first).ground&&walker(first).y===field.y&&walker(first).x>field.x&&walker(first).x<field.x+field.w);
 let seen,current=second,serial=0;
 const off=peer.watchMatch(s=>{seen=s;});
 try{
  const onButton=s=>walker(s).ground&&walker(s).y===button.y&&walker(s).x>=button.x+10&&walker(s).x<=button.x+button.w-10;
  const until=Date.now()+11500;
  while(Date.now()<until){
   const keys=current.phase==="fight"&&!onButton(current)?{right:true}:{};
   current=await host.api({action:"pulse",seat:"public-host",serial:++serial,keys});
   if(current.phase==="fight"&&onButton(current)&&seen&&onButton(seen)&&walker(current).dx===0&&walker(seen).dx===0)break;
   await wait(35);
  }
  assert.ok(onButton(current)&&seen&&onButton(seen)&&walker(current).dx===0&&walker(seen).dx===0,"the host comes to rest on Go! on both clients");
  const restored=await join(peer,"public-reconnected",previousBearInvite);
  assert.deepEqual(restored.map,mdnMap);assert.equal(restored.myId,second.myId);
  assert.ok(onButton(restored));checkBundledForm(restored);assert.ok(landingSamples(restored,passages).every(Boolean));
  console.log("Public match: a player walked off the search field at x="+field.x+" onto Go! at x="+button.x+", y="+button.y+". Both accounts and the replacement seat agreed on both edges and the gap.");
 }finally{off();}
}

// A page with only an ordinary framed search field exercises the same selection
// and content hashing as the importer, with no heading or photograph to stand on.
async function verifyNativeControlRoom(){
 const field={kind:"box",tag:"div",x:150,y:175,w:680,h:34,control:"field",bg:"#ffffff",
  border:Array.from({length:4},()=>[2,"#767676"])};
 const scene={version:2,width:1100,height:580,scale:1,offsetX:0,offsetY:0,
  background:"#eeeeee",nodes:[field],images:[]};
 const map=await finishDocumentMap("https://example.test/search","Search",[],scene);
 const top=map.tiles.find(t=>t.id===map.scene.nodes[0].tileId);
 assert.equal(map.tiles.length,1);
 assert.deepEqual([top.x,top.y,top.w],[field.x,field.y,field.w]);
 assert.match(top.id,/^web-[0-9]+$/);
 const roomId=randomUUID(),host=clients[0],peer=clients[1];
 const join=(client,seat,offer)=>client.api({action:"join",seat,roomId,map:offer,color:colors[0]});
 for(const id of ["step-0","step-01","step--1",top.id]){
  await assert.rejects(join(host,"field-host",{...map,tiles:[...map.tiles,{...top,id}]}),/invalid room map/i);
 }
 const start=await join(host,"field-host",map);
 const joined=await join(peer,"field-peer");
 assert.equal(joined.players.length,2);
 for(const s of [start,joined]){
  assert.deepEqual(s.map,map);
  assert.ok(s.players.every(p=>p.ground&&p.y===field.y&&p.x>=field.x&&p.x<=field.x+field.w));
 }
 const cold=ref(getDatabase(apps[0]),"playfield/v1/privateRooms/"+roomId+"/map");
 const frozen=(await get(cold)).val();
 let serial=0,hostView,peerView;
 const off=peer.watchMatch(s=>{peerView=s;});
 try{
  const until=Date.now()+11500;
  while(Date.now()<until){
   const keys=hostView?.phase==="fight"?{bomb:1}:{};
   hostView=await host.api({action:"pulse",keys,serial:++serial,seat:"field-host"});
   if(hostView.craters.length&&peerView?.craters.length)break;
   await wait(35);
  }
  assert.equal(hostView.craters.length,1);
  const [hole]=hostView.craters;
  assert.ok(hole.x>field.x+hole.r&&hole.x<field.x+field.w-hole.r);
  assert.equal(hole.r,85);
  const restored=await join(peer,"field-reconnected");
  assert.equal(restored.myId,joined.myId);
  for(const s of [hostView,peerView,restored]){
   assert.deepEqual(s.map,map);
   assert.deepEqual(s.craters,[hole]);
   const platform=layout(s);
   const floorAt=x=>landingY(platform,x,field.y-.1,field.y+.1,.5);
   assert.equal(floorAt(hole.x),Infinity);
   assert.equal(floorAt(hole.x-hole.r-10),field.y);
   assert.equal(floorAt(hole.x+hole.r+10),field.y);
  }
  assert.deepEqual((await get(cold)).val(),frozen);
  const hot=(await get(ref(getDatabase(apps[0]),"playfield/v1/privateRooms/"+roomId+matchPath+"/state"))).val();
  assert.ok(hot.includes(map.id)&&!hot.includes("#767676"));
  console.log("Field-only import: two accounts stood on the same search frame at y="+field.y+". A real K throw cut it at ("+hole.x+", "+hole.y+"), r="+hole.r+"; both rims and the hole agreed on the peer and after reconnect.");
 }finally{off();}
 await peer.api({action:"leave",seat:"field-reconnected"});
 await host.api({action:"leave",seat:"field-host"});
 // Previously created private rooms keep their stored route, including steps
 // without a matching source element. Opening the invitation must not re-import it.
 const oldRoom=randomUUID(),step={...top,id:"step-1",x:270,y:280,w:76,h:7};
 const oldMap={...map,id:"web-552e1e694261c093",tiles:[top,step],scene:{...scene,nodes:[{
  kind:"text",tag:"h2",x:top.x,y:top.y,w:top.w,h:34,text:"Archive",size:24,color:"#111111",family:"serif",weight:700,tileId:top.id
 }]}};
 const record={creator:getAuth(apps[0]).currentUser.uid,json:JSON.stringify(oldMap)};
 const archived=ref(getDatabase(apps[0]),"playfield/v1/privateRooms/"+oldRoom+"/map");
 await set(archived,record);
 const openOld=(c,seat)=>c.api({action:"join",roomId:oldRoom,seat,color:colors[0]});
 for(const snap of [await openOld(host,"archive-host"),await openOld(peer,"archive-peer")]){
  assert.deepEqual(snap.map,oldMap);
  assert.equal(landingY(layout(snap),step.x+step.w/2,step.y-.1,step.y+.1,.5),step.y);
 }
 assert.deepEqual((await get(archived)).val(),record);
 await peer.api({action:"leave",seat:"archive-peer"});
 await host.api({action:"leave",seat:"archive-host"});
}

async function runIntegration(){
 const nativeOnly=process.env.PLAYFIELD_NATIVE_ROOMS_ONLY==="1";
 for(let i=0;i<(nativeOnly?2:9);i++){
  const app=initializeApp({projectId:"demo-playfield",apiKey:"local-emulator-key",databaseURL:"https://demo-playfield-default-rtdb.firebaseio.com"}, "qa-"+i);
  const db=getDatabase(app);connectDatabaseEmulator(db,"127.0.0.1",9117);
  const auth=getAuth(app);connectAuthEmulator(auth,"http://127.0.0.1:9197",{disableWarnings:true});
  const c=createRoomClient(app);apps.push(app);clients.push(c);
 }
 await Promise.all(clients.map((c,i)=>c.authenticate("register","qa-"+i+"-"+salt+"@example.test","local-test-only")));
 await verifyNativeControlRoom();
 await verifyTextRoom();
 if(nativeOnly){await verifyBundledFormRoom();return;}
 const join=(i,seat="test-session-"+i)=>clients[i].api({action:"join",color:colors[i%8],seat});
 const pulse=(i,serial,keys={},seat="test-session-"+i)=>clients[i].api({action:"pulse",seat,serial,keys});
 await Promise.all(clients.slice(0,8).map((c,i)=>join(i)));
 await assert.rejects(join(8),/slots are full/i);
 await wait(500);
 const snapshots=await Promise.all(clients.slice(0,8).map((_,i)=>pulse(i,1)));
 assert.ok(snapshots.every(s=>s.players.length===8));assert.equal(new Set(snapshots.map(s=>s.myId)).size,8);
 const h=snapshots[0].players.find(p=>p.slot===0),host=snapshots.findIndex(s=>s.myId===h.id),peer=host===0?1:0;
 await pulse(host,2,{right:true,shot:1});await wait(160);const moved=await pulse(host,3,{right:true,shot:1});await wait(180);
 const other=await pulse(peer,3);assert.equal(other.players.find(p=>p.id===h.id).x,moved.players.find(p=>p.id===h.id).x);
 assert.ok(moved.players.find(p=>p.id===h.id).x>h.x);

 // Use normal controls to throw from the left edge of the article. No room data is seeded.
 const article=tiles.find(tile=>tile.id==="wire");
 let serial=100,snap=moved;
 const mine=s=>s.players.find(player=>player.id===s.myId);
 async function drive(keys,until,description,timeout=7000){
  const end=Date.now()+timeout;
  while(Date.now()<end){
   snap=await pulse(host,++serial,keys);
   if(until(snap))return;
   await wait(35);
  }
  assert.fail("Timed out "+description+" at "+JSON.stringify(mine(snap)));
 }
 await drive({},s=>s.phase==="fight","waiting for stable round");
 await drive({left:true},s=>mine(s).x<=article.x+32&&mine(s).ground&&mine(s).y===article.y,"walking onto article");
 const initialAmmo=mine(snap).grenades;assert.equal(initialAmmo,5);
 let observedCrater;
 const stopWatching=clients[peer].watchMatch(s=>{if(s.craters?.length)observedCrater=s;});
 await drive({right:true,bomb:1},s=>mine(s).grenades===initialAmmo-1,"throwing with player input");
 // Stay outside the blast while the grenade arcs back to the flat article.
 await drive({left:true,bomb:1},s=>mine(s).x<=article.x+20,"retreating to the intact rim");
 await drive({bomb:1},s=>s.craters?.length===1,"waiting for the fuse to expire");
 const crater=snap.craters[0];
 assert.equal(crater.r,85);
 assert.ok(crater.x>=article.x && crater.x<=article.x+article.w);
 assert.equal(crater.y,article.y-5,"The grenade rolled across the uncut top before exploding");
 for(let tries=0;!observedCrater&&tries<50;tries++)await wait(20);
 stopWatching();
 assert.deepEqual(observedCrater?.craters,snap.craters);
 function checkSurface(s){
  const platforms=layout(s);
  const floor=x=>landingY(platforms,x,article.y-12,article.y+article.h+12,9);
  assert.ok(floor(crater.x)>article.y,"The crater center should no longer support a player at the original top");
  const rim=[article.x+12,article.x+article.w-12].find(x=>Math.abs(x-crater.x)>crater.r+9);
  assert.ok(Number.isFinite(rim),"A piece of the original article should remain");
  assert.equal(floor(rim),article.y);
 }
 const standing=mine(snap);
 assert.ok(standing.ground&&standing.y===article.y&&Math.abs(standing.x-crater.x)>crater.r+9,
  "The player on the uncut part must still stand on the article after detonation");
 checkSurface(snap);
 checkSurface(observedCrater);
 const resumed=await join(peer,"replacement-seat-test");
 assert.deepEqual(resumed.craters,snap.craters);
 checkSurface(resumed);
 await drive({right:true,bomb:1},s=>mine(s).x>=crater.x-58,"walking into the crater");
 await drive({right:false,bomb:1},s=>mine(s).ground&&mine(s).y>article.y+10,"settling onto the crater floor");
 const atBottom=mine(snap);
 assert.ok(Math.abs(atBottom.x-crater.x)<crater.r);
 assert.equal(atBottom.y,landingY(layout(snap),atBottom.x,article.y-1,article.y+article.h+1,9));
 console.log("The thrower stood on the intact rim and then walked onto the lower floor of the crater.");
 console.log("Player input threw a live bomb. Host, watching peer and rejoined peer agree on the crater, missing top under its center and intact article rim.");
 assert.equal(resumed.myId,snapshots[peer].myId);
 assert.equal((await clients[peer].api()).color,colors[peer]);
 await clients[host].api({action:"leave",seat:"test-session-"+host});await wait(220);
 const left=await pulse(peer,4,{},"replacement-seat-test");assert.equal(left.players.length,7);
 console.log("Firebase SDK + Auth/RTDB emulator: 8 unique accounts in one room; 9th refused; movement shared; reconnect, color and leave verified.");

 // Two simultaneous creators, one immutable imported map. Every gameplay write below uses
 // the normal player API; only read-only emulator inspection examines the storage split.
 await clients[peer].api({action:"leave",seat:"replacement-seat-test"});
 const roomA=randomUUID(),roomB=randomUUID(),unopened=randomUUID();
 const artist=host,guest=8,otherPlayer=peer;
 const seatFor=i=>"private-seat-"+i;
 const privateJoin=(i,roomId,map,seat=seatFor(i))=>clients[i].api({action:"join",seat,color:colors[i%8],roomId,map});
 function imported(label,delta){
  const blocks=[[65,215+delta,970,76],[270,360,210,72],[605,380,230,64],[330,515,480,32]];
  return {id:delta?"web-2222222222222222":"web-1111111111111111",title:label,source:"https://example.test/"+label,
   tiles:blocks.map(([x,y,w,h],index)=>({id:"web-"+(index+1),art:"web",title:label+" "+index,body:"",section:"Article",fixed:index===3,x,y,w,h,background:"#aabbcc"}))};
 }
 const thumbnail="data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
 const imports=[imported("paper-A",0),imported("paper-B",12)];
 for(const map of imports){
  const nodes=[
   {kind:"box",tag:"article",x:65,y:215,w:970,h:76,tileId:"web-1",bg:"#aabbcc",border:[[1,"#223344"],null,null,null],radius:8},
   {kind:"image",tag:"img",x:70,y:230,w:34,h:34,tileId:"web-1",image:0,position:"50% 50%",fit:"cover",alt:"Article image"}
  ];
  // Include a display list larger than the old 64 KiB ceiling.
  for(let i=0;i<230;i++)nodes.push({kind:"text",tag:"p",x:75,y:220+i*13,w:800,h:13,
    text:"Frozen line "+i+" "+"source text ".repeat(18),family:"serif",weight:400,size:13,color:"#111111"});
  map.scene={version:1,width:1100,height:4000,scale:1,offsetX:0,offsetY:0,background:"#eeeeee",images:[thumbnail],nodes};
 }
 const invalid=structuredClone(imports[0]);invalid.tiles[0].image="data:image/svg+xml;base64,AA==";
 await assert.rejects(privateJoin(guest,unopened,invalid),/invalid room map/i);
 invalid.tiles[0].image=thumbnail;
 await assert.rejects(privateJoin(guest,unopened,invalid),/invalid room map/i);
 const unsupported=structuredClone(imports[0]);
 unsupported.scene.nodes[0].style="background-image:url(https://example.test/raw)";
 await assert.rejects(privateJoin(guest,unopened,unsupported),/invalid room map/i);
 const badImage=structuredClone(imports[0]);badImage.scene.images[0]="data:image/jpeg;base64,PHN2Zz48L3N2Zz4=";
 await assert.rejects(privateJoin(guest,unopened,badImage),/invalid room map/i);
 await assert.rejects(privateJoin(guest,unopened),/room not found/i);
 const db=getDatabase(apps[artist]),root="playfield/v1/privateRooms/";
 assert.equal((await get(ref(db,root+unopened))).exists(),false);
 const race=await Promise.allSettled([
  privateJoin(artist,roomA,imports[0]),privateJoin(guest,roomA,imports[1])
 ]);
 assert.equal(race.filter(r=>r.status==="fulfilled").length,1);
 assert.match(race.find(r=>r.status==="rejected").reason.message,/already in use/i);
 const winner=race[0].status==="fulfilled"?artist:guest;
 const companion=winner===artist?guest:artist;
 const frozen=race.find(r=>r.status==="fulfilled").value.map;
 const originalMap=await get(ref(db,root+roomA+"/map"));
 assert.equal(frozen.id,imports[winner===artist?0:1].id);
 const tryAgain=await privateJoin(winner,roomA,frozen);
 assert.equal(tryAgain.players.length,1);
 await assert.rejects(privateJoin(companion,roomA,imports[winner===artist?1:0]),/already in use/i);
 const preview=await clients[companion].readRoomMap(roomA);
 assert.deepEqual(preview.scene,frozen.scene);
 const entered=await privateJoin(companion,roomA);
 assert.equal(entered.map,preview);
 assert.equal(entered.roomId,roomA);assert.deepEqual(entered.map,frozen);
 // An older frozen room keeps its thumbnail tiles and its original rendering contract.
 const otherMap=structuredClone(imports[winner===artist?1:0]);
 delete otherMap.scene;otherMap.tiles[0].image=thumbnail;
 const isolated=await privateJoin(otherPlayer,roomB,otherMap);
 assert.equal(isolated.players.length,1);assert.deepEqual(isolated.map,otherMap);assert.equal(isolated.map.scene,undefined);
 assert.equal(entered.players.length,2);
 let mirrored;
 const unsubscribe=clients[companion].watchMatch(s=>{mirrored=s;});
 const keys={bomb:1,clientAt:17};
 clients[companion].sendControls(keys,1,seatFor(companion));
 let a;
 for(let i=2;i<110;i++){
  a=await pulse(winner,i,keys,seatFor(winner));
  if(a.craters.length===2&&mirrored?.craters.length===2)break;
  await wait(35);
 }
 unsubscribe();
 assert.equal(a.craters.length,2);assert.ok(a.craters.every(c=>c.r===85));
 assert.ok(a.players.every(p=>p.grenades===4));
 assert.ok(a.craters.every(c=>c.y===frozen.tiles[0].y-5),"Both grenades rolled on the article before exploding");
 assert.deepEqual(a.craters,mirrored.craters);assert.deepEqual(mirrored.map.scene,a.map.scene);
 const restarted=await privateJoin(companion,roomA,undefined,"private-reconnect");
 assert.deepEqual(restarted.map,frozen);assert.deepEqual(restarted.craters,a.craters);
 const card=frozen.tiles[0];
 for(const snap of [a,mirrored,restarted]){
  for(const hole of snap.craters){
   const floor=landingY(layout(snap),hole.x,card.y-2,card.y+card.h+2,9);
   assert.ok(floor>card.y);
  }
 }
 const b=await pulse(otherPlayer,1,{},seatFor(otherPlayer));
 assert.equal(b.players.length,1);assert.deepEqual(b.craters,[]);assert.deepEqual(b.map,otherMap);
 // Keep two players in the ongoing round after the first host leaves.
 const backup=clients.findIndex((_,i)=>i<8&&i!==artist&&i!==otherPlayer);
 await clients[backup].api({action:"leave",seat:"test-session-"+backup});
 await privateJoin(backup,roomA);
 await clients[winner].api({action:"leave",seat:seatFor(winner)});
 const next=await pulse(companion,2,{},"private-reconnect");
 assert.deepEqual(next.map,frozen);assert.deepEqual(next.craters,a.craters);
 const match=(await get(ref(db,root+roomA+matchPath))).val();
 assert.ok(next.players.some(p=>p.id===match.host));
 assert.notEqual(match.host,a.myId);
 const dynamic=JSON.parse(match.state);
 assert.equal(dynamic.mapId,frozen.id);assert.equal(dynamic.map,undefined);
 assert.ok(!match.state.includes(frozen.source));
 assert.equal(next.map.scene.images[0],thumbnail);
 assert.ok(originalMap.val().json.length>65536);
 assert.ok(!match.state.includes("data:image")&&!match.state.includes("Frozen line")&&!match.state.includes('"scene"'));
 assert.deepEqual((await get(ref(db,root+roomA+"/map"))).val(),originalMap.val());
 // Reproduce an interrupted creation: only the first committed /map value reached RTDB.
 const interrupted=randomUUID();
 await set(ref(db,root+interrupted+"/map"),originalMap.val());
 assert.equal((await get(ref(db,root+interrupted+matchPath))).exists(),false);
 // A room may have never been visited on the intermediate avatar build.
 const legacyHoles=[{x:315,y:215,r:60}];
 const legacyOnly={...dynamic,phase:"lobby",craters:legacyHoles};
 for(const person of Object.values(legacyOnly.people))person.seen=Date.now();
 const originalRound={...match,state:JSON.stringify(legacyOnly)};
 await set(ref(db,root+interrupted+"/match"),originalRound);
 const recovered=await privateJoin(winner,interrupted,frozen);
 assert.deepEqual(recovered.map,frozen);assert.equal(recovered.players.length,1);
 assert.deepEqual(recovered.craters,legacyHoles);
 // An ended intermediate match must not resurrect older live terrain.
 const ended=randomUUID();
 await set(ref(db,root+ended+"/map"),originalMap.val());
 await set(ref(db,root+ended+"/match"),originalRound);
 await set(ref(db,root+ended+avatarPath),{...match,state:JSON.stringify({...legacyOnly,phase:"result"})});
 assert.deepEqual((await privateJoin(winner,ended)).craters,[]);
 // Once there are numbered releases, a skipped version only needs the latest
 // older match. A future client on the same invite remains independent.
 const numbered=randomUUID(),numberedHoles=[{x:510,y:210,r:85}];
 await set(ref(db,root+numbered+"/map"),originalMap.val());
 await set(ref(db,root+numbered+impactPath),originalRound);
 const numberedRound={...match,state:JSON.stringify({...legacyOnly,craters:numberedHoles})};
 await set(ref(db,root+numbered+"/rounds/matches/v0004"),originalRound);
 await set(ref(db,root+numbered+"/rounds/matches/v0005"),numberedRound);
 await set(ref(db,root+numbered+"/rounds/matches/v0007"),originalRound);
 assert.deepEqual((await privateJoin(winner,numbered)).craters,numberedHoles);
 assert.deepEqual((await get(ref(db,root+numbered+"/rounds/matches/v0005"))).val(),numberedRound);
 assert.deepEqual((await get(ref(db,root+numbered+"/rounds/matches/v0007"))).val(),originalRound);
 console.log("Private rooms: creation race, interrupted creation retry, join by UUID, both players throwing and synchronized terrain, reconnect, host handover, isolated second room and frozen map outside match verified.");

 // Use distinctly rendered offers to force the first-connected devices to agree
 // on one published edition. All movement and damage use normal controls.
 const makeEdition=label=>{
  const bottom=1920,bounds=[[45,110,480,24],[0,bottom,1100,68]];
  for(let i=0;i<18;i++)bounds.push([912,200+88*i,173,20]);
  const tiles=bounds.map(([x,y,w,h],i)=>({id:"web-"+(i+1),art:"web",fixed:false,title:label,section:"",body:"",x,y,w,h}));
  const nodes=tiles.map(t=>({kind:"box",tag:"section",x:t.x,y:t.y,w:t.w,h:t.h,bg:"#334455",tileId:t.id}));
  for(let i=0;i<2200;i++)nodes.push({kind:"text",tag:"p",x:20+(i%2)*500,y:Math.floor(i/2)*1.8,
   w:420,h:11,text:"Whole page "+i+" "+("characters ".repeat(19)),size:11,family:"serif",weight:400,color:"#111111"});
  nodes.push({kind:"text",tag:"p",x:240,y:1510,w:80,h:24,text:"B🐻é",glyphs:[1,0,18,3,18,54,4,54,80],
   size:24,family:"serif",fontStack:["Georgia","serif"],weight:400,color:"#111111"});
  return {id:label==="typeset-A"?"web-aaaaaaaaaaaaaaaa":"web-bbbbbbbbbbbbbbbb",source:EDITION_URL,title:label,tiles,
   scene:{version:2,width:1100,height:2000,scale:1,offsetX:0,offsetY:0,background:"#eeeeee",nodes,images:[]}};
 };
 const offers=["typeset-A","typeset-B"].map(makeEdition);
 assert.ok(Buffer.byteLength(JSON.stringify(offers[0]))>640*1024);
 const qaAccounts=[winner,companion];
 await assert.rejects(clients[otherPlayer].readRoomMap(LEGACY_EDITION_ROOM_ID),{status:404});
 await assert.rejects(privateJoin(otherPlayer,LEGACY_EDITION_ROOM_ID,{...offers[0],source:imports[0].source}),/invalid room map/i);
 const excessive={...offers[0],tiles:[...offers[0].tiles,{...offers[0].tiles[0],id:"web-999",y:1999}]};
 await assert.rejects(privateJoin(otherPlayer,unopened,excessive),/invalid room map/i);
 const scaled={...offers[0],scene:{...offers[0].scene,scale:.9}};
 await assert.rejects(privateJoin(otherPlayer,unopened,scaled),/invalid room map/i);
 // New whole-page imports can be a single heading or content image. The
 // earlier visual formats retain their original minimum platform counts.
 const t=offers[0].tiles[0],oneId=randomUUID();
 const single={...offers[0],tiles:[t],scene:{...offers[0].scene,nodes:[{kind:"text",tag:"h1",tileId:t.id,x:t.x,y:t.y,w:t.w,h:t.h,text:"Solo",size:20,family:"serif",weight:700,color:"#111111"}]}};
 await assert.rejects(privateJoin(otherPlayer,oneId,{...single,tiles:[]}),/invalid room map/i);
 await assert.rejects(privateJoin(otherPlayer,oneId,{...imports[0],tiles:[imports[0].tiles[0],imports[0].tiles[3]]}),/invalid room map/i);
 await assert.rejects(privateJoin(otherPlayer,oneId,{...otherMap,tiles:otherMap.tiles.slice(1)}),/invalid room map/i);
 const legacyWithStep={...imports[0],tiles:[...imports[0].tiles,{...imports[0].tiles[0],id:"step-1"}]};
 await assert.rejects(privateJoin(otherPlayer,oneId,legacyWithStep),/invalid room map/i);
 assert.deepEqual((await privateJoin(otherPlayer,oneId,single)).map,single);
 const both=await Promise.all(qaAccounts.map((account,i)=>privateJoin(account,LEGACY_EDITION_ROOM_ID,offers[i])));
 assert.deepEqual(both[0].map,both[1].map);
 const edition=both[0].map,deepCard=edition.tiles[1];
 assert.equal(edition.scene.height,2000);assert.deepEqual(edition.scene.images,[]);
 const saved=(await get(ref(db,root+LEGACY_EDITION_ROOM_ID+matchPath))).val();
 const leader=qaAccounts[both.findIndex(s=>s.myId===saved.host)],observer=qaAccounts.find(account=>account!==leader);
 let last,remote,sequence=0;
 const off=clients[observer].watchMatch(s=>{remote=s;});
 async function driveEdition(keys,predicate,account=leader){
  const end=Date.now()+8500;
  while(Date.now()<end){
   last=await pulse(account,++sequence,keys,seatFor(account));
   if(predicate(last))return;
   await wait(40);
  }
  assert.fail("Timed out driving whole-page edition: "+JSON.stringify({phase:last.phase,player:mine(last),craters:last.craters}));
 }
 await driveEdition({},s=>s.phase==="fight");
 assert.ok(mine(last).y<580);
 const hitter=last.myId,ledge=edition.tiles[0];
 await driveEdition({right:true},s=>mine(s).ground&&mine(s).x>=ledge.x+ledge.w-46);
 await driveEdition({bomb:1},s=>s.bombs.some(b=>b.owner===hitter));
 const fuseEnd=last.time+last.bombs.find(b=>b.owner===hitter).fuse*1000;
 // This throw clears the ledge. Both clients first see a travelling grenade
 // and an intact page, then a hole in the empty page at the end of its fuse.
 await driveEdition({},s=>s.bombs.some(b=>b.x>ledge.x+ledge.w+120&&b.fuse>0)&&remote?.bombs.some(b=>b.owner===hitter));
 assert.deepEqual(last.craters,[]);assert.deepEqual(remote.craters,[]);
 await driveEdition({},s=>s.craters.length===1&&remote?.craters.length===1);
 const firstHit=last.craters[0];
 assert.ok(last.time>=fuseEnd-.1);
 assert.ok(firstHit.x>ledge.x+ledge.w+180&&firstHit.x<912&&firstHit.y>ledge.y+85&&firstHit.y<900);
 assert.ok(!edition.tiles.some(t=>firstHit.x>=t.x&&firstHit.x<=t.x+t.w&&firstHit.y>=t.y&&firstHit.y<=t.y+t.h));
 assert.deepEqual(remote.craters,[firstHit]);
 await driveEdition({down:1},s=>mine(s).ground&&mine(s).y===deepCard.y);
 await driveEdition({bomb:2},s=>mine(s).grenades===3);
 await driveEdition({},s=>s.craters.length===2&&remote?.craters.length===2);
 const bottomHole=last.craters[1];
 assert.equal(bottomHole.y,deepCard.y-5);assert.equal(bottomHole.r,85);
 const pointer={bomb:3,aimBomb:3,shot:1,aimShot:1,aimX:270,aimY:1522};
 const holes=last.craters,until=last.time+1200;
 await driveEdition(pointer,s=>{
  assert.deepEqual(s.craters,holes);assert.deepEqual(s.damagedGlyphs,[]);
  assert.equal(s.shots.length,0);assert.equal(s.bombs.length,0);assert.equal(mine(s).grenades,3);
  return s.time>=until&&mine(s).counters.bomb===3&&mine(s).counters.shot===1;
 });
 // The next keyboard edge must still work even when an older aim marker lingers.
 await driveEdition({...pointer,shot:2},s=>s.shots.some(ball=>ball.owner===hitter&&Math.abs(ball.x-mine(s).x)<95&&Math.abs(ball.y-(mine(s).y-15))<2));
 assert.deepEqual(last.craters,holes);assert.deepEqual(remote.craters,holes);
 assert.ok(remote.players.find(p=>p.id===hitter).y>1300);
 off();
 const late=await privateJoin(otherPlayer,LEGACY_EDITION_ROOM_ID);
 const rejoin=await privateJoin(leader,LEGACY_EDITION_ROOM_ID,undefined,"edition-reconnect");
 for(const snapshot of [late,rejoin]){
  assert.deepEqual(snapshot.map,edition);
  assert.deepEqual(snapshot.craters,holes);
  assert.deepEqual(snapshot.damagedGlyphs,[]);
  assert.ok(snapshot.players.find(p=>p.id===hitter).y>1300);
  assert.ok(landingY(layout(snapshot),bottomHole.x,deepCard.y-1,deepCard.y+deepCard.h+1,9)>deepCard.y);
 }
 const live=(await get(ref(db,root+LEGACY_EDITION_ROOM_ID+matchPath))).val().state;
 assert.ok(live.includes(edition.id)&&!live.includes("🐻")&&!live.includes("glyphs")&&!live.includes("Whole page")&&!live.includes(EDITION_URL));


 // The current shared edition is a packaged, already-measured page. Two real
 // accounts can initialize it concurrently, but every client uses its pinned scene.
 assert.equal(mdnMap.id,DEFAULT_MAP_ID);assert.equal(mdnMap.source,DEFAULT_MAP_SOURCE);
 assert.ok(mdnMap.tiles.every(t=>t.id.startsWith("web-")));
 const boxTiles=mdnMap.scene.nodes.filter(n=>n.kind==="box"&&n.tileId).map(n=>mdnMap.tiles.find(t=>t.id===n.tileId));
 const boxFloors=snapshot=>{
  const platforms=layout(snapshot);
  return boxTiles.map(t=>landingY(platforms,t.x+t.w/2,t.y-.1,t.y+.1,.5));
 };
 const mdnNode=ref(db,root+DEFAULT_ROOM_ID+"/map");
 const alternate={...mdnMap,title:"Alternate measured page"};
 await assert.rejects(clients[otherPlayer].readRoomMap(DEFAULT_ROOM_ID),{status:404});
 await assert.rejects(privateJoin(otherPlayer,DEFAULT_ROOM_ID,alternate),/invalid room map/i);
 assert.equal((await get(mdnNode)).exists(),false);
 // Check a pre-existing mismatched snapshot with a valid schema and the same ID.
 await set(mdnNode,{creator:getAuth(apps[otherPlayer]).currentUser.uid,json:JSON.stringify(alternate)});
 await assert.rejects(clients[otherPlayer].readRoomMap(DEFAULT_ROOM_ID),/invalid room map/i);
 await set(mdnNode,null);
 // These literal UUIDs are previously distributed public invitations. While
 // new clients follow them to the current map, old clients may still play.
 const oldInvites=[
  "e902075b-01d1-4a00-9c05-42c6ed021916",
  "77541f82-5071-48f1-91f0-b31b178b4097",
  "a32e234e-548f-4418-86a1-d3612a395fcd",
  "892c0178-b2e3-4d27-af58-a32cb366f0d7",
  "a4135833-1790-435b-9dd5-ac1f00b07fea",
  "ddc1f0e6-6740-4115-bbd8-b816a78edbb9",
  previousBearInvite
 ];
 const archives=[];
 for(const id of oldInvites){
  // Each historical room gets its own valid test map and independent match.
  const mapId="web-"+id.replaceAll("-","").slice(0,16);
  assert.notEqual(mapId,DEFAULT_MAP_ID);
  const cold=ref(db,root+id+"/map"),hot=ref(db,root+id+matchPath);
  const frozen={creator:"earlier-owner",json:JSON.stringify({...otherMap,id:mapId,source:DEFAULT_MAP_SOURCE})};
  const state=JSON.parse(live),at=Date.now();
  Object.assign(state,{mapId,time:at,phase:"fight",craters:[{x:525,y:2060,r:85}]});
  for(const p of Object.values(state.people))Object.assign(p,{seen:at,lives:2});
  const match={at,host:Object.keys(state.people)[0],state:JSON.stringify(state)};
  await set(cold,frozen);await set(hot,match);
  await assert.rejects(clients[otherPlayer].readRoomMap(id),{status:404});
  archives.push({id,cold,hot,frozen,match,state});
 }
 const mdnJoin=await Promise.all([
  privateJoin(qaAccounts[0],archives[0].id.toUpperCase()),
  privateJoin(qaAccounts[1],DEFAULT_ROOM_ID.toUpperCase(),structuredClone(mdnMap))
 ]);
 for(const s of mdnJoin){assert.equal(s.roomId,DEFAULT_ROOM_ID);assert.deepEqual(s.map,mdnMap);}
 for(const {id} of archives)assert.deepEqual(await clients[otherPlayer].readRoomMap(id),mdnMap);
 const persisted=(await get(mdnNode)).val();
 assert.ok(qaAccounts.some(account=>getAuth(apps[account]).currentUser.uid===persisted.creator));
 assert.deepEqual(JSON.parse(persisted.json),mdnMap);
 const primary=(await get(ref(db,root+DEFAULT_ROOM_ID+matchPath+"/host"))).val();
 const mdnHost=qaAccounts[mdnJoin.findIndex(s=>s.myId===primary)];
 const mdnPeer=qaAccounts.find(account=>account!==mdnHost);
 for(const s of mdnJoin){
  assert.deepEqual(s.damagedGlyphs,[]);assert.deepEqual(s.craters,[]);
  checkBundledForm(s);
  assert.deepEqual(boxFloors(s),boxTiles.map(t=>t.y));
  assert.ok(s.players.every(p=>p.grenades===5&&p.lives===3));
 }
 for(const archived of archives){
  assert.deepEqual((await get(archived.hot)).val(),archived.match);
  archived.state.craters.push({x:650,y:800,r:60});
  archived.match={...archived.match,state:JSON.stringify(archived.state)};
  await set(archived.hot,archived.match);
 }
 for(const id of oldInvites){
  const viaInvite=await privateJoin(otherPlayer,id);
  assert.equal(viaInvite.roomId,DEFAULT_ROOM_ID);
  assert.deepEqual(viaInvite.map,mdnMap);
 }
 const observing=await privateJoin(otherPlayer,DEFAULT_ROOM_ID);
 assert.deepEqual(observing.craters,[]);assert.deepEqual(observing.damagedGlyphs,[]);
 assert.equal(observing.players.length,3);
 let peerState;
 const unwatch=clients[mdnPeer].watchMatch(s=>{peerState=s;});
 await driveEdition({},s=>s.phase==="fight",mdnHost);
 assert.deepEqual(last.craters,[]);assert.deepEqual(last.damagedGlyphs,[]);
 const shooter=last.myId,who=state=>state.players.find(p=>p.id===shooter);
 assert.equal(mine(last).grenades,5);
 const pointerAtTitle={bomb:1,aimBomb:1,shot:1,aimShot:1,aimX:125.6,aimY:52.8};
 const idleUntil=last.time+1100;
 await driveEdition(pointerAtTitle,s=>{
  assert.equal(s.shots.length,0);assert.equal(s.bombs.length,0);assert.equal(s.craters.length,0);assert.deepEqual(s.damagedGlyphs,[]);
  return s.time>=idleUntil&&mine(s).counters.shot===1;
 },mdnHost);
 assert.equal(mine(last).grenades,5);
 const throwKeys={...pointerAtTitle,bomb:2};
 await driveEdition(throwKeys,s=>mine(s).grenades===4,mdnHost);
 assert.equal(mine(last).grenades,4);
 await driveEdition({},s=>s.craters.length===1&&peerState?.craters.length===1,mdnHost);
 unwatch();
 const [impact]=last.craters;assert.equal(impact.r,85);assert.deepEqual(peerState.craters,[impact]);
 assert.equal(who(peerState).grenades,4);
 const lateMdn=await privateJoin(backup,DEFAULT_ROOM_ID);
 const rejoinedMdn=await privateJoin(mdnPeer,oldInvites.at(-1),undefined,"mdn-replacement");
 for(const s of [peerState,lateMdn,rejoinedMdn]){
  assert.deepEqual(s.map,mdnMap);assert.deepEqual(s.craters,[impact]);assert.equal(who(s).grenades,4);
  assert.deepEqual(boxFloors(s),boxFloors(last));
 }
 const lives=mine(last).lives;
 await driveEdition({left:true},s=>mine(s).lives===lives-1,mdnHost);
 assert.equal(mine(last).grenades,5);
 for(const a of archives){
  assert.deepEqual((await get(a.hot)).val(),a.match);assert.deepEqual((await get(a.cold)).val(),a.frozen);
 }
 assert.deepEqual((await get(mdnNode)).val(),persisted);
 const mdnState=(await get(ref(db,root+DEFAULT_ROOM_ID+matchPath+"/state"))).val();
 assert.ok(mdnState.includes(mdnMap.id)&&!mdnState.includes("data:")&&!mdnState.includes("Welcome"));
 assert.deepEqual(await clients[backup].readRoomMap(LEGACY_EDITION_ROOM_ID),edition);
 console.log("Pinned edition: "+oldInvites.length+" released bear invitations shared the public match. All "+boxTiles.length+" source box edges and their damaged surfaces agreed after a peer joined and reconnected. Historical matches and private maps kept their own geometry.");

 // Both accounts use ordinary controls. A narrow upright article lies in
 // the throw path; an old contact-detonated grenade would stop there.
 const bodyRoom=randomUUID(),bodyMap=imported("fuse",0);
 Object.assign(bodyMap.tiles[1],{x:430,y:135,w:4,h:43});
 await privateJoin(leader,bodyRoom,bodyMap);
 const bodyGuest=await privateJoin(observer,bodyRoom);
 const target=s=>s.players.find(p=>p.id===bodyGuest.myId);
 await driveEdition({},s=>s.phase==="fight");
 const positioningEnd=Date.now()+7000;
 while(target(last).x>650&&Date.now()<positioningEnd){
  await pulse(observer,++sequence,{left:true},seatFor(observer));
  last=await pulse(leader,++sequence,{},seatFor(leader));
  await wait(35);
 }
 assert.ok(target(last).x<660);
 await pulse(observer,++sequence,{},seatFor(observer));
 await driveEdition({},s=>target(s).ground&&target(s).dx===0);
 const targetFeet={x:target(last).x,y:target(last).y};
 await driveEdition({right:true},s=>mine(s).ground&&mine(s).x>=targetFeet.x-300);
 const launchX=mine(last).x,thrower=last.myId;
 let bodyWitness,peakRemoteSpeed=0,peerSawFlight=false;
 const offBody=clients[observer].watchMatch(s=>{
  bodyWitness=s;
  peerSawFlight ||= s.craters.length===0&&s.bombs.some(b=>b.owner===thrower&&b.x>bodyMap.tiles[1].x+15&&b.fuse>0);
  peakRemoteSpeed=Math.max(peakRemoteSpeed,Math.abs(target(s).dx));
 });
 const throwAndChase={right:true,bomb:1};
 await driveEdition(throwAndChase,s=>s.bombs.some(b=>b.owner===thrower&&b.fuse>.6));
 const bodyFuseEnd=last.time+last.bombs[0].fuse*1000;
 assert.deepEqual(last.craters,[]);assert.equal(mine(last).grenades,4);
 await driveEdition(throwAndChase,s=>s.bombs.some(b=>b.owner===thrower&&b.fuse>0&&b.fuse<=.2));
 assert.ok(peerSawFlight);assert.deepEqual(last.craters,[]);assert.deepEqual(bodyWitness.craters,[]);
 assert.equal(target(last).damage,0);assert.equal(mine(last).damage,0);
 const beforeBlastX=mine(last).x;
 await driveEdition({},s=>s.craters.length===1&&bodyWitness?.craters.length===1);
 const [bodyHit]=last.craters;
 assert.ok(last.time>=bodyFuseEnd-.1);assert.equal(bodyHit.r,85);
 assert.ok(bodyHit.x-launchX>210&&bodyHit.x<targetFeet.x);
 assert.equal(last.bombs.length,0);
 await driveEdition({},s=>target(s).x>targetFeet.x+145&&mine(s).x<beforeBlastX-100&&peakRemoteSpeed>800);
 offBody();
 // Service both seat requests while the host continues its normal frame loop.
 // Two stalled-host fallbacks would let knocked-back players reach a ring-out.
 let admissionsComplete=false;
 const arrivals=Promise.all([
  privateJoin(backup,bodyRoom),
  privateJoin(observer,bodyRoom,undefined,"fuse-reconnect")
 ]).then(snapshots=>{admissionsComplete=true;return snapshots;});
 const [[bodyLate,bodyReconnect]]=await Promise.all([arrivals,driveEdition({},()=>admissionsComplete)]);
 for(const s of [last,bodyWitness,bodyLate,bodyReconnect]){
  assert.deepEqual(s.craters,[bodyHit]);
  assert.equal(target(s).damage,50);
  assert.equal(s.players.find(p=>p.id===thrower).damage,50);
  const ledge=bodyMap.tiles[0],surface=layout(s);
  const groundAt=x=>landingY(surface,x,ledge.y-1,ledge.y+ledge.h+1,.5);
  assert.ok(groundAt(bodyHit.x-20)>ledge.y);
  assert.equal(groundAt(bodyHit.x-bodyHit.r-10),ledge.y);
 }
 console.log("Real K throw travelled "+(bodyHit.x-launchX).toFixed(1)+" px and passed a thin wall before its 0.95s fuse expired. Both actors were thrown apart; peer maximum speed "+peakRemoteSpeed.toFixed(1)+" px/s. The hole and both damage values survived a late join and replacement seat.");

 // A clear shared platform lets us exercise actual pistol inputs at the same
 // height. A third participant keeps the round alive when its host leaves.
 const duelMap=imported("damage-meter",0),duelId=randomUUID();
 const boundaries=[[140,215,600,76],[330,340,120,35],[452,355,112,35],[315,440,190,38]];
 duelMap.tiles.forEach((t,i)=>{[t.x,t.y,t.w,t.h]=boundaries[i];});
 const attacker=await privateJoin(leader,duelId,duelMap);
 const victim=await privateJoin(observer,duelId);
 const reserve=await privateJoin(backup,duelId);
 assert.equal(reserve.players.length,3);
 const victimIn=s=>s.players.find(p=>p.id===victim.myId);
 let victimSeat=seatFor(observer),victimView,reserveView;
 const offVictim=clients[observer].watchMatch(s=>{victimView=s;});
 const offReserve=clients[backup].watchMatch(s=>{reserveView=s;});
 async function duel(attackKeys,victimKeys,until,description){
  const end=Date.now()+8500;
  while(Date.now()<end){
   await pulse(observer,++sequence,victimKeys,victimSeat);
   last=await pulse(leader,++sequence,attackKeys,seatFor(leader));
   if(until(last))return;
   await wait(30);
  }
  assert.fail(description+" "+JSON.stringify({victim:victimIn(last),attacker:mine(last)}));
 }
 await duel({}, {},s=>s.phase==="fight","waiting for damage-meter round");
 const bell=last.time;
 let nearTarget=false;
 await duel({shot:1},{},s=>{
  nearTarget ||= s.shots.some(b=>b.owner===attacker.myId&&b.x>victimIn(s).x-90);
  return s.time>=bell+1000;
 },"firing a round during spawn protection");
 assert.ok(nearTarget&&victimIn(last).shield>0);
 assert.equal(victimIn(last).damage,0);
 const beforeLives=victimIn(last).lives;
 for(let hit=1;hit<=5;hit++){
  // Bring the target back into range after each hit using ordinary movement.
  await duel({}, {left:true},s=>victimIn(s).x<=365&&victimIn(s).ground,"lining up shot "+hit);
  await duel({}, {},s=>victimIn(s).ground&&victimIn(s).shield<=0,"ending protection");
  const wanted=20*hit;
  await duel({shot:hit+1},{},s=>victimIn(s).damage===wanted&&victimIn(victimView).damage===wanted&&victimIn(reserveView).damage===wanted,"sharing damage "+wanted);
  assert.equal(victimIn(last).lives,beforeLives);
  assert.equal(mine(last).damage,0);
  if(hit===2){
   victimSeat="meter-reconnect";
   const restored=await privateJoin(observer,duelId,undefined,victimSeat);
   assert.equal(mine(restored).damage,40);assert.equal(mine(restored).koTime,0);
  }
 }
 const launchedVictim=victimIn(last);
 assert.ok(launchedVictim.koTime>0);
 assert.ok(last.bursts.some(b=>b.kind==="knockout"&&b.actor===victim.myId));
 // Keep the host ticking while the guest replaces its seat, as the two
 // browser tabs do in a live game. Then hand the remaining flight to that guest.
 victimSeat="knockout-reconnect";
 let replacing=true;
 const [flying]=await Promise.all([
  privateJoin(observer,duelId,undefined,victimSeat).finally(()=>{replacing=false;}),
  (async()=>{
   while(replacing){await pulse(leader,++sequence,{},seatFor(leader));await wait(35);}
  })()
 ]);
 assert.ok(mine(flying).koTime>0&&mine(flying).damage===100&&mine(flying).lives===beforeLives);
 await clients[leader].api({action:"leave",seat:seatFor(leader)});
 assert.equal((await get(ref(db,root+duelId+matchPath+"/host"))).val(),victim.myId);
 const respawnDeadline=Date.now()+4000;
 let recoveredLife;
 while(Date.now()<respawnDeadline){
  last=await pulse(observer,++sequence,{},victimSeat);
  if(mine(last).lives===beforeLives-1&&victimIn(reserveView).lives===beforeLives-1){recoveredLife=last;break;}
  await wait(35);
 }
 assert.ok(recoveredLife);
 for(const s of [recoveredLife,reserveView]){
  const p=victimIn(s);
  assert.equal(p.lives,beforeLives-1);assert.equal(p.damage,0);assert.equal(p.koTime,0);assert.ok(p.shield>0);
 }
 const stableUntil=last.time+700;
 while(last.time<stableUntil){await wait(35);last=await pulse(observer,++sequence,{},victimSeat);}
 assert.equal(mine(last).lives,beforeLives-1);
 offVictim();offReserve();
 console.log("Damage meter: the protected player gained zero, the same blast added 50 to the thrower and target (including for a late join and reconnect), and five pistol hits shared 20/40/60/80/100. A seat change restored 40. A host transfer and reconnect during the knockout preserved its flight, charged exactly one life, then restored zero damage and spawn protection.");
}
try{await runIntegration();}finally{for(const c of clients)c.detach();for(const app of apps)goOffline(getDatabase(app));await Promise.all(apps.map(deleteApp));}


process.exit(0);
