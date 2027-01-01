import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCSV,rowsFromMatrix,reconcile,cents,money,csv,totals,mappedRows,balanceBreakdown,suggestAllocations} from '../../docs/engine.js';
const inv=(x={})=>({party:'Demo',invoice_id:'I1',currency:'AED',net:'100',vat:'5',vat_rate:'5',gross:'105',...x});
const pay=(x={})=>({party:'Demo',invoice_id:'I1',payment_id:'P1',currency:'AED',amount:'105',allocation_id:'',...x});
const bank=(x={})=>({party:'Demo',payment_id:'P1',currency:'AED',amount:'105',...x});
test('CSV quoting, BOM and multiline',()=>assert.deepEqual(parseCSV('\uFEFFa,b\r\n"x,y","one\n""two"""\r\n'),[['a','b'],['x,y','one\n"two"']]));
test('malformed CSV rejected',()=>assert.throws(()=>parseCSV('a,b\n"x')));
test('headers required',()=>assert.throws(()=>rowsFromMatrix([['party']], 'payments')));
test('integer cents and large amounts',()=>{assert.equal(money(cents('999999999999999.99')),'999999999999999.99');assert.throws(()=>cents('1.005'))});
test('one invoice multiple payments',()=>assert.equal(reconcile([inv()],[pay({amount:'50'}),pay({payment_id:'P2',amount:'55'})]).invoices[0].status,'PAID'));
test('one payment multiple allocated invoices',()=>{const r=reconcile([inv(),inv({invoice_id:'I2'})],[pay({allocation_id:'A1'}),pay({allocation_id:'A2',invoice_id:'I2'})],[bank({amount:'210'})]);assert.deepEqual(r.invoices.map(x=>x.status),['PAID','PAID']);assert.equal(r.bank[0].status,'MATCHED')});
test('duplicate payment group excluded',()=>{const r=reconcile([inv()],[pay(),pay()]);assert.equal(r.invoices[0].paid,'0.00');assert.equal(r.findings.length,2)});
test('duplicate allocation ID group excluded',()=>assert.equal(reconcile([inv()],[pay({allocation_id:'A'}),pay({allocation_id:'A'})]).invoices[0].paid,'0.00'));
test('duplicate invoices excluded',()=>assert.equal(reconcile([inv(),inv()],[pay()]).invoices.length,0));
test('currency isolation',()=>assert.equal(reconcile([inv()],[pay({currency:'USD'})]).invoices[0].status,'UNPAID'));
test('bank mismatch and unmatched references',()=>{const r=reconcile([inv()],[pay()],[bank({amount:'101'}),bank({payment_id:'P2'})]);assert.deepEqual(r.bank.map(x=>x.status),['AMOUNT_MISMATCH','UNMATCHED_BANK'])});
test('missing bank record flagged',()=>assert.equal(reconcile([inv()],[pay()],[]).bank[0].status,'MISSING_BANK'));
test('VAT rounding exact and mismatch',()=>{const r=reconcile([inv({net:'0.10',vat:'0.01',gross:'0.11'})],[]);assert.equal(r.findings.length,0);assert.equal(reconcile([inv({vat:'4'})],[]).findings[0].code,'VAT_MISMATCH')});
test('negative balance and totals',()=>{const r=reconcile([inv()],[pay({amount:'110'})]);assert.equal(totals(r.invoices,'AED').balance,'-5.00')});
test('CSV injection mitigated',()=>assert.match(csv([{party:'=1+2'}],['party']),/"'=1\+2"/));

test('import accepts reordered, normalized invoice headers',()=>{
  const rows=rowsFromMatrix(parseCSV(' GROSS , VAT , invoice_id , CURRENCY , NET , vat_rate , PARTY\r\n105,5,I1,AED,100,5,Demo'), 'invoices');
  assert.deepEqual(rows,[inv()]);
});
test('duplicate normalized column names rejected',()=>{
  assert.throws(()=>rowsFromMatrix([['party',' PARTY ','invoice_id','currency','net','vat_rate','vat','gross']], 'invoices'),/Duplicate column names/);
});
test('unexpected data beyond header rejected',()=>{
  assert.throws(()=>rowsFromMatrix([['payment_id','party','invoice_id','currency','amount'],['P1','Demo','I1','AED','105','extra']], 'payments'),/Unexpected extra column/);
});
test('imported CSV records reconcile with split allocations',()=>{
  const invoices=rowsFromMatrix(parseCSV('party,invoice_id,currency,net,vat_rate,vat,gross\nDemo,I1,AED,100,5,5,105\nDemo,I2,AED,50,5,2.50,52.50'), 'invoices');
  const payments=rowsFromMatrix(parseCSV('payment_id,party,invoice_id,currency,amount,allocation_id\nP1,Demo,I1,AED,105,A1\nP1,Demo,I2,AED,52.50,A2'), 'payments');
  const bankRows=rowsFromMatrix(parseCSV('payment_id,party,currency,amount\nP1,Demo,AED,157.50'), 'bank');
  const result=reconcile(invoices,payments,bankRows);
  assert.deepEqual(result.invoices.map(x=>x.status),['PAID','PAID']);
  assert.equal(result.bank[0].status,'MATCHED');
  assert.equal(result.findings.length,0);
});

