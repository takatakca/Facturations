'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {createCustomerDirectory}=require('../src/customer-directory');

test('customer directory read uses the server tenant context and the same transaction client',async()=>{
  const calls=[];
  let releases=0;
  const client={
    async query(sql,args){
      calls.push({sql,args});
      if(sql.includes("set_config('app.business_id'"))return {rows:[{business_id:args[0]}]};
      return {rows:[{id:'11111111-1111-4111-8111-111111111111',name:'Synthetic',email:'synthetic@example.test',
        address:null,created_at:new Date('2026-12-14T00:00:00Z')}]};
    },
    release(error){assert.equal(error,undefined);releases++;}
  };
  const pool={async connect(){return client;}};
  const directory=createCustomerDirectory({pool,businessId:'tenant-customer'});
  const result=await directory.listCustomers({page:1,pageSize:20,offset:0,search:null});
  assert.equal(result.customers[0].name,'Synthetic');
  assert.deepEqual(calls.map(c=>c.sql),[
    'BEGIN',
    "SELECT set_config('app.business_id', $1, true) AS business_id",
    calls[2].sql,
    'COMMIT'
  ]);
  assert.match(calls[2].sql,/FROM invoice_customers AS c/);
  assert.match(calls[2].sql,/c\.business_id=\$1/);
  assert.deepEqual(calls[2].args,['tenant-customer',21,0,null]);
  assert.equal(releases,1);
});
