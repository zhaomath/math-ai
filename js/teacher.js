/* =========================================================
 * teacher.js —— 教师端（橙色主题）
 * 班级管理 / AI作业批改 / 题库管理 / 学情分析
 * ========================================================= */
(function (global) {
  'use strict';
  var App = global.App = global.App || {};

  function myClasses(){ var db=DB.get(); return db.classes.filter(function(c){return c && c.teacherId===App.user.id && !DB.isDeleted(c);}); }
  function myClass(){ return myClasses()[0] || null; }
  // 当前选中班级（优先 persisted currentClassId，否则第一个班级）
  function currentClass(){
    var list=myClasses();
    if(App.currentClassId){
      for(var i=0;i<list.length;i++) if(list[i].id===App.currentClassId) return list[i];
    }
    return list[0] || null;
  }
  function classSelector(c){
    var list=myClasses();
    var idInfo = c ? ' <span class="muted" style="font-size:12px">(ID:'+c.id.slice(-6)+')</span>' : '';
    if(list.length<=1) return '<div class="row" style="margin-bottom:8px"><b>班级：'+UI.esc((c||{}).name||'')+'</b>'+idInfo+'</div>';
    var opts=list.map(function(x){ return '<option value="'+x.id+'"'+(x.id===App.currentClassId?' selected':'')+'>'+UI.esc(x.name)+'</option>'; }).join('');
    return '<div class="row" style="margin-bottom:8px"><label style="flex:1">切换班级 <select id="class-select">'+opts+'</select></label>'+idInfo+'</div>';
  }
  // 双重保险取学生：班级 studentIds 数组 + 学生记录里的 classId
  function studentsOf(c,db){
    var ids={}, res=[];
    (c.studentIds||[]).forEach(function(id){ if(!ids[id]){ ids[id]=1; var s=DB.byId(db.students,id); if(s) res.push(s); } });
    db.students.forEach(function(s){ if(s.classId===c.id && !ids[s.id]){ ids[s.id]=1; res.push(s); } });
    return res;
  }

  function render(sub){
    sub = sub||'home';
    var html='';
    switch(sub){
      case 'home': return home();
      case 'class': return classMgmt();
      case 'grade': return grading();
      case 'bank': return bank();
      case 'challenge': return challengeAdmin();
      case 'analytics': return analytics();
      default: return home();
    }
  }

  /* ---------- 概览 ---------- */
  function home(){
    var c=currentClass(); if(!c) return noClass();
    var db=DB.get();
    var subs=db.submissions.filter(function(s){var h=DB.byId(db.homework,s.hwId);return h&&h.classId===c.id;});
    var students=(c.studentIds||[]).map(function(id){return DB.byId(db.students,id);}).filter(Boolean);
    var avg = subs.length? (subs.reduce(function(a,s){return a+s.score;},0)/subs.length).toFixed(0):'—';
    var html=
      card('📊 班级概览', grid4([
        stat(students.length,'学生人数'), stat(subs.length,'已批改'), stat(avg,'平均正确率%'),
        stat(db.questionBank.length,'题库总量')
      ])) +
      card('🚀 快速入口', '<div class="row">'+
        btn('班级与学生管理','#/teacher/class')+btn('AI 作业批改','#/teacher/grade')+
        btn('题库与分层作业','#/teacher/bank')+btn('学情分析','#/teacher/analytics')+'</div>')+
      card('📌 近期作业', recentHW(c.id));
    return set(html);
  }
  function noClass(){ return set(card('欢迎，'+App.user.name, '<p class="muted">您还没有班级，先去“班级管理”创建一个班级并导入学生吧。</p><div class="row">'+btn('去班级管理','#/teacher/class')+'</div>')); }

  function recentHW(classId){
    var db=DB.get(); var list=db.homework.filter(function(h){return h.classId===classId;}).slice(-3).reverse();
    if(!list.length) return '<p class="muted">暂无作业。</p>';
    return '<div>'+list.map(function(h){ return '<div class="list-item"><div class="avatar">📄</div><div style="flex:1"><b>'+UI.esc(h.title)+'</b><div class="muted">'+h.questions.length+'题 · '+UI.fmtDate(h.publishedAt)+'</div></div><span class="pill ok">已发布</span></div>'; }).join('')+'</div>';
  }

  /* ---------- 班级管理 ---------- */
  function classMgmt(){
    var c=currentClass();
    if(!c){ // 创建班级
      var gradeOpts='', numOpts='';
      var labels=['一','二','三','四','五','六'];
      for(var i=1;i<=6;i++) gradeOpts+='<option value="'+i+'">'+labels[i-1]+'年级</option>';
      for(var i=1;i<=15;i++) numOpts+='<option value="'+i+'">'+i+'班</option>';
      var form='<div class="row">'+
        '<select id="newc-grade" style="max-width:120px">'+gradeOpts+'</select>'+
        '<select id="newc-num" style="max-width:120px">'+numOpts+'</select>'+
        '<button class="btn btn-primary" id="btn-create-class">创建</button></div>';
      return set(card('创建班级', form)+'<p class="muted">选择年级和班级号后自动命名为“五（2）班”等格式。</p>', afterCreate);
    }
    var db=DB.get();
    var students=studentsOf(c,db);
    var rows = students.map(function(s){
      var p = s.parentId? DB.byId(db.parents,s.parentId):null;
      return '<tr><td>'+UI.esc(s.name)+'</td><td>'+s.phone+'</td><td>'+UI.esc(s.studentNo)+'</td>'+
        '<td>'+(p?('<span class="pill ok">已绑定 '+UI.esc(p.name)+'</span>'):'<span class="pill warn">未绑定</span>')+'</td>'+
        '<td>'+points(s.points)+'</td>'+
        '<td><button class="btn btn-sm" data-bind="'+s.id+'">绑家长</button> <button class="btn btn-sm btn-danger" data-delstu="'+s.id+'">移除</button></td></tr>';
    }).join('');
    var html = card('班级与学生管理',
      classSelector(c)+
      '<div class="row wrap" style="margin-bottom:8px">'+
      '<button class="btn btn-sm btn-danger" id="btn-del-class">🗑️ 删除本班</button>'+
      '<button class="btn btn-sm" id="btn-purge">🧹 清理已删班级残留</button>'+
      '<button class="btn btn-sm" id="btn-doctor">🏥 班级体检</button>'+
      '<span class="muted" style="font-size:12px">删除只针对当前选中的班级；学生账号与积分会保留</span></div>'+
      '<div class="row"><button class="btn btn-primary" id="btn-import">批量导入学生</button>'+
      '<button class="btn" id="btn-addstu">单个添加</button>'+
      '<span class="muted">格式：姓名,手机号,学号,家长手机号（家长手机号可留空自动生成）</span></div>')+
      card('学生名单（'+students.length+'人）',
        '<table><thead><tr><th>姓名</th><th>手机号</th><th>学号</th><th>家长</th><th>积分</th><th>操作</th></tr></thead><tbody>'+(rows||'<tr><td colspan=6 class="muted">暂无学生</td></tr>')+'</tbody></table>');
    return set(html, afterClass);
  }
  function afterCreate(){
    var btn=document.getElementById('btn-create-class');
    if(btn) btn.onclick=createClass;
    var nameInput=document.getElementById('newc-name');
    if(nameInput) nameInput.onkeydown=function(e){ if(e.key==='Enter') createClass(); };
  }
  function createClass(){
    var grade=parseInt(document.getElementById('newc-grade').value,10)||3;
    var num=parseInt(document.getElementById('newc-num').value,10)||1;
    var labels=['一','二','三','四','五','六'];
    var name=labels[grade-1]+'（'+num+'）班';
    var db=DB.get();
    // 避免同一位教师重复创建同名班级
    var exists=false;
    for(var i=0;i<db.classes.length;i++){ if(db.classes[i] && !DB.isDeleted(db.classes[i]) && db.classes[i].teacherId===App.user.id && db.classes[i].name===name){ exists=true; break; } }
    if(exists){ UI.toast('班级「'+name+'」已存在'); return; }
    var cls={ id:DB.uid('c'), name:name, grade:grade, teacherId:App.user.id, school:App.user.school||'', studentIds:[] };
    db.classes.push(cls);
    DB.save(db);
    App.setCurrentClass(cls.id);
    UI.toast('班级「'+name+'」已创建');
    App.go('#/teacher/class');
  }
  function afterClass(){
    var $ = function(id){ return document.getElementById(id); };
    var b1=$('btn-import'); if(b1) b1.onclick=showImport;
    var b2=$('btn-addstu'); if(b2) b2.onclick=showAddStu;
    var sel=$('class-select'); if(sel){ sel.onchange=function(){ App.setCurrentClass(sel.value); UI.toast('已切换到 '+UI.esc(currentClass().name)); App.render(); }; }
    document.querySelectorAll('[data-bind]').forEach(function(x){ x.onclick=function(){ bindParent(x.getAttribute('data-bind')); }; });
    document.querySelectorAll('[data-delstu]').forEach(function(x){ x.onclick=function(){ delStu(x.getAttribute('data-delstu')); }; });
    var b3=$('btn-del-class'); if(b3) b3.onclick=function(){ deleteClass(currentClass()?currentClass().id:''); };
    var b4=$('btn-purge'); if(b4) b4.onclick=purgeResidual;
    var b5=$('btn-doctor'); if(b5) b5.onclick=classDoctorModal;
  }
  function showImport(){
    var body='<p class="muted">每行一个学生，用<b>逗号</b>分隔字段（中英文逗号、制表符、空格均可）：<br>'+
      '<b>姓名, 手机号</b>[, 学号][, 家长手机号]<br>'+
      '· 至少填「姓名 + 手机号」即可；<b>学号、家长手机号可留空</b>，系统自动生成。<br>'+
      '· 学生初始密码统一为 <b>123456</b>。</p>'+
      '<textarea id="imp-text" rows="7" placeholder="王小明,13800000111,2023001,13800000221&#10;李小红,13800000112&#10;张小刚,13800000113,2023003"></textarea>';
    UI.modal({ title:'批量导入学生', body:body, actions:[
      {label:'取消',cls:''},{label:'导入',cls:'btn-primary',onClick:function(close){ if(doImport()) close(); }}
    ]});
  }
  // 返回 true 表示流程结束可关闭弹窗；false 表示保留弹窗让老师修正
  function doImport(){
    var ta=document.getElementById('imp-text'); if(!ta) return true;
    var c=currentClass();
    if(!c){ UI.toast('请先创建班级再导入学生'); return true; }
    var raw=(ta.value||'').replace(/\r/g,'').trim();
    if(!raw){ UI.toast('请先粘贴或输入学生名单'); return false; }
    var lines=raw.split(/\n+/);
    var db=DB.get();
    var added=0, bound=0, skipped=[];
    var seenPhones={}; // 避免同一批内手机号重复
    lines.forEach(function(line, idx){
      var t=line.trim(); if(!t) return; // 跳过空行
      // 分隔符：中英文逗号 / 制表符 / 空格（含全角空格）
      var f=t.split(/[,，\t\u3000 ]+/).map(function(s){return s.trim();}).filter(function(s){return s!=='';});
      var name=f[0], phone=f[1], stuNo=f[2]||'', pPhone=f[3]||'';
      if(!name){ skipped.push('第'+(idx+1)+'行：缺少姓名'); return; }
      if(!Auth.validPhone(phone)){ skipped.push('第'+(idx+1)+'行「'+name+'」：手机号格式不正确（需11位、以1开头）'); return; }
      if(seenPhones[phone]){ skipped.push('第'+(idx+1)+'行「'+name+'」：本批重复手机号 '+phone); return; }
      seenPhones[phone]=1;

      var existing = DB.byPhone(db.users, phone);
      var stu;
      if(existing && existing.role==='student'){
        // 学生已存在（可能自注册过）：复用该账号，加入当前班级，不再新建同名不同 id 的账号
        stu = existing;
        stu.name = name;                       // 教师导入时以教师填的姓名为准
        if(stuNo) stu.studentNo = stuNo;       // 教师填的学号也更新
        if(!stu.classId) stu.classId = c.id;   // 若未绑定班级则绑定
        else if(stu.classId !== c.id){ skipped.push('第'+(idx+1)+'行「'+name+'」：该学生已在其它班级'); return; }
      } else if(existing){
        skipped.push('第'+(idx+1)+'行「'+name+'」：手机号 '+phone+' 已被'+Auth.roleName(existing.role)+'占用'); return;
      } else {
        if(!stuNo) stuNo='S'+String(Date.now()).slice(-6)+idx;
        stu={ id:DB.uid('s'), role:'student', name:name, phone:phone, pwd:'123456',
          studentNo:stuNo, classId:c.id, parentId:null, points:0, grade:c.grade };
        db.users.push(stu); db.students.push(stu);
      }
      // 确保该学生在当前班级的 studentIds 中
      c.studentIds=c.studentIds||[];
      if(c.studentIds.indexOf(stu.id)<0){ c.studentIds.push(stu.id); }
      added++;
      // 家长：留空自动生成，已存在则复用
      var parentPhone = pPhone || ('139'+String(DB.rand(10000000,99999999)));
      var par = DB.byPhone(db.parents, parentPhone);
      if(!par){ par={ id:DB.uid('p'), role:'parent', name:name.slice(0,1)+'家长', phone:parentPhone, pwd:'123456', studentId:stu.id }; db.users.push(par); db.parents.push(par); }
      stu.parentId=par.id; par.studentId=stu.id; bound++;
    });
    DB.save(db);
    App.render();
    if(added===0){
      var reason = skipped.length? ('<div style="max-height:40vh;overflow:auto"><p>本次没有导入任何学生，原因如下：</p><ul style="margin:8px 0 0 18px">'+skipped.map(function(s){return '<li>'+UI.esc(s)+'</li>';}).join('')+'</ul></div>') : '<p>没有可导入的内容，请检查输入。</p>';
      UI.modal({ title:'导入未成功', body:reason, actions:[{label:'我知道了',cls:'btn-primary'}] });
      return false;
    }
    var msg='成功导入 '+added+' 名学生，绑定家长 '+bound+' 个';
    if(skipped.length){
      UI.modal({ title:'导入完成（部分跳过）', body:'<p>'+msg+'。</p><p class="muted">以下 '+skipped.length+' 行被跳过：</p><ul style="margin:8px 0 0 18px;max-height:35vh;overflow:auto">'+skipped.map(function(s){return '<li>'+UI.esc(s)+'</li>';}).join('')+'</ul>', actions:[{label:'完成',cls:'btn-primary'}] });
    } else {
      UI.toast(msg);
    }
    return true;
  }
  function showAddStu(){
    var body='姓名 <input id="as-name"><br><br>手机号 <input id="as-phone" maxlength="11"><br><br>学号 <input id="as-no"><br><br>家长手机号（可空）<input id="as-pp">';
    UI.modal({ title:'单个添加学生', body:body, actions:[
      {label:'取消',cls:''},{label:'添加',cls:'btn-primary',onClick:function(c){ var db=DB.get(),c1=currentClass();
        var name=document.getElementById('as-name').value, phone=document.getElementById('as-phone').value, no=document.getElementById('as-no').value;
        if(!name||!Auth.validPhone(phone)){ UI.toast('请填写姓名和正确手机号'); return; }
        var stu={id:DB.uid('s'),role:'student',name:name,phone:phone,pwd:'123456',studentNo:no||('S'+Date.now()%100000),classId:c1.id,parentId:null,points:0,grade:c1.grade};
        db.users.push(stu); db.students.push(stu); c1.studentIds=c1.studentIds||[]; c1.studentIds.push(stu.id); DB.save(db); UI.toast('已添加'); c(); App.render(); }}
    ]});
  }
  function bindParent(stuId){
    var body='家长手机号 <input id="bp-phone" maxlength="11" placeholder="已有家长账号填手机号，新账号将自动创建"><br><br><span class="muted">留空则自动生成家长账号（密码123456）。</span>';
    UI.modal({ title:'绑定家长', body:body, actions:[
      {label:'取消',cls:''},{label:'绑定',cls:'btn-primary',onClick:function(c){ var db=DB.get(); var stu=DB.byId(db.students,stuId); if(!stu) return;
        var pp=document.getElementById('bp-phone').value.trim();
        var par = pp? DB.byPhone(db.parents,pp) : null;
        if(pp && !par){ par={id:DB.uid('p'),role:'parent',name:stu.name.slice(0,1)+'家长',phone:pp,pwd:'123456',studentId:stu.id}; db.users.push(par); db.parents.push(par); }
        if(!par){ par={id:DB.uid('p'),role:'parent',name:stu.name.slice(0,1)+'家长',phone:'139'+DB.rand(10000000,99999999),pwd:'123456',studentId:stu.id}; db.users.push(par); db.parents.push(par); }
        stu.parentId=par.id; par.studentId=stu.id; DB.save(db); UI.toast('已绑定家长：'+par.phone); c(); App.render(); }}
    ]});
  }
  function delStu(stuId){
    UI.confirm('确定从班级移除该学生？', function(){ var db=DB.get(),c=currentClass();
      c.studentIds=(c.studentIds||[]).filter(function(id){return id!==stuId;});
      var stu=DB.byId(db.students,stuId); if(stu&&stu.parentId){ var p=DB.byId(db.parents,stu.parentId); if(p) p.studentId=null; }
      DB.save(db); UI.toast('已移除'); App.render(); });
  }

  /* ---------- v2.29：删除班级 ---------- */
  function deleteClass(targetId){
    var db=DB.get();
    var id=String(targetId==null?'':targetId).trim();
    if(!id){ UI.toast('未指定要删除的班级'); return; }
    var target=DB.byId(db.classes,id);
    if(!target){ UI.toast('目标班级不存在或已被删除'); return; }
    if(target.teacherId && target.teacherId!==App.user.id){ UI.toast('无权限：该班级不属于当前账号，无法删除'); return; }
    var stu=studentsOf(target,db).length;
    var hws=(db.homework||[]).filter(function(h){ return h && h.classId===target.id; }).length;
    var subs=(db.submissions||[]).filter(function(s){ var h=DB.byId(db.homework,s.hwId); return h && h.classId===target.id; }).length;
    var body='<div style="font-size:15px;margin-bottom:8px">将删除班级：<b>'+UI.esc(target.name)+'</b> <span class="muted" style="font-size:12px">(ID:'+target.id.slice(-6)+')</span></div>'+
      '<ul class="muted" style="font-size:13px;line-height:1.95;padding-left:18px">'+
      '<li>班级记录：1 个</li>'+
      '<li>该班学生：'+stu+' 人（<b>账号与积分保留</b>，仅解除班级归属）</li>'+
      '<li>该班作业：'+hws+' 个（<b>一并删除</b>）</li>'+
      '<li>相关提交记录：'+subs+' 条（<b>一并删除</b>）</li>'+
      '</ul>'+
      '<div class="imp-tip">删除后不可恢复。只删除你选中的这一个班级，同名的其它班级不受影响。</div>';
    UI.modal({title:'⚠️ 删除班级', body:body, actions:[
      {label:'取消',cls:''},
      {label:'确认删除',cls:'btn-danger',onClick:async function(close){
        try{
          var db2=DB.get();
          var r=DB.deleteClassData(db2,id,App.user.id);
          if(!r.ok){ UI.toast(r.msg); close(); return; }
          if(App.currentClassId===id){
            var rest=db2.classes.filter(function(c){ return c.teacherId===App.user.id; });
            App.setCurrentClass(rest.length?rest[0].id:null);
          }
          var sync=await DB.save(db2);
          close();
          var st=r.stat||{};
          if(sync&&sync.ok){
            UI.toast('已删除班级「'+r.name+'」'+(st.homework?('，含 '+st.homework+' 个作业、'+st.submissions+' 条提交'):'')+'；学生账号与积分保留',4000);
          } else {
            UI.toast('班级已在本机删除，但云端同步失败：'+((sync&&sync.errMsg)||'未知原因')+'，请点顶部 🔄 同步重试',7000);
          }
          App.render();
        }catch(e){
          UI.toast('删除失败：'+((e&&e.message)||'未知错误')+'，数据未改动',5000);
        }
      }}
    ]});
  }

  /* 清理「已删除班级」遗留的旧数据 */
  function purgeResidual(){
    var db=DB.get();
    var stat=DB.purgeOrphanClassData(db);
    if(!stat || !stat.total){ UI.toast('未发现指向已删除班级的残留数据'); return; }
    DB.save(db);
    UI.toast('已清理残留：'+stat.students+' 名学生的班级归属、'+stat.homework+' 个作业、'+stat.submissions+' 条提交记录、'+stat.challenges+' 个关卡推送范围',5000);
    App.render();
  }

  /* ---------- v2.31 班级体检（排查已注销班级残留） ---------- */
  function classDoctor(){
    var db=DB.get();
    var mine=(db.classes||[]).filter(function(c){ return c && c.teacherId===App.user.id; });
    var alive=mine.filter(function(c){ return !DB.isDeleted(c); });
    var tombs=mine.filter(function(c){ return DB.isDeleted(c); });
    var ph=(App.user&&App.user.phone)||'';
    var twins=(db.users||[]).filter(function(u){ return u && u.phone && u.phone===ph && u.id!==App.user.id; });
    var curId=App.currentClassId||'';
    var cur=curId?DB.byId(db.classes,curId):null;
    var curBad=!!curId && (!cur || DB.isDeleted(cur));

    var rows=alive.map(function(c){
      return '<div class="list-item"><div style="flex:1"><b>'+UI.esc(c.name)+'</b>'+
        '<div class="muted">ID:'+c.id.slice(-6)+' · 学生 '+(c.studentIds||[]).length+' 人 · '+(c.grade||'')+'年级</div></div>'+
        '<span class="pill ok">正常</span></div>';
    }).join('')||'<p class="muted">本账号暂无存活班级</p>';

    var tombRows=tombs.map(function(c){
      return '<div class="list-item"><div style="flex:1">'+UI.esc(c.name)+
        '<div class="muted">ID:'+c.id.slice(-6)+' · 删除于 '+(c.deletedAt?UI.fmtDate(c.deletedAt):'未知')+'</div></div>'+
        '<span class="pill warn">已注销</span></div>';
    }).join('');

    var twinRows=twins.map(function(u){
      var n=(db.classes||[]).filter(function(c){ return c && c.teacherId===u.id && !DB.isDeleted(c); }).length;
      return '<li><b>'+UI.esc(u.name||'（未命名）')+'</b>　账号ID '+u.id+'　名下 '+n+' 个班级</li>';
    }).join('');

    var body=
      '<div class="muted" style="font-size:12px;line-height:1.9;margin-bottom:8px">'+
      '数据存放位置：<br>'+
      '· 本机浏览器 localStorage 键 <b>'+DB.KEY+'</b>（其中 classes 数组保存全部班级）<br>'+
      '· 本机 localStorage 键 <b>mathai_current_class_v1</b>（当前选中的班级指针）<br>'+
      '· 云端 CloudBase 集合 <b>sync</b> 中的 <b>classes</b> 文档（多设备共享的权威数据）<br>'+
      '· 关联数据：homework.classId、students.classId、challenges.classIds、submissions'+
      '</div>'+
      '<h4 style="margin:10px 0 4px">本账号班级（'+alive.length+' 个）</h4>'+rows+
      (tombs.length? '<h4 style="margin:12px 0 4px">已注销班级（'+tombs.length+' 个，不会再显示，也不会被其它设备同步回来）</h4>'+tombRows : '')+
      (twins.length? '<div class="imp-ai-note" style="margin-top:10px">⚠️ 同一手机号（'+ph+'）下存在 <b>'+twins.length+'</b> 个其它账号：'+
        '<ul style="margin:6px 0 0 18px">'+twinRows+'</ul>'+
        '<div>它们各自的班级互不可见。若你发现"班级忽有忽无"，多半是登录到了另一个账号——请用下方「合并同号账号」把班级归并到一个账号。</div></div>' : '')+
      (curBad? '<div class="imp-ai-note" style="margin-top:10px">⚠️ 当前选中的班级（'+UI.esc(curId.slice(-6))+'）已被注销或不存在，界面可能仍显示它。<button class="btn btn-sm btn-primary" id="cd-fixcur">修复当前班级指针</button></div>' : '')+
      '<div class="row wrap" style="margin-top:10px">'+
      '<button class="btn btn-sm" id="cd-purge">🧹 清理已删班级残留</button>'+
      '<button class="btn btn-sm" id="cd-tomb">🧽 清除删除标记</button>'+
      '<button class="btn btn-sm btn-primary" id="cd-merge">🔗 合并同号账号</button>'+
      '</div>';
    return body;
  }

  function classDoctorModal(){
    UI.modal({title:'🏥 班级体检', body:classDoctor(), actions:[{label:'关闭',cls:''}]});
    var fix=document.getElementById('cd-fixcur');
    if(fix) fix.onclick=function(){
      var db=DB.get();
      var alive=(db.classes||[]).filter(function(c){ return c && c.teacherId===App.user.id && !DB.isDeleted(c); });
      App.setCurrentClass(alive.length?alive[0].id:null);
      UI.toast('已把当前班级指针切到「'+(alive.length?alive[0].name:'无班级')+'」');
      App.render();
    };
    var pm=document.getElementById('cd-purge');
    if(pm) pm.onclick=function(){ purgeResidual(); setTimeout(function(){ App.render(); }, 200); };
    var pt=document.getElementById('cd-tomb');
    if(pt) pt.onclick=function(){
      if(!confirm('清除删除标记后，若其它设备仍有旧记录，该班级可能重新出现。确认继续？')) return;
      var db=DB.get(); var n=DB.purgeClassTombstones(db); DB.save(db);
      UI.toast(n?('已清除 '+n+' 条删除标记'):'没有需要清除的删除标记'); App.render();
    };
    var mg=document.getElementById('cd-merge');
    if(mg) mg.onclick=function(){ mergeSamePhoneClasses(); };
  }

  /* 合并同手机号账号：把其它同号账号名下的班级与学生归属转到当前账号 */
  function mergeSamePhoneClasses(){
    var db=DB.get();
    var ph=(App.user&&App.user.phone)||'';
    var twins=(db.users||[]).filter(function(u){ return u && u.phone && u.phone===ph && u.id!==App.user.id; });
    if(!twins.length){ UI.toast('没有需要合并的同号账号'); return; }
    var body='<p class="muted">将把以下账号名下的班级（含学生归属、作业）转到当前账号「'+UI.esc(App.user.name)+'」，完成后这些班级才会统一显示在您名下：</p>'+
      twins.map(function(u){
        var cls=(db.classes||[]).filter(function(c){ return c && c.teacherId===u.id && !DB.isDeleted(c); });
        return '<label class="ce-chk"><input type="checkbox" class="mg-twin" value="'+u.id+'"'+(cls.length?' checked':'')+'> '+
          UI.esc(u.name||'账号')+'（'+u.id+'）　班级：'+(cls.length?cls.map(function(c){return UI.esc(c.name);}).join('、'):'（无班级）')+'</label>';
      }).join('');
    UI.modal({title:'🔗 合并同号账号', body:body, actions:[
      {label:'取消',cls:''},
      {label:'合并到当前账号',cls:'btn-primary',onClick:function(close){
        var moved=0;
        document.querySelectorAll('.mg-twin').forEach(function(x){
          if(!x.checked) return;
          var from=x.value;
          (db.classes||[]).forEach(function(c){ if(c && c.teacherId===from){ c.teacherId=App.user.id; c.updatedAt=Date.now(); moved++; } });
          (db.users||[]).forEach(function(u){ if(u && u.id===from){ u.role='archived'; u.updatedAt=Date.now(); } });
        });
        DB.save(db); close();
        UI.toast(moved?('已转移 '+moved+' 个班级到当前账号'):'没有转移任何班级');
        App.render();
      }}
    ]});
  }

  /* ---------- AI 作业批改 ---------- */
  function grading(){
    var c=currentClass(); if(!c) return noClass();
    var db=DB.get();
    var hws=db.homework.filter(function(h){return h.classId===c.id;});
    var opts='<option value="">— 选择作业 —</option>'+hws.map(function(h){return '<option value="'+h.id+'">'+UI.esc(h.title)+'</option>';}).join('');
    var optsStu='<option value="">— 选择学生 —</option>'+studentsOf(c,db).map(function(s){return '<option value="'+s.id+'">'+UI.esc(s.name)+'</option>';}).join('');
    var html = card('AI 作业批改',
      '<div class="row"><label style="flex:1">作业<select id="g-hw">'+opts+'</select></label>'+
      '<label style="flex:1">学生<select id="g-stu">'+optsStu+'</select></label></div>'+
      '<div class="row" style="margin-top:10px"><label class="btn" style="display:inline-block;position:relative;overflow:hidden">📷 上传学生作答图片<input type="file" id="g-file" accept="image/*" hidden></label>'+
      '<span id="g-preview" class="muted"></span></div>'+
      '<div class="muted imp-tip">免费模式：对照作答图片逐题手工录入，不调用 AI 识图，零模型费用。</div>'+
      '<div id="g-recognize" style="margin-top:12px"></div>'+
      '<div class="row end" style="margin-top:12px"><button class="btn btn-primary" id="g-publish" disabled>发布成绩</button></div>');
    return set(html, afterGrade);
  }
  function afterGrade(){
    var hwSel=document.getElementById('g-hw'), stuSel=document.getElementById('g-stu'), file=document.getElementById('g-file');
    var state={ recognized:null, hw:null, stu:null, img:null };
    if(file) file.onchange=function(e){
      var f=e.target.files[0]; if(!f) return;
      global.Import.compressImage(f, 1600, 400).then(function(dataUrl){
        state.img=dataUrl;
        document.getElementById('g-preview').innerHTML='<img src="'+state.img+'" style="max-height:120px;border-radius:10px;vertical-align:middle"> 已上传';
        if(hwSel.value && stuSel.value){ runRecognize(state, hwSel.value, stuSel.value); }
        else UI.toast('请先选择作业和学生');
      }).catch(function(err){ UI.toast(err.message||'图片处理失败'); });
    };
    hwSel.onchange=stuSel.onchange=function(){ if(hwSel.value&&stuSel.value&&state.img) runRecognize(state, hwSel.value, stuSel.value); };
    window.__gradeState=state;
    document.getElementById('g-publish').onclick=function(){ publishGrade(state); };
  }
  /* 免费模式：对照学生作答图片手工逐题录入，不调用 AI（零 Token 费用） */
  function runRecognize(state, hwId, stuId){
    var db=DB.get(); state.hw=DB.byId(db.homework,hwId); state.stu=DB.byId(db.students,stuId);
    if(!state.hw || !state.stu){ UI.toast('请先选择作业和学生'); return; }
    var box=document.getElementById('g-recognize'), pub=document.getElementById('g-publish');
    state.recognized=state.hw.questions.map(function(){ return { recognized:'', sure:true }; });
    state.demo=false;
    box.innerHTML='<div class="imp-ai-note">✏️ 免费模式：请对照学生作答图片逐题输入答案（不调用 AI 识图，零模型费用），核对后发布成绩。</div>'+renderRecognizeRows(state);
    if(pub) pub.disabled=false;
  }
  function renderRecognizeRows(state){
    return state.hw.questions.map(function(q,i){
      var rec=state.recognized[i]||{recognized:'',sure:false};
      return '<div class="q"><div class="q-meta"><span class="tag">'+UI.esc(q.kp)+'</span><span class="tag">'+UI.esc(q.type)+'</span>'+(rec.sure?'':'<span class="pill warn">识别存疑</span>')+'</div>'+
        '<div>'+UI.esc(q.stem)+' <span class="muted">（标准：'+UI.esc(q.answer)+'）</span></div>'+
        '<div style="margin-top:8px">学生作答：<input id="rec-'+i+'" value="'+UI.esc(rec.recognized)+'"></div></div>';
    }).join('');
  }
  function publishGrade(state){
    if(!state.recognized||!state.hw||!state.stu){ UI.toast('请先完成识别'); return; }
    var answers=state.hw.questions.map(function(q,i){
      var val=document.getElementById('rec-'+i).value;
      var g=AI.gradeQuestion(q, val);
      return { qid:q.id, value:val, correct:g.correct, errorType:g.errorType, errorLoc:g.errorLoc, reason:g.reason };
    });
    var correct=answers.filter(function(a){return a.correct;}).length;
    var score=Math.round(correct/answers.length*100);
    var db=DB.get();
    db.submissions.push({ id:DB.uid('sub'), hwId:state.hw.id, studentId:state.stu.id, answers:answers, score:score,
      aiGraded:true, teacherReviewed:true, status:'reviewed', submittedAt:Date.now() });
    // 积分 & 错题库
    var stu=DB.byId(db.students,state.stu.id)||DB.byId(db.users,state.stu.id); DB.addPoints(db, state.stu.id, (score>=90?10:score>=60?5:2)); // v2.22
    answers.filter(function(a){return !a.correct;}).forEach(function(a){
      var q=DB.byId(state.hw.questions,a.qid);
      db.wrongBook.push({ id:DB.uid('w'), studentId:stu.id, qid:a.qid, hwId:state.hw.id, type:'作业',
        errorType:a.errorType, reason:a.reason, times:1, lastAt:Date.now(), variants:[],
        analysis:(global.Analysis?Analysis.build({errorType:a.errorType,reason:a.reason,type:q?q.type:null,kp:q?q.kp:null},q):null) });
    });
    DB.save(db);
    UI.toast(stu.name+' 成绩已发布：'+score+'分，+'+((score>=90?10:score>=60?5:2))+'积分');
    App.go('#/teacher/grade');
  }

  /* ---------- 题库管理（v2.24：教师自助上传 + 云端同步 + 搜题） ---------- */
  var bankSel=[], bankFilter='';
  function bkNorm(s){ return String(s==null?'':s).toLowerCase().replace(/\s+/g,''); }
  function kpOptions(){
    return uniqueKP().map(function(k){ return '<option value="'+UI.esc(k)+'">'+UI.esc(k)+'</option>'; }).join('');
  }
  function bank(){
    var html = card('📚 教师知识库 · 联网与上传习题',
      '<div class="row wrap">'+
      '<button class="btn btn-primary" id="bk-web">🌐 联网取题</button>'+
      '<button class="btn btn-primary" id="bk-paste">📋 批量粘贴</button>'+
      '<button class="btn" id="bk-table">📊 Excel/CSV 导入</button>'+
      '<label class="btn imp-file-btn">🖼️ 图片附题<input type="file" id="bk-img" accept="image/*" hidden></label>'+
      '<button class="btn" id="bk-manual">✏️ 手工录入</button>'+
      '</div>'+
      '<div class="row wrap" style="margin-top:8px">'+
      '<button class="btn" id="bk-search">🔍 搜题</button>'+
      '<button class="btn" id="bk-ai">📝 本地出题</button>'+
      '<button class="btn" id="bk-kp">按知识点添加</button>'+
      '<button class="btn btn-primary" id="bk-pub">发布作业（已选 '+bankSel.length+' 题）</button>'+
      (bankSel.length?'<button class="btn btn-sm" id="bk-clear">清空选择</button>':'')+
      '</div>'+
      '<div class="muted imp-tip">全程免费：联网取题（公开网页链接）/ 批量粘贴 / 表格导入 / 图片附题 / 手工录入，自动识别题型与知识点，核对后入库；题库云端同步，多设备共享。不调用 AI 识图，不产生模型费用。</div>')+
      card('我的题库（'+DB.get().questionBank.length+'题）',
        '<div class="row"><input id="bk-q" style="flex:1" placeholder="搜题干 / 知识点 / 答案" value="'+UI.esc(bankFilter)+'"></div>'+
        '<div id="bk-list">'+bankTable()+'</div>');
    return set(html, afterBank);
  }
  function bankTable(){
    var kw = bkNorm(bankFilter);
    var list = DB.get().questionBank.slice().reverse().filter(function(q){
      if(!kw) return true;
      return bkNorm((q.stem||'')+' '+(q.kp||'')+' '+(q.answer||'')+' '+(q.type|| '')).indexOf(kw)>-1;
    });
    var show = list.slice(0,60);
    return '<div class="muted imp-tip">'+(kw?('匹配 '+list.length+' 题'):'显示最近 '+show.length+' / '+list.length+' 题')+'</div>'+
      '<div>'+(show.map(function(q){
        return '<div class="list-item"><div style="flex:1"><span class="tag">'+q.grade+'年级</span><span class="tag">'+UI.esc(q.kp)+'</span><span class="tag">'+UI.esc(q.type)+'</span>'+
          (q.source&&q.source!=='系统示例'?'<span class="tag imp-src">'+UI.esc(q.source)+'</span>':'')+
          '<div>'+(q.img?'<img class="imp-thumb" src="'+q.img+'" alt="题目图片">':'')+UI.esc(q.stem)+
          (q.options?'<div class="muted">'+q.options.map(function(o,i){return 'ABCD'[i]+'. '+UI.esc(o);}).join('　')+'</div>':'')+
          ' = <b>'+UI.esc(q.answer)+'</b></div></div>'+
          '<div class="row wrap" style="margin-top:6px"><span class="muted" style="font-size:11px">闯关标签</span>'+
          '<select class="bk-unit" data-qid="'+q.id+'" title="所属单元"><option value="">未分单元</option>'+chUnitOptions(DB.get(),q.unit)+'</select>'+
          '<select class="bk-diff" data-qid="'+q.id+'" title="难度"><option value="">难度未设</option>'+
          (global.Challenge?Challenge.DIFF_ORDER.map(function(k){return '<option value="'+k+'"'+(q.difficulty===k?' selected':'')+'>'+Challenge.DIFFS[k].label+'</option>';}).join(''):'')+'</select></div></div>'+
          '<button class="btn btn-sm" data-pick="'+q.id+'">'+(bankSel.indexOf(q.id)>-1?'已选':'选入')+'</button> <button class="btn btn-sm btn-danger" data-delq="'+q.id+'">删</button></div>';
      }).join('')||'<p class="muted">暂无题目，可用上方按钮上传或录入</p>')+'</div>';
  }
  function afterBank(){
    var bind=function(id,fn){ var e=document.getElementById(id); if(e) e.onclick=fn; };
    bind('bk-ai',aiGen); bind('bk-kp',kpAdd); bind('bk-manual',manualAdd);
    bind('bk-pub',publishHW); bind('bk-search',searchBank); bind('bk-paste',bulkPaste);
    bind('bk-table',importTable); bind('bk-web',webFetch);
    bind('bk-clear',function(){ bankSel=[]; App.render(); });
    var fImg=document.getElementById('bk-img');
    if(fImg) fImg.onchange=function(e){ var f=e.target.files[0]; if(f) uploadImage(f); e.target.value=''; };
    var q=document.getElementById('bk-q');
    if(q) q.oninput=function(){ bankFilter=q.value; var box=document.getElementById('bk-list'); if(box) box.innerHTML=bankTable(); bindBankRow(); };
    bindBankRow();
  }
  function bindBankRow(){
    document.querySelectorAll('[data-pick]').forEach(function(x){ x.onclick=function(){
      var id=x.getAttribute('data-pick'), i=bankSel.indexOf(id);
      if(i>-1) bankSel.splice(i,1); else bankSel.push(id);
      UI.toast(i>-1?'已取消选择':'已选入，共'+bankSel.length+'题');
      var box=document.getElementById('bk-list'); if(box) box.innerHTML=bankTable(); bindBankRow();
      var pb=document.getElementById('bk-pub'); if(pb) pb.textContent='发布作业（已选 '+bankSel.length+' 题）';
    }; });
    document.querySelectorAll('[data-delq]').forEach(function(x){ x.onclick=function(){
      var db=DB.get(); db.questionBank=db.questionBank.filter(function(q){return q.id!==x.getAttribute('data-delq');});
      DB.save(db); App.render();
    }; });
    // 闯关标签（单元 / 难度）保存
    document.querySelectorAll('[data-qid]').forEach(function(sel){
      sel.onchange=function(){
        var db=DB.get(); var q=DB.byId(db.questionBank,sel.getAttribute('data-qid')); if(!q) return;
        if(sel.className.indexOf('bk-unit')>-1) q.unit=sel.value; else q.difficulty=sel.value;
        q.updatedAt=Date.now(); DB.save(db); UI.toast('已保存闯关标签');
      };
    });
  }

  /* ---------- 知识闯关管理（v2.28） ---------- */
  function chUnits(db){ return global.Challenge?Challenge.allUnits(db):[]; }
  function chUnitOptions(db, cur){
    return chUnits(db).map(function(u){
      return '<option value="'+u.id+'"'+(cur===u.id?' selected':'')+'>'+(u.icon||'📘')+' '+UI.esc(u.name)+'</option>';
    }).join('');
  }

  function challengeAdmin(){
    var db=DB.get();
    var bank=db.questionBank||[], chs=db.challenges||[];
    var unitCards=chUnits(db).map(function(un){
      var kps=global.Challenge?Challenge.kpsOf(un.id).length:0;
      var qn=bank.filter(function(q){return q.unit===un.id;}).length;
      var cn=chs.filter(function(c){return c.unitId===un.id && c.status==='published';}).length;
      return '<div class="ch-unit">'+
        '<div class="ch-unit-head">'+(un.icon||'📘')+' '+UI.esc(un.name)+'</div>'+
        '<div class="ch-unit-sub">'+UI.esc(un.desc||'')+'</div>'+
        '<div class="ch-unit-stats"><span>'+kps+' 知识点</span><span>'+qn+' 道题</span><span>'+cn+' 个关卡</span></div>'+
        '<div class="row" style="margin-top:8px"><button class="btn btn-sm btn-primary" data-newch="'+un.id+'">＋ 建关卡</button></div>'+
      '</div>';
    }).join('');

    var chRows=chs.slice().reverse().map(function(ch){
      var st=global.Challenge?Challenge.challengeStats(db,ch):{done:0,full3:0};
      var d=(global.Challenge&&Challenge.DIFFS[ch.difficulty])||{icon:'🌱',label:'简单',color:'#34a853'};
      var scope=(ch.classIds&&ch.classIds.length)?(ch.classIds.length+' 个班级'):((ch.studentIds&&ch.studentIds.length)?(ch.studentIds.length+' 名学生'):'全部学生');
      return '<div class="list-item"><div style="flex:1">'+
        '<b>'+UI.esc(ch.title||(ch.unitName||'闯关'))+'</b> <span class="ch-diff" style="background:'+d.color+'">'+d.icon+' '+d.label+'</span>'+
        '<div class="muted">'+(ch.unitName||'')+' · '+(ch.qCount||8)+' 题'+(ch.timeLimit?(' · 限时 '+ch.timeLimit+' 秒'):'')+' · 推送：'+scope+'</div>'+
        '<div class="muted">已挑战 '+st.done+' 人 · 三星通关 '+st.full3+' 人 · '+(ch.status==='published'?'已发布':'草稿')+'</div>'+
        '</div>'+
        '<button class="btn btn-sm" data-edch="'+ch.id+'">编辑</button> '+
        '<button class="btn btn-sm '+(ch.status==='published'?'':'btn-primary')+'" data-togch="'+ch.id+'">'+(ch.status==='published'?'停用':'发布')+'</button> '+
        '<button class="btn btn-sm btn-danger" data-delch="'+ch.id+'">删</button></div>';
    }).join('');

    var html=card('🏆 知识闯关管理',
      '<div class="row wrap"><button class="btn btn-primary" id="ca-new">＋ 新建关卡</button><button class="btn" id="ca-unit">＋ 新增自定义单元</button><button class="btn" id="ca-seed">⚡ 一键铺示例关卡</button></div>'+
      '<div class="muted imp-tip">已内置苏教版六年级上册 8 个单元（长方体和正方体 / 分数乘法 / 分数除法 / 解决问题的策略 / 认识多位数 / 分数四则混合运算 / 百分数 / 扇形统计图）。每个单元可按「简单 / 困难 / 挑战」建关卡并推送：全部学生、指定班级或指定学生。题目优先取自教师知识库（需在题库中打上单元标签），不足时按知识点自动生成。</div>')+
      card('📘 单元','<div class="ch-units">'+unitCards+'</div>')+
      card('关卡列表（'+chs.length+'）', chRows||'<p class="muted">还没有关卡，点「新建关卡」开始布置。</p>');
    return set(html, afterChallengeAdmin);
  }

  function afterChallengeAdmin(){
    var bind=function(id,fn){ var e=document.getElementById(id); if(e) e.onclick=fn; };
    bind('ca-new',function(){ challengeEditor(null); });
    bind('ca-seed',function(){
      if(!confirm('将为八年级上册 8 个单元各生成「简单 / 困难 / 挑战」三个关卡（面向全部学生），继续？')) return;
      var db=DB.get(); db.challenges=db.challenges||[];
      var made=0;
      chUnits(db).forEach(function(un){
        Challenge.DIFF_ORDER.forEach(function(dk){
          var dup=db.challenges.some(function(c){ return c.unitId===un.id && c.difficulty===dk; });
          if(dup) return;
          var c=Challenge.blankChallenge(un.id,un.name);
          c.title=un.name+' · '+(Challenge.DIFFS[dk].label)+'关';
          c.difficulty=dk; c.qCount=(dk==='easy'?6:(dk==='hard'?8:10));
          c.status='published'; c.createdAt=Date.now(); c.updatedAt=Date.now();
          c.kps=Challenge.kpsOf(un.id).map(function(k){return k.name;});
          db.challenges.push(c); made++;
        });
      });
      DB.save(db); App.render();
      UI.toast(made?('已生成 '+made+' 个示例关卡'):'示例关卡已存在，未重复生成');
    });
    bind('ca-unit',function(){
      UI.modal({title:'新增自定义单元', body:'<div class="imp-field">单元名称<input id="cu-name" placeholder="如：数学广角"></div><div class="imp-field">图标<input id="cu-icon" value="📘" maxlength="4"></div>',
        actions:[{label:'取消',cls:''},{label:'保存',cls:'btn-primary',onClick:function(c){
          var n=(document.getElementById('cu-name').value||'').trim(); if(!n){ UI.toast('请输入单元名称'); return; }
          var db=DB.get(); db.units=db.units||[];
          db.units.push({id:DB.uid('u'),name:n,icon:(document.getElementById('cu-icon').value||'📘').trim(),desc:'教师自建单元'});
          DB.save(db); c(); App.render(); UI.toast('单元已添加');
        }}]});
    });
    document.querySelectorAll('[data-newch]').forEach(function(b){ b.onclick=function(){ challengeEditor(null, b.getAttribute('data-newch')); }; });
    document.querySelectorAll('[data-edch]').forEach(function(b){ b.onclick=function(){ challengeEditor(DB.byId(DB.get().challenges,b.getAttribute('data-edch'))); }; });
    document.querySelectorAll('[data-togch]').forEach(function(b){ b.onclick=function(){
      var db=DB.get(); var ch=DB.byId(db.challenges,b.getAttribute('data-togch')); if(!ch) return;
      ch.status=(ch.status==='published')?'draft':'published'; ch.updatedAt=Date.now();
      DB.save(db); App.render(); UI.toast(ch.status==='published'?'已发布给推送范围内的学生':'已停用');
    }; });
    document.querySelectorAll('[data-delch]').forEach(function(b){ b.onclick=function(){
      if(!confirm('确定删除这个关卡？学生的闯关记录会保留。')) return;
      var db=DB.get(); var id=b.getAttribute('data-delch');
      db.challenges=db.challenges.filter(function(c){return c.id!==id;});
      DB.save(db); App.render(); UI.toast('已删除');
    }; });
  }

  function challengeEditor(ch, presetUnit){
    if(!global.Challenge){ UI.toast('闯关引擎未加载'); return; }
    var db=DB.get();
    var units=chUnits(db);
    if(!units.length){ UI.toast('请先添加单元'); return; }
    var c = ch ? JSON.parse(JSON.stringify(ch)) : Challenge.blankChallenge(presetUnit||units[0].id, (Challenge.unitById(db,presetUnit||units[0].id)||{}).name);
    if(!c.title){ var u0=Challenge.unitById(db,c.unitId); c.title=(u0?u0.name:'数学')+' · '+(Challenge.DIFFS[c.difficulty]||Challenge.DIFFS.easy).label+'关'; }
    var diffOpts=Challenge.DIFF_ORDER.map(function(k){ var d=Challenge.DIFFS[k]; return '<option value="'+k+'"'+(c.difficulty===k?' selected':'')+'>'+d.icon+' '+d.label+'</option>'; }).join('');
    /* 班级选择器：点击切换班级，学生区联动刷新 */
    var myCls=global.Challenge?Challenge.classesOfTeacher(db,App.user.id):(db.classes||[]);
    var clsRows=myCls.map(function(x){
      var n=(global.Challenge?Challenge.studentsOfClass(db,x.id):studentsOf(x,db)).length;
      return '<div class="ce-classrow" data-cls="'+x.id+'">'+
        '<span class="ce-cls-main"><b>'+UI.esc(x.name)+'</b>'+
        '<span class="muted" style="font-size:11px">（'+n+' 人 · ID:'+x.id.slice(-6)+'）</span></span>'+
        '<label class="ce-cls-pick" onclick="event.stopPropagation()"><input type="checkbox" class="ce-cls" value="'+x.id+'"'+(c.classIds.indexOf(x.id)>-1?' checked':'')+'> 推送</label>'+
      '</div>';
    }).join('')||'<div class="muted">暂无班级</div>';

    var bankBox='<div class="muted">该单元在「教师知识库」中还没有打了单元标签的题目。可先到题库页给题目打标签，或直接用自动生成。</div>';

    var body=
      '<div class="imp-field">单元<select id="ce-unit">'+chUnitOptions(db,c.unitId)+'</select></div>'+
      '<div class="imp-field">关卡标题<input id="ce-title" value="'+UI.esc(c.title||'')+'" placeholder="如：分数乘法 · 挑战赛"></div>'+
      '<div class="row wrap">'+
        '<div class="imp-field" style="flex:1">难度<select id="ce-diff">'+diffOpts+'</select></div>'+
        '<div class="imp-field" style="flex:1">题量<input id="ce-count" type="number" min="3" max="20" value="'+(c.qCount||8)+'"></div>'+
        '<div class="imp-field" style="flex:1">限时(秒，0=不限)<input id="ce-time" type="number" min="0" max="1800" value="'+(c.timeLimit||0)+'"></div>'+
      '</div>'+
      '<div class="imp-field">题目来源<select id="ce-src">'+
        '<option value="auto">按知识点自动生成（推荐）</option>'+
        '<option value="bank">从我的题库选题（按所选单元）</option></select></div>'+
      '<div id="ce-bank" style="display:none">'+bankBox+'</div>'+
      '<div class="imp-field">推送范围</div>'+
      '<label class="ce-chk"><input type="checkbox" id="ce-all"'+((!c.classIds.length&&!c.studentIds.length)?' checked':'')+'> 面向全部学生</label>'+
      '<div class="muted" style="font-size:12px;margin-bottom:4px">① 先点选一个班级查看学生　② 勾选「推送」= 整班纳入　③ 下方可单独勾选学生</div>'+
      '<div class="ce-classbar" id="ce-classes">'+clsRows+'</div>'+
      '<div class="ce-scope" id="ce-stu-box"><div class="muted">正在加载班级学生…</div></div>';

    UI.modal({title:(ch?'编辑关卡':'新建关卡'), body:body, actions:[
      {label:'取消',cls:''},
      {label:'保存并发布',cls:'btn-primary',onClick:function(cb){
        var u=(document.getElementById('ce-unit')||{}).value||c.unitId;
        var un=Challenge.unitById(db,u);
        c.unitId=u; c.unitName=un?un.name:(c.unitName||'');
        c.title=(document.getElementById('ce-title').value||'').trim()||(un?un.name:'数学闯关');
        c.difficulty=(document.getElementById('ce-diff')||{}).value||'easy';
        c.qCount=Math.max(3,Math.min(20,parseInt((document.getElementById('ce-count')||{}).value,10)||8));
        c.timeLimit=Math.max(0,parseInt((document.getElementById('ce-time')||{}).value,10)||0);
        var all=(document.getElementById('ce-all')||{}).checked;
        var clsIds=[]; document.querySelectorAll('.ce-cls').forEach(function(x){ if(x.checked) clsIds.push(x.value); });
        var stuIds=[]; document.querySelectorAll('.ce-stu').forEach(function(x){ if(x.checked) stuIds.push(x.value); });
        c.classIds=all?[]:clsIds; c.studentIds=all?[]:stuIds;
        var qIds=[]; document.querySelectorAll('.ce-q').forEach(function(x){ if(x.checked) qIds.push(x.value); });
        c.questionIds=qIds;
        c.kps=Challenge.kpsOf(c.unitId).map(function(k){return k.name;});
        // 关卡内容有变动 → 清空旧题目快照，下次挑战按新配置重新生成
        c.questions=null; c.questionsAt=0;
        c.status='published'; c.updatedAt=Date.now();
        var db2=DB.get(); db2.challenges=db2.challenges||[];
        if(ch){
          for(var i=0;i<db2.challenges.length;i++) if(db2.challenges[i].id===c.id){ db2.challenges[i]=c; break; }
        } else {
          c.id=DB.uid('ch'); c.createdAt=Date.now(); db2.challenges.push(c);
        }
        DB.save(db2); cb(); App.render();
        UI.toast('关卡已发布：'+c.title);
      }}
    ]});
    // 题目来源切换 + 按单元刷新可选题
    function refreshBank(){
      var u=(document.getElementById('ce-unit')||{}).value||c.unitId;
      var list=(db.questionBank||[]).filter(function(q){ return q.unit===u; });
      var box=document.getElementById('ce-bank'); if(!box) return;
      if(!list.length){ box.innerHTML='<div class="muted">该单元在「教师知识库」中还没有打了单元标签的题目。可先到题库页给题目打标签，或直接使用自动生成。</div>'; return; }
      box.innerHTML='<div class="muted">勾选要用的题目（不勾选则按知识点自动生成）</div>'+list.map(function(q){
        return '<label class="ce-chk"><input type="checkbox" class="ce-q" value="'+q.id+'"'+(c.questionIds.indexOf(q.id)>-1?' checked':'')+'> '+
          UI.esc((q.stem||'').slice(0,42))+' <span class="muted">('+UI.esc(q.kp||'')+')</span></label>';
      }).join('');
    }
    var su=document.getElementById('ce-src');
    if(su) su.onchange=function(){ var b=document.getElementById('ce-bank'); if(b) b.style.display=(su.value==='bank')?'block':'none'; if(su.value==='bank') refreshBank(); };
    var un=document.getElementById('ce-unit');
    if(un) un.onchange=refreshBank;

    /* ---------- 班级 ↔ 学生联动 ---------- */
    var curCls=(c.classIds&&c.classIds.length)?c.classIds[0]:(myCls.length?myCls[0].id:'');
    var pickedStu={};
    (c.studentIds||[]).forEach(function(id){ pickedStu[id]=1; });

    function renderStudents(){
      var box=document.getElementById('ce-stu-box'); if(!box) return;
      var cls=DB.byId(db.classes,curCls);
      if(!cls){ box.innerHTML='<div class="muted">请先在上面点选一个班级</div>'; return; }
      var list=global.Challenge?Challenge.studentsOfClass(db,curCls):studentsOf(cls,db);
      box.innerHTML='<div class="ce-stu-head">「'+UI.esc(cls.name)+'」的学生（'+list.length+' 人）'+
        '<span class="muted" style="font-size:11px">切换班级会清空已勾选学生</span></div>'+
        (list.length? list.map(function(s){
          return '<label class="ce-chk"><input type="checkbox" class="ce-stu" value="'+s.id+'"'+(pickedStu[s.id]?' checked':'')+'> '+
            UI.esc(s.name)+(s.studentNo?'<span class="muted" style="font-size:11px"> '+UI.esc(s.studentNo)+'</span>':'')+'</label>';
        }).join('') : '<div class="muted">该班暂无学生</div>');
    }
    function selectClass(id){
      curCls=id;
      pickedStu={};   // 切换班级 → 清除上一班级的学生勾选
      document.querySelectorAll('.ce-classrow').forEach(function(r){
        r.classList.toggle('active', r.getAttribute('data-cls')===id);
      });
      renderStudents();
    }
    document.querySelectorAll('.ce-classrow').forEach(function(r){
      r.onclick=function(){ selectClass(r.getAttribute('data-cls')); };
    });
    var allBox=document.getElementById('ce-all');
    if(allBox) allBox.onchange=function(){
      var on=allBox.checked;
      document.querySelectorAll('.ce-cls').forEach(function(x){ x.disabled=on; });
      var cb=document.getElementById('ce-classes'); if(cb) cb.classList.toggle('ce-disabled',on);
      var sb=document.getElementById('ce-stu-box'); if(sb) sb.classList.toggle('ce-disabled',on);
    };
    selectClass(curCls);
  }

  /* ---------- 统一核对入库弹窗（所有上传方式共用） ---------- */
  function importRows(items){
    return items.map(function(q,i){
      return '<div class="q imp-row" data-imp="'+i+'">'+
        '<div class="row wrap"><span class="tag">'+(i+1)+'</span>'+
        '<select class="imp-type" data-i="'+i+'">'+['选择','判断','填空','竖式','口算','应用题'].map(function(t){return '<option'+(t===q.type?' selected':'')+'>'+t+'</option>';}).join('')+'</select>'+
        '<input class="imp-kp" data-i="'+i+'" list="imp-kplist" value="'+UI.esc(q.kp||'')+'" placeholder="知识点" style="flex:1">'+
        '<button class="btn btn-sm btn-danger imp-del" data-i="'+i+'">删</button></div>'+
        (q.img?'<img class="imp-thumb" src="'+q.img+'" alt="题目图片">':'')+
        '<textarea class="imp-stem" data-i="'+i+'" rows="2" placeholder="题干">'+UI.esc(q.stem||'')+'</textarea>'+
        (q.options?'<div class="muted imp-opt">选项：'+q.options.map(function(o,j){return 'ABCD'[j]+'. '+UI.esc(o);}).join('　')+'</div>':'')+
        (q.analysis&&q.analysis.solution?'<div class="imp-ai-note" style="margin:4px 0">📖 AI 解析：'+UI.esc(q.analysis.solution)+(q.analysis.errorCause?' ｜ 常见错因：'+UI.esc(q.analysis.errorCause):'')+'</div>':'')+
        '<div class="row"><input class="imp-ans" data-i="'+i+'" value="'+UI.esc(q.answer||'')+'" placeholder="标准答案" style="flex:1">'+
        '<input class="imp-grade" data-i="'+i+'" type="number" min="1" max="6" value="'+(q.grade||3)+'" style="width:60px"></div></div>';
    }).join('')+'<datalist id="imp-kplist">'+kpOptions()+'</datalist>';
  }
  function collectImportRows(items){
    var out=[];
    items.forEach(function(q,i){
      var stemEl=document.querySelector('.imp-stem[data-i="'+i+'"]');
      if(!stemEl) return;
      var val=function(cls,def){ var e=document.querySelector('.'+cls+'[data-i="'+i+'"]'); return e ? e.value : def; };
      out.push({ stem:stemEl.value.trim(), answer:val('imp-ans','').trim(),
        type:val('imp-type','填空'), kp:val('imp-kp','').trim()||'综合应用',
        grade:+val('imp-grade',3)||3, options:q.options||null, img:q.img||null, source:q.source||'教师上传',
        analysis:q.analysis||null, aiConfidence:q.aiConfidence||null, aiNote:q.aiNote||null });
    });
    return out;
  }
  function confirmImport(list, title){
    if(!list || !list.length){ UI.toast('没有解析到有效题目，请检查内容格式'); return; }
    var d=global.Import.dedupe(list, DB.get().questionBank);
    if(!d.list.length){ UI.toast('这些题已在题库中（跳过重复 '+d.skipped+' 题）'); return; }
    var items=d.list.map(function(q){ return Object.assign({},q); });
    var body='<div class="muted imp-tip">共解析 '+list.length+' 题，去重后 '+items.length+' 题'+(d.skipped?'（跳过重复 '+d.skipped+' 题）':'')+'。请核对后入库：</div>'+
      '<div id="imp-list">'+importRows(items)+'</div>';
    UI.modal({ title:title||'核对导入题目', body:body, actions:[
      {label:'取消',cls:'',onClick:function(c){c();}},
      {label:'确认入库（'+items.length+'题）',cls:'btn-primary',onClick:async function(c){
        var list2=collectImportRows(items).filter(function(q){ return !!q.stem; });
        if(!list2.length){ UI.toast('没有可入库的题目'); return; }
        var r=await global.Import.addQuestions(list2);
        var noAns=list2.filter(function(q){ return !q.answer; }).length;
        UI.toast((r.sync&&r.sync.ok?'已入库 '+r.added.length+' 题并同步云端':'已入库 '+r.added.length+' 题到本机，云端同步失败请点 🔄 重试')+(noAns?'（'+noAns+'题待补答案）':''), r.sync&&r.sync.ok?2800:6000);
        c(); App.render();
      }}
    ]});
    document.querySelectorAll('.imp-del').forEach(function(b){
      b.onclick=function(){ var row=document.querySelector('.imp-row[data-imp="'+b.getAttribute('data-i')+'"]'); if(row) row.remove(); };
    });
  }

  /* ---------- 四种上传方式 ---------- */
  function bulkPaste(){
    var body='<div class="row wrap"><label>默认年级<select id="bp-grade">'+[1,2,3,4,5,6].map(function(g){return '<option value="'+g+'">'+g+'年级</option>';}).join('')+'</select></label>'+
      '<label style="flex:1">默认知识点<select id="bp-kp"><option value="">自动识别</option>'+kpOptions()+'</select></label></div>'+
      '<div class="muted imp-tip">按题号分行；用「答案：」标答案，A./B./C./D. 标选项。自动识别题型与知识点。</div>'+
      '<textarea id="bp-text" rows="9" placeholder="1. 一个长方形长5厘米、宽3厘米，面积是多少平方厘米？&#10;答案：15平方厘米&#10;&#10;2. 23×4=&#10;A. 82  B. 92  C. 72&#10;答案：B"></textarea>';
    UI.modal({ title:'📋 批量粘贴习题', body:body, actions:[
      {label:'取消',cls:'',onClick:function(c){c();}},
      {label:'解析并核对',cls:'btn-primary',onClick:function(c){
        var qs=global.Import.parseText(document.getElementById('bp-text').value,
          { grade:+document.getElementById('bp-grade').value, kp:document.getElementById('bp-kp').value||null });
        c(); confirmImport(qs,'批量粘贴 · 核对题目');
      }}
    ]});
  }
  function importTable(){
    var body='<div class="muted imp-tip">可直接粘贴 Excel 复制的表格（表头：题干、答案、题型、知识点、年级、选项），或选 .csv/.tsv 文件。若中文乱码，请从 Excel 直接复制粘贴。</div>'+
      '<label class="btn imp-file-btn">📁 选择 CSV / TSV 文件<input type="file" id="it-file" accept=".csv,.tsv,.txt" hidden></label>'+
      '<div id="it-fname" class="muted imp-tip"></div>'+
      '<textarea id="it-text" rows="8" placeholder="题干&#9;答案&#9;题型&#9;知识点&#9;年级&#10;一个长方形长5厘米、宽3厘米，面积是多少？&#9;15平方厘米&#9;应用题&#9;长方形正方形面积&#9;3"></textarea>';
    UI.modal({ title:'📊 表格导入习题', body:body, actions:[
      {label:'取消',cls:'',onClick:function(c){c();}},
      {label:'解析并核对',cls:'btn-primary',onClick:function(c){
        var qs=global.Import.parseTable(document.getElementById('it-text').value,{grade:3});
        c(); confirmImport(qs,'表格导入 · 核对题目');
      }}
    ]});
    document.getElementById('it-file').onchange=function(e){
      var f=e.target.files[0]; if(!f) return;
      var r=new FileReader(); r.onload=function(ev){
        document.getElementById('it-text').value=ev.target.result;
        document.getElementById('it-fname').textContent='已读取：'+f.name;
      }; r.readAsText(f,'UTF-8');
    };
  }
  /* 免费联网取题（v2.26）：抓取公开习题网页并正则解析题目，不调用大模型、零 Token 费用 */
  function webFetch(){
    var body='<div class="row wrap"><label>默认年级<select id="wf-grade">'+
      [1,2,3,4,5,6].map(function(g){return '<option value="'+g+'">'+g+'年级</option>';}).join('')+'</select></label></div>'+
      '<div class="imp-field">公开习题网页地址<input id="wf-url" placeholder="https://example.com/exercises.html"></div>'+
      '<div class="muted imp-tip">粘贴公开习题网页链接，自动抓取题干与选项并识别题型、知识点；核对后入库。不调用 AI 模型，零 Token 费用。若网页需登录或动态加载，可打开链接复制题目后改用「批量粘贴」。</div>'+
      '<div id="wf-out"></div>';
    UI.modal({ title:'🌐 联网取题（免费）', body:body, actions:[
      {label:'取消',cls:'',onClick:function(c){c();}},
      {label:'抓取并核对',cls:'btn-primary',onClick:async function(c){
        var url=document.getElementById('wf-url').value.trim();
        if(!/^https?:\/\//i.test(url)){ UI.toast('请输入以 http:// 或 https:// 开头的网址'); return; }
        var out=document.getElementById('wf-out');
        out.innerHTML='<div class="imp-ai-note">🌐 正在抓取网页并解析题目…</div>';
        var res=await global.CloudSolve.fetchUrl(url, +document.getElementById('wf-grade').value);
        if(!res || !res.ok){
          out.innerHTML='<div class="imp-ai-note"><b>联网取题未成功：</b>'+UI.esc((res&&res.msg)||'未知原因')+
            '<div class="row" style="margin-top:8px"><button type="button" class="btn btn-sm" id="wf-open">🔗 打开链接</button>'+
            '<button type="button" class="btn btn-sm btn-primary" id="wf-paste">📋 转批量粘贴</button></div></div>';
          var ob=document.getElementById('wf-open'); if(ob) ob.onclick=function(){ window.open(url,'_blank'); };
          var pb=document.getElementById('wf-paste'); if(pb) pb.onclick=function(){ c(); bulkPaste(); };
          return;
        }
        c(); confirmImport(res.data.questions||[],'联网取题 · 核对题目');
      }}
    ]});
  }
  /* 图片附题（v2.26 免费模式）：图片仅作题目附件，对照图片手工录入题干与答案，不调用 AI 识图 */
  function uploadImage(file){
    global.Import.compressImage(file, 1600, 400).then(function(dataUrl){
      manualImageModal(dataUrl, '');
    }).catch(function(err){ UI.toast(err.message||'图片处理失败'); });
  }
  function manualImageModal(dataUrl, note){
    var body='<img class="imp-preview" src="'+dataUrl+'" alt="题目图片">'+
      (note?'<div class="imp-ai-note">'+UI.esc(note)+'</div>':'')+
      '<div class="muted imp-tip">图片仅作题目附件保存，不调用 AI 识图、不产生模型费用；请对照图片填写题干与答案。</div>'+
      '<div class="row wrap"><label>年级<select id="ui-grade">'+[1,2,3,4,5,6].map(function(g){return '<option value="'+g+'">'+g+'年级</option>';}).join('')+'</select></label>'+
      '<label style="flex:1">题型<select id="ui-type"><option value="">自动识别</option>'+['选择','判断','填空','竖式','口算','应用题'].map(function(t){return '<option>'+t+'</option>';}).join('')+'</select></label></div>'+
      '<div class="imp-field">知识点<input id="ui-kp" list="imp-kplist" placeholder="留空自动识别"></div>'+
      '<div class="imp-field">题干<textarea id="ui-stem" rows="3" placeholder="对照图片输入题干"></textarea></div>'+
      '<div class="imp-field">标准答案<input id="ui-ans" placeholder="答案"></div>'+
      '<datalist id="imp-kplist">'+kpOptions()+'</datalist>';
    UI.modal({ title:'📷 拍照/图片录入', body:body, actions:[
      {label:'取消',cls:'',onClick:function(c){c();}},
      {label:'保存题目',cls:'btn-primary',onClick:async function(c){
        var stem=document.getElementById('ui-stem').value.trim();
        if(!stem){ UI.toast('请先输入题干'); return; }
        var grade=+document.getElementById('ui-grade').value, ans=document.getElementById('ui-ans').value.trim();
        var q={ stem:stem, answer:ans, type:document.getElementById('ui-type').value||global.Import.detectType(stem,null,ans),
          kp:document.getElementById('ui-kp').value.trim()||global.Import.detectKP(stem,grade),
          grade:grade, img:dataUrl, source:'拍照上传' };
        var r=await global.Import.addQuestions([q]);
        UI.toast(r.sync&&r.sync.ok?'已入库并同步云端':'已存本机，云端同步失败请点 🔄 重试', 3000);
        c(); App.render();
      }}
    ]});
  }
  function searchBank(){
    var body='<input id="sb-q" style="width:100%" placeholder="输入题干关键词，搜自建题库">'+
      '<div id="sb-out" class="muted imp-tip">输入后自动匹配题库中的相似题</div>';
    var closeSearch=UI.modal({ title:'🔍 搜题（教师自建题库）', body:body,
      actions:[{label:'关闭',cls:'btn-primary',onClick:function(c){c();App.render();}}]});
    var inp=document.getElementById('sb-q');
    inp.oninput=function(){
      var v=inp.value.trim(), out=document.getElementById('sb-out');
      if(!v){ out.innerHTML='<span class="muted">输入后自动匹配题库中的相似题</span>'; return; }
      var hits=global.Import.findSimilar(v, DB.get().questionBank, 8);
      if(!hits.length){
        out.innerHTML='<p class="muted">题库暂无相似题，可用「联网取题 / 批量粘贴 / Excel 导入」把它加入知识库（均免费）。</p>'+
          '<div class="row"><button type="button" class="btn btn-sm btn-primary" id="sb-web">🌐 联网取题</button>'+
          '<button type="button" class="btn btn-sm" id="sb-paste">📋 批量粘贴</button></div>';
        var wb=document.getElementById('sb-web');
        if(wb) wb.onclick=function(){ closeSearch(); webFetch(); };
        var pb=document.getElementById('sb-paste');
        if(pb) pb.onclick=function(){ closeSearch(); bulkPaste(); };
        return;
      }
      out.innerHTML=hits.map(function(h,i){
        var q=h.q;
        return '<div class="q"><div class="q-meta"><span class="tag">匹配度 '+Math.round(h.score*100)+'%</span><span class="tag">'+UI.esc(q.type)+'</span><span class="tag">'+UI.esc(q.kp)+'</span></div>'+
          '<div>'+(q.img?'<img class="imp-thumb" src="'+q.img+'" alt="题目图片">':'')+UI.esc(q.stem)+
          (q.options?'<div class="muted">'+q.options.map(function(o,j){return 'ABCD'[j]+'. '+UI.esc(o);}).join('　')+'</div>':'')+
          '<div style="margin-top:6px">标准答案：<b>'+UI.esc(q.answer)+'</b></div></div>'+
          '<div class="row" style="margin-top:6px">'+
          '<button class="btn btn-sm" data-sbpick="'+q.id+'">选入作业</button>'+
          '<button class="btn btn-sm" data-sbana="'+i+'">📖 文字解析</button></div></div>';
      }).join('');
      out.querySelectorAll('[data-sbpick]').forEach(function(b){
        b.onclick=function(){ var id=b.getAttribute('data-sbpick'); if(bankSel.indexOf(id)<0) bankSel.push(id); UI.toast('已选入作业，共'+bankSel.length+'题'); };
      });
      out.querySelectorAll('[data-sbana]').forEach(function(b){
        b.onclick=function(){ var q=hits[+b.getAttribute('data-sbana')].q; closeSearch();
          if(global.Analysis) global.Analysis.modal(q,{errorType:'',reason:'',type:q.type,kp:q.kp,answer:q.answer}); };
      });
    };
    setTimeout(function(){ inp.focus(); },50);
  }
  function aiGen(){
    var kps=uniqueKP();
    var body='年级 <select id="ag-grade">'+[1,2,3,4,5,6].map(function(g){return '<option value="'+g+'">'+g+'年级</option>';}).join('')+'</select> '+
      '知识点 <select id="ag-kp">'+kps.map(function(k){return '<option value="'+k+'">'+k+'</option>';}).join('')+'</select> '+
      '数量 <input id="ag-n" type="number" min="1" max="10" value="5" style="width:70px"><br><br><div id="ag-out"></div>';
    UI.modal({ title:'📝 本地按知识点出题（免费）', body:body, actions:[
      {label:'生成',cls:'btn-primary',onClick:function(){ var g=+document.getElementById('ag-grade').value, k=document.getElementById('ag-kp').value, n=+document.getElementById('ag-n').value;
        var qs=AI.genByKP(g,k,n); var out=document.getElementById('ag-out');
        out.innerHTML=qs.map(function(q){return '<div class="q">'+q.stem+' = <b>'+q.answer+'</b> <button class="btn btn-sm" data-addq="1" onclick="window.__addQ(\''+encodeURIComponent(JSON.stringify(q))+'\')">加入题库</button></div>';}).join('');
      }},
      {label:'完成',cls:'',onClick:function(c){c();App.render();}}
    ]});
  }
  function kpAdd(){
    var kps=DB.KP;
    var body='<div style="max-height:50vh;overflow:auto">'+[1,2,3,4,5,6].map(function(g){
      return '<div style="margin:8px 0"><b>'+g+'年级</b><br>'+kps.filter(function(k){return k.grade===g;}).map(function(k){
        return '<button class="chip" data-addsample="'+encodeURIComponent(JSON.stringify({grade:g,kp:k.name,type:k.type}))+'">'+k.name+'</button>';
      }).join(' ');
    }).join('')+'</div></div>';
    UI.modal({ title:'按知识点添加', body:body, actions:[{label:'完成',cls:'btn-primary',onClick:function(c){c();App.render();}}]});
    document.querySelectorAll('[data-addsample]').forEach(function(x){ x.onclick=function(){
      var o=JSON.parse(decodeURIComponent(x.getAttribute('data-addsample'))); var m=DB.findKP(o.kp).make();
      var db=DB.get(); db.questionBank.push({id:DB.uid('q'),grade:o.grade,kp:o.kp,type:o.type,stem:m.q,answer:String(m.a),options:m.options||null}); DB.save(db); UI.toast('已加入：'+o.kp);
    }; });
  }
  function manualAdd(){
    var body='<div class="row wrap"><label>年级<input id="ma-g" type="number" min="1" max="6" value="3" style="width:70px"></label>'+
      '<label style="flex:1">题型<select id="ma-t"><option value="">自动识别</option>'+['选择','判断','填空','竖式','口算','应用题'].map(function(t){return '<option>'+t+'</option>';}).join('')+'</select></label></div>'+
      '<div class="imp-field">知识点<input id="ma-kp" list="imp-kplist" placeholder="留空自动识别"></div>'+
      '<div class="imp-field">题干<textarea id="ma-stem" rows="3" placeholder="输入题干，题型与知识点会自动建议"></textarea></div>'+
      '<div class="imp-field">标准答案<input id="ma-a"></div>'+
      '<div class="imp-field">选项（选择题用，逗号分隔）<input id="ma-o"></div>'+
      '<div class="imp-field">题目图片（可选）<label class="btn btn-sm imp-file-btn">📷 添加图片<input type="file" id="ma-img" accept="image/*" hidden></label><span id="ma-img-tip" class="muted"></span></div>'+
      '<datalist id="imp-kplist">'+kpOptions()+'</datalist>';
    var imgData=null;
    UI.modal({ title:'✏️ 手工录入题目', body:body, actions:[
      {label:'取消',cls:''},{label:'保存',cls:'btn-primary',onClick:async function(c){
        var stem=document.getElementById('ma-stem').value.trim();
        if(!stem){ UI.toast('请填写题干'); return; }
        var grade=+document.getElementById('ma-g').value||3, ans=document.getElementById('ma-a').value.trim();
        var optRaw=document.getElementById('ma-o').value.trim();
        var options=optRaw?optRaw.split(/[,，|]/).map(function(s){return s.trim();}).filter(Boolean):null;
        var q={ id:DB.uid('q'), grade:grade,
          kp:document.getElementById('ma-kp').value.trim()||global.Import.detectKP(stem,grade),
          type:document.getElementById('ma-t').value||global.Import.detectType(stem,options,ans),
          stem:stem, answer:ans, options:options, img:imgData, source:'手工录入' };
        var db=DB.get(); db.questionBank.push(q);
        var sync=await DB.save(db);
        UI.toast(sync&&sync.ok?'已保存并同步云端':'已存本机，云端同步失败请点 🔄 重试', sync&&sync.ok?2200:6000);
        c(); App.render();
      }}
    ]});
    var fi=document.getElementById('ma-img');
    if(fi) fi.onchange=function(e){
      var f=e.target.files[0]; if(!f) return;
      global.Import.compressImage(f).then(function(d){ imgData=d; document.getElementById('ma-img-tip').textContent='已添加图片'; })
        .catch(function(err){ UI.toast(err.message||'图片处理失败'); });
    };
  }
  function publishHW(){
    if(!bankSel.length){ UI.toast('请先在题库中点“选入”题目'); return; }
    var db=DB.get(); var c=currentClass(); if(!c){ UI.toast('请先创建班级'); return; }
    var body='发布到：<b>'+UI.esc(c.name)+'</b><br><br>作业标题<input id="ph-title" value="AI分层练习"><br><br>类型<select id="ph-type"><option value="分层作业">分层作业（基础/提高/拓展）</option><option value="课堂练习">课堂练习</option></select><br><br><span class="muted">已选 '+bankSel.length+' 题，将作为基础层发布，可在学生端做分层练习。</span>';
    UI.modal({ title:'发布作业', body:body, actions:[
      {label:'取消',cls:''},{label:'发布',cls:'btn-primary',onClick:async function(c2){ var qs=bankSel.map(function(id){return DB.byId(db.questionBank,id);}).filter(Boolean).map(function(q){return {id:DB.uid('hq'),type:q.type,kp:q.kp,stem:q.stem,answer:q.answer,options:q.options,tier:'base'};});
        db.homework.push({id:DB.uid('hw'),classId:c.id,title:document.getElementById('ph-title').value,grade:c.grade,publishedAt:Date.now(),status:'published',questions:qs}); var sync=await DB.save(db); bankSel=[];
        UI.toast(sync&&sync.ok ? ('已发布到'+c.name) : ('⚠️ 本地已发布，云端同步失败：'+((sync&&sync.errMsg)||'请点顶部 🔄 同步重试')), sync&&sync.ok?2600:7000); c2(); App.go('#/teacher/home'); }}
    ]});
  }
  function uniqueKP(){ var s={}; DB.KP.forEach(function(k){ s[k.name]=1; }); return Object.keys(s); }

  /* ---------- 学情分析 ---------- */
  function analytics(){
    var c=currentClass(); if(!c) return noClass();
    var a=AI.classAnalytics(c.id); if(!a) return set(card('学情','无数据'));
    var perRows=a.perStudent.map(function(p){ return '<tr><td>'+UI.esc(p.stu.name)+'</td><td>'+(p.avg==null?'—':p.avg.toFixed(0)+'%')+'</td><td>'+points(p.stu.points)+'</td><td><button class="btn btn-sm" data-stu="'+p.stu.id+'">个人报告</button></td></tr>'; }).join('');
    var errRows=a.topErrors.map(function(e){ return '<tr><td>'+UI.esc(e.kp)+'</td><td><span class="pill err">'+e.n+' 次</span></td><td>'+UI.esc(AI.suggest(e.kp, errRate(e.kp, a)))+'</td></tr>'; }).join('');
    var html = card('📈 班级学情', grid4([
      stat(a.subCount,'批改份数'), stat(a.perStudent.length,'学生人数'),
      stat(avgAll(a),'班级均分%'), stat(a.topErrors.length?'有':'无','高频薄弱点')
    ])) +
    card('👤 学生成绩与积分', '<table><thead><tr><th>姓名</th><th>平均正确率</th><th>积分</th><th>操作</th></tr></thead><tbody>'+(perRows||'<tr><td colspan=4>暂无</td></tr>')+'</tbody></table>') +
    card('🔥 高频错误与 AI 教学建议', '<table><thead><tr><th>知识点</th><th>频次</th><th>建议</th></tr></thead><tbody>'+(errRows||'<tr><td colspan=3 class="muted">暂无错误数据</td></tr>')+'</tbody></table>');
    return set(html, function(){ document.querySelectorAll('[data-stu]').forEach(function(x){ x.onclick=function(){ stuReport(x.getAttribute('data-stu')); }; }); });
  }
  function errRate(kp,a){ var total=a.perStudent.length*2||1; var n=(a.topErrors.find(function(e){return e.kp===kp;})||{}).n||0; return n/total; }
  function avgAll(a){ var v=a.perStudent.filter(function(p){return p.avg!=null;}); if(!v.length) return '—'; return (v.reduce(function(s,p){return s+p.avg;},0)/v.length).toFixed(0); }
  function stuReport(stuId){
    var r=AI.studentReport(stuId);
    var subs=r.subs.slice(-6).reverse().map(function(s){ return '<div class="list-item"><div style="flex:1">作业得分 <b>'+s.score+'分</b><div class="muted">'+UI.fmtDate(s.submittedAt)+'</div></div></div>'; }).join('');
    var db=DB.get();
    var wbs=db.wrongBook.filter(function(w){return w.studentId===stuId;});
    var wrongSec = wbs.length ? ('<h3 style="margin-top:14px">错题与解析</h3>' + wbs.map(function(w){
        var q=AI.findQ(w.hwId,w.qid); var stem=q?q.stem:'(原题已归档)';
        var head = '<div class="q"><div class="q-meta"><span class="pill err">'+UI.esc(w.errorType)+'</span><span class="muted">'+UI.fmtDate(w.lastAt)+'</span></div>'+
          '<div>'+UI.esc(stem)+' <span class="muted">(答案：'+(q?q.answer:'')+')</span></div>'+
          (global.Analysis?('<div class="row" style="margin-top:6px">'+Analysis.toggleHTML(w)+'</div>'):'')+'</div>';
        return head;
      }).join('')) : '';
    var body='<p>姓名：<b>'+UI.esc(r.stu.name)+'</b> ｜ 积分：<b>'+r.points+'</b> ｜ 错题：<b>'+r.wrongCount+'</b> ｜ 平均正确率：<b>'+(r.avg==null?'—':r.avg.toFixed(0)+'%')+'</b></p><h3 style="margin-top:14px">最近作业</h3>'+(subs||'<p class="muted">暂无</p>')+wrongSec;
    UI.modal({ title:'学生个人报告', body:body, actions:[{label:'关闭',cls:'btn-primary'}] });
  }

  /* ---------- 小工具 ---------- */
  function set(html, after){ var v=document.getElementById('view'); v.innerHTML=html; if(after) after(); return html; }
  function card(t,b){ return '<div class="card"><h3>'+t+'</h3>'+b+'</div>'; }
  function grid4(arr){ return '<div class="grid grid-4">'+arr.join('')+'</div>'; }
  function stat(n,l){ return '<div class="stat"><div class="num">'+n+'</div><div class="lbl">'+l+'</div></div>'; }
  function btn(t,h){ return '<a class="btn btn-primary" href="'+h+'">'+t+'</a>'; }
  function points(n){ return '<span class="points-badge">⭐ '+n+'</span>'; }

  // 全局：AI生成弹窗内“加入题库”
  global.__addQ=function(enc){ var q=JSON.parse(decodeURIComponent(enc)); var db=DB.get(); db.questionBank.push({id:DB.uid('q'),grade:q.grade,kp:q.kp,type:q.type,stem:q.stem,answer:q.answer,options:q.options||null,source:'本地出题'}); DB.save(db); UI.toast('已加入题库并同步云端'); };

  global.Teacher = { render:render };
})(window);
