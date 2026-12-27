/* A small in-memory stand-in for the parts of supabase-js the Studio uses.
   Used by the page tests (tests/studio-smoke.cjs) and by the sample-data preview. It never talks to a network.
   Every awaited query counts as one request; "bytes" is the size of the JSON the real API would send back. */
(function(root){
'use strict';
function createFakeBackend(opts={}){
  const tables=opts.tables||{};
  const maxRows=opts.maxRows??1000;
  const missingCols=opts.missingCols||{};       // {table:[column,...]} columns that "do not exist yet"
  const missingTables=new Set(opts.missingTables||[]);
  const checks=opts.checks||{};                 // {'table.column':[allowed values]} like a CHECK constraint
  const rpcs=opts.rpcs||{};
  const latency=opts.latency||0;
  const log=[];
  const failNext=opts.failNext||{};             // {table: n} make the next n requests to table fail
  let session=opts.session===undefined?{user:{id:'sample-user',email:'admin@example.org'}}:opts.session;
  const listeners=[];
  const wait=()=>latency?new Promise(r=>setTimeout(r,latency)):Promise.resolve();
  const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
  const bytes=v=>v===undefined?0:JSON.stringify(v).length;

  class Query{
    constructor(table){this.table=table;this.op='select';this.filters=[];this.sorts=[];this.cols='*';this.from=null;this.to=null;this.limitN=null;this.ret=null;this.single=null;this.countOpt=null;this.head=false}
    select(cols='*',o={}){if(this.op==='select'){this.cols=cols;this.countOpt=o.count||null;this.head=!!o.head}else this.ret=cols;return this}
    insert(v){this.op='insert';this.values=Array.isArray(v)?v:[v];return this}
    update(v){this.op='update';this.patch=v;return this}
    upsert(v,o={}){this.op='upsert';this.values=Array.isArray(v)?v:[v];this.onConflict=o.onConflict||'id';return this}
    delete(){this.op='delete';return this}
    eq(c,v){this.filters.push([c,r=>r[c]===v]);return this}
    neq(c,v){this.filters.push([c,r=>r[c]!==v]);return this}
    gt(c,v){this.filters.push([c,r=>r[c]>v]);return this}
    gte(c,v){this.filters.push([c,r=>r[c]>=v]);return this}
    is(c,v){this.filters.push([c,r=>v===null?r[c]==null:r[c]===v]);return this}
    in(c,arr){const s=new Set(arr);this.filters.push([c,r=>s.has(r[c])]);return this}
    order(c,o={}){this.sorts.push([c,o.ascending!==false]);return this}
    limit(n){this.limitN=n;return this}
    range(a,b){this.from=a;this.to=b;return this}
    maybeSingle(){this.single='maybe';return this}
    single(){this.single='one';return this}
    then(res,rej){return this.exec().then(res,rej)}
    err(message,code){return{data:null,error:{message,code},count:null}}
    colList(cols){return cols==='*'?null:cols.split(',').map(s=>s.trim()).filter(Boolean)}
    project(rows,cols){
      const list=this.colList(cols);if(!list)return clone(rows);
      return rows.map(r=>{const o={};for(const c of list)o[c]=r[c]===undefined?null:r[c];return clone(o)});
    }
    checkCols(cols){
      const list=this.colList(cols)||[];
      for(const c of list)if((missingCols[this.table]||[]).includes(c))return this.err(`column ${this.table}.${c} does not exist`,'42703');
      return null;
    }
    async exec(){
      await wait();
      const t=this.table;
      const method=this.op==='select'?(this.head?'HEAD':'GET'):this.op==='update'?'PATCH':this.op==='delete'?'DELETE':'POST';
      const entry={method,table:t,bytes:0,cols:this.op==='select'?this.cols:this.ret};log.push(entry);
      if(missingTables.has(t))return this.err(`Could not find the table 'public.${t}' in the schema cache`,'PGRST205');
      if(failNext[t]>0){failNext[t]--;return this.err(`sample failure on ${t}`,'XX000')}
      const rows=tables[t]||(tables[t]=[]);
      const match=r=>this.filters.every(([,f])=>f(r));
      if(this.op==='select'){
        const bad=this.checkCols(this.cols);if(bad)return bad;
        let out=rows.filter(match);
        for(const [c,asc] of [...this.sorts].reverse())out=[...out].sort((a,b)=>{const x=a[c],y=b[c];return(x<y?-1:x>y?1:0)*(asc?1:-1)});
        const count=this.countOpt?out.length:null;
        if(this.head){return{data:null,error:null,count}}
        let start=this.from??0,end=this.to??(start+(this.limitN??Infinity)-1);
        if(this.limitN!=null)end=Math.min(end,start+this.limitN-1);
        end=Math.min(end,start+maxRows-1);
        out=out.slice(start,end+1);
        const data=this.project(out,this.cols);
        entry.bytes=bytes(data);
        return this.finish(data,count);
      }
      const patchRow=v=>{for(const k of Object.keys(v))if((missingCols[t]||[]).includes(k))return`column "${k}" of relation "${t}" does not exist`;for(const [k,allowed] of Object.entries(checks))if(k.startsWith(t+'.')&&k.slice(t.length+1) in v&&!allowed.includes(v[k.slice(t.length+1)]))return'CHECK';return null};
      let changed=[];
      if(this.op==='update'){
        const p=patchRow(this.patch);if(p==='CHECK')return this.err(`new row for relation "${t}" violates check constraint`,'23514');if(p)return this.err(p,'42703');
        for(const r of rows)if(match(r)){Object.assign(r,clone(this.patch));changed.push(r)}
        entry.reqBytes=bytes(this.patch);
      }else if(this.op==='insert'||this.op==='upsert'){
        entry.reqBytes=bytes(this.values);
        for(const v of this.values){const p=patchRow(v);if(p==='CHECK')return this.err('check constraint','23514');if(p)return this.err(p,'42703')}
        const key=this.onConflict||Object.keys(this.values[0]||{})[0];
        for(const v of this.values){
          const pk=Object.keys(v).find(k=>k===key);
          const existing=this.op==='upsert'?rows.find(r=>r[key]===v[key]):(pk&&rows.find(r=>r[pk]===v[pk]&&['id','pair_id','submission_id'].includes(pk)));
          if(this.op==='insert'&&existing)return this.err(`duplicate key value violates unique constraint "${t}_pkey"`,'23505');
          if(existing){Object.assign(existing,clone(v));changed.push(existing)}
          else{const row=Object.assign(opts.defaults?.[t]?opts.defaults[t]():{},clone(v));rows.unshift(row);changed.push(row)}
        }
      }else if(this.op==='delete'){return this.err('Deletes are not used by the Studio','42501')}
      if(this.ret===null)return{data:null,error:null,count:null};
      const bad=this.checkCols(this.ret);if(bad)return bad;
      const data=this.project(changed,this.ret);entry.bytes=bytes(data);
      return this.finish(data,null);
    }
    finish(data,count){
      if(this.single){
        if(data.length>1)return this.err('JSON object requested, multiple (or no) rows returned','PGRST116');
        if(!data.length)return this.single==='one'?this.err('JSON object requested, multiple (or no) rows returned','PGRST116'):{data:null,error:null,count};
        return{data:data[0],error:null,count};
      }
      return{data,error:null,count};
    }
  }
  const client={
    from:t=>new Query(t),
    rpc:async(name,args={})=>{await wait();const entry={method:'RPC',table:name,bytes:0};log.push(entry);const f=rpcs[name];if(!f)return{data:null,error:{message:`function ${name} not found`,code:'PGRST202'}};try{const data=await f(args,tables);entry.bytes=bytes(data);return{data,error:null}}catch(e){return{data:null,error:{message:e.message}}}},
    auth:{
      onAuthStateChange(cb){listeners.push(cb);setTimeout(()=>cb('INITIAL_SESSION',session),0);return{data:{subscription:{unsubscribe(){}}}}},
      async getSession(){return{data:{session},error:null}},
      async signInWithOtp(){log.push({method:'AUTH',table:'otp',bytes:0});if(opts.autoSignIn)setTimeout(()=>{session=opts.autoSignIn;listeners.forEach(cb=>cb('SIGNED_IN',session))},1200);return{error:null}},
      async signOut(){session=null;listeners.forEach(cb=>cb('SIGNED_OUT',null));return{error:null}},
      _emit(event){listeners.forEach(cb=>cb(event,session))}
    }
  };
  return{client,log,tables,createClient:()=>client,setFail:(t,n=1)=>{failNext[t]=n}};
}
const api={createFakeBackend};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.FakeSupabase=api;
})(typeof window!=='undefined'?window:globalThis);
