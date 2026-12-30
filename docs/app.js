import {schemas,optional,parseCSV,rowsFromMatrix,inspectColumns,validateColumnMapping,rowsFromMappedMatrix,reconcile,csv,totals} from './engine.js';
import {readXLSX} from './xlsx.js';
const $=id=>document.getElementById(id), state={files:{invoices:null,payments:null,bank:null},names:{},pending:{},result:null,tab:'invoices',page:0,busy:0,tokens:{invoices:0,payments:0,bank:0}}, PAGE=25;
const example={
invoices:`party,invoice_id,currency,net,vat_rate,vat,gross
Cedar Retail,INV-1001,AED,1000,5,50,1050
Cedar Retail,INV-1002,AED,600,5,30,630
Orbit Supplies,INV-1003,AED,800,5,40,840
Orbit Supplies,INV-1004,AED,250,5,12.50,262.50
Blue Coast,INV-1005,AED,100,5,4,104
Blue Coast,INV-1006,AED,150,5,7.50,157.50
Blue Coast,INV-1006,AED,150,5,7.50,157.50`,
payments:`payment_id,party,invoice_id,currency,amount,allocation_id
PAY-01,Cedar Retail,INV-1001,AED,500,A1
PAY-01,Cedar Retail,INV-1002,AED,300,A2
PAY-02,Cedar Retail,INV-1001,AED,550,
PAY-03,Orbit Supplies,INV-1003,AED,840,
PAY-04,Orbit Supplies,INV-1004,AED,300,
PAY-05,Blue Coast,UNKNOWN,AED,20,`,
bank:`payment_id,party,currency,amount
PAY-01,Cedar Retail,AED,800
PAY-02,Cedar Retail,AED,550
PAY-03,Orbit Supplies,AED,800
PAY-04,Orbit Supplies,AED,300
PAY-06,Blue Coast,AED,200`
};
const config={
  invoices:{fields:['party','invoice_id','currency','gross','paid','balance','status'],labels:['Party','Invoice','Currency','Gross','Paid','Balance','Status'],status:'status'},
  findings:{fields:['source','party','reference','currency','code','detail'],labels:['Source','Party','Reference','Currency','Exception','Details'],status:'code'},
  bank:{fields:['party','payment_id','currency','ledger','bank','difference','status'],labels:['Party','Payment','Currency','Ledger','Bank','Difference','Status'],status:'status'}
};
function notice(msg,error=false){$('notice').textContent=msg;$('notice').classList.toggle('error',error)}
function updateFile(kind){
  const n=state.files[kind]?.length,pending=state.pending[kind];
  $(kind+'Name').textContent=pending?pending.name+' · mapping required':n===undefined?'No file selected':state.names[kind]+' · '+n.toLocaleString()+' rows';
  document.querySelector('[data-kind="'+kind+'"]').classList.toggle('ready',n!==undefined);
  $('run').disabled=!!state.busy||Object.keys(state.pending).length>0||!state.files.invoices||!state.files.payments
}
function clearReport(){state.result=null;$('report').hidden=true}
function clearMapping(kind){delete state.pending[kind];$('mapping-'+kind)?.remove()}
function loaded(kind,name,rows){state.files[kind]=rows;state.names[kind]=name;clearMapping(kind);updateFile(kind);notice('Loaded '+name+'. Review and run reconciliation.')}
function cell(tag,value){const el=document.createElement(tag);el.textContent=value;return el}
function mappingPanel(kind,matrix,name,headers){
  if(headers.length>256)throw Error('Column mapping supports up to 256 source columns; export fewer columns or use the exact template');
  const pending={name,matrix};
  const panel=document.createElement('section');panel.id='mapping-'+kind;panel.className='mapping-panel';panel.setAttribute('aria-labelledby','mapping-heading-'+kind);
  const title=cell('h3','Map '+kind+' columns');title.id='mapping-heading-'+kind;
  panel.append(title,cell('p',name+' — Select the exact source column for each required field. No financial fields are inferred. Review the sample values before applying.'));
  const tableWrap=document.createElement('div');tableWrap.className='mapping-preview tablewrap';
  const table=document.createElement('table');table.setAttribute('aria-label',kind+' source column preview');
  const thead=document.createElement('thead'),headerRow=document.createElement('tr');
  headers.forEach((h,i)=>{const th=cell('th',(i+1)+': '+(h||'(unnamed)'));th.scope='col';headerRow.append(th)});
  thead.append(headerRow);const tbody=document.createElement('tbody');
  for(const values of matrix.slice(1,4)){const tr=document.createElement('tr');headers.forEach((_,i)=>{const text=String(values[i]??'');tr.append(cell('td',text.length>120?text.slice(0,120)+'…':text))});tbody.append(tr)}
  table.append(thead,tbody);tableWrap.append(table);panel.append(tableWrap);
  const controls=document.createElement('div');controls.className='mapping-controls';
  const fields=[...schemas[kind],...optional[kind]],selects=new Map();
  for(const field of fields){
    const label=cell('label',field+(optional[kind].includes(field)?' (optional)':' (required)'));
    const select=document.createElement('select');select.id='map-'+kind+'-'+field;
    label.htmlFor=select.id;select.append(option('',optional[kind].includes(field)?'Do not map':'Select source column'));
    headers.forEach((h,i)=>{if(h)select.append(option(String(i),(i+1)+': '+h))});
    label.append(select);controls.append(label);selects.set(field,select)
  }
  panel.append(controls);
  const warning=cell('p','');warning.className='mapping-warning';warning.setAttribute('role','status');warning.setAttribute('aria-live','polite');
  const actions=document.createElement('div');actions.className='mapping-actions';
  const apply=cell('button','Apply mapping');apply.type='button';apply.className='primary';
  const cancel=cell('button','Cancel import');cancel.type='button';cancel.className='secondary';
  actions.append(apply,cancel);panel.append(warning,actions);
  const mapping=()=>Object.fromEntries([...selects].map(([field,select])=>[field,select.value===''?null:Number(select.value)]));
  const check=()=>{try{validateColumnMapping(matrix,kind,mapping());warning.textContent='Mapping ready. Apply to load records.';warning.classList.remove('error');apply.disabled=false}catch(err){warning.textContent=err.message;warning.classList.add('error');apply.disabled=true}};
  for(const select of selects.values())select.addEventListener('change',check);
  apply.onclick=()=>{if(state.pending[kind]!==pending)return;try{loaded(kind,name,rowsFromMappedMatrix(matrix,kind,mapping()))}catch(err){warning.textContent=err.message;warning.classList.add('error')}};
  cancel.onclick=()=>{if(state.pending[kind]!==pending)return;clearMapping(kind);updateFile(kind);notice('Import cancelled for '+kind+'.')};
  state.pending[kind]=pending;$('mappings').append(panel);check();updateFile(kind)
}
for(const kind of Object.keys(state.files))$(kind).addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;const token=++state.tokens[kind],manual=$(kind+'Manual').checked;state.files[kind]=null;delete state.names[kind];clearMapping(kind);clearReport();state.busy++;updateFile(kind);
  try{
    if(file.size>16*1024*1024)throw Error('File exceeds 16 MB');
    const matrix=file.name.toLowerCase().endsWith('.xlsx')?await readXLSX(await file.arrayBuffer()):file.name.toLowerCase().endsWith('.csv')?parseCSV(await file.text()):(()=>{throw Error('Only CSV and XLSX are supported')})();
    if(matrix.length>20001)throw Error('Maximum 20,000 records per file');
    if(token!==state.tokens[kind])return;
    const {headers,missing}=inspectColumns(matrix,kind);
    if(manual||missing.length){mappingPanel(kind,matrix,file.name,headers);notice('Review and confirm '+kind+' column mappings before importing.')}
    else loaded(kind,file.name,rowsFromMatrix(matrix,kind))
  }
  catch(err){if(token===state.tokens[kind])notice(file.name+': '+err.message,true)}
  finally{state.busy--;updateFile(kind);if(token===state.tokens[kind])e.target.value=''}
});
function download(name,data){const url=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
for(const a of document.querySelectorAll('[data-template]'))a.addEventListener('click',e=>{e.preventDefault();const k=a.dataset.template;download('telvora-'+k+'-template.csv',csv([], [...schemas[k],...optional[k]]))});
$('sample').onclick=()=>{for(const k of Object.keys(example)){state.tokens[k]++;clearMapping(k);$(k).value='';$(k+'Manual').checked=false;state.files[k]=rowsFromMatrix(parseCSV(example[k]),k);state.names[k]='Sample '+k+'.csv';updateFile(k)}notice('Fictional sample records loaded.');run()};
$('reset').onclick=()=>{for(const k of Object.keys(state.files)){state.tokens[k]++;clearMapping(k);state.files[k]=null;delete state.names[k];$(k).value='';$(k+'Manual').checked=false;updateFile(k)}clearReport();notice('Session cleared. No records retained.')};
function option(value,label=value){const o=document.createElement('option');o.value=value;o.textContent=label;return o}
function run(){try{state.result=reconcile(state.files.invoices,state.files.payments,state.files.bank);state.page=0;state.tab='invoices';$('search').value='';$('currency').replaceChildren();const cs=[...new Set(Object.values(state.result).flat().map(r=>r.currency).filter(Boolean))].sort();for(const c of cs)$('currency').append(option(c));if(!cs.length)$('currency').append(option('','No currency'));$('report').hidden=false;$('reportMeta').textContent=state.files.invoices.length+' invoice rows · '+state.files.payments.length+' payment rows · '+(state.files.bank===null?'Bank file not supplied':state.files.bank.length+' bank rows');showTab('invoices');notice('Reconciliation completed. Review flagged exceptions before relying on totals.');}
catch(e){clearReport();notice('Unable to reconcile: '+e.message,true)}}
$('run').onclick=run;
function showTab(tab){state.tab=tab;state.page=0;$('search').value='';for(const button of document.querySelectorAll('[data-tab]'))button.setAttribute('aria-selected',String(button.dataset.tab===tab));renderStatus();render()}
function selectedRows(tab=state.tab){const c=$('currency').value;return state.result[tab].filter(r=>!c||r.currency===c||r.currency==='')}
function renderStatus(){const select=$('status');select.replaceChildren(option('','All statuses'));const k=config[state.tab].status;for(const s of [...new Set(selectedRows().map(r=>r[k]))].sort())select.append(option(s))}
function filtered(){const s=$('status').value,q=$('search').value.trim().toLowerCase(),k=config[state.tab].status;return selectedRows().filter(r=>(!s||r[k]===s)&&(!q||Object.values(r).some(v=>String(v).toLowerCase().includes(q))))}
const nums=new Set(['gross','paid','balance','ledger','bank','difference']);
const human=x=>String(x).replaceAll('_',' ');
function statusPill(v){const e=document.createElement('span');e.className='pill '+(['PAID','MATCHED'].includes(v)?'good':['PARTIAL','UNPAID','MISSING_BANK','UNMATCHED_BANK'].includes(v)?'warn':'bad');e.textContent=human(v);return e}
function stat(label,value,sub,warning=false){const d=document.createElement('div');d.className='stat'+(warning?' warning':'');const p=document.createElement('p');p.textContent=label;const strong=document.createElement('strong');strong.textContent=value;const span=document.createElement('span');span.textContent=sub;d.append(p,strong,span);return d}
function render(){
  const c=$('currency').value, inv=selectedRows('invoices'),find=selectedRows('findings'),bank=selectedRows('bank'),t=totals(inv,c);
  $('stats').replaceChildren(stat('Invoice value',c+' '+t.gross,inv.length+' valid invoices'),stat('Allocated payments',c+' '+t.paid,'Matched invoice references'),stat('Net outstanding',c+' '+t.balance,'Gross less allocated payments'),stat('Review exceptions',String(find.length),'Includes bank and invoice findings',!!find.length));
  $('invoiceCount').textContent=inv.length;$('findingCount').textContent=find.length;$('bankCount').textContent=bank.length;
  const cfg=config[state.tab], rows=filtered(), pages=Math.max(1,Math.ceil(rows.length/PAGE));state.page=Math.min(state.page,pages-1);
  const tr=document.createElement('tr');for(let i=0;i<cfg.fields.length;i++){const th=document.createElement('th');th.scope='col';th.textContent=cfg.labels[i];if(nums.has(cfg.fields[i]))th.className='num';tr.append(th)}$('thead').replaceChildren(tr);
  const body=$('tbody');body.replaceChildren();for(const r of rows.slice(state.page*PAGE,(state.page+1)*PAGE)){const tr=document.createElement('tr');for(const k of cfg.fields){const td=document.createElement('td');const v=r[k];if(k==='status'||k==='code')td.append(statusPill(v));else td.textContent=v===''?'—':v;if(nums.has(k))td.className='num';tr.append(td)}body.append(tr)}
  if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.className='empty';td.colSpan=cfg.fields.length;td.textContent=state.tab==='bank'&&state.files.bank===null?'Import bank transactions to review bank matching.':'No records match the current filters.';tr.append(td);body.append(tr)}
  $('resultCount').textContent=rows.length+' records';$('pageInfo').textContent='Page '+(state.page+1)+' of '+pages;$('prev').disabled=state.page===0;$('next').disabled=state.page+1>=pages;
}
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>showTab(b.dataset.tab);
$('currency').onchange=()=>{state.page=0;renderStatus();render()};
$('status').onchange=$('search').oninput=()=>{state.page=0;render()};
$('prev').onclick=()=>{state.page--;render()};$('next').onclick=()=>{state.page++;render()};
$('export').onclick=()=>download('telvora-'+state.tab+'-'+($('currency').value||'all')+'.csv',csv(filtered(),config[state.tab].fields))
