/**
 * ============================================================================
 * solveQuestion —— 拍照识题 + 自动分步解题（阶段② CloudBase 云函数）
 * 所有者：赵老师 / 紫琅第一小学 · 小学数学AI助教
 *
 * 职责：
 *   1. 接收教师端上传的题目图片（base64 Data URL）或题干文字
 *   2. 通过 CloudBase AI 网关调用视觉/文本大模型（密钥由云端托管，前端零密钥）
 *   3. 输出与前端 import.js / analysis.js 对齐的结构化题目与纯文字解析
 *   4. 仅作为「起草助手」，结果必须由教师在「核对入库」弹窗确认后才写入题库
 *
 * 输入 event：
 *   {
 *     image:     'data:image/jpeg;base64,...'   // 可选，单图 ≤1.5MB，前端压缩后传入
 *     stem:      '题干文字（可选，图片识别后可补充）',
 *     grade:     3,                            // 1~6，默认 3
 *     action:    'fetchUrl' | 'solve' | 'recognize' | 'grade',
 *                                              // fetchUrl: 免费联网取题（纯网页抓取解析，不调用大模型，零 Token 费用）
 *                                              // solve/recognize/grade: 视觉模型识题（按 Token 计费，v2.26 起前端已停用）
 *     url:       'https://...'                 // 仅 action:'fetchUrl' 需要，公开习题网页地址
 *     questions: [{ stem, type }],             // 仅 action:'grade' 需要，按作业题序传入（不传标准答案）
 *     teacherId: 't1'                          // 教师账号 ID，用于轻量身份校验
 *   }
 *
 * 输出：
 *   fetchUrl 模式：{ ok:true, code:0, data:{ questions, sourceUrl, title } }
 *   grade 模式：{ ok:true, code:0, data:{ results:[{recognized, sure, note}], confidence, note }, meta:{...} }
 *   { ok:true, code:0, data:{ stem, answer, options, type, kp, grade,
 *     analysis:{ errorCause, solution, steps, knowledge, tips },
 *     confidence, source:'AI识题' }, meta:{ model, usage } }
 *   失败：{ ok:false, code:<错误码>, msg:'老师能看懂的中文提示' }
 *
 * 环境变量（可选，控制台 → 云函数 → 函数配置 → 环境变量）：
 *   AI_MODEL          视觉模型名，默认 hy4（2026-12-30 旧视觉模型下线后的官方迁移目标）
 *   AI_FALLBACK_MODEL 备用视觉模型，默认 deepseek-v4-pro（官方已验证支持 image_url Data URL）
 *   AI_TEXT_MODEL     纯文字模型，默认 hy4-flash（更省钱）
 *   TCB_ENV           云环境 ID，云函数内自动注入，一般无需手填
 * ============================================================================
 */
'use strict';

const tcb = require('@cloudbase/node-sdk');
const http = require('http');
const https = require('https');
const { URL } = require('url');

const ENV_ID = process.env.TCB_ENV || 'math-ai-1gabcde123-d1cgz20891cc0';
const MODEL_VISION = process.env.AI_MODEL || 'hy4';
const MODEL_FALLBACK = process.env.AI_FALLBACK_MODEL || 'deepseek-v4-pro';
const MODEL_TEXT = process.env.AI_TEXT_MODEL || 'hy4-flash';

const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024; // base64 解码后 ≤1.5MB
const MAX_STEM_LEN = 2000;
const TYPES = ['选择', '填空', '判断', '竖式', '口算', '应用题'];
const KP_LIST = [
  '20以内加减法', '认识钟表', '认识人民币', '表内乘法', '表内除法', '长度单位',
  '两三位数乘一位数', '长方形正方形面积', '分数初步认识', '大数的认识', '运算律',
  '小数加减法', '小数乘除法', '多边形面积', '因数与倍数', '分数乘除',
  '圆的周长面积', '百分数', '综合应用'
];

let _app = null;
function getApp() {
  if (!_app) _app = tcb.init({ env: ENV_ID, timeout: 60000 });
  return _app;
}

