// Opt-in only. Uses an isolated replica set, synthetic records and loopback sockets.
import mongoose from 'mongoose';
import { once } from 'events';
import { randomUUID } from 'crypto';
import { fixture } from './fixture';
import { ScoreLedger, Task, TaskSubmission } from '../src/models';
import { emitToUser } from '../src/realtime/socket';

async function run() {
  const f = await fixture(100);
  let checkedOut = 0, peak = 0;
  const db = mongoose.connection.getClient();
  db.on('connectionCheckedOut', () => { peak = Math.max(peak, ++checkedOut); });
  db.on('connectionCheckedIn', () => { checkedOut--; });
  try {
    for (const size of [10,25,50,100]) {
      const ids = Array.from({length:size}, (_,i)=>i+1);
      const tasks = await Promise.all(ids.map(i=>f.task(i)));
      const sockets = ids.map(i=>f.socket(f.tokens[i]));
      peak = 0;
      let errors = 0, delivered = 0;
      const started = performance.now(), cpu = process.cpuUsage();
      let rss = process.memoryUsage().rss;
      const sample = setInterval(()=>{rss=Math.max(rss,process.memoryUsage().rss);},50);
      try {
        await Promise.all(sockets.map(async (s,i) => {
          const ready = once(s,'connect',{signal:AbortSignal.timeout(20000)});
          s.on('load:probe',()=>delivered++);
          s.connect(); await ready;
          emitToUser(f.users[i+1].id,'load:probe',{ok:true});
        }));
        async function batch(fn: (id: number) => PromiseLike<{status:number}>, expected: number) {
          const times = await Promise.all(ids.map(async i => {
            const start = performance.now();
            try { if ((await fn(i)).status !== expected) errors++; }
            catch { errors++; }
            return performance.now()-start;
          }));
          times.sort((a,b)=>a-b);
          return [times.reduce((a,b)=>a+b,0)/size,times[Math.ceil(size*.5)-1],times[Math.ceil(size*.95)-1]].map(Math.round);
        }
        const read = await batch(i=>f.api(i,'/tasks'),200);
        const submit = await batch(i=>f.post(i,'/tasks/'+tasks[i-1].id+'/submit',{
          summary:'Synthetic work', idempotencyKey:randomUUID(),
        }),201);
        const approve = await batch(i=>f.post(0,'/tasks/'+tasks[i-1].id+'/review',{
          decision:'APPROVE',qualityRating:'EXCELLENT',
        }),200);
        const filter = { $in: tasks.map(t=>t._id) };
        const state = await Promise.all([
          Task.countDocuments({_id:filter,status:'COMPLETED'}),
          TaskSubmission.countDocuments({taskId:filter,status:'APPROVED'}),
          ScoreLedger.countDocuments({taskId:filter,earnedPoints:55}),
        ]);
        const elapsed = performance.now()-started;
        const used = process.cpuUsage(cpu);
        const connected = sockets.filter(s=>s.connected).length;
        console.log('LOAD',JSON.stringify({size,read,submit,approve,errors,connected,delivered,state,peak,
          rssMiB:Math.ceil(rss/1048576),cpuPercent:Math.round((used.user+used.system)/10/elapsed),ms:Math.round(elapsed)}));
        if (state.some(n=>n!==size) || connected!==size || delivered!==size || errors) process.exitCode=1;
      } finally {
        clearInterval(sample);
        for (const s of sockets) s.close();
      }
    }
  } finally { await f.close(); }
}
run().catch(err=>{ console.error('Load run failed',err.name); process.exitCode=1; });
