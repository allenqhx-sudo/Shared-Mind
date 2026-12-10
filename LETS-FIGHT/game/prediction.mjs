import {STEP,layout,stepPlayer,worldHeight,knockoutPose} from "./arena.mjs";

const stepMs=STEP*1000;
const maxReplay=620, minHorizon=550, maxHorizon=620, blendMs=80;
// A confirmed input write proves the room link is alive even while the host
// is waiting for its snapshot transaction. A late receipt cannot restart a
// frozen simulation; only a new authoritative snapshot can do that.
export function confirmedHorizon(age, horizon){
  if(age<0||age>horizon)return horizon;
  return Math.min(950,Math.max(horizon,age+500));
}
const actions=["jump","down","shot","bomb"];
const geometryKeys=new WeakMap();
function geometryKey(map){
  if(!map)return "default";
  let key=geometryKeys.get(map.tiles);
  if(!key){
    key=JSON.stringify(map.tiles.map(t=>[t.id,t.x,t.y,t.w,t.h,!!t.fixed]));
    geometryKeys.set(map.tiles,key);
  }
  return map.scene?.version===2?"page/"+worldHeight(map)+"/"+key:key;
}

export function createPrediction(){
  let base=null, history=[], latest={}, minimumOffset=Infinity, floor={};
  let intervals=[];
  let correction={x:0,y:0,at:0};

  function reset(){
    base=null;history=[];latest={};floor={};minimumOffset=Infinity;intervals=[];
    correction={x:0,y:0,at:0};
  }

  function input(keys,at){
    if(!Number.isFinite(at))return;
    latest={...keys};
    history.push({at,keys:latest});
    // Inputs are transitions. Keep only a bounded recent window during disconnects.
    const cutoff=at-2*(maxReplay+maxHorizon);
    while(history.length>1&&history[0].at<cutoff)history.shift();
  }

  function sample(at){
    if(!base)return null;
    const source=base.player;
    if(!source.lives||base.phase==="result")return source;
    const end=Math.min(at,base.received+base.horizon);
    if(source.koTime>0){
      // Replay only the confirmed flight. Stock loss and the next spawn must
      // arrive from the room, even when the local copy has reached its endpoint.
      const seconds=Math.max(0,(end-base.at)/1000);
      return {...source,...knockoutPose(source,seconds),ground:false,flipTime:0};
    }
    const player={...source,counters:{...source.counters}};
    for(const name of actions)player.counters[name]=Math.max(player.counters[name]||0,floor[name]||0);
    let keys={...player.counters,left:base.heading<0,right:base.heading>0,fire:source.firing};
    let i=0;
    for(let start=base.at;start<end;start+=stepMs){
      const until=Math.min(start+stepMs,end);
      while(i<history.length&&history[i].at<=until){keys=history[i++].keys;}
      const lastX=player.x,lastY=player.y;
      stepPlayer(player,keys,base.platforms);
      const fraction=(until-start)/stepMs;
      player.x=lastX+(player.x-lastX)*fraction;
      player.y=lastY+(player.y-lastY)*fraction;
    }
    const blend=Math.max(0,1-Math.max(0,at-correction.at)/blendMs);
    player.x+=correction.x*blend*blend;
    player.y+=correction.y*blend*blend;
    return player;
  }

  function accept(snap,receivedAt){
    const visible=snap.players.find(p=>p.id===snap.myId);
    if(!visible){reset();return;}
    // Existing browsers can send snapshots with only the original visual fields.
    const player={force:0,drop:0,gun:0,bombWait:0,shield:0,dx:0,dy:0,
      jumps:visible.ground?2:1,heading:0,counters:{},...visible};
    const geometry=geometryKey(snap.map);
    const differentPage=base&&(base.mapId!==snap.map?.id||base.geometry!==geometry);
    if(base&&!differentPage&&snap.time<base.worldTime&&base.player.id===player.id)return;
    const mapKey=JSON.stringify([snap.broken||[],snap.craters||[],snap.damagedGlyphs||[]]);
    const restart=!base||differentPage||base.player.id!==player.id||base.round!==snap.round||
      base.player.spawn!==player.spawn||base.player.lives!==player.lives||
      (base.player.koTime>0)!==(player.koTime>0)||
      (base.phase==="result")!==(snap.phase==="result");
    if(!restart&&base.worldTime===snap.time&&base.phase===snap.phase&&base.mapKey===mapKey)return;

    const previous=base?sample(receivedAt):null;
    const platforms=layout(snap);
    const mapChanged=base&&platforms!==base.platforms;
    if(base&&!restart&&receivedAt>base.received){
      intervals.push(receivedAt-base.received);
      intervals=intervals.slice(-3);
    }
    if(restart){
      intervals=[];history=[];floor={};
      for(const name of actions)floor[name]=latest[name]||0;
      minimumOffset=Infinity;
    }
    minimumOffset=Math.min(minimumOffset,receivedAt-snap.time);
    const ack=player.clientAt||0;
    let heldBeforeWindow=null;
    history=history.filter(e=>{
      if(e.at<=ack)return false;
      if(e.at>=receivedAt-maxReplay)return true;
      // A delayed packet must not replay a jump or bomb queued before an outage.
      for(const name of actions)floor[name]=Math.max(floor[name]||0,e.keys[name]||0);
      // A direction or release is a state, unlike a jump or throw. Retain
      // its real timestamp so a later authoritative acknowledgment removes it.
      heldBeforeWindow={at:e.at,keys:{left:e.keys.left,right:e.keys.right,fire:e.keys.fire}};
      return false;
    });
    if(heldBeforeWindow)history.unshift(heldBeforeWindow);
    // Align room time with the client's own tagged input on the first tick that
    // consumed it. Arrival time alone would repeatedly rewind a moving player.
    let at=snap.time+minimumOffset;
    if(!restart&&!(player.koTime>0)&&ack>0&&ack<=receivedAt&&player.inputWorldAt>0)
      at=ack+(snap.time-player.inputWorldAt)+stepMs;
    if(history.length&&!(player.koTime>0))at=Math.min(at,history[0].at);
    at=Math.max(receivedAt-maxReplay,Math.min(at,receivedAt));

    const heading=restart?Number(!!latest.right)-Number(!!latest.left):player.heading;
    // Allow an isolated long interval even after a run of closely spaced frames.
    // Neither the input stream nor a repeated snapshot extends this deadline.
    const longest=intervals.length?Math.max(...intervals):0;
    const horizon=Math.min(maxHorizon,Math.max(minHorizon,longest*1.35+stepMs));
    base={at,received:receivedAt,worldTime:snap.time,player,heading,horizon,platforms,
      phase:snap.phase,round:snap.round,mapKey,mapId:snap.map?.id,geometry};
    correction={x:0,y:0,at:receivedAt};
    if(previous&&!restart&&!mapChanged&&player.lives&&!(player.koTime>0)&&snap.phase!=="result"){
      const current=sample(receivedAt);
      const dx=previous.x-current.x,dy=previous.y-current.y;
      if(Math.hypot(dx,dy)<65&&Math.abs(previous.force-current.force)<110){
        correction={x:dx,y:dy,at:receivedAt};
      }
    }
  }

  function link(at,connected){
    if(!base)return;
    const age=Math.max(0,at-base.received);
    base.horizon=connected?confirmedHorizon(age,base.horizon):Math.min(age,base.horizon);
  }
  return {accept,input,sample,reset,link};
}