/* ============================================================================
 * 免费联网取题（action:'fetchUrl'）—— 纯网页抓取 + 正则解析
 * 不调用任何大模型，不消耗 Token 点，仅使用套餐内云函数调用配额
 * ============================================================================ */
const MAX_PAGE_BYTES = 1.5 * 1024 * 1024;
const FETCH_TIMEOUT = 12000;

function isPrivateHost(host) {
  const h = String(host || '').toLowerCase();
  if (h === 'localhost' || h === '::1' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^(127|0|10)\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  const m = h.match(/^172\.(\d+)\./);
  return !!(m && +m[1] >= 16 && +m[1] <= 31);
}

function fetchText(url, redirects) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('网址格式不正确')); }
    if (!/^https?:$/.test(u.protocol)) return reject(new Error('仅支持 http/https 网页'));
    if (isPrivateHost(u.hostname)) return reject(new Error('不允许抓取本机或内网地址'));
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.get(u, {
      timeout: FETCH_TIMEOUT,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MathAI-Tutor/1.0; +teacher-question-import)',
        'Accept': 'text/html,text/plain;q=0.9,*/*;q=0.5'
      }
    }, res => {
      const code = res.statusCode || 0;
      if (code >= 300 && code < 400 && res.headers.location) {
        res.resume();
        if ((redirects || 0) >= 3) return reject(new Error('网页重定向次数过多'));
        let next;
        try { next = new URL(res.headers.location, u).toString(); } catch (e) { return reject(new Error('重定向地址无效')); }
        return resolve(fetchText(next, (redirects || 0) + 1));
      }
      if (code < 200 || code >= 300) {
        res.resume();
        return reject(new Error('网页返回 HTTP ' + code));
      }
      const ct = String(res.headers['content-type'] || '').toLowerCase();
      if (ct && !/html|text|json|xml/.test(ct)) {
        res.resume();
        return reject(new Error('该链接不是网页或文本，无法解析题目'));
      }
      const chunks = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_PAGE_BYTES) {
          res.destroy();
          return reject(new Error('网页内容过大（上限 1.5MB）'));
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const enc = (ct.match(/charset\s*=\s*([\w-]+)/) || [])[1] || '';
        let text;
        try {
          text = /gbk|gb2312|gb18030/i.test(enc) ? new TextDecoder('gbk').decode(buf) : buf.toString('utf8');
        } catch (e) { text = buf.toString('utf8'); }
        const titleMatch = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        resolve({ body: text, title: titleMatch ? titleMatch[1].replace(/<[^>]+>/g, '').trim() : '' });
      });
      res.on('error', reject);
    });
    req.on('timeout', () => { req.destroy(new Error('抓取网页超时')); });
    req.on('error', reject);
  });
}

function htmlToText(html) {
  let s = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|hr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n');
  return s.split('\n').map(l => l.trim()).filter(Boolean).join('\n');
}

function detectTypeAndKP(stem, options, answer) {
  let type = '填空';
  if (options && options.length >= 2) type = '选择';
  else if (/判断|对吗|是否正确|对的打|错的打|打√|打×|[（(]\s*[√×]\s*[）)]/.test(stem)) type = '判断';
  else if (/^[\d\s+\-×÷=().]+$/.test(stem)) type = /^[\d\s+\-×÷=().]{0,12}$/.test(stem) ? '口算' : '竖式';
  else if (/多少|一共|还剩|平均每|面积是|周长是|几倍|时间|千米|米|厘米|元|千克/.test(stem)) type = '应用题';
  else if (/[□_]{2,}|填一填|括号里/.test(stem)) type = '填空';
  const kpRules = [
    ['分数初步认识', /分数|几分之几|分子|分母|平均分成\s*\d+\s*份.*(?:其|它|这个)/],
    ['圆的周长面积', /圆|半径|直径|周长|π/],
    ['百分数', /%|百分之|百分数|折扣/],
    ['多边形面积', /平行四边形|三角形面积|梯形/],
    ['长方形正方形面积', /长方形|正方形|面积|平方厘米|平方米/],
    ['长度单位', /厘米|米|分米|毫米|千米|长度/],
    ['认识人民币', /元|角|分|人民币|多少钱/],
    ['认识钟表', /时|分|钟面|经过时间/],
    ['小数乘除法', /小数.*[×÷]|乘小数|除以小数/],
    ['小数加减法', /小数|元角/],
    ['因数与倍数', /因数|倍数|质数|合数|公倍数/],
    ['运算律', /简便计算|运算律|乘法分配|结合律/],
    ['大数的认识', /万|亿|读数|写数|近似数/],
    ['表内除法', /÷|除以|平均分给|每份/],
    ['表内乘法', /×|乘以|口诀/],
    ['两三位数乘一位数', /[2-9]\d{1,2}\s*[×x]\s*\d/],
    ['分数乘除', /分数.*[×÷]/]
  ];
  let kp = '综合应用';
  for (let i = 0; i < kpRules.length; i++) {
    if (kpRules[i][1].test(stem)) { kp = kpRules[i][0]; break; }
  }
  return { type: type, kp: kp };
}

