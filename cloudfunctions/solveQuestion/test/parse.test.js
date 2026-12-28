/** 解析器回归用例：模拟公开习题页正文结构，验证大题分段/答案关联/题型识别
 *  运行：node cloudfunctions/solveQuestion/test/parse.test.js */
const path = require('path');
const mod = require(path.join(__dirname, '..', 'index.js'));
const P = mod.__parse;

const SAMPLE = [
  '苏教版三年级数学试题：《除法的验算》',
  '一､计算下面各题，并且验算．',
  '86÷55= 98÷48= 43÷73= 413÷79=',
  '二､选择正确答案的序号填在括号里．',
  '1.548÷6=( ) A.91 B.908 C.912',
  '2.如果商是132，除数是7，余数是1，被除数是( )',
  'A.925 B.924 C.923',
  '3.472是5的( )',
  'A.95倍少3 B.94倍多2 C.95倍 D.94倍',
  '三､你能用下面的条件编除法算式吗?',
  '1.用3除，商是最大的两位数，没有余数．',
  '2.用7除，商是最小三位数，还余6．',
  '四､在□里填上适当的数．',
  '(90-60)÷□=150 408÷8+□=100',
  '(960-60)÷□=5 □÷(54-48)=726',
  '五､应用题．',
  '一批水泥27吨，若租用卡车运，每辆卡车的载重量是5吨，每次运费120元；若租用拖拉机，每辆拖拉机的载重量是2吨，每次运费65元．怎样租车才能使运费最少?',
  '参考答案',
  '一､173;123;1454596',
  '二､C;A;B',
  '四､5;49;160;121'
].join('\n');

const qs = P.parseQuestionsFromText(SAMPLE, 3);
console.log('解析题数:', qs.length);
qs.forEach((q, i) => {
  console.log(`\nQ${i + 1} [${q.type} / ${q.kp}]`);
  console.log('  题干:', q.stem);
  console.log('  答案:', q.answer || '(空)');
  if (q.options) console.log('  选项:', q.options.join(' | '));
});
const withAns = qs.filter(q => q.answer).length;
console.log(`\n=== 有答案 ${withAns}/${qs.length} ===`);

// 断言
const checks = [];
checks.push(['题数>=8', qs.length >= 8]);
checks.push(['选择题答案C', qs.some(q => q.options && q.answer === 'C')]);
checks.push(['填空答案有5', qs.some(q => q.answer === '5')]);
checks.push(['答案含4596', qs.some(q => q.answer === '4596')]);
checks.push(['题干不串大题标题', !qs.some(q => /三､|四､|参考答案/.test(q.stem))]);
checks.push(['无指令行残留', !qs.some(q => /^计算下面各题/.test(q.stem))]);
checks.push(['应用题被识别', qs.some(q => q.type === '应用题')]);
console.log('\n=== 断言 ===');
let pass = 0;
checks.forEach(([n, ok]) => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n); if (ok) pass++; });
console.log(`\n${pass}/${checks.length} 通过`);
process.exit(pass === checks.length ? 0 : 1);
