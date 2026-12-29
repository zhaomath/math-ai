/**
 * 班级删除回归测试
 * 运行：node test/class-delete.test.js
 * 覆盖：成功删除 / 同账号多班级隔离 / 越权 / 目标不存在 / 空目标 /
 *       关联数据（作业·提交·错题·学生归属·闯关推送范围）/ 旧数据残留 /
 *       重复删除 / 保存失败时的一致性
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

/* ---------- 最小浏览器环境 ---------- */
global.window = global;
global.location = { hash: '#/teacher/class', origin: 'https://zhaomath.github.io', protocol: 'https:', hostname: 'zhaomath.github.io' };
global.navigator = { userAgent: 'node' };
const view = { innerHTML: '' };
global.document = {
  getElementById: id => (id === 'view' ? view : null),
  querySelectorAll: () => [],
  querySelector: () => null,
  createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, remove() {} }),
  addEventListener: () => {},
  body: { appendChild() {} }
};
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
global.CB = { enabled: false };

const toasts = [];
let lastModal = null;
global.UI = {
  esc: s => String(s == null ? '' : s),
  toast: (m) => { toasts.push(String(m)); },
  modal: (opt) => { lastModal = opt; return function () {}; },
  confirm: (msg, cb) => { cb && cb(); },
  fmtDate: t => String(t || ''),
  fmtNum: n => String(n || 0)
};
global.Auth = { roleName: r => r, validPhone: p => /^1\d{10}$/.test(p) };
global.Analysis = { build: () => null, modal: () => {}, toggleHTML: () => '' };