function parseQuestionsFromText(text, grade) {
  const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
  const numRe = /^(?:第\s*(\d{1,3})\s*题[.、．)）:：]?\s*|(\d{1,3})\s*[.、．)）:：]\s*)(.*)$/;
  const blocks = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(numRe);
    if (m) {
      const no = parseInt(m[1] || m[2], 10);
      if (no >= 1 && no <= 200) {
        if (cur) blocks.push(cur);
        cur = { no: no, lines: m[3] ? [m[3]] : [] };
        continue;
      }
    }
    if (cur) cur.lines.push(line);
  }
  if (cur) blocks.push(cur);
  const out = [];
  for (let i = 0; i < blocks.length && out.length < 30; i++) {
    const b = blocks[i];
    const joined = b.lines.join(' ');
    const stemLines = [], optLines = [];
    let answer = '';
    for (let j = 0; j < b.lines.length; j++) {
      const l = b.lines[j];
      const am = l.match(/(?:参考)?答案\s*[:：]\s*(.+)$/i);
      if (am) { answer = am[1].trim(); continue; }
      const optMatches = Array.from(l.matchAll(/(?:^|\s)([A-D])\s*[.、．)）]\s*/g));
      if (optMatches.length) {
        for (let k = 0; k < optMatches.length; k++) {
          const start = optMatches[k].index + optMatches[k][0].length;
          const end = (k + 1 < optMatches.length) ? optMatches[k + 1].index : l.length;
          const val = l.slice(start, end).trim();
          if (val) optLines.push(val);
        }
        continue;
      }
      if (!stemLines.length && /^(选项|选择题|填空|判断|计算|解答)[:：]/.test(l)) continue;
      stemLines.push(l);
    }
    const stem = stemLines.join(' ').replace(/\s+/g, ' ').trim();
    if (stem.length < 5 || stem.length > 600) continue;
    if (!/[?？=＝\d一-龥]/.test(stem)) continue;
    if (/^(首页|目录|版权所有|登录|注册|更多|上一篇|下一篇)/.test(stem)) continue;
    let options = null;
    if (optLines.length >= 2) {
      options = optLines.map(o => o.replace(/^[A-Da-d]\s*[.、．)）]\s*/, '').trim()).filter(Boolean);
    }
    const d = detectTypeAndKP(stem, options, answer);
    out.push({
      stem: stem, answer: answer, options: options,
      type: d.type, kp: d.kp, grade: grade, source: '联网取题'
    });
  }
  return out;
}

