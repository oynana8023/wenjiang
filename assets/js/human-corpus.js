/* 文匠 AI — 人类写法库 v1
   ----------------------------------------------------------------------------
   不是“金句库”，也不是让模型照抄的范文。它做三件事：
   1. 给场景配情绪、句长、标点和修辞边界；
   2. 给扩写/缩写/简写提供可执行的手法，而不是“多写点”；
   3. 用 localStorage 记录哪种写法被用过、被复制、被重写，
      让下一次的提示词避开刚用过的套路。 */
window.WJHuman = (function () {
  'use strict';

  var MEM_KEY = 'wj_human_memory_v1';
  var VERSION = '1.0.0';

  /* ---------------- 场景：什么内容该用什么情绪 ---------------- */
  var SCENES = {
    tech: {
      name: '科技', emotion: '冷静、克制、带一点审慎',
      avoid: '颠覆、革命、炸裂、遥遥领先、王炸',
      want: '把参数翻译成体验，把发布会的词翻译成代价'
    },
    finance: {
      name: '财经', emotion: '克制、算账、不替人激动',
      avoid: '暴涨、暴跌、血亏、暴富、稳赚',
      want: '把数字落到成本、现金流和普通人的选择上'
    },
    workplace: {
      name: '职场', emotion: '清醒、略带疲惫、不灌鸡汤',
      avoid: '逆袭、感恩、狼性、执行力拉满',
      want: '写具体的会议、通勤、汇报和留人成本'
    },
    life: {
      name: '生活', emotion: '松弛、具体、第一人称',
      avoid: '治愈、必买、封神、绝绝子',
      want: '写使用场景、手感和那点小麻烦'
    },
    health: {
      name: '健康', emotion: '温和、谨慎、有边界',
      avoid: '根治、神效、包好、零风险',
      want: '写可执行的小步骤，不替医生下结论'
    },
    education: {
      name: '教育', emotion: '耐心、具体、不制造焦虑',
      avoid: '鸡娃、弯道超车、不输在起跑线',
      want: '写孩子卡住的那一步，而不是喊口号'
    },
    entertainment: {
      name: '娱乐', emotion: '轻快、有梗、但不拉踩',
      avoid: '封神、塌房、吊打、秒杀',
      want: '写作品里真正留下来的东西'
    },
    auto: {
      name: '汽车', emotion: '实测、直接、重细节',
      avoid: '吊打、秒杀、公路坦克',
      want: '写日常驾驶和长期使用的代价'
    },
    general: {
      name: '通用', emotion: '平实、有判断、不端着',
      avoid: '赋能、闭环、抓手、颗粒度',
      want: '先给判断，再给事实，最后说边界'
    }
  };

  var TONES = {
    warm: { name: '温和', rule: '少用反问，多用短句和具体细节；不要每段都抒情' },
    light: { name: '轻快', rule: '可以有口语插入，但一篇最多一次；不要硬玩梗' },
    cool: { name: '冷静', rule: '少形容词，多动词和数字；判断要能被事实接住' },
    sharp: { name: '犀利', rule: '可以短句、反问，但不嘲讽具体的人；锋利要对准问题' }
  };

  /* ---------------- 修辞：什么时候用，什么时候别用 ---------------- */
  var DEVICES = [
    { id: 'contrast', name: '对比', how: '用“不是……而是……”把两个真实端点摆开', avoid: '两个端点必须都来自素材，不能为了对仗硬造' },
    { id: 'question', name: '反问', how: '在转折处问一句，紧接着自己回答', avoid: '一段最多一个，结尾不要连问' },
    { id: 'metaphor', name: '比喻', how: '拿日常经验解释陌生机制，本体要具体', avoid: '不拿新闻当事人开玩笑，不用烂比喻' },
    { id: 'parallel', name: '排比', how: '三项以内，长度接近，用来收束', avoid: '短平台不用，超过三项就像 PPT' },
    { id: 'zoom', name: '具象化', how: '把抽象数字落到一个具体场景或动作', avoid: '只做场景描述，不新增换算出来的事实' },
    { id: 'dash', name: '破折号停顿', how: '在解释前停一下，让读者喘口气', avoid: '一篇最多一处，不能当万能连接符' },
    { id: 'understate', name: '克制陈述', how: '把大词换成小词，把结论说小一点', avoid: '不要把所有判断都写成“或许”' },
    { id: 'echo', name: '回扣开头', how: '结尾回到开头那个具体物件或场景', avoid: '不要重复开头原句，换一个动作收' }
  ];

  /* ---------------- 断句/标点：每个平台的人怎么写 ---------------- */
  var RHYTHM = {
    toutiao: { mean: 22, max: 38, para: [1, 3], semi: false, dash: 1, q: 1, bullet: false },
    baijia: { mean: 24, max: 42, para: [2, 4], semi: true, dash: 1, q: 1, bullet: false },
    wechat: { mean: 26, max: 48, para: [1, 3], semi: true, dash: 1, q: 1, bullet: false },
    xhs: { mean: 14, max: 28, para: [1, 1], semi: false, dash: 0, q: 1, bullet: true },
    douyin: { mean: 12, max: 24, para: [1, 1], semi: false, dash: 0, q: 1, bullet: false },
    zhihu: { mean: 26, max: 44, para: [2, 4], semi: true, dash: 1, q: 1, bullet: false },
    coolapk: { mean: 18, max: 32, para: [1, 2], semi: false, dash: 0, q: 1, bullet: true },
    bee: { mean: 16, max: 30, para: [1, 2], semi: false, dash: 0, q: 1, bullet: false },
    bili: { mean: 22, max: 40, para: [2, 3], semi: true, dash: 1, q: 1, bullet: false },
    weibo: { mean: 18, max: 30, para: [1, 1], semi: false, dash: 0, q: 1, bullet: false }
  };

  /* ---------------- 语感样本：只学节奏，不照抄 ----------------
     每条都是独立写的短句，不带具体新闻事实，避免把样本事实带进稿子。 */
  var SAMPLES = [
    { id: 't1', scene: 'tech', tone: 'cool', device: 'contrast', text: '参数表只能说明它做到了什么，说明不了它在谁手里好用。' },
    { id: 't2', scene: 'tech', tone: 'cool', device: 'zoom', text: '真正拉开差距的，往往不是发布会上的那串数字，而是半年后的故障率。' },
    { id: 't3', scene: 'finance', tone: 'cool', device: 'contrast', text: '便宜不等于划算。把房租、人工和损耗摊进去，很多低价生意其实是在替房东和平台打工。' },
    { id: 't4', scene: 'finance', tone: 'sharp', device: 'echo', text: '一门生意能不能成立，不看最忙的那天，看最淡的那天。' },
    { id: 't5', scene: 'workplace', tone: 'cool', device: 'contrast', text: '远程办公退潮，不是因为大家不想在家，而是因为没人能替新人解释那些没写进文档的规矩。' },
    { id: 't6', scene: 'workplace', tone: 'sharp', device: 'question', text: '会议越多，越说明决定没有在会议上被做出来。你说这是协作，还是拖延？' },
    { id: 't7', scene: 'life', tone: 'warm', device: 'zoom', text: '贵不贵，要看它替你省下了什么；如果只是多了一个要充电的设备，那叫添麻烦。' },
    { id: 't8', scene: 'life', tone: 'light', device: 'metaphor', text: '养宠的账单像滚雪球，开始只是多一袋粮，后来多了一整柜“它可能会用上”的东西。' },
    { id: 't9', scene: 'health', tone: 'warm', device: 'understate', text: '睡得着，比睡得多更重要。先把作息固定下来，再谈补品。' },
    { id: 't10', scene: 'health', tone: 'cool', device: 'contrast', text: '体检报告上的箭头不等于病，但它至少提醒你，身体已经不再替你兜底了。' },
    { id: 't11', scene: 'education', tone: 'warm', device: 'zoom', text: '家长真正要买的不是一节课，是孩子卡住时有人能讲明白。' },
    { id: 't12', scene: 'education', tone: 'cool', device: 'contrast', text: '刷题刷出的是熟练，不是理解。题目换一层皮，前者就露馅了。' },
    { id: 't13', scene: 'entertainment', tone: 'light', device: 'echo', text: '热闹散场之后，能留下的是角色，不是热搜。' },
    { id: 't14', scene: 'entertainment', tone: 'sharp', device: 'contrast', text: '骂声大，不等于作品差；有时只是它碰到了观众不肯承认的那部分。' },
    { id: 't15', scene: 'auto', tone: 'cool', device: 'contrast', text: '零百加速是参数，刹车距离才是日常。' },
    { id: 't16', scene: 'auto', tone: 'cool', device: 'zoom', text: '一辆车适不适合家用，不看副驾屏幕多大，看后排的人坐半小时会不会腰酸。' },
    { id: 't17', scene: 'general', tone: 'cool', device: 'contrast', text: '判断一件事，先看它改变了谁的成本，再看它改变了谁的选择。' },
    { id: 't18', scene: 'general', tone: 'warm', device: 'understate', text: '好消息不用喊，坏消息也不用躲。把这两件事说清楚，读者自然会判断。' },
    { id: 't19', scene: 'tech', tone: 'sharp', device: 'question', text: '如果一项功能只在发布会演示里好用，它到底是功能，还是道具？' },
    { id: 't20', scene: 'life', tone: 'cool', device: 'contrast', text: '省下来的时间如果没有去处，最后还是会还回给手机。' },
    { id: 't21', scene: 'finance', tone: 'warm', device: 'zoom', text: '账本不会说谎：客流可以热闹，利润只认复购。' },
    { id: 't22', scene: 'workplace', tone: 'light', device: 'metaphor', text: '混合办公像折中方案：人回来了，会议也跟着回来了。' },
    { id: 't23', scene: 'health', tone: 'sharp', device: 'question', text: '一年做三次体检，却不肯早睡一小时，这算重视健康吗？' },
    { id: 't24', scene: 'education', tone: 'light', device: 'echo', text: '孩子记住的往往不是那道题，而是当时你有没有耐心等他写完。' }
  ];

  /* ---------------- 扩写/缩写/简写：可执行的手法 ---------------- */
  var METHODS = {
    expand: [
      '先补因果：从原文找“因为/导致/问题出在”，把原因放在结果前面。',
      '再补场景：把抽象数字落到一个具体动作或使用时刻，但不新增事实。',
      '最后补边界：用“如果/除非/只在”限定适用范围，避免把个案说成通例。'
    ],
    condense: [
      '删掉形容词和重复定语，先保留主谓宾。',
      '合并同义句：两句讲同一件事，只留信息量更大的那句。',
      '数字、转折、判断不能删；背景和举例可以删。'
    ],
    abbreviate: [
      '一句只放一个信息，长句在逗号处断开。',
      '先给结论，再给一个证据，最后给边界。',
      '短平台不写背景铺垫，直接进入具体场景。'
    ]
  };

  function hasStorage() {
    try { return typeof localStorage !== 'undefined' && !!localStorage; } catch (e) { return false; }
  }
  function load() {
    var d = { seen: {}, devices: {}, samples: {}, accepted: 0, rejected: 0, last: null };
    if (!hasStorage()) return d;
    try {
      var raw = localStorage.getItem(MEM_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === 'object') {
          d.seen = o.seen || {}; d.devices = o.devices || {}; d.samples = o.samples || {};
          d.accepted = Number(o.accepted || 0); d.rejected = Number(o.rejected || 0); d.last = o.last || null;
        }
      }
    } catch (e) { /* 隐私模式或配额满，退回内存版 */ }
    return d;
  }
  var mem = load();
  function save() {
    if (!hasStorage()) return;
    try { localStorage.setItem(MEM_KEY, JSON.stringify(mem)); } catch (e) { /* ignore */ }
  }

  function sceneKey(text) {
    var s = String(text || '');
    if (/(AI|芯片|机器人|模型|算力|眼镜|手机|固态电池|科技|算法)/i.test(s)) return 'tech';
    if (/(股价|基金|营收|利润|成本|消费|咖啡|美妆|生意|订单|价格战|财报)/.test(s)) return 'finance';
    if (/(职场|招聘|办公|会议|员工|跳槽|老板|通勤|裁员)/.test(s)) return 'workplace';
    if (/(宠物|猫|狗|旅游|退休|睡眠|生活|咖啡店|县城)/.test(s)) return 'life';
    if (/(健康|体检|医生|药|病|睡|营养|运动)/.test(s)) return 'health';
    if (/(教育|家长|孩子|学校|老师|作业|课)/.test(s)) return 'education';
    if (/(电影|剧|综艺|演员|音乐|游戏|短剧|明星)/.test(s)) return 'entertainment';
    if (/(汽车|车|续航|驾驶|车型|电池)/.test(s)) return 'auto';
    return 'general';
  }

  function pick(arr, rnd) {
    if (!arr.length) return null;
    var i = Math.floor((rnd ? rnd() : Math.random()) * arr.length);
    return arr[Math.min(arr.length - 1, i)];
  }

  function chooseDevice(scene, rnd) {
    var pool = DEVICES.slice();
    // 场景偏好：生活类偏具象/比喻，财经类偏对比/克制，职场偏反问/克制
    if (scene === 'life' || scene === 'health') pool = pool.filter(function (d) { return /zoom|understate|metaphor|echo/.test(d.id); });
    if (scene === 'finance' || scene === 'tech') pool = pool.filter(function (d) { return /contrast|zoom|understate|question/.test(d.id); });
    if (scene === 'workplace') pool = pool.filter(function (d) { return /question|contrast|understate|dash/.test(d.id); });
    if (!pool.length) pool = DEVICES.slice();
    // 先排除最近三天用过的；只有全都用过时，才回到完整池
    var recentIds = {};
    Object.keys(mem.devices).forEach(function (k) {
      if (Date.now() - (mem.devices[k].last || 0) < 86400000 * 3) recentIds[k] = 1;
    });
    var fresh = pool.filter(function (d) { return !recentIds[d.id]; });
    if (fresh.length) pool = fresh;
    var ranked = pool.map(function (d) {
      var u = mem.devices[d.id] || { used: 0, score: 0, last: 0 };
      return { d: d, s: (u.score || 0) * 1.2 - (u.used || 0) * 0.5 - (Date.now() - (u.last || 0) < 86400000 * 3 ? 1 : 0) + (rnd ? rnd() : Math.random()) * 0.4 };
    }).sort(function (a, b) { return b.s - a.s; });
    return ranked[0].d;
  }

  function chooseSample(scene, device, rnd) {
    var pool = SAMPLES.filter(function (s) { return s.scene === scene; });
    if (!pool.length) pool = SAMPLES.slice();
    var same = pool.filter(function (s) { return s.device === device.id; });
    if (same.length && (rnd ? rnd() : Math.random()) < 0.6) pool = same;
    var ranked = pool.map(function (s) {
      var u = mem.samples[s.id] || { used: 0, score: 0, last: 0 };
      return { s: s, v: (u.score || 0) * 1.2 - (u.used || 0) * 0.4 - (Date.now() - (u.last || 0) < 86400000 * 3 ? 1 : 0) + (rnd ? rnd() : Math.random()) * 0.5 };
    }).sort(function (a, b) { return b.v - a.v; });
    return ranked[0].s;
  }

  function brief() {
    var devs = Object.keys(mem.devices).map(function (k) {
      return { id: k, used: mem.devices[k].used || 0, score: mem.devices[k].score || 0, last: mem.devices[k].last || 0 };
    }).sort(function (a, b) { return (b.score - a.score) || (b.used - a.used); });
    var recent = devs.filter(function (d) { return Date.now() - d.last < 86400000 * 3; }).map(function (d) {
      var dd = DEVICES.filter(function (x) { return x.id === d.id; })[0];
      return dd ? dd.name : d.id;
    });
    var top = devs.filter(function (d) { return d.score > 0; }).slice(0, 2).map(function (d) {
      var dd = DEVICES.filter(function (x) { return x.id === d.id; })[0];
      return dd ? dd.name : d.id;
    });
    return {
      accepted: mem.accepted, rejected: mem.rejected,
      top: top, recent: recent,
      line: top.length
        ? '这个浏览器里，被复制过的稿子更常用「' + top.join('、') + '」；最近刚用过「' + (recent.join('、') || '无') + '」，这次避开。'
        : (recent.length
          ? '最近刚用过「' + recent.join('、') + '」，这次避开同类修辞，换个写法。'
          : '这个浏览器还没有积累偏好，按场景默认写法来。')
    };
  }

  function promptBlock(platform, scene, toneKey) {
    var sk = SCENES[scene] ? scene : sceneKey(scene);
    var S = SCENES[sk] || SCENES.general;
    var T = TONES[toneKey] || TONES.cool;
    var P = RHYTHM[platform] || RHYTHM.toutiao;
    var d = chooseDevice(sk);
    var sample = chooseSample(sk, d);
    var m = brief();
    var lines = [
      '【人类写法库｜' + S.name + ' / ' + T.name + '】',
      '情绪：' + S.emotion + '。' + S.want + '。少用这些词：' + S.avoid + '。',
      '句长：平均 ' + P.mean + ' 字，单句尽量不超过 ' + P.max + ' 字；一段 ' + P.para[0] + '–' + P.para[1] + ' 句。',
      '标点：' + (P.semi ? '分号可以用，但一段最多一个；' : '少用分号，能断就断成句；') +
        (P.dash ? '破折号最多一处；' : '不用破折号；') + '问号全篇最多 ' + P.q + ' 个，不连用感叹号。',
      '这次的修辞上限：只用 1 个「' + d.name + '」——' + d.how + '。注意：' + d.avoid + '。',
      '语感参考（只学节奏，不照抄句子）：' + sample.text,
      '扩写：' + METHODS.expand[0] + ' ' + METHODS.expand[1] + ' ' + METHODS.expand[2],
      '缩写/简写：' + METHODS.condense[0] + ' ' + METHODS.condense[1],
      m.line
    ];
    return lines.join('\n');
  }

  /* ---------------- 本机引擎的轻量人类化：只动断句/标点/语气，不新增事实 ---------------- */
  var lastMeta = null;

  function cleanLine(line) {
    return String(line || '')
      .replace(/[ \t]+/g, ' ')
      .replace(/([\u4e00-\u9fa5%％）】]),([\u4e00-\u9fa5])/g, '$1，$2')
      .replace(/[，,]{2,}/g, '，')
      .replace(/[。！？；][，,]+/g, function (m) { return m.charAt(0); })
      .replace(/[！]{2,}/g, '！')
      .replace(/[？]{2,}/g, '？')
      .replace(/\.{3,}/g, '…')
      .replace(/\s+([，。！？；：])/g, '$1')
      .trim();
  }
  function splitOne(s, max) {
    s = String(s || '').trim();
    if (!s || nChars(s) <= max + 8) return s;
    var cut = -1;
    for (var i = Math.min(s.length - 1, max + 6); i > max * 0.5; i--) {
      if (/[，；]/.test(s.charAt(i))) { cut = i; break; }
    }
    if (cut < 1) return s;
    var a = s.slice(0, cut).replace(/[，；]$/, '').trim();
    var b = s.slice(cut + 1).replace(/^[，；]/, '').trim();
    if (nChars(a) < 8 || nChars(b) < 8) return s;
    // 别把「，只是/，而是/，才」切成一个站不住的短句
    if (/^(只是|就是|而是|才|也|又|还|但|可|所以|因此|因为|如果|即便|却|而)/.test(b)) return s;
    return a + '。' + splitOne(b, max);
  }
  function polish(text, ctx) {
    ctx = ctx || {};
    var platform = ctx.platform || 'toutiao';
    var P = RHYTHM[platform] || RHYTHM.toutiao;
    var scene = ctx.scene || sceneKey(text);
    var tone = ctx.tone || 'cool';
    var body = String(text || '')
      .replace(/([\u4e00-\u9fa5%％）】]),([\u4e00-\u9fa5])/g, '$1，$2');
    var dashUsed = 0, semiUsed = 0;
    var lines = body.split('\n').map(function (line) {
      var t = line.trim();
      if (!t || /^(#|·|\d+[.、)]|（)/.test(t)) return line;
      // 短平台把分号改成句号，读起来更像人在说话
      if (!P.semi) {
        t = t.replace(/；/g, function () { return '。'; });
      } else {
        t = t.replace(/；/g, function (m) {
          semiUsed++;
          return semiUsed <= 1 ? m : '。';
        });
      }
      // 长平台允许一个破折号，把“这意味着”之前的逗号换成停顿
      if (P.dash && dashUsed < 1) {
        t = t.replace(/，(?=(?:这|也)?意味着|也就是说)/, function (m) { dashUsed++; return '——'; });
      }
      // 一句超过平台上限，优先在逗号处断，不硬切
      var sents = t.match(/[^。！？]+[。！？]?/g) || [t];
      t = sents.map(function (x) { return splitOne(x, P.max); }).join('');
      // 语气词按场景替换，只替换连接词，不动事实
      if (tone === 'warm' || scene === 'life' || scene === 'health') {
        t = t.replace(/然而/g, '可').replace(/因此/g, '所以').replace(/非常/g, '格外');
      } else if (tone === 'sharp') {
        t = t.replace(/不过/g, '可').replace(/其实/g, '说到底');
      }
      return cleanLine(t);
    });
    // 连续两段都以同一连接词开头，去掉后一个，避免机器排比
    var prevHead = '';
    lines = lines.map(function (l) {
      var t = l.trim();
      if (!t || /^(#|·)/.test(t)) return l;
      var head = t.slice(0, 2);
      if (head === prevHead) t = t.replace(/^(同时|此外|另外|因此|所以|不过|但是|而|随后|接着)[，,]?/, '');
      prevHead = t.slice(0, 2);
      return t;
    });
    var out = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    var d = chooseDevice(scene);
    lastMeta = { scene: scene, platform: platform, tone: tone, device: d.id, deviceName: d.name, at: Date.now() };
    // 记录使用次数；下次选修辞会避开刚用过的
    mem.devices[d.id] = mem.devices[d.id] || { used: 0, score: 0, last: 0 };
    mem.devices[d.id].used++; mem.devices[d.id].last = Date.now();
    save();
    return out;
  }

  function nChars(s) { return String(s || '').replace(/\s/g, '').length; }

  function rewardLast() {
    var l = mem.last || lastMeta;
    if (!l) return;
    if (l.device) {
      mem.devices[l.device] = mem.devices[l.device] || { used: 1, score: 0, last: Date.now() };
      mem.devices[l.device].score = (mem.devices[l.device].score || 0) + 2;
    }
    mem.accepted++;
    mem.last = l;
    save();
  }
  function punishLast() {
    var l = mem.last || lastMeta;
    if (!l) return;
    if (l.device) {
      mem.devices[l.device] = mem.devices[l.device] || { used: 1, score: 0, last: Date.now() };
      mem.devices[l.device].score = (mem.devices[l.device].score || 0) - 2;
    }
    mem.rejected++;
    mem.last = l;
    save();
  }

  function reset() { mem = load(); mem = { seen: {}, devices: {}, samples: {}, accepted: 0, rejected: 0, last: null }; save(); }

  return {
    version: VERSION, SCENES: SCENES, TONES: TONES, DEVICES: DEVICES,
    RHYTHM: RHYTHM, SAMPLES: SAMPLES, METHODS: METHODS,
    sceneKey: sceneKey, promptBlock: promptBlock, polish: polish,
    observe: function (meta) { if (meta) { mem.last = meta; save(); } },
    rewardLast: rewardLast, punishLast: punishLast, brief: brief, reset: reset,
    lastMeta: function () { return lastMeta; }
  };
})();
