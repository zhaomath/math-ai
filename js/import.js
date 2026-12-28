/* =========================================================
 * import.js —— 教师习题导入与题库搜题引擎（v2.24）
 * 纯前端、零依赖，支持：
 *  1) 批量文字粘贴解析（题号/答案/选项/题型/知识点自动识别）
 *  2) CSV / Excel 复制的 TSV 表格导入（自动识别表头）
 *  3) 图片压缩（供题目附图，控制体积以免撑大云端同步文档）
 *  4) 题库相似题搜题（Bigram Dice + 关键词加权），命中即返回标准答案
 *  5) 结构化入库，questionBank 随 CloudBase 多端同步
 * 注：本阶段不调用外部 OCR/搜题 API；拍照识题由教师对照图片录入或核对，
 *     后续阶段②接入 CloudBase 云函数视觉模型后自动识别。
 * ========================================================= */
(function (global) {
  'use strict';

  /* ---------- 知识点关键词规则（与 db.js 的 18 个苏教版知识点对齐） ---------- */
  var KP_RULES = [
    { name:'20以内加减法', grade:1, kw:['20以内','十几','进位加','退位减','加几','减几'] },
    { name:'认识钟表', grade:1, kw:['钟表','时针','分针','秒针','几点','整时','半时'] },
    { name:'认识人民币', grade:1, kw:['人民币','元','角','分','买','价钱','找回'] },
    { name:'表内乘法', grade:2, kw:['乘法口诀','口诀','表内乘','几个几','×'] },
    { name:'表内除法', grade:2, kw:['表内除','平均分给','÷','除以','每份有','每份多少'] },
    { name:'长度单位', grade:2, kw:['厘米','米','分米','毫米','千米','长度','身高','铅笔长'] },
    { name:'两三位数乘一位数', grade:3, kw:['两三位数','三位数乘','两位数乘','乘一位数','×'] },
    { name:'长方形正方形面积', grade:3, kw:['长方形','正方形','面积','周长','边长'] },
    { name:'分数初步认识', grade:3, kw:['分数','几分之几','分之','分子','分母','平均分成','每份是'] },
    { name:'大数的认识', grade:4, kw:['大数','万','亿','读数','写数','数位','近似数'] },
    { name:'运算律', grade:4, kw:['运算律','交换律','结合律','分配律','简便计算','凑整'] },
    { name:'小数加减法', grade:4, kw:['小数加','小数减','小数点','元角分'] },
    { name:'小数乘除法', grade:5, kw:['小数乘','小数除','积的小数','商'] },
    { name:'多边形面积', grade:5, kw:['平行四边形','三角形','梯形','多边形','底','高','面积'] },
    { name:'因数与倍数', grade:5, kw:['因数','倍数','质数','合数','公倍数','公因数','奇数','偶数'] },
    { name:'分数乘除', grade:6, kw:['分数乘','分数除','倒数','约分','通分'] },
    { name:'圆的周长面积', grade:6, kw:['圆','半径','直径','周长','π','圆心'] },
    { name:'百分数', grade:6, kw:['百分数','百分之','%','折扣','成数','利率','税率'] }
  ];

  function clean(s){ return String(s==null?'':s).replace(/\uFEFF/g,'').replace(/\r\n?/g,'\n').trim(); }
  function norm(s){ return String(s==null?'':s).toLowerCase().replace(/[\s\u3000]+/g,''); }
  function normStrict(s){ return norm(s).replace(/[^\u4e00-\u9fa5a-z0-9]/g,''); }

  /* ---------- 题型自动识别 ---------- */
  function detectType(stem, options, answer){
    stem = clean(stem); answer = clean(answer);
    if((options && options.length>=2) || /(?:^|\s)[A-DＡ-Ｄ]\s*[.、．)）:：]/.test(stem)) return '选择';
    if(/判断|对吗|是否正确|对的打|错的打|下列说法正确的是|错误的说法/.test(stem)) return '判断';
    if(/^(对|错|正确|错误|√|×|是|否|T|F|true|false)$/i.test(answer)) return '判断';
    if(/____|___|（\s*）|\(\s*\)|□|括\s*号|填一填|在.*里填/.test(stem)) return '填空';
    if(/竖式|列式计算|笔算|计算下面各题/.test(stem)) return '竖式';
    if(/口算|直接写出得数|算一算/.test(stem)) return '口算';
    if(/^[-\d.+×÷*/=()（）\s]+$/.test(stem)) return '口算';
    return '应用题';
  }

  /* ---------- 知识点自动归类（命中数 + 年级加权） ---------- */
  function detectKP(stem, grade){
    stem = clean(stem); grade = +grade || 0;
    var best = null, bestScore = 0;
    KP_RULES.forEach(function(r){
      var hit = 0;
      r.kw.forEach(function(k){ if(stem.indexOf(k)>-1) hit += k.length>=2 ? 2 : 1; });
      if(!hit) return;
      var score = hit + (!grade || r.grade===grade ? 1 : 0);
      if(score > bestScore){ bestScore = score; best = r.name; }
    });
    return best || '综合应用';
  }

  /* ---------- 选项行解析：支持一行多项与多行选项 ---------- */
  function parseOptions(text){
    var lines = clean(text).split('\n');
    var optLines = [], rest = [];
    lines.forEach(function(line){
      if(/(?:^|[\s,，;；])([A-DＡ-Ｄ])\s*[.、．)）:：]/.test(line)) optLines.push(line);
      else rest.push(line);
    });
    if(!optLines.length) return { options:null, rest:rest.join('\n') };
    var joined = optLines.join(' ').replace(/([Ａ-Ｄ])/g,function(c){ return String.fromCharCode(c.charCodeAt(0)-65248); });
    var parts = joined.split(/(?:^|[\s,，;；])(?=[A-D]\s*[.、．)）:：])/);
    var map = {};
    parts.forEach(function(p){
      var m = p.trim().match(/^([A-D])\s*[.、．)）:：]\s*(.+)$/);
      if(m) map[m[1]] = m[2].trim();
    });
    var keys = ['A','B','C','D'].filter(function(k){ return map[k]!=null; });
    return { options: keys.length>=2 ? keys.map(function(k){ return map[k]; }) : null, rest:rest.join('\n') };
  }

  /* ---------- 答案行解析 ---------- */
  function parseAnswer(text){
    var lines = clean(text).split('\n'), ans = '', rest = [];
    lines.forEach(function(line){
      var m = line.match(/(?:^|\s)(?:【?参考答案】?|【?正确答案】?|【?答案】?|答)\s*[:：=]?\s*(.+)$/i);
      if(m && !ans){ ans = m[1].trim(); }
      else rest.push(line);
    });
    return { answer:ans, rest:rest.join('\n') };
  }

  /* ---------- 批量文字粘贴解析 ---------- */
  function parseText(text, opts){
    opts = opts || {};
    text = clean(text);
    if(!text) return [];
    // 按题号切块；无题号则按空行切块
    var re = /(?:^|\n)\s*(?:(\d{1,3})\s*[.、．)）]|[(（]\s*(\d{1,3})\s*[)）])/g;
    var blocks = [], matches = [], m;
    while((m = re.exec(text))!==null) matches.push({ start:m.index, num:m[1]||m[2], headLen:m[0].length });
    if(matches.length>=2 || (matches.length===1 && matches[0].start===0)){
      matches.forEach(function(x,i){
        var end = i+1<matches.length ? matches[i+1].start : text.length;
        var body = text.slice(x.start + x.headLen, end).trim();
        if(body) blocks.push(body);
      });
    } else {
      blocks = text.split(/\n\s*\n/).map(clean).filter(Boolean);
    }
    var out = [];
    blocks.forEach(function(b){
      var a = parseAnswer(b);
      var o = parseOptions(a.rest);
      var stem = clean(o.rest).replace(/\n+/g,' ');
      if(!stem) return;
      var type = opts.type || detectType(stem, o.options, a.answer);
      out.push({
        stem: stem,
        answer: a.answer || '',
        options: o.options,
        type: type,
        kp: opts.kp || detectKP(stem, opts.grade),
        grade: +opts.grade || 3,
        source: '批量粘贴'
      });
    });
    return out;
  }

  /* ---------- CSV / TSV 解析（兼容 Excel 复制粘贴与双引号转义） ---------- */
  function parseCSV(text, delim){
    text = clean(text);
    if(!text) return [];
    if(!delim){
      var first = text.split('\n')[0] || '';
      var c = (first.match(/\t/g)||[]).length, cm = (first.match(/,/g)||[]).length, sc = (first.match(/;/g)||[]).length;
      delim = c>=cm && c>=sc ? '\t' : (cm>=sc ? ',' : ';');
    }
    var rows = [], row = [], field = '', inQ = false;
    for(var i=0;i<text.length;i++){
      var ch = text[i];
      if(inQ){
        if(ch==='"'){ if(text[i+1]==='"'){ field+='"'; i++; } else inQ=false; }
        else field += ch;
      } else {
        if(ch==='"') inQ=true;
        else if(ch===delim){ row.push(field.trim()); field=''; }
        else if(ch==='\n'){ row.push(field.trim()); rows.push(row); row=[]; field=''; }
        else field += ch;
      }
    }
    field = field.replace(/\s+$/,''); row.push(field.trim()); rows.push(row);
    return rows.filter(function(r){ return r.some(function(x){ return x!==''; }); });
  }

  var COL_ALIAS = {
    stem:['题干','题目','问题','stem','question','content','试题'],
    answer:['答案','参考答案','正确答案','answer','key'],
    type:['题型','type'],
    kp:['知识点','知识点分类','kp','point','考点'],
    grade:['年级','grade'],
    options:['选项','options','choice'],
    img:['图片','附图','img','image'],
    source:['来源','source']
  };
  function colKey(header){
    var h = norm(header);
    for(var k in COL_ALIAS){ if(COL_ALIAS[k].some(function(a){ return h===norm(a); })) return k; }
    return null;
  }

  /* ---------- 表格导入：自动识别表头，无表头按 题干/答案/题型/知识点/年级 顺序 ---------- */
  function parseTable(text, opts){
    opts = opts || {};
    var rows = parseCSV(text);
    if(!rows.length) return [];
    var first = rows[0], map = {};
    first.forEach(function(h,i){ var k = colKey(h); if(k) map[k]=i; });
    var hasHeader = Object.keys(map).length>=2;
    var order = hasHeader ? map : { stem:0, answer:1, type:2, kp:3, grade:4, options:5 };
    var data = hasHeader ? rows.slice(1) : rows;
    var out = [];
    data.forEach(function(r){
      var stem = clean(r[order.stem]);
      if(!stem) return;
      var ans = order.answer!=null ? clean(r[order.answer]) : '';
      var type = order.type!=null ? clean(r[order.type]) : '';
      var kp = order.kp!=null ? clean(r[order.kp]) : '';
      var grade = order.grade!=null ? parseInt(r[order.grade],10) : NaN;
      var optRaw = order.options!=null ? clean(r[order.options]) : '';
      var options = null;
      if(optRaw){
        var parts = optRaw.split(/[|;；\n]/).map(clean).filter(Boolean);
        if(parts.length>=2){
          options = parts.map(function(p,i){
            return p.replace(/^[A-DＡ-Ｄ]\s*[.、．)）:：]\s*/,'').trim() || p;
          });
        }
      }
      if(['选择','判断','填空','竖式','口算','应用题'].indexOf(type)<0) type = detectType(stem, options, ans);
      out.push({
        stem: stem, answer: ans, options: options, type: type,
        kp: kp || detectKP(stem, isNaN(grade)?opts.grade:grade),
        grade: isNaN(grade) ? (+opts.grade || 3) : grade,
        img: order.img!=null ? (clean(r[order.img])||null) : null,
        source: '表格导入'
      });
    });
    return out;
  }

  /* ---------- 自动判断输入格式 ---------- */
  function parseAny(text, opts){
    text = clean(text);
    if(!text) return [];
    var rows = parseCSV(text);
    if(rows.length>=2 && rows[0].length>=2){
      var headerHit = rows[0].filter(function(h){ return !!colKey(h); }).length;
      if(headerHit>=2 || (hasDelim(text) && rows[0].length>=3)) return parseTable(text, opts);
    }
    return parseText(text, opts);
  }
  function hasDelim(text){ var f=text.split('\n')[0]||''; return /[\t,;]/.test(f); }

  /* ---------- 图片压缩（避免 base64 撑大云端 sync 文档） ---------- */
  function compressImage(file, maxSide, maxKB){
    maxSide = maxSide || 720; maxKB = maxKB || 100;
    return new Promise(function(resolve, reject){
      if(!file || !/^image\//.test(file.type)){ reject(new Error('请选择图片文件')); return; }
      var reader = new FileReader();
      reader.onerror = function(){ reject(new Error('读取图片失败')); };
      reader.onload = function(ev){
        var img = new Image();
        img.onerror = function(){ reject(new Error('图片格式无法解析')); };
        img.onload = function(){
          var w = img.width, h = img.height, scale = Math.min(1, maxSide/Math.max(w,h));
          var cw = Math.max(1, Math.round(w*scale)), ch = Math.max(1, Math.round(h*scale));
          var canvas = document.createElement('canvas');
          canvas.width = cw; canvas.height = ch;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,cw,ch);
          ctx.drawImage(img,0,0,cw,ch);
          var qs = [0.65,0.55,0.45,0.35], data = '';
          for(var i=0;i<qs.length;i++){
            data = canvas.toDataURL('image/jpeg', qs[i]);
            if(data.length <= maxKB*1024*1.34) break;
          }
          if(data.length > maxKB*1024*1.34){ reject(new Error('图片压缩后仍过大，请换一张更清晰的截图或裁剪后重试')); return; }
          resolve(data);
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ---------- Bigram Dice 相似度 ---------- */
  function bigrams(s){
    var r = {}, n = s.length;
    for(var i=0;i<n-1;i++){ var g=s.slice(i,i+2); r[g]=(r[g]||0)+1; }
    return r;
  }
  function dice(a,b){
    var A=bigrams(a), B=bigrams(b), keys=Object.keys(A), inter=0, total=0;
    keys.forEach(function(k){ total+=A[k]; if(B[k]) inter+=Math.min(A[k],B[k]); });
    Object.keys(B).forEach(function(k){ total+=B[k]; });
    return total ? 2*inter/total : 0;
  }
  function similarity(q1, q2){
    var a = normStrict(q1), b = normStrict(q2);
    if(!a || !b) return 0;
    if(a===b) return 1;
    var d = dice(a,b);
    // 完全包含关系给较大权重（题干多了 few 个字的情况）
    if(a.indexOf(b)>-1 || b.indexOf(a)>-1) d = Math.max(d, 0.82);
    return d;
  }

  /* ---------- 搜题：优先匹配教师自建题库 ---------- */
  function findSimilar(query, bank, limit){
    limit = limit || 8;
    var q = clean(query);
    if(!q) return [];
    var list = bank || (global.DB ? DB.get().questionBank : []);
    var out = [];
    list.forEach(function(item){
      var s = similarity(q, item.stem||'');
      if(s >= 0.24) out.push({ q:item, score:s });
    });
    out.sort(function(a,b){ return b.score - a.score; });
    return out.slice(0, limit);
  }

  /* ---------- 题干去重 + 批量入库 ---------- */
  function dedupe(list, bank){
    var seen = {};
    (bank||[]).forEach(function(q){ if(q && q.stem) seen[normStrict(q.stem)] = 1; });
    var out = [], skipped = 0;
    (list||[]).forEach(function(q){
      var k = normStrict(q.stem||'');
      if(!k || seen[k]){ skipped++; return; }
      seen[k] = 1; out.push(q);
    });
    return { list:out, skipped:skipped };
  }
  function addQuestions(list){
    var db = DB.get(), now = Date.now(), added = [];
    (list||[]).forEach(function(item){
      if(!item || !clean(item.stem)) return;
      var stem = clean(item.stem);
      var type = item.type || detectType(stem, item.options, item.answer);
      var grade = +item.grade || 3;
      var q = {
        id: DB.uid('q'), grade: grade,
        kp: item.kp || detectKP(stem, grade),
        type: type, stem: stem,
        answer: clean(item.answer),
        options: (item.options && item.options.length) ? item.options : null,
        img: item.img || null,
        source: item.source || '教师上传',
        analysis: item.analysis || null,
        aiConfidence: item.aiConfidence || null,
        createdAt: now
      };
      db.questionBank.push(q);
      added.push(q);
    });
    return DB.save(db).then(function(sync){ return { added:added, sync:sync }; });
  }

  global.Import = {
    KP_RULES:KP_RULES, clean:clean, norm:norm, normStrict:normStrict,
    detectType:detectType, detectKP:detectKP, parseOptions:parseOptions, parseAnswer:parseAnswer,
    parseText:parseText, parseCSV:parseCSV, parseTable:parseTable, parseAny:parseAny,
    compressImage:compressImage, similarity:similarity, findSimilar:findSimilar,
    dedupe:dedupe, addQuestions:addQuestions
  };
})(window);