async function handleFetchUrl(event) {
  const url = String(event.url || '').trim();
  if (!/^https?:\/\//i.test(url) || url.length > 500) {
    return { ok: false, code: 400, msg: '请输入以 http:// 或 https:// 开头的公开网页地址' };
  }
  try {
    const u = new URL(url);
    if (isPrivateHost(u.hostname)) {
      return { ok: false, code: 400, msg: '不允许抓取本机或内网地址，请使用公开习题网页链接' };
    }
  } catch (e) {
    return { ok: false, code: 400, msg: '网址格式不正确' };
  }
  let fetched;
  try {
    fetched = await fetchText(url, 0);
  } catch (e) {
    return { ok: false, code: 502, msg: '抓取网页失败：' + (e.message || '网站不可访问') + '。可打开链接复制题目，用「批量粘贴」导入' };
  }
  const text = htmlToText(fetched.body);
  const grade = Math.min(6, Math.max(1, parseInt(event.grade, 10) || 3));
  const questions = parseQuestionsFromText(text, grade);
  if (!questions.length) {
    return { ok: false, code: 422, msg: '该网页未解析到题目（可能是动态加载或需要登录）。请打开链接复制题目文本，用「批量粘贴」导入' };
  }
  return { ok: true, code: 0, data: { questions: questions, sourceUrl: url, title: fetched.title } };
}

/* ---------- 基础校验 ---------- */
function checkImage(dataUrl) {
  if (typeof dataUrl !== 'string') return '图片格式不正确';
  const m = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return '仅支持 JPG / PNG / WebP 图片，请重新拍照或选图';
  const bytes = Math.floor(m[2].replace(/\s/g, '').length * 3 / 4);
  if (bytes > MAX_IMAGE_BYTES) return '图片过大（上限 1.5MB），请裁剪或压缩后再上传';
  if (bytes < 100) return '图片内容为空或已损坏，请重新拍摄';
  return null;
}

/* 轻量教师身份校验：读 sync 集合的 users 文档，确认 teacherId 为教师账号。
 * 说明：本项目采用匿名登录共享集合，无法做强鉴权；此处仅挡住随机调用，
 *       真正的防护是「不开 HTTP 触发 + 仅允许 CloudBase SDK 调用 + 输入限制」。 */
async function checkTeacher(teacherId) {
  if (!teacherId) return '缺少教师身份，请重新登录后再试';
  try {
    const res = await getApp().database().collection('sync').doc('users').get();
    const doc = res && (res.data || res);
    const users = doc && Array.isArray(doc.data) ? doc.data : [];
    const ok = users.some(u => u && u.id === teacherId && u.role === 'teacher');
    return ok ? null : '当前账号不是教师身份，不能使用教师题库功能';
  } catch (e) {
    // 云端用户文档暂不可读时不阻断教师使用（例如首次部署尚未同步），记录日志即可
    console.warn('[solveQuestion] 教师校验读取失败，降级放行：', e && e.message);
    return null;
  }
}

/* ---------- 提示词：强约束纯 JSON，禁止臆造 ---------- */
function buildSystemPrompt(grade, needSolve) {
  return [
    '你是小学数学教研助手，服务苏教版小学 1~6 年级教师，当前年级：' + grade + '年级。',
    '任务：准确识别图片/文字中的【一道】数学题目，按题型给出标准答案与纯文字讲解。',
    '严格要求：',
    '1. 只处理一道题。若图片含多道题，只取最上方最完整的一道，并在 note 中说明；若不是小学数学题，返回 {"valid":false,"reason":"不是小学数学题目"}。',
    '2. 看不清、题干残缺或无法确认答案时，务必如实标注 confidence:"low" 并在 note 说明不确定之处，禁止凭空编造数字或答案。',
    '3. 所有计算必须自己复核一遍；应用题要写清单位。',
    '4. type 只能是：选择 / 填空 / 判断 / 竖式 / 口算 / 应用题。',
    '5. kp 从以下知识点中选最贴切的一个：' + KP_LIST.join('、') + '。',
    '6. 选择题 options 为 2~4 个选项文本数组（不含 A./B. 前缀），answer 填选项字母如 "B"；判断题 answer 填 "对" 或 "错"；其余填最终答案。',
    '7. ' + (needSolve
      ? '给出分步解题与文字解析，steps 为 3~6 条简短步骤，语言适合小学生阅读，纯文字、不含 Markdown、不含语音标记。'
      : '无需讲解，analysis 各字段返回空字符串或空数组。'),
    '8. 只输出一个合法 JSON 对象，不要任何解释文字，不要用 ```json 代码块包裹。',
    'JSON 结构：',
    JSON.stringify({
      valid: true,
      stem: '完整题干，保留括号/横线与单位',
      answer: '标准答案',
      options: ['选项内容，仅选择题需要'],
      type: '题型',
      kp: '知识点',
      confidence: 'high|medium|low',
      note: '识别不确定或需教师重点核对的说明，没有则空字符串',
      analysis: {
        errorCause: '常见错误原因分析（如进位漏加、漏写单位、混淆周长面积）',
        solution: '正确解题思路概述（2~3句）',
        steps: ['第一步…', '第二步…'],
        knowledge: ['关联知识点1', '关联知识点2'],
        tips: '防错提示（1句）'
      }
    })
  ].join('\n');
}

