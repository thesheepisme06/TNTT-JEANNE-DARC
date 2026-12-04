import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import { validatePolicy, evaluate, attendanceStats } from '../backend/academic/grading.mjs';
import { fixture } from './academic-helper.mjs';

const exec = promisify(execFile);
const rule = { method:'weighted', missing:'pending', attendanceBase:'held', decimals:2,
  components:[{assessment:1,weight:2},{assessment:2,weight:1}],
  promotion:{logic:'all',rules:[{metric:'grade',op:'gte',value:7},{metric:'attendance',op:'gte',value:75}]} };

test('grading configurations handle weighted scores, missing data and rule groups', () => {
  const parsed = validatePolicy(rule, new Set([1,2]));
  const columns = [{id:1,max_points:1000},{id:2,max_points:2000}];
  const visits = { present:2,late:1,absent:1,marked:4,held:4 };
  assert.equal(evaluate(parsed,columns,new Map([[1,{points:900}]]),visits).promotion,'pending');
  const scores = new Map([[1,{points:900}],[2,{points:1200}]]);
  assert.deepEqual(evaluate(parsed,columns,scores,visits),{grade:8,attendanceRate:75,promotion:'pass'});
  assert.equal(evaluate({...parsed,method:'minimum'},columns,scores,visits).promotion,'fail');
  assert.equal(evaluate({...parsed,method:'maximum'},columns,scores,visits).grade,9);
  assert.equal(evaluate({...parsed,missing:'zero'},columns,new Map([[1,{points:900}]]),visits).grade,6);
  assert.equal(evaluate({...parsed,missing:'ignore'},columns,new Map([[1,{points:900}]]),visits).grade,9);
  assert.throws(()=>validatePolicy({...rule,components:[{assessment:99,weight:1}]},new Set([1,2])),TypeError);
  assert.throws(()=>validatePolicy({...rule,promotion:{metric:'grade',op:'constructor',value:7}},new Set([1,2])),TypeError);
  assert.deepEqual(attendanceStats({joined_on:'2026-08-02',ended_on:'2026-08-09'},[
    {id:1,held_on:'2026-08-01',state:'held'}, {id:2,held_on:'2026-08-02',state:'held'},
    {id:3,held_on:'2026-08-08',state:'planned'}, {id:4,held_on:'2026-08-09',state:'held'},
  ],new Map([[2,{status:'late'}]])),{held:1,marked:1,present:0,late:1,absent:0});
});