const custom=[['Customer','Reference','Currency','Amount before VAT','Tax %','Tax amount','Invoice total'],['Demo','I1','AED','100','5','5','105']];
const mapping={party:0,invoice_id:1,currency:2,net:3,vat_rate:4,vat:5,gross:6};
test('explicit custom headers map into a normal invoice',()=>assert.deepEqual(mappedRows(custom,'invoices',mapping),[inv()]));
test('mapping rejects missing required field',()=>assert.throws(()=>mappedRows(custom,'invoices',{...mapping,gross:null}),/Choose a column/));
test('mapping rejects reused or out-of-range column',()=>{
  assert.throws(()=>mappedRows(custom,'invoices',{...mapping,gross:3}),/different source/);
  assert.throws(()=>mappedRows(custom,'invoices',{...mapping,gross:99}),/Invalid source/);
});
test('mapping rejects nonempty data beyond headers',()=>assert.throws(()=>mappedRows([custom[0],[...custom[1],'extra']],'invoices',mapping),/beyond the source header/));
test('mapping rejects a completely unmapped nonempty row',()=>assert.throws(()=>mappedRows([['Party','ID','Currency','Amount','Notes'],['','','','','note']],'bank',{party:0,payment_id:1,currency:2,amount:3}),/no mapped values/));
test('mapping preserves optional allocation ID or leaves it blank',()=>{
  const mat=[['Reference','Customer','Invoice','Currency','Amount','Split'],['P1','Demo','I1','AED','105','A1']];
  const m={payment_id:0,party:1,invoice_id:2,currency:3,amount:4};
  assert.equal(mappedRows(mat,'payments',m)[0].allocation_id,'');
  assert.equal(mappedRows(mat,'payments',{...m,allocation_id:5})[0].allocation_id,'A1');
});
test('open balances and overpayments are separate and currency isolated',()=>{
  const rows=reconcile([inv(),inv({invoice_id:'I2'}),inv({invoice_id:'I3',currency:'USD'})],[pay({amount:'125'})]).invoices;
  assert.deepEqual(balanceBreakdown(rows,'AED'),{outstanding:'105.00',overpaid:'20.00'});
  assert.equal(totals(rows,'AED').balance,'85.00');
});
test('aggregate payment balances exceed individual input limit safely',()=>{
  const r=reconcile([inv()],[pay({amount:'999999999999999.99'}),pay({payment_id:'P2',amount:'999999999999999.99'})]).invoices;
  assert.equal(totals(r,'AED').paid,'1999999999999999.98');
  assert.equal(balanceBreakdown(r,'AED').overpaid,'1999999999999894.98');
});

test('suggests one full invoice without mutating ledger',()=>{
  const i=[inv()],p=[],b=[bank()];
  const original=reconcile(i,p,b), s=suggestAllocations(i,p,b,original);
  assert.equal(s[0].status,'SUGGESTED');
  assert.equal(s[0].allocations[0].invoice_id,'I1');
  assert.equal(original.invoices[0].paid,'0.00');
  assert.equal(p.length,0);
});
test('suggests one-to-many exact full balances and draft can be reconciled after review',()=>{
  const i=[inv(),inv({invoice_id:'I2',net:'50',vat:'2.50',gross:'52.50'})],b=[bank({amount:'157.50'})];
  const s=suggestAllocations(i,[],b);
  assert.equal(s[0].status,'SUGGESTED');
  assert.deepEqual(s[0].allocations.map(x=>x.amount),['105.00','52.50']);
  const r=reconcile(i,s[0].allocations,b);
  assert.equal(r.bank[0].status,'MATCHED');
  assert.deepEqual(r.invoices.map(x=>x.status),['PAID','PAID']);
});
test('uses remaining balance after partial payment',()=>{
  const s=suggestAllocations([inv()],[pay({amount:'50'})],[bank({payment_id:'P2',amount:'55'})]);
  assert.equal(s[0].allocations[0].amount,'55.00');
});
test('refuses multiple possible invoice combinations',()=>{
  const s=suggestAllocations([inv(),inv({invoice_id:'I2'})],[],[bank()]);
  assert.equal(s[0].status,'AMBIGUOUS');assert.deepEqual(s[0].allocations,[]);
});
test('refuses single-vs-combination ambiguity',()=>{
  const i=[inv(),inv({invoice_id:'I2',net:'40',vat:'2',gross:'42'}),inv({invoice_id:'I3',net:'60',vat:'3',gross:'63'})];
  assert.equal(suggestAllocations(i,[],[bank()])[0].status,'AMBIGUOUS');
});
test('conflicting bank transfers are both withheld from draft export',()=>{
  const s=suggestAllocations([inv()],[],[bank(),bank({payment_id:'P2'})]);
  assert.deepEqual(s.map(x=>x.status),['CONFLICT','CONFLICT']);assert.ok(s.every(x=>x.allocations.length===0));
});
test('isolates currency and party and does not guess partial or advance payments',()=>{
  for(const b of [bank({party:'Other'}),bank({currency:'USD'}),bank({amount:'50'}),bank({amount:'110'})])
    assert.equal(suggestAllocations([inv()],[],[b])[0].status,'NO_MATCH');
});
test('duplicate bank records and matched bank rows are not suggested',()=>{
  assert.deepEqual(suggestAllocations([inv()],[],[bank(),bank()]),[]);
  assert.deepEqual(suggestAllocations([inv()],[pay()],[bank()]),[]);
});
test('invalid payment reference is reserved and party exceptions prevent speculation',()=>{
  assert.equal(suggestAllocations([inv()],[pay({amount:'bad'})],[bank()])[0].status,'REVIEW_REQUIRED');
  assert.equal(suggestAllocations([inv({vat:'4'})],[],[bank()])[0].status,'REVIEW_REQUIRED');
});
test('large groups use bounded review rather than guessing',()=>{
  const i=Array.from({length:13},(_,n)=>inv({invoice_id:'I'+n}));
  assert.equal(suggestAllocations(i,[],[bank()])[0].status,'SEARCH_LIMIT');
});
test('no bank file yields no suggestions',()=>assert.deepEqual(suggestAllocations([inv()],[],null),[]));
