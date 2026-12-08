'use strict';

// Pure, bounded CSV parsing for bank statements (issue #187). No file access, no
// database, no network. Input is text already received through an authenticated,
// business-scoped path (not built yet). Amounts become integer cents without floats.
// Descriptions are data only: spreadsheet-formula prefixes are neutralised.

const crypto=require('node:crypto');

const MAX_BYTES=2*1024*1024;
const MAX_ROWS=5000;
const MAX_DESCRIPTION=200;
const DATE=/^(\d{4})-(\d{2})-(\d{2})$/;
const AMOUNT=/^(-)?(\d{1,10})(?:[.,](\d{1,2}))?$/;

class BankCsvError extends Error{
  constructor(code){super(code);this.name='BankCsvError';this.code=code;}
}

function parseRecords(text){
  const rows=[];
  let row=[],field='',quoted=false,afterQuote=false,i=0;
  while(i<text.length){
    const c=text[i];
    if(quoted){
      if(c==='"'){
        if(text[i+1]==='"'){field+='"';i+=2;continue;}
        quoted=false;afterQuote=true;i+=1;continue;
      }
      field+=c;i+=1;continue;
    }
    if(afterQuote){
      if(c===','){row.push(field);field='';afterQuote=false;i+=1;continue;}
      if(c==='\n' || c==='\r'){
        row.push(field);rows.push(row);row=[];field='';afterQuote=false;
        if(c==='\r' && text[i+1]==='\n') i+=2; else i+=1;
        if(rows.length>MAX_ROWS+1) throw new BankCsvError('TOO_MANY_ROWS');
        continue;
      }
      throw new BankCsvError('INVALID_CSV_QUOTE');
    }
    if(c==='"'){
      if(field!=='') throw new BankCsvError('INVALID_CSV_QUOTE');
      quoted=true;i+=1;continue;
    }
    if(c===','){row.push(field);field='';i+=1;continue;}
    if(c==='\n' || c==='\r'){
      row.push(field);rows.push(row);row=[];field='';
      if(c==='\r' && text[i+1]==='\n') i+=2; else i+=1;
      if(rows.length>MAX_ROWS+1) throw new BankCsvError('TOO_MANY_ROWS');
      continue;
    }
    field+=c;i+=1;
  }
  if(quoted) throw new BankCsvError('UNTERMINATED_QUOTE');
  if(field!==''||row.length>0||afterQuote){row.push(field);rows.push(row);}
  return rows;
}

function toCents(value){
  const m=AMOUNT.exec(String(value).trim());
  if(!m) return null;
  const frac=(m[3]||'').padEnd(2,'0');
  const cents=Number(m[2])*100+Number(frac||0);
  if(!Number.isSafeInteger(cents)) return null;
  return m[1]?-cents:cents;
}

function validDate(v){
  const m=DATE.exec(v);
  if(!m) return false;
  const [y,mo,d]=[Number(m[1]),Number(m[2]),Number(m[3])];
  const t=new Date(Date.UTC(y,mo-1,d));
  return t.getUTCFullYear()===y && t.getUTCMonth()===mo-1 && t.getUTCDate()===d;
}

function cleanDescription(v){
  let d=String(v).normalize('NFC').replace(/[\u0000-\u001f\u007f‪-‮]/g,' ').replace(/\s+/g,' ').trim();
  if(/^[=+\-@]/.test(d)) d=`'${d}`;
  return d.slice(0,MAX_DESCRIPTION);
}

// Required headers: date, description and either amount OR debit+credit (case-insensitive).
function parseBankCsv({businessId,text}){
  if(typeof businessId!=='string' || !businessId || businessId.length>200) throw new BankCsvError('INVALID_BUSINESS_SCOPE');
  if(typeof text!=='string' || text.length===0) throw new BankCsvError('EMPTY_INPUT');
  if(Buffer.byteLength(text,'utf8')>MAX_BYTES) throw new BankCsvError('INPUT_TOO_LARGE');
  const records=parseRecords(text.replace(/^﻿/,''));
  const header=(records.shift()||[]).map(h=>h.trim().toLowerCase());
  const normalizedHeaders=new Set();
  for(const name of header){
    if(!name) throw new BankCsvError('INVALID_HEADERS');
    if(normalizedHeaders.has(name)) throw new BankCsvError('DUPLICATE_HEADERS');
    normalizedHeaders.add(name);
  }
  const col=n=>header.indexOf(n);
  const [iDate,iDesc,iAmt,iDeb,iCred]=['date','description','amount','debit','credit'].map(col);
  if(iDate<0 || iDesc<0 || (iAmt<0 && (iDeb<0 || iCred<0))) throw new BankCsvError('MISSING_COLUMNS');
  if(records.length>MAX_ROWS) throw new BankCsvError('TOO_MANY_ROWS');
  const lines=[],rejected=[];
  const seen=new Map();
  records.forEach((r,idx)=>{
    const rowNo=idx+2;
    if(r.length===1 && r[0].trim()==='') return;
    if(r.length!==header.length){rejected.push({row:rowNo,reason:'COLUMN_COUNT'});return;}
    const date=r[iDate].trim();
    if(!validDate(date)){rejected.push({row:rowNo,reason:'INVALID_DATE'});return;}
    let cents;
    if(iAmt>=0) cents=toCents(r[iAmt]);
    else{
      const d=r[iDeb].trim()===''?0:toCents(r[iDeb]);
      const c=r[iCred].trim()===''?0:toCents(r[iCred]);
      cents=(d===null||c===null||d<0||c<0||(d>0&&c>0))?null:c-d;
    }
    if(cents===null){rejected.push({row:rowNo,reason:'INVALID_AMOUNT'});return;}
    const description=cleanDescription(r[iDesc]);
    // Identical lines on the same day are legitimate: the occurrence index keeps them distinct
    // while a re-import of the same file produces the same fingerprints.
    const base=`${date}\0${cents}\0${description}`;
    const n=(seen.get(base)||0)+1;seen.set(base,n);
    const fingerprint=crypto.createHash('sha256')
      .update('facturations-bank-line-v1\0').update(businessId,'utf8').update('\0').update(base,'utf8').update(`\0${n}`).digest('hex');
    lines.push(Object.freeze({businessId,date,amountCents:cents,description,fingerprint}));
  });
  return Object.freeze({lines:Object.freeze(lines),rejected:Object.freeze(rejected)});
}

module.exports={BankCsvError,MAX_BYTES,MAX_ROWS,parseBankCsv};
