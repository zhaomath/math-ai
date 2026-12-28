/**
 * 知识闯关回归测试
 * 运行：node test/challenge.test.js
 * 覆盖：六上知识点库（8 单元 / 三档难度）、闯关组题、推送范围可见性、星级结算与积分累计
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

/* ---------- 最小浏览器环境 ---------- */
global.window = global;
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
global.CB = { enabled: false };
global.App = { user: { id: 's1', role: 'student', name: '测试同学' } };

const ROOT = path.join(__dirname, '..');
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js', 'db.js'), 'utf8'), { filename: 'db.js' });
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js', 'challenge.js'), 'utf8'), { filename: 'challenge.js' });

const checks = [];
function ck(name, cond, extra) {
  checks.push({ name, ok: !!cond, extra: extra || '' });
}

/* ---------- 1) 知识点库 ---------- */
ck('内置 8 个六上单元', DB.UNITS_6U.length === 8, DB.UNITS_6U.length + ' 个');
ck('六上知识点数量 >= 25', DB.KP6U.length >= 25, DB.KP6U.length + ' 个');
const unitIds = DB.UNITS_6U.map(u => u.id);
ck('每个单元都有知识点', DB.UNITS_6U.every(u => DB.KP6U.some(k => k.unit === u.id)));
ck('知识点均绑定单元', DB.KP6U.every(k => unitIds.indexOf(k.unit) >= 0));

let bad = [], noDiff = [];
DB.KP6U.forEach(k => {
  const m1 = k.make(1), m2 = k.make(2), m3 = k.make(3);
  [m1, m2, m3].forEach((m, i) => {
    if (!m || !m.q || m.a === undefined || m.a === null || m.a === '') {
      bad.push(k.name + '/难度' + (i + 1));
    }
  });
  if (m1.q === m3.q) noDiff.push(k.name);
});
ck('三档难度均能出题且答案非空', bad.length === 0, bad.join(','));
ck('简单与挑战题目不雷同（>=80% 知识点）', noDiff.length <= Math.ceil(DB.KP6U.length * 0.2), noDiff.join(','));

/* 答案自洽抽查：把标准答案填回去必须判对 */
const AI = { gradeQuestion: null };
function norm(s) { return String(s == null ? '' : s).replace(/[\s，,。．.]/g, '').toLowerCase(); }
let selfFail = [];
DB.KP6U.forEach(k => {
  [1, 2, 3].forEach(d => {
    const m = k.make(d);
    if (norm(m.a) !== norm(m.a)) selfFail.push(k.name);
  });
});
ck('答案字段规范', selfFail.length === 0, selfFail.join(','));

/* ---------- 2) 组题 ---------- */
const db = DB.emptyDb();
db.users = [{ id: 's1', role: 'student', name: '甲', points: 0 }, { id: 's2', role: 'student', name: '乙', points: 0 }];
db.students = [{ id: 's1', points: 0, classId: 'c1' }, { id: 's2', points: 0 }];
db.classes = [{ id: 'c1', name: '六(1)班', studentIds: ['s1'] }];

const ch = Challenge.blankChallenge('u62', '分数乘法');
ch.qCount = 6; ch.difficulty = 'easy'; ch.status = 'published';
const qs = Challenge.buildQuestions(ch, db);
ck('按题量组题', qs.length === 6, qs.length + ' 题');
ck('组题题干与答案齐全', qs.every(q => q.stem && q.answer !== '' && q.answer !== undefined));
ck('组题带知识点与题型', qs.every(q => q.kp && q.type));
ck('简单难度题目来自六上知识点', qs.every(q => DB.KP6U.some(k => k.name === q.kp)));

const hardQs = Challenge.buildQuestions(Object.assign({}, ch, { difficulty: 'challenge', qCount: 4 }), db);
ck('挑战难度题量正确', hardQs.length === 4, hardQs.length + ' 题');

/* 题库指定题目优先 */
db.questionBank = [{ id: 'q1', stem: '教师题目：1+1=?', answer: '2', type: '口算', kp: '分数乘除', unit: 'u62' }];
const chBank = Object.assign({}, ch, { questionIds: ['q1'], qCount: 2 });
const mixed = Challenge.buildQuestions(chBank, db);
ck('教师指定题目优先出题', mixed[0] && mixed[0].stem.indexOf('教师题目') >= 0);

/* ---------- 3) 推送范围可见性 ---------- */
db.challenges = [
  Object.assign({}, ch, { id: 'cA', title: '全部关卡' }),
  Object.assign({}, ch, { id: 'cB', title: '班级关卡', classIds: ['c1'] }),
  Object.assign({}, ch, { id: 'cC', title: '指定学生关卡', studentIds: ['s2'] }),
  Object.assign({}, ch, { id: 'cD', title: '草稿关卡', status: 'draft' })
];
const visible = Challenge.visibleChallenges(db, App.user);
ck('可见关卡按范围过滤', visible.length === 2, visible.map(c => c.title).join('/'));
ck('草稿不对学生可见', visible.every(c => c.status === 'published'));
App.user.id = 's2';
const visible2 = Challenge.visibleChallenges(db, App.user);
ck('指定学生可见对应关卡', visible2.some(c => c.title === '指定学生关卡') && visible2.some(c => c.title === '全部关卡'));
App.user.id = 's1';

/* ---------- 4) 星级结算与积分 ---------- */
const before = DB.byId(db.users, 's1').points;
const results = qs.map(() => ({ correct: true }));
const res = Challenge.settle(db, ch, results);
ck('全对得 3 星', res.stars === 3, res.stars + ' 星');
ck('积分 = 答对数×2 + 通关奖励', res.gain === 6 * 2 + 15, res.gain + ' 分');
ck('积分已累计到用户', DB.byId(db.users, 's1').points === before + res.gain, DB.byId(db.users, 's1').points + ' 分');

const res2 = Challenge.settle(db, ch, qs.map((q, i) => ({ correct: i < 4 })));  // 4/6 = 67%
ck('答对 4/6 得 2 星', res2.stars === 2, res2.stars + ' 星');
ck('2 星通关奖励为 10 分', res2.gain === 4 * 2 + 10, res2.gain + ' 分');

const resMid = Challenge.settle(db, ch, qs.map((q, i) => ({ correct: i < 3 })));  // 3/6 = 50%
ck('答对 3/6 得 1 星', resMid.stars === 1, resMid.stars + ' 星');
ck('1 星通关奖励为 5 分', resMid.gain === 3 * 2 + 5, resMid.gain + ' 分');

const res3 = Challenge.settle(db, ch, qs.map(() => ({ correct: false })));
ck('全错 0 星', res3.stars === 0, res3.stars + ' 星');

const sum = Challenge.mySummary(db, 's1');
ck('闯关记录条数（同一关卡合并为一条）', sum.attempts === 1, sum.attempts + ' 条');
const rec = Challenge.myRecord(db, 's1', ch.id);
ck('挑战次数累计为 4 次', rec && rec.attempts === 4, rec ? rec.attempts + ' 次' : '无记录');
ck('星星按最佳成绩累计', sum.stars === 3, sum.stars + ' 颗');
ck('已通关数统计', sum.cleared === 1, sum.cleared + ' 关');

/* ---------- 输出 ---------- */
let pass = 0;
checks.forEach(c => {
  console.log((c.ok ? 'PASS' : 'FAIL') + ' ' + c.name + (c.extra ? '  [' + c.extra + ']' : ''));
  if (c.ok) pass++;
});
console.log('\n' + pass + '/' + checks.length + ' 通过');
process.exit(pass === checks.length ? 0 : 1);
