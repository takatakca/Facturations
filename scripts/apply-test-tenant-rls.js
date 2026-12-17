'use strict';
const fs=require('node:fs'),path=require('node:path'); const {Client}=require('pg'); const {RLS_CONFIRMATION}=require('../src/dedicated-db-migrator');
async function main(){const a=process.env.FACTURATIONS_TEST_DATABASE_URL,b=process.env.FACTURATIONS_RUNTIME_DATABASE_URL;if(!a||!b)throw Error('TEST_RLS_DATABASE_URLS_REQUIRED');
 const o=new URL(a),r=new URL(b);if(!['127.0.0.1','localhost'].includes(o.hostname)||o.pathname!=='/facturations_test'||r.hostname!==o.hostname||r.pathname!==o.pathname)throw Error('REFUSING_NON_DISPOSABLE_DATABASE');
 const c=new Client({connectionString:a,connectionTimeoutMillis:5000});await c.connect();try{
  await c.query("SELECT set_config('app.facturations_rls_rollout_authorized',$1,false),set_config('app.facturations_runtime_role',$2,false)",[RLS_CONFIRMATION,decodeURIComponent(r.username)]);
  await c.query(fs.readFileSync(path.join(__dirname,'..','db','063_enable_tenant_rls.sql'),'utf8'));console.log('PASS: disposable 063 applied with explicit test-only authorization.');
 }finally{await c.query("SELECT set_config('app.facturations_rls_rollout_authorized','',false),set_config('app.facturations_runtime_role','',false)").catch(()=>{});await c.end();}}
main().catch(e=>{console.error('FAIL: '+(e.code||e.message||'TEST_RLS_APPLY_FAILED'));process.exitCode=1;});
