/**
 * 知识闯关 UI 冒烟测试（最小 DOM 桩）
 * 运行：node test/challenge.ui.test.js
 * 验证：学生端闯关地图与教师端闯关管理页能真实渲染出关键元素，且不抛异常
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

/* ---------- 最小 DOM 桩 ---------- */
const view = { innerHTML: '' };
global.window = global;
global.location = { hash: '#/student/challenge', origin: 'https://zhaomath.github.io', protocol: 'https:', hostname: 'zhaomath.github.io' };
global.navigator = { userAgent: 'node' };
global.document = {
  getElementById: id => (id === 'view' ? view : null),
  querySelectorAll: () => [],
  querySelector: () => null,
  createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, remove() {}, click() {} }),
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

/* UI 桩（避免引入真实弹窗 DOM 依赖） */
global.UI = {
  esc: s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  toast: () => {},
  modal: () => {},
  fmtDate: t => String(t || ''),
  fmtNum: n => String(n || 0)
};
global.Analysis = { build: () => null, modal: () => {}, toggleHTML: () => '' };
global.Auth = { roleName: r => r };

const ROOT = path.join(__dirname, '..');
function load(f) {
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'), { filename: f });
}
load('db.js');
load('challenge.js');

/* 构造一份含闯关数据的数据库 */
const db = DB.emptyDb();
db.users = [{ id: 't1', role: 'teacher', name: '赵老师', phone: '13800000001', pwd: 'x' },
             { id: 's1', role: 'student', name: '王小明', points: 20, classId: 'c1' }];
db.students = [{ id: 's1', name: '王小明', points: 20, classId: 'c1' }];
db.classes = [{ id: 'c1', name: '六(1)班', teacherId: 't1', studentIds: ['s1'] }];
db.questionBank = [{ id: 'q1', stem: '3/4 × 2 = ?', answer: '3/2', type: '填空', kp: '分数乘整数', unit: 'u62' }];
const ch = Challenge.blankChallenge('u62', '分数乘法');
ch.id = 'ch1'; ch.title = '分数乘法 · 挑战关'; ch.difficulty = 'challenge';
ch.qCount = 5; ch.status = 'published'; ch.createdAt = Date.now();
db.challenges = [ch];
store[DB.KEY] = JSON.stringify(db);

load('ai.js');

global.App = { user: db.users[1], go: () => {}, render: () => {} };
load('student.js');
load('teacher.js');

const checks = [];
function ck(name, cond, extra) { checks.push({ name, ok: !!cond, extra: extra || '' }); }

/* 学生端闯关地图 */
let html = '';
try {
  html = Student.render('challenge');
  ck('学生端闯关页可渲染', typeof html === 'string' && html.length > 100, (html || '').length + ' 字符');
  ck('包含「知识闯关」标题', /知识闯关/.test(html));
  ck('包含关卡标题', /分数乘法/.test(html));
  ck('包含难度徽章', /挑战/.test(html));
  ck('包含开始闯关入口', /开始闯关|再挑战/.test(html));
  ck('包含积分统计', /我的积分/.test(html));
} catch (e) {
  ck('学生端闯关页可渲染', false, e.message);
}

/* 难度筛选 */
try {
  global.location.hash = '#/student/challenge?d=easy';
  const h2 = Student.render('challenge');
  ck('难度筛选生效（简单无匹配关卡）', /难度|还没有关卡|换个难度/.test(h2));
} catch (e) {
  ck('难度筛选生效', false, e.message);
}

/* 教师端闯关管理 */
try {
  global.App.user = db.users[0];
  const th = Teacher.render('challenge');
  ck('教师端闯关管理页可渲染', typeof th === 'string' && th.length > 100, (th || '').length + ' 字符');
  ck('包含「知识闯关管理」', /知识闯关管理/.test(th));
  ck('包含单元卡片（八单元）', /长方体和正方体/.test(th) && /扇形统计图/.test(th));
  ck('包含新建关卡入口', /新建关卡/.test(th));
  ck('包含一键铺示例关卡', /一键铺示例关卡/.test(th));
  ck('包含推送范围说明', /推送/.test(th));
} catch (e) {
  ck('教师端闯关管理页可渲染', false, e.message);
}

/* 输出 */
let pass = 0;
checks.forEach(c => { console.log((c.ok ? 'PASS' : 'FAIL') + ' ' + c.name + (c.extra ? '  [' + c.extra + ']' : '')); if (c.ok) pass++; });
console.log('\n' + pass + '/' + checks.length + ' 通过');
process.exit(pass === checks.length ? 0 : 1);
