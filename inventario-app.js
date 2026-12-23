'use strict';
const DATA_KEY='inventario_chet_records_v1';
const DELETED_KEY='inventario_chet_deleted_v1';
const HISTORY_KEY='inventario_chet_registration_history_v1';
const SYNC_URL='https://chetia.joseblanco092.workers.dev/inventario';
const SYNC_META_KEY='inventario_chet_sync_meta_v5';
const LEGACY_PENDING_KEY='inventario_chet_local_pre_migracion_v1'; // Se conserva para recuperación manual; nunca se importa automáticamente.
const LEGACY_REVIEW_KEY='inventario_chet_migracion_revision_v1';
const SEED_IDS_KEY='inventario_chet_seed_ids_v1';
const CATALOG_ID='__chet_catalogo_servicios_v1__';
const HEADERS=['Servicio','Equipo','Marca','Modelo','Serial','N.º de bien / nacional','Estatus','Empresa / observaciones','Hoja de origen','Fila de origen','Revisión'];
const EDITABLE=HEADERS.slice(0,8);
const INITIAL_SERVICES=['UCI Adultos','UCI Pediátrico','Quirófano de Adultos','Quirófano Pediátrico','Emergencia Adulto','Emergencia Pediátrica','Quirófano de Neurocirugía','Quirófano de Tryor','Quirófano de ORL'];
let records=[], deletedRecords=[], registrationHistory=[], selectedId=null, serviceCatalog=[...INITIAL_SERVICES], catalogUpdatedAt=1;
let inventorySha=null, syncBusy=false, syncAgain=false, syncReady=false;
let seedRecordIds=new Set();
let lastSyncMessage='Sincronización pendiente';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[.]/g,'').replace(/\s+/g,' ').trim();
const VALID_STATUSES=['OPERATIVO','INOPERATIVO','DESINCORPORADO','SIN INFORMACIÓN'];
function sentenceCaseText(raw){
 const value=String(raw??'').trim().replace(/\s+/g,' ');
 if(!value)return '';
 const lower=value.toLocaleLowerCase('es');
 return lower.charAt(0).toLocaleUpperCase('es')+lower.slice(1);
}
function normalizeEquipmentText(record){
 let changed=false;
 const fields=['Equipo'];
 for(const field of fields){
  const old=String(record[field]??'');
  const next=sentenceCaseText(old);
  if(old!==next){record[field]=next;changed=true}
 }
 if(record.Servicio){const next=canonicalService(record.Servicio);if(record.Servicio!==next){record.Servicio=next;changed=true}}
 // Serial y número de Bien Nacional son identificadores: se conservan exactamente.
 if(changed)record._syncUpdatedAt=Math.max(Date.now(),Number(record._syncUpdatedAt||0)+1);
 return changed;
}
function canonicalStatus(raw){let n=norm(raw);if(!n)return '';if(n==='sin fallas'||n==='bueno'||n==='buen estado')return 'OPERATIVO';n=n.replace(/\b(sin|no presenta) (fallas?|observaciones)\b/g,'').trim();if(n==='sin informacion'||n==='sin info'||n==='sin estatus'||n==='no informado'||n==='no hay informacion'||n==='sin datos')return 'SIN INFORMACIÓN';if(n.includes('desincorpor')||n==='baja definitiva'||n==='dado de baja')return 'DESINCORPORADO';if(n.includes('inoper')||n.includes('fuera de servicio')||n.includes('pendiente por repuesto')||n.includes('pendiente por evaluacion')||n==='no operativo'||n.includes('falla')||n.includes('danado')||n.includes('no pasa calibracion')||n.includes('requiere actualizacion')||n.includes('falta de circuito'))return 'INOPERATIVO';if(n==='operativo'||n==='operativa'||n.includes('operativo con observaciones')||n==='funcionando'||n==='en funcionamiento')return 'OPERATIVO';return ''}
function normalizeStatuses(){records.forEach(r=>{r.Estatus=canonicalStatus(r.Estatus)})}
const uid=()=>`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,9)}`;
function toast(msg){const el=$('toast');el.textContent=msg;el.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove('show'),2800)}
function canonicalService(raw){
 let n=norm(raw).replace(/^equipos( medicos)?( de)?\s+/,'').replace(/^equipos\s+/,'').trim();
 // Evita que los prefijos repetidos "de" contaminen el catalogo de servicios.
 n=n.replace(/^quirofano(?:\s+de)+\s*/, 'quirofano ');
 const map={
  'uci':'UCI Adultos','uci adulto':'UCI Adultos','uci adultos':'UCI Adultos','u c i adulto':'UCI Adultos','u c i adultos':'UCI Adultos','equipos de uci':'UCI Adultos','equipos de u c i adulto':'UCI Adultos',
  'uci pediatrico':'UCI Pediátrico','uci pediatrica':'UCI Pediátrico','uci pediatrico':'UCI Pediátrico',
  'quirofano de pediatria':'Quirófano Pediátrico','quirofano pediatria':'Quirófano Pediátrico','quirofano pediatrico':'Quirófano Pediátrico',
  'quirofano adulto':'Quirófano de Adultos','quirofano adultos':'Quirófano de Adultos','quirofano de adulto':'Quirófano de Adultos',
  'emergencia adulto':'Emergencia Adulto','emergencia adultos':'Emergencia Adulto','emergencia pediatrica':'Emergencia Pediátrica','emergencia pediatrico':'Emergencia Pediátrica',
  'quirofano neurocirugia':'Quirófano de Neurocirugía','quirofano de neurocirugia':'Quirófano de Neurocirugía',
  'quirofano tryor':'Quirófano de Tryor','quirofano de tryor':'Quirófano de Tryor','quirofano orl':'Quirófano de ORL','quirofano de orl':'Quirófano de ORL',
  'oftalmologia':'Oftalmología','oftamologia':'Oftalmología',
  'medicina fisica y rehabilitacion':'Medicina Física y Rehabilitación',
  'rehabilitacion cardiorespiratorio':'Rehabilitación Cardiorrespiratoria','rehabilitacion cardiorrespiratorio':'Rehabilitación Cardiorrespiratoria','rehabilitacion cardiorrespiratoria':'Rehabilitación Cardiorrespiratoria',
  'cardiologia adulto':'Cardiología Adultos','cardiologia adultos':'Cardiología Adultos',
  'gastroenterologia adultos':'Gastroenterología Adultos','nefrologia adulto':'Nefrología Adultos','nefrologia adultos':'Nefrología Adultos',
  'cirugia a':'Cirugía A','cirugia b':'Cirugía B','medicina a':'Medicina A','medicina b':'Medicina B',
  'maternidad':'Maternidad','central de suministro':'Central de Suministro','unidad de colon, recto y ano (ucra)':'UCRA','ucra':'UCRA',
  'traumatologia adulto':'Traumatología Adultos','traumatologia adultos':'Traumatología Adultos','hematologia pediatrica':'Hematología Pediátrica',
  'banco de osteosintesis':'Banco de Osteosíntesis','cirugia plastica adulto':'Cirugía Plástica Adultos','cirugia plastica adultos':'Cirugía Plástica Adultos',
  'especialidades adulto':'Especialidades Adultos','especialidades adultos':'Especialidades Adultos','banco de sangre':'Banco de Sangre',
  'dermatologia':'Dermatología','quirofano de maxilo facial':'Quirófano de Maxilofacial','maxilofacial':'Quirófano de Maxilofacial',
  'neonatologia pediatrica':'Neonatología Pediátrica','salud respiratoria':'Salud Respiratoria',
  'siempre':'Siempre','emergencia':'Emergencia sin especificar'
 };
 if(map[n])return map[n];
 if(n.startsWith('quirofano '))return 'Quirófano de '+n.slice(10).replace(/\b\w/g,c=>c.toUpperCase());
 return n.replace(/\b\w/g,c=>c.toUpperCase());
}
function normalizeAllServices(){
 records.forEach(r=>normalizeEquipmentText(r));
 const before=JSON.stringify(serviceCatalog);
 const all=[...INITIAL_SERVICES,...records.map(r=>r.Servicio).filter(Boolean),...serviceCatalog].map(canonicalService);
 serviceCatalog=[...new Set(all)].sort((a,b)=>a.localeCompare(b,'es'));
 if(JSON.stringify(serviceCatalog)!==before){catalogUpdatedAt=Date.now();if(syncBusy)syncAgain=true}
}
function persist(){normalizeStatuses();localStorage.setItem(DATA_KEY,JSON.stringify(records));localStorage.setItem(DELETED_KEY,JSON.stringify(deletedRecords));localStorage.setItem('inventario_chet_services_v1',JSON.stringify(serviceCatalog));render();if(syncReady||syncBusy)syncInventory()}
function recordKey(r){const serial=usableIdentifier(r.Serial),asset=usableIdentifier(r['N.º de bien / nacional']);if(serial)return 'serial:'+serial;if(asset)return 'bien:'+asset;return 'id:'+(r._id||'')}
function touchRecord(r){r._syncUpdatedAt=Date.now();return r}
function catalogRow(){return {_id:CATALOG_ID,_metaType:'serviceCatalog',servicios:serviceCatalog,_syncUpdatedAt:catalogUpdatedAt}}
function historyRows(){return registrationHistory.map(e=>({...e,_metaType:'registrationEvent'}))}
function syncRows(){return [...records,...deletedRecords,catalogRow(),...historyRows()]}
function addRegistrationEvent(data,source='Registro manual'){
 const event={_id:'reg-'+uid(),_metaType:'registrationEvent',eventType:'equipment-added',registeredAt:new Date().toISOString(),source,Servicio:data.Servicio||'',Equipo:data.Equipo||'',Marca:data.Marca||'',Modelo:data.Modelo||'',Serial:data.Serial||'',bienNacional:data['N.º de bien / nacional']||'',_syncUpdatedAt:Date.now()};
 registrationHistory.unshift(event);localStorage.setItem(HISTORY_KEY,JSON.stringify(registrationHistory));
}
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
// Fusion automatica: nunca entre marcas distintas ni entre registros que el usuario decidio conservar.
function canAutoMerge(a,b){
 if((a._distinctFrom||[]).includes(b._id)||(b._distinctFrom||[]).includes(a._id))return false;
 const ma=norm(a.Marca),mb=norm(b.Marca);
 if(ma&&mb&&ma!==mb)return false;
 return sameEquipment(a,b);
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
  const r={...source,_id:source._id||uid()},old=map.get(r._id);if(!r._deleted&&r._metaType!=='serviceCatalog'&&r._metaType!=='registrationEvent')r.Estatus=canonicalStatus(r.Estatus);
  if(!old){map.set(r._id,r);continue}
  // Las marcas antiguas de limpieza/duplicados NO pueden borrar un equipo activo.
  // Solo una eliminación explícita del usuario tiene prioridad sobre el mismo ID.
  // Baja contra equipo activo con el mismo ID: gana lo más reciente (igual que en el servidor).
  // Antes la copia activa "resucitaba" siempre, y cada teléfono que ya tenía la app mostraba equipos de más
  // cuando entraba un teléfono nuevo y reemplazaba los IDs antiguos por IDs estables.
  if(old._deleted&&!r._deleted){if(old._deletedReason==='user-delete')continue;if(Number(r._syncUpdatedAt||0)>Number(old._syncUpdatedAt||0))map.set(r._id,r);continue}
  if(r._deleted&&!old._deleted){if(r._deletedReason==='user-delete'||Number(r._syncUpdatedAt||0)>=Number(old._syncUpdatedAt||0))map.set(r._id,r);continue}
  if(Boolean(old._deleted)!==Boolean(r._deleted))continue;
  if(!r._deleted){
   const preferred=Number(r._syncUpdatedAt||0)>Number(old._syncUpdatedAt||0)?r:old;
   const other=preferred===r?old:r;
   if(Number(r._syncUpdatedAt||0)===Number(old._syncUpdatedAt||0))mergeRecordFields(preferred,other);
   map.set(r._id,preferred);
  }else if(Number(r._syncUpdatedAt||0)>Number(old._syncUpdatedAt||0))map.set(r._id,r);
 }
 let rows=[...map.values()];
 const tombstones=rows.filter(r=>r&&r._deleted);
 let active=rows.filter(r=>r&&!r._deleted&&r._metaType!=='serviceCatalog'&&r._metaType!=='registrationEvent'&&r._id!==CATALOG_ID);
 const catalog=rows.filter(r=>r&&(r._metaType==='serviceCatalog'||r._id===CATALOG_ID));
 const history=rows.filter(r=>r&&r._metaType==='registrationEvent'&&!r._deleted);
 // Las bajas previas bloquean la reaparición de copias antiguas con otro ID.
 // Solo eliminaciones explícitas del usuario bloquean la reaparición por identidad.
 // Tombstones históricos de limpieza automática no son prueba de que el equipo se borró.
 active=active.filter(r=>!tombstones.some(t=>t._deletedReason==='user-delete'&&!(Number(r._createdAt||0)>Number(t._syncUpdatedAt||0))&&sameEquipment(t,r)&&t._id!==r._id&&t._duplicateOfId!==r._id));
 // Dedupe por identidad física, no por ID local. Se conserva preferentemente la fila central.
 const kept=[],generatedTombstones=[];
 for(const row of active){
  const existing=kept.find(k=>canAutoMerge(k,row));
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
 return [...kept,...deletedById.values(),...catalog,...history];
}
function mergeFirstMigration(remoteRows,localSnapshot){
 // La base central se depura primero; los registros locales se incorporan solo si no existen.
 const out=mergeInventories([],remoteRows||[]);
 const legacyIdTombstones=[];
 for(const row of out){
  if(!row||row._deleted||row._id===CATALOG_ID||row._metaType==='serviceCatalog'||row._metaType==='registrationEvent'||equipmentIdentity(row))continue;
  const stableId=stableLegacyId(row);
  if(stableId&&row._id!==stableId){
   const oldId=row._id;row._id=stableId;
   legacyIdTombstones.push({...row,_id:oldId,_deleted:true,_duplicateOfId:stableId,_deletedReason:'stable-legacy-id',_syncUpdatedAt:Date.now()});
  }
 }
 out.push(...legacyIdTombstones);
 const equipment=out.filter(r=>r&&r._id!==CATALOG_ID&&r._metaType!=='serviceCatalog'&&r._metaType!=='registrationEvent'&&!r._deleted);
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
  if(key&&deleted.some(t=>t._deletedReason==='user-delete'&&sameEquipment(t,row)))continue;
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
function applySyncedRows(rows){
 const list=rows||[];seedRecordIds.clear();try{localStorage.removeItem(SEED_IDS_KEY)}catch{};const catalog=list.find(r=>r._metaType==='serviceCatalog'||r._id===CATALOG_ID);
 if(catalog&&Array.isArray(catalog.servicios)){serviceCatalog=[...new Set(catalog.servicios.map(canonicalService).filter(Boolean))];catalogUpdatedAt=Number(catalog._syncUpdatedAt||1)}
 registrationHistory=list.filter(r=>r&&r._metaType==='registrationEvent'&&!r._deleted).sort((a,b)=>String(b.registeredAt||'').localeCompare(String(a.registeredAt||'')));
 records=list.filter(r=>r._id!==CATALOG_ID&&r._metaType!=='serviceCatalog'&&r._metaType!=='registrationEvent'&&!r._deleted);
 deletedRecords=list.filter(r=>r._id!==CATALOG_ID&&r._metaType!=='serviceCatalog'&&r._metaType!=='registrationEvent'&&r._deleted);
 normalizeAllServices();normalizeStatuses();
 localStorage.setItem(DATA_KEY,JSON.stringify(records));localStorage.setItem(DELETED_KEY,JSON.stringify(deletedRecords));localStorage.setItem(HISTORY_KEY,JSON.stringify(registrationHistory));localStorage.setItem('inventario_chet_services_v1',JSON.stringify(serviceCatalog));
}
const rowStamp=r=>r._id+'|'+(r._syncUpdatedAt||0)+'|'+(r._deleted?1:0);
// Aplica el resultado sin pisar lo que se edito mientras se sincronizaba.
function applyKeepingEdits(rows,before){
 const edited=syncRows().filter(r=>!before.has(rowStamp(r)));
 if(!edited.length){applySyncedRows(rows);return}
 syncAgain=true;applySyncedRows(mergeInventories(edited,rows));
}
async function syncInventory(){
 if(!navigator.onLine){setSyncStatus('Sin conexión · cambios guardados en este teléfono');return}
 if(syncBusy){syncAgain=true;return}
 syncBusy=true;setSyncStatus('Sincronizando y revisando datos de este teléfono…');
 try{
  let completed=false;
  for(let attempt=0;attempt<5&&!completed;attempt++){
   const before0=new Set(syncRows().map(rowStamp));
   const response=await fetch(SYNC_URL,{method:'GET',cache:'no-store'}),remote=await response.json();
   if(!response.ok||!remote.ok)throw new Error(remote.error||'No se pudo leer el inventario central');
   inventorySha=remote.sha;
   const remoteRows=Array.isArray(remote.equipos)?remote.equipos:[];
   const remoteEquipment=remoteRows.filter(r=>r&&r._id!==CATALOG_ID&&r._metaType!=='serviceCatalog'&&r._metaType!=='registrationEvent');
   const hasCentralData=remoteEquipment.some(r=>!r._deleted);
   let mergedRemote;
   const migrationState=localStorage.getItem(SYNC_META_KEY);
   if(!migrationState&&hasCentralData){
    // Migración segura: NUNCA se importa automáticamente respaldo-recuperacion-v23.json.
    // En instalaciones nuevas, inventario-inicial.json es solo una plantilla local y
    // no debe reintroducir equipos antiguos en una base central que ya tiene datos.
    // El antiguo buffer pre-migración se conserva intacto para recuperación manual,
    // pero no se fusiona automáticamente porque puede contener equipos obsoletos.
    const baselineIds=new Set();
    try{const ids=JSON.parse(localStorage.getItem(SEED_IDS_KEY)||'[]');if(Array.isArray(ids))ids.forEach(id=>baselineIds.add(String(id)))}catch{}
    // Compatibilidad con instalaciones v30 o anteriores que ya guardaron la plantilla
    // en localStorage pero todavía no tenían la lista de IDs semilla.
    const seedFingerprints=new Set(),seedIdentities=new Set(),seedLooseKeys=new Set();
    const seedLooseKey=r=>['Equipo','Marca','Modelo','Serial','N.º de bien / nacional','Hoja de origen','Fila de origen'].map(h=>norm(r&&r[h])).join('|');
    try{const seedResponse=await fetch('./inventario-inicial.json',{cache:'no-store'});if(seedResponse.ok){const seedRows=await seedResponse.json();if(Array.isArray(seedRows))seedRows.forEach(r=>{const fp=stableLegacyId(r),identity=equipmentIdentity(r),loose=seedLooseKey(r);if(fp)seedFingerprints.add(fp);if(identity)seedIdentities.add(identity);if(loose.replace(/[|]/g,''))seedLooseKeys.add(loose)})}}catch(seedError){console.warn('No se pudo comparar la plantilla inicial:',seedError)}
    const current={
     records:records.filter(r=>{const identity=equipmentIdentity(r);return !baselineIds.has(String(r._id))&&!seedFingerprints.has(stableLegacyId(r))&&!(identity&&seedIdentities.has(identity))&&!seedLooseKeys.has(seedLooseKey(r))}),
     deletedRecords:[...deletedRecords],
     services:[...serviceCatalog]
    };
    const snapshot={records:[...(current.records||[])],deletedRecords:[...(current.deletedRecords||[])],services:[...(current.services||[])]};
    const migrated=mergeFirstMigration(remoteRows,snapshot);
    mergedRemote=mergeInventories(historyRows(),migrated.rows);
    setSyncStatus(`Migrando datos locales: ${migrated.stats.added} nuevos, ${migrated.stats.completed} completados, ${migrated.stats.matched} existentes${migrated.stats.ambiguous?' · '+migrated.stats.ambiguous+' pendientes de revisión':''}…`);
    // No marcamos la migración como terminada hasta confirmar el PUT.
    const put=await fetch(SYNC_URL,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({sha:inventorySha,equipos:mergedRemote})});
    const saved=await put.json();
    if(put.status===409){inventorySha=null;continue}
    if(!put.ok||!saved.ok)throw new Error(saved.error||'No se pudo guardar la migración en GitHub');
    inventorySha=saved.sha;
    localStorage.setItem(SYNC_META_KEY,'automatic-local-migration-v5');
    if(migrated.pendingReview&&migrated.pendingReview.length){
     localStorage.setItem(LEGACY_REVIEW_KEY,JSON.stringify({records:migrated.pendingReview,needsReview:true,savedAt:Date.now()}));
    }
    applyKeepingEdits(mergedRemote,before0);render();completed=true;
   }else if(!hasCentralData){
    // Si el repositorio está vacío, esta instalación aporta su inventario completo.
    mergedRemote=mergeInventories(syncRows(),remoteRows);
    const before=JSON.stringify(remoteRows),outgoing=JSON.stringify(mergedRemote);
    if(outgoing!==before){const put=await fetch(SYNC_URL,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({sha:inventorySha,equipos:mergedRemote})});const saved=await put.json();if(put.status===409){inventorySha=null;continue}if(!put.ok||!saved.ok)throw new Error(saved.error||'No se pudo guardar el inventario central');inventorySha=saved.sha;}
    localStorage.setItem(SYNC_META_KEY,'automatic-local-migration-v5');applyKeepingEdits(mergedRemote,before0);render();completed=true;
   }else{
    mergedRemote=mergeInventories(syncRows(),remoteRows);
    const before=JSON.stringify(remoteRows),outgoing=JSON.stringify(mergedRemote);
    if(outgoing!==before){const put=await fetch(SYNC_URL,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({sha:inventorySha,equipos:mergedRemote})});const saved=await put.json();if(put.status===409){inventorySha=null;continue}if(!put.ok||!saved.ok)throw new Error(saved.error||'No se pudo guardar el inventario central');inventorySha=saved.sha;}
    applyKeepingEdits(mergedRemote,before0);render();completed=true;
   }
  }
  if(!completed)throw new Error('El inventario cambió varias veces. Vuelve a sincronizar.');
  syncReady=true;lastSyncMessage='Sincronizado con GitHub';setSyncStatus(lastSyncMessage);
 }catch(err){console.error('Sincronización:',err);setSyncStatus(err.name==='TypeError'?'Sin conexión · guardado en este teléfono':'Sin sincronizar · '+(err.message||'error de conexión'));}
 finally{syncBusy=false;if(syncAgain){syncAgain=false;syncInventory()}}
}
function setSyncStatus(message){lastSyncMessage=message;const el=$('syncStatus');if(el)el.textContent=message}
window.addEventListener('online',()=>syncInventory());
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&syncReady)syncInventory()});
async function init(){
 try{
  const saved=localStorage.getItem(DATA_KEY);
  let loadedBundledSeed=false;
  if(saved)records=JSON.parse(saved);else{const r=await fetch('./inventario-inicial.json');if(!r.ok)throw Error('No se pudo cargar el inventario inicial');records=await r.json();loadedBundledSeed=true}
  try{deletedRecords=JSON.parse(localStorage.getItem(DELETED_KEY)||'[]')}catch{deletedRecords=[]}
  try{registrationHistory=JSON.parse(localStorage.getItem(HISTORY_KEY)||'[]');if(!Array.isArray(registrationHistory))registrationHistory=[]}catch{registrationHistory=[]}
  try{const sv=JSON.parse(localStorage.getItem('inventario_chet_services_v1')||'[]');if(Array.isArray(sv)&&sv.length)serviceCatalog=sv}catch{}
  records=records.filter(r=>!r._deleted&&r._metaType!=='registrationEvent'&&r._metaType!=='serviceCatalog').map(r=>({...r,_id:r._id||uid(),_syncUpdatedAt:r._syncUpdatedAt||1}));
  if(loadedBundledSeed){seedRecordIds=new Set(records.map(r=>String(r._id)));localStorage.setItem(SEED_IDS_KEY,JSON.stringify([...seedRecordIds]));}
  else{try{const ids=JSON.parse(localStorage.getItem(SEED_IDS_KEY)||'[]');if(Array.isArray(ids))seedRecordIds=new Set(ids.map(String))}catch{}}
  deletedRecords=deletedRecords.map(r=>({...r,_deleted:true,_id:r._id||uid(),_syncUpdatedAt:r._syncUpdatedAt||1}));
  normalizeAllServices();normalizeStatuses();localStorage.setItem(DATA_KEY,JSON.stringify(records));localStorage.setItem(DELETED_KEY,JSON.stringify(deletedRecords));
  render();await syncInventory();syncReady=true;
 }catch(e){$('results').innerHTML='<div class="empty">No se pudo cargar el inventario. Abre la aplicación desde su dirección HTTPS y vuelve a intentarlo.</div>';console.error(e)}
}
function services(){return [...new Set([...serviceCatalog,...records.map(r=>String(r.Servicio||'').trim()).filter(Boolean)])].sort((a,b)=>a.localeCompare(b,'es'))}
function renderFilters(){
 const sf=$('serviceFilter'), old=sf.value;sf.innerHTML='<option value="">Todos los servicios</option>'+services().map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');if([...sf.options].some(o=>o.value===old))sf.value=old;
 const st=$('statusFilter'), oldst=st.value;st.innerHTML='<option value="">Todos los estatus</option>'+VALID_STATUSES.map(s=>`<option value="${s}">${s}</option>`).join('');if([...st.options].some(o=>o.value===oldst))st.value=oldst;
}
function filtered(){const q=norm($('searchInput').value),svc=$('serviceFilter').value,status=$('statusFilter').value;return records.filter(r=>{const rawStatus=r['Estatus'];const statusMatch=!status||(status==='SIN INFORMACIÓN'?(!norm(rawStatus)||canonicalStatus(rawStatus)==='SIN INFORMACIÓN'):canonicalStatus(rawStatus)===status);return (!svc||r['Servicio']===svc)&&statusMatch&&(!q||HEADERS.some(h=>norm(r[h]).includes(q)))}).sort((a,b)=>String(a['Equipo']).localeCompare(String(b['Equipo']),'es'))}
function render(){renderFilters();$('totalCount').textContent=records.length.toLocaleString('es');$('serviceCount').textContent=services().length.toLocaleString('es');$('reviewCount').textContent=records.filter(r=>{const v=String(r['Revisión']||'').trim();return v&&v!=='Sin observaciones automáticas'}).length.toLocaleString('es');const arr=filtered();$('resultCount').textContent=`${arr.length.toLocaleString('es')} resultado${arr.length===1?'':'s'}`;if(!arr.length){$('results').innerHTML='<div class="empty">No se encontraron equipos con esos criterios.</div>';return}
 $('results').innerHTML=arr.slice(0,300).map(r=>{const idx=records.indexOf(r);const review=String(r['Revisión']||'').trim();return `<article class="equipment-row" data-id="${esc(r._id)}" tabindex="0" role="button" aria-label="Ver ${esc(r.Equipo||'equipo')}"><div><div class="equip-name">${esc(r['Equipo']||'Equipo sin nombre')}</div><div class="equip-sub"><span>${esc(r['Servicio']||'Sin servicio')}</span><span>${esc(r['Marca']||'Marca no indicada')} ${esc(r['Modelo']||'')}</span><span>Bien: ${esc(r['N.º de bien / nacional']||'—')}</span></div></div><div class="equip-side"><div class="serial">Serial: ${esc(r['Serial']||'—')}</div><span class="pill ${review?'review':''}">${esc(r['Estatus']||'Sin estatus')}</span></div></article>`}).join('')+(arr.length>300?'<div class="empty">Se muestran los primeros 300 resultados. Afina la búsqueda para ver otros equipos.</div>':'');
}
function openDetail(id){const r=records.find(x=>x._id===id);if(!r)return;selectedId=id;$('detailTitle').textContent=r.Equipo||'Equipo sin nombre';$('detailBody').innerHTML=HEADERS.map(h=>`<div class="detail-item"><small>${esc(h)}</small><strong>${esc(r[h]||'—')}</strong></div>`).join('');$('detailModal').classList.remove('hidden')}
function closeModal(which){
 const modalIds={detail:'detailModal',form:'formModal',import:'importModal',services:'servicesModal',history:'historyModal',export:'exportModal'};
 const modal=$(modalIds[which]);
 if(modal)modal.classList.add('hidden');
}
function uniqueFieldValues(field,filter=()=>true){const seen=new Set();return records.filter(filter).map(r=>String(r[field]||'').trim()).filter(v=>{const k=norm(v);if(!k||seen.has(k))return false;seen.add(k);return true}).sort((a,b)=>a.localeCompare(b,'es'))}
function suggestionOptions(values){return values.map(v=>`<option value="${esc(v)}"></option>`).join('')}
function updateSmartSuggestions(){
 const equipment=$('f1')?.value||'',brand=$('f2')?.value||'';
 const eqValues=uniqueFieldValues('Equipo');
 const matchingEquipment=r=>!equipment||norm(r.Equipo).includes(norm(equipment));
 const brandValues=uniqueFieldValues('Marca',matchingEquipment);
 const modelValues=uniqueFieldValues('Modelo',r=>matchingEquipment(r)&&(!brand||norm(r.Marca)===norm(brand)));
 const eqList=$('suggest-equipment'),brandList=$('suggest-brand'),modelList=$('suggest-model');
 if(eqList)eqList.innerHTML=suggestionOptions(eqValues);
 if(brandList)brandList.innerHTML=suggestionOptions(brandValues);
 if(modelList)modelList.innerHTML=suggestionOptions(modelValues);
}
function openForm(id=null){selectedId=id;const r=id?records.find(x=>x._id===id):{};$('formTitle').textContent=id?'Editar equipo':'Agregar equipo';$('formFields').innerHTML=EDITABLE.map((h,i)=>{const full=(i===0||i===7)?' full':'';const val=String(r?.[h]??'');let field;if(h==='Servicio'){field=`<select id="f${i}" name="${esc(h)}" required><option value="">Selecciona un servicio</option>${services().map(s=>`<option value="${esc(s)}" ${val===s?'selected':''}>${esc(s)}</option>`).join('')}</select>`}else if(h==='Estatus'){const status=canonicalStatus(val);field=`<select id="f${i}" name="${esc(h)}" required><option value="">Selecciona un estatus</option>${VALID_STATUSES.map(x=>`<option value="${x}" ${status===x?'selected':''}>${x}</option>`).join('')}</select>`}else if(h==='Empresa / observaciones'){field=`<textarea id="f${i}" name="${esc(h)}">${esc(val)}</textarea>`}else{const smart=i===1?' list="suggest-equipment"':i===2?' list="suggest-brand"':i===3?' list="suggest-model"':'';field=`<input id="f${i}" name="${esc(h)}" value="${esc(val)}" ${i===1?'required':''}${smart} ${h==='Serial'?'autocomplete="off"':''}>${i===1?'<datalist id="suggest-equipment"></datalist>':i===2?'<datalist id="suggest-brand"></datalist>':i===3?'<datalist id="suggest-model"></datalist>':''}`}return `<div class="field${full}"><label for="f${i}">${esc(h)}${i===1?' *':''}</label>${field}</div>`}).join('');updateSmartSuggestions();$('duplicateWarning').classList.add('hidden');$('formModal').classList.remove('hidden')}
function getFormData(){const o={};EDITABLE.forEach((h,i)=>o[h]=$(`f${i}`).value.trim());o.Servicio=canonicalService(o.Servicio);o.Equipo=sentenceCaseText(o.Equipo);['Marca','Modelo'].forEach(h=>o[h]=o[h].replace(/\s+/g,' '));o.Estatus=canonicalStatus(o.Estatus);return o}
function identityConflict(a,b){const as=usableIdentifier(a&&a.Serial),bs=usableIdentifier(b&&b.Serial),aa=usableIdentifier(a&&a['N.º de bien / nacional']),ba=usableIdentifier(b&&b['N.º de bien / nacional']);return Boolean((as&&bs&&as===bs&&aa&&ba&&aa!==ba)||(aa&&ba&&aa===ba&&as&&bs&&as!==bs))}
function duplicateMatches(data,exceptId){return records.filter(r=>r._id!==exceptId&&(sameEquipment(r,data)||identityConflict(r,data)))}
$('formFields').addEventListener('input',e=>{if(['f1','f2','f3'].includes(e.target.id))updateSmartSuggestions()});
$('formFields').addEventListener('change',e=>{if(['f1','f2','f3'].includes(e.target.id))updateSmartSuggestions()});
$('equipmentForm').addEventListener('submit',e=>{e.preventDefault();const data=getFormData();const dup=duplicateMatches(data,selectedId);if(dup.length){const details=dup.slice(0,4).map(r=>`${r.Equipo||'Equipo'} (Serial ${r.Serial||'—'}, bien ${r['N.º de bien / nacional']||'—'})`).join('; ');const proceed=confirm(`Atención: coincide el serial o el bien nacional con otro registro:\n${details}\n\n¿Deseas guardar de todas formas?`);if(!proceed)return}
 if(selectedId){const i=records.findIndex(r=>r._id===selectedId);records[i]=touchRecord({...records[i],...data,_distinctFrom:[...new Set([...(records[i]._distinctFrom||[]),...dup.map(r=>r._id)])]});toast('Equipo actualizado correctamente')}else{records.unshift(touchRecord({...Object.fromEntries(HEADERS.map(h=>[h,''])),...data,'Hoja de origen':'Registro en aplicación','Fila de origen':'','Revisión':'',_id:uid(),_createdAt:Date.now(),_distinctFrom:dup.map(r=>r._id)}));addRegistrationEvent(data,'Registro manual');toast('Equipo agregado al inventario')}
 persist();closeModal('form');if(selectedId)openDetail(selectedId);});
