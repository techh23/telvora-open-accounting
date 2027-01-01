/* Exact-reference reconciliation. All monetary arithmetic uses integer cents. */
export const schemas = {
  invoices:['party','invoice_id','currency','net','vat_rate','vat','gross'],
  payments:['payment_id','party','invoice_id','currency','amount'],
  bank:['payment_id','party','currency','amount']
};
export const optional = {invoices:[], payments:['allocation_id','allocation_type'],bank:[]};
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
export function rowsFromMatrix(matrix,type){
  if(!matrix.length)throw Error('File has no header');
  const head=matrix[0].map(x=>norm(x));if(new Set(head.filter(Boolean)).size!==head.filter(Boolean).length)throw Error('Duplicate column names');
  const missing=schemas[type].filter(k=>!head.includes(k));if(missing.length)throw Error('Missing columns: '+missing.join(', '));
  return matrix.slice(1).filter(r=>r.some(x=>trim(x))).map((r,i)=>{
    if(r.length>head.length&&r.slice(head.length).some(trim))throw Error('Unexpected extra column at row '+(i+2));
    const out={};for(const k of [...schemas[type],...optional[type]])out[k]=trim(r[head.indexOf(k)]);return out
  })
}
// Explicit, index-based mapping: no guessing or silently reusing columns.
export function mappedRows(matrix,type,mapping){
  if(!matrix.length)throw Error('File has no header');
  const fields=[...schemas[type],...optional[type]], chosen=new Set(), header=matrix[0];
  if(header.length>256)throw Error('Maximum 256 source columns for mapping');
  for(const k of fields){
    const i=mapping[k];
    if(i===undefined||i===null||i===''){
      if(schemas[type].includes(k))throw Error('Choose a column for '+k);
      continue;
    }
    if(!Number.isInteger(i)||i<0||i>=header.length||!trim(header[i]))throw Error('Invalid source column for '+k);
    if(chosen.has(i))throw Error('Each field must use a different source column');
    chosen.add(i);
  }
  const mapped=[fields];
  for(const r of matrix.slice(1)){
    if(!r.some(trim))continue;
    if(r.slice(header.length).some(trim))throw Error('Data found beyond the source header');
    const row=fields.map(k=>Number.isInteger(mapping[k])?trim(r[mapping[k]]):'');
    if(!row.some(trim))throw Error('A nonempty source row has no mapped values; review the mapping');
    mapped.push(row);
  }
  return rowsFromMatrix(mapped,type);
}
export function reconcile(invoices,payments,bank=null){
  const findings=[],valid=new Map(),paid=new Map(),groups=new Map(),result=[],bankResult=[],advances=[];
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
    try{for(const r of rs){const a=cents(r.amount);if(a<=0n)throw Error('Payment must be positive');const type=trim(r.allocation_type).toUpperCase()||'INVOICE';if(!['INVOICE','ADVANCE'].includes(type))throw Error('Allocation type must be INVOICE or ADVANCE');if(type==='ADVANCE'&&trim(r.invoice_id))throw Error('Advance must have a blank invoice reference');total+=a;parts.push([r,a,type])}}
    catch(e){for(const r of rs)flag('INVALID_PAYMENT','payment',r,e.message+'; group excluded');continue}
    groups.set(k,{r:rs[0],total});
    for(const [r,a,type] of parts){if(type==='ADVANCE'){advances.push({party:r.party,payment_id:r.payment_id,currency:curr(r.currency),allocation_id:trim(r.allocation_id),amount:money(a),status:'UNALLOCATED_ADVANCE'});continue}const i=ik(r);if(!valid.has(i)){flag('UNMATCHED_PAYMENT','payment',r,'No unique valid invoice for exact party, reference and currency');continue}paid.set(i,(paid.get(i)||0n)+a)}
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
  return {invoices:result,findings,bank:bankResult,advances};
}
export function csv(rows,fields){
  return [fields,...rows.map(r=>fields.map(k=>r[k]??''))].map(r=>r.map(v=>{let s=String(v);if(/^\s*[=+@-]/.test(s)&&!/^[-+]?\d+(\.\d+)?$/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}).join(',')).join('\r\n')+'\r\n'
}
// Computed totals can exceed the per-input max; parse the trusted formatted result.
const signedResult=s=>{const m=/^(-?)(\d+)\.(\d{2})$/.exec(s);if(!m)throw Error('Invalid computed amount');return (m[1]?-1n:1n)*(BigInt(m[2])*100n+BigInt(m[3]))};
export function totals(rows,currency){const selected=rows.filter(r=>r.currency===currency);return Object.fromEntries(['gross','paid','balance'].map(k=>[k,money(selected.reduce((a,r)=>a+signedResult(r[k]),0n))]))}
export function balanceBreakdown(rows,currency){
  let outstanding=0n,overpaid=0n;
  for(const r of rows){if(r.currency!==currency)continue;const b=signedResult(r.balance);if(b>0n)outstanding+=b;else overpaid-=b}
  return {outstanding:money(outstanding),overpaid:money(overpaid)};
}

// Review-only matching: search combinations of full outstanding balances.
// Never mutate input rows or reuse existing payment references.
const partyCurrency=r=>key(norm(r.party),curr(r.currency));
const unsafeFinding=new Set(['INVALID_INVOICE','DUPLICATE_INVOICE','VAT_MISMATCH','GROSS_MISMATCH','INVALID_PAYMENT','DUPLICATE_PAYMENT','UNMATCHED_PAYMENT','OVERPAYMENT']);
export function suggestAllocations(invoices,payments,bank,result=reconcile(invoices,payments,bank)){
  if(bank===null)return [];
  const partyKey=partyCurrency;
  const existing=new Set(payments.map(pk)), open=new Map(),blocked=new Set();
  for(const f of result.findings)if(unsafeFinding.has(f.code))blocked.add(partyKey(f));
  for(const r of result.invoices){
    if(signedResult(r.balance)<=0n)continue;
    const k=partyKey(r);if(!open.has(k))open.set(k,[]);
    open.get(k).push(r);
  }
  let budget=500000;
  const proposals=[], used=new Map();
  for(const b of result.bank){
    if(b.status!=='UNMATCHED_BANK')continue;
    const row={party:b.party,payment_id:b.payment_id,currency:b.currency,amount:b.bank,status:'NO_MATCH',proposal:'',detail:'No combination of full outstanding balances matches the transfer.',allocations:[]};
    proposals.push(row);
    if(existing.has(pk(b))||blocked.has(partyKey(b))){
      row.status='REVIEW_REQUIRED';row.detail='Existing payment reference or invoice/payment exceptions for this party; resolve them first.';continue;
    }
    const target=signedResult(b.bank);
    const outstanding=open.get(partyKey(b))||[];
    if(outstanding.length>12||budget<2**(outstanding.length+1)){
      row.status='SEARCH_LIMIT';row.detail='Too many combinations or review search limit reached; allocate manually.';continue;
    }
    const candidates=outstanding.filter(r=>signedResult(r.balance)<=target);
    const amounts=candidates.map(r=>signedResult(r.balance)), matches=[];
    function search(i,sum,chosen){
      budget--;if(matches.length>=2||sum>target)return;
      if(sum===target){matches.push([...chosen]);return}
      if(i===candidates.length)return;
      chosen.push(i);search(i+1,sum+amounts[i],chosen);chosen.pop();
      search(i+1,sum,chosen);
    }
    search(0,0n,[]);
    if(matches.length>1){row.status='AMBIGUOUS';row.detail='Multiple invoice combinations match this amount; review documents.';continue}
    if(!matches.length)continue;
    row.status='SUGGESTED';row.detail='One exact combination of full outstanding balances; verify against remittance advice.';
    row.allocations=matches[0].map((i,j)=>({payment_id:b.payment_id,party:b.party,invoice_id:candidates[i].invoice_id,currency:b.currency,amount:money(amounts[i]),allocation_id:'DRAFT-'+(j+1),allocation_type:'INVOICE'}));
    row.proposal=row.allocations.map(a=>a.invoice_id+' ('+a.amount+')').join('; ');
    for(const a of row.allocations){const k=ik(a);if(!used.has(k))used.set(k,[]);used.get(k).push(row)}
  }
  for(const rs of used.values())if(rs.length>1)for(const row of rs){
    row.status='CONFLICT';row.detail='Another proposed transfer uses at least one of these invoices; review together.';row.allocations=[];
  }
  return proposals;
}

// Only a unique, unused normalized bank reference can be drafted.
export function manualTransfers(result,payments){
  const reserved=new Set(payments.map(pk));
  const blocked=new Set(result.findings.filter(f=>unsafeFinding.has(f.code)).map(partyCurrency));
  return result.bank.filter(b=>b.status==='UNMATCHED_BANK'&&!reserved.has(pk(b))&&!blocked.has(partyCurrency(b)));
}
export function manualTargets(result,transfer){
  return result.invoices.filter(r=>partyCurrency(r)===partyCurrency(transfer)&&signedResult(r.balance)>0n);
}
// Validate all user-entered rows. An advance is an explicitly classified
// unallocated amount, not a payment toward a guessed invoice.
export function manualDraft(result,payments,transfer,lines){
  const b=manualTransfers(result,payments).find(x=>pk(x)===pk(transfer));
  if(!b)throw Error('Bank reference is not eligible for manual allocation');
  if(lines.length>20000)throw Error('Too many allocation rows');
  const targets=new Map(manualTargets(result,b).map(x=>[norm(x.invoice_id),x]));
  const used=new Set();let total=0n,advance=false;
  const rows=lines.map((line,i)=>{
    const amount=cents(line.amount);if(amount<=0n)throw Error('Allocation amount must be positive');
    const type=line.type;let invoice='';
    if(type==='ADVANCE'){
      if(advance||trim(line.invoice_id))throw Error('Use one advance row with no invoice reference');
      advance=true;
    }else if(type==='INVOICE'){
      const k=norm(line.invoice_id),target=targets.get(k);
      if(!target)throw Error('Select an outstanding invoice for this party and currency');
      if(used.has(k))throw Error('An invoice can only appear once in a draft');
      if(amount>signedResult(target.balance))throw Error('Allocation exceeds outstanding invoice balance');
      used.add(k);invoice=target.invoice_id;
    }else throw Error('Invalid allocation type');
    total+=amount;
    return {payment_id:b.payment_id,party:b.party,invoice_id:invoice,currency:b.currency,amount:money(amount),allocation_id:'DRAFT-'+(i+1),allocation_type:type};
  });
  const remaining=signedResult(b.bank)-total;
  if(remaining<0n)throw Error('Allocations exceed bank transfer amount');
  return {rows,allocated:money(total),remaining:money(remaining),ready:remaining===0n&&rows.length>0};
}
