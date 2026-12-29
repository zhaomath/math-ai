/* =========================================================
 * student.js —— 学生端（浅蓝主题）
 * 课堂实时答题 / 积分激励 / 错题本 / 学习报告
 * ========================================================= */
(function (global) {
  'use strict';
  var App=global.App=global.App||{};
  function myClass(){ var db=DB.get(); return db.classes.find(function(c){return c && !DB.isDeleted(c) && c.studentIds && c.studentIds.indexOf(App.user.id)>=0;}) || (App.user.classId?DB.byId(db.classes,App.user.classId):null); }
  function myHW(){ var c=myClass(); if(!c) return []; var db=DB.get(); return db.homework.filter(function(h){return h.classId===c.id;}); }
  function unreviewed(){ var db=DB.get(); return myHW().filter(function(h){ return !db.submissions.some(function(s){return s.hwId===h.id&&s.studentId===App.user.id;}); }); }

  function render(sub){
    sub=sub||'home';
    if(sub==='home') return home();
    if(sub==='practice') return practice();
    if(sub==='wrong') return wrong();
    if(sub==='challenge') return challengeHub();
    if(sub==='report') return report();
    return home();
  }

  function home(){
    var r=AI.studentReport(App.user.id);
    var u=unreviewed();
    var c=myClass();
    var clsInfo = c ? '<span class="muted">班级：'+UI.esc(c.name)+' <span style="font-size:11px">(ID:'+c.id.slice(-6)+')</span></span>' : '<span class="muted" style="color:#d9534f">未加入班级，请联系教师导入</span>';
    var html=card('👋 '+App.user.name+'，加油！ <span class="muted" style="font-size:12px">(ID:'+(App.user.id||'').slice(-6)+')</span>', clsInfo + grid4([
      stat(r.points,'我的积分'), stat(u.length,'待做作业'),
      stat(r.wrongCount,'错题数'), stat(r.avg==null?'—':r.avg.toFixed(0)+'%','平均正确率')
    ])) +
    card('🚀 学习中心', '<div class="row">'+btn('🏆 知识闯关','#/student/challenge')+btn('课堂/课后练习','#/student/practice')+btn('我的错题本','#/student/wrong')+btn('学习报告','#/student/report')+'</div>') +
    (function(){ var sum=global.Challenge?Challenge.mySummary(DB.get(),App.user.id):{cleared:0,stars:0};
      return card('🏆 我的闯关', '<div class="row"><span class="muted">已通关 <b>'+sum.cleared+'</b> 关 · 星星 <b>'+sum.stars+'</b> 颗</span><a class="btn btn-sm btn-primary" href="#/student/challenge">去闯关 →</a></div>'); })() +
    card('📝 待完成作业', u.length? u.map(function(h){ return '<div class="list-item"><div style="flex:1"><b>'+UI.esc(h.title)+'</b><div class="muted">'+h.questions.length+'题 · '+UI.fmtDate(h.publishedAt)+'</div></div><a class="btn btn-sm btn-primary" href="#/student/practice?hw='+h.id+'">去完成</a></div>'; }).join('') : '<p class="muted">太棒了，作业都完成啦！</p>');
    return set(html);
  }

  /* ---------- 练习 ---------- */
  function practice(){
    var q=parseQs();
    if(q.hw){ return doHW(q.hw); }
    if(q.quiz){ return quiz(); }
    // 列表：我的作业 + AI随堂小测
    var u=unreviewed();
    var hwCards=u.map(function(h){ return '<div class="list-item"><div style="flex:1"><b>'+UI.esc(h.title)+'</b><div class="muted">'+h.questions.length+'题</div></div><a class="btn btn-sm btn-primary" href="#/student/practice?hw='+h.id+'">作答</a></div>'; }).join('');
    var html=card('选择练习', '<div class="row"><a class="btn btn-primary" href="#/student/practice?quiz=1">🤖 AI 随堂小测（生成5题，即时反馈+积分）</a></div>'+
      (hwCards?'<h3 style="margin-top:14px">我的作业</h3>'+hwCards:'<p class="muted" style="margin-top:14px">暂无待完成作业</p>'));
    return set(html);
  }
  function parseQs(){ var m=location.hash.match(/hw=([^&]+)/); var qz=location.hash.indexOf('quiz=1')>=0;
    var hw=m?DB.byId(DB.get().homework,m[1]):null; return {hw:hw,quiz:qz}; }

  function doHW(hw){
    var db=DB.get();
    var answers=hw.questions.map(function(q){ return {qid:q.id, value:'', correct:null}; });
    var body='<p class="muted">'+UI.esc(hw.title)+' · 共'+hw.questions.length+'题，完成后点击“提交作业”。</p><div id="qlist">'+hw.questions.map(function(q,i){ return qBlock(q,i); }).join('')+'</div>'+
      '<div class="row end" style="margin-top:12px"><button class="btn btn-primary" id="submit-hw">提交作业</button></div>';
    var html=card('✍️ 作答：'+UI.esc(hw.title), body);
    return set(html, function(){ bindQFeedback(hw.questions);
      document.getElementById('submit-hw').onclick=function(){ submitHW(hw, answers); };
    });
  }
  function qBlock(q,i){
    return '<div class="q"><div class="q-meta"><span class="tag">'+UI.esc(q.kp)+'</span><span class="tag">'+UI.esc(q.type)+'</span></div>'+
      '<div>'+ (i+1)+'. '+UI.esc(q.stem)+'</div>'+
      '<div style="margin-top:8px">答：<input id="ans-'+i+'" data-i="'+i+'"></div>'+
      '<div id="fb-'+i+'"></div></div>';
  }
  function bindQFeedback(qs){
    qs.forEach(function(q,i){ var inp=document.getElementById('ans-'+i); if(inp) inp.onblur=function(){ liveCheck(q,i,inp.value); }; });
  }
  function liveCheck(q,i,val){
    var g=AI.gradeQuestion(q,val); var fb=document.getElementById('fb-'+i);
    if(!val){ fb.innerHTML=''; return; }
    if(g.correct){ fb.className='feedback ok'; fb.innerHTML='✅ 正确！'; }
    else { fb.className='feedback err'; fb.innerHTML='❌ '+UI.esc(g.errorType)+'：'+UI.esc(g.reason)+' <button class="btn btn-sm" id="ex-'+i+'">📖 详细解析</button>';
      var ex=document.getElementById('ex-'+i); if(ex) ex.onclick=function(){ Analysis.modal(q,{errorType:g.errorType,reason:g.reason,type:q.type,kp:q.kp}); };
    }
  }
  async function submitHW(hw, answers){
    var db=DB.get();
    var res=hw.questions.map(function(q,i){ var val=document.getElementById('ans-'+i).value; var g=AI.gradeQuestion(q,val);
      return {qid:q.id,value:val,correct:g.correct,errorType:g.errorType,errorLoc:g.errorLoc,reason:g.reason}; });
    var correct=res.filter(function(a){return a.correct;}).length; var score=Math.round(correct/res.length*100);
    db.submissions.push({id:DB.uid('sub'),hwId:hw.id,studentId:App.user.id,answers:res,score:score,aiGraded:true,teacherReviewed:false,status:'submitted',submittedAt:Date.now()});
    var gain=score>=90?10:score>=60?5:2; DB.addPoints(db, App.user.id, gain); // v2.22：同时写 users（云端权威）与 students
    res.filter(function(a){return !a.correct;}).forEach(function(a){ var q=DB.byId(hw.questions,a.qid); db.wrongBook.push({id:DB.uid('w'),studentId:App.user.id,qid:a.qid,hwId:hw.id,type:'作业',errorType:a.errorType,reason:a.reason,times:1,lastAt:Date.now(),variants:[],analysis:(global.Analysis?Analysis.build({errorType:a.errorType,reason:a.reason,type:q?q.type:null,kp:q?q.kp:null},q):null)}); });
    UI.toast('正在保存到云端…', 2000);
    var sync = await DB.save(db);
    if(sync && sync.ok){
      UI.toast('作业提交成功！'+score+'分，+'+gain+'积分（已同步）');
    } else {
      UI.toast('⚠️ 作业已保存在本机，云端同步失败：'+((sync&&sync.errMsg)||'未知原因，请点顶部 🔄 同步重试'), 7000);
    }
    App.go('#/student/report');
  }

  function quiz(){
    var db=DB.get(); var g=App.user.grade||3;
    var qs=AI.genByKP(g,null,5);
    var html=card('🤖 AI 随堂小测', '<p class="muted">实时答题，交卷后看成绩与讲解。答对一题 +2 积分。</p><div id="qlist">'+qs.map(function(q,i){return qBlock(q,i);}).join('')+'</div>'+
      '<div class="row end" style="margin-top:12px"><button class="btn btn-primary" id="quiz-submit">交卷</button></div>');
    return set(html, function(){
      qs.forEach(function(q,i){ var inp=document.getElementById('ans-'+i); if(inp) inp.onblur=function(){ liveCheck(q,i,inp.value); }; });
      document.getElementById('quiz-submit').onclick=async function(){ var correct=0; qs.forEach(function(q,i){ var val=document.getElementById('ans-'+i).value; var g2=AI.gradeQuestion(q,val); if(g2.correct) correct++; });
        var score=Math.round(correct/qs.length*100); var gain=correct*2; DB.addPoints(db, App.user.id, gain); var sync=await DB.save(db);
        UI.toast(sync&&sync.ok ? ('小测完成：'+score+'分，+'+gain+'积分') : ('⚠️ 小测已保存本机，云端同步失败：'+((sync&&sync.errMsg)||'请点顶部 🔄 同步重试')), sync&&sync.ok?2600:7000); App.render(); };
    });
  }

  /* ---------- 错题本 ---------- */
  function wrong(){
    var db=DB.get(); var wbs=db.wrongBook.filter(function(w){return w.studentId===App.user.id;});
    if(!wbs.length) return set(card('📒 我的错题本','<p class="muted">还没有错题，继续保持！</p>'));
    var rows=wbs.map(function(w){ var q=AI.findQ(w.hwId,w.qid); var stem=q?q.stem:'（原题已归档）'; var ans=q?q.answer:'';
      return '<div class="q"><div class="q-meta"><span class="pill err">'+UI.esc(w.errorType)+'</span><span class="muted">'+UI.fmtDate(w.lastAt)+'</span></div>'+
        '<div>题目：'+UI.esc(stem)+' <span class="muted">(答案：'+UI.esc(ans)+')</span></div>'+
        '<div class="muted" style="margin-top:4px">我的错误原因：'+UI.esc(w.reason||'—')+'</div>'+
        '<div class="row" style="margin-top:8px"><button class="btn btn-sm" data-variant="'+w.id+'">📐 同类变式</button>'+(global.Analysis?Analysis.toggleHTML(w):'')+'</div>'+
        '<div id="var-'+w.id+'"></div></div>';
    }).join('');
    var html=card('📒 我的错题本（'+wbs.length+'道）', rows);
    return set(html, function(){
      document.querySelectorAll('[data-variant]').forEach(function(x){ x.onclick=function(){ var w=DB.byId(db.wrongBook,x.getAttribute('data-variant')); var q=AI.findQ(w.hwId,w.qid); if(!q){UI.toast('原题不可用');return;} var v=AI.variant(q); if(!v){UI.toast('暂无可推送变式');return;}
        document.getElementById('var-'+w.id).innerHTML='<div class="q" style="margin-top:8px"><b>变式题：</b>'+UI.esc(v.stem)+'<div style="margin-top:6px">答：<input id="vans-'+w.id+'"> <button class="btn btn-sm" id="vchk-'+w.id+'">验证</button></div><div id="vfb-'+w.id+'"></div></div>';
        document.getElementById('vchk-'+w.id).onclick=function(){ var g=AI.gradeQuestion(v,document.getElementById('vans-'+w.id).value); var fb=document.getElementById('vfb-'+w.id); if(g.correct){fb.className='feedback ok';fb.innerHTML='✅ 掌握啦！';} else {fb.className='feedback err';fb.innerHTML='❌ '+UI.esc(g.reason)+' <button class="btn btn-sm" id="vdx-'+w.id+'">📖 详细解析</button>'; var bx=document.getElementById('vdx-'+w.id); if(bx) bx.onclick=function(){ Analysis.modal(v,{errorType:g.errorType,reason:g.reason,type:v.type,kp:v.kp}); };} };
      }; });
    });
  }

  /* ---------- 知识闯关（v2.28） ---------- */
  function challengeHub(){
    var db=DB.get();
    var m=location.hash.match(/ch=([^&]+)/);
    if(m){
      var ch=DB.byId(db.challenges,m[1]);
      if(ch) return playChallenge(ch);
    }
    var u=App.user;
    var allList=Challenge.visibleChallenges(db,u);
    var dflt=(location.hash.match(/d=([a-z]+)/)||[])[1]||'all';
    var list=(dflt==='all')?allList:allList.filter(function(ch){ return ch.difficulty===dflt; });
    var sum=Challenge.mySummary(db,u.id);
    var um=(DB.byId(db.users,u.id)||{}).points||0;

    var groups={}, order=[];
    list.forEach(function(ch){
      var k=ch.unitId||'other';
      if(!groups[k]){ groups[k]=[]; order.push(k); }
      groups[k].push(ch);
    });
    var blocks=order.map(function(k){
      var un=Challenge.unitById(db,k)||{name:'其它',icon:'🎯'};
      var cards=groups[k].map(function(ch){
        var rec=Challenge.myRecord(db,u.id,ch.id);
        var d=Challenge.DIFFS[ch.difficulty]||Challenge.DIFFS.easy;
        var stars=rec?(rec.bestStars||0):0;
        var best=rec?(rec.bestScore||0):0;
        var state=!rec?'未挑战':(stars>=3?'已通关 🏆':(stars>0?'已通过 '+Challenge.starText(stars):'再接再厉'));
        return '<div class="ch-card">'+
          '<div class="ch-card-top"><span class="ch-diff" style="background:'+d.color+'">'+d.icon+' '+d.label+'</span><span class="ch-stars">'+Challenge.starText(stars)+'</span></div>'+
          '<div class="ch-title">'+UI.esc(ch.title||un.name)+'</div>'+
          '<div class="ch-sub">'+UI.esc(un.name)+' · '+(ch.qCount||8)+' 题'+(ch.timeLimit?(' · '+ch.timeLimit+' 秒'):'')+'</div>'+
          '<div class="ch-state">'+state+(best?('　最好 '+best+' 分'):'')+'</div>'+
          '<a class="btn btn-sm '+(stars>=3?'':'btn-primary')+'" href="#/student/challenge?ch='+ch.id+'">'+(rec?'再挑战':'开始闯关')+' →</a>'+
        '</div>';
      }).join('');
      return card((un.icon||'📘')+' '+UI.esc(un.name)+' <span class="muted" style="font-size:12px">'+(un.desc||'')+'</span>',
        '<div class="ch-grid">'+cards+'</div>');
    }).join('');

    var curDiff=(location.hash.match(/d=([a-z]+)/)||[])[1]||'all';
    var diffTabs=Challenge.DIFF_ORDER.map(function(k){
      var d=Challenge.DIFFS[k];
      return '<button class="btn btn-sm '+(curDiff===k?'btn-primary':'')+'" data-dif="'+k+'">'+d.icon+' '+d.label+'</button>';
    }).join('')+'<button class="btn btn-sm '+(curDiff==='all'?'btn-primary':'')+'" data-dif="all">全部</button>';
    var head=card('🏆 知识闯关',
      '<div class="ch-hero">'+grid4([stat(sum.cleared,'已通关'),stat(sum.stars,'获得星星'),stat(um,'我的积分'),stat(sum.attempts,'挑战次数')])+'</div>'+
      '<div class="row wrap" style="margin-top:8px">'+diffTabs+'</div>'+
      '<p class="muted">自己挑难度闯关吧！答对一题 <b>+2 积分</b>，通关另有奖励 🌟</p>');

    if(!list.length){
      var none=allList.length? '<p class="muted">这个难度暂时还没有关卡，换个难度看看～</p>' : '<p class="muted">老师还没有发布闯关关卡，请耐心等待～ 也可以先去做「AI 随堂小测」练手！</p>';
      var back=allList.length? '<div class="row"><a class="btn btn-primary" href="#/student/challenge">看全部难度</a></div>' : '<div class="row"><a class="btn btn-primary" href="#/student/practice?quiz=1">去小测</a></div>';
      return set(head+card(allList.length?'这个难度还没有关卡':'还没有闯关任务', none+back));
    }
    set(head+blocks);
    document.querySelectorAll('[data-dif]').forEach(function(b){
      b.onclick=function(){ App.go('#/student/challenge?d='+b.getAttribute('data-dif')); };
    });
    return document.getElementById('view').innerHTML;
  }

  function playChallenge(ch){
    var db=DB.get();
    var qs=Challenge.buildQuestions(ch,db);
    if(!qs.length) return set(card('这个关卡暂时没有题目','<a class="btn" href="#/student/challenge">← 返回地图</a>'));
    // 首次进入：把题目固化为关卡快照，之后每次挑战题目一致（避免题目乱跳、便于反复练）
    if(!ch.questions || !ch.questions.length){
      Challenge.freezeQuestions(ch, qs);
      DB.save(db);
    }
    var answers=qs.map(function(){ return {value:'',correct:null,errorType:null,reason:null}; });
    var idx=0, right=0, combo=0, maxCombo=0, advancing=false;
    var d=Challenge.DIFFS[ch.difficulty]||Challenge.DIFFS.easy;

    function draw(){
      var q=qs[idx], a=answers[idx];
      var body=
        '<div class="ch-progress"><div class="ch-bar"><i style="width:'+Math.round(idx/qs.length*100)+'%"></i></div><span class="ch-pos">第 '+(idx+1)+' / '+qs.length+' 题</span></div>'+
        '<div class="ch-banner ch-'+ch.difficulty+'">'+d.icon+' '+UI.esc(ch.title||ch.unitName)+' <span class="ch-combo">'+(combo>1?('🔥 连击 '+combo):'')+'</span></div>'+
        '<div class="q ch-q"><div class="q-meta"><span class="tag">'+UI.esc(q.kp)+'</span><span class="tag">'+UI.esc(q.type)+'</span></div>'+
        '<div class="ch-stem">'+UI.esc(q.stem)+'</div>'+
        (q.options&&q.options.length ? '<div class="ch-opts">'+q.options.map(function(o,j){return '<button type="button" class="ch-opt" data-opt="'+j+'">'+UI.esc(o)+'</button>';}).join('')+'</div>' : '')+
        '<div style="margin-top:12px">我的答案：<input id="ch-ans" value="'+UI.esc(a.value)+'" placeholder="输入答案" autocomplete="off"></div>'+
        '<div id="ch-fb"></div>'+
        '<div class="row end" style="margin-top:14px"><button class="btn btn-primary" id="ch-next">'+(idx<qs.length-1?'下一题 →':'完成闯关 🏁')+'</button></div>';
      set(card('第 '+(idx+1)+' 题 · '+d.label, body), bind);
    }
    function bind(){
      var inp=document.getElementById('ch-ans');
      if(inp){ inp.focus(); inp.onkeydown=function(e){ if(e.key==='Enter'){ e.preventDefault(); next(); } }; }
      document.querySelectorAll('[data-opt]').forEach(function(b){
        b.onclick=function(){
          var j=+b.getAttribute('data-opt');
          if(inp) inp.value=qs[idx].options[j];
          check(true);
        };
      });
      var nx=document.getElementById('ch-next'); if(nx) nx.onclick=next;
    }
    function check(fromOpt){
      var q=qs[idx], a=answers[idx], inp=document.getElementById('ch-ans');
      var val=((inp&&inp.value)||'').trim();
      if(!val) return false;
      var g=AI.gradeQuestion(q,val);
      // 兜底：分数 / 小数 / 百分数 / 带分数 等价写法也判对（避免"做对了却算错"）
      if(!g.correct && global.Challenge && Challenge.equiv(q.answer, val)){
        g={ correct:true, errorType:null, errorLoc:null, reason:null };
      }
      a.value=val; a.errorType=g.errorType; a.reason=g.reason;
      var fb=document.getElementById('ch-fb');
      if(g.correct){
        a.correct=true; right++; combo++; if(combo>maxCombo) maxCombo=combo;
        fb.className='feedback ok';
        fb.innerHTML='✅ 答对啦！+2 积分'+(combo>1?('　🔥 连击 '+combo+'！'):'');
        // 答对后禁用「下一题」，避免手动点击与自动推进叠加造成跳题（漏答被算错）
        var nb=document.getElementById('ch-next'); if(nb) nb.disabled=true;
        setTimeout(function(){ advance(); }, fromOpt?520:760);
        return true;
      }
      a.correct=false; combo=0;
      fb.className='feedback err';
      fb.innerHTML='❌ '+UI.esc(g.errorType)+'：'+UI.esc(g.reason)+' <button class="btn btn-sm" id="ch-hint">💡 看解析</button>';
      var h=document.getElementById('ch-hint');
      if(h) h.onclick=function(){ if(global.Analysis) Analysis.modal(q,{errorType:g.errorType,reason:g.reason,type:q.type,kp:q.kp}); };
      return false;
    }
    /* 唯一的推进入口：自动跳题与手动点击都走这里，杜绝重复推进 */
    function advance(){
      if(advancing) return;
      advancing=true;
      setTimeout(function(){
        advancing=false;
        if(idx<qs.length-1){ idx++; draw(); } else { finish(); }
      }, 40);
    }
    function next(){
      if(advancing) return;              // 正在自动推进，忽略重复点击
      var a=answers[idx];
      if(a && a.correct===true) return;  // 已答对，等自动推进即可
      check(false);                      // 未作答→提示；答错→留在本题可重答
    }
    async function finish(){
      // 有未作答的题目 → 跳回第一道未作答的题，不直接结算（防止漏答被算成错）
      var firstUn=global.Challenge?Challenge.firstUnanswered(answers):-1;
      if(firstUn>-1){
        UI.toast('还有题目没作答，已为你跳回去');
        idx=firstUn; draw(); return;
      }
      var results=qs.map(function(q,i){
        return {qid:q.id, value:answers[i].value, correct:!!answers[i].correct,
                errorType:answers[i].errorType, reason:answers[i].reason};
      });
      var res=Challenge.settle(db,ch,results);
      results.forEach(function(r,i){
        if(!r.correct && r.value){
          var q=qs[i];
          db.wrongBook.push({id:DB.uid('w'), studentId:App.user.id, qid:q.id, hwId:'ch:'+ch.id,
            type:'闯关', errorType:r.errorType||'概念错误', reason:r.reason||'闯关未通过',
            times:1, lastAt:Date.now(), variants:[],
            analysis:(global.Analysis?Analysis.build({errorType:r.errorType,reason:r.reason,type:q.type,kp:q.kp},q):null)});
        }
      });
      var sync=await DB.save(db);
      var body='<div class="ch-result">'+
        '<div class="ch-stars-big">'+Challenge.starText(res.stars)+'</div>'+
        '<div class="ch-score">答对 '+res.right+' / '+res.total+' 题　正确率 '+Math.round(res.rate*100)+'%</div>'+
        '<div class="ch-gain">🎁 获得 <b>'+res.gain+'</b> 积分（答对 '+res.right+'×'+res.perRight+' ＋ 通关奖励 '+res.bonus+'）</div>'+
        '<div class="ch-praise">'+Challenge.praise(res.stars)+'</div>'+
        (res.total-res.right?'<div class="muted" style="margin-top:8px">错题已自动记入「我的错题本」，记得回去复习哦～</div>':'')+
        '</div>';
      UI.modal({title:'🏁 闯关结算', body:body, actions:[
        {label:'返回地图',cls:'',onClick:function(c){ c(); App.go('#/student/challenge'); }}
      ]});
      if(sync&&sync.ok) UI.toast('闯关记录已同步，+'+res.gain+' 积分',3200);
      else UI.toast('⚠️ 记录已保存在本机，云端同步失败，请点顶部 🔄 同步重试',6000);
    }
    draw();
  }

  /* ---------- 学习报告 ---------- */
  function report(){
    var r=AI.studentReport(App.user.id);
    var subs=r.subs.slice(-8).reverse().map(function(s){ return '<div class="list-item"><div style="flex:1">作业 <b>'+s.score+'分</b><div class="muted">'+UI.fmtDate(s.submittedAt)+' · '+(s.status==='reviewed'?'教师已复核':'待复核')+'</div></div></div>'; }).join('');
    var html=card('📊 我的学习报告',
      grid4([stat(r.points,'积分'),stat(r.wrongCount,'错题'),stat(r.subs.length,'作业数'),stat(r.avg==null?'—':r.avg.toFixed(0)+'%','平均正确率')]) )+
      card('最近作业记录', subs||'<p class="muted">暂无作业记录</p>')+
      card('老师/家长寄语', '<p class="muted">坚持用数学的眼光观察生活，用数学的语言表达想法，你一定越来越棒！</p>');
    return set(html);
  }

  /* 工具 */
  function set(html, after){ var v=document.getElementById('view'); v.innerHTML=html; if(after) after(); return html; }
  function card(t,b){ return '<div class="card"><h3>'+t+'</h3>'+b+'</div>'; }
  function grid4(a){ return '<div class="grid grid-4">'+a.join('')+'</div>'; }
  function stat(n,l){ return '<div class="stat"><div class="num">'+n+'</div><div class="lbl">'+l+'</div></div>'; }
  function btn(t,h){ return '<a class="btn btn-primary" href="'+h+'">'+t+'</a>'; }
  function escJs(s){ return (s||'').replace(/'/g,'\\\'').replace(/\n/g,' '); }

  global.Student={ render:render };
})(window);
