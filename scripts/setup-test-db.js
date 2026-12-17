'use strict';
const fs=require('node:fs'),path=require('node:path');const {Pool}=require('pg');const {loadLock,verifyMigrationIntegrity}=require('./verify-migration-integrity');
const {RLS_CONFIRMATION,RLS_MIGRATION_FILE}=require('../src/dedicated-db-migrator');
async function main(){const raw=process.env.FACTURATIONS_TEST_DATABASE_URL;if(!raw)throw Error('FACTURATIONS_TEST_DATABASE_URL is required');const u=new URL(raw);
 if(!['postgres:','postgresql:'].includes(u.protocol)||!['localhost','127.0.0.1'].includes(u.hostname)||u.pathname!=='/facturations_test')throw Error('Refusing migration outside localhost/facturations_test');
 verifyMigrationIntegrity();const enable=process.env.FACTURATIONS_TEST_ENABLE_RLS==='1',role=(process.env.FACTURATIONS_TEST_RUNTIME_ROLE||'').trim();if(enable&&!role)throw Error('FACTURATIONS_TEST_RUNTIME_ROLE is required for 063');
 const migrations=loadLock().migrations.filter(x=>enable||x.file!==RLS_MIGRATION_FILE);const pool=new Pool({connectionString:raw,connectionTimeoutMillis:5000});
 try{for(const m of migrations){if(m.file===RLS_MIGRATION_FILE)await pool.query("SELECT set_config('app.facturations_rls_rollout_authorized',$1,false),set_config('app.facturations_runtime_role',$2,false)",[RLS_CONFIRMATION,role]);
   await pool.query(fs.readFileSync(path.join(__dirname,'..','db',m.file),'utf8'));}
  console.info('Isolated test schema initialized through '+(enable?'063 with explicit test-only RLS authorization':'062; RLS deliberately OFF'));
 }finally{await pool.end();}}
main().catch(()=>{console.error('Isolated test schema setup failed');process.exitCode=1;});