$('addBtn').addEventListener('click',()=>openForm());$('editBtn').addEventListener('click',()=>{closeModal('detail');openForm(selectedId)});
$('deleteBtn').addEventListener('click',()=>{const r=records.find(x=>x._id===selectedId);if(!r)return;if(confirm(`¿Eliminar “${r.Equipo||'este equipo'}” del inventario central y de todos los dispositivos? Esta acción se sincronizará cuando haya conexión.`)){deletedRecords=deletedRecords.filter(x=>x._id!==r._id);deletedRecords.push({...r,_deleted:true,_deletedReason:'user-delete',_syncUpdatedAt:Date.now()});records=records.filter(x=>x._id!==selectedId);persist();closeModal('detail');toast('Equipo eliminado; sincronizando con la base central')}});
document.addEventListener('click',e=>{const row=e.target.closest('.equipment-row');if(row)openDetail(row.dataset.id);const close=e.target.closest('[data-close]');if(close)closeModal(close.dataset.close)});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.classList.contains('equipment-row')){e.preventDefault();openDetail(e.target.dataset.id)}if(e.key==='Escape'){closeModal('detail');closeModal('form');closeModal('import');closeModal('services');closeModal('history');closeModal('export')}});
$('searchInput').addEventListener('input',render);$('serviceFilter').addEventListener('change',render);$('statusFilter').addEventListener('change',render);$('clearFilters').addEventListener('click',()=>{$('searchInput').value='';$('serviceFilter').value='';$('statusFilter').value='';render()});
function renderHistory(){
 const q=norm($('historySearch').value),svc=$('historyService').value,from=$('historyFrom').value,to=$('historyTo').value;
 const list=registrationHistory.filter(e=>{
  const date=String(e.registeredAt||'').slice(0,10);
  const hay=[e.Equipo,e.Marca,e.Modelo,e.Serial,e.bienNacional,e.Servicio].some(v=>norm(v).includes(q));
  return (!q||hay)&&(!svc||e.Servicio===svc)&&(!from||date>=from)&&(!to||date<=to);
 }).sort((a,b)=>String(b.registeredAt||'').localeCompare(String(a.registeredAt||'')));
 $('historyCount').textContent=`${list.length} registro${list.length===1?'':'s'}`;
 if(!list.length){$('historyResults').innerHTML='<div class="empty">No hay registros de equipos agregados que coincidan con esos filtros.</div>';return}
 $('historyResults').innerHTML=list.slice(0,500).map(e=>{
  const d=e.registeredAt?new Date(e.registeredAt):null;
  const when=d&&!Number.isNaN(d.getTime())?d.toLocaleString('es-VE',{dateStyle:'medium',timeStyle:'short'}):'Fecha no disponible';
  return `<article class="history-row"><div class="history-icon">＋</div><div class="history-main"><strong>${esc(e.Equipo||'Equipo sin nombre')}</strong><div class="history-sub">${esc(e.Marca||'Marca no indicada')} ${esc(e.Modelo||'')}</div><div class="history-sub">Servicio: ${esc(e.Servicio||'Sin servicio')} · Serial: ${esc(e.Serial||'—')} · Bien: ${esc(e.bienNacional||'—')}</div><div class="history-date">${esc(when)} · ${esc(e.source||'Registro')}</div></div><span class="history-tag">Agregado</span></article>`;
 }).join('')+(list.length>500?'<div class="empty">Se muestran los primeros 500 registros. Usa los filtros para acotar la búsqueda.</div>':'');
}
function openHistory(){
 const sf=$('historyService'),old=sf.value;
 sf.innerHTML='<option value="">Todos los servicios</option>'+services().map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');
 if([...sf.options].some(o=>o.value===old))sf.value=old;
 $('historySearch').value='';$('historyFrom').value='';$('historyTo').value='';renderHistory();$('historyModal').classList.remove('hidden');
}
$('historyBtn').addEventListener('click',openHistory);
$('historySearch').addEventListener('input',renderHistory);$('historyService').addEventListener('change',renderHistory);$('historyFrom').addEventListener('change',renderHistory);$('historyTo').addEventListener('change',renderHistory);

