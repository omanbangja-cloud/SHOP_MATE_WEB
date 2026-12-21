// Deploy as Supabase Edge Function "shop-mate-search".
// Secrets: COUPANG_ACCESS_KEY, COUPANG_SECRET_KEY; optionally NAVER_API_HUB_CLIENT_ID / SECRET.
// This handler verifies the bearer token AND active one-to-one profile by RPC.
// Never deploy these credentials in GitHub Pages.
const ORIGIN = "https://omanbangja-cloud.github.io";
const base = Deno.env.get("SUPABASE_URL") || "";
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const publicKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const access = Deno.env.get("COUPANG_ACCESS_KEY") || "";
const secret = Deno.env.get("COUPANG_SECRET_KEY") || "";
const naverId = Deno.env.get("NAVER_API_HUB_CLIENT_ID") || "";
const naverSecret = Deno.env.get("NAVER_API_HUB_CLIENT_SECRET") || "";
const cors = {"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const json=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers:{...cors,"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
const str=(x:unknown,n=200)=>typeof x==="string"?x.trim().slice(0,n):"";
const hex=(a:ArrayBuffer)=>Array.from(new Uint8Array(a),b=>b.toString(16).padStart(2,"0")).join("");
const hash=async(s:string)=>hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
async function call(path:string,params:unknown,token:string,key:string) {
  const r=await fetch(base+"/rest/v1/rpc/"+path,{method:"POST",headers:{apikey:key,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(params),signal:AbortSignal.timeout(10000)});
  if(!r.ok){try{const d=await r.json();if(d.message==="SM_UPDATE_REQUIRED"||d.message==="SM_RELEASE_UNAVAILABLE")throw Error(d.message);}catch(e){if(e instanceof Error&&e.message.startsWith("SM_"))throw e;}throw Error("DB_"+r.status);}
  return await r.json();
}
const srv=(path:string,p:unknown)=>call(path,p,service,service);
function allowedURL(v:unknown,host?:string):string {
  try{const u=new URL(String(v));if(u.protocol!=="https:"||u.username||u.password||u.port)return "";if(host&&!(u.hostname===host||u.hostname.endsWith("."+host)))return "";return u.href.slice(0,1800)}catch{return ""}
}
function textOnly(v:unknown,n=200){return str(v,1000).replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'").slice(0,n)}
function validGTIN(v:string){if(!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(v))return false;return [...v].reverse().reduce((s,c,i)=>s+(Number(c)*(i%2?3:1)),0)%10===0}
function norm(v:string){return v.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"")}
function modelMatch(title:string,model:string){return !model||norm(title).includes(norm(model))}
type Item={id:string,title:string,price:number|null,shipping:number|null,url:string,image:string,market:string,provider:string,source:string,modelMatch?:boolean};
async function coupang(query:string,sid:string,model:string):Promise<Item[]>{
  const path="/v2/providers/affiliate_open_api/apis/openapi/products/search";
  const queryString=new URLSearchParams({keyword:query,limit:"10",subId:sid}).toString();
  const date=new Date().toISOString().slice(2,19).replace(/[-:]/g,"")+"Z";
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  // Signed date + HTTP method + exact URL path + exact query string, without '?'.
  const sig=hex(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(date+"GET"+path+queryString)));
  const auth="CEA algorithm=HmacSHA256, access-key="+access+", signed-date="+date+", signature="+sig;
  const res=await fetch("https://api-gateway.coupang.com"+path+"?"+queryString,{headers:{Authorization:auth},signal:AbortSignal.timeout(10000),redirect:"error"});
  if(!res.ok)throw Error("COUPANG_HTTP_"+res.status);
  const data=await res.json();
  if(String(data.rCode)!=="0"||!Array.isArray(data.data?.productData))throw Error("COUPANG_RESPONSE");
  return data.data.productData.slice(0,10).flatMap((x:Record<string,unknown>)=>{
    const url=allowedURL(x.productUrl,"coupang.com"),title=textOnly(x.productName,300);
    // Product API price excludes unknown shipping; never infer total or fake free shipping.
    const price=typeof x.productPrice==="number"&&Number.isFinite(x.productPrice)&&x.productPrice>=0?x.productPrice:null;
    if(!url||!title||!modelMatch(title,model))return [];
    return [{id:str(String(x.productId),80),title,price,shipping:x.isFreeShipping===true?0:null,url,image:allowedURL(x.productImage),market:"NEW",provider:"쿠팡",source:"COUPANG_API",modelMatch:!!model}];
  });
}
const sites=[{host:"daangn.com",market:"CARROT",label:"당근"},{host:"joongna.com",market:"USED",label:"중고나라"},{host:"bunjang.co.kr",market:"USED",label:"번개장터"}];
async function naver(query:string,model:string):Promise<Item[]>{
  const params=new URLSearchParams({query:query+" 중고",display:"30",start:"1",format:"json"});
  const r=await fetch("https://naverapihub.apigw.ntruss.com/search/v1/webkr?"+params,{headers:{"X-NCP-APIGW-API-KEY-ID":naverId,"X-NCP-APIGW-API-KEY":naverSecret},signal:AbortSignal.timeout(10000),redirect:"error"});
  if(!r.ok)throw Error("NAVER_HTTP_"+r.status);
  const data=await r.json();if(!Array.isArray(data.items))throw Error("NAVER_RESPONSE");
  return data.items.flatMap((x:Record<string,unknown>)=>{
    const url=allowedURL(x.link),title=textOnly(x.title,300);
    if(!url||!title||!modelMatch(title,model))return [];
    const u=new URL(url),s=sites.find(s=>u.hostname===s.host||u.hostname.endsWith("."+s.host));
    if(!s)return [];
    // Only known public listing URL shapes; don't pretend indexed data is live inventory.
    const listing=s.host==="daangn.com"?/\/articles\/\d+|\/kr\/buy-sell\/.+/.test(u.pathname):
      s.host==="joongna.com"?/\/product\/\d+|\/products\/\d+/.test(u.pathname):
      /\/products\/\d+/.test(u.pathname);
    if(!listing)return [];
    return [{id:url,title,price:null,shipping:null,url,image:"",market:s.market,provider:s.label,source:"INDEXED_WEB",modelMatch:!!model}];
  }).slice(0,20);
}
async function barcode(code:string){
  const res=await fetch("https://world.openfoodfacts.org/api/v2/product/"+encodeURIComponent(code)+".json?fields=code,product_name,product_name_ko,brands,quantity",{headers:{"User-Agent":"SHOP-MATE/2.1 (https://omanbangja-cloud.github.io/SHOP_MATE_WEB/)"},signal:AbortSignal.timeout(10000),redirect:"error"});
  if(res.status===404)return [];
  if(!res.ok)throw Error("OFF_HTTP_"+res.status);
  const d=await res.json(),p=d.product;
  if(d.status!==1||!p||String(p.code||d.code)!==code)return [];
  const name=[str(p.brands,80),str(p.product_name_ko||p.product_name,150),str(p.quantity,40)].filter(Boolean).join(" ").trim();
  return name?[{name,source:"Open Food Facts",url:"https://world.openfoodfacts.org/product/"+code}]:[];
}
async function cached(provider:string,key:string,uid:string,task:()=>Promise<unknown[]>){
  let runId="";
  try{
    const claim=await srv("sm_search_claim",{provider_arg:provider,key_arg:await hash(key),user_arg:uid});
    if(claim.state==="CACHED")return {provider,state:"CACHED",items:claim.items,fetchedAt:claim.fetchedAt};
    if(claim.state!=="RUN")return {provider,state:claim.state,items:[]};
    runId=claim.runId;
    const items=await task();
    const done=await srv("sm_search_finish",{run_arg:runId,items_arg:items,error_arg:null});
    return {provider,state:"OK",items,fetchedAt:done.fetchedAt};
  }catch(e){
    const code=e instanceof Error&&/^(DB_|COUPANG_|NAVER_|OFF_)[A-Z0-9_]+$/.test(e.message)?e.message:"REQUEST_FAILED";
    if(runId)try{await srv("sm_search_finish",{run_arg:runId,items_arg:[],error_arg:code})}catch{ /* keep error response sanitized */ }
    return {provider,state:"ERROR",code,items:[]};
  }
}
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(req.method!=="POST")return json({error:"METHOD"},405);
  if(req.headers.get("origin")&&req.headers.get("origin")!==ORIGIN)return json({error:"ORIGIN"},403);
  if(!base||!service||!publicKey)return json({error:"SERVER_CONFIG"},503);
  const token=req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if(!token)return json({error:"AUTH"},401);
  try{
    const auth=await fetch(base+"/auth/v1/user",{headers:{apikey:publicKey,Authorization:"Bearer "+token},signal:AbortSignal.timeout(8000)});
    if(!auth.ok)return json({error:"AUTH"},401);
    const raw=await req.text();if(raw.length>5000)return json({error:"INPUT"},400);
    const input=JSON.parse(raw);
    const uid=str(input.profileId,80);
    let ctx;
    try{ctx=await call("sm_api",{p_action:"integration.context",p_profile_id:uid,p_payload:{clientVersion:str(input.clientVersion,40)}},token,publicKey)}catch(e){if(e instanceof Error&&e.message==="SM_UPDATE_REQUIRED")return json({error:"SM_UPDATE_REQUIRED"},409);if(e instanceof Error&&e.message==="SM_RELEASE_UNAVAILABLE")return json({error:"SM_RELEASE_UNAVAILABLE"},503);return json({error:"MEMBERSHIP"},403)}
    if(!ctx?.subId||ctx.userId!==uid)return json({error:"MEMBERSHIP"},403);
    if(input.action==="status"){
      if(ctx.role!=="ADMIN")return json({error:"AUTH"},403);
      return json({coupangConfigured:!!(access&&secret),naverConfigured:!!(naverId&&naverSecret),barcodeAvailable:true,reportsEnabled:false});
    }
    if(input.action==="barcode"){
      const code=str(input.barcode,14);
      if(!validGTIN(code))return json({error:"INVALID_GTIN"},400);
      const result=await cached("OFF",code,uid,()=>barcode(code));
      return json({results:[result]});
    }
    if(input.action!=="search")return json({error:"INPUT"},400);
    const query=str(input.query,200),model=str(input.model,100);
    if(!query||query.length<2||/^\d{8,14}$/.test(query))return json({error:"IDENTIFY_PRODUCT_FIRST"},400);
    const results=await Promise.all([
      access&&secret?cached("COUPANG",ctx.subId+"\u0000"+query+"\u0000"+model,uid,()=>coupang(query,ctx.subId,model)):Promise.resolve({provider:"COUPANG",state:"NOT_CONFIGURED",items:[]}),
      naverId&&naverSecret?cached("NAVER_WEB",query+"\u0000"+model,uid,()=>naver(query,model)):Promise.resolve({provider:"NAVER_WEB",state:"NOT_CONFIGURED",items:[]})
    ]);
    return json({results});
  }catch{return json({error:"REQUEST_FAILED"},500)}
});
