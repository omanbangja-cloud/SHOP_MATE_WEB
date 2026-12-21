const fs=require('fs'),vm=require('vm'),assert=require('assert'),{stripTypeScriptTypes}=require('node:module');
const source=stripTypeScriptTypes(fs.readFileSync(__dirname+'/shop-mate-search.ts','utf8'));
let handler,seen=[],claim='RUN',ctxRole='MEMBER',ctxSid='SMU123',failed=false,authOK=true,reportMismatch=false,reportFull=false,targetHasLink=false,reportEmpty=false;
const env={SUPABASE_URL:'https://mock.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only-mock',SUPABASE_ANON_KEY:'public-mock',COUPANG_ACCESS_KEY:'access-mock',COUPANG_SECRET_KEY:'secret-mock',NAVER_API_HUB_CLIENT_ID:'naver-id',SHOP_MATE_CRON_TOKEN:'a'.repeat(64),NAVER_API_HUB_CLIENT_SECRET:'naver-secret'};
const ctx={Deno:{env:{get:n=>env[n]},serve:f=>handler=f},Response,Request,Headers,URL,URLSearchParams,AbortSignal,TextEncoder,crypto,console,fetch:async(url,o)=>{
 seen.push({url,params:o?.body?JSON.parse(o.body):{},headers:o?.headers});
 const resp=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json'}});
 if(url.includes('/auth/v1/user'))return resp(authOK?{id:'u'}:{},authOK?200:401);
 if(url.endsWith('/sm_api'))return JSON.parse(o.body).p_payload.clientVersion==='2.4.0'?resp({userId:'U1',subId:ctxSid,role:ctxRole}):resp({message:'SM_UPDATE_REQUIRED'},400);
 if(url.endsWith('/sm_search_claim'))return resp(claim==='RUN'?{state:'RUN',runId:'r1'}:claim==='CACHED'?{state:'CACHED',items:[],fetchedAt:'now'}:{state:claim});
 if(url.endsWith('/sm_search_finish'))return resp({ok:true,fetchedAt:'now'});
 if(url.endsWith('/sm_link_target')){const id=JSON.parse(o.body).user_arg;return resp({userId:id,subId:id==='U2'?'SMU222':ctxSid,hasLink:targetHasLink});}
 if(url.endsWith('/sm_admin_report_target')){const id=JSON.parse(o.body).user_arg;return resp(id==='NONE'?null:{userId:id,subId:'SMU222'});}
 if(url.endsWith('/sm_v240_report_save')||url.endsWith('/sm_v240_watch_save'))return resp({ok:true});
 if(url.endsWith('/sm_v240_watch_target')){const p=JSON.parse(o.body);return resp(p.w==='00000000-0000-0000-0000-000000000001'?{userId:p.u,watchId:p.w,subId:ctxSid,model:'ABC1234',enabled:true}:null);}
 if(url.endsWith('/sm_v240_cron_plan'))return resp({adminId:'U1',reportDue:true,watches:[{userId:'U1',watchId:'00000000-0000-0000-0000-000000000001'}]});
 if(url.endsWith('/sm_save_generated_link'))return resp({ok:true});
 if(url.includes('/deeplink'))return resp({rCode:'0',data:[{originalUrl:'https://www.coupang.com/',shortenUrl:'https://link.coupang.com/a/mock'}]});
 if(url.includes('/reports/commission')){const u=new URL(url),date=u.searchParams.get('startDate'),subId=reportMismatch?'OTHER':u.searchParams.get('subId');const row={date,trackingCode:'mock',subId,gmv:12000,order:2,cancel:1,commission:320,click:5};return resp({rCode:'0',data:reportEmpty?[]:reportFull?Array(1000).fill(row):!u.searchParams.has('subId')?[{...row,subId:'SMU123'},{...row,subId:'UNMAPPED'},{...row,subId:null}]:[row]});}
 if(url.includes('/reports/orders')||url.includes('/reports/cancels')){const u=new URL(url);return resp({rCode:'0',data:[{date:u.searchParams.get('startDate'),subId:u.searchParams.get('subId'),productName:'테스트 상품',productId:1,quantity:2,gmv:12000,commission:300}]});}
 if(url.includes('api-gateway.coupang.com'))return failed?resp({},429):resp({rCode:'0',data:{productData:[{productId:1,productName:'ABC1234 청소기',productPrice:12900,productUrl:'https://link.coupang.com/a/ok',productImage:'https://image.coupang.com/item.jpg',isFreeShipping:true},{productId:2,productName:'다른 상품',productPrice:1000,productUrl:'https://link.coupang.com/a/other'},{productId:3,productName:'ABC1234 가짜 URL',productPrice:1000,productUrl:'https://coupang.com.attacker.test/product'}]}});
 if(url.includes('naverapihub'))return resp({items:[{title:'ABC1234 중고',link:'https://web.joongna.com/product/1234'},{title:'ABC1234 기사',link:'https://www.daangn.com/blog/article'}]});
 if(url.includes('openfoodfacts'))return resp({status:1,product:{code:'8801234567893',product_name:'식품',brands:'테스트'}});
 throw Error(url);
}};
vm.createContext(ctx);vm.runInContext(source,ctx);
async function call(body,token='user-token'){return handler(new Request('https://mock.supabase.co/functions/v1/shop-mate-search',{method:'POST',headers:{Authorization:'Bearer '+token,Origin:'https://omanbangja-cloud.github.io'},body:JSON.stringify({profileId:'U1',clientVersion:'2.4.0',...body})}));}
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
 const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),day=new Date(Date.now()+9*3600000-86400000).toISOString().slice(0,10);
 ctxRole='MEMBER';r=await call({action:'adminGenerateLink',targetUserId:'U2'});assert.equal(r.status,403);
 r=await call({action:'generateLink',subId:'forged'});assert.equal((await r.json()).result.state,'OK');
 assert(seen.some(x=>x.url.endsWith('/deeplink')&&x.params.subId===ctxSid));assert(seen.some(x=>x.url.endsWith('/sm_save_generated_link')&&x.params.sid_arg===ctxSid));
 targetHasLink=true;r=await call({action:'generateLink'});assert.equal((await r.json()).result.state,'EXISTS');targetHasLink=false;
 ctxRole='ADMIN';r=await call({action:'adminGenerateLink',targetUserId:'U2',subId:'forged'});assert.equal((await r.json()).result.state,'OK');assert(seen.some(x=>x.url.endsWith('/deeplink')&&x.params.subId==='SMU222'));
 r=await call({action:'report',startDate:day,endDate:day,subId:'forged'});j=await r.json();assert.equal(j.result.items[0].gmv,12000);assert.equal(j.result.items[0].cancel,1);
 r=await call({action:'report',startDate:day,endDate:today});assert.equal(r.status,400);
 reportMismatch=true;r=await call({action:'report',startDate:day,endDate:day});assert.equal((await r.json()).result.code,'COUPANG_REPORT_SCOPE');reportMismatch=false;
 reportFull=true;r=await call({action:'report',startDate:day,endDate:day});assert.equal((await r.json()).result.code,'COUPANG_REPORT_PAGE_LIMIT');reportFull=false;
 r=await call({action:'connectionTest'});j=await r.json();assert.equal(j.results.length,3);assert(j.results.every(x=>x.state==='OK'));assert(j.results.every(x=>!('items' in x)));
 ctxRole='MEMBER';r=await call({action:'adminReport',targetUserId:'U2',startDate:day,endDate:day});assert.equal(r.status,403);
 ctxRole='ADMIN';r=await call({action:'adminReport',targetUserId:'U2',startDate:day,endDate:day,subId:'forged'});j=await r.json();assert.equal(j.targetUserId,'U2');assert.equal(j.result.items[0].gmv,12000);assert(seen.some(x=>x.url.includes('/reports/commission')&&x.url.includes('subId=SMU222')));
 r=await call({action:'adminReport',targetUserId:'NONE',startDate:day,endDate:day});assert.equal((await r.json()).result.state,'NO_SUBID');
 reportEmpty=true;r=await call({action:'adminReport',targetUserId:'U2',startDate:day,endDate:day});j=await r.json();assert.equal(j.result.state,'OK');assert.equal(j.result.items.length,0);reportEmpty=false;
 reportMismatch=true;r=await call({action:'adminReport',targetUserId:'U2',startDate:day,endDate:day});assert.equal((await r.json()).result.code,'COUPANG_REPORT_SCOPE');reportMismatch=false;
 console.log('PASS: admin-only cross-profile reports, server-resolved SID, no-ID and empty results, scope mismatch');
 ctxRole='MEMBER';r=await call({action:'accountSync',startDate:day,endDate:day});assert.equal(r.status,403);
 r=await call({action:'reportDetails',account:true,kind:'orders',startDate:day,endDate:day});assert.equal(r.status,403);
 r=await call({action:'reportDetails',kind:'orders',startDate:day,endDate:day});assert.equal((await r.json()).result.items[0].quantity,2);
 ctxRole='ADMIN';r=await call({action:'accountSync',startDate:day,endDate:day});assert.equal((await r.json()).result.itemCount,3);
 const stored=seen.find(x=>x.url.endsWith('/sm_v240_report_save'));assert.deepEqual(stored.params.rows_arg.map(x=>x.sub_id).sort(),['','SMU123','UNMAPPED']);
 const wid='00000000-0000-0000-0000-000000000001';r=await call({action:'watchCheck',watchId:wid});assert.equal((await r.json()).result.hasKnownTotal,true);
 assert(seen.some(x=>x.url.endsWith('/sm_v240_watch_save')&&x.params.item_arg.shipping===0));
 const cron=(token)=>handler(new Request('https://mock.supabase.co',{method:'POST',headers:{'x-sm-cron-token':token},body:JSON.stringify({action:'scheduledSync'})}));
 r=await cron('bad');assert.equal(r.status,403);r=await cron('a'.repeat(64));assert.equal(r.status,200);assert.equal((await r.json()).watchSuccess,1);
 console.log('PASS: account and unmapped reports, detail scope, watch, authenticated schedule');
 failed=true;r=await call({action:'search',query:'ABC1234'});assert.equal((await r.json()).results[0].state,'ERROR');
 r=await call({action:'search',query:'ABC1234',clientVersion:'2.1.0'});assert.equal(r.status,409);assert.equal((await r.json()).error,'SM_UPDATE_REQUIRED');
 console.log('PASS: verified identity, server-bound Sub ID, filtering, cache/limit, barcode, admin status, errors (mock network)');
})().catch(e=>{console.error(e);process.exit(1)});
