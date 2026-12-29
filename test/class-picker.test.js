/**
 * 班级 ↔ 学生联动选择回归测试（mini-DOM，可真实点击）
 * 运行：node test/class-picker.test.js
 * 覆盖：只列本人班级 / 点班级联动出该班学生 / 切换班级清除上一班学生 /
 *       同名班级可区分 / 面向全部学生时禁用 / 保存后范围正确
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

/* ---------- mini-DOM：支持 getElementById / querySelectorAll / innerHTML 重解析 ---------- */
function attrs(tag) {
  const o = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:]*)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(tag))) o[m[1]] = m[2];
  return o;
}
function mkEl(tag, a, doc) {
  const el = {
    tag: tag, attrs: a, checked: ('checked' in a), disabled: ('disabled' in a),
    value: a.value || '', onclick: null,
    _cls: (a.class || '').split(/\s+/).filter(Boolean),
    getAttribute: k => (a[k] !== undefined ? a[k] : null),
    setAttribute: (k, v) => { a[k] = v; },
    classList: {
      toggle: (c, on) => {
        const i = el._cls.indexOf(c);
        if (on === undefined) { if (i > -1) el._cls.splice(i, 1); else el._cls.push(c); return; }
        if (on && i === -1) el._cls.push(c);
        if (!on && i > -1) el._cls.splice(i, 1);
      },
      contains: c => el._cls.indexOf(c) > -1,
      add: c => { if (el._cls.indexOf(c) === -1) el._cls.push(c); },
      remove: c => { const i = el._cls.indexOf(c); if (i > -1) el._cls.splice(i, 1); }
    }
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._html || ''; },
    set(v) { el._html = v; doc._parse(v); }
  });
  return el;
}
const doc = {
  idMap: {}, classrows: [], clsBoxes: [], stuBoxes: [],
  getElementById(id) { return this.idMap[id] || null; },
  querySelectorAll(sel) {
    if (sel === '.ce-classrow') return this.classrows;
    if (sel === '.ce-stu') return this.stuBoxes;
    if (sel === '.ce-cls') return this.clsBoxes;
    return [];
  },
  _parse(html) {
    const s = String(html || '');
    // 学生复选框（每次渲染整块替换）
    if (/<input[^>]*class="ce-stu"/.test(s)) {
      this.stuBoxes = [];
      const re = /<input[^>]*>/g; let m;
      while ((m = re.exec(s))) {
        const a = attrs(m[0]);
        if ((a.class || '').indexOf('ce-stu') > -1) this.stuBoxes.push(mkEl('input', a, this));
      }
    }
    // 班级行
    const cre = /<div class="ce-classrow"[^>]*>/g; let c;
    while ((c = cre.exec(s))) {
      const a = attrs(c[0]);
      this.classrows.push(mkEl('div', a, this));
    }
    // 班级推送复选框
    const bre = /<input[^>]*>/g; let b;
    while ((b = bre.exec(s))) {
      const a = attrs(b[0]);
      if ((a.class || '').indexOf('ce-cls') > -1) this.clsBoxes.push(mkEl('input', a, this));
      if (a.id) this.idMap[a.id] = mkEl('input', a, this);
    }
    // 带 id 的容器
    const dre = /<div[^>]*id="([^"]+)"[^>]*>/g; let d;
    while ((d = dre.exec(s))) {
      const a = attrs(d[0]);
      this.idMap[a.id] = mkEl('div', a, this);
    }
  }
};

global.window = global;
global.location = { hash: '#/teacher/challenge', origin: 'https://zhaomath.github.io', protocol: 'https:', hostname: 'zhaomath.github.io' };
global.navigator = { userAgent: 'node' };
global.document = doc;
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
  toast: m => { toasts.push(String(m)); },
  modal: opt => { lastModal = opt; doc._parse(opt.body); return function () {}; },
  confirm: (m, cb) => { cb && cb(); },
  fmtDate: t => String(t || ''), fmtNum: n => String(n || 0)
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

/* ---------- 数据：两个同名班级 + 一个他人班级 ---------- */
const db = DB.emptyDb();
db.users = [{ id: 't1', role: 'teacher', name: '赵老师' }, { id: 't2', role: 'teacher', name: '钱老师' }];
db.students = [
  { id: 's1', name: '王小明', classId: 'cA' }, { id: 's2', name: '李小红', classId: 'cA' },
  { id: 's3', name: '张小刚', classId: 'cB' },
  { id: 's4', name: '外班生', classId: 'cOther' }
];
db.classes = [
  { id: 'cA', name: '六（2）班', teacherId: 't1', studentIds: ['s1', 's2'] },
  { id: 'cB', name: '六（2）班', teacherId: 't1', studentIds: ['s3'] },
  { id: 'cOther', name: '他人班级', teacherId: 't2', studentIds: ['s4'] }
];
store[DB.KEY] = JSON.stringify(db);

global.App = { user: { id: 't1', role: 'teacher', name: '赵老师' }, currentClassId: 'cA', setCurrentClass() {}, render: () => {}, go: () => {} };
load('teacher.js');