function buildUserContent(event, needSolve) {
  const parts = [];
  if (event.image) {
    parts.push({ type: 'image_url', image_url: { url: event.image } });
  }
  const text = [
    needSolve ? '请识别这道题并给出标准答案与分步文字解析。' : '请只识别这道题并给出题干、题型与标准答案。',
    event.stem ? '教师补充的题干或要求：' + String(event.stem).slice(0, 500) : '',
    '再次提醒：只输出纯 JSON 对象。'
  ].filter(Boolean).join('\n');
  parts.push({ type: 'text', text: text });
  return parts;
}

/* ---------- JSON 容错解析：剥离代码块 / 提取首个平衡对象 ---------- */
function parseModelJSON(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try { return JSON.parse(s); } catch (e) {}
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  s = s.slice(start, end + 1);
  try { return JSON.parse(s); } catch (e) {}
  // 逐字符扫描平衡括号，处理模型在 JSON 后追加说明的情况
  let depth = 0, inStr = false, esc = false, last = -1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { last = i; break; } }
  }
  if (last < 0) return null;
  try { return JSON.parse(s.slice(0, last + 1)); } catch (e) { return null; }
}

/* ---------- 输出归一化：严格对齐前端 import.js / analysis.js 字段 ---------- */
function normalizeResult(obj, event, model) {
  const needSolve = (event.action || 'solve') !== 'recognize';
  const stem = String(obj.stem || '').trim();
  let type = String(obj.type || '').trim();
  if (TYPES.indexOf(type) < 0) type = '应用题';
  let kp = String(obj.kp || '').trim();
  if (KP_LIST.indexOf(kp) < 0) kp = '综合应用';
  let answer = String(obj.answer == null ? '' : obj.answer).trim();
  let options = Array.isArray(obj.options)
    ? obj.options.map(x => String(x || '').trim()).filter(Boolean).slice(0, 4)
    : null;
  if (options && options.length < 2) options = null;

  // 选择题把 "B" 或 "B.92" 统一成字母
  if (type === '选择' && options && options.length >= 2) {
    const m = answer.match(/^([A-D])/i);
    if (m) answer = m[1].toUpperCase();
  }
  // 判断题统一成「对/错」
  if (type === '判断') {
    if (/^(正确|对|√|是|true|t)$/i.test(answer)) answer = '对';
    else if (/^(错误|错|×|否|false|f)$/i.test(answer)) answer = '错';
  }

  const a = obj.analysis && typeof obj.analysis === 'object' ? obj.analysis : {};
  const analysis = needSolve ? {
    errorCause: String(a.errorCause || '').trim(),
    solution: String(a.solution || '').trim(),
    steps: Array.isArray(a.steps) ? a.steps.map(x => String(x || '').trim()).filter(Boolean).slice(0, 8) : [],
    knowledge: Array.isArray(a.knowledge) ? a.knowledge.map(x => String(x || '').trim()).filter(Boolean).slice(0, 5) : [kp],
    tips: String(a.tips || '').trim()
  } : { errorCause: '', solution: '', steps: [], knowledge: [kp], tips: '' };

  const confidence = ['high', 'medium', 'low'].indexOf(obj.confidence) >= 0 ? obj.confidence : 'medium';
  return {
    stem: stem,
    answer: answer,
    options: options,
    type: type,
    kp: kp,
    grade: +event.grade || 3,
    analysis: analysis,
    confidence: confidence,
    note: String(obj.note || '').trim(),
    source: 'AI识题',
    model: model
  };
}

