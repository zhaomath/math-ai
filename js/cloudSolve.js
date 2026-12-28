/* =========================================================
 * cloudSolve.js —— 云函数 solveQuestion 的前端调用层（v2.25）
 * 职责：
 *  1) 封装 CB.app.callFunction，调用云端「拍照识题 + 分步解题」与「作业作答识别」
 *  2) 密钥全在云端，前端零密钥；教师身份由云函数轻量校验
 *  3) 云函数未部署 / 云端未连接 / 超时等均给出中文提示并允许降级手工录入
 * ========================================================= */
(function (global) {
  'use strict';

  var FN = 'solveQuestion';
  var TIMEOUT = 55000; // 视觉模型推理较慢，云函数超时设 60s，前端留 5s 余量

  function available(){
    return !!(global.CB && CB.enabled && CB.app && typeof CB.app.callFunction === 'function');
  }
  function reason(){
    if(!global.CB || !CB.enabled) return '云端未连接（本机模式）';
    if(!CB.app || typeof CB.app.callFunction !== 'function') return '当前 SDK 不支持云函数调用';
    return '';
  }
  function friendlyErr(e){
    var raw = String((e && (e.message || e.errMsg || e.error)) || e || '');
    if(/FUNCTION_NOT_FOUND|function.*not.*found|未找到云函数|不存在/i.test(raw))
      return '云函数 solveQuestion 尚未部署：请先在 CloudBase 控制台部署该云函数，或改用手工录入';
    if(/model.*not.*found|not.*support|未开通/i.test(raw))
      return 'AI 模型未开通：请在 CloudBase 控制台 → AI+ → 模型管理中启用 hy4 或 deepseek-v4-pro';
    if(/timeout|超时|ETIMEDOUT/i.test(raw))
      return 'AI 识别超时，请裁剪图片后重试或手工录入';
    if(/limit|quota|额度|并发|429/i.test(raw))
      return 'AI 服务暂时繁忙或额度不足，请稍后再试';
    if(/permission|auth|鉴权/i.test(raw))
      return '云函数鉴权失败，请确认已开启匿名登录并重新部署云函数';
    return 'AI 识别失败：' + raw.slice(0, 120);
  }

  function call(data){
    return new Promise(function(resolve){
      if(!available()){
        resolve({ ok:false, code:503, msg:reason() + '，已自动切换为手工录入（功能正常，不是报错）' });
        return;
      }
      var done = false;
      var timer = setTimeout(function(){
        if(done) return;
        done = true;
        resolve({ ok:false, code:504, msg:'AI 识别超时，请重试或手工录入' });
      }, TIMEOUT);
      try {
        Promise.resolve(CB.app.callFunction({ name:FN, data:data })).then(function(res){
          if(done) return;
          done = true; clearTimeout(timer);
          var r = res && (res.result || res);
          resolve(r && typeof r === 'object' ? r : { ok:false, code:502, msg:'云函数返回格式异常' });
        }).catch(function(e){
          if(done) return;
          done = true; clearTimeout(timer);
          resolve({ ok:false, code:500, msg:friendlyErr(e) });
        });
      } catch(e) {
        if(done) return;
        done = true; clearTimeout(timer);
        resolve({ ok:false, code:500, msg:friendlyErr(e) });
      }
    });
  }

  function teacherId(){
    try { return (global.App && App.user && App.user.id) || ''; } catch(e){ return ''; }
  }
  function solve(opts){
    opts = opts || {};
    return call({
      image: opts.image || null,
      stem: opts.stem || '',
      grade: +opts.grade || 3,
      action: opts.action || 'solve',
      teacherId: teacherId()
    });
  }
  function gradeSheet(opts){
    opts = opts || {};
    return call({
      action: 'grade',
      image: opts.image || null,
      questions: opts.questions || [],
      teacherId: teacherId()
    });
  }

  global.CloudSolve = {
    FN:FN, available:available, reason:reason, friendlyErr:friendlyErr,
    call:call, solve:solve, gradeSheet:gradeSheet
  };
})(window);
