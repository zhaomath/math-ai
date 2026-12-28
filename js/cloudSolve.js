/* =========================================================
 * cloudSolve.js —— 免费联网取题调用层（v2.26）
 * 职责：
 *  1) 调用云函数 solveQuestion 的 action:'fetchUrl' 分支，抓取公开习题网页并解析题目
 *  2) 纯网页抓取 + 正则解析，不调用任何大模型，不消耗 Token 点（零模型费用）
 *  3) 云函数未部署 / 网页不可访问 / 超时等均给出中文提示并引导「复制后批量粘贴」
 * ========================================================= */
(function (global) {
  'use strict';

  var FN = 'solveQuestion';
  var TIMEOUT = 20000;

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
    var code = String((e && (e.code || e.errCode)) || '');
    var all = raw + ' ' + code;
    var tail = code ? '（原始码：' + code + '）' : '';
    if(/EXCEED_AUTHORITY/i.test(all))
      return '云函数安全规则未放行当前身份：请到 CloudBase 控制台【云函数 → 权限控制】，把 invoke 规则改为 "auth != null"（允许所有已登录用户调用）' + tail;
    if(/PERMISSION_DENIED|unauthorized|not authorized|insufficient/i.test(all))
      return '云函数调用权限不足：请到 CloudBase 控制台【云函数 → 权限控制】确认 invoke 规则为 "auth != null"' + tail;
    if(/FUNCTION_NOT_FOUND|function.*not.*found|未找到云函数|不存在/i.test(raw))
      return '云函数 solveQuestion 尚未部署：可在控制台部署后使用联网取题，或直接复制网页题目用「批量粘贴」（同样免费）' + tail;
    if(/timeout|超时|ETIMEDOUT/i.test(raw))
      return '抓取网页超时，请稍后重试或复制题目用「批量粘贴」' + tail;
    if(/limit|quota|额度|429/i.test(raw))
      return '云端调用暂时繁忙，请稍后再试' + tail;
    if(/permission|auth|鉴权/i.test(all))
      return '云函数鉴权失败，请确认已开启匿名登录' + tail;
    return '联网取题失败：' + raw.slice(0, 120) + tail;
  }

  function call(data){
    return new Promise(function(resolve){
      if(!available()){
        resolve({ ok:false, code:503, msg:reason() + '，可复制网页题目用「批量粘贴」导入（免费）' });
        return;
      }
      var done = false;
      var timer = setTimeout(function(){
        if(done) return;
        done = true;
        resolve({ ok:false, code:504, msg:'抓取网页超时，请重试或改用「批量粘贴」' });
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
  /* 免费联网取题：只传 url + grade，绝不调用 AI 模型 */
  function fetchUrl(url, grade){
    return call({
      action: 'fetchUrl',
      url: String(url || '').trim(),
      grade: +grade || 3,
      teacherId: teacherId()
    });
  }

  global.CloudSolve = {
    FN:FN, available:available, reason:reason, friendlyErr:friendlyErr,
    call:call, fetchUrl:fetchUrl
  };
})(window);