function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500)}
$('backupBtn').addEventListener('click',()=>{const payload={app:'Inventario Electromédico CHET',version:2,exportedAt:new Date().toISOString(),headers:HEADERS,records,deletedRecords,registrationHistory};download(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),`Respaldo_Inventario_CHET_${dateStamp()}.json`);toast('Copia de seguridad descargada')});
$('restoreBtn').addEventListener('click',()=>$('restoreFile').click());$('restoreFile').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{const text=await file.text();let parsed=null;let incoming;if(file.name.toLowerCase().endsWith('.csv'))incoming=parseCSV(text);else{parsed=JSON.parse(text);incoming=Array.isArray(parsed)?parsed:parsed.records}if(!Array.isArray(incoming)||!incoming.length)throw Error('El archivo no contiene registros reconocibles');if(!confirm(`Se encontraron ${incoming.length} registros. Restaurar reemplazará el inventario actual de este dispositivo. ¿Continuar?`))return;records=incoming.filter(r=>!r._deleted).map(r=>touchRecord({...Object.fromEntries(HEADERS.map(h=>[h,r[h]??''])),...r,_id:r._id||uid()}));if(Array.isArray(parsed?.deletedRecords))deletedRecords=parsed.deletedRecords.map(r=>({...r,_deleted:true,_id:r._id||uid()}));if(Array.isArray(parsed?.registrationHistory))registrationHistory=parsed.registrationHistory.filter(r=>r&&r._metaType==='registrationEvent');persist();toast(`Inventario restaurado: ${records.length} equipos`)}catch(err){alert('No se pudo restaurar el archivo: '+err.message)}finally{e.target.value=''}});
// Catálogo de servicios: se sincroniza como un registro de metadatos dentro del mismo inventario GitHub.
function openServices(){
 $('servicesList').innerHTML=services().map((name,i)=>`<div class="service-admin-row"><span>${esc(name)}</span><button type="button" class="btn btn-outline service-edit" data-service-index="${i}">Editar</button><button type="button" class="btn btn-danger service-delete" data-service-index="${i}">Eliminar</button></div>`).join('');
 $('servicesModal').classList.remove('hidden');
}
$('manageServicesBtn').addEventListener('click',openServices);
$('addServiceBtn').addEventListener('click',()=>{const raw=prompt('Nombre del nuevo servicio:');if(!raw)return;const name=raw.trim();if(!name)return;const canonical=canonicalService(name);if(services().some(s=>norm(s)===norm(canonical))){alert('Ese servicio ya existe.');return}serviceCatalog.push(canonical);serviceCatalog=[...new Set(serviceCatalog)].sort((a,b)=>a.localeCompare(b,'es'));catalogUpdatedAt=Date.now();persist();openServices();toast('Servicio agregado y enviado a GitHub');});
$('servicesList').addEventListener('click',e=>{
 const edit=e.target.closest('.service-edit'),del=e.target.closest('.service-delete');
 if(edit){const old=services()[Number(edit.dataset.serviceIndex)],raw=prompt('Nuevo nombre del servicio:',old);if(!raw)return;const name=canonicalService(raw.trim());if(!name)return;if(services().some(s=>norm(s)===norm(name)&&norm(s)!==norm(old))){alert('Ya existe un servicio con ese nombre.');return}records.forEach(r=>{if(norm(r.Servicio)===norm(old)){r.Servicio=name;touchRecord(r)}});serviceCatalog=serviceCatalog.map(s=>norm(s)===norm(old)?name:s);serviceCatalog=[...new Set(serviceCatalog)].sort((a,b)=>a.localeCompare(b,'es'));catalogUpdatedAt=Date.now();persist();openServices();toast('Servicio actualizado');}
 if(del){const name=services()[Number(del.dataset.serviceIndex)],used=records.filter(r=>norm(r.Servicio)===norm(name)).length;if(used){alert(`No se puede eliminar: ${used} equipos están asignados a este servicio. Primero reasigna esos equipos.`);return}if(!confirm(`¿Eliminar el servicio “${name}”?`))return;serviceCatalog=serviceCatalog.filter(s=>norm(s)!==norm(name));catalogUpdatedAt=Date.now();persist();openServices();toast('Servicio eliminado');}
});
// Los datos locales anteriores se conservan en una copia separada antes de adoptar GitHub.
function dateStamp(){return new Date().toISOString().slice(0,10)}
function parseCSV(text){const rows=[];let row=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++}else if(c==='"'){quoted=!quoted}else if(c===','&&!quoted){row.push(cell);cell=''}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x!==''))rows.push(row);row=[];cell=''}else cell+=c}row.push(cell);if(row.some(x=>x!==''))rows.push(row);const hs=rows.shift().map(x=>x.replace(/^\uFEFF/,''));return rows.map(a=>Object.fromEntries(hs.map((h,i)=>[h,a[i]??''])))}

