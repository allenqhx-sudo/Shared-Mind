import test from "node:test";
import assert from "node:assert/strict";
import {advance, colors, emptyRoom, enter, STEP, view} from "./arena.mjs";
import {createPresentation} from "./presentation.mjs";

function page(version=2){
  return {id:"pistol-page-"+version,title:"Evening paper",tiles:[
    {id:"header",x:10,y:160,w:420,h:26,fixed:true},
    {id:"body",x:140,y:1820,w:640,h:70,fixed:false}
  ],scene:{version,width:1100,height:4600,scale:1,offsetX:0,offsetY:0,
    nodes:[{kind:"text",text:"E",x:320,y:1820,w:16,h:32,glyphs:[1,0,16]}]}};
}

// This is the old client's pointer-down packet, including its unchanged held-J flag.
function click(shot){
  return {shot,aimShot:shot,aimX:323,aimY:1823,fire:false};
}

function setup(map){
  const room=emptyRoom(1000,map);
  enter(room,"me",colors[0],"tab",1000);
  let serial=0;
  return {
    read:()=>view(room,"me",map),
    send(keys){
      const now=room.time+STEP*1000;
      advance(room,now,[{id:"me",seat:"tab",serial:++serial,seen:now,input:JSON.stringify(keys)}]);
    }
  };
}

test("old pointer presses and retransmissions leave every arena and the player's pistol untouched",()=>{
  for(const map of [null,page(1),page()]){
    const sim=setup(map);
    for(const input of [click(1),click(1),click(2),{...click(3),aimY:null}]){
      sim.send(input);
      const snap=sim.read();
      assert.deepEqual(snap.shots,[]);
      assert.deepEqual(snap.craters,[]);
      assert.deepEqual(snap.damagedGlyphs,[]);
      assert.deepEqual(snap.bursts,[]);
      assert.ok(snap.players[0].gun<=0);
    }
  }
});

test("a J tap fires from the character in either direction, even one tick after a legacy click",()=>{
  for(const face of [-1,1]){
    for(const withOldClick of [false,true]){
      const sim=setup(page());
      if(withOldClick)sim.send(click(1));
      const before=sim.read().players[0];
      const keys=withOldClick?{...click(1),shot:2}:{shot:1};
      sim.send({...keys,left:face===-1,right:face===1});
      const snap=sim.read();
      assert.equal(snap.shots.length,1);
      const shot=snap.shots[0];
      assert.equal(shot.owner,"me");
      assert.equal(Math.sign(shot.v),face);
      assert.equal(shot.y,before.y-15);
      assert.equal(shot.x-shot.v*STEP,before.x+face*16);
      assert.deepEqual(snap.craters,[]);
      assert.deepEqual(snap.damagedGlyphs,[]);
      sim.send(keys);
      assert.equal(sim.read().shots.length,1);
    }
  }
});

test("clicking the page while J is held preserves the normal horizontal firing cadence",()=>{
  const control=setup(page()),legacy=setup(page());
  control.send({shot:1,fire:true});
  legacy.send({shot:1,fire:true});
  for(let i=0;i<15;i++){
    control.send({shot:1,fire:true});
    legacy.send({...click(2),fire:true});
    assert.deepEqual(legacy.read().shots,control.read().shots);
    assert.deepEqual(legacy.read().damagedGlyphs,[]);
    assert.deepEqual(legacy.read().craters,[]);
  }
  assert.equal(legacy.read().shots.length,2);
});

test("ignoring a pointer edge leaves the very next horizontal shot available for local preview and confirmation",()=>{
  const sim=setup(page()),draw=createPresentation();
  draw.accept(sim.read(),100);
  draw.sample(101,null,{shot:0,fire:false});
  const pointer={...click(1),clientAt:120};
  assert.deepEqual(draw.sample(120,null,pointer).shots,[]);
  sim.send(pointer);
  draw.accept(sim.read(),145);
  const tapped={...pointer,clientAt:146,shot:2};
  const preview=draw.sample(146,null,tapped);
  assert.equal(preview.shots.length,1);
  assert.equal(preview.shots[0].y,sim.read().players[0].y-15);
  assert.deepEqual(preview.craters,[]);
  sim.send(tapped);
  draw.accept(sim.read(),165);
  const confirmed=draw.sample(170,null,tapped);
  assert.equal(confirmed.shots.length,1);
  assert.equal(confirmed.shots[0].owner,"me");
  assert.deepEqual(confirmed.damagedGlyphs,[]);
});
