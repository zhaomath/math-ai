/**
 * 删除墓碑（tombstone）回归测试
 * 运行：node test/tombstone.test.js
 * 覆盖：墓碑生成 / 云端墓碑拉回本地 / 本地旧记录不会复活 /
 *       本地墓碑不会把云端「复活」 / 过滤与物理清除 / 不影响其它记录的合并仲裁
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

global.window = global;
global.location = { hash: '#/teacher/class' };
global.navigator = { userAgent: 'node' };
global.document = {
  getElementById: () => null, querySelectorAll: () => [], querySelector: () => null,
  createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, remove() {} }),
  addEventListener: () => {}, body: { appendChild() {} }
};
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
global.CB = { enabled: false };

const ROOT = path.join(__dirname, '..');
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js', 'db.js'), 'utf8'), { filename: 'db.js' });

const checks = [];
function ck(name, cond, extra) { checks.push({ name, ok: !!cond, extra: extra || '' }); }

/* ---------- 1) 删除产生墓碑 ---------- */
const db = DB.emptyDb();
db.users = [{ id: 't1', role: 'teacher', name: '赵老师' }];
db.students = [{ id: 's1', name: '王小明', classId: 'cA' }];
db.classes = [
  { id: 'cA', name: '六（2）班', teacherId: 't1', studentIds: ['s1'] },
  { id: 'cB', name: '五（2）班', teacherId: 't1', studentIds: [] }
];
db.homework = [{ id: 'h1', classId: 'cA', title: 'A班作业' }];

const r = DB.deleteClassData(db, 'cA', 't1');
ck('删除成功', r.ok === true, r.msg);
ck('班级已不存活', !DB.aliveArr(db.classes).some(c => c.id === 'cA'));
ck('留下墓碑标记', db.classes.some(c => c.id === 'cA' && c.deleted === true));
ck('墓碑带删除时间', db.classes.find(c => c.id === 'cA').deletedAt > 0);
ck('其它班级不受影响', DB.aliveArr(db.classes).some(c => c.id === 'cB'));

/* ---------- 2) 云端有墓碑 → 其它设备同步后不复活 ---------- */
const cloud = [{ id: 'cA', name: '六（2）班', teacherId: 't1', studentIds: ['s1'], deleted: true, deletedAt: 1 },
               { id: 'cB', name: '五（2）班', teacherId: 't1', studentIds: [] }];
const deviceB = [                                    // 设备B：本地仍是删除前的旧数据（无墓碑）
  { id: 'cA', name: '六（2）班', teacherId: 't1', studentIds: ['s1'] },
  { id: 'cB', name: '五（2）班', teacherId: 't1', studentIds: [] }
];
const mergedB = DB.mergeArr(deviceB, cloud);
ck('云端墓碑让本地旧记录失效（不复活）', !mergedB.some(c => c.id === 'cA' && !c.deleted), JSON.stringify(mergedB.map(c => c.id + (c.deleted ? '(墓碑)' : ''))));
ck('本地仍保留墓碑以便继续同步', mergedB.some(c => c.id === 'cA' && c.deleted));
ck('正常班级照常合并', mergedB.some(c => c.id === 'cB' && !c.deleted));

/* ---------- 3) 本地有墓碑、云端无 → 不会把云端「复活」 ---------- */
const deviceC = [{ id: 'cA', name: '六（2）班', teacherId: 't1', studentIds: ['s1'], deleted: true, deletedAt: 2 }];
const mergedC = DB.mergeArr(deviceC, []);   // 云端还没有该记录
ck('本地墓碑被保留（不会被当成新班级）', mergedC.length === 1 && mergedC[0].deleted === true);
ck('墓碑不会被复活成存活班级', !DB.aliveArr(mergedC).some(c => c.id === 'cA'));

/* ---------- 4) 云端墓碑 → 拉入本地后仍是墓碑 ---------- */
const deviceD = [];
const mergedD = DB.mergeArr(deviceD, cloud);
ck('云端墓碑拉到本地仍标记为已删', mergedD.some(c => c.id === 'cA' && c.deleted === true));
ck('本地视图过滤掉已删班级', !DB.aliveArr(mergedD).some(c => c.id === 'cA'));

/* ---------- 5) 不影响其它记录的正常仲裁 ---------- */
const localE = [{ id: 'u1', name: '甲', updatedAt: 100 }, { id: 'u2', name: '乙', updatedAt: 100 }];
const cloudE = [{ id: 'u1', name: '甲改', updatedAt: 200 }];
const mergedE = DB.mergeArr(localE, cloudE);
ck('云端较新时取云端', mergedE.find(u => u.id === 'u1').name === '甲改');
ck('云端独有记录补入', mergedE.length === 2);

/* ---------- 6) 物理清除删除标记 ---------- */
const db2 = DB.emptyDb();
db2.classes = [{ id: 'cA', name: 'A', teacherId: 't1', deleted: true }, { id: 'cB', name: 'B', teacherId: 't1' }];
const n = DB.purgeClassTombstones(db2);
ck('清除删除标记数量正确', n === 1, String(n));
ck('墓碑被物理移除', !db2.classes.some(c => c.id === 'cA'));
ck('存活班级不受影响', db2.classes.some(c => c.id === 'cB'));

/* ---------- 7) 重复删除 ---------- */
const db3 = DB.emptyDb();
db3.classes = [{ id: 'cA', name: 'A', teacherId: 't1', deleted: true, deletedAt: 1 }];
const again = DB.deleteClassData(db3, 'cA', 't1');
ck('重复删除给出明确提示', again.ok === false && again.code === 'NOT_FOUND', again.msg);

/* ---------- 输出 ---------- */
let pass = 0;
checks.forEach(c => { console.log((c.ok ? 'PASS' : 'FAIL') + ' ' + c.name + (c.extra ? '  [' + c.extra + ']' : '')); if (c.ok) pass++; });
console.log('\n' + pass + '/' + checks.length + ' 通过');
process.exit(pass === checks.length ? 0 : 1);