test('academic HTTP, permissions, immutable history, reports, audit, and backup/restore', async (t) => {
  const app=await fixture(); t.after(app.close);
  assert.equal((await app.send('academic')).status,401);
  const admin=await app.login('minh.anh@example.test');
  const teacher=await app.login('glv01@example.test');
  const office=await app.login('hanh.chinh@example.test');
  async function json(actor,path,method='GET',data,status=200) {
    const r=await actor(path,method,data); const payload=await r.json();
    assert.equal(r.status,status,JSON.stringify(payload).slice(0,200));return payload;
  }
  const existing=await json(admin,'academic');
  assert.equal(existing.classes.length,10);
  assert.equal(existing.years.length,2);
  const own=await json(teacher,'academic');
  assert.equal(own.classes.length,1);
  assert.equal(own.classes[0].name,'Thiếu 3');
  const other=existing.classes.find(({id,name})=>id!==own.classes[0].id && name!=='Chiên Con');
  await json(teacher,`academic/classes/${other.id}`,'GET',undefined,403);
  const visible=await json(office,`academic/classes/${other.id}`);
  assert.equal(visible.assessments.length,0);
  const year=(await json(admin,'academic/years','POST',{ name:'2030–2031', starts_on:'2030-08-01',ends_on:'2031-07-31' },201)).id;
  await json(admin,'academic/years','POST',{ name:'Trùng năm',starts_on:'2030-08-01',ends_on:'2030-12-01' },409);
  const cls=(await json(admin,'academic/classes','POST',{year_id:year,sector_code:'thieu',name:'Lớp kiểm thử'},201)).id;
  const base=`academic/classes/${cls}`;
  await json(teacher,base,'GET',undefined,403);
  await json(admin,`${base}/teachers`,'POST',{email:'glv01@example.test',enabled:true});
  const first=await json(office,`${base}/enroll`,'POST',{name:'Thiếu nhi kiểm thử',joined_on:'2030-08-01'});
  const second=await json(office,`${base}/enroll`,'POST',{name:'Thiếu nhi kiểm thử 2',joined_on:'2030-08-01'});
  await json(office,`${base}/enroll`,'POST',{person_id:first.person_id,joined_on:'2030-08-02'},409);
  const session=(await json(office,`${base}/sessions`,'POST',{title:'Sáng',held_on:'2030-08-04',slot:1,state:'held'})).id;
  const afternoon=(await json(office,`${base}/sessions`,'POST',{title:'Chiều',held_on:'2030-08-04',slot:2,state:'held'})).id;
  const present={enrollment_id:first.id,session_id:session,version:0,status:'present'};
  await json(teacher,`${base}/attendance`,'PUT',{entries:[present,{enrollment_id:second.id,session_id:session,version:0,status:'absent',reason:' '}]},400);
  assert.equal((await json(teacher,base)).attendance.length,0,'invalid batch is fully rolled back');
  await json(teacher,`${base}/attendance`,'PUT',{entries:[present]});
  await json(teacher,`${base}/attendance`,'PUT',{entries:[present]},409);
  await json(teacher,`${base}/attendance`,'PUT',{entries:[{...present,session_id:afternoon,status:'late'}]});
  const column=(await json(admin,`${base}/assessments`,'POST',{title:'Kiểm tra thử',position:1,maximum:20})).id;
  await json(teacher,`${base}/marks`,'PUT',{entries:[{enrollment_id:first.id,assessment_id:column,version:0,points:21}]},400);
  await json(teacher,`${base}/marks`,'PUT',{entries:[{enrollment_id:first.id,assessment_id:column,version:0,points:17}]});
  await json(admin,`${base}/policy`,'POST',{version:0,definition:{...rule,components:[{assessment:column,weight:1}]}});
  await json(admin,`${base}/policy`,'POST',{version:0,definition:{...rule,components:[{assessment:column,weight:1}]}},409);
  const query=`academic/report?year=${year}&class=${cls}&person=${first.person_id}`;
  const summary=await json(teacher,query);
  assert.equal(summary.classes[0].roster[0].grade,8.5);
  assert.equal(summary.classes[0].roster[0].promotion,'pass');
  for (const filter of [`year=${year}`, `year=${year}&sector=thieu`, `year=${year}&class=${cls}`, `year=${year}&person=${first.person_id}`]) {
    const excel=await admin(`academic/report?${filter}&format=xlsx`);
    assert.equal(excel.status,200);
    const wb=new ExcelJS.Workbook();await wb.xlsx.load(Buffer.from(await excel.arrayBuffer()));
    assert(wb.getWorksheet('Điểm danh').rowCount>1);
    const pdf=await admin(`academic/report?${filter}&format=pdf`);
    assert.equal(pdf.status,200);assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  }
  await json(admin,`academic/years/${year}/close`,'POST');
  await json(teacher,`${base}/marks`,'PUT',{entries:[{enrollment_id:first.id,assessment_id:column,version:1,points:18}]},409);
  const newYear=(await json(admin,'academic/years','POST',{name:'2031–2032',starts_on:'2031-08-01',ends_on:'2032-07-31'},201)).id;
  const newClass=(await json(admin,'academic/classes','POST',{year_id:newYear,sector_code:'thieu',name:'Lớp kiểm thử'},201)).id;
  await json(office,`academic/classes/${newClass}/enroll`,'POST',{person_id:first.person_id,joined_on:'2031-08-01'});
  const history=await json(admin,`academic/people/${first.person_id}`);
  assert.equal(history.history.length,2);
  assert.equal((await json(teacher,`academic/people/${first.person_id}`)).history.length,1);
  assert((await json(admin,`academic/audit?year=${year}`)).some(({action})=>action==='year.close'));
  await json(teacher,'academic/audit','GET',undefined,403);
  await json(admin,'members','PUT',{email:'glv01@example.test',name:'Thử khóa',role:'teacher',classes:[],enabled:false});
  await json(teacher,'academic','GET',undefined,401);

  const db=join(app.dir,'data','academic-demo.sqlite'), snapshot=join(app.dir,'backup.sqlite'), restored=join(app.dir,'restore.sqlite');
  const cli=fileURLToPath(new URL('../backend/academic/backup.mjs',import.meta.url));
  await exec(process.execPath,[cli,'backup',db,snapshot]);
  await exec(process.execPath,[cli,'restore',snapshot,restored]);
  await assert.rejects(exec(process.execPath,[cli,'restore',snapshot,restored]));
  const check=new DatabaseSync(restored,{readOnly:true});
  try {
    assert.equal(check.prepare('PRAGMA quick_check').get().quick_check,'ok');
    assert.equal(check.prepare('SELECT count(*) AS count FROM sessions').get().count,0);
    assert.equal(check.prepare('SELECT points FROM academic_marks WHERE assessment_id=? AND enrollment_id=?').get(column,first.id).points,1700);
  } finally { check.close(); }
});

test('legacy migration preserves original data and requires explicit score attribution', async (t) => {
  const app = await fixture(); t.after(app.close);
  const path = join(app.dir,'legacy.sqlite');
  const url = new URL('../backend/database.mjs',import.meta.url).href;
  const env = { ...process.env, DATABASE_PATH: path, ADMIN_EMAILS: '' };
  await exec(process.execPath, ['--input-type=module','-e', `
    import { run } from ${JSON.stringify(url)};
    const s=run("INSERT INTO students(name,class_id) VALUES('Học sinh mẫu','thieu-3')").lastInsertRowid;
    run("INSERT INTO attendance VALUES(?,'2026-09-06','present','')",s);
    run("INSERT INTO attendance VALUES(?,'2025-09-06','present','')",s);
    run("INSERT INTO scores VALUES(?,?)",s,JSON.stringify([8,null,null,null,null]));
  `],{env});
  const cli = fileURLToPath(new URL('../backend/academic/import-legacy.mjs',import.meta.url));
  const { stdout } = await exec(process.execPath,[cli,'--year','2026'],{env});
  const result = JSON.parse(stdout);
  assert.equal(result.imported,1); assert.equal(result.outsideYear,1); assert.equal(result.marks,0);
  await assert.rejects(exec(process.execPath,[cli,'--year','2027','--include-scores'],{env}));
  const db = new DatabaseSync(path,{readOnly:true});
  try {
    assert.equal(db.prepare('SELECT count(*) AS n FROM attendance').get().n,2);
    assert.equal(db.prepare('SELECT count(*) AS n FROM scores').get().n,1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM academic_attendance').get().n,1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM academic_marks').get().n,0);
    assert(!db.prepare('PRAGMA foreign_key_check').get());
  } finally { db.close(); }
});