const ROOT = path.join(__dirname, '..');
function load(f) { vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'), { filename: f }); }
load('db.js');
load('ai.js');
load('challenge.js');

(async () => {
const checks = [];
function ck(name, cond, extra) { checks.push({ name, ok: !!cond, extra: extra || '' }); }

/* ---------- 构造多班级、多关联数据的环境 ---------- */
function makeDb() {
  const db = DB.emptyDb();
  db.users = [
    { id: 't1', role: 'teacher', name: '赵老师', phone: '13800000001' },
    { id: 't2', role: 'teacher', name: '钱老师', phone: '13800000002' },
    { id: 's1', role: 'student', name: '王小明', points: 50, classId: 'cA' },
    { id: 's2', role: 'student', name: '李小红', points: 30, classId: 'cB' },
    { id: 'p1', role: 'parent', name: '王家长', studentId: 's1' }
  ];
  db.students = [
    { id: 's1', name: '王小明', points: 50, classId: 'cA' },
    { id: 's2', name: '李小红', points: 30, classId: 'cB' }
  ];
  db.parents = [{ id: 'p1', name: '王家长', studentId: 's1' }];
  db.classes = [
    { id: 'cA', name: '六（2）班', grade: 6, teacherId: 't1', studentIds: ['s1'] },
    { id: 'cB', name: '六（2）班', grade: 6, teacherId: 't1', studentIds: ['s2'] },  // 同名不同班
    { id: 'cC', name: '五（2）班', grade: 5, teacherId: 't1', studentIds: [] },
    { id: 'cD', name: '他人班级', grade: 6, teacherId: 't2', studentIds: [] }
  ];
  db.homework = [
    { id: 'h1', classId: 'cA', title: '六（2）班作业1', questions: [] },
    { id: 'h2', classId: 'cB', title: '六（2）班作业2', questions: [] }
  ];
  db.submissions = [
    { id: 'sub1', hwId: 'h1', studentId: 's1', score: 90 },
    { id: 'sub2', hwId: 'h2', studentId: 's2', score: 80 }
  ];
  db.wrongBook = [
    { id: 'w1', studentId: 's1', hwId: 'h1', type: '作业' },
    { id: 'w2', studentId: 's2', hwId: 'h2', type: '作业' },
    { id: 'w3', studentId: 's1', hwId: 'ch:cX', type: '闯关' }   // 闯关错题应保留
  ];
  db.challenges = [
    { id: 'cX', title: '全员关卡', classIds: [], studentIds: [], status: 'published' },
    { id: 'cY', title: '本班关卡', classIds: ['cA'], studentIds: [], status: 'published' }
  ];
  db.challengeRecords = [{ id: 'cr1', studentId: 's1', challengeId: 'cX', bestStars: 2 }];
  return db;
}

/* ---------- 1) 成功删除指定目标班级 ---------- */
let db = makeDb();
let r = DB.deleteClassData(db, 'cA', 't1');
ck('删除成功', r.ok === true, r.msg);
ck('目标班级不再存活', !DB.aliveArr(db.classes).some(c => c.id === 'cA'));
ck('删除留下墓碑标记（供多设备同步）', db.classes.some(c => c.id === 'cA' && DB.isDeleted(c)));
ck('同账号其它班级不受影响', DB.aliveArr(db.classes).filter(c => c.teacherId === 't1').length === 2);
ck('同名班级不受影响', db.classes.some(c => c.id === 'cB' && c.name === '六（2）班'));
ck('他人班级不受影响', db.classes.some(c => c.id === 'cD'));
ck('该班作业已删除', !db.homework.some(h => h.id === 'h1'));
ck('其它班作业保留', db.homework.some(h => h.id === 'h2'));
ck('该班提交记录已删除', !db.submissions.some(s => s.id === 'sub1'));
ck('其它班提交记录保留', db.submissions.some(s => s.id === 'sub2'));
ck('作业来源错题已清理', !db.wrongBook.some(w => w.id === 'w1'));
ck('闯关错题保留', db.wrongBook.some(w => w.id === 'w3'));
ck('学生账号保留', db.users.some(u => u.id === 's1'));
ck('学生积分保留', (DB.byId(db.users, 's1') || {}).points === 50);
ck('学生班级归属已解除', (DB.byId(db.students, 's1') || {}).classId === null);
ck('家长账号不受影响', db.parents.some(p => p.id === 'p1'));
ck('闯关记录保留', db.challengeRecords.some(x => x.id === 'cr1'));
ck('关卡推送范围移除该班', (DB.byId(db.challenges, 'cY') || {}).classIds.length === 0);
ck('范围清空的关卡转为草稿（不会意外面向全体）', (DB.byId(db.challenges, 'cY') || {}).status === 'draft');
ck('全员的关卡不受影响', (DB.byId(db.challenges, 'cX') || {}).status === 'published');

/* ---------- 2) 越权 / 不存在 / 空目标 ---------- */
db = makeDb();
r = DB.deleteClassData(db, 'cD', 't1');
ck('越权删除被拒绝', r.ok === false && r.code === 'FORBIDDEN', r.msg);
ck('越权时数据完全不变', db.classes.length === 4 && db.homework.length === 2);

r = DB.deleteClassData(db, 'not-exist', 't1');
ck('目标不存在给出明确提示', r.ok === false && r.code === 'NOT_FOUND', r.msg);
ck('目标不存在时数据不变', db.classes.length === 4);

r = DB.deleteClassData(db, '', 't1');
ck('空目标给出明确提示', r.ok === false && r.code === 'NO_TARGET', r.msg);

r = DB.deleteClassData(db, null, 't1');
ck('null 目标给出明确提示', r.ok === false && r.code === 'NO_TARGET', r.msg);

/* ---------- 3) 重复删除（幂等） ---------- */
db = makeDb();
const first = DB.deleteClassData(db, 'cA', 't1');
const second = DB.deleteClassData(db, 'cA', 't1');
ck('首次删除成功', first.ok === true);
ck('重复删除不报错且提示已不存在', second.ok === false && second.code === 'NOT_FOUND', second.msg);
ck('重复删除不产生额外副作用', DB.aliveArr(db.classes).length === 3);

/* ---------- 4) 旧数据残留清理 ---------- */
db = makeDb();
db.classes = db.classes.filter(c => c.id !== 'cA');                 // 模拟班级已被删
const stat = DB.purgeOrphanClassData(db);
ck('残留体检发现孤儿数据', stat.total > 0, JSON.stringify(stat));
ck('残留清理：学生归属解除', (DB.byId(db.students, 's1') || {}).classId === null);
ck('残留清理：孤儿作业删除', !db.homework.some(h => h.id === 'h1'));
ck('残留清理：孤儿提交删除', !db.submissions.some(s => s.id === 'sub1'));
ck('残留清理：正常数据不动', db.homework.some(h => h.id === 'h2') && db.classes.length === 3);
ck('残留清理不动删除标记', db.classes.some(c => c.id === 'cA' && DB.isDeleted(c)) === false);
const stat2 = DB.purgeOrphanClassData(db);
ck('二次清理无残留（幂等）', stat2.total === 0, JSON.stringify(stat2));

/* ---------- 5) UI 流程：确认弹窗 + 保存成功/失败 ---------- */
global.App = { user: { id: 't1', role: 'teacher', name: '赵老师' }, currentClassId: 'cA', setCurrentClass: function (id) { this.currentClassId = id; }, render: () => {}, go: () => {} };
load('teacher.js');

let saved = null;
const origSave = DB.save;
DB.save = async function (d) { saved = d; store[DB.KEY] = JSON.stringify(d); return { ok: true }; };  // 真实语义：先落本地

db = makeDb();
store[DB.KEY] = JSON.stringify(db);
toasts.length = 0; lastModal = null;
Teacher.render('class');
ck('班级管理页含「删除本班」入口', /删除本班/.test(view.innerHTML));
ck('班级管理页含残留清理入口', /清理已删班级残留/.test(view.innerHTML));

/* 触发删除按钮绑定：直接调用内部流程 */
const delBtn = { click: null };
// teacher.js 内部 deleteClass 通过按钮绑定触发，这里改为直接调用 modal 流程
// 用 UI.modal 捕获到的 actions 模拟「确认删除」
const api = (function () {
  // 通过页面按钮触发：找到绑定后无法直接调用，改为触发 DOM 事件不可行 → 走 modal 手动流程
  return null;
})();

/* 直接模拟：调用 deleteClass 流程 —— 通过触发 UI.modal 的 onClick */
/* teacher.js 未导出 deleteClass，这里改为验证 DB 层 + 通过按钮点击路径 */
/* 用最小改造：让 document.getElementById('btn-del-class') 返回一个可记录的对象 */
const btnCache = {};
global.document.getElementById = function (id) {
  if (id === 'btn-del-class') { if (!btnCache[id]) btnCache[id] = { onclick: null }; return btnCache[id]; }
  if (id === 'view') return view;
  return null;
};
Teacher.render('class');
const btn = { onclick: null };
/* afterClass 中通过 $('btn-del-class') 取元素并绑定 onclick → 重新渲染一次拿到绑定 */
Teacher.render('class');
/* 通过 DOM 桩中记录的按钮触发删除流程 */
const fakeBtn = btnCache['btn-del-class'];
ck('删除按钮已绑定处理函数', !!(fakeBtn && fakeBtn.onclick), 'teacher.js afterClass 绑定');

if (fakeBtn && fakeBtn.onclick) {
  fakeBtn.onclick();
  ck('弹出删除确认框', !!(lastModal && /删除班级/.test(lastModal.title || '')), lastModal ? lastModal.title : 'no modal');
  ck('确认框列出影响范围（学生/作业/提交）', lastModal && /学生/.test(lastModal.body) && /作业/.test(lastModal.body) && /提交/.test(lastModal.body));
  const act = (lastModal.actions || []).filter(a => /删除/.test(a.label || ''))[0];
  ck('确认框含「确认删除」按钮', !!act);
  if (act && act.onClick) {
    const dbNow = DB.get();
    const before = dbNow.classes.length;
    await act.onClick(function () {});
    ck('UI 流程确实删除了目标班级', DB.aliveArr(DB.get().classes).length === before - 1, '存活 ' + before + ' → ' + DB.aliveArr(DB.get().classes).length);
    ck('UI 流程提示删除成功且保留学生账号', toasts.some(t => /已删除班级/.test(t)), toasts.join(' | '));
  }
}

/* ---------- 6) 保存失败时的一致性 ---------- */
db = makeDb();
store[DB.KEY] = JSON.stringify(db);
App.currentClassId = 'cA';   // 明确指定目标班级为 cA
DB.save = async function (d) { saved = d; store[DB.KEY] = JSON.stringify(d); return { ok: false, errMsg: '网络异常' }; };  // 本地已落地，仅云端失败
toasts.length = 0; lastModal = null;
Teacher.render('class');
const fb2 = btnCache['btn-del-class'];
if (fb2 && fb2.onclick) {
  fb2.onclick();
  const act = (lastModal.actions || []).filter(a => /删除/.test(a.label || ''))[0];
  if (act && act.onClick) {
    await act.onClick(function () {});
    ck('云端同步失败时给出明确提示', toasts.some(t => /同步失败/.test(t)), toasts.join(' | '));
    ck('同步失败时本地仍完成删除（待重试同步）', DB.aliveArr(DB.get().classes).every(c => c.id !== 'cA'));
    ck('同步失败时其它班级不受影响', DB.get().classes.some(c => c.id === 'cB'));
  }
}
DB.save = origSave;

/* ---------- 输出 ---------- */
let pass = 0;
checks.forEach(c => { console.log((c.ok ? 'PASS' : 'FAIL') + ' ' + c.name + (c.extra ? '  [' + c.extra + ']' : '')); if (c.ok) pass++; });
console.log('\n' + pass + '/' + checks.length + ' 通过');
process.exit(pass === checks.length ? 0 : 1);
})();
