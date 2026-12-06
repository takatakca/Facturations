'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createStaffAuthStore}=require('../src/staff-auth-store');
const {createStaffInvitationStore}=require('../src/staff-invitation-store');
const {createCatalogStore,CatalogError}=require('../src/product-catalog-store');

const DATABASE=process.env.FACTURATIONS_TEST_DATABASE_URL;
const PASSWORD='fictional-product-catalog-password-2026';
const product=(x={})=>({
  name:'Consultation fictive',sku:'CONSULT-'+crypto.randomBytes(4).toString('hex'),
  unitPriceCents:12500,taxCodes:['TPS','TVQ'],active:true,...x,
});
async function identity(auth,invitations,role){
  const email=crypto.randomUUID()+'@example.test';
  const user=await auth.createPendingStaff({email,password:PASSWORD,role});
  const invite=await invitations.issueInvitation({staffId:user.id});
  await invitations.redeemInvitation({token:invite.token,password:PASSWORD});
  const session=await auth.authenticate({email:user.email,password:PASSWORD});
  return {id:user.id,token:session.token};
}
test('isolated product catalog enforces OWNER, tenant, audit revisions, unique SKU, and revocation',
  {skip:!DATABASE},async()=>{
    const target=new URL(DATABASE);
    assert.ok(['localhost','127.0.0.1'].includes(target.hostname));
    assert.equal(target.pathname,'/facturations_test');
    assert.equal(process.env.FACTURATIONS_DATABASE_URL,undefined);
    const {Pool}=require('pg'),pool=new Pool({connectionString:DATABASE});
    const tenant='products-'+crypto.randomUUID();
    const otherTenant='products-'+crypto.randomUUID();
    try{
      const auth=createStaffAuthStore({pool,businessId:tenant});
      const invites=createStaffInvitationStore({pool,businessId:tenant});
      const owner=await identity(auth,invites,'OWNER');
      const staff=await identity(auth,invites,'STAFF');
      const ownerAccess={sessionToken:owner.token,ownerId:owner.id};
      const staffAccess={sessionToken:staff.token,ownerId:staff.id};
      const store=createCatalogStore({pool,businessId:tenant});
      const foreign=createCatalogStore({pool,businessId:otherTenant});
      const command=(who,input,extra={})=>({sessionToken:who.token,ownerId:who.id,input,...extra});
      const data=product();
      const created=await store.saveProduct(command(owner,data));
      assert.equal(created.revision,1);
      assert.equal((await store.listProducts(ownerAccess)).length,1);
      const first=await store.getProduct({...ownerAccess,id:created.id});
      assert.deepEqual(first.taxCodes,['TPS','TVQ']);
      assert.equal(first.unitPriceCents,12500);
      await assert.rejects(foreign.getProduct({...ownerAccess,id:created.id}),
        err=>err instanceof CatalogError&&err.code==='OWNER_REQUIRED');
      await assert.rejects(store.saveProduct(command(staff,product())),
        err=>err.code==='OWNER_REQUIRED'&&err.statusCode===403);
      await assert.rejects(store.listProducts(staffAccess),
        err=>err.code==='OWNER_REQUIRED'&&err.statusCode===403);
      await assert.rejects(store.saveProduct(command(owner,product({sku:data.sku.toLowerCase()}))),
        err=>err.code==='SKU_ALREADY_EXISTS'&&err.statusCode===409);
      const edited=await store.saveProduct(command(owner,
        product({sku:data.sku,name:'Service modifié',active:false,taxCodes:[]}),
        {id:created.id,expectedRevision:1}));
      assert.equal(edited.revision,2);
      assert.equal((await store.getProduct({...ownerAccess,id:created.id})).active,false);
      await assert.rejects(store.saveProduct(command(owner,data,{id:created.id,expectedRevision:1})),
        err=>err.code==='REVISION_CONFLICT'&&err.statusCode===409);
      const history=await pool.query(
        'SELECT action,revision FROM facturations_catalog_product_events WHERE business_id=$1 AND product_id=$2 ORDER BY revision',
        [tenant,created.id]);
      assert.deepEqual(history.rows,[{action:'CREATED',revision:1},{action:'UPDATED',revision:2}]);
      await assert.rejects(pool.query(
        'DELETE FROM facturations_catalog_product_events WHERE business_id=$1',[tenant]),
        err=>err.code==='55000');
      assert.equal(await auth.revokeSession(owner.token),true);
      await assert.rejects(store.listProducts(ownerAccess),
        err=>err.code==='OWNER_REQUIRED'&&err.statusCode===403);
    }finally{await pool.end();}
});
