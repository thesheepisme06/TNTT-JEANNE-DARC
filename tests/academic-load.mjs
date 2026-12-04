import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './academic-helper.mjs';

test('20 and 50 concurrent authenticated users read and contend for grade cells', async (t) => {
  const app = await fixture(); t.after(app.close);
  for (const size of [20, 50]) {
    const begin = performance.now();
    const clients = await Promise.all(Array.from({ length: size }, (_, index) => app.login(`glv${String(index + 1).padStart(2,'0')}@example.test`)));
    const targets = await Promise.all(clients.map(async (client) => {
      const catalog = await client('academic'); assert.equal(catalog.status,200);
      const { classes } = await catalog.json(); assert.equal(classes.length,1);
      const data = await client(`academic/classes/${classes[0].id}`); assert.equal(data.status,200);
      const { cls, roster, assessments, marks, sessions } = await data.json();
      assert.equal(roster.length,15); assert.equal(assessments.length,6); assert.equal(sessions.length,40);
      const grade = marks.find((item)=>item.enrollment_id===roster[0].id&&item.assessment_id===assessments[0].id);
      return { client, cls, entry:{enrollment_id:roster[0].id,assessment_id:assessments[0].id,points:7,version:grade?.version||0} };
    }));
    const results = await Promise.all(targets.map(async ({client,cls,entry})=>{
      const start = performance.now();
      const response = await client(`academic/classes/${cls.id}/marks`,'PUT',{entries:[entry]});
      await response.json();
      return { status:response.status, latency:performance.now()-start };
    }));
    const saved = results.filter(({status})=>status===200).length, conflicts = results.filter(({status})=>status===409).length;
    assert.equal(saved,10); assert.equal(conflicts,size-10);
    const latencies = results.map(({latency})=>latency).sort((a,b)=>a-b);
    t.diagnostic(`${size} sessions: ${saved} saved, ${conflicts} expected conflicts, ${Math.round(performance.now()-begin)} ms total, write p95 ${Math.round(latencies[Math.ceil(size*0.95)-1])} ms`);
  }
});
