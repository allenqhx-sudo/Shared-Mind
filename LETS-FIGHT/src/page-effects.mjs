// Only typed, bounded paint values are shared with a room.
const color=value=>typeof value==="string"&&/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(value);
const between=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const colorToken="(?:rgba?\\([^()]*\\)|hsla?\\([^()]*\\)|#[\\da-f]{3,8}|transparent|[a-z]+)";
const stopPattern=new RegExp("^("+colorToken+")(?:\\s+(-?[\\d.]+)%?)?(?:\\s+(-?[\\d.]+)%?)?$","i");
const dimension=/^-?[\d.]+px$/;
const directions={"to top":0,"to right":90,"to bottom":180,"to left":270};
function parts(text){
  // Computed colors may contain commas. Split only between layers or stops.
  return text.match(/(?:[^(),]|\([^()]*\))+/g)?.map(part=>part.trim())??[];
}

export function validGradient(g){
  return g&&Object.keys(g).length===2&&between(g.angle,0,360)&&Array.isArray(g.stops)&&
    g.stops.length>=2&&g.stops.length<=16&&g.stops.every((s,i)=>Array.isArray(s)&&s.length===2&&
      between(s[0],-200,300)&&color(s[1])&&(!i||s[0]>=g.stops[i-1][0]));
}

export function captureGradient(value,rgba){
  const match=/^linear-gradient\((.+)\)$/i.exec(value||"");
  if(!match||value.length>2048||/gradient\(/i.test(match[1]))return;
  const items=parts(match[1]);
  let angle=180;
  if(Object.hasOwn(directions,items[0]))angle=directions[items.shift()];
  else if(/^-?[\d.]+deg$/i.test(items[0]))angle=(parseFloat(items.shift())%360+360)%360;
  const stops=[];
  for(const item of items){
    const m=stopPattern.exec(item);
    if(!m||m[2]&&!item.includes("%")||m[3]&&!item.endsWith("%"))return;
    const c=rgba(m[1]);
    stops.push([m[2]===undefined?null:Number(m[2]),c]);
    if(m[3]!==undefined)stops.push([Number(m[3]),c]);
  }
  if(stops.length<2||stops.length>16)return;
  stops[0][0]??=0;
  stops.at(-1)[0]??=100;
  let prev=0;
  for(let i=1;i<stops.length;i++){
    if(stops[i][0]===null)continue;
    stops[i][0]=Math.max(stops[i][0],stops[prev][0]);
    for(let j=prev+1;j<i;j++)stops[j][0]=stops[prev][0]+(stops[i][0]-stops[prev][0])*(j-prev)/(i-prev);
    prev=i;
  }
  const result={angle,stops};
  return validGradient(result)?result:undefined;
}

export function validShadows(s){
  return Array.isArray(s)&&s.length>=1&&s.length<=4&&s.every(v=>Array.isArray(v)&&v.length===6&&
    between(v[0],-256,256)&&between(v[1],-256,256)&&between(v[2],0,256)&&between(v[3],-128,128)&&color(v[4])&&typeof v[5]==="boolean");
}
export function captureShadows(value,rgba){
  if(!value||value==="none"||value.length>2048)return;
  const shadows=[];
  for(const part of parts(value)){
    const tokens=part.match(/(?:rgba?|hsla?)\([^)]*\)|[^\s]+/gi)||[];
    const lengths=tokens.filter(n=>dimension.test(n)).map(parseFloat);
    const inks=tokens.filter(n=>n!=="inset"&&!dimension.test(n));
    if(lengths.length!==4||inks.length!==1)return;
    shadows.push([...lengths,rgba(inks[0]),tokens.includes("inset")]);
  }
  return validShadows(shadows)?shadows:undefined;
}
export function gradientCSS(g){
  if(validGradient(g))return "linear-gradient("+g.angle+"deg, "+g.stops.map(([pos,c])=>c+" "+pos+"%").join(", ")+")";
}
export function shadowsCSS(shadows){
  if(validShadows(shadows))return shadows.map(([x,y,b,s,c,inset])=>(inset?"inset ":"")+[x,y,b,s].map(v=>v+"px").join(" ")+" "+c).join(", ");
}
