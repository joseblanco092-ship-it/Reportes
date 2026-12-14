'use strict';
const fs=require('fs');
const vm=require('vm');
const inventory=fs.readFileSync('inventario-app.js','utf8');
const html=fs.readFileSync('index.html','utf8');
function extractFunction(source,name){
 const start=source.indexOf(`function ${name}(`);
 if(start<0)throw Error(`Missing ${name}`);
 const brace=source.indexOf('{',start);let depth=0,quote=null,escape=false;
 for(let i=brace;i<source.length;i++){
  const c=source[i];
  if(quote){if(escape)escape=false;else if(c==='\\')escape=true;else if(c===quote)quote=null;continue;}
  if(c==='"'||c==="'"||c==='`'){quote=c;continue;}
  if(c==='{')depth++;else if(c==='}'&&--depth===0)return source.slice(start,i+1);
 }
 throw Error(`Unclosed ${name}`);
}
const context={norm:s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[.]/g,'').replace(/\s+/g,' ').trim(),Date};
vm.createContext(context);
for(const name of ['sentenceCaseText','canonicalService','normalizeEquipmentText'])vm.runInContext(extractFunction(inventory,name),context);
const record={Servicio:'UCI ADULTOS',Equipo:'MONITOR MULTIPARAMETRO',Marca:'MINDRAY',Modelo:'UMEC 10',Serial:'AbC-123xYz', 'N.º de bien / nacional':'BN-AB12'};
context.normalizeEquipmentText(record);
if(record.Servicio!=='UCI Adultos'||record.Equipo!=='Monitor multiparametro'||record.Marca!=='Mindray'||record.Modelo!=='Umec 10')throw Error('Catalog text not normalized');
if(record.Serial!=='AbC-123xYz'||record['N.º de bien / nacional']!=='BN-AB12')throw Error('Identifiers were modified');
if(context.sentenceCaseText('   vENTILADOR   MECÁNICO ')!=='Ventilador mecánico')throw Error('Whitespace/case normalization failed');
const reportScript=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(x=>x[1]).join('\n');
vm.runInContext(extractFunction(reportScript,'reportSentenceCase'),context);
if(context.reportSentenceCase('PHILIPS INTELLIVUE')!=='Philips intellivue')throw Error('Report field normalization failed');
console.log('OK: service/equipment/brand/model capitalization normalized; Serial and Bien Nacional preserved');