/* ---------- 调用 AI 网关（免密钥，密钥由 CloudBase 托管） ---------- */
async function callModel(model, messages) {
  const ai = getApp().ai();
  const chat = ai.createModel('cloudbase');
  const res = await chat.generateText({
    model: model,
    temperature: 0.1,
    messages: messages
  });
  const text = res && (res.text || (res.messages && res.messages.length &&
    res.messages[res.messages.length - 1].content)) || '';
  return { text: String(text), usage: res && res.usage };
}

/* 模型不可用/并发超限时自动降级重试 */
async function callWithFallback(messages, candidates) {
  let lastErr = null;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      const res = await callModel(model, messages);
      if (res.text) return { res: res, model: model };
      lastErr = new Error('模型返回内容为空');
    } catch (e) {
      lastErr = e;
      console.warn('[solveQuestion] 模型 ' + model + ' 调用失败：', e && e.message);
      if (i + 1 < candidates.length) {
        await new Promise(r => setTimeout(r, 400 * (i + 1)));
      }
    }
  }
  throw lastErr || new Error('模型调用失败');
}

function friendlyModelErr(e) {
  const raw = String((e && (e.message || e.errMsg)) || e || '');
  if (/model.*not.*found|not.*support|unsupported|未开通|不存在/i.test(raw))
    return 'AI 模型未开通：请在 CloudBase 控制台 → AI+ → 模型管理，确认 hy4 / deepseek-v4-pro 已启用后重试';
  if (/timeout|超时|ETIMEDOUT/i.test(raw))
    return '识别超时：图片可能太复杂，请裁剪到只含一道题后重试';
  if (/limit|quota|额度|并发|429/i.test(raw))
    return 'AI 服务暂时繁忙或额度不足，请稍后再试';
  if (/auth|permission|secret|token/i.test(raw))
    return '云端 AI 网关鉴权失败：请确认环境已开通「AI+」能力';
  return 'AI 识别失败：' + raw.slice(0, 140) + '（可在云函数日志查看完整信息）';
}

/* ---------- grade 模式：识别学生手写作答图片（逐题抄录，不推算标准答案） ---------- */
function buildGradePrompt(questions) {
  const list = questions.map((q, i) =>
    (i + 1) + '. [' + (q.type || '填空题') + '] ' + String(q.stem || '').slice(0, 300)
  ).join('\n');
  return [
    '你是小学数学作业批改助手，负责从学生手写作答照片中逐题抄录学生实际写下的答案。',
    '重要：只根据图片中学生真实书写的内容识别，绝对不要根据题干推算或填写标准答案；看不清或留空时 recognized 填空字符串，并把 sure 设为 false。',
    '只输出一个合法 JSON 对象，不要解释文字，不要用 ```json 代码块包裹：',
    '{"valid":true,"results":[{"index":1,"recognized":"学生实际写的答案","sure":true}],"note":"整体识别说明"}',
    '题目清单（与图片题序一致）：',
    list
  ].join('\n');
}

function normalizeGrade(obj, questions) {
  const raw = Array.isArray(obj.results) ? obj.results : [];
  const byIdx = {};
  raw.forEach(r => { const i = parseInt(r && r.index, 10); if (i >= 1 && i <= questions.length) byIdx[i] = r; });
  const results = questions.map((q, i) => {
    const r = byIdx[i + 1] || {};
    const recognized = String(r.recognized == null ? '' : r.recognized).trim();
    return {
      qid: q.qid || null,
      recognized: recognized,
      sure: r.sure !== false && !!recognized,
      note: String(r.note || '').trim()
    };
  });
  return {
    results: results,
    confidence: ['high', 'medium', 'low'].indexOf(obj.confidence) >= 0 ? obj.confidence : 'medium',
    note: String(obj.note || '').trim()
  };
}

