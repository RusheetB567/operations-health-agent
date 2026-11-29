'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../web_console/app.js'),'utf8');
const apiCode=source.slice(source.indexOf('class ApiError'),source.indexOf('const badge ='));
const refreshCode=source.slice(source.indexOf('function validateOverview('),source.indexOf('function navigate()'));
function requestRuntime(fetch){
 const context={fetch,AbortController,document:{querySelector:()=>({content:'session-token'})},setTimeout(callback,ms){context.expire=callback;context.deadline=ms;return 1;},clearTimeout(){context.cleared=true;}};
 vm.createContext(context);vm.runInContext(apiCode,context);return context;
}
const response=(value,status=200)=>({status,ok:status<400,json:async()=>value});
test('requests carry session and conditional service version',async()=>{
 let sent;const c=requestRuntime(async(path,options)=>{sent=options;return response({saved:true});});
 await c.api('/api/services/test','PATCH',{name:'new'},{version:3});
 assert.equal(sent.headers['If-Match'],'"3"');assert.equal(sent.headers['X-Console-Token'],'session-token');
 assert.equal(JSON.parse(sent.body).name,'new');assert.ok(sent.signal);assert.equal(c.cleared,true);
});
test('malformed JSON and unexpected response shapes are actionable',async()=>{
 for(const result of [null,[],17,'text']){const c=requestRuntime(async()=>response(result));await assert.rejects(c.api('/api/overview'),/unexpected response/);assert.equal(c.cleared,true);}
 const c=requestRuntime(async()=>({status:502,ok:false,json:async()=>{throw Error('html');}}));
 await assert.rejects(c.api('/api/overview'),/unreadable response/);
});
test('conditional write errors preserve HTTP status and server reference',async()=>{
 const c=requestRuntime(async()=>response({error:'Service changed',request_id:'abcdef123456'},412));
 await assert.rejects(c.api('/api/services/test','PATCH',{}),error=>error.status===412&&error.requestId==='abcdef123456'&&/Service changed/.test(error.message));
});
test('mutation connection failures are never retried and warn of uncertain completion',async()=>{
 let calls=0;const c=requestRuntime(async()=>{calls++;throw Error('offline');});
 await assert.rejects(c.api('/api/checks','POST',{}),/may have completed/);
 assert.equal(calls,1);assert.equal(c.cleared,true);
});
test('deadline aborts stalled requests and cleans up its timer',async()=>{
 const c=requestRuntime((path,options)=>new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Error('aborted')))));
 const pending=c.api('/api/checks','POST',{});assert.equal(c.deadline,30000);c.expire();
 await assert.rejects(pending,/timed out.*may have completed/);assert.equal(c.cleared,true);
});
const snapshot=id=>({id,services:[],runs:[],incidents:[],maintenance_windows:[],summary:{},host:{},lab:{},schedule:{}});
function deferred(){let resolve;return {promise:new Promise(done=>resolve=done),resolve(value){resolve(value);}};}
function refreshRuntime(api){
 const elements=new Map();const context={api,refreshFlight:null,model:{id:'old'},render(){context.rendered=context.model;},toast(){},$:id=>{if(!elements.has(id))elements.set(id,{hidden:true,classList:{add(){},remove(){}}});return elements.get(id);}};
 vm.createContext(context);vm.runInContext(refreshCode,context);return context;
}
test('concurrent refresh callers await one shared request',async()=>{
 const task=deferred();let calls=0;const c=refreshRuntime(()=>{calls++;return task.promise;});
 const first=c.refresh(),second=c.refresh();let completed=false;second.then(()=>completed=true);
 await Promise.resolve();assert.equal(completed,false);assert.equal(calls,1);
 task.resolve(snapshot('new'));await Promise.all([first,second]);assert.equal(c.model.id,'new');assert.equal(c.refreshFlight,null);
});
test('forced refresh waits for the older request then fetches new state',async()=>{
 const older=deferred(),fresh=deferred();let calls=0;const c=refreshRuntime(()=>++calls===1?older.promise:fresh.promise);
 const first=c.refresh(),forced=c.refresh(true);older.resolve(snapshot('before-write'));await first;
 await Promise.resolve();assert.equal(calls,2);fresh.resolve(snapshot('after-write'));await forced;assert.equal(c.model.id,'after-write');
});
test('failed refresh retains previous state and permits recovery',async()=>{
 let fail=true;const c=refreshRuntime(async()=>{if(fail)throw Error('offline');return snapshot('recovered');});
 assert.equal(await c.refresh(),false);assert.equal(c.model.id,'old');assert.equal(c.refreshFlight,null);
 fail=false;assert.equal(await c.refresh(),true);assert.equal(c.model.id,'recovered');
});

test('invalid snapshots preserve the last working model',async()=>{
 const c=refreshRuntime(async()=>({services:[],summary:{}}));
 assert.equal(await c.refresh(),false);assert.equal(c.model.id,'old');assert.equal(c.refreshFlight,null);
});
test('service snapshots must include conditional write versions',async()=>{
 const value=snapshot('invalid');value.services=[{id:'id',name:'api',group:'app',target:'http://localhost',type:'http',enabled:true}];
 const c=refreshRuntime(async()=>value);assert.equal(await c.refresh(),false);assert.equal(c.model.id,'old');
});
