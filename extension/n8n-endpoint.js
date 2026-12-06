function isAllowedN8nEndpoint(value){
  try{
    const u=new URL(value);
    return u.protocol==='http:'&&u.hostname.toLowerCase()==='localhost'&&u.port==='5678'&&!u.username&&!u.password&&!u.search&&!u.hash;
  }catch{return false;}
}
if(typeof module!=='undefined'&&module.exports)module.exports={isAllowedN8nEndpoint};else globalThis.OutreachN8nEndpoint={isAllowedN8nEndpoint};
