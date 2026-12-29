/**
 * 闯关题目去重与快照回归测试
 * 运行：node test/challenge-dup.test.js
 * 覆盖：同一关卡内不出现重复题 / 题目固定快照 / 题量尽量充足 /
 *       各单元各难度均不重复 / 教师指定题与自动补题混合也不重复
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

global.window = global;
global.location = { hash: '#/student/challenge' };
global.navigator = { userAgent: 'node' };
global.document = { getElementById: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), addEventListener: () => {}, body: { appendChild() {} } };
const store = {};
global.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
global.CB = { enabled: false };
global.App = { user: { id: 's1', role: 'student' } };

const ROOT = path.join(__dirname, '..');
function load(f) { vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'), { filename: f }); }
load('db.js');
load('challenge.js');

const checks = [];
function ck(name, cond, extra) { checks.push({ name, ok: !!cond, extra: extra || '' }); }
function dupCount(list) {
  const seen = {}, dup = [];
  list.forEach(q => { const k = Challenge.qKey(q.stem); if (seen[k]) dup.push(q.stem); seen[k] = 1; });
  return dup;
}

const db = DB.emptyDb();

/* ---------- 1) 各单元 × 各难度：题目不重复 ---------- */
let allDup = [];
DB.UNITS_6U.forEach(u => {
  ['easy', 'hard', 'challenge'].forEach(d => {
    const ch = { id: 'ch_' + u.id + '_' + d, unitId: u.id, difficulty: d, qCount: 8 };
    const qs = Challenge.buildQuestions(ch, db);
    const dup = dupCount(qs);
    if (dup.length) allDup.push(u.name + '/' + d + ' 重复' + dup.length + '道');
    ck(u.name + ' · ' + Challenge.DIFFS[d].label + '：题目不重复', dup.length === 0, dup.length ? dup[0].slice(0, 24) : qs.length + ' 题');
  });
});
ck('全部单元与难度均无重复题', allDup.length === 0, allDup.join('; '));

/* ---------- 2) 题量尽量充足 ---------- */
const ch62 = { id: 'chX', unitId: 'u62', difficulty: 'easy', qCount: 8 };
const qs62 = Challenge.buildQuestions(ch62, db);
ck('题量达到设定值 8 题', qs62.length === 8, qs62.length + ' 题');
const poolSize = Challenge.kpsOf('u62').length;
ck('题量不少于知识点数', qs62.length >= poolSize, qs62.length + ' ≥ ' + poolSize);
const kpSet = {}; qs62.forEach(q => { kpSet[q.kp] = 1; });
ck('尽量覆盖多个知识点', Object.keys(kpSet).length >= Math.min(poolSize, 3), Object.keys(kpSet).length + ' 个知识点');

/* ---------- 3) 快照固定：同一关卡每次进入题目一致 ---------- */
const chS = { id: 'chS', unitId: 'u67', difficulty: 'easy', qCount: 6 };
const first = Challenge.buildQuestions(chS, db);
Challenge.freezeQuestions(chS, first);
const second = Challenge.buildQuestions(chS, db);
ck('快照生效：再次组题结果一致', JSON.stringify(first.map(q => q.stem)) === JSON.stringify(second.map(q => q.stem)));
ck('快照题量与首次一致', first.length === second.length, first.length + ' / ' + second.length);
const again = Challenge.buildQuestions(chS, db);
ck('快照多次进入保持稳定', JSON.stringify(second.map(q => q.stem)) === JSON.stringify(again.map(q => q.stem)));

/* ---------- 4) 教师指定题 + 自动补题，混合也不重复 ---------- */
db.questionBank = [
  { id: 'q1', stem: '教师题：3/4 × 2 = ?', answer: '3/2', type: '填空', kp: '分数乘整数', unit: 'u62' },
  { id: 'q2', stem: '3/4 × 2 = ?', answer: '3/2', type: '填空', kp: '分数乘整数', unit: 'u62' }   // 与教师题重复
];
const chMix = { id: 'chM', unitId: 'u62', difficulty: 'easy', qCount: 6, questionIds: ['q1', 'q2'] };
const mix = Challenge.buildQuestions(chMix, db);
ck('教师题与自动补题混合后不重复', dupCount(mix).length === 0, dupCount(mix).length + ' 重复');

/* ---------- 5) 题目都有答案与知识点 ---------- */
ck('每题都有答案', qs62.every(q => q.answer !== '' && q.answer !== undefined));
ck('每题都有知识点与题型', qs62.every(q => q.kp && q.type));

/* ---------- 6) 答案宽松等价 ---------- */
ck('分数 3/2 与小数 1.5 等价', Challenge.equiv('3/2', '1.5'));
ck('百分数 50% 与 0.5 等价', Challenge.equiv('50%', '0.5'));
ck('带分数 1又1/2 与 1.5 等价', Challenge.equiv('1又1/2', '1.5'));
ck('千分位 1,500 与 1500 等价', Challenge.equiv('1,500', '1500'));
ck('分数与整数等价', Challenge.equiv('6/2', '3'));
ck('近似值不算对（1/3 vs 0.333）', !Challenge.equiv('1/3', '0.333'));
ck('明显不同不算对（2/3 vs 0.7）', !Challenge.equiv('2/3', '0.7'));
ck('文本答案仍按原样比较', !Challenge.equiv('相等', '不等'));

/* ---------- 7) 未作答检测 ---------- */
ck('全部作答时返回 -1', Challenge.firstUnanswered([{correct:true},{correct:false}]) === -1);
ck('找出第一道未作答', Challenge.firstUnanswered([{correct:true},{correct:null},{correct:null}]) === 1);
ck('未定义也算未作答', Challenge.firstUnanswered([{correct:true},{}]) === 1);

/* ---------- 输出 ---------- */
let pass = 0;
checks.forEach(c => { console.log((c.ok ? 'PASS' : 'FAIL') + ' ' + c.name + (c.extra ? '  [' + c.extra + ']' : '')); if (c.ok) pass++; });
console.log('\n' + pass + '/' + checks.length + ' 通过');
process.exit(pass === checks.length ? 0 : 1);