/* ---------- 纯函数层 ---------- */
ck('classesOfTeacher 只返回本人班级', Challenge.classesOfTeacher(db, 't1').length === 2, JSON.stringify(Challenge.classesOfTeacher(db, 't1').map(c => c.name)));
ck('他人班级被排除', !Challenge.classesOfTeacher(db, 't1').some(c => c.id === 'cOther'));
ck('studentsOfClass 返回该班学生', Challenge.studentsOfClass(db, 'cA').length === 2);
ck('studentsOfClass 不混入其它班学生', !Challenge.studentsOfClass(db, 'cA').some(s => s.id === 's4'));
ck('同名班级按 id 取到各自学生', Challenge.studentsOfClass(db, 'cA').length === 2 && Challenge.studentsOfClass(db, 'cB').length === 1);

/* ---------- UI 联动 ---------- */
/* 打开「新建关卡」弹窗：触发按钮绑定 */
const btn = { onclick: null };
const viewEl = { innerHTML: '' };
doc.getElementById = function (id) {
  if (id === 'ca-new') return btn;
  if (id === 'view') return viewEl;
  return doc.idMap[id] || null;
};
Teacher.render('challenge');
ck('闯关管理页含新建关卡入口', !!btn.onclick);
btn.onclick();   // 打开弹窗 → body 注入 + 绑定

ck('弹窗含班级选择器', doc.classrows.length === 2, doc.classrows.length + ' 个班级行');
ck('班级列表不含他人班级', !doc.classrows.some(r => r.getAttribute('data-cls') === 'cOther'));
ck('班级行标注 ID 以区分同名班', doc.classrows.some(r => (r.getAttribute('data-cls') === 'cA')) && doc.classrows.some(r => r.getAttribute('data-cls') === 'cB'));

/* 初始：只显示第一个班（cA）的学生 */
ck('初始学生区只含第一个班学生', doc.stuBoxes.length === 2, doc.stuBoxes.length + ' 人');
ck('初始学生区不含其它班学生', !doc.stuBoxes.some(b => b.value === 's3'));
ck('初始班级行高亮', doc.classrows.some(r => r.classList.contains('active')));

/* 勾选一个学生，然后切换到另一个班 */
if (doc.stuBoxes.length) doc.stuBoxes[0].checked = true;
const rowB = doc.classrows.find(r => r.getAttribute('data-cls') === 'cB');
ck('可点击切换班级', !!(rowB && rowB.onclick));
if (rowB) rowB.onclick();

ck('切换后学生区刷新为新班学生', doc.stuBoxes.length === 1, doc.stuBoxes.length + ' 人');
ck('切换后显示的是新班学生', doc.stuBoxes[0] && doc.stuBoxes[0].value === 's3');
ck('切换后旧班学生信息已清除', !doc.stuBoxes.some(b => b.value === 's1' || b.value === 's2'));
ck('切换后旧班勾选状态不残留', doc.stuBoxes.every(b => !b.checked));
ck('切换后高亮跟着切换', doc.classrows.filter(r => r.classList.contains('active')).length === 1 &&
   doc.classrows.find(r => r.classList.contains('active')).getAttribute('data-cls') === 'cB');

/* 面向全部学生 → 禁用班级推送勾选 */
const allBox = doc.idMap['ce-all'];
ck('存在「面向全部学生」开关', !!allBox);
if (allBox) { allBox.checked = true; allBox.onchange && allBox.onchange(); }
ck('面向全部学生时班级推送勾选被禁用', doc.clsBoxes.length > 0 && doc.clsBoxes.every(b => b.disabled === true));

/* ---------- 保存：范围写入正确 ---------- */
DB.save = async function (d) { store[DB.KEY] = JSON.stringify(d); return { ok: true }; };
const saveAct = (lastModal.actions || []).filter(a => /保存并发布/.test(a.label || ''))[0];
ck('存在「保存并发布」按钮', !!saveAct);
/* 保存 1：当前处于「面向全部学生」状态 → 班级与学生范围都清空 */
if (saveAct && saveAct.onClick) {
  await saveAct.onClick(function () {});
  const saved = DB.get();
  const ch = saved.challenges[0];
  ck('关卡已创建', !!ch);
  ck('面向全部学生时清空班级与学生范围', ch && ch.classIds.length === 0 && ch.studentIds.length === 0, JSON.stringify(ch && ch.classIds));
}
/* 保存 2：复位为「指定班级」→ 只推送勾选的班级 */
btn.onclick();
const allBox2 = doc.idMap['ce-all'];
if (allBox2) { allBox2.checked = false; allBox2.onchange && allBox2.onchange(); }
doc.clsBoxes.forEach(b => { b.disabled = false; });
const clsA = doc.clsBoxes.find(b => b.value === 'cA');
if (clsA) clsA.checked = true;
const saveAct2 = (lastModal.actions || []).filter(a => /保存并发布/.test(a.label || ''))[0];
if (saveAct2 && saveAct2.onClick) {
  await saveAct2.onClick(function () {});
  const saved2 = DB.get();
  const ch2 = saved2.challenges[saved2.challenges.length - 1];
  ck('推送班级 = 勾选的 cA', ch2 && ch2.classIds.length === 1 && ch2.classIds[0] === 'cA', JSON.stringify(ch2 && ch2.classIds));
  ck('未把他人班级写入推送范围', ch2 && !ch2.classIds.includes('cOther'));
}

/* ---------- 输出 ---------- */
let pass = 0;
checks.forEach(c => { console.log((c.ok ? 'PASS' : 'FAIL') + ' ' + c.name + (c.extra ? '  [' + c.extra + ']' : '')); if (c.ok) pass++; });
console.log('\n' + pass + '/' + checks.length + ' 通过');
process.exit(pass === checks.length ? 0 : 1);
})();
