'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const portal=fs.readFileSync(path.join(root,'src/browser-client-portal.js'),'utf8');
const banking=fs.readFileSync(path.join(root,'src/browser-bank-import.js'),'utf8');

function channel(v){
  const c=v/255;
  return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
}
function luminance(hex){
  const raw=hex.replace('#','');
  const r=channel(parseInt(raw.slice(0,2),16));
  const g=channel(parseInt(raw.slice(2,4),16));
  const b=channel(parseInt(raw.slice(4,6),16));
  return 0.2126*r+0.7152*g+0.0722*b;
}
function contrast(a,b){
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
}

test('banking controls and portal secondary actions keep >=3:1 visible boundaries',()=>{
  assert.match(banking,/textarea\{[^}]*border:2px solid #64748b/);
  assert.match(banking,/select\{[^}]*border:2px solid #64748b/);
  assert.match(banking,/fieldset\{[^}]*border:2px solid #64748b/);
  assert.match(portal,/\.secondary\{[^}]*border:2px solid #64748b/);
  assert.ok(contrast('#64748b','#ffffff')>=3);
});

test('portal footer and semantic status text keep WCAG AA text contrast',()=>{
  assert.match(portal,/footer\{[^}]*color:#52647c/);
  assert.ok(contrast('#52647c','#f3f6fa')>=4.5);
  for(const [foreground,background] of [
    ['#334155','#eef2f7'],
    ['#7c2d12','#fff7ed'],
    ['#14532d','#dcfce7'],
    ['#1e3a8a','#dbeafe'],
    ['#7f1d1d','#fee2e2'],
  ]){
    assert.ok(contrast(foreground,background)>=4.5,foreground+' on '+background);
  }
});
