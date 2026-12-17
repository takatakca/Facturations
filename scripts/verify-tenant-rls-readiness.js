'use strict';
const { Pool } = require('pg');
const { EXPECTED_TABLES, EXPECTED_VIEWS } = require('./verify-runtime-db-privileges');
const GUARDS=Object.freeze(['facturations_validate_issued_invoice_provenance','facturations_validate_issued_invoice_document_integrity','facturations_validate_qualified_document_integrity']);
function inv(v,c){if(!v){const e=new Error(c);e.code=c;throw e;}}
async function verifyTenantRlsReadiness({pool,runtimeRole}) {
  inv(pool&&typeof pool.query==='function','RLS_PREFLIGHT_POOL_REQUIRED'); inv(runtimeRole,'RLS_PREFLIGHT_RUNTIME_ROLE_REQUIRED');
  const version=await pool.query("SELECT current_setting('server_version_num')::integer AS n"); inv(version.rows[0].n>=150000,'RLS_PREFLIGHT_POSTGRES_15_REQUIRED');
  const role=await pool.query('SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=$1',[runtimeRole]);
  inv(role.rows.length===1,'RLS_PREFLIGHT_RUNTIME_ROLE_MISSING'); inv(Object.values(role.rows[0]).every(v=>v===false),'RLS_PREFLIGHT_RUNTIME_ROLE_UNSAFE');
  const mem=await pool.query('SELECT count(*)::integer AS n FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname=$1',[runtimeRole]);
  inv(mem.rows[0].n===0,'RLS_PREFLIGHT_RUNTIME_MEMBERSHIP_FORBIDDEN');
  const tables=await pool.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,a.attname IS NOT NULL AS has_business_id,pg_get_userbyid(c.relowner) AS owner
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='business_id' AND a.attnum>0 AND NOT a.attisdropped
    WHERE n.nspname='public' AND c.relkind='r' AND c.relname=ANY($1::text[]) ORDER BY c.relname`,[EXPECTED_TABLES]);
  inv(tables.rows.length===EXPECTED_TABLES.length,'RLS_PREFLIGHT_TABLE_INVENTORY_MISMATCH');
  inv(tables.rows.every(r=>r.has_business_id&&!r.relrowsecurity&&!r.relforcerowsecurity&&r.owner!==runtimeRole),'RLS_PREFLIGHT_TABLE_STATE_MISMATCH');
  const policies=await pool.query(`SELECT c.relname,
      p.polname='facturations_tenant_business_isolation' AS name_ok,
      p.polpermissive AS permissive_ok,
      p.polcmd='*' AS command_ok,
      p.polroles=ARRAY[0]::oid[] AS roles_ok,
      pg_get_expr(p.polqual,p.polrelid)=pg_get_expr(p.polwithcheck,p.polrelid) AS predicates_match,
      regexp_replace(pg_get_expr(p.polqual,p.polrelid),'[[:space:]]+|::text','','g')
        IN ('(business_id=current_setting(''app.business_id'',true))',
            'business_id=current_setting(''app.business_id'',true)') AS predicate_ok
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=ANY($1::text[]) ORDER BY c.relname,p.polname`,[EXPECTED_TABLES]);
  inv(policies.rows.length===EXPECTED_TABLES.length,'RLS_PREFLIGHT_POLICY_COUNT_MISMATCH');
  for(const r of policies.rows) inv(r.name_ok===true&&r.permissive_ok===true&&r.command_ok===true&&
    r.roles_ok===true&&r.predicates_match===true&&r.predicate_ok===true,'RLS_PREFLIGHT_POLICY_DEFINITION_MISMATCH');
  const views=await pool.query(`SELECT c.relname,
      COALESCE(c.reloptions @> ARRAY['security_invoker=true'],false) AS invoker_ok
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='v' AND c.relname=ANY($1::text[])`,[EXPECTED_VIEWS]);
  inv(views.rows.length===2&&views.rows.every(r=>r.invoker_ok===true),'RLS_PREFLIGHT_VIEW_INVOKER_REQUIRED');
  const guards=await pool.query(`SELECT p.proname,p.prosrc,pg_get_userbyid(p.proowner) AS owner,
      p.prosecdef AS secdef_ok,
      COALESCE(p.proconfig @> ARRAY['search_path=pg_catalog, public'],false) AS path_ok,
      NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl
        WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE') AS public_revoked
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname=ANY($1::text[])`,[GUARDS]);
  inv(guards.rows.length===3,'RLS_PREFLIGHT_GUARD_INVENTORY_MISMATCH');
  const marker="IF NULLIF(current_setting('app.business_id', true), '') IS DISTINCT FROM NEW.business_id THEN";
  for(const r of guards.rows){const g=r.prosrc.indexOf(marker),firstRead=r.prosrc.indexOf('SELECT');
    inv(r.secdef_ok===true&&r.path_ok===true&&r.owner!==runtimeRole&&r.public_revoked===true&&
      g>=0&&firstRead>g&&r.prosrc.includes("RAISE EXCEPTION 'tenant context required'")&&r.prosrc.includes("ERRCODE='42501'"),'RLS_PREFLIGHT_GUARD_HARDENING_MISMATCH');}
  return Object.freeze({tables:tables.rows.length,policies:policies.rows.length,views:views.rows.length,guards:guards.rows.length});
}
async function main(){const ownerRaw=process.env.FACTURATIONS_TEST_DATABASE_URL,runtimeRaw=process.env.FACTURATIONS_RUNTIME_DATABASE_URL;
  if(!ownerRaw||!runtimeRaw)throw Error('RLS_PREFLIGHT_DATABASE_URLS_REQUIRED'); const o=new URL(ownerRaw),r=new URL(runtimeRaw);
  if(!['127.0.0.1','localhost'].includes(o.hostname)||o.pathname!=='/facturations_test'||r.hostname!==o.hostname||r.pathname!==o.pathname)throw Error('RLS_PREFLIGHT_REFUSING_NON_DISPOSABLE_DATABASE');
  const pool=new Pool({connectionString:ownerRaw,connectionTimeoutMillis:5000}); try{const x=await verifyTenantRlsReadiness({pool,runtimeRole:decodeURIComponent(r.username)});
    console.log(`PASS: pre-063 RLS catalogue gate (${x.tables} tables, ${x.policies} policies, ${x.views} views, ${x.guards} guards); RLS remains OFF.`);}finally{await pool.end();}}
if(require.main===module)main().catch(e=>{console.error('FAIL: '+(e.code||e.message||'RLS_PREFLIGHT_FAILED'));process.exitCode=1;});
module.exports={verifyTenantRlsReadiness,GUARDS};
