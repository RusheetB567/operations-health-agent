'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../web_console/app.js'),'utf8');
const start=source.indexOf('function readFrontendPrefs(){');
const end=source.indexOf('function toggleWatch(',start);
assert.ok(start>=0&&end>start,'Preference boundary must be present');
const preferenceCode=source.slice(start,end);
function runtime(value,failRead=false,failWrite=false){
 const warning={hidden:true,textContent:''};
 const context={frontendPrefs:{version:1,watchlist:['original'],views:[]},$:()=>warning,
  localStorage:{getItem(){if(failRead)throw Error('blocked');return value;},setItem(key,body){if(failWrite)throw Error('quota');context.saved={key,body};}}};
 vm.createContext(context);vm.runInContext(preferenceCode,context);
 return {context,warning,read:()=>JSON.parse(JSON.stringify(context.readFrontendPrefs()))};
}
const id='a'.repeat(32);
const view={id:'a'.repeat(8)+'-aaaa-aaaa-aaaa-'+ 'a'.repeat(12),name:'Workers',search:'',group:'application',status:'warning',sort:'name',watchOnly:true};
test('missing or inaccessible storage uses empty preferences',()=>{
 for(const r of [runtime(null),runtime(null,true)])assert.deepEqual(r.read(),{version:1,watchlist:[],views:[]});
});
test('malformed, oversized and unsupported stored values are ignored',()=>{
 for(const value of ['{','null','[]','true','x'.repeat(30001),JSON.stringify({version:2,watchlist:[id]})])assert.deepEqual(runtime(value).read(),{version:1,watchlist:[],views:[]});
});
test('watchlist accepts service IDs only and removes duplicates',()=>{
 const result=runtime(JSON.stringify({version:1,watchlist:[id,id,null,17,{},'<script>'],views:[]})).read();
 assert.deepEqual(result.watchlist,[id]);
});
test('saved views require valid bounded fields',()=>{
 const invalid=[{...view,name:''},{...view,name:'x'.repeat(41)},{...view,search:{}},{...view,group:'x'.repeat(65)},{...view,watchOnly:'true'},{...view,sort:'execute'},{...view,status:'unexpected'},{...view,id:'<img>'}];
 const result=runtime(JSON.stringify({version:1,watchlist:[],views:[...invalid,view]})).read();
 assert.deepEqual(result.views,[view]);
});
test('browser preferences remain bounded',()=>{
 const watchlist=Array.from({length:70},(_,i)=>i.toString(16).padStart(32,'0'));
 const result=runtime(JSON.stringify({version:1,watchlist,views:Array(12).fill(view)})).read();
 assert.equal(result.watchlist.length,50);assert.equal(result.views.length,8);
});
test('quota failures preserve the current preferences and surface an error',()=>{
 const r=runtime(null,false,true),original=r.context.frontendPrefs;
 assert.equal(r.context.persistFrontendPrefs({version:1,watchlist:[id],views:[]}),false);
 assert.equal(r.context.frontendPrefs,original);assert.equal(r.warning.hidden,false);assert.match(r.warning.textContent,/unavailable/);
});
test('successful persistence writes the versioned document and clears warnings',()=>{
 const r=runtime(null),next={version:1,watchlist:[id],views:[view]};
 assert.equal(r.context.persistFrontendPrefs(next),true);
 assert.equal(r.context.frontendPrefs,next);assert.equal(r.context.saved.key,'signaldesk-workspace-v1');
 assert.deepEqual(JSON.parse(r.context.saved.body),next);assert.equal(r.warning.hidden,true);
});
