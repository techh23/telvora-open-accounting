/* Exact-reference reconciliation. All monetary arithmetic uses integer cents. */
export const schemas = {
  invoices:['party','invoice_id','currency','net','vat_rate','vat','gross'],
  payments:['payment_id','party','invoice_id','currency','amount'],
  bank:['payment_id','party','currency','amount']
};
export const optional = {invoices:[], payments:['allocation_id'],bank:[]};
const trim = x => String(x ?? '').trim();
const norm = x => trim(x).toLowerCase();
const curr = x => trim(x).toUpperCase();
const key = (...xs) => JSON.stringify(xs);
const ik = r => key(norm(r.party),norm(r.invoice_id),curr(r.currency));
const pk = r => key(norm(r.party),norm(r.payment_id),curr(r.currency));
const ak = r => key(pk(r),norm(r.allocation_id));
function counter(rows, fn){const m=new Map();for(const r of rows){const k=fn(r);m.set(k,(m.get(k)||0)+1)}return m}
export function cents(v){
  const s=trim(v);if(!/^\d{1,15}(\.\d{1,2})?$/.test(s))throw Error('Use a nonnegative amount with up to two decimal places');
  const [a,b='']=s.split('.');return BigInt(a)*100n+BigInt(b.padEnd(2,'0'));
}
function rate(v){const s=trim(v);if(!/^\d{1,3}(\.\d{1,4})?$/.test(s))throw Error('VAT rate must be a percentage with up to four decimal places');const [a,b='']=s.split('.');const n=BigInt(a)*10000n+BigInt(b.padEnd(4,'0'));if(n>1000000n)throw Error('VAT rate must be 0–100');return n}
export function money(v){const n=BigInt(v);const a=n<0n?-n:n;return (n<0n?'-':'')+String(a/100n)+'.'+String(a%100n).padStart(2,'0')}
const validId=r=>trim(r.party)&&/^[A-Z]{3}$/.test(curr(r.currency));
export function parseCSV(text){
  text=text.replace(/^\uFEFF/,'');const rows=[];let row=[],field='',quoted=false,after=false;
  const push=()=>{row.push(field);field='';after=false}; const end=()=>{push();if(row.some(x=>x.trim()!==''))rows.push(row);row=[]};
  for(let i=0;i<text.length;i++){
    const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++}else if(c==='"'){quoted=false;after=true}else field+=c;continue}
    if(c===','){push();continue}if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;end();continue}
    if(after)throw Error('Unexpected character after closing CSV quote');
    if(c==='"'){if(field)throw Error('Unexpected CSV quote');quoted=true}else field+=c
  }if(quoted)throw Error('Unclosed CSV quote');if(field||row.length||after)end();return rows
}
export function inspectColumns(matrix,type){
  if(!Object.hasOwn(schemas,type))throw Error('Unknown import type');
  if(!matrix.length)throw Error('File has no header');
  const headers=matrix[0].map(trim),head=headers.map(norm);
  if(!head.some(Boolean))throw Error('File has no header');
  if(new Set(head.filter(Boolean)).size!==head.filter(Boolean).length)throw Error('Duplicate column names');
  return {headers,missing:schemas[type].filter(k=>!head.includes(k))};
}
function projectRows(matrix,type,indexes){
  const width=matrix[0].length;
  return matrix.slice(1).filter(r=>r.some(x=>trim(x))).map((r,i)=>{
    if(r.length>width&&r.slice(width).some(trim))throw Error('Unexpected extra column at row '+(i+2));
    const out={};for(const k of [...schemas[type],...optional[type]])out[k]=trim(r[indexes[k]]);return out
  })
}
export function rowsFromMatrix(matrix,type){
  const {headers,missing}=inspectColumns(matrix,type);
  if(missing.length)throw Error('Missing columns: '+missing.join(', '));
  const head=headers.map(norm);
  return projectRows(matrix,type,Object.fromEntries([...schemas[type],...optional[type]].map(k=>[k,head.indexOf(k)])));
}
// A mapping is a user-confirmed target-field -> zero-based source-column index.
// Never guess from names or values, and never let two fields use the same source.
export function validateColumnMapping(matrix,type,mapping){
  const {headers}=inspectColumns(matrix,type);
  if(!mapping||typeof mapping!=='object'||Array.isArray(mapping))throw Error('Select a column for each required field');
  const fields=[...schemas[type],...optional[type]],used=new Set(),indexes={},missing=[];
  if(Object.keys(mapping).some(k=>!fields.includes(k)))throw Error('Unknown target column');
  for(const k of fields){
    const index=Object.hasOwn(mapping,k)?mapping[k]:null;
    if(index===null||index===undefined){
      if(schemas[type].includes(k))missing.push(k);
      indexes[k]=-1;continue
    }
    if(!Number.isInteger(index)||index<0||index>=headers.length||!headers[index])throw Error('Invalid source column for '+k);
    if(used.has(index))throw Error('Duplicate mapping: source column '+(index+1)+' was selected more than once');
    used.add(index);indexes[k]=index
  }
  if(missing.length)throw Error('Missing mappings: '+missing.join(', '));
  return indexes
}
export function rowsFromMappedMatrix(matrix,type,mapping){
  return projectRows(matrix,type,validateColumnMapping(matrix,type,mapping))
}
export function reconcile(invoices,payments,bank=null){
  const findings=[],valid=new Map(),paid=new Map(),groups=new Map(),result=[],bankResult=[];
  const flag=(code,source,r,detail)=>findings.push({code,source,party:trim(r.party),reference:trim(source==='invoice'?r.invoice_id:r.payment_id),currency:curr(r.currency),detail});
  const counts=counter(invoices,ik), allocations=counter(payments,ak), groupRows=new Map();
  for(const r of invoices){
    const k=ik(r);if(!validId(r)||!trim(r.invoice_id)){flag('INVALID_INVOICE','invoice',r,'Missing party, invoice ID or 3-letter currency');continue}
    if(counts.get(k)>1){flag('DUPLICATE_INVOICE','invoice',r,'All rows sharing this invoice key are excluded');continue}
    try{const net=cents(r.net),vat=cents(r.vat),gross=cents(r.gross),expected=(net*rate(r.vat_rate)+500000n)/1000000n;
      if(expected!==vat)flag('VAT_MISMATCH','invoice',r,'Expected '+money(expected)+'; recorded '+money(vat));
      if(net+vat!==gross)flag('GROSS_MISMATCH','invoice',r,'Expected '+money(net+vat)+'; recorded '+money(gross));
      valid.set(k,{r,gross});
    }catch(e){flag('INVALID_INVOICE','invoice',r,e.message)}
  }
  for(const r of payments){const k=pk(r);if(!groupRows.has(k))groupRows.set(k,[]);groupRows.get(k).push(r)}
  for(const [k,rs] of groupRows){
    if(rs.length>1&&rs.some(r=>!norm(r.allocation_id)||allocations.get(ak(r))>1)){
      for(const r of rs)flag('DUPLICATE_PAYMENT','payment',r,'Repeated payment ID requires a distinct nonblank allocation_id on every row; group excluded');
      continue
    }
    if(rs.some(r=>!validId(r)||!trim(r.payment_id))){for(const r of rs)flag('INVALID_PAYMENT','payment',r,'Missing party, payment ID or 3-letter currency');continue}
    let total=0n;const parts=[];
    try{for(const r of rs){const a=cents(r.amount);if(a<=0n)throw Error('Payment must be positive');total+=a;parts.push([r,a])}}
    catch(e){for(const r of rs)flag('INVALID_PAYMENT','payment',r,e.message+'; group excluded');continue}
    groups.set(k,{r:rs[0],total});
    for(const [r,a] of parts){const i=ik(r);if(!valid.has(i)){flag('UNMATCHED_PAYMENT','payment',r,'No unique valid invoice for exact party, reference and currency');continue}paid.set(i,(paid.get(i)||0n)+a)}
  }
  for(const [k,{r,gross}] of valid){const amount=paid.get(k)||0n,balance=gross-amount,status=balance<0n?'OVERPAID':balance===0n?'PAID':amount===0n?'UNPAID':'PARTIAL';
    result.push({party:r.party,invoice_id:r.invoice_id,currency:curr(r.currency),gross:money(gross),paid:money(amount),balance:money(balance),status});
    if(status==='OVERPAID')flag('OVERPAYMENT','invoice',r,'Excess payment '+money(-balance))
  }
  if(bank!==null){
    const duplicates=counter(bank,pk), records=new Map(),seen=new Set();
    for(const r of bank){const k=pk(r);
      if(!validId(r)||!trim(r.payment_id)){flag('INVALID_BANK_ROW','bank',r,'Missing bank reference, party or currency');continue}
      if(duplicates.get(k)>1){flag('DUPLICATE_BANK_ROW','bank',r,'Duplicate bank reference excluded');continue}
      try{const a=cents(r.amount);if(a<=0n)throw Error('Bank amount must be positive');records.set(k,{r,a})}catch(e){flag('INVALID_BANK_ROW','bank',r,e.message)}
    }
    for(const [k,g] of groups){const b=records.get(k);const status=!b?'MISSING_BANK':b.a===g.total?'MATCHED':'AMOUNT_MISMATCH';seen.add(k);
      bankResult.push({party:g.r.party,payment_id:g.r.payment_id,currency:curr(g.r.currency),ledger:money(g.total),bank:b?money(b.a):'',difference:b?money(b.a-g.total):'',status});
      if(status!=='MATCHED')flag(status,'bank',g.r,b?'Bank total differs from allocated payment total':'No unique bank row with exact party, reference and currency')
    }
    for(const [k,b] of records){if(seen.has(k))continue;bankResult.push({party:b.r.party,payment_id:b.r.payment_id,currency:curr(b.r.currency),ledger:'',bank:money(b.a),difference:'',status:'UNMATCHED_BANK'});flag('UNMATCHED_BANK','bank',b.r,'No valid payment group for bank reference')}
  }
  return {invoices:result,findings,bank:bankResult};
}
export function csv(rows,fields){
  return [fields,...rows.map(r=>fields.map(k=>r[k]??''))].map(r=>r.map(v=>{let s=String(v);if(/^\s*[=+@-]/.test(s)&&!/^[-+]?\d+(\.\d+)?$/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}).join(',')).join('\r\n')+'\r\n'
}
export function totals(rows,currency){const selected=rows.filter(r=>r.currency===currency);const signed=s=>s.startsWith('-')?-cents(s.slice(1)):cents(s);return Object.fromEntries(['gross','paid','balance'].map(k=>[k,money(selected.reduce((a,r)=>a+signed(r[k]),0n))]))}
