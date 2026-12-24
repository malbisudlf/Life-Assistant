const fs=require('fs');const c=require('./va/lib/confirmacion'),a=require('./va/lib/anticipo');
const I=JSON.parse(fs.readFileSync(__dirname+'/res/todo.json'));const out={ref:I.map(i=>c.voto(i.ref,''))};
for(const k of ['prod','nuevo','original']){if(!fs.existsSync(__dirname+'/res/'+k+'.json'))continue;const R=JSON.parse(fs.readFileSync(__dirname+'/res/'+k+'.json'));
 const okey=/^(ok|okay|okey|oka|okis|yes)$/;
 out[k]=R.map(r=>({v:(okey.test(r.t.toLowerCase().replace(/[^a-z ]/g,'').trim())?'suena':c.voto(r.t,'')),c:a.pareceCompleta(r.t)}));}
fs.writeFileSync(__dirname+'/res/decide.json',JSON.stringify(out));
