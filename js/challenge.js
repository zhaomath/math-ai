/* =========================================================
 * challenge.js —— 知识闯关引擎（v2.28）
 *
 * 职责：
 *  1) 苏教版六年级上册单元 / 难度体系（简单 · 困难 · 挑战）
 *  2) 关卡组题：优先用教师从「教师知识库」挑的题，不足则按知识点自动生成
 *  3) 可见性：按教师推送范围（指定学生 / 指定班级 / 全部）过滤
 *  4) 结算：星级、积分（答对 +2 / 通关奖励）、闯关记录
 *  5) 全部逻辑在前端完成，配置与记录随 CloudBase 同步（三端一致）
 * ========================================================= */
(function (global) {
  'use strict';

  /* ---------- 难度体系 ---------- */
  var DIFFS = {
    easy:      { key:'easy',      label:'简单', icon:'🌱', color:'#34a853', desc:'基础过关' },
    hard:      { key:'hard',      label:'困难', icon:'🔥', color:'#f29900', desc:'动脑思考' },
    challenge: { key:'challenge', label:'挑战', icon:'👑', color:'#eb5757', desc:'高手试炼' }
  };
  var DIFF_ORDER = ['easy', 'hard', 'challenge'];
  function isDeleted(r){ return !!(r && r.deleted); }

  /* ---------- 单元 / 知识点 ---------- */
  function allUnits(db) {
    var builtin = (global.DB && DB.UNITS_6U) || [];
    var custom = (db && db.units) || [];
    return builtin.concat(custom);
  }
  function unitById(db, id) {
    var list = allUnits(db);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function kpsOf(unitId) {
    var all = (global.DB && DB.KP6U) || [];
    return all.filter(function (k) { return k.unit === unitId; });
  }
  function diffLevel(key) { return key === 'challenge' ? 3 : (key === 'hard' ? 2 : 1); }

  /* ---------- 学生所在班级 ---------- */
  function studentClass(db, student) {
    if (!student) return null;
    var cs = db.classes || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (c.studentIds && c.studentIds.indexOf(student.id) >= 0) return c;
    }
    if (student.classId) {
      for (var j = 0; j < cs.length; j++) if (cs[j].id === student.classId) return cs[j];
    }
    return null;
  }

  /* ---------- 关卡可见性 ---------- */
  function visibleChallenges(db, student) {
    var cls = studentClass(db, student);
    return (db.challenges || []).filter(function (ch) {
      if (!ch || ch.status !== 'published') return false;
      if (global.DB && DB.isDeleted && DB.isDeleted(ch)) return false;
      if (ch.studentIds && ch.studentIds.length) return ch.studentIds.indexOf(student.id) >= 0;
      if (ch.classIds && ch.classIds.length) return !!(cls && ch.classIds.indexOf(cls.id) >= 0);
      return true; // 推送范围为空 = 面向全部学生
    }).sort(function (a, b) {
      var ua = unitById(db, a.unitId), ub = unitById(db, b.unitId);
      var ia = ua ? ua.id : 'z9', ib = ub ? ub.id : 'z9';
      if (ia !== ib) return ia < ib ? -1 : 1;
      var da = DIFF_ORDER.indexOf(a.difficulty), dbv = DIFF_ORDER.indexOf(b.difficulty);
      if (da !== dbv) return da - dbv;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  /* ---------- 组题 ---------- */
  /* 找出第一道未作答（correct 仍为 null）的题；全部作答返回 -1 */
  function firstUnanswered(answers){
    var list = Array.isArray(answers) ? answers : [];
    for (var i = 0; i < list.length; i++) {
      if (!list[i] || list[i].correct === null || list[i].correct === undefined) return i;
    }
    return -1;
  }

  /* ---------- 答案宽松等价判定 ---------- */
  /* 学生写 "1.5"、标准答案是 "3/2"（或 "50%"、"1又1/2"、"1,500"）时也应判对，
   * 避免"明明做对了却显示 0 对"。 */
  function toNum(s){
    s = String(s == null ? '' : s).trim().replace(/\s+/g, '');
    if (!s) return NaN;
    if (/^-?\d+(\.\d+)?%$/.test(s)) return parseFloat(s) / 100;
    var m = s.match(/^(-?\d+)又(\d+)\/(\d+)$/);
    if (m) return parseFloat(m[1]) + parseFloat(m[2]) / parseFloat(m[3]);
    m = s.match(/^(-?\d+)\/(\d+)$/);
    if (m) return parseFloat(m[1]) / parseFloat(m[2]);
    m = s.match(/^(-?[\d,]+(?:\.\d+)?)$/);
    if (m) return parseFloat(m[1].replace(/,/g, ''));
    return NaN;
  }
  function equiv(a, b){
    var sa = String(a == null ? '' : a).replace(/\s+/g, '');
    var sb = String(b == null ? '' : b).replace(/\s+/g, '');
    if (sa === sb) return true;
    var x = toNum(sa), y = toNum(sb);
    if (!isNaN(x) && !isNaN(y)) return Math.abs(x - y) <= Math.max(1e-9, Math.abs(x) * 1e-4);
    return false;
  }

  /* 题干归一化，用于判重（忽略空格与常见标点差异） */
  function qKey(stem){
    return String(stem||'').replace(/\s+/g,'').replace(/[，。、；：,.;:]/g,'');
  }

  function buildQuestions(ch, db) {
    var out = [];
    var want = ch.qCount || 8;
    var seen = {};
    function add(q){ var k=qKey(q.stem); if(!k||seen[k]) return false; seen[k]=1; out.push(q); return true; }

    // 1) 已固定的关卡题目快照：同一关卡每次进入题目一致，便于反复挑战与复习
    if (ch.questions && ch.questions.length) {
      for (var s0 = 0; s0 < ch.questions.length && out.length < want; s0++) {
        var snap = ch.questions[s0];
        if (!snap) continue;
        add({
          id: snap.id, stem: snap.stem, answer: String(snap.answer == null ? '' : snap.answer),
          options: snap.options || null, type: snap.type || '填空', kp: snap.kp || '',
          unit: snap.unit || ch.unitId, source: snap.source || '自动生成'
        });
      }
      if (out.length) return out;
    }

    // 2) 教师从题库指定的题目（同样去重）
    var ids = ch.questionIds || [];
    for (var i = 0; i < ids.length && out.length < want; i++) {
      var q = DB.byId(db.questionBank, ids[i]);
      if (!q) continue;
      add({
        id: q.id, stem: q.stem, answer: String(q.answer == null ? '' : q.answer),
        options: q.options || null, type: q.type || '填空', kp: q.kp || '',
        unit: q.unit || ch.unitId, source: '教师题库'
      });
    }

    // 3) 题库不足时按本单元知识点自动生成：
    //    轮询知识点保证覆盖面，题干去重避免重复题（部分知识点模板固定，更需去重）
    if (out.length < want) {
      var pool = kpsOf(ch.unitId);
      var d = diffLevel(ch.difficulty);
      if (pool.length) {
        var guard = 0, maxGuard = want * 24;
        // 第一轮：严格用本关卡难度；不足时第二轮才换同知识点的其它难度补量
        while (out.length < want && guard < maxGuard) {
          var kp = pool[guard % pool.length];
          guard++;
          if (!kp) break;
          var m = kp.make(d);
          if (!m || !m.q) continue;
          add({
            id: 'cq_' + ch.id + '_' + out.length + '_' + Date.now().toString(36),
            stem: m.q, answer: String(m.a), options: m.options || null,
            type: kp.type, kp: kp.name, unit: kp.unit, source: '自动生成'
          });
        }
        var g2 = 0;
        while (out.length < want && g2 < maxGuard) {
          var kp2 = pool[g2 % pool.length];
          g2++;
          if (!kp2) break;
          for (var t = 0; t < 3; t++) {
            var dd = ((d - 1 + t) % 3) + 1;      // 同知识点的其它难度
            if (dd === d) continue;
            var m2 = kp2.make(dd);
            if (!m2 || !m2.q) continue;
            if (add({
              id: 'cq_' + ch.id + '_' + out.length + '_' + Date.now().toString(36),
              stem: m2.q, answer: String(m2.a), options: m2.options || null,
              type: kp2.type, kp: kp2.name, unit: kp2.unit, source: '自动生成'
            })) break;
          }
        }
      }
    }
    return out;
  }

  /* 把本次生成的题目固化为关卡快照（教师改题后需重新生成） */
  function freezeQuestions(ch, questions){
    if (!ch) return;
    ch.questions = (questions||[]).map(function(q){
      return { id:q.id, stem:q.stem, answer:q.answer, options:q.options||null,
               type:q.type, kp:q.kp, unit:q.unit, source:q.source };
    });
    ch.questionsAt = Date.now();
  }

  /* ---------- 闯关记录 ---------- */
  function myRecord(db, sid, chId) {
    var rs = db.challengeRecords || [];
    for (var i = 0; i < rs.length; i++) {
      if (rs[i].studentId === sid && rs[i].challengeId === chId) return rs[i];
    }
    return null;
  }
  function mySummary(db, sid) {
    var rs = (db.challengeRecords || []).filter(function (r) { return r.studentId === sid; });
    var stars = 0, cleared = 0, best = {};
    rs.forEach(function (r) {
      stars += (r.bestStars || 0);
      if ((r.bestStars || 0) > 0) cleared++;
      if (!best[r.challengeId] || (r.bestStars || 0) > (best[r.challengeId].bestStars || 0)) best[r.challengeId] = r;
    });
    return { attempts: rs.length, stars: stars, cleared: cleared, best: best, records: rs };
  }

  /* ---------- 结算（星级 + 积分 + 记录） ---------- */
  function settle(db, ch, results) {
    var total = results.length || 0;
    var right = 0;
    results.forEach(function (r) { if (r && r.correct) right++; });
    var rate = total ? right / total : 0;
    var stars = rate >= 0.9 ? 3 : (rate >= 0.6 ? 2 : (rate >= 0.3 ? 1 : 0));
    var perRight = 2;                              // 答对一题 +2 分（与小测一致）
    var clearBonus = stars === 3 ? 15 : (stars === 2 ? 10 : (stars === 1 ? 5 : 0));
    var gain = right * perRight + clearBonus;

    // 写入 / 更新记录
    var rec = myRecord(db, App.user.id, ch.id);
    if (!rec) {
      rec = { id: DB.uid('cr'), studentId: App.user.id, challengeId: ch.id,
              bestStars: 0, bestScore: 0, attempts: 0, right: 0, total: 0, lastAt: 0 };
      db.challengeRecords.push(rec);
    }
    rec.attempts = (rec.attempts || 0) + 1;
    rec.right = right; rec.total = total;
    rec.lastAt = Date.now();
    rec.bestStars = Math.max(rec.bestStars || 0, stars);
    rec.bestScore = Math.max(rec.bestScore || 0, Math.round(rate * 100));
    rec.updatedAt = Date.now();

    if (gain > 0) DB.addPoints(db, App.user.id, gain);
    return { total: total, right: right, rate: rate, stars: stars, gain: gain,
             bonus: clearBonus, perRight: perRight, record: rec };
  }

  /* ---------- 教师端：按班级取学生 / 取本人班级 ---------- */
  /* 取某班学生：班级 studentIds 与学生记录 classId 双通道合并，
   * 避免个别学生 classId 未同步导致漏显示或错显示。 */
  function studentsOfClass(db, classId) {
    if (!db || !classId) return [];
    var cls = null, i;
    for (i = 0; i < (db.classes || []).length; i++) {
      if (db.classes[i] && db.classes[i].id === classId && !isDeleted(db.classes[i])) { cls = db.classes[i]; break; }
    }
    if (!cls) return [];
    var seen = {}, out = [];
    (cls.studentIds || []).forEach(function (id) {
      if (!seen[id]) {
        seen[id] = 1;
        for (var j = 0; j < (db.students || []).length; j++) {
          if (db.students[j] && db.students[j].id === id) { out.push(db.students[j]); break; }
        }
      }
    });
    (db.students || []).forEach(function (st) {
      if (st && st.classId === classId && !seen[st.id]) { seen[st.id] = 1; out.push(st); }
    });
    return out;
  }

  /* 当前教师名下的班级（无归属标记的历史班级也一并显示） */
  function classesOfTeacher(db, teacherId) {
    if (!db) return [];
    return (db.classes || []).filter(function (c) {
      return c && !isDeleted(c) && (!c.teacherId || c.teacherId === teacherId);
    });
  }

  /* ---------- 教师端：新建关卡默认值 ---------- */
  function blankChallenge(unitId, unitName) {
    return {
      id: DB.uid('ch'), unitId: unitId, unitName: unitName || '',
      title: '', difficulty: 'easy', qCount: 8, timeLimit: 0, points: 0,
      questionIds: [], kps: [], classIds: [], studentIds: [],
      status: 'draft', createdAt: Date.now(), updatedAt: Date.now()
    };
  }

  /* ---------- 教师端：关卡统计 ---------- */
  function challengeStats(db, ch) {
    var rs = (db.challengeRecords || []).filter(function (r) { return r.challengeId === ch.id; });
    var done = 0, full = 0;
    rs.forEach(function (r) { if ((r.attempts || 0) > 0) done++; if ((r.bestStars || 0) >= 3) full++; });
    return { attempts: rs.length, done: done, full3: full, records: rs };
  }

  /* ---------- 文案 ---------- */
  function praise(stars) {
    if (stars >= 3) return '太棒啦！全对通关，你是闯关王者！🏆';
    if (stars === 2) return '很厉害！再努努力就能拿三颗星啦！⭐';
    if (stars === 1) return '通过啦！复习一下错题，再来挑战吧！💪';
    return '别灰心，先看看解析再试一次，你可以的！🌱';
  }
  function starText(n) {
    var s = '';
    for (var i = 0; i < 3; i++) s += (i < n ? '⭐' : '☆');
    return s;
  }

  global.Challenge = {
    DIFFS: DIFFS, DIFF_ORDER: DIFF_ORDER,
    allUnits: allUnits, unitById: unitById, kpsOf: kpsOf,
    studentClass: studentClass, visibleChallenges: visibleChallenges,
    buildQuestions: buildQuestions, myRecord: myRecord, mySummary: mySummary,
    settle: settle, blankChallenge: blankChallenge, challengeStats: challengeStats,
    freezeQuestions: freezeQuestions, qKey: qKey, equiv: equiv, toNum: toNum, firstUnanswered: firstUnanswered,
    studentsOfClass: studentsOfClass, classesOfTeacher: classesOfTeacher,
    praise: praise, starText: starText, diffLevel: diffLevel
  };
})(window);
