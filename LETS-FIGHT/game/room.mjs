import {emptyRoom,enter,advance,view,STEP,MAX_CATCHUP_MS,INPUT_FRESH_MS,GRACE,tiles,WIDTH,worldHeight} from "./arena.mjs";
import {glyphAtId} from "./page-glyphs.mjs";
import {isCut} from "./cut-shape.mjs";
export const expiration=2500;
export const inputHistorySize=24;
const liveCatchupMs=1000;
// The static page belongs to the room metadata. Transactions carry only its ID.
export function decode(record,now,map=null){
  if(!record)return emptyRoom(now,map);
  const state=JSON.parse(record.state);
  if((state.mapId??null)!==(map?.id??null))throw Error("The map has changed. Rejoin the room to load it.");
  if(map)state.map=map;
  return state;
}
function pack(room,host,at){
  const {map,...state}=room;
  return {host:host||"",at,state:JSON.stringify(state)};
}
// The previous browser build owns its match and may still be running it.
// Fork only surviving terrain; seats, ammunition and flying projectiles belong
// to the old simulation. Normal new-round resets still apply after this fork.
function carryTerrain(room,previous,now,map){
  let old;
  try{old=JSON.parse(previous.state);}catch{return;}
  if(!old||(old.mapId??null)!==(map?.id??null)||!["lobby","countdown","fight"].includes(old.phase))return;
  const present=Object.values(old.people||{}).filter(p=>p&&Number.isFinite(p.seen)&&p.seen>=now-GRACE);
  if(!present.length||old.phase==="fight"&&present.filter(p=>p.lives>0).length<2)return;
  if(old.phase==="countdown"&&(present.length<2||!Number.isFinite(old.endAt)||old.endAt<=now))return;
  const ids=new Set((map?.tiles??tiles).map(t=>t.id)),height=worldHeight(map);
  if(Array.isArray(old.broken))room.broken=old.broken.filter(id=>ids.has(id));
  if(Array.isArray(old.craters))room.craters=old.craters.filter(c=>isCut(c)&&c.r<=400&&
    c.x>=-c.r&&c.x<=WIDTH+c.r&&c.y>=-c.r&&c.y<=height+c.r
  ).map(({kind,x,x2,y,r,a0,a1})=>kind==="line"?{kind,x,x2,y,r}:kind==="fan"?{kind,x,y,r,a0,a1}:{x,y,r});
  if(Array.isArray(old.damagedGlyphs))room.damagedGlyphs=old.damagedGlyphs.filter(id=>glyphAtId(map?.scene,id));
}
export function joinRoom(record,id,color,seat,now,map=null,previous=null){
  const r=decode(record,now,map);advance(r,now);
  if(!record&&previous)carryTerrain(r,previous,now,map);
  if(!enter(r,id,color,seat,now))return;
  const host=record&&now-record.at<expiration&&r.people[record.host]?record.host:id;
  return pack(r,host,host===record?.host?record.at:now);
}
// Each change occupies a physics tick. A very short press therefore moves once
// even if both edges were already in the latest Firebase packet at receipt.
function advanceInputs(r,now,rows,continuingHost){
  const tickMs=STEP*1000;
  const latest=new Map();
  for(const packet of rows){
    const player=r.people[packet.id];
    if(!player||player.seat!==packet.seat||!Number.isSafeInteger(packet.serial)||packet.serial<=player.seq||
      !Number.isFinite(packet.seen)||typeof packet.input!=="string")continue;
    if(!latest.has(packet.id)||latest.get(packet.id).serial<=packet.serial)latest.set(packet.id,packet);
  }
  const hostPacket=latest.get(continuingHost);
  const freshAfter=now-INPUT_FRESH_MS;
  const live=hostPacket && hostPacket.seen>freshAfter && hostPacket.seen<=now;
  const catchupMs=live?liveCatchupMs:MAX_CATCHUP_MS;
  const start=Math.max(r.time,now-catchupMs);
  const ticks=new Map();
  for(const packet of latest.values()){
    const player=r.people[packet.id];
    const packetSeen=Math.min(packet.seen,now);
    const renewed=live && packet.seen>freshAfter && packet.seen<=now;
    if(!renewed||now-player.seen>GRACE)
      player.seen=Math.max(player.seen,packetSeen);
    const oldestEdge=renewed?Math.min(freshAfter,start):freshAfter;
    const edges=Array.isArray(packet.edges)?packet.edges.slice(-inputHistorySize):[];
    if(edges.at(-1)?.serial!==packet.serial)edges.push(packet);
    let serial=player.seq,lastTick=start,previousInput=null,previousRow=player;
    for(const edge of edges){
      if(!edge||!Number.isSafeInteger(edge.serial)||edge.serial<=serial||edge.serial>packet.serial||
        typeof edge.input!=="string"||!Number.isFinite(edge.seen))continue;
      serial=edge.serial;
      if(edge!==packet&&edge.seen<oldestEdge){
        // A later heartbeat repeats cumulative counters even after the press expired.
        // Retire only actions actually witnessed on this expired transition.
        let keys;
        try{keys=JSON.parse(edge.input);}catch{continue;}
        for(const action of ["jump","down","shot","bomb"]){
          const count=keys?.[action];
          if(Number.isSafeInteger(count)&&count>(player.counters[action]||0))player.counters[action]=count;
        }
        if(edge.serial<packet.serial)continue;
      }
      // The singleton packets from earlier clients retain their immediate input semantics.
      const seen=packet.edges?Math.min(edge.seen,now):start;
      const aligned=start+Math.max(1,Math.ceil((seen-start)/tickMs))*tickMs;
      const tick=Math.max(aligned,lastTick+(previousInput===edge.input?0:tickMs));
      // Heartbeats between transitions are not stored in the edge history.
      // Keep an active hold through its next witnessed transition during live catch-up.
      if(renewed&&edge.seen>=start&&edge.seen<=now&&previousRow.seen>start-INPUT_FRESH_MS)
        previousRow.seen=Math.max(previousRow.seen,edge.seen);
      if(tick>now)break;
      if(!ticks.has(tick))ticks.set(tick,[]);
      const confirmedSeen=renewed&&edge.seen>=oldestEdge&&edge.input===packet.input?packetSeen:Math.min(edge.seen,now);
      previousRow={id:packet.id,seat:packet.seat,serial,seen:confirmedSeen,input:edge.input};
      ticks.get(tick).push(previousRow);
      previousInput=edge.input;
      lastTick=tick;
    }
  }
  if(ticks.size&&r.time<start)r.time=start;
  for(const tick of [...ticks.keys()].sort((a,b)=>a-b)){
    if(r.time<tick-tickMs)advance(r,tick-tickMs,[],catchupMs);
    advance(r,tick,ticks.get(tick),catchupMs);
  }
  advance(r,now,[],catchupMs);
}
export function runFrame(record,id,seat,now,rows,map=null){
  if(!record)return;
  const r=decode(record,now,map);
  if(r.people[id]?.seat!==seat)return;
  if(record.host!==id&&now-record.at<expiration&&r.people[record.host])return;
  const sameHost=record.host===id&&now>=record.at&&now-record.at<=liveCatchupMs;
  advanceInputs(r,Math.max(now,r.time),rows,sameHost?id:null);
  const host=r.people[id]?id:Object.keys(r.people)[0];
  return pack(r,host,now);
}
export function leaveRoom(record,id,seat,now,map=null){
  if(!record)return;
  const r=decode(record,now,map);if(r.people[id]?.seat!==seat)return;
  delete r.people[id];advance(r,now);
  return pack(r,record.host===id?Object.keys(r.people)[0]:record.host,now);
}
export function snapshot(record,id,map=null){return view(decode(record,Date.now(),map),id);}
