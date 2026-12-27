import test from 'node:test';
import assert from 'node:assert/strict';
import {publicSettings} from './sessionPersistence.js';
test('web settings preserve preferences without persisting account sessions or mutating memory',()=>{
 const original={theme:'oled',pcToken:'fixture-social',friendsToken:'fixture-friends',elyby:{username:'test',accessToken:'fixture-access',clientToken:'fixture-client'}};
 const safe=publicSettings(original);
 assert.deepEqual(safe,{theme:'oled',pcToken:'',friendsToken:'',elyby:{username:'test',accessToken:'',clientToken:''}});
 assert.equal(original.elyby.accessToken,'fixture-access');
 assert.deepEqual(publicSettings(safe),safe);
 assert.deepEqual(publicSettings(null),{});
});
