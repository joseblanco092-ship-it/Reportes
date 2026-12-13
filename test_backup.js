
const HEADERS=['Servicio','Equipo','Marca','Modelo','Serial','N.º de bien / nacional','Estatus','Empresa / observaciones','Hoja de origen','Fila de origen','Revisión'];
const INITIAL_SERVICES=['UCI Adultos']; const CATALOG_ID='__chet_catalogo_servicios_v1__';
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[.]/g,'').replace(/\s+/g,' ').trim();
let idn=0; const uid=()=>`new-${++idn}`;
const canonicalService=s=>s;
function usableIdentifier(value){
 const v=norm(value);
 if(!v)return '';
 const placeholders=new Set(['s/b','sb','sin bien','sin bien nacional','sin serial','no tiene','no visible','n v','nv','n/a','na','n a','none','null','undefined','-','--','0','pendiente','por asignar']);
 return placeholders.has(v)?'':v;
}
function equipmentIdentity(r){
 const serial=usableIdentifier(r&&r.Serial),asset=usableIdentifier(r&&r['N.º de bien / nacional']);
 if(serial)return 'serial:'+serial;
 if(asset)return 'bien:'+asset;
 return '';
}
function sameEquipment(a,b){
 const as=usableIdentifier(a&&a.Serial),bs=usableIdentifier(b&&b.Serial);
 const aa=usableIdentifier(a&&a['N.º de bien / nacional']),ba=usableIdentifier(b&&b['N.º de bien / nacional']);
 if(as&&bs&&as===bs&&(!aa||!ba||aa===ba))return true;
 if(aa&&ba&&aa===ba&&(!as||!bs||as===bs))return true;
 return false;
}
function equipmentFingerprint(r){
 const values=[r&&r.Servicio,r&&r.Equipo,r&&r.Marca,r&&r.Modelo].map(norm);
 if(!values[1]||!values[2]||values.filter(Boolean).length<3)return '';
 return values.join('|');
}
function stableLegacyId(r){
 const source=HEADERS.map(h=>norm(r&&r[h])).join('\u001f');
 if(!source.replace(/[\u001f]/g,''))return '';
 let h1=2166136261,h2=2246822519;
 for(let i=0;i<source.length;i++){
  const c=source.charCodeAt(i);
  h1=Math.imul(h1^c,16777619);
  h2=Math.imul(h2^c,3266489917);
 }
 return 'legacy-'+(h1>>>0).toString(36)+'-'+(h2>>>0).toString(36);
}
function mergeRecordFields(target,source){
 let changed=false;
 for(const h of HEADERS){
  if(!String(target[h]??'').trim()&&String(source[h]??'').trim()){target[h]=source[h];changed=true}
 }
 if(changed)target._syncUpdatedAt=Math.max(Date.now(),Number(target._syncUpdatedAt||0)+1);
 return changed;
}
function mergeInventories(localRows,remoteRows){
 // Primero se reconcilian IDs; GitHub se procesa antes para conservar su ID y sus valores.
 const map=new Map();
 for(const source of [...(remoteRows||[]),...(localRows||[])]){
  if(!source||typeof source!=='object')continue;
  const r={...source,_id:source._id||uid()},old=map.get(r._id);
  if(!old){map.set(r._id,r);continue}
  if(old._deleted&&!r._deleted)continue;
  if(r._deleted&&!old._deleted){map.set(r._id,r);continue}
  if(Boolean(old._deleted)!==Boolean(r._deleted))continue;
  if(!r._deleted){
   const preferred=Number(r._syncUpdatedAt||0)>Number(old._syncUpdatedAt||0)?r:old;
   const other=preferred===r?old:r;
   mergeRecordFields(preferred,other);map.set(r._id,preferred);
  }else if(Number(r._syncUpdatedAt||0)>Number(old._syncUpdatedAt||0))map.set(r._id,r);
 }
 let rows=[...map.values()];
 const tombstones=rows.filter(r=>r&&r._deleted);
 let active=rows.filter(r=>r&&!r._deleted&&r._metaType!=='serviceCatalog'&&r._id!==CATALOG_ID);
 const catalog=rows.filter(r=>r&&(r._metaType==='serviceCatalog'||r._id===CATALOG_ID));
 // Las bajas previas bloquean la reaparición de copias antiguas con otro ID.
 active=active.filter(r=>!tombstones.some(t=>sameEquipment(t,r)&&t._id!==r._id&&t._duplicateOfId!==r._id));
 // Dedupe por identidad física, no por ID local. Se conserva preferentemente la fila central.
 const kept=[],generatedTombstones=[];
 for(const row of active){
  const existing=kept.find(k=>sameEquipment(k,row));
  if(!existing){kept.push({...row});continue}
  mergeRecordFields(existing,row);
  if(row._id!==existing._id){
   generatedTombstones.push({...row,_deleted:true,_duplicateOfId:existing._id,_deletedReason:'sync-duplicate-merge',_syncUpdatedAt:Date.now()});
  }
 }
 const deletedById=new Map();
 for(const t of [...tombstones,...generatedTombstones]){
  const old=deletedById.get(t._id);
  if(!old||Number(t._syncUpdatedAt||0)>Number(old._syncUpdatedAt||0))deletedById.set(t._id,t);
 }
 return [...kept,...deletedById.values(),...catalog];
}
function mergeFirstMigration(remoteRows,localSnapshot){
 // La base central se depura primero; los registros locales se incorporan solo si no existen.
 const out=mergeInventories([],remoteRows||[]);
 const legacyIdTombstones=[];
 for(const row of out){
  if(!row||row._deleted||row._id===CATALOG_ID||row._metaType==='serviceCatalog'||equipmentIdentity(row))continue;
  const stableId=stableLegacyId(row);
  if(stableId&&row._id!==stableId){
   const oldId=row._id;row._id=stableId;
   legacyIdTombstones.push({...row,_id:oldId,_deleted:true,_duplicateOfId:stableId,_deletedReason:'stable-legacy-id',_syncUpdatedAt:Date.now()});
  }
 }
 out.push(...legacyIdTombstones);
 const equipment=out.filter(r=>r&&r._id!==CATALOG_ID&&r._metaType!=='serviceCatalog'&&!r._deleted);
 const deleted=out.filter(r=>r&&r._deleted);
 const byIdentity=new Map(),byFingerprint=new Map();
 for(const r of equipment){
  const key=equipmentIdentity(r);
  if(key){if(!byIdentity.has(key))byIdentity.set(key,[]);byIdentity.get(key).push(r)}
  const fp=equipmentFingerprint(r);
  if(fp){if(!byFingerprint.has(fp))byFingerprint.set(fp,[]);byFingerprint.get(fp).push(r)}
 }
 let added=0,completed=0,matched=0,ambiguous=0;const pendingReview=[];
 for(const raw of (localSnapshot.records||[])){
  if(!raw||typeof raw!=='object'||raw._deleted)continue;
  const row={...raw,Servicio:canonicalService(raw.Servicio||'')};
  const key=equipmentIdentity(row);
  let matches=key?equipment.filter(r=>sameEquipment(r,row)):[];
  if(!matches.length&&!key){
   const stableId=stableLegacyId(row);
   matches=stableId?equipment.filter(r=>r._id===stableId):[];
   if(!matches.length){
    const fp=equipmentFingerprint(row);
    matches=fp?(byFingerprint.get(fp)||[]):[];
   }
  }
  if(matches.length===1){
   if(mergeRecordFields(matches[0],row))completed++;
   else matched++;
   continue;
  }
  if(matches.length>1){ambiguous++;pendingReview.push(row);continue}
  if(key&&deleted.some(t=>sameEquipment(t,row)))continue;
  // Sin serial ni bien nacional se usa un ID determinista derivado de todos los campos
  // de origen. Así la misma fila importada en distintos teléfonos no se vuelve a crear.
  const copy={...row,_id:key?uid():(stableLegacyId(row)||uid()),_syncUpdatedAt:Date.now()};
  delete copy._deleted;out.push(copy);equipment.push(copy);added++;
  const id=equipmentIdentity(copy),fp=equipmentFingerprint(copy);
  if(id){if(!byIdentity.has(id))byIdentity.set(id,[]);byIdentity.get(id).push(copy)}
  if(fp){if(!byFingerprint.has(fp))byFingerprint.set(fp,[]);byFingerprint.get(fp).push(copy)}
 }
 const allServices=[...INITIAL_SERVICES,...(localSnapshot.services||[]),...equipment.map(r=>r.Servicio).filter(Boolean)];
 const catalog=[...new Set(allServices.map(canonicalService).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
 const oldCatalog=out.find(r=>r&&(r._metaType==='serviceCatalog'||r._id===CATALOG_ID));
 const remoteServices=oldCatalog&&Array.isArray(oldCatalog.servicios)?oldCatalog.servicios.map(canonicalService):[];
 const mergedServices=[...new Set([...remoteServices,...catalog])].sort((a,b)=>a.localeCompare(b,'es'));
 if(oldCatalog){oldCatalog.servicios=mergedServices;oldCatalog._syncUpdatedAt=Date.now()}
 else out.push({_id:CATALOG_ID,_metaType:'serviceCatalog',servicios:mergedServices,_syncUpdatedAt:Date.now()});
 return {rows:mergeInventories(out,[]),pendingReview,stats:{added,completed,matched,ambiguous}};
}

const fs=require('fs');
const source=JSON.parse(fs.readFileSync(require('path').join(__dirname,'backup_records.json'),'utf8'));
const remote=source.map((r,i)=>({...r,_id:'cloud-'+i}));
const local=source.map((r,i)=>({...r,_id:'phone-'+i}));
const result=mergeFirstMigration(remote,{records:local,services:[]});
const active=result.rows.filter(r=>!r._deleted&&r._id!==CATALOG_ID&&r._metaType!=='serviceCatalog');
console.log(JSON.stringify({source:source.length,after:active.length,added:result.stats.added,matched:result.stats.matched,completed:result.stats.completed,ambiguous:result.stats.ambiguous,pending:result.pendingReview.length}));
if(active.length!==source.length)throw Error('dataset duplicated or lost during simulated second-device migration');