// Generador XLSX autónomo con formato institucional; funciona sin bibliotecas externas ni conexión.
const te=new TextEncoder();
function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
function u16(n){return [n&255,(n>>>8)&255]}function u32(n){return [n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255]}
function zipStore(files){const local=[],central=[];let offset=0;const stamp=new Date(),time=((stamp.getHours()<<11)|(stamp.getMinutes()<<5)|(stamp.getSeconds()>>1)),day=(((stamp.getFullYear()-1980)<<9)|((stamp.getMonth()+1)<<5)|stamp.getDate());for(const [name,content] of files){const nb=te.encode(name),data=typeof content==='string'?te.encode(content):content,crc=crc32(data);const lh=new Uint8Array([...u32(0x04034b50),...u16(20),...u16(0),...u16(0),...u16(time),...u16(day),...u32(crc),...u32(data.length),...u32(data.length),...u16(nb.length),...u16(0),...nb,...data]);local.push(lh);const ch=new Uint8Array([...u32(0x02014b50),...u16(20),...u16(20),...u16(0),...u16(0),...u16(time),...u16(day),...u32(crc),...u32(data.length),...u32(data.length),...u16(nb.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset),...nb]);central.push(ch);offset+=lh.length}const csize=central.reduce((n,x)=>n+x.length,0),end=new Uint8Array([...u32(0x06054b50),...u16(0),...u16(0),...u16(files.length),...u16(files.length),...u32(csize),...u32(offset),...u16(0)]);return new Blob([...local,...central,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})}
function xml(s){return String(s??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;')}
function colName(n){let s='';while(n){let r=(n-1)%26;s=String.fromCharCode(65+r)+s;n=Math.floor((n-1)/26)}return s}
function exportStyles(){return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="10"/><color rgb="FF243447"/><name val="Aptos"/></font><font><b/><sz val="18"/><color rgb="FFFFFFFF"/><name val="Aptos Display"/></font><font><b/><sz val="10"/><color rgb="FF24496B"/><name val="Aptos"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Aptos"/></font></fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF173B5E"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF0F6"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8F4EC"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFCEBEC"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD7E0E8"/></left><right style="thin"><color rgb="FFD7E0E8"/></right><top style="thin"><color rgb="FFD7E0E8"/></top><bottom style="thin"><color rgb="FFD7E0E8"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="10"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" horizontal="left" indent="1"/></xf><xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0"/><xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="5" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`}
function makeSheet(rows,serviceName){
 const now=new Date(),date=now.toLocaleDateString('es-VE'),time=now.toLocaleTimeString('es-VE',{hour:'2-digit',minute:'2-digit'}),total=rows.length;
 const counts={OPERATIVO:0,INOPERATIVO:0,DESINCORPORADO:0,'SIN INFORMACIÓN':0};rows.forEach(r=>{const st=canonicalStatus(r.Estatus);if(counts[st]!==undefined)counts[st]++});
 const cols=['Servicio','Equipo','Marca','Modelo','Serial','N.º de bien / nacional','Estatus','Empresa / observaciones'];let body='';
 const put=(r,c,v,style=0)=>{const ref=colName(c)+r;return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`};
 body+=`<row r="1" ht="34" customHeight="1">${put(1,1,'INVENTARIO DE EQUIPOS BIOMÉDICOS',1)}</row>`;
 body+=`<row r="2" ht="22" customHeight="1">${put(2,1,'ELECTROMEDICINA · CIUDAD HOSPITALARIA ENRIQUE TEJERA',2)}</row>`;
 body+=`<row r="3" ht="22">${put(3,1,'SERVICIO',3)}${put(3,2,serviceName,4)}${put(3,3,'FECHA DE EMISIÓN',3)}${put(3,4,`${date} · ${time}`,4)}${put(3,5,'TOTAL DE EQUIPOS',3)}${put(3,6,String(total),4)}${put(3,7,'OPERATIVOS',3)}${put(3,8,String(counts.OPERATIVO),7)}</row>`;
 body+=`<row r="4" ht="22">${put(4,1,'INOPERATIVOS',3)}${put(4,2,String(counts.INOPERATIVO),8)}${put(4,3,'DESINCORPORADOS',3)}${put(4,4,String(counts.DESINCORPORADO),9)}${put(4,5,'SIN INFORMACIÓN',3)}${put(4,6,String(counts['SIN INFORMACIÓN']),6)}${put(4,7,'ÁREA RESPONSABLE',3)}${put(4,8,'ELECTROMEDICINA CHET',4)}</row>`;
 body+=`<row r="5" ht="10"><c r="A5"/></row>`;
 body+=`<row r="6" ht="32" customHeight="1">${cols.map((h,i)=>put(6,i+1,h,5)).join('')}</row>`;
 rows.forEach((r,i)=>{const rn=i+7,vals=[r.Servicio,r.Equipo,r.Marca,r.Modelo,r.Serial,r['N.º de bien / nacional'],canonicalStatus(r.Estatus),r['Empresa / observaciones']];body+=`<row r="${rn}" ht="26" customHeight="1">${vals.map((v,j)=>put(rn,j+1,v??'',j===6?(canonicalStatus(v)==='OPERATIVO'?7:canonicalStatus(v)==='INOPERATIVO'?8:canonicalStatus(v)==='DESINCORPORADO'?9:6):6)).join('')}</row>`});
 const last=Math.max(6,rows.length+6);
 return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:H${last}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="6" topLeftCell="A7" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols><col min="1" max="1" width="24" customWidth="1"/><col min="2" max="2" width="30" customWidth="1"/><col min="3" max="4" width="18" customWidth="1"/><col min="5" max="5" width="20" customWidth="1"/><col min="6" max="6" width="23" customWidth="1"/><col min="7" max="7" width="19" customWidth="1"/><col min="8" max="8" width="34" customWidth="1"/></cols><sheetData>${body}</sheetData><autoFilter ref="A6:H${last}"/><mergeCells count="2"><mergeCell ref="A1:H1"/><mergeCell ref="A2:H2"/></mergeCells><pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0" paperSize="9"/></worksheet>`
}
function updateExportPreview(){const svc=$('exportServiceSelect').value,rows=svc?records.filter(r=>r.Servicio===svc):records;$('exportPreview').textContent=`Se incluirán ${rows.length.toLocaleString('es')} equipos${svc?` del servicio ${svc}`:' de todos los servicios'}.`;}
function openExport(){const sel=$('exportServiceSelect');sel.innerHTML='<option value="">Todos los servicios</option>'+services().map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');sel.value='';updateExportPreview();loadExportWordFields();syncExportFormat();$('exportModal').classList.remove('hidden');loadReportTemplate().catch(()=>{})}
function exportXlsx(){const svc=$('exportServiceSelect').value,rows=records.filter(r=>!svc||r.Servicio===svc).map(r=>({...r,Estatus:canonicalStatus(r.Estatus)})).sort((a,b)=>String(a.Servicio).localeCompare(String(b.Servicio),'es')||String(a.Equipo).localeCompare(String(b.Equipo),'es'));if(!rows.length){alert('No hay equipos registrados para generar este inventario.');return}const label=svc||'Todos los servicios';const files=[['[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],['_rels/.rels',`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],['xl/workbook.xml',`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Inventario CHET" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Inventario CHET'!$A$6:$H$${rows.length+6}</definedName></definedNames></workbook>`],['xl/_rels/workbook.xml.rels',`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],['xl/styles.xml',exportStyles()],['xl/worksheets/sheet1.xml',makeSheet(rows,label)]];download(zipStore(files),`Inventario_CHET_${svc?svc.replace(/[^a-z0-9]+/gi,'_'):'Completo'}_${dateStamp()}.xlsx`);closeModal('export');toast('Informe Excel generado correctamente')}

// ---- Exportar a Word con el formato oficial (membrete INSALUD, pie de página, tablas) ----
// El formato vive en plantilla-informe.js (el mismo del informe semanal). Se carga solo al exportar.
const MESES_ES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const EXPORT_CFG_KEY='chet_informe_semanal_cfg_v1'; // mismo "Para / De" que el informe semanal
const EXPORT_DEFAULT_TO='Ing. Vrenda Delgado / Director (a) General de Infraestructura INSALUD';
const EXPORT_DEFAULT_FROM='Ing Maritza Colina/ Coordinador de Electromedicina CHET';
function localISO(d=new Date()){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
function exportCfgLoad(){try{return JSON.parse(localStorage.getItem(EXPORT_CFG_KEY)||'null')||{}}catch(e){return {}}}
function exportCfgSave(to,from){try{localStorage.setItem(EXPORT_CFG_KEY,JSON.stringify({...exportCfgLoad(),to,from}))}catch(e){}}
function exportFormat(){const r=document.querySelector('input[name="exportFormat"]:checked');return r?r.value:'xlsx'}
function syncExportFormat(){const w=exportFormat()==='docx';$('exportWordFields').hidden=!w;$('exportConfirmBtn').textContent=w?'⇩ Generar Word':'⇩ Generar Excel'}
function loadExportWordFields(){const cfg=exportCfgLoad();$('exportTo').value=cfg.to||EXPORT_DEFAULT_TO;$('exportFrom').value=cfg.from||EXPORT_DEFAULT_FROM;$('exportDate').value=localISO()}
document.querySelectorAll('input[name="exportFormat"]').forEach(r=>r.addEventListener('change',syncExportFormat));
function loadReportTemplate(){
 if(window.WEEKLY_TPL)return Promise.resolve(window.WEEKLY_TPL);
 if(loadReportTemplate.p)return loadReportTemplate.p;
 loadReportTemplate.p=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='plantilla-informe.js?v=42';s.onload=()=>window.WEEKLY_TPL?resolve(window.WEEKLY_TPL):reject(new Error('plantilla vacía'));s.onerror=()=>reject(new Error('plantilla no disponible'));document.head.appendChild(s)}).catch(e=>{loadReportTemplate.p=null;throw e});
 return loadReportTemplate.p;
}
// ZIP con entradas de texto/bytes sin comprimir o ya comprimidas ({bytes,m,crc,us}).
function zipMixed(files){
 const local=[],central=[];let offset=0;const d=new Date(),time=(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1),day=((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate();
 for(const [name,content] of files){
  const nb=te.encode(name);let data,crc,us,m;
  if(typeof content==='string'||content instanceof Uint8Array){data=typeof content==='string'?te.encode(content):content;crc=crc32(data);us=data.length;m=0}
  else{data=content.bytes;crc=content.crc;us=content.us;m=content.m}
  const lh=new Uint8Array([...u32(0x04034b50),...u16(20),...u16(0x0800),...u16(m),...u16(time),...u16(day),...u32(crc),...u32(data.length),...u32(us),...u16(nb.length),...u16(0),...nb]);
  local.push(lh,data);
  central.push(new Uint8Array([...u32(0x02014b50),...u16(20),...u16(20),...u16(0x0800),...u16(m),...u16(time),...u16(day),...u32(crc),...u32(data.length),...u32(us),...u16(nb.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset),...nb]));
  offset+=lh.length+data.length;
 }
 const csize=central.reduce((n,x)=>n+x.length,0);
 const end=new Uint8Array([...u32(0x06054b50),...u16(0),...u16(0),...u16(files.length),...u16(files.length),...u32(csize),...u32(offset),...u16(0)]);
 return new Blob([...local,...central,end],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
function inventoryDocxBody(rows,svcLabel,to,from,fechaCorta){
 const RPR=o=>`<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${o.b?'<w:b/><w:bCs/>':''}${o.color?`<w:color w:val="${o.color}"/>`:''}<w:sz w:val="${o.sz||22}"/><w:szCs w:val="${o.sz||22}"/><w:lang w:val="es-VE"/></w:rPr>`;
 const run=(t,o={})=>`<w:r>${RPR(o)}<w:t xml:space="preserve">${xml(t)}</w:t></w:r>`;
 const par=(runs,o={})=>`<w:p><w:pPr><w:pStyle w:val="Textoindependiente"/>${o.keep?'<w:keepNext/>':''}${o.before?`<w:spacing w:before="${o.before}" w:after="0"/>`:''}${RPR(o)}</w:pPr>${runs}</w:p>`;
 const BOLD={b:true},T={sz:22};
 const cell=(w,text,o={})=>`<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.fill?`<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>`:''}<w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:pStyle w:val="Textoindependiente"/><w:spacing w:before="40" w:after="40"/>${o.center?'<w:jc w:val="center"/>':''}${RPR({...o,sz:16})}</w:pPr>${run(text,{...o,sz:16})}</w:p></w:tc>`;
 const table=(widths,head,body)=>{
  const tr=(cells,hdr)=>`<w:tr><w:trPr><w:cantSplit/>${hdr?'<w:tblHeader/>':''}</w:trPr>${cells}</w:tr>`;
  const B='<w:{k} w:val="single" w:sz="4" w:space="0" w:color="BFC9D6"/>';
  const borders=['top','left','bottom','right','insideH','insideV'].map(k=>B.replace('{k}',k)).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a,b)=>a+b,0)}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="70" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${widths.map(w=>`<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
   +tr(head.map((h,i)=>cell(widths[i],h,{b:true,color:'FFFFFF',fill:'263375',center:true})).join(''),true)
   +body.map(r=>tr(r.map((c,i)=>cell(widths[i],c.t,c)).join(''))).join('')+'</w:tbl>';
 };
 const stMeta=st=>st==='OPERATIVO'?{fill:'E8F4EC',color:'18865B',b:true,center:true}:st==='INOPERATIVO'?{fill:'FCEBEC',color:'B83C42',b:true,center:true}:st==='DESINCORPORADO'?{fill:'EAF0F6',color:'526579',b:true,center:true}:st==='SIN INFORMACIÓN'?{fill:'FFF4D6',color:'8A6500',b:true,center:true}:{center:true};
 const count=list=>{const c={OPERATIVO:0,INOPERATIVO:0,DESINCORPORADO:0,'SIN INFORMACIÓN':0};list.forEach(r=>{const s=canonicalStatus(r.Estatus);if(c[s]!==undefined)c[s]++});return c};
 const groups=new Map();rows.forEach(r=>{const k=r.Servicio||'Sin servicio';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r)});
 const tot=count(rows);
 let b=par('',{...BOLD})+par('',{...BOLD});
 b+=par(run('Para:',{b:true})+run(' '+to,T))+par(run('De: ',{b:true})+run(from,T))+par(run('Fecha',{b:true})+run(': '+fechaCorta,T));
 b+=par(run('INVENTARIO DE EQUIPOS BIOMÉDICOS',BOLD),{...BOLD,before:120});
 b+=par(run('Servicio: ',BOLD)+run(svcLabel,T),{});
 b+=par(run(`Total de equipos: ${rows.length} · Operativos: ${tot.OPERATIVO} · Inoperativos: ${tot.INOPERATIVO} · Desincorporados: ${tot.DESINCORPORADO} · Sin información: ${tot['SIN INFORMACIÓN']}`,T));
 b+=par('');
 if(groups.size>1){
  b+=par(run('RESUMEN POR SERVICIO',BOLD),{...BOLD,keep:true});
  const W=[3159,800,1200,1300,1600,1500];
  const body=[...groups].map(([k,l])=>{const c=count(l);return [{t:k},{t:String(l.length),center:true},{t:String(c.OPERATIVO),center:true},{t:String(c.INOPERATIVO),center:true},{t:String(c.DESINCORPORADO),center:true},{t:String(c['SIN INFORMACIÓN']),center:true}]});
  body.push([{t:'TOTAL',b:true,fill:'EAF0F6'},{t:String(rows.length),b:true,center:true,fill:'EAF0F6'},{t:String(tot.OPERATIVO),b:true,center:true,fill:'EAF0F6'},{t:String(tot.INOPERATIVO),b:true,center:true,fill:'EAF0F6'},{t:String(tot.DESINCORPORADO),b:true,center:true,fill:'EAF0F6'},{t:String(tot['SIN INFORMACIÓN']),b:true,center:true,fill:'EAF0F6'}]);
  b+=table(W,['Servicio','Total','Operativos','Inoperativos','Desincorporados','Sin información'],body)+par('');
 }
 const W=[400,1500,1000,950,1150,1100,1350,1909];
 for(const [k,list] of groups){
  b+=par(run(k,BOLD)+run(`  (${list.length} equipo${list.length===1?'':'s'})`,T),{...BOLD,keep:true,before:200});
  const body=list.map((r,i)=>{const st=canonicalStatus(r.Estatus);return [{t:String(i+1),center:true},{t:r.Equipo||''},{t:r.Marca||''},{t:r.Modelo||''},{t:r.Serial||''},{t:r['N.º de bien / nacional']||''},{t:st,...stMeta(st)},{t:r['Empresa / observaciones']||''}]});
  b+=table(W,['N.º','Equipo','Marca','Modelo','Serial','N.º de bien','Estatus','Observaciones'],body)+par('');
 }
 return b;
}
function inventoryDocxBlob(rows,svcLabel,to,from,docDate,tpl){
 const dd=String(docDate.getDate()).padStart(2,'0'),mm=String(docDate.getMonth()+1).padStart(2,'0'),yy=String(docDate.getFullYear()).slice(-2);
 const body=inventoryDocxBody(rows,svcLabel,to,from,`${dd}/${mm}/${yy}`);
 const fechaLarga=`${dd} de ${MESES_ES[docDate.getMonth()]} ${docDate.getFullYear()}`;
 const unb64=s=>{const bin=atob(s),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u};
 return zipMixed(tpl.files.map(([name,method,crc,us,data])=>{
  if(name==='word/document.xml')return [name,tpl.head+body+tpl.sect];
  if(name==='word/header1.xml')return [name,tpl.header.replace(/@@FECHA@@/g,fechaLarga)];
  return [name,{bytes:unb64(data),m:method,crc,us}];
 }));
}
function exportRows(){const svc=$('exportServiceSelect').value;return {svc,rows:records.filter(r=>!svc||r.Servicio===svc).map(r=>({...r,Estatus:canonicalStatus(r.Estatus)})).sort((a,b)=>String(a.Servicio).localeCompare(String(b.Servicio),'es')||String(a.Equipo).localeCompare(String(b.Equipo),'es'))}}
async function exportDocx(){
 const {svc,rows}=exportRows();
 if(!rows.length){alert('No hay equipos registrados para generar este inventario.');return}
 const to=$('exportTo').value.trim()||EXPORT_DEFAULT_TO,from=$('exportFrom').value.trim()||EXPORT_DEFAULT_FROM;
 const iso=$('exportDate').value||localISO(),[y,mo,d]=iso.split('-').map(Number),docDate=new Date(y,mo-1,d);
 let tpl;try{tpl=await loadReportTemplate()}catch(e){alert('No se pudo cargar el formato oficial del Word. Revisa la conexión e inténtalo de nuevo.');return}
 exportCfgSave(to,from);
 download(inventoryDocxBlob(rows,svc||'Todos los servicios',to,from,docDate,tpl),`Inventario_CHET_${svc?svc.replace(/[^a-z0-9]+/gi,'_'):'Completo'}_${localISO(docDate)}.docx`);
 closeModal('export');toast('Inventario en Word generado correctamente');
}
function exportConfirm(){exportFormat()==='docx'?exportDocx():exportXlsx()}
$('exportBtn').addEventListener('click',openExport);$('exportServiceSelect').addEventListener('change',updateExportPreview);$('exportConfirmBtn').addEventListener('click',exportConfirm);
$('dedupeBtn').addEventListener('click',removeDuplicateRecords);

// -------- Limpieza rápida de equipos duplicados --------
function removeDuplicateRecords(){
 if(records.length<2){toast('No hay suficientes registros para revisar');return}
 // Solo se fusionan registros con serial o bien nacional coincidente y sin identificadores contradictorios.
 const groups=[];let withoutIdentity=0;
 records.forEach(r=>{
  const hasIdentity=!!equipmentIdentity(r);
  if(!hasIdentity)withoutIdentity++;
  const group=hasIdentity?groups.find(g=>g.every(existing=>canAutoMerge(existing,r))):null;
  if(group)group.push(r);else groups.push([r]);
 });
 const duplicates=groups.filter(g=>g.length>1);
 const removed=duplicates.reduce((n,g)=>n+g.length-1,0);
 if(!removed){toast(withoutIdentity?`No hay duplicados identificables; ${withoutIdentity} equipos sin serial ni bien se dejaron intactos`:'No se encontraron equipos duplicados');return}
 const confirmed=confirm(`Se encontraron ${duplicates.length} grupos duplicados (${removed} registros repetidos). Se conservará un solo registro por serial o bien nacional y se combinarán los datos faltantes.${withoutIdentity?`\n\n${withoutIdentity} equipos sin serial ni bien nacional se dejarán intactos para no borrar equipos físicos diferentes.`:''}\n\n¿Continuar? Se recomienda crear primero una copia de seguridad.`);
 if(!confirmed)return;
 const keepIds=new Set(),duplicateKeeperById=new Map();
 for(const group of groups.values()){
  if(group.length===1){keepIds.add(group[0]._id);continue}
  // Conserva como principal el registro con más campos completos.
  const ranked=[...group].sort((a,b)=>EDITABLE.filter(h=>String(b[h]||'').trim()).length-EDITABLE.filter(h=>String(a[h]||'').trim()).length);
  const merged={...ranked[0]};
  for(const h of HEADERS){
   if(!String(merged[h]??'').trim()){
    const source=ranked.find(r=>String(r[h]??'').trim());
    if(source)merged[h]=source[h];
   }
  }
  keepIds.add(merged._id);
  for(const duplicate of group){if(duplicate._id!==merged._id)duplicateKeeperById.set(duplicate._id,merged._id)}
  const index=records.findIndex(r=>r._id===merged._id);
  records[index]=merged;
 }
 const stamp=Date.now();
 const removedRows=records.filter(r=>!keepIds.has(r._id));
 // El tombstone identifica al registro repetido y al ID superviviente. Así
 // otros teléfonos no reponen la copia borrada, pero tampoco borran el equipo conservado.
 const removedIds=new Set(removedRows.map(r=>r._id));
 deletedRecords=deletedRecords.filter(r=>!removedIds.has(r._id));
 deletedRecords.push(...removedRows.map(r=>({...r,_deleted:true,_duplicateOfId:duplicateKeeperById.get(r._id)||null,_deletedReason:'duplicate-cleanup',_syncUpdatedAt:stamp})));
 records=records.filter(r=>keepIds.has(r._id));
 records.forEach(r=>{r._syncUpdatedAt=stamp});
 persist();
 toast(`Limpieza completada: se eliminaron ${removed} duplicados; sincronizando con la base central`);
}

// -------- Importación local de documentos (solo afecta al inventario) --------
let pendingImports=[];
$('importBtn').addEventListener('click',()=>$('importFile').click());
$('importFile').addEventListener('change',async e=>{
 const file=e.target.files?.[0];if(!file)return;
 try{
  toast('Analizando documento…');
  const ext=file.name.toLowerCase().split('.').pop();let found=[];
  if(ext==='xlsx') found=await readXlsx(file);
  else if(ext==='docx') found=await readDocx(file);
  else if(ext==='csv') found=parseCSV(await file.text()).map(normalizeImportedRow).filter(r=>r.Equipo);
  else if(ext==='txt') found=parseFreeText(await file.text());
  else if(ext==='pdf') found=parsePdfText(await file.arrayBuffer());
  else throw Error('Formato no compatible. Usa XLSX, DOCX, CSV, TXT o PDF.');
  found=found.map(normalizeImportedRow).filter(r=>r.Equipo);
  // Consolidar posibles duplicados dentro del propio documento.
  found=found.filter((r,i,arr)=>{const identity=equipmentIdentity(r);if(!identity)return true;return arr.findIndex(other=>sameEquipment(other,r))===i});
  if(!found.length)throw Error('No pude identificar equipos. Comprueba que el documento contenga nombres de equipos o una tabla con sus datos.');
  pendingImports=found.map((r,i)=>({...r,_importId:'imp-'+i,_dup:duplicateMatches(r).length>0}));
  showImportPreview(file.name);
 }catch(err){alert('No se pudo analizar el documento: '+err.message)}
 finally{e.target.value=''}
});
function showImportPreview(name){
 $('importTitle').textContent='Revisar equipos encontrados';
 const dup=pendingImports.filter(r=>r._dup).length;
 $('importSummary').textContent=`Archivo: ${name}. Se identificaron ${pendingImports.length} posibles equipos; ${dup} coinciden con registros existentes por serial o bien nacional. Revisa y selecciona cuáles deseas agregar.`;
 $('importPreview').innerHTML=pendingImports.map((r,i)=>`<label class="import-item ${r._dup?'duplicate':''}"><input type="checkbox" data-import-index="${i}" ${r._dup?'':'checked'}><span><strong>${esc(r.Equipo||'Equipo sin nombre')}${r._dup?'<em class="import-badge">Posible duplicado</em>':''}</strong><small>Servicio: ${esc(r.Servicio||'—')} · Marca: ${esc(r.Marca||'—')} · Modelo: ${esc(r.Modelo||'—')}<br>Serial: ${esc(r.Serial||'—')} · Bien nacional: ${esc(r['N.º de bien / nacional']||'—')}<br>${esc(r['Empresa / observaciones']||'')}</small></span></label>`).join('');
 $('confirmImportBtn').textContent=`Agregar seleccionados`;
 $('importModal').classList.remove('hidden');
}
$('confirmImportBtn').addEventListener('click',()=>{
 const indexes=[...$('importPreview').querySelectorAll('input[type=checkbox]:checked')].map(x=>Number(x.dataset.importIndex));
 if(!indexes.length){alert('Selecciona al menos un equipo.');return}
 let added=0,skipped=0;
 for(const i of indexes){const r=pendingImports[i];if(!r)continue;
  // La verificación se repite al confirmar, por si ya se añadió durante la revisión.
  if(duplicateMatches(r).length){skipped++;continue}
  const imported={...Object.fromEntries(HEADERS.map(h=>[h,''])),...Object.fromEntries(EDITABLE.map(h=>[h,r[h]||''])),
   'Hoja de origen':'Importación de documento','Fila de origen':'','Revisión':'Importado; verificar datos',_id:uid(),_createdAt:Date.now()};
  records.unshift(touchRecord(imported));addRegistrationEvent(imported,'Importación de documento');added++;
 }
 persist();$('importModal').classList.add('hidden');pendingImports=[];
 toast(`Importados ${added} equipos${skipped?`; omitidos ${skipped} duplicados`:''}`);
 if(skipped)alert(`Se agregaron ${added} equipos. Se omitieron ${skipped} porque coinciden con serial o bien nacional ya registrados.`);
});
function normalizeHeader(h){
 const n=norm(h).replace(/[^a-z0-9]+/g,' ').trim();
 const map={
  servicio:['servicio','area','area servicio','ubicacion','ubicacion servicio','departamento'],
  equipo:['equipo','nombre equipo','nombre del equipo','descripcion','descripcion equipo','activo','nombre activo','equipo medico','bien'],
  marca:['marca','fabricante'],
  modelo:['modelo','model'],
  serial:['serial','n serial','numero serial','numero de serie','serie','serial number','sn'],
  bien:['n de bien nacional','numero de bien nacional','bien nacional','n bien nacional','nacional','codigo patrimonial','codigo activo','n de activo','activo fijo','codigo de bien','bien','n activo'],
  estatus:['estatus','estado','status','condicion'],
  observaciones:['empresa observaciones','observaciones','empresa','proveedor','notas','comentarios']
 };
 for(const [key,aliases] of Object.entries(map))if(aliases.includes(n))return key;
 return n;
}
function normalizeImportedRow(raw){
 const out=Object.fromEntries(HEADERS.map(h=>[h,'']));
 for(const [k,v] of Object.entries(raw||{})){
  const key=normalizeHeader(k),val=String(v??'').trim();
  if(key==='servicio')out.Servicio=canonicalService(val);
  else if(key==='equipo')out.Equipo=sentenceCaseText(val);
  else if(key==='marca')out.Marca=val;
  else if(key==='modelo')out.Modelo=val;
  else if(key==='serial')out.Serial=val;
  else if(key==='bien')out['N.º de bien / nacional']=val;
  else if(key==='estatus')out.Estatus=val;
  else if(key==='observaciones')out['Empresa / observaciones']=val;
 }
 return out;
}
function parseFreeText(text){
 const cleaned=String(text||'').replace(/\r/g,'').replace(/\u00a0/g,' ').replace(/[ \t]+/g,' ');
 const blocks=cleaned.split(/\n\s*\n|(?=^\s*(?:equipo\s*:|servicio\s*:|activo\s*:))/gmi).map(x=>x.trim()).filter(Boolean);
 const result=[];
 for(const block of blocks){
  const row={};const lines=block.split('\n').map(x=>x.trim()).filter(Boolean);
  for(const line of lines){
   const m=line.match(/^\s*([^:：\-–]{2,45})\s*[:：]\s*(.*?)\s*$/);
   if(m){const key=normalizeHeader(m[1]);const value=m[2].trim();
    if(['servicio','equipo','marca','modelo','serial','bien','estatus','observaciones'].includes(key))row[key]=[row[key],value].filter(Boolean).join(' ');}
  }
  // Reconoce etiquetas frecuentes dentro de un mismo párrafo.
  const flat=lines.join(' | ');
  const patterns=[
   ['servicio',/(?:servicio|área|area|ubicación)\s*[:\-]\s*([^|,;\n]+)/i],
   ['equipo',/(?:equipo|descripción|descripcion|activo)\s*[:\-]\s*([^|,;\n]+)/i],
   ['marca',/(?:marca|fabricante)\s*[:\-]\s*([^|,;\n]+)/i],
   ['modelo',/(?:modelo)\s*[:\-]\s*([^|,;\n]+)/i],
   ['serial',/(?:serial|n[úu]mero de serie|n[º°.]?\s*serie)\s*[:\-]\s*([A-Z0-9._/-]+)/i],
   ['bien',/(?:bien nacional|n[úu]mero de bien|c[óo]digo patrimonial|n[º°.]?\s*de activo)\s*[:\-]\s*([A-Z0-9._/-]+)/i],
   ['estatus',/(?:estatus|estado|condici[óo]n)\s*[:\-]\s*([^|,;\n]+)/i]
  ];
  for(const [k,re] of patterns){const m=flat.match(re);if(m&&!row[k])row[k]=m[1].trim()}
  if(!row.equipo){
   const candidate=lines.find(l=>!/^[-•*]\s*$/.test(l)&&!/(servicio|marca|modelo|serial|bien nacional|estatus)\s*[:：]/i.test(l));
   if(candidate){row.equipo=candidate.replace(/^[-•*]\s*/,'').replace(/^\d+[.)-]\s*/,'').slice(0,140)}
  }
  if(row.equipo){const normalized=normalizeImportedRow(row);normalized['Empresa / observaciones']=row.observaciones||'';result.push(normalized)}
 }
 return result;
}
async function unzipEntries(buffer){
 const bytes=new Uint8Array(buffer),view=new DataView(buffer);let eocd=-1;
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65558);i--){if(view.getUint32(i,true)===0x06054b50){eocd=i;break}}
 if(eocd<0)throw Error('El archivo comprimido no tiene una estructura válida');
 const count=view.getUint16(eocd+10,true),centralOffset=view.getUint32(eocd+16,true),files={};let p=centralOffset;
 for(let n=0;n<count;n++){
  if(view.getUint32(p,true)!==0x02014b50)break;
  const method=view.getUint16(p+10,true),csize=view.getUint32(p+20,true),nlen=view.getUint16(p+28,true),elen=view.getUint16(p+30,true),clen=view.getUint16(p+32,true),local=view.getUint32(p+42,true);
  const name=new TextDecoder().decode(bytes.slice(p+46,p+46+nlen));const lp=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true);
  const data=bytes.slice(lp,lp+csize);let raw;
  if(method===0)raw=data;else if(method===8){if(!('DecompressionStream'in window))throw Error('Este navegador no permite descomprimir el documento.');const ds=new DecompressionStream('deflate-raw');raw=new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer())}else{p+=46+nlen+elen+clen;continue}
  files[name]=new TextDecoder().decode(raw);p+=46+nlen+elen+clen;
 }
 return files;
}
async function readXlsx(file){
 const files=await unzipEntries(await file.arrayBuffer());
 const shared=files['xl/sharedStrings.xml']? [...files['xl/sharedStrings.xml'].matchAll(/<si[\s\S]*?<\/si>/g)].map(m=>[...m[0].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x=>xmlDecode(x[1])).join('')):[];
 const sheet=files['xl/worksheets/sheet1.xml'];if(!sheet)throw Error('No encontré una hoja de cálculo legible en el XLSX.');
 const rows=[...sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(m=>{
  const cells=[];for(const c of m[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)){
   const ref=(c[1].match(/\br="([A-Z]+)\d+"/)||[])[1]||'A';let col=0;for(const ch of ref)col=col*26+ch.charCodeAt(0)-64;
   const type=(c[1].match(/\bt="([^"]+)"/)||[])[1]||'',v=(c[2].match(/<v>([\s\S]*?)<\/v>/)||[])[1];
   let value=v?xmlDecode(v):'';
   if(type==='s')value=shared[Number(v)]??'';
   else if(type==='inlineStr')value=[...c[2].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x=>xmlDecode(x[1])).join('');
   cells[col-1]=value;
  }return cells;
 });
 if(!rows.length)throw Error('La hoja Excel está vacía.');
 const at=rows.slice(0,15).findIndex(r=>Array.from(r,normalizeHeader).includes('equipo'));if(at>0)rows.splice(0,at);
 const headers=Array.from(rows.shift(),x=>String(x||'').trim());
 return rows.map(row=>Object.fromEntries(headers.map((h,i)=>[h,row[i]??''])));
}
function xmlDecode(s){return String(s||'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16)))}
async function readDocx(file){
 const files=await unzipEntries(await file.arrayBuffer()),doc=files['word/document.xml'];if(!doc)throw Error('No encontré el contenido del documento Word.');
 const xmlDoc=new DOMParser().parseFromString(doc,'application/xml'),ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const textOf=el=>[...el.getElementsByTagNameNS(ns,'t')].map(t=>t.textContent).join('');
 const rows=[];
 for(const table of [...xmlDoc.getElementsByTagNameNS(ns,'tbl')]){
  const trs=[...table.getElementsByTagNameNS(ns,'tr')];if(!trs.length)continue;
  const matrix=trs.map(tr=>[...tr.getElementsByTagNameNS(ns,'tc')].map(textOf));
  if(matrix.length>1){const headers=matrix[0];for(const cells of matrix.slice(1))rows.push(Object.fromEntries(headers.map((h,i)=>[h,cells[i]||''])))}
 }
 if(rows.length)return rows;
 const paragraphs=[...xmlDoc.getElementsByTagNameNS(ns,'p')].map(textOf).filter(Boolean);
 return parseFreeText(paragraphs.join('\n\n'));
}
function parsePdfText(buffer){
 const raw=new TextDecoder('latin1').decode(buffer);
 // Extracción básica de cadenas PDF no cifradas; no interpreta OCR ni todos los filtros PDF.
 const chunks=[];for(const m of raw.matchAll(/\(((?:\\.|[^\\)]){2,})\)\s*Tj/g))chunks.push(m[1].replace(/\\([()\\])/g,'$1').replace(/\\n/g,' '));
 for(const m of raw.matchAll(/\[((?:.|\n)*?)\]\s*TJ/g)){for(const x of m[1].matchAll(/\(((?:\\.|[^\\)])*)\)/g))chunks.push(x[1].replace(/\\([()\\])/g,'$1'))}
 const text=chunks.join('\n');if(text.trim().length<15)throw Error('No pude extraer texto de este PDF. Si es un escaneo o imagen, necesita OCR; esta versión todavía no procesa PDF escaneados.');
 return parseFreeText(text);
}

init();
