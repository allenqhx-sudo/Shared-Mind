import {glyphAtId} from "./page-glyphs.mjs";
import {sceneFontStack} from "../src/page-fonts.mjs";

export function drawDislodgedGlyph(context,scene,burst,age){
  const glyph=glyphAtId(scene,burst.glyph);
  if(!glyph)return;
  const {node,text,x,y,w,h}=glyph;
  const direction=burst.id%2?1:-1;
  const time=Math.max(0,Math.min(.28,age));
  context.save();
  context.translate(x+w/2+direction*95*time,y+h/2-185*time+410*time*time);
  context.rotate(direction*time*4);
  context.globalAlpha=Math.min(1,(.28-time)*11);
  context.fillStyle=node.color;
  context.font=(node.italic?"italic ":"")+node.weight+" "+node.size*scene.scale+"px "+sceneFontStack(scene,node);
  context.textBaseline="middle";
  context.textAlign="center";
  context.fillText(text,0,0);
  context.restore();
}
