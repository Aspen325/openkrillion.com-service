import test from 'node:test';
import assert from 'node:assert/strict';
import {viewportMetrics} from '../public/viewport.mjs';
test('iPad keyboard is detected using visual height, not the layout viewport',()=>{
 assert.deepEqual(viewportMetrics({width:1024,height:450,top:25,baseline:768,focused:true,touch:true}),{width:1024,height:450,top:25,keyboard:true,compact:true});
 assert.equal(viewportMetrics({width:1024,height:740,baseline:768,focused:true,touch:true}).keyboard,false);
 assert.equal(viewportMetrics({width:1024,height:400,baseline:768,focused:false,touch:true}).keyboard,false);
 assert.equal(viewportMetrics({width:1024,height:400,baseline:768,focused:true,touch:false}).keyboard,false);
 assert.equal(viewportMetrics({width:1024,height:400,baseline:768,focused:true,touch:true,scale:2}).keyboard,false);
});