async function handleGrade(event) {
  const questions = Array.isArray(event.questions) ? event.questions.slice(0, 20) : [];
  if (!questions.length) return { ok: false, code: 400, msg: '缺少作业题目清单，无法逐题识别' };
  if (!event.image) return { ok: false, code: 400, msg: '请上传学生作答图片' };
  const messages = [
    { role: 'system', content: buildGradePrompt(questions) },
    { role: 'user', content: [
      { type: 'image_url', image_url: { url: event.image } },
      { type: 'text', text: '请按题号逐题抄录图片中学生的手写作答，只输出 JSON。' }
    ] }
  ];
  const candidates = [MODEL_VISION, MODEL_FALLBACK].filter((v, i, a) => a.indexOf(v) === i);
  const called = await callWithFallback(messages, candidates);
  const parsed = parseModelJSON(called.res.text);
  if (!parsed) return { ok: false, code: 502, msg: 'AI 返回格式异常，请重试一次；若连续出现请查看云函数日志' };
  if (parsed.valid === false) return { ok: false, code: 422, msg: parsed.reason || '图片中未识别到学生作答，请重新拍摄' };
  if (!Array.isArray(parsed.results) || !parsed.results.length)
    return { ok: false, code: 422, msg: '未能逐题识别作答，请裁剪图片使其只含该份作业' };
  return { ok: true, code: 0, data: normalizeGrade(parsed, questions), meta: { model: called.model, usage: called.res.usage || null } };
}

/* ---------- 云函数入口 ---------- */
exports.main = async (event, context) => {
  try {
    // 仅允许通过 CloudBase SDK 调用，拒绝公网 HTTP 裸调
    if (context && context.SOURCE === 'http') {
      return { ok: false, code: 403, msg: '该接口不允许直接 HTTP 调用' };
    }
    event = event || {};

    const teacherErr = await checkTeacher(event.teacherId);
    if (teacherErr) return { ok: false, code: 403, msg: teacherErr };

    // 免费联网取题：不调用任何大模型、不消耗 Token 点
    if (event.action === 'fetchUrl') return await handleFetchUrl(event);

    const hasImage = !!event.image;
    const stem = String(event.stem || '').trim();
    if (!hasImage && !stem) {
      return { ok: false, code: 400, msg: '请上传题目图片或输入题干文字' };
    }
    if (hasImage) {
      const imgErr = checkImage(event.image);
      if (imgErr) return { ok: false, code: 400, msg: imgErr };
    }
    if (stem.length > MAX_STEM_LEN) {
      return { ok: false, code: 400, msg: '题干文字过长（上限 ' + MAX_STEM_LEN + ' 字）' };
    }
    if (event.action === 'grade') return await handleGrade(event);

    const grade = Math.min(6, Math.max(1, parseInt(event.grade, 10) || 3));
    const needSolve = (event.action || 'solve') !== 'recognize';

    const messages = [
      { role: 'system', content: buildSystemPrompt(grade, needSolve) },
      { role: 'user', content: buildUserContent(event, needSolve) }
    ];
    const candidates = hasImage
      ? [MODEL_VISION, MODEL_FALLBACK].filter((v, i, a) => a.indexOf(v) === i)
      : [MODEL_TEXT, MODEL_VISION].filter((v, i, a) => a.indexOf(v) === i);

    const called = await callWithFallback(messages, candidates);
    const parsed = parseModelJSON(called.res.text);
    if (!parsed) {
      return { ok: false, code: 502, msg: 'AI 返回格式异常，请重试一次；若连续出现请查看云函数日志' };
    }
    if (parsed.valid === false) {
      return { ok: false, code: 422, msg: parsed.reason || '图片中未识别到小学数学题目，请裁剪后重试' };
    }
    const data = normalizeResult(parsed, Object.assign({}, event, { grade: grade }), called.model);
    if (!data.stem) {
      return { ok: false, code: 422, msg: '未能识别完整题干，请拍摄更清晰、只含一道题的图片' };
    }
    return { ok: true, code: 0, data: data, meta: { model: called.model, usage: called.res.usage || null } };
  } catch (e) {
    console.error('[solveQuestion] 未捕获异常：', e);
    return { ok: false, code: 500, msg: friendlyModelErr(e) };
  }
};
