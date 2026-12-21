const fs=require('fs'),vm=require('vm'),assert=require('assert'),{stripTypeScriptTypes}=require('node:module');
const source=stripTypeScriptTypes(fs.readFileSync(__dirname+'/shop-mate-search.ts','utf8'));
let handler,seen=[],claim='RUN',ctxRole='MEMBER',ctxSid='SMU123',failed=false,authOK=true;
const env={SUPABASE_URL:'https://mock.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only-mock',SUPABASE_ANON_KEY:'public-mock',COUPANG_ACCESS_KEY:'access-mock',COUPANG_SECRET_KEY:'secret-mock',NAVER_API_HUB_CLIENT_ID:'naver-id',NAVER_API_HUB_CLIENT_SECRET:'naver-secret'};
const ctx={Deno:{env:{get:n=>env[n]},serve:f=>handler=f},Response,Request,Headers,URL,URLSearchParams,AbortSignal,TextEncoder,crypto,console,fetch:async(url,o)=>{
 seen.push({url,params:o?.body?JSON.parse(o.body):{},headers:o?.headers});
 const resp=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json'}});
 if(url.includes('/auth/v1/user'))return resp(authOK?{id:'u'}:{},authOK?200:401);
 if(url.endsWith('/sm_api'))return JSON.parse(o.body).p_payload.clientVersion==='2.1.1'?resp({userId:'U1',subId:ctxSid,role:ctxRole}):resp({message:'SM_UPDATE_REQUIRED'},400);
 if(url.endsWith('/sm_search_claim'))return resp(claim==='RUN'?{state:'RUN',runId:'r1'}:claim==='CACHED'?{state:'CACHED',items:[],fetchedAt:'now'}:{state:claim});
 if(url.endsWith('/sm_search_finish'))return resp({ok:true,fetchedAt:'now'});
 if(url.includes('api-gateway.coupang.com'))return failed?resp({},429):resp({rCode:'0',data:{productData:[{productId:1,productName:'ABC1234 청소기',productPrice:12900,productUrl:'https://link.coupang.com/a/ok',productImage:'https://image.coupang.com/item.jpg',isFreeShipping:true},{productId:2,productName:'다른 상품',productPrice:1000,productUrl:'https://link.coupang.com/a/other'},{productId:3,productName:'ABC1234 가짜 URL',productPrice:1000,productUrl:'https://coupang.com.attacker.test/product'}]}});
 if(url.includes('naverapihub'))return resp({items:[{title:'ABC1234 중고',link:'https://web.joongna.com/product/1234'},{title:'ABC1234 기사',link:'https://www.daangn.com/blog/article'}]});
 if(url.includes('openfoodfacts'))return resp({status:1,product:{code:'8801234567893',product_name:'식품',brands:'테스트'}});
 throw Error(url);
}};
vm.createContext(ctx);vm.runInContext(source,ctx);
async function call(body,token='user-token'){return handler(new Request('https://mock.supabase.co/functions/v1/shop-mate-search',{method:'POST',headers:{Authorization:'Bearer '+token,Origin:'https://omanbangja-cloud.github.io'},body:JSON.stringify({profileId:'U1',clientVersion:'2.1.1',...body})}));}
(async()=>{
 let r=await call({action:'search',query:'ABC1234',model:'ABC1234',subId:'forged'}),j=await r.json();assert.equal(r.status,200);assert.equal(j.results[0].items.length,1);assert.equal(j.results[1].items.length,1);assert.equal(j.results[1].items[0].price,null);assert(seen.some(x=>x.url.includes('subId=SMU123')));assert(!seen.some(x=>x.url.includes('forged')));
 const old=seen.filter(x=>x.url.includes('api-gateway')).length;claim='CACHED';await call({action:'search',query:'ABC1234'});assert.equal(seen.filter(x=>x.url.includes('api-gateway')).length,old);
 claim='LIMIT';r=await call({action:'search',query:'ABC1234'});assert.equal((await r.json()).results[0].state,'LIMIT');
 claim='RUN';r=await call({action:'barcode',barcode:'8801234567893'});assert((await r.json()).results[0].items[0].name.includes('식품'));
 r=await call({action:'barcode',barcode:'8801234567894'});assert.equal(r.status,400);
 r=await call({action:'status'});assert.equal(r.status,403);ctxRole='ADMIN';r=await call({action:'status'});assert.equal((await r.json()).coupangConfigured,true);
 authOK=false;r=await call({action:'search',query:'ABC1234'});assert.equal(r.status,401);authOK=true;
 r=await call({action:'search',query:'8801234567893'});assert.equal(r.status,400);
 ctxSid='';r=await call({action:'search',query:'ABC1234'});assert.equal(r.status,403);ctxSid='SMU123';
 failed=true;r=await call({action:'search',query:'ABC1234'});assert.equal((await r.json()).results[0].state,'ERROR');
 r=await call({action:'search',query:'ABC1234',clientVersion:'2.1.0'});assert.equal(r.status,409);assert.equal((await r.json()).error,'SM_UPDATE_REQUIRED');
 console.log('PASS: verified identity, server-bound Sub ID, filtering, cache/limit, barcode, admin status, errors (mock network)');
})().catch(e=>{console.error(e);process.exit(1)});
