import {schemas,optional,parseCSV,rowsFromMatrix,mappedRows,reconcile,csv,totals,balanceBreakdown,suggestAllocations,manualTransfers,manualTargets,manualDraft} from './engine.js';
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
Blue Coast,INV-1006,AED,150,5,7.50,157.50
Maple Trading,INV-2001,AED,100,5,5,105
Maple Trading,INV-2002,AED,200,5,10,210`,
payments:`payment_id,party,invoice_id,currency,amount,allocation_id,allocation_type
PAY-01,Cedar Retail,INV-1001,AED,500,A1
PAY-01,Cedar Retail,INV-1002,AED,300,A2
PAY-02,Cedar Retail,INV-1001,AED,550,
PAY-03,Orbit Supplies,INV-1003,AED,840,
PAY-04,Orbit Supplies,INV-1004,AED,300,
PAY-05,Blue Coast,UNKNOWN,AED,20,
PAY-09,Juniper Market,,AED,100,,ADVANCE`,
bank:`payment_id,party,currency,amount
PAY-01,Cedar Retail,AED,800
PAY-02,Cedar Retail,AED,550
PAY-03,Orbit Supplies,AED,800
PAY-04,Orbit Supplies,AED,300
PAY-06,Blue Coast,AED,200
PAY-07,Maple Trading,AED,315
PAY-08,Cedar Retail,AED,500
PAY-09,Juniper Market,AED,100`
};
const config={
  invoices:{fields:['party','invoice_id','currency','gross','paid','balance','status'],labels:['Party','Invoice','Currency','Gross','Paid','Balance','Status'],status:'status'},
  findings:{fields:['source','party','reference','currency','code','detail'],labels:['Source','Party','Reference','Currency','Exception','Details'],status:'code'},
  advances:{fields:['party','payment_id','currency','allocation_id','amount','status'],labels:['Party','Payment','Currency','Allocation ID','Advance amount','Status'],status:'status'},
  suggestions:{fields:['party','payment_id','currency','amount','proposal','status','detail'],labels:['Party','Bank reference','Currency','Transfer','Proposed invoices','Review status','Reason'],status:'status'},
  bank:{fields:['party','payment_id','currency','ledger','bank','difference','status'],labels:['Party','Payment','Currency','Ledger','Bank','Difference','Status'],status:'status'}
};
function notice(msg,error=false){$('notice').textContent=msg;$('notice').classList.toggle('error',error)}
function updateFile(kind){
  const n=state.files[kind]?.length,p=state.pending[kind];
  $(kind+'Name').textContent=p?p.name+' · mapping required':n===undefined?'No file selected':state.names[kind]+' · '+n.toLocaleString()+' rows';
  const card=document.querySelector('[data-kind="'+kind+'"]');
  card.classList.toggle('ready',n!==undefined);
  card.querySelector('[data-remove]').hidden=n===undefined&&!p;
  $('run').disabled=!!state.busy||Object.values(state.pending).some(Boolean)||!state.files.invoices||!state.files.payments;
}
function clearReport(){resetEditor();state.result=null;$('report').hidden=true}
function closeMapping(kind){delete state.pending[kind];const box=$(kind+'Mapping');box.replaceChildren();box.hidden=true}
function removeFile(kind){state.tokens[kind]++;state.files[kind]=null;delete state.names[kind];closeMapping(kind);$(kind).value='';updateFile(kind);clearReport()}
for(const b of document.querySelectorAll('[data-remove]'))b.onclick=()=>{removeFile(b.dataset.remove);notice('File removed. Review remaining files.')};
function showMapping(kind,matrix,name){
  if(!matrix.length||matrix[0].length>256)throw Error('Mapping requires a header with at most 256 columns');
  const box=$(kind+'Mapping'),head=matrix[0],fields=[...schemas[kind],...optional[kind]],selects={};
  state.pending[kind]={matrix,name};box.hidden=false;box.replaceChildren();
  const h=document.createElement('h4');h.textContent='Map source columns';
  const instructions=document.createElement('p');instructions.textContent='Choose the source column for each field. Required fields must be mapped; preview uses the first three data rows.';
  box.append(h,instructions);
  for(const field of fields){
    const label=document.createElement('label'),select=document.createElement('select');
    const required=schemas[kind].includes(field);
    label.textContent=field+(required?' (required)':' (optional)');
    select.append(option('',required?'Choose column':'Do not import'));
    head.forEach((header,i)=>{if(String(header??'').trim())select.append(option(String(i),String(header)+' (column '+(i+1)+')'))});
    const matches=head.map((v,i)=>String(v??'').trim().toLowerCase()===field?i:-1).filter(i=>i>=0);
    if(matches.length===1)select.value=String(matches[0]);
    label.append(select);box.append(label);selects[field]=select;
  }
  const preview=document.createElement('div');preview.className='map-preview';preview.setAttribute('aria-live','polite');
  const confirm=document.createElement('button');confirm.type='button';confirm.className='primary';confirm.textContent='Confirm mapping';
  const getMap=()=>Object.fromEntries(fields.map(k=>[k,selects[k].value===''?null:Number(selects[k].value)]));
  function refresh(){
    preview.replaceChildren();
    try{
      const rows=mappedRows(matrix,kind,getMap());
      const label=document.createElement('p');label.textContent=rows.length+' rows ready. Preview:';
      const pre=document.createElement('pre');pre.textContent=JSON.stringify(rows.slice(0,3),null,2);
      preview.append(label,pre);confirm.disabled=false;
    }catch(e){preview.textContent=e.message;confirm.disabled=true}
  }
  for(const select of Object.values(selects))select.onchange=refresh;
  confirm.onclick=()=>{
    try{const rows=mappedRows(matrix,kind,getMap());state.files[kind]=rows;state.names[kind]=name;closeMapping(kind);updateFile(kind);notice('Mapped '+name+'. Review and run reconciliation.');$('run').disabled?$(kind).focus():$('run').focus()}
    catch(e){notice(e.message,true)}
  };
  box.append(preview,confirm);refresh();
}
for(const kind of Object.keys(state.files))$(kind).addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;const token=++state.tokens[kind];state.files[kind]=null;delete state.names[kind];closeMapping(kind);clearReport();state.busy++;updateFile(kind);
  try{
    if(file.size>16*1024*1024)throw Error('File exceeds 16 MB');
    const matrix=file.name.toLowerCase().endsWith('.xlsx')?await readXLSX(await file.arrayBuffer()):file.name.toLowerCase().endsWith('.csv')?parseCSV(await file.text()):(()=>{throw Error('Only CSV and XLSX are supported')})();
    if(matrix.length>20001)throw Error('Maximum 20,000 records per file');if(token!==state.tokens[kind])return;
    try{state.files[kind]=rowsFromMatrix(matrix,kind);state.names[kind]=file.name;notice('Loaded '+file.name+'. Review and run reconciliation.')}
    catch(err){if(!/^Missing columns:|^Duplicate column names/.test(err.message))throw err;showMapping(kind,matrix,file.name);notice('Review the column mapping for '+file.name+'.')}
  }catch(err){if(token===state.tokens[kind])notice(file.name+': '+err.message,true)}
  finally{state.busy--;updateFile(kind);if(token===state.tokens[kind])e.target.value=''}
});
function download(name,data){const url=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
for(const a of document.querySelectorAll('[data-template]'))a.addEventListener('click',e=>{e.preventDefault();const k=a.dataset.template;download('telvora-'+k+'-template.csv',csv([], [...schemas[k],...optional[k]]))});
$('sample').onclick=()=>{for(const k of Object.keys(example)){state.tokens[k]++;closeMapping(k);state.files[k]=rowsFromMatrix(parseCSV(example[k]),k);state.names[k]='Sample '+k+'.csv';updateFile(k)}notice('Fictional sample records loaded.');run()};
$('reset').onclick=()=>{for(const k of Object.keys(state.files))removeFile(k);clearReport();notice('Session cleared. No records retained.')};
function option(value,label=value){const o=document.createElement('option');o.value=value;o.textContent=label;return o}
function run(){try{state.result=reconcile(state.files.invoices,state.files.payments,state.files.bank);state.result.suggestions=suggestAllocations(state.files.invoices,state.files.payments,state.files.bank,state.result);resetEditor();state.page=0;state.tab='invoices';$('search').value='';$('currency').replaceChildren();const cs=[...new Set(Object.values(state.result).flat().map(r=>r.currency).filter(Boolean))].sort();for(const c of cs)$('currency').append(option(c));if(!cs.length)$('currency').append(option('','No currency'));$('report').hidden=false;$('reportMeta').textContent=state.files.invoices.length+' invoice rows · '+state.files.payments.length+' payment rows · '+(state.files.bank===null?'Bank file not supplied':state.files.bank.length+' bank rows');showTab('invoices');notice('Reconciliation completed. Review flagged exceptions before relying on totals.');}
catch(e){clearReport();notice('Unable to reconcile: '+e.message,true)}}
$('run').onclick=run;
function showTab(tab){state.tab=tab;state.page=0;$('search').value='';for(const button of document.querySelectorAll('[data-tab]')){const active=button.dataset.tab===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1}$('report-panel').setAttribute('aria-labelledby','tab-'+tab);renderStatus();render()}
function selectedRows(tab=state.tab){const c=$('currency').value;return state.result[tab].filter(r=>!c||r.currency===c||r.currency==='')}
function renderStatus(){const select=$('status');select.replaceChildren(option('','All statuses'));const k=config[state.tab].status;for(const s of [...new Set(selectedRows().map(r=>r[k]))].sort())select.append(option(s))}
function filtered(){const s=$('status').value,q=$('search').value.trim().toLowerCase(),k=config[state.tab].status;return selectedRows().filter(r=>(!s||r[k]===s)&&(!q||config[state.tab].fields.some(field=>String(r[field]??'').toLowerCase().includes(q))))}
const nums=new Set(['gross','paid','balance','ledger','bank','difference','amount']);
const human=x=>String(x).replaceAll('_',' ');
function statusPill(v){const e=document.createElement('span');e.className='pill '+(['PAID','MATCHED'].includes(v)?'good':['PARTIAL','UNPAID','MISSING_BANK','UNMATCHED_BANK','SUGGESTED','REVIEW_REQUIRED','AMBIGUOUS','CONFLICT','SEARCH_LIMIT','NO_MATCH','UNALLOCATED_ADVANCE'].includes(v)?'warn':'bad');e.textContent=human(v);return e}
function stat(label,value,sub,warning=false){const d=document.createElement('div');d.className='stat'+(warning?' warning':'');const p=document.createElement('p');p.textContent=label;const strong=document.createElement('strong');strong.textContent=value;const span=document.createElement('span');span.textContent=sub;d.append(p,strong,span);return d}
function render(){
  const c=$('currency').value, inv=selectedRows('invoices'),find=selectedRows('findings'),bank=selectedRows('bank'),t=totals(inv,c),b=balanceBreakdown(inv,c);
  $('stats').replaceChildren(stat('Invoice value',c+' '+t.gross,inv.length+' valid invoices'),stat('Allocated payments',c+' '+t.paid,'Matched invoice references'),stat('Outstanding invoices',c+' '+b.outstanding,'Positive balances before credits'),stat('Overpayments',c+' '+b.overpaid,'Excess allocated payments'),stat('Net outstanding',c+' '+t.balance,'Outstanding less overpayments'),stat('Review exceptions',String(find.length),'Includes bank and invoice findings',!!find.length));
  $('invoiceCount').textContent=inv.length;$('findingCount').textContent=find.length;$('bankCount').textContent=bank.length;$('suggestionCount').textContent=selectedRows('suggestions').length;$('advanceCount').textContent=selectedRows('advances').length;
  $('suggestionHelp').hidden=state.tab!=='suggestions';$('manualEditor').hidden=state.tab!=='suggestions';if(state.tab==='suggestions')loadEditorOptions();$('draft').disabled=!filtered().some(r=>r.status==='SUGGESTED');
  const cfg=config[state.tab], rows=filtered(), pages=Math.max(1,Math.ceil(rows.length/PAGE));state.page=Math.min(state.page,pages-1);
  const tr=document.createElement('tr');for(let i=0;i<cfg.fields.length;i++){const th=document.createElement('th');th.scope='col';th.textContent=cfg.labels[i];if(nums.has(cfg.fields[i]))th.className='num';tr.append(th)}$('thead').replaceChildren(tr);
  const body=$('tbody');body.replaceChildren();for(const r of rows.slice(state.page*PAGE,(state.page+1)*PAGE)){const tr=document.createElement('tr');for(const k of cfg.fields){const td=document.createElement('td');const v=r[k];if(k==='status'||k==='code')td.append(statusPill(v));else td.textContent=v===''?'—':v;if(nums.has(k))td.className='num';tr.append(td)}body.append(tr)}
  if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.className='empty';td.colSpan=cfg.fields.length;td.textContent=['bank','suggestions'].includes(state.tab)&&state.files.bank===null?'Import bank transactions to review bank matching.':'No records match the current filters.';tr.append(td);body.append(tr)}
  $('resultCount').textContent=rows.length+' records';$('pageInfo').textContent='Page '+(state.page+1)+' of '+pages;$('prev').disabled=state.page===0;$('next').disabled=state.page+1>=pages;
}
const tabs=[...document.querySelectorAll('[data-tab]')];
for(const [i,b] of tabs.entries()){b.onclick=()=>showTab(b.dataset.tab);b.onkeydown=e=>{const next=e.key==='ArrowRight'?(i+1)%tabs.length:e.key==='ArrowLeft'?(i+tabs.length-1)%tabs.length:e.key==='Home'?0:e.key==='End'?tabs.length-1:null;if(next!==null){e.preventDefault();showTab(tabs[next].dataset.tab);tabs[next].focus()}}}
$('currency').onchange=()=>{state.page=0;resetEditor();renderStatus();render()};
$('status').onchange=$('search').oninput=()=>{state.page=0;render()};
$('prev').onclick=()=>{state.page--;render()};$('next').onclick=()=>{state.page++;render()};
$('export').onclick=()=>download('telvora-'+state.tab+'-'+($('currency').value||'all')+'.csv',csv(filtered(),config[state.tab].fields))

$('draft').onclick=()=>{if(state.tab!=='suggestions')return;const rows=filtered().filter(r=>r.status==='SUGGESTED').flatMap(r=>r.allocations);if(rows.length)download('telvora-DRAFT-review-allocations.csv',csv(rows,[...schemas.payments,...optional.payments]))};

// Editor handles one transfer at a time. Downloading a draft does not post it.
let editorLines=[],editorOptions=[];
function resetEditor(){
  editorLines=[];editorOptions=[];
  $('manualBank').replaceChildren(option('','Choose an unmatched bank transfer'));
  $('manualBank').disabled=true;$('manualInvoice').replaceChildren();
  $('manualAmount').value='';$('manualRows').replaceChildren();
  $('manualStatus').textContent='Select a transfer to start a draft.';
  $('manualAdd').disabled=true;$('manualAdvance').disabled=true;$('manualExport').disabled=true;
}
function loadEditorOptions(){
  const current=$('manualBank').value;
  editorOptions=manualTransfers(state.result,state.files.payments).filter(b=>b.currency===$('currency').value);
  $('manualBank').replaceChildren(option('','Choose an unmatched bank transfer'));
  editorOptions.forEach((b,i)=>$('manualBank').append(option(String(i),b.payment_id+' · '+b.party+' · '+b.currency+' '+b.bank)));
  $('manualBank').disabled=!editorOptions.length;
  if(current!==''&&Number(current)<editorOptions.length)$('manualBank').value=current;
}
function currentTransfer(){return $('manualBank').value===''?null:editorOptions[Number($('manualBank').value)]}
function refreshEditor(){
  const b=currentTransfer();$('manualRows').replaceChildren();$('manualExport').disabled=true;
  $('manualAdd').disabled=!b||!$('manualInvoice').options.length;$('manualAdvance').disabled=!b;
  if(!b){$('manualStatus').textContent='Select a transfer to start a draft.';return}
  try{
    const draft=manualDraft(state.result,state.files.payments,b,editorLines);
    $('manualStatus').textContent=b.currency+' '+draft.allocated+' allocated · '+b.currency+' '+draft.remaining+' remaining. '+(draft.ready?'Ready to export for review.':'Allocate the remaining amount or explicitly record it as an advance.');
    $('manualExport').disabled=!draft.ready;$('manualAdd').disabled=draft.ready||!$('manualInvoice').options.length;$('manualAdvance').disabled=draft.ready||editorLines.some(x=>x.type==='ADVANCE');
    editorLines.forEach((line,i)=>{
      const li=document.createElement('li');const span=document.createElement('span');span.textContent=(line.type==='ADVANCE'?'Unallocated advance':line.invoice_id)+' · '+b.currency+' '+line.amount;
      const remove=document.createElement('button');remove.type='button';remove.className='plain';remove.textContent='Remove';remove.setAttribute('aria-label','Remove allocation '+(i+1));remove.onclick=()=>{editorLines.splice(i,1);refreshEditor()};li.append(span,remove);$('manualRows').append(li);
    });
  }catch(e){$('manualStatus').textContent=e.message}
}
$('manualBank').onchange=()=>{
  editorLines=[];$('manualAmount').value='';$('manualInvoice').replaceChildren();
  const b=currentTransfer();
  if(b)for(const target of manualTargets(state.result,b))$('manualInvoice').append(option(target.invoice_id,target.invoice_id+' · '+target.currency+' '+target.balance+' open'));
  refreshEditor();
};
function addEditorLine(line){
  const b=currentTransfer();if(!b)return;
  try{manualDraft(state.result,state.files.payments,b,[...editorLines,line]);editorLines.push(line);$('manualAmount').value='';refreshEditor()}
  catch(e){$('manualStatus').textContent=e.message}
}
$('manualAdd').onclick=()=>addEditorLine({type:'INVOICE',invoice_id:$('manualInvoice').value,amount:$('manualAmount').value});
$('manualAdvance').onclick=()=>{
  const b=currentTransfer();if(!b)return;
  try{const d=manualDraft(state.result,state.files.payments,b,editorLines);addEditorLine({type:'ADVANCE',invoice_id:'',amount:d.remaining})}
  catch(e){$('manualStatus').textContent=e.message}
};
$('manualExport').onclick=()=>{
  const b=currentTransfer();if(!b)return;
  try{const d=manualDraft(state.result,state.files.payments,b,editorLines);if(d.ready)download('telvora-DRAFT-manual-allocation.csv',csv(d.rows,[...schemas.payments,...optional.payments]))}
  catch(e){$('manualStatus').textContent=e.message}
};
