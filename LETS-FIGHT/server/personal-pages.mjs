// These providers own the tenant DNS names. The document reader separately
// checks protocol, port, query parameters, redirects, response type and size.
const personalHost=/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.(neocities\.org|wordpress\.com)$/;
const serviceHosts=new Set(["www","api","admin","account","accounts","auth","login","dashboard","support","developer","developers","static","assets","cdn","files","widgets","s0","s1","s2"]);
const publicWordpressPath=/^\/(?:[\p{L}\p{M}\p{N}_~-]+\/)*[\p{L}\p{M}\p{N}_~-]*\/?$/u;
const wordpressService=/^\/(?:wp-|xmlrpc(?:\.|\/|$)|login(?:\/|$)|logout(?:\/|$)|oauth(?:\/|$)|embed(?:\/|$)|feed(?:\/|$))/i;

export function personalPageAllowed(host,path,type){
  const match=personalHost.exec(host);
  if(!match||serviceHosts.has(match[1])||!path.startsWith("/")||path.split("/").some(part=>part.startsWith(".")))return false;
  if(type==="css"){
    if(!/\.css$/i.test(path))return false;
    return match[2]==="neocities.org" || /^\/(?:wp-content\/(?:themes|plugins)\/|wp-includes\/css\/)/.test(path);
  }
  if(type!=="html")return false;
  if(match[2]==="neocities.org"){
    const name=path.slice(path.lastIndexOf("/")+1);
    return !name.includes(".") || /\.html?$/i.test(name);
  }
  return !wordpressService.test(path)&&publicWordpressPath.test(path);
}
