(function(){
'use strict';
const data=window.CHET_COMPONENTS||[], $=id=>document.getElementById(id);
const input=$('componentCode'), results=$('componentResults'), status=$('componentStatus');
if(!input||!results)return;
const norm=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const key='chet_component_history_v1';
let history=[];try{history=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(history))history=[];}catch(_){}
function saveHistory(q){history=[q,...history.filter(x=>x!==q)].slice(0,12);try{localStorage.setItem(key,JSON.stringify(history));}catch(_){}drawHistory();}
function drawHistory(){const host=$('componentHistory');if(!host)return;host.innerHTML='';if(!history.length){host.textContent='Todavía no hay búsquedas guardadas en este dispositivo.';return;}history.forEach(q=>{const b=document.createElement('button');b.type='button';b.className='component-history-item';b.textContent=q;b.addEventListener('click',()=>{input.value=q;identify();});host.appendChild(b);});}
function el(tag,cls,txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;}
function field(host,label,value){const d=el('div','component-field');d.appendChild(el('b','',label));d.appendChild(el('span','',value||'No especificado en esta ficha.'));host.appendChild(d);}
const specs={
 LM358:[['Alimentación','3 a 32 V (simple) o ±1.5 a ±16 V (dual), familia TI clásica'],['GBW típico','1 MHz'],['Slew rate típico','0.3 V/µs'],['Canales','2 amplificadores'],['Nota','Valores de referencia de la variante TI LM358; confirmar sufijo y condiciones.']],
 NE555:[['Alimentación','4.5 a 16 V (NE555 bipolar TI)'],['Corriente de salida','Hasta ±200 mA, límite dependiente de condiciones térmicas/eléctricas'],['Frecuencia','Hasta cientos de kHz; no asumir frecuencia garantizada sin revisar condiciones'],['Temporizadores','1'],['Nota','No extrapolar estos valores a TLC555 u otras variantes CMOS.']],
 '1N4007':[['Tensión inversa repetitiva (VRRM)','1000 V'],['Corriente rectificada media (IF(AV))','1 A'],['Corriente de sobrecarga no repetitiva','30 A (forma de onda y condiciones de hoja)'],['Encapsulado habitual','DO-204AL / DO-41 axial'],['Nota','Consultar curva térmica y condiciones de montaje del fabricante.']],
 BC547:[['VCEO','45 V (BC547, según hoja onsemi)'],['Corriente de colector continua','100 mA máx. (según condiciones de hoja)'],['Disipación','Depende de encapsulado y montaje; revisar reducción térmica'],['Polaridad','NPN'],['Nota','Los grupos A/B/C corresponden a rangos de ganancia; verificar sufijo.']],
 '7805':[['Salida nominal','+5 V'],['Corriente de salida','Depende del fabricante, encapsulado y disipación; no asumir 1.5 A en cualquier montaje'],['Tensión de entrada máxima','Depende de la variante; ejemplo ST L7805: consultar hoja enlazada'],['Dropout','Regulador lineal clásico; requiere margen de entrada'],['Nota','7805 es una designación genérica. No existe pinout universal por el código solo.']],
 IRFZ44N:[['VDS máximo','55 V'],['ID máximo','49 A a condiciones de carcasa especificadas en hoja; no es corriente práctica sin diseño térmico'],['RDS(on) máx.','17.5 mΩ a VGS = 10 V (hoja Infineon indicada)'],['VGS de accionamiento','Especificación RDS(on) a 10 V; VGS(th) no garantiza conducción plena'],['Nota','Revisar SOA, Qg, temperatura y disipador.']],
 TL071:[['Alimentación','Hasta ±18 V en la familia clásica TI (ver límites de hoja)'],['GBW típico','3 MHz'],['Slew rate típico','13 V/µs'],['Tipo de entrada','JFET'],['Nota','No asumir rail-to-rail ni equivalencia con LM358.']],
 ATMEGA328P:[['Alimentación','1.8 a 5.5 V (según velocidad y condiciones)'],['Frecuencia máxima','Hasta 20 MHz en condiciones de tensión especificadas'],['Flash','32 KB'],['SRAM / EEPROM','2 KB / 1 KB'],['GPIO','Hasta 23 líneas programables, según encapsulado y funciones multiplexadas']]
};
const pins={
 LM358:{title:'LM358P · PDIP-8 · vista superior',left:['1 · OUT A','2 · IN− A','3 · IN+ A','4 · V− / GND'],right:['8 · V+','7 · OUT B','6 · IN− B','5 · IN+ B']},
 NE555:{title:'NE555P · PDIP-8 · vista superior',left:['1 · GND','2 · TRIG','3 · OUT','4 · RESET'],right:['8 · VCC','7 · DISCH','6 · THRES','5 · CTRL']},
 TL071:{title:'TL071CP · PDIP-8 · vista superior',left:['1 · OFFSET N1','2 · IN−','3 · IN+','4 · VCC−'],right:['8 · NC','7 · VCC+','6 · OUT','5 · OFFSET N2']},
 IRFZ44N:{title:'IRFZ44N · TO-220AB · vista frontal',single:['1 · GATE','2 · DRAIN','3 · SOURCE','Pestaña metálica · DRAIN']},
 BC547:{title:'BC547 · TO-92 · vista frontal según hoja onsemi',single:['1 · COLLECTOR','2 · BASE','3 · EMITTER']},
 '1N4007':{title:'1N4007 · diodo axial',single:['ÁNODO (A)  ───|>|───  CÁTODO (K)','La banda del cuerpo identifica el cátodo.']},
 ATMEGA328P:{title:'ATmega328P · PDIP-28 · vista superior',left:['1 · PC6/RESET','2 · PD0/RXD','3 · PD1/TXD','4 · PD2/INT0','5 · PD3/INT1','6 · PD4/T0','7 · VCC','8 · GND','9 · PB6/XTAL1','10 · PB7/XTAL2','11 · PD5/T1','12 · PD6/AIN0','13 · PD7/AIN1','14 · PB0/ICP1'],right:['28 · PC5/SCL','27 · PC4/SDA','26 · PC3/ADC3','25 · PC2/ADC2','24 · PC1/ADC1','23 · PC0/ADC0','22 · GND','21 · AREF','20 · AVCC','19 · PB5/SCK','18 · PB4/MISO','17 · PB3/MOSI','16 · PB2/SS','15 · PB1/OC1A']}
};
function svgNode(tag,attrs,parent){const n=document.createElementNS('http://www.w3.org/2000/svg',tag);Object.keys(attrs||{}).forEach(k=>n.setAttribute(k,attrs[k]));if(parent)parent.appendChild(n);return n;}
function svgText(svg,x,y,text,anchor='middle',size=12){const t=svgNode('text',{x,y,'text-anchor':anchor,'font-size':size,fill:'currentColor','font-family':'system-ui, sans-serif'},svg);t.textContent=text;return t;}
function drawPinGraphic(code){
 const p=pins[code];if(!p)return null;
 const wrap=el('div','component-pin-visual');const cap=el('div','component-pin-caption',p.title);wrap.appendChild(cap);
 const svg=svgNode('svg',{viewBox:code==='ATMEGA328P'?'0 0 520 430':p.left?'0 0 390 220':'0 0 390 180',role:'img','aria-label':'Diagrama de pines '+p.title},null);
 svg.style.width='100%';svg.style.maxWidth=code==='ATMEGA328P'?'520px':'390px';svg.style.height='auto';svg.style.display='block';svg.style.margin='auto';
 const isDIP=!!p.left, y0=code==='ATMEGA328P'?28:35, gap=code==='ATMEGA328P'?27:36, h=code==='ATMEGA328P'?390:150;
 if(isDIP){
   const cx=code==='ATMEGA328P'?260:195, w=code==='ATMEGA328P'?130:105, top=y0, bottom=top+h;
   svgNode('rect',{x:cx-w/2,y:top,width:w,height:h,rx:code==='ATMEGA328P'?12:8,fill:'#24364b',stroke:'#8da3bb','stroke-width':2},svg);
   svgNode('path',{d:`M ${cx-18} ${top} Q ${cx} ${top+20} ${cx+18} ${top}`,fill:'none',stroke:'#cbd5e1','stroke-width':3},svg);
   svgText(svg,cx,top+h/2,code, 'middle',code==='ATMEGA328P'?12:13);
   const count=p.left.length;
   p.left.forEach((v,i)=>{const y=top+16+i*((h-32)/(count-1));svgNode('line',{x1:cx-w/2-20,y1:y,x2:cx-w/2,y2:y,stroke:'#94a3b8','stroke-width':3},svg);svgText(svg,cx-w/2-25,y+4,v,'end',code==='ATMEGA328P'?10:11);});
   p.right.forEach((v,i)=>{const y=top+16+i*((h-32)/(p.right.length-1));svgNode('line',{x1:cx+w/2,y1:y,x2:cx+w/2+20,y2:y,stroke:'#94a3b8','stroke-width':3},svg);svgText(svg,cx+w/2+25,y+4,v,'start',code==='ATMEGA328P'?10:11);});
 } else if(code==='IRFZ44N'||code==='BC547'){
   const isFet=code==='IRFZ44N', x=isFet?145:150, y=30, w=isFet?100:90, hh=isFet?75:85;
   svgNode('rect',{x,y,width:w,height:hh,rx:isFet?7:35,fill:'#26384b',stroke:'#94a3b8','stroke-width':2},svg);
   svgText(svg,x+w/2,y+hh/2+5,isFet?'IRFZ44N':'BC547','middle',13);
   (p.single||[]).forEach((v,i)=>{const px=isFet?x+20+i*30:x+18+i*27;svgNode('line',{x1:px,y1:y+hh,x2:px,y2:145,stroke:'#94a3b8','stroke-width':4},svg);svgText(svg,px,163,v,'middle',10);});
   if(isFet)svgText(svg,x+w/2,20,'Pestaña = DRAIN','middle',11);
 } else {
   svgNode('line',{x1:80,y1:90,x2:310,y2:90,stroke:'#94a3b8','stroke-width':4},svg);
   svgNode('path',{d:'M 175 65 L 215 90 L 175 115 Z',fill:'#60a5fa',stroke:'#1d4ed8','stroke-width':2},svg);
   svgNode('line',{x1:215,y1:60,x2:215,y2:120,stroke:'#60a5fa','stroke-width':5},svg);
   svgText(svg,80,72,'ÁNODO','middle',12);svgText(svg,310,72,'CÁTODO','middle',12);
   svgText(svg,195,150,'Banda del cuerpo = cátodo','middle',11);
 }
 wrap.appendChild(svg);return wrap;
}
function makeCard(c,level){
 const card=el('article','component-card');card.appendChild(el('span','component-badge',level));card.appendChild(el('h3','',c.name));
 card.appendChild(el('p','qmeta',c.type+' · '+c.family+' · Fabricante: '+c.maker));
 const grid=el('div','component-grid');
 field(grid,'Función y principio de funcionamiento',c.function+' '+c.principle);
 field(grid,'Encapsulado',c.packages);field(grid,'Características eléctricas generales',c.electrical);
 field(grid,'Aplicaciones en equipos biomédicos',c.applications);field(grid,'Símbolo electrónico',c.symbol);field(grid,'Precauciones de instalación y sustitución',c.precautions);
 card.appendChild(grid);
 if(specs[c.code]){
   card.appendChild(el('h4','','Parámetros técnicos de referencia'));
   const sg=el('div','component-grid');specs[c.code].forEach(x=>field(sg,x[0],x[1]));card.appendChild(sg);
 }
 card.appendChild(el('h4','','Distribución de pines (PINOUT)'));
 const graphic=drawPinGraphic(c.code);
 if(graphic)card.appendChild(graphic);
 else card.appendChild(el('div','component-pinout','No se dibuja un pinout universal: '+c.pinout));
 card.appendChild(el('div','component-pinout',c.pinout));
 card.appendChild(el('p','qmeta','Estado de verificación: '+c.verified));
 const a=el('a','',c.datasheetLabel+' — abrir hoja de datos oficial');a.href=c.datasheet;a.target='_blank';a.rel='noopener noreferrer';card.appendChild(a);
 card.appendChild(el('h4','','Componentes equivalentes'));card.appendChild(el('p','',c.equiv));
 return card;
}
function identify(){
 const q=input.value.trim(), k=norm(q);results.innerHTML='';
 if(!k){status.textContent='Escribe un código para iniciar la identificación.';return;}
 const exact=data.filter(c=>norm(c.code)===k);
 if(exact.length){status.textContent='Coincidencia exacta de código en la base local. El diagrama corresponde únicamente a la variante y encapsulado rotulados.';exact.forEach(c=>results.appendChild(makeCard(c,'COINCIDENCIA EXACTA · BASE LOCAL')));saveHistory(q);return;}
 const approx=data.filter(c=>norm(c.code).includes(k)||k.includes(norm(c.code))||norm(c.name).includes(k));
 if(approx.length){status.textContent='Coincidencia aproximada: no confirma identidad. Comprueba fabricante, sufijo y marcaje completo.';approx.forEach(c=>results.appendChild(makeCard(c,'COINCIDENCIA APROXIMADA · NO VERIFICADA')));}
 else{status.textContent='No existe coincidencia local. El código puede ser abreviado, estar incompleto o pertenecer a otro fabricante.';results.appendChild(el('div','component-card','No se ha identificado el componente. No se asignan características ni pinout.'));const ask=el('div','component-card');ask.appendChild(el('h3','','Datos adicionales necesarios'));ask.appendChild(el('p','', 'Indica fabricante o logotipo, encapsulado, número de terminales y marcaje completo. Una fotografía nítida de ambas caras puede ayudar; esta versión aún no ejecuta OCR automático.'));results.appendChild(ask);}
 const ext=el('div','component-card');ext.appendChild(el('h3','','Nivel 2 — catálogos y hojas de datos'));ext.appendChild(el('p','', 'La búsqueda externa depende de conexión y no confirma por sí sola la identidad.'));
 const link=el('a','', 'Buscar "'+q+'" en hojas de datos de fabricantes');link.href='https://www.google.com/search?q='+encodeURIComponent(q+' datasheet manufacturer');link.target='_blank';link.rel='noopener noreferrer';ext.appendChild(link);results.appendChild(ext);saveHistory(q);
}
$('identifyComponent').addEventListener('click',identify);input.addEventListener('keydown',e=>{if(e.key==='Enter')identify();});
$('clearComponent').addEventListener('click',()=>{input.value='';results.innerHTML='';status.textContent='Consulta limpia. Escribe un código para identificar otro componente.';input.focus();});
$('clearComponentHistory').addEventListener('click',()=>{history=[];try{localStorage.removeItem(key);}catch(_){}drawHistory();});
drawHistory();
})();