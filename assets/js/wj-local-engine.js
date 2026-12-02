/* ============================================================================
   文匠 AI · 本机文本引擎 v1.7（离线，不调用任何大模型）
   ----------------------------------------------------------------------------
   跟「同义词替换式」改写引擎的根本区别：

   1. 先减后加：先把垃圾信息减干净，再决定写什么。
   2. 保真优先：数字/日期/金额/比例/引语进「事实账本」，成稿后逐条核对。
   3. 不换同义词，换句法：拆长句、并短句、去定语链、去连接词、统一主语，
      用的还是原文自己的词。替换内容词是「机器换皮」的最大特征。
   4. 平台是结构，不是语气：差异落在段落切法、句长上限、开头结尾的职能。
   5. 三道闸门：AI 味指数、事实保全率、通顺度（碎片率/断头句）。
      任何一道不过就回修，宁可少写两句，不交半截句子。

   浏览器：window.WJLocal　　　Node：require('./wj-local-engine.js')
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WJLocal = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var H = (typeof window !== 'undefined' && window.WJHuman) ? window.WJHuman : null;

  /* ==========================================================================
     0. 基础工具
     ========================================================================== */

  function hashStr(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function isCJK(c) { return /[\u4e00-\u9fa5]/.test(c); }
  function nChars(s) { return String(s || '').replace(/[\s\u3000]/g, '').length; }

  // 平台上限是硬约束：最后一步再按「不计空白字符」截断，优先断在完整句子
  function hardCap(text, limit) {
    var s = String(text || '');
    if (!limit || nChars(s) <= limit) return s;
    var count = 0, cut = s.length;
    for (var i = 0; i < s.length; i++) {
      if (!/[\s\u3000]/.test(s.charAt(i))) count++;
      if (count >= limit - 1) { cut = i + 1; break; }
    }
    var t = s.slice(0, cut);
    // 先尽量在完整句号处收；没有就退到上一个逗号。
    // 绝不能把「成本下降约四」这种数字砍成半截。
    var last = Math.max(t.lastIndexOf('。'), t.lastIndexOf('！'), t.lastIndexOf('？'), t.lastIndexOf('…'));
    if (last > 0 && last >= t.length * 0.55) t = t.slice(0, last + 1);
    else {
      var comma = Math.max(t.lastIndexOf('，'), t.lastIndexOf('；'));
      if (comma > 0) t = t.slice(0, comma + 1);
    }
    t = t.replace(/[，,；;：:、\s]+$/g, '');
    t = t.replace(/[0-9一二三四五六七八九十百千万亿]+$/g, '');
    if (!/[。！？!?…]$/.test(t)) t += '。';
    return t;
  }

  /* 标签是元数据，不是正文：正文里残留的 #话题# 一律清掉，标签单独从 tags 返回 */
  function stripTagLines(body) {
    return String(body || '').split('\n').filter(function (line) {
      var t = line.trim();
      if (!t) return true;
      /* 纯标签行：#话题# #话题#，或 #话题 #话题 */
      if (/^#[^#\s]{1,20}#(?:\s+#[^#\s]{1,20}#)*$/.test(t)) return false;
      if (/^#[^#\s]{1,20}(?:\s+#[^#\s]{1,20})*$/.test(t)) return false;
      return true;
    }).join('\n')
      .replace(/[ \t]*#[^#\s]{1,20}#(?:\s*#[^#\s]{1,20}#)*[ \t]*(?=\n|$)/g, '')
      .replace(/([。！？；])\s*#[^#\s]{1,20}#(?:\s*#[^#\s]{1,20}#)*/g, '$1')
      .replace(/[ \t]*#[^#\s]{1,20}#/g, '')
      .replace(/[ \t]*#[^#\s，。！？；]{1,20}(?=[，。！？；]|\n|$)/g, '')
      .replace(/(^|[。！？；\s])[^\s#]{1,20}#(?=[\s，。！？；]|$)/g, '$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function stripHashTitle(title) {
    return String(title || '')
      .replace(/##[^#\n]{1,20}##/g, ' ')
      .replace(/#[^#\n]{1,20}#/g, ' ')
      .replace(/(^|\s)#[^\s#]{1,20}/g, ' ')
      .replace(/[#＃]+/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function stripControl(s) {
    return String(s || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD]/g, '');
  }

  function normalizePunct(s) {
    return String(s || '')
      .replace(/([\u4e00-\u9fa5A-Za-z0-9”’」』】）])\s*,\s*(?=[\u4e00-\u9fa5“”‘’「『（【])/g, '$1，')
      .replace(/([\u4e00-\u9fa5A-Za-z0-9”’」』】）])\s*;\s*(?=[\u4e00-\u9fa5“”‘’「『（【])/g, '$1；')
      .replace(/([\u4e00-\u9fa5A-Za-z0-9”’」』】）])\s*:\s*(?=[\u4e00-\u9fa5“”‘’「『（【])/g, '$1：')
      .replace(/([\u4e00-\u9fa5”’」』】）])\s*!\s*(?=[\u4e00-\u9fa5“”‘’「『（【]|$)/g, '$1！')
      .replace(/([\u4e00-\u9fa5”’」』】）])\s*\?\s*(?=[\u4e00-\u9fa5“”‘’「『（【]|$)/g, '$1？');
  }
  function stripPunct(s) {
    return String(s || '')
      .replace(/^[，。、；：！？…\-—·\s"'“”‘’（）()【】\[\]#*§]+/, '')
      // 句尾的右引号/右括号属于原文，剥掉就把话断在半截
      .replace(/[，。、；：！？…\-—·\s"'“‘（(\[#*§]+$/, '');
  }
  function uniq(arr) {
    var out = [], seen = {};
    (arr || []).forEach(function (x) {
      var k = String(x);
      if (!x || seen[k]) return;
      seen[k] = 1; out.push(x);
    });
    return out;
  }
  function nowMs() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  /* 分句：中文标点为主；引号内不切，避免把一句原话劈成两截 */
  function splitSentences(text) {
    var out = [];
    var buf = '', inQ = false;
    var s = String(text).replace(/\r/g, '');
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (c === '\n') {
        if (buf.replace(/\s/g, '').length > 2) out.push(buf.trim());
        buf = ''; inQ = false; continue;
      }
      if (c === '“' || c === '「' || c === '《') inQ = true;
      if (c === '”' || c === '」' || c === '》') inQ = false;
      buf += c;
      if (!inQ && /[。！？!?…]/.test(c)) {
        var j = i + 1;
        while (j < s.length && /[。！？!?…]/.test(s[j])) { buf += s[j]; j++; i = j - 1; }
        if (buf.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '').length > 0) out.push(buf.trim());
        buf = '';
      }
    }
    if (buf.trim()) out.push(buf.trim());
    return out.filter(function (x) { return x.replace(/[\s，。！？、；：]/g, '').length > 1; });
  }

  /* 中文数字与单位之间不该有空格：「42 万颗」→「42万颗」 */
  function tightSpace(s) {
    return String(s)
      .replace(/(\d)[ \t]+(?=[\u4e00-\u9fa5%％])/g, '$1')
      .replace(/([%％]|\d)[ \t]+(?=[\u4e00-\u9fa5])/g, '$1')
      .replace(/([\u4e00-\u9fa5])[ \t]+(?=\d)/g, '$1');
  }

  /* ==========================================================================
     1. 降噪：从垃圾里捞出有用信息
     --------------------------------------------------------------------------
     网络原文的噪声高度同构，规则表能清掉 90% 以上，而且每条都记账。

     特别处理三类结构信号：
       · 首行标题 → 摘出来当标题候选（真标题比生成的强得多）
       · 署名行（作者 · 2026-11-28 09:12）→ 整行丢
       · 小标题（## 一、事情本身）→ 变成「块名」，结构分析直接用它分节，
         公众号的小标题就有了真实来源，不用另编
     ========================================================================== */

  var NOISE = [
    { id: 'invisible', name: '不可见字符', re: /[\u200b-\u200f\u202a-\u202e\ufeff\u00a0]/g, to: ' ' },
    { id: 'html', name: 'HTML 标签', re: /<\/?(?:p|div|br|span|a|img|table|tr|td|th|strong|b|em|ul|ol|li|h[1-6]|section|article|font|figure|figcaption)[^>]{0,80}>/gi, to: '\n' },
    { id: 'entity', name: 'HTML 实体', re: /&(?:nbsp|amp|lt|gt|quot|mdash|hellip|#\d{1,5});/g, to: '' },
    { id: 'img', name: '图片占位', re: /!\[[^\]]{0,60}\]\([^)]{0,200}\)/g, to: '' },
    { id: 'mdlink', name: 'Markdown 链接', re: /\[([^\]]{1,60})\]\((?:https?:\/\/|\/)[^)]{0,300}\)/g, to: '$1' },
    { id: 'url', name: '裸链接', re: /(?:https?:\/\/|www\.)[^\s，。；、）)】”』#]{4,}/g, to: '' },
    { id: 'ad', name: '导流/关注语', re: /[^。！？\n]{0,18}(?:关注我|点赞关注|点个关注|加个关注|求关注|关注公众号|扫码|长按识别|识别二维码|扫二维码|进群|私信我|加微信|加VX|加vx|微信号[:：]|公众号[:：]|转发抽奖|粉丝群|点赞在看|点个在看|一键三连|求三连)[^。！？\n]{0,22}(?:。|！|？)?/g, to: '' },
    { id: 'legal', name: '版权/免责/署名', re: /(?:本文|文章|文中|图片)?(?:版权归[^。\n]{0,30}|版权所有[^。\n]{0,30}|未经授权[^。\n]{0,30}|转载请注明[^。\n]{0,20}|免责声明[^。\n]{0,40}|如有侵权[^。\n]{0,30}||(?:初审|复审|终审|终审人|责编|责任编辑|审核|校对|监制|编辑|作者|来源|编译|供稿)[:：]\s*[\u4e00-\u9fa5A-Za-z0-9]{1,12}|(?:海量资讯[^。\n]{0,24}APP|海量资讯、精准解读|精准解读，尽在新浪财经)|(?:新浪|网易|搜狐|腾讯)(?:财经)?(?:声明|登载此文)[^。\n]{0,80})/g, to: '' },
    { id: 'promo', name: '导流句', re: /(?:^|\n)[^。！？\n]{0,12}炒股就看[^。！？\n]{0,60}(?:。|！|？)?/g, to: '\n' },
    { id: 'adcopy', name: '促销/广告文案', re: /广告位招租|广告位|推广位|【?推广】?[:：]?|限时优惠[，,]?|限时秒杀|领券立减|点击下方链接[^。！？\n]{0,16}|点击购买|立即购买|戳这里|查看详情|正文开始/g, to: '' },
    { id: 'cta', name: 'CTA 尾巴', re: /(?:更多精彩[^。\n]{0,20}|点击查看[^。\n]{0,20}|详见下文|欢迎在评论区[^。\n]{0,15}|大家怎么看[^。\n]{0,10}|你怎么看[^。\n]{0,6}|记得收藏[^。\n]{0,10})[。？!]?/g, to: '' },
    { id: 'bracket', name: '括号广告', re: /[（(【\[]\s*[^）)】\]]{0,20}(?:广告|推广|合作|赞助|图源|图片来自|来源网络|示意图|资料图)[^）)】\]]{0,20}[）)】\]]/g, to: '' },
    { id: 'meta', name: '元信息/计数', re: /(?:阅读\s*\d{1,12}|评论\s*\d{1,8}|(?:点赞?|赞)\s*\d{1,8}|转发\s*\d{1,8}|收藏\s*\d{1,8}|热度\s*\d{1,8}|\d{1,3}\s*(?:分钟|小时|天)前(?:发布|更新)?|发布于\s*\d{4}[^。\n]{0,10}|刚刚\s*来自[^。\n]{0,12}|来自\s*(?:微博|iPhone|Android|安卓|华为|小米|OPPO|vivo|荣耀|三星|iPad)[^。！？\n]{0,10}|还没有人评论[^。！？\n]{0,14}|快来抢沙发|抢沙发)/g, to: '' },
    { id: 'nav', name: '导航栏残留', re: /(?:^|\n)\s*(?:首页|新闻|资讯|视频|图片|专题|直播|登录|注册|搜索|下载|客户端|热榜|推荐|我的)(?:\s*[|｜·、\/]\s*(?:首页|新闻|资讯|视频|图片|专题|直播|登录|注册|搜索|下载|客户端|热榜|推荐|我的)){1,8}\s*(?:\n|$)/g, to: '\n' },
    { id: 'sep', name: '装饰分隔符', re: /(?:[=\-_~*#$]{3,}|\/\/\/+|\u2500{2,})/g, to: '\n' },
    { id: 'numlist', name: '残留序号', re: /\n\s*(?:[(（]\d{1,2}[)）]|\d{1,2}[.、)）])\s/g, to: '\n' },
    { id: 'punct', name: '重复标点', re: /([！？!?，。、~～])\1{1,}/g, to: '$1' },
    { id: 'emoji', name: 'emoji', re: /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u20E3]/g, to: '' },
    { id: 'spaces', name: '乱空格', re: /(?:^|\n)[ \t]{2,}/g, to: '\n' }
  ];

  var HEAD_STRONG = /^#{1,6}\s*/;
  var BYLINE = /^[\u4e00-\u9fa5A-Za-z0-9]{2,16}\s*(?:·|｜|\|)\s*\d{4}[-\/年]/;

  function isHeadingLine(line) {
    var raw = String(line || '').trim();
    if (!raw) return false;
    if (HEAD_STRONG.test(raw)) return true;
    if (/^[一二三四五六七八九十]{1,2}[、，,]\s*[^\n]{2,18}$/.test(raw)) return true;
    if (/^第[一二三四五六七八九十]{1,2}[部章节]\s*[^\n]{0,18}$/.test(raw)) return true;
    return false;
  }
  function headingName(line) {
    return stripPunct(line).replace(/^#{1,6}\s*/, '')
      .replace(/^[一二三四五六七八九十]{1,2}[、，,]\s*/, '')
      .replace(/^第[一二三四五六七八九十]{1,2}[部章节]\s*/, '').trim();
  }

  /* 换行断句修复：中文段落被硬折行时接回去 */
  function joinBrokenLines(s) {
    return String(s).split('\n').map(function (l) { return l.trim(); }).reduce(function (acc, line) {
      if (!line) { acc.push(''); return acc; }
      var prev = acc[acc.length - 1];
      // 条目标题行（短、无句末标点）后面跟长正文时，别把标题焊进正文：
      // 「AI芯片供应链收紧 国产超节点迎发展机遇窗口近日，三星开始…」就是焊出来的
      var titleish = prev && prev !== '\u0004' && !/[。！？：；、，…]/.test(prev)
        && nChars(prev) <= 40 && nChars(prev) < nChars(line) * 0.7;
      if (prev && prev !== '\u0004' && isCJK(prev.slice(-1)) && isCJK(line[0])
        && !/[。！？：；、，…]/.test(prev) && nChars(prev) > 8
        && !isHeadingLine(line)) {
        if (titleish) { acc.push(''); acc.push(line); }
        else acc[acc.length - 1] = prev + line;
      } else acc.push(line);
      return acc;
    }, []).join('\n');
  }

  function bigrams(s) {
    var t = String(s).replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
    var g = {};
    for (var i = 0; i + 2 <= t.length; i++) {
      var k = t.substr(i, 2);
      g[k] = (g[k] || 0) + 1;
    }
    return g;
  }
  function simOf(a, b) {
    var A = bigrams(a), B = bigrams(b), inter = 0, total = 0;
    Object.keys(A).forEach(function (k) {
      total += A[k];
      if (B[k]) inter += Math.min(A[k], B[k]);
    });
    Object.keys(B).forEach(function (k) { if (!A[k]) total += B[k]; });
    return total ? inter / total : 0;
  }


  // 乱码修复：零宽字符、替换符、HTML 实体、URL 编码、全角、UTF-8 被当 Latin-1 的经典乱码
  function fixGarbled(input) {
    var stat = {};
    var text = String(input == null ? '' : input);
    var z = (text.match(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g) || []).length;
    if (z) { stat.zeroWidth = z; text = text.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, ''); }
    var r = (text.match(/\uFFFD|锟斤拷|烫烫烫|屯屯屯/g) || []).length;
    if (r) { stat.replacement = r; text = text.replace(/\uFFFD|锟斤拷|烫烫烫|屯屯屯/g, ''); }
    var ENT_RE = /&(?:#\d+|#x[0-9a-fA-F]+|nbsp|amp|lt|gt|quot|apos|middot|ldquo|rdquo|hellip);/;
    var entDec = function (t) {
      return t.replace(/&amp;/g, '&')
        .replace(/&#x([0-9a-fA-F]+);/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); })
        .replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(parseInt(d, 10)); })
        .replace(/&nbsp;/g, ' ').replace(/&middot;/g, '·').replace(/&ldquo;/g, '“').replace(/&rdquo;/g, '”')
        .replace(/&hellip;/g, '…').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    };
    if (ENT_RE.test(text)) {
      var before = text;
      for (var he = 0; he < 2; he++) text = entDec(text);
      if (text !== before) stat.htmlEntity = 1;
    }
    if ((text.match(/%[0-9A-Fa-f]{2}/g) || []).length >= 3) {
      var uDec = text.replace(/(?:%[0-9A-Fa-f]{2})+/g, function (m) {
        try { return decodeURIComponent(m); } catch (e) { return m; }
      }).replace(/\+/g, ' ');
      if (nChars(uDec) > 4 && (uDec.match(/[\u4e00-\u9fa5]/g) || []).length >= (text.match(/[\u4e00-\u9fa5]/g) || []).length) {
        text = uDec; stat.urlEncoded = 1;
        if (ENT_RE.test(text)) { var b2 = text; for (var he2 = 0; he2 < 2; he2++) text = entDec(text); if (text !== b2) stat.htmlEntity = 1; }
      }
    }
    var fw = (text.match(/[\uFF01-\uFF5E\u3000]/g) || []).length;
    if (fw) {
      text = text.replace(/[\uFF01-\uFF5E]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); }).replace(/\u3000/g, ' ');
      stat.fullWidth = fw;
    }
    text = tryUnmojibake(text, stat);
    if (ENT_RE.test(text)) { var b3 = text; for (var he3 = 0; he3 < 2; he3++) text = entDec(text); if (text !== b3) stat.htmlEntity = 1; }
    return { text: text, stat: stat };
  }

  function tryUnmojibake(text, stat) {
    var sus = (text.match(/[ÃÂâÅåÆæÇçÈèÉéÊêËëÌíÎïÐðÑñÒóÔõÖöØøÙúÛüÝýÞþ¥§©®°¤]/g) || []).length;
    if (sus < 6) return text;
    // 整段是「UTF-8 被按 Latin-1 读」的典型乱码：逐字符还原成字节再按 UTF-8 解
    // 先整段试一次：全文都是 Latin-1 可表示字符时，按 UTF-8 非严格解码
    (function () {
      var ok = true, bytes = [];
      for (var i = 0; i < text.length; i++) {
        var code = text.charCodeAt(i);
        if (code > 255) { ok = false; break; }
        bytes.push(code);
      }
      if (!ok) return;
      try {
        var d = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
        var c1 = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
        var c2 = (d.match(/[\u4e00-\u9fa5]/g) || []).length;
        var bad = (d.match(/\uFFFD/g) || []).length;
        if (c2 > c1 + 6 && bad < c2 * 0.12) { text = d; if (stat) stat.mojibake = 1; }
      } catch (e) {}
    })();
    var lines = String(text).split('\n');
    var out = lines.map(function (ln) {
      if ((ln.match(/[ÃÂâÅåÆæÇçÈèÉéÊêËë]/g) || []).length < 2) return ln;
      var bytes = [];
      for (var i = 0; i < ln.length; i++) {
        var code = ln.charCodeAt(i);
        if (code > 255) return ln;
        bytes.push(code);
      }
      var origCjk = (ln.match(/[\u4e00-\u9fa5]/g) || []).length;
      try {
        var dec = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
        if ((dec.match(/[\u4e00-\u9fa5]/g) || []).length > origCjk) return dec;
      } catch (e) {
        try {
          var dec2 = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
          var cjk2 = (dec2.match(/[\u4e00-\u9fa5]/g) || []).length;
          if (cjk2 > origCjk + 2 && (dec2.match(/\uFFFD/g) || []).length <= 2) return dec2;
        } catch (e2) {}
      }
      return ln;
    });
    var joined = out.join('\n');
    if (joined !== text) { stat.mojibake = 1; return joined; }
    return text;
  }

  function clean(raw) {
    var log = [];
    var g = fixGarbled(raw);
    var text = g.text.replace(/\r\n?/g, '\n')
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]{1,120}>/g, ' ')
      .replace(/&nbsp;?/gi, ' ')
      .replace(/(?:原标题|免责声明|责任编辑|本文来自|版权归|如有侵权|相关推荐|扫码关注|下载APP查看更多|阅读原文|来源)[:：]?[^。\n]{0,60}/g, ' ')
      .replace(/#(?:[^#\s]{1,20}#)+/g, ' ')
      .replace(/(^|[\s。！？，,；;])(?:登录\s*注\s*册|广告(?=\s|$)|推广(?=\s|$))(?!\S)/g, '$1');
    Object.keys(g.stat).forEach(function (k) { log.push({ id: 'garble', name: '乱码修复:' + k, count: g.stat[k] || 1 }); });
    var srcLen = nChars(text);

    /* 微博话题链接里藏着真话题（%23 包起来），先解出来，比从正文猜关键词准；
       链接本身就地删掉，不整行丢——不然「【标题】正文」这种行会被连标题一起丢掉 */
    var topics = [];
    text = text.replace(/(?:https?:\/\/|www\.)[^\s，。；、）)】”』#]{4,}/g, function (u) {
      try {
        var dec = decodeURIComponent(u);
        var m = dec.match(/[?&]q=#([^#]+)#/);
        if (m && m[1] && topics.indexOf(m[1]) < 0) topics.push(m[1].trim());
      } catch (e) {}
      return '';
    });
    text = text.replace(/[ \t]{2,}/g, ' ').replace(/\n[ \t]+/g, '\n');

    /* --- 标题与署名先摘出来 --- */
    var lines0 = text.split('\n').map(function (l) { return l.trim(); });

    /* --- 站点 UI 行：关注者 / 被浏览 / 赞同 2065 / 90 条评论 / 628 个回答 / 裸数字 / 裸链接 ---
       这类行是抓网页时带下来的壳，留着会污染事实账本（"2065" 会被当成一条事实） */
    lines0 = lines0.filter(function (l) {
      var t1 = String(l).trim();
      if (/^(?:责任编辑|责编|编辑|记者|来源)[:：]/.test(t1)) return false;
      if (/^(?:海量资讯|新浪财经声明|文章关键词|相关专题|关键词[:：])/.test(t1)) return false;
      if (/^(?:海量资讯|精准解读)/.test(t1)) return false;
      return true;
    });
    var uiChars = 0, uiLines = 0;
    var UI_TOKEN = /(关注者|被浏览|关注问题|写回答|邀请回答|好问题|默认排序|显示全部|已认证机构号|条评论|人赞同了该回答|个回答|次浏览|赞同\s*\d|分享|收起|举报|收藏|上榜答主|知势榜)/g;
    lines0 = lines0.filter(function (l) {
      if (!l) return true;
      var hits = (l.match(UI_TOKEN) || []).length;
      var isNum = /^[\d,\.\s%]+$/.test(l);
      var isUrl = /^(https?:\/\/|www\.|zhida\.)/i.test(l);
      var isCaps = /^[A-Z0-9 !?,.'\-]{6,}$/.test(l);
      if (hits >= 1 || isNum || isUrl || isCaps) { uiChars += nChars(l); uiLines++; return false; }
      return true;
    });
    if (uiLines) log.push({ id: 'ui', name: '站点UI/计数行', count: uiLines, chars: uiChars });


    var brTitle = '';
    var mbr = text.match(/【([^】]{6,90})】/);
    if (mbr) {
      brTitle = mbr[1].replace(/^[^｜|]{2,10}[｜|]\s*/, '').trim();   // 去掉「极目锐评 |」这种栏目名
      text = text.replace(mbr[0], '').replace(/[ \t]+/g, ' ');
      // 括号外面的栏目名残留（极目锐评 | …）是署名性质的，不是正文
      text = text.replace(/[^。\n]{0,14}(?:锐评|快评|时评|社评|观察家)\s*[|｜][^。\n]{0,60}/g, '');
    }

    var title = '', titleAt = -1;
    var NAVLIKE = /^(?:首页|新闻|资讯|视频|图片|专题|直播|登录|注册|搜索|下载|客户端|热榜|推荐|我的)(?:\s*[|｜·、\/]\s*(?:首页|新闻|资讯|视频|图片|专题|直播|登录|注册|搜索|下载|客户端|热榜|推荐|我的))+$/;
    var METAISH = /^(?:刚刚|今天|昨天|前天|\d+\s*分钟前|\d+\s*小时前)(?:\s|$)|^来自\s*微博|^(?:初审|复审|终审|责编|审核|校对|监制|编辑|来源|作者)[:：]|^(?:转发|评论|赞|点赞|阅读|收藏)\s*\d|^还没有人评论|^https?:|^【\s*\d*\s*】?$|相关推荐|免责声明|本文来自|版权归|如有侵权|点击查看|扫码关注|阅读原文|登录\s*注册|广告位|限时优惠|立即购买|责任编辑|来源[:：]|正文开始|^(?:广告|推广)\s*$|/;
    for (var i = 0; i < Math.min(8, lines0.length); i++) {
      var L = lines0[i];
      if (!L || NAVLIKE.test(stripPunct(L))) continue;
      if (METAISH.test(L)) continue;
      var bare = L.replace(/^#{1,6}\s*/, '');
      // 「一、xx」是小标题不是标题；带句末标点的也不是
      if (/^[一二三四五六七八九十]{1,2}[、，,]/.test(bare)) continue;
      if (/^(https?:\/\/|www\.|zhida\.)/i.test(bare)) continue;          // 裸链接不是标题
      // 问句形式的标题优先级最高（知乎/新闻稿通常是这种）
      if (/[？?]$/.test(bare) && nChars(bare) >= 8 && nChars(bare) <= 60) { title = bare; titleAt = i; break; }
      if (/[:：]$/.test(bare)) continue;                                    // 「如下图…:」不是标题
      if (nChars(bare) >= 6 && nChars(bare) <= 80 && !/[。，、；：]$/.test(bare)
        && !/^第[一二三四]/.test(bare)) {
        title = bare; titleAt = i; break;
      }
    }
    if (brTitle && (!title || nChars(title) < 8)) { title = brTitle; }
    if (titleAt > -1) {
      title = title.replace(/[\u2600-\u27BF\u2B00-\u2BFF\uFE0F\uD800-\uDBFF\uDC00-\uDFFF]/g, '')
        .replace(/(?:…|\.){2,}/g, '').trim();
      lines0[titleAt] = '';
    }
    var paperN = 0;
    lines0 = lines0.filter(function (l) {
      if (/^(?:上海证券报|中国证券报|证券时报|证券日报|经济日报|经济参考报|人民日报|第一财经|21世纪经济报道|财新|澎湃新闻|新华社|中新社)$/.test(String(l).trim())) { paperN++; return false; }
      return true;
    });
    if (paperN) log.push({ id: 'paper', name: '报刊栏目标记', count: paperN });

    var metaN = 0;
    lines0 = lines0.filter(function (l) {
      var L = String(l).trim();
      // 小黑盒这类站点：作者卡、阅读时长、关注者、平台回流标识
      if (/^阅读时长|^关于作者|^作者$/.test(L)) { metaN++; return false; }
      if (/^(?:PS|P\.S|注)\s*[：:].{0,40}(?:AI|图片|生成)/.test(L)) { metaN++; return false; }
      if (/^【?本文由.{0,30}(发布|原创)/.test(L) || /转载请|转载(请)?标明|本文(已)?获?授权/.test(L)) { metaN++; return false; }
      if (/^(?:\W+)?\d+(?:\.\d+)?\s*(?:K|万)?\s*关注者/.test(L)) { metaN++; return false; }
      if (/^[•·\-\s]*[\d.]+\s*(?:天|小时|分钟|秒)[•·\-\s]*$/.test(L)) { metaN++; return false; }
      if (/^(?:文|图|视频)\s*[／/]\s*.{1,12}\s*的内容/.test(L) || /的内容\s*(?:\W+)?$/.test(L) && nChars(L) <= 18) { metaN++; return false; }
      return true;
    });
    if (metaN) log.push({ id: 'meta', name: '站点元信息行', count: metaN });

    var bylineN = 0;
    lines0 = lines0.filter(function (l) {
      if (BYLINE.test(l) || /^(?:文|作者|记者|编辑)\s*[／\/]\s*[\u4e00-\u9fa5]{2,10}$/.test(l)) { bylineN++; return false; }
      return true;
    });
    if (bylineN) log.push({ id: 'byline', name: '署名行', count: bylineN });

    /* --- 和标题几乎一样的行（正文里反复插入的标题）删掉 --- */
    var titleDup = 0;
    if (title && nChars(title) >= 6) {
      var tnorm = title.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
      lines0 = lines0.filter(function (l) {
        var L = String(l).trim();
        if (nChars(L) < 6 || nChars(L) > 60) return true;
        var lnorm = L.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
        if (tnorm && lnorm && simOf(tnorm, lnorm) > 0.75) { titleDup++; return false; }
        return true;
      });
    }
    if (titleDup) log.push({ id: 'titledup', name: '重复插入的标题', count: titleDup });

    /* --- 反复出现的短行当作者卡删掉 --- */
    var repN = 0;
    (function () {
      var cnt = {};
      lines0.forEach(function (l) {
        var L = String(l).trim();
        if (!L || nChars(L) > 12 || /^\u0004/.test(L)) return;
        cnt[L] = (cnt[L] || 0) + 1;
      });
      lines0 = lines0.filter(function (l) {
        var L = String(l).trim();
        if (!L || nChars(L) > 12 || /^\u0004/.test(L)) return true;
        if (cnt[L] >= 2) { repN++; return false; }
        return true;
      });
    })();
    if (repN) log.push({ id: 'repname', name: '重复出现的署名行', count: repN });

    /* --- 数字编号 + 短名字 = 小标题（01 / 卡套皮肤） --- */
    var numHeadN = 0;
    var idxs = [];
    for (var nh = 0; nh < lines0.length; nh++) if (String(lines0[nh]).trim()) idxs.push(nh);
    for (var ni = 0; ni < idxs.length - 1; ni++) {
      var nl = String(lines0[idxs[ni]]).trim();
      if (!/^(?:0?[1-9]|1[0-9]|20)$/.test(nl)) continue;
      var nxt = idxs[ni + 1];
      var nn = String(lines0[nxt]).trim();
      if (!nn || nChars(nn) > 14 || /[。！？，；：]$/.test(nn)) continue;
      lines0[idxs[ni]] = '';
      lines0[nxt] = '\u0004' + nn + '\u0004';
      numHeadN++;
    }
    if (numHeadN) log.push({ id: 'numhead', name: '编号小标题', count: numHeadN });

    /* --- 小标题转块标记 --- */
    var headN = 0;
    lines0 = lines0.map(function (l) {
      if (!l) return '';
      if (isHeadingLine(l)) {
        var name = headingName(l);
        if (name && nChars(name) <= 20) { headN++; return '\u0004' + name + '\u0004'; }
      }
      return l;
    });

    /* --- 报刊摘要稿：条目标题行（短、无句末标点、下一行是长正文）转块标记 --- */
    var itemHeadN = 0;
    for (var ih = 0; ih < lines0.length - 1; ih++) {
      var hl = lines0[ih], nx = lines0[ih + 1];
      if (!hl || !nx) continue;
      if (nChars(hl) < 4 || nChars(hl) > 46) continue;
      if (/^(?:插图|图片|配图|组图|视频|注|PS|P\.S|说明|补充|背景|延伸阅读|相关链接|免责声明)$/i.test(String(hl).trim())) continue;
      if (/[。！？，；：]$/.test(hl)) continue;
      if (/^\u0004/.test(hl)) continue;
      // 带数字和量词的是事实句，不是小标题（如「本次共取消25项证明材料」）
      if (/\d/.test(hl) && /(?:项|个|人|元|亿|万|家|条|件|次|吨|公里|平方米|%)/.test(hl)) continue;
      if (nChars(nx) < 30) continue;
      if (simOf(hl, nx) > 0.85) continue;
      var hn = stripPunct(hl).replace(/\s+/g, ' ');
      if (nChars(hn) > 30) hn = safeCut(hn, 30);
      lines0[ih] = '\u0004' + hn + '\u0004';
      itemHeadN++;
    }
    if (itemHeadN) log.push({ id: 'itemhead', name: '条目标题', count: itemHeadN });

    text = lines0.join('\n');
    // 同一件事在文本层再兜一次：短行 + 下一行长正文，就是条目标题
    text = text.replace(/(^|\n)([^\n\u0004]{6,46})\n(?=[^\n]{30,}(?:\n|$))/g, function (m, pre, t1) {
      if (/[。！？，；：]$/.test(t1)) return m;
      return pre + '\u0004' + t1.trim() + '\u0004\n';
    });
    // 图片引用：正文里「如下图红点部分所示」「见下图」这类，纯文本改写没有意义
    var figRe = /[^。\n]*(?:如下图|如上图|见下图|见上图|配图|图 [1-9]|图[1-9])[^。\n]*(?:。|\n|$)/g;
    var figBefore = text;
    text = text.replace(figRe, '');
    if (nChars(figBefore) - nChars(text) > 0) log.push({ id: 'figref', name: '图片引用句', chars: nChars(figBefore) - nChars(text) });

    text = text.split('\n').filter(function (ln) {
      var t = ln.trim();
      if (/^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}\s*\d{1,2}[:：点]\d{2}/.test(t)) return false;
      if (/^来源[:：]/.test(t) || /^文\s*\//.test(t)) return false;
      if (/^首页\s*[>›]/.test(t) || /^登录\s*注册/.test(t)) return false;
      if (/^·\s*$/.test(t) || /^·\s*·/.test(t)) return false;
      if (/相关推荐|猜你喜欢|热门评论|阅读\s*\d|点赞\s*\d|评论\s*\d/.test(t)) return false;
      if (/^关注.{1,8}[，,].{0,6}更多/.test(t)) return false;
      if (/^#+$/.test(t)) return false;
      return true;
    }).join('\n');

    text = text.replace(/【([^】]{1,40})】/g, '\n$1\n')
      .replace(/【】/g, '\n')
      .replace(/\s*转发\s*评论\s*赞\s*/g, '\n')
      .replace(/\s*转发微博\s*/g, '\n')
      .replace(/##[^#\n]{1,20}##/g, '')
      .replace(/#[^#\n]{1,20}#/g, '')
      .replace(/(^|[。！？；\s])#[^#\s，。！？；”』]{1,20}/g, '$1')
      .replace(/\[超话\]/g, '')
      .replace(/#/g, '');

    // 行情快照/指数报价行（名称+点位+涨跌+百分比）不是正文，整行删
    text = text.split('\n').filter(function (ln) {
      if (/^[\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9]{1,11}\s*[\d,]+(\.\d+)?\s+[+-][\d.]+\s+[+-][\d.]+%/.test(ln)) return false;
      if (/^(上证指数|深证成指|深证指数|创业板指|纳斯达克|道琼斯|恒生指数|标普|日经|美元指数)/.test(ln)) return false;
      return true;
    }).join('\n');

    NOISE.forEach(function (rule) {
      var before = text;
      text = text.replace(rule.re, rule.to === undefined ? '' : rule.to);
      var hit = nChars(before) - nChars(text);
      if (hit > 0) log.push({ id: rule.id, name: rule.name, chars: hit });
    });

    var lineStyle = (function () {
      var ls = lines0.filter(function (l) { return l && l !== '' && !/^\u0004/.test(l); });
      var shorts = ls.filter(function (l) { return nChars(l) <= 22 && !/[。！？]$/.test(l); });
      return ls.length >= 4 && shorts.length >= 4 && nChars(ls.join('')) <= 420;
    })();

    text = text.replace(/（([^（）]{0,14})(医院|日报|晚报|电视台|新闻|融媒|记者|编辑)\s*）\s*$/gm, '');
    text = text.replace(/（据([^）]{2,24})）/g, '，据$1。').replace(/[，。]{2,}/g, function (m) { return /。/.test(m) ? '。' : '，'; });
    // 18:00 / 18：00 统一写成「18点」，避免冒号在切句时被拆坏
    text = text.replace(/(\d{1,2})[:：](\d{2})(?![\d])/g, function (m, h, mi) {
      return parseInt(mi, 10) === 0 ? h + '点' : h + '点' + mi;
    });
    if (!lineStyle) text = joinBrokenLines(text);
    if ((text.match(/【/g) || []).length !== (text.match(/】/g) || []).length) {
      var brBefore = nChars(text);
      text = text.replace(/【|】/g, '');
      if (nChars(brBefore) - nChars(text) > 0) log.push({ id: 'brk', name: '不配对括号', chars: nChars(brBefore) - nChars(text) });
    }

    /* --- 按块切开，块名交给结构分析 --- */
    var blocks = [];
    var segs = text.split(/\u0004([^\u0004\n]{1,32})\u0004/);
    if (segs.length === 1) blocks.push({ name: '', text: text });
    else {
      if (segs[0].trim()) blocks.push({ name: '', text: segs[0] });
      for (var k = 1; k < segs.length; k += 2) blocks.push({ name: segs[k], text: segs[k + 1] || '' });
    }

    var keptParas = [], dup = 0, junk = 0;
    blocks.forEach(function (b) {
      b.paras = String(b.text).split('\n').map(function (p) { return p.trim(); }).filter(Boolean);
      b.paras = b.paras.filter(function (p) {
        var bare = p.replace(/[\s。，、；：！？…"'“”]/g, '');
        if (bare.length <= 2 && !/\d/.test(bare)) { junk++; return false; }
        if (p.length >= 12) {
          for (var q = 0; q < keptParas.length; q++) {
            if (simOf(p, keptParas[q]) > 0.82) { dup++; return false; }
          }
          keptParas.push(p);
        }
        return true;
      });
    });
    if (dup) log.push({ id: 'dup', name: '重复段落', count: dup });
    if (junk) log.push({ id: 'junkline', name: '栏目碎片', count: junk });

    /* --- 句级去重 --- */
    var seenKeys = [], sentDup = 0;
    blocks.forEach(function (b) {
      // 记住每句出自原第几段：段边界就是「一条」的边界，后面分行时要还原它
      var all = [];
      b.paras.forEach(function (p, pi) {
        splitSentences(p).forEach(function (s) { all.push({ s: s, pi: pi }); });
      });
      var keep = all.filter(function (o) {
        var key = o.s.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
        if (key.length < 8) return true;
        for (var q = 0; q < seenKeys.length; q++) {
          if (simOf(key, seenKeys[q]) > 0.9) { sentDup++; return false; }
        }
        seenKeys.push(key);
        return true;
      });
      b.sents = keep.map(function (o) { return o.s; });
      b.sentPara = keep.map(function (o) { return o.pi; });
    });
    if (sentDup) log.push({ id: 'sentdup', name: '重复句', count: sentDup });

    blocks = blocks.filter(function (b) { return b.sents.length; });
    // 一坨还是分段，看原文有没有分节：
    // 单节稿（一条新闻）句子要接回去，否则每句都成一段、段段短得像提纲；
    // 分节稿（报刊摘要、多条目清单）必须保留分节边界，否则标题和条目会焊成一整块
    // 「多条要闻、每条一两句」的稿子（外盘头条那种），段边界就是条目边界，必须留住；
    // 单条长稿仍把句子接回去，否则每句都成一段
    function joinForBlock(b) {
      if (lineStyle) return '\n';
      var paras = b.paras || [];
      if (paras.length >= 4) {
        var avgS = b.sents.length / paras.length;
        if (avgS <= 4) return '\n';
      }
      return '';
    }
    // 段内接回去、段间换行：条目的边界不能因为句子被接起来就消失
    function blockText(b) {
      var sep = joinForBlock(b);
      if (sep !== '\n') return b.sents.join(sep);
      if (!b.sentPara || b.sentPara.length !== b.sents.length) return b.sents.join('\n');
      var parts = [], cur = [];
      b.sents.forEach(function (sx, i) {
        if (i > 0 && b.sentPara[i] !== b.sentPara[i - 1] && cur.length) { parts.push(cur.join('')); cur = []; }
        cur.push(sx);
      });
      if (cur.length) parts.push(cur.join(''));
      return parts.join('\n');
    }
    var cleaned = tidyFinal(blocks.map(blockText).join('\n'));
    if (cleaned && ((cleaned.match(/【/g) || []).length !== (cleaned.match(/】/g) || []).length)) cleaned = cleaned.replace(/【|】/g, '');

    return {
      text: cleaned,
      title: title,
      blocks: blocks.map(function (b) { return { name: b.name, text: blockText(b) }; }),
      lineStyle: lineStyle,
      topics: topics.slice(0, 3),
      log: log,
      stats: {
        srcChars: srcLen,
        outChars: nChars(cleaned),
        removed: Math.max(0, srcLen - nChars(cleaned)),
        sentences: blocks.reduce(function (a, b) { return a + b.sents.length; }, 0),
        headings: headN
      }
    };
  }
  function tidyFinal(s) {
    return tightSpace(String(s).replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim());
  }

  /* ==========================================================================
     2. 事实账本
     --------------------------------------------------------------------------
     「不编造」的执行层。数字类事实抽成条目，成稿后逐条核对，掉一条就报。
     含事实的句子在手术时只做最轻处理，正是为了保住它。
     ========================================================================== */

  var NUM_RE = /(?:[¥$€£]\s?)?\d+(?:[.,]\d+)*(?:\s?(?:%|％|‰|万|亿|千|百|元|块|美元|倍|折|天|周|个月|月|年|小时|分钟|秒|公里|千米|厘米|公分|米|毫米|微米|克|千克|公斤|吨|台|个|家|人|次|条|篇|名|位|岁|斤|升|度|℃|款|期|档|套|张|份|组|集|部|场|局|GB|MB|KB|TB))?/g;
  var DATE_RE = /(?:\d{4}\s?年(?:\s?\d{1,2}\s?月)?(?:\s?\d{1,2}\s?[日号])?|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}月\d{1,2}[日号]|\d{1,2}[:：]\d{2}|第[一二三四五六七八九十\d]{1,3}季度)/g;

  function normNum(s) {
    return String(s).replace(/[¥$€£\s]/g, '').replace(/,/g, '').replace(/％/g, '%');
  }

  function extractFacts(text) {
    var facts = [];
    var push = function (kind, raw, norm) {
      if (!norm || facts.some(function (f) { return f.norm === norm; })) return;
      facts.push({ kind: kind, raw: String(raw).trim(), norm: norm });
    };
    (String(text).match(DATE_RE) || []).forEach(function (d) { push('date', d, d.replace(/\s/g, '')); });
    (String(text).match(NUM_RE) || []).forEach(function (n) {
      var core = normNum(n);
      var hasUnit = /[^\d.,]/.test(core);
      // 无单位的一两位裸数字多半是序号/编号，不计入关键事实
      if (!hasUnit && core.replace(/\D/g, '').length <= 2) return;
      push('num', n, core);
    });
    (String(text).match(/“[^”]{6,80}”|「[^」]{6,80}」/g) || []).forEach(function (q) {
      push('quote', q, q.slice(1, -1).replace(/\s/g, ''));
    });
    return facts;
  }

  function factCheck(outText, facts) {
    var o = String(outText).replace(/,/g, '').replace(/\s/g, '');
    var kept = [], missing = [];
    facts.forEach(function (f) {
      var probe = String(f.norm).replace(/\s/g, '');
      if (!probe) return;
      (o.indexOf(probe) > -1 ? kept : missing).push(f.raw);
    });
    var n = kept.length + missing.length;
    return { total: n, kept: kept.length, missing: missing, rate: n ? kept.length / n : 1 };
  }

  /* ==========================================================================
     3. 结构分析
     ========================================================================== */

  var BIGWORD = /(赋能|闭环|抓手|组合拳|颗粒度|底层逻辑|顶层设计|护城河|方法论|矩阵|链路|势能|生态位|反哺|对齐|拉通|复用|降本增效|提质增效|协同效应|全链路|一体化|价值最大化)/g;
  var CONN_HEAD = /^(首先|其次|再次|然后|最后|此外|另外|同时|与此同时|综上所述|总而言之|总的来说|值得注意的是|不难看出|由此可见|换句话说|换言之|具体来说|具体而言|简单来说|一方面|另一方面|第一|第二|第三)/;
  var EMPTY_ADV = /(显著|大幅|极大|有效地|全面地|进一步|持续地|不断地|深入地|充分地|更好地|最大限度地|在一定程度上|某种程度上|基本上)/g;
  var RHETORIC = /^(这不仅是|这背后|让我们|值得期待|未来可期|居安思危|任重道远|拭目以待|引发思考|令人深思|不难发现|众所周知|总而言之)/;

  function classify(s) {
    var t = stripPunct(s);
    var types = [];
    if (/\d/.test(t)) types.push('num');
    if (/“[^”]{4,}”|「[^」]{4,}」/.test(t)) types.push('quote');
    if (/(应该|必须|值得|建议|不妨|最好|才是|关键在于|别再|不要再)/.test(t)) types.push('claim');
    if (/[？?]$/.test(t)) types.push('question');
    if (/(我|我们)(当时|那天|去年|记得|第一次|身边|试过|用过)/.test(t)) types.push('story');
    if (/《[^》]{2,20}》/.test(t) || /(公司|集团|大学|学院|研究院|研究所|银行|医院|政府|部门|协会|机构|平台|工厂|产线|品牌|型号|实验室|工作室|门店)/.test(t)) types.push('proper');
    if (RHETORIC.test(t) || CONN_HEAD.test(t) || BIGWORD.test(t)) types.push('rhetoric');
    if (/^(随着|在当今|近年来|当前|如今)[^，]{4,20}(的发展|的推进|的背景下)/.test(t)) types.push('background');
    return types;
  }

  function infoScore(s, i, total) {
    var t = stripPunct(s), len = nChars(t);
    var types = classify(s);
    var sc = 0.18;
    var nums = (t.match(/\d+(?:[.,]\d+)?/g) || []).length;
    sc += Math.min(0.42, nums * 0.13);
    if (types.indexOf('quote') > -1) sc += 0.16;
    if (types.indexOf('proper') > -1) sc += 0.14;
    if (types.indexOf('story') > -1) sc += 0.12;
    if (types.indexOf('claim') > -1) sc += 0.05;
    if (types.indexOf('background') > -1) sc -= 0.16;
    if (types.indexOf('rhetoric') > -1) sc -= 0.28;
    var pos = total > 2 ? i / (total - 1) : 0.5;
    sc += (1 - Math.abs(pos - 0.2)) * 0.06;
    if (len > 70 && nums === 0) sc -= 0.12;
    if (len < 8) sc -= 0.1;
    if (/(涨|跌|掉|升|降|砍|涨到|跌到|新增|减少|卖出|买下|上线|下架|停|开|关|改|换|裁|招|投产|交付|投诉|起诉|罚款|退款|涨价|降价)/.test(t)) sc += 0.1;
    return Math.max(0.02, Math.min(1, sc));
  }

  var STOP = ('的了是在和与也就都而及这那有为对从到把被让给不就还又很更最一二三四五六七八九十'
    + '需要看见可以已经正在没有就是那个一个我们他们因为所以但是如果还是可能目前以及通过进行成为出现开始继续提供包括不同真正其实很多不少一些这种那种其中同时此外比如例如由于虽然无论只要只是并且而且什么怎么为什么这样那样一直还是然后之后之前之间以后以前东西情况问题方面时候地方能够应该知道觉得认为表示显示指出')
    .split('');

  function keywords(text, n) {
    var clean2 = String(text).replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, ' ');
    var freq = {};
    clean2.split(/\s+/).forEach(function (seg) {
      for (var len = 4; len >= 2; len--) {
        for (var i = 0; i + len <= seg.length; i++) {
          var g = seg.substr(i, len);
          if (!isCJK(g[0]) || STOP.indexOf(g[0]) > -1) continue;
          if (STOP.indexOf(g[g.length - 1]) > -1) continue;
          var w = len === 2 ? 3 : len === 3 ? 2.2 : 1.6;
          freq[g] = (freq[g] || 0) + w;
        }
      }
    });
    var hits = Object.keys(freq).filter(function (g) {
      if (/^(什么|怎么|这个|那个|我们|他们|你们|自己|一个|一些|很多|这样|那样|如果|但是|因为|所以|而且|然后|其中|同时)/.test(g)) return false;
      return freq[g] >= (g.length >= 3 ? 3.2 : 5);
    }).map(function (g) { return { w: g, s: freq[g] * (g.length + 0.6) }; });
    hits.sort(function (a, b) { return b.s - a.s; });
    var out = [];
    for (var i = 0; i < hits.length && out.length < n; i++) {
      var w2 = hits[i].w, dup = false;
      for (var j = 0; j < out.length; j++) {
        if (out[j].indexOf(w2) > -1 || w2.indexOf(out[j]) > -1) { dup = true; break; }
      }
      if (!dup) out.push(w2);
    }
    return out;
  }

  function subjectOf(s) {
    var t = stripPunct(s).replace(/^[（(【\[]\d+[)）】\]]\s*/, '');
    var m = t.match(/^([\u4e00-\u9fa5A-Za-z0-9]{2,14}?)(?=在|于|将|把|已|正|向|对|与|和|宣布|发布|推出|上线|表示|认为|称|用|靠|能|的)/);
    if (!m) return '';
    var sub = m[1];
    if (sub.length < 2) return '';
    if (CONN_HEAD.test(sub) || /^(这|那|它|他|她|我|我们|他们|目前|如今|现在|近日|昨天|今天|今年|去年)$/.test(sub)) return '';
    return sub;
  }

  function analyze(cleanedText, blocks) {
    var sents = [];
    if (blocks && blocks.length && blocks.some(function (b) { return b.text; })) {
      blocks.forEach(function (b) {
        splitSentences(b.text).forEach(function (s) { sents.push({ t: s, sec: b.name || '' }); });
      });
    } else {
      splitSentences(cleanedText).forEach(function (s) { sents.push({ t: s, sec: '' }); });
    }
    var total = sents.length;
    var items = sents.map(function (o, i) {
      return {
        t: o.t, idx: i, sec: o.sec,
        len: nChars(stripPunct(o.t)),
        types: classify(o.t),
        score: infoScore(o.t, i, total),
        sub: subjectOf(o.t)
      };
    });
    var max = items.reduce(function (a, b) { return Math.max(a, b.score); }, 0.1);
    items.forEach(function (x) { x.rel = x.score / max; });

    /* 分节：优先用原文小标题；没有就按关键词共现聚类 */
    var sections = [];
    if (sents.some(function (s) { return s.sec; })) {
      var bySec = {};
      items.forEach(function (it) {
        if (!bySec[it.sec]) { bySec[it.sec] = { name: it.sec, key: it.sec, items: [] }; sections.push(bySec[it.sec]); }
        bySec[it.sec].items.push(it);
      });
    } else {
      var kws0 = keywords(cleanedText, 12);
      var cur = null;
      items.forEach(function (it) {
        var hit = kws0.slice(0, 8).find(function (k) { return it.t.indexOf(k) > -1; });
        if (!cur || (hit && cur.key !== hit && cur.items.length >= 2)) {
          cur = { name: hit || '', key: hit || '', items: [] };
          sections.push(cur);
        }
        cur.items.push(it);
      });
    }
    /* 过短的节并进上一节，免得一篇稿切成十几块 */
    var secs = [];
    sections.forEach(function (sec) {
      var len = nChars(sec.items.map(function (x) { return x.t; }).join(''));
      var lastSec = secs[secs.length - 1];
      if (lastSec && len < 110) {
        lastSec.items = lastSec.items.concat(sec.items);
        if (!lastSec.name) lastSec.name = sec.name;
      } else secs.push({ name: sec.name, items: sec.items.slice() });
    });
    secs.forEach(function (sec) {
      sec.items.forEach(function (it) { it.key = sec.name; });
      sec.len = nChars(sec.items.map(function (x) { return x.t; }).join(''));
      sec.lead = (sec.items.filter(function (x) { return x.rel > 0.5; })[0] || sec.items[0]).t;
    });

    var facts = extractFacts(cleanedText);
    var numDensity = facts.filter(function (f) { return f.kind === 'num'; }).length / Math.max(1, nChars(cleanedText) / 100);
    var avgLen = items.reduce(function (a, b) { return a + b.len; }, 0) / Math.max(1, total);

    return {
      text: cleanedText, items: items, sents: sents.map(function (x) { return x.t; }),
      keywords: keywords(cleanedText, 12), sections: secs, facts: facts,
      srcLen: nChars(cleanedText), sentCount: total, avgLen: avgLen, numDensity: numDensity,
      hero: (items.slice().sort(function (a, b) { return b.score - a.score; })[0] || {}).t || '',
      subjects: uniq(items.map(function (x) { return x.sub; }).filter(Boolean)).slice(0, 5)
    };
  }

  /* ==========================================================================
     4. AI 味检测：可量化维度
     --------------------------------------------------------------------------
     AI 文本有一批稳定的统计学指纹：连接词密度、空转大词、句长方差过小、
     段落开头同构、结尾升华、排比三连、缺具体数字。每项都能测，加权重后
     是一个可解释的分数。此分只用于内部准出，不冒充任何检测器的结论。
     ========================================================================== */

  var TELLS = [
    { id: 'connective', name: '连接词堆叠', w: 5, cap: 20, re: /(首先|其次|再次|最后|此外|另外|与此同时|综上所述|总而言之|总的来说|值得注意的是|不难看出|由此可见|换句话说|换言之|具体来说|具体而言|简单来说|一方面|另一方面)/g },
    { id: 'bigword', name: '空转大词', w: 6, cap: 24, re: BIGWORD },
    { id: 'emptyadv', name: '空转副词', w: 3.5, cap: 17, re: EMPTY_ADV },
    { id: 'parallel', name: '排比/对仗', w: 9, cap: 18 },
    { id: 'notbut', name: '「不是…而是」模板', w: 7, cap: 14, re: /不是[^。！？]{2,22}，?而是/g },
    { id: 'notonly', name: '「不仅…而且」模板', w: 5, cap: 10, re: /不仅[^。！？]{2,20}(?:而且|还|也)/g },
    { id: 'elevate', name: '结尾升华', w: 9, cap: 18, re: /(这不仅是|这背后[^。]{0,10}是|值得期待|未来可期|让我们|共勉|致敬每一位|愿每一个|这才是真正的)/g },
    { id: 'rhetq', name: '反问开场', w: 7, cap: 14, re: /(你是否|你有没有|是不是也|有没有想过|你可曾)/g },
    { id: 'nosource', name: '无主体数据', w: 6, cap: 12, re: /(数据显示|研究表明|据统计|调查显示|有数据显示|专家表示)/g },
    { id: 'colonlist', name: '四字冒号清单', w: 6, cap: 12, re: /^[\u4e00-\u9fa5]{2,6}：[^\n]{6,}/gm },
    { id: 'emoji', name: 'emoji 密度', w: 4, cap: 8 },
    { id: 'punch', name: '标点滥用', w: 3, cap: 6, re: /(！！+|？？+|——[^—]{0,20}——)/g }
  ];

  function stdev(arr) {
    if (!arr.length) return 0;
    var m = arr.reduce(function (a, b) { return a + b; }, 0) / arr.length;
    var v = arr.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / arr.length;
    return Math.sqrt(v);
  }

  function detect(text) {
    var t = String(text || '');
    var dims = [], total = 0;
    var sents = splitSentences(t);
    var lens = sents.map(function (s) { return nChars(stripPunct(s)); }).filter(Boolean);
    var chars = Math.max(1, nChars(t));

    TELLS.forEach(function (rule) {
      var n = 0;
      if (rule.re) {
        var src = t;
        // 引号里的词是引述（「机构热议稳市场“组合拳”」），不能算作者的空转大词
        if (rule.id === 'bigword') src = t.replace(/“[^”]{0,20}”|「[^」]{0,20}」/g, '');
        var m = src.match(rule.re); n = m ? m.length : 0;
      }
      if (rule.id === 'parallel') {
        if ((t.match(/^· /gm) || []).length >= 2) return;
        var streak = 1;
        for (var i = 1; i < lens.length; i++) {
          if (Math.abs(lens[i] - lens[i - 1]) <= 3 && lens[i] >= 12 && lens[i] <= 40) streak++;
          else { if (streak >= 3) n += 1; streak = 1; }
        }
        if (streak >= 3) n += 1;
      }
      if (rule.id === 'emoji') {
        var em = (t.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF]/g) || []).length;
        n = em / (chars / 30) >= 1 ? Math.round(em / (chars / 60)) : 0;
      }
      if (!n) return;
      var s = Math.min(rule.cap, n * rule.w);
      total += s;
      dims.push({ id: rule.id, name: rule.name, hits: n, score: Math.round(s) });
    });

    var sd = stdev(lens), avg = lens.length ? lens.reduce(function (a, b) { return a + b; }, 0) / lens.length : 0;
    if (lens.length >= 4 && (sd < 6.5 || (sd < 9 && avg > 26))) {
      var s1 = Math.round(sd < 4.5 ? 17 : 11);
      total += s1;
      dims.push({ id: 'rhythm', name: '句长过于均匀', hits: Math.round(sd * 10) / 10, score: s1, note: '句长标准差 ' + (Math.round(sd * 10) / 10) + '，低于 9 读起来像机器念稿' });
    }

    var paras = t.split(/\n+/).map(function (p) { return p.trim(); }).filter(function (p) { return p.length > 12; });
    var bulletBody = (t.match(/^· /gm) || []).length >= 2;
    if (paras.length >= 3 && !bulletBody) {
      var sameHead = 0, headPrev = '';
      paras.forEach(function (p) {
        var h = p.slice(0, 2);
        if (headPrev && h === headPrev) sameHead++;
        headPrev = h;
      });
      if (sameHead >= 1) {
        var s2 = Math.min(10, sameHead * 5);
        total += s2;
        dims.push({ id: 'parahead', name: '段落开头同构', hits: sameHead, score: s2 });
      }
    }

    var deN = (t.match(/的/g) || []).length;
    if (deN / chars > 0.055 && chars > 120) {
      var s3 = Math.round(Math.min(9, (deN / chars - 0.05) * 260));
      if (s3 > 0) { total += s3; dims.push({ id: 'dechain', name: '「的」链过长', hits: deN, score: s3 }); }
    }

    var numN = (t.match(/\d+(?:[.,]\d+)?/g) || []).length;
    var dens = numN / (chars / 100);
    if (dens < 0.35 && chars > 200) {
      var s4 = dens < 0.15 ? 10 : 5;
      total += s4;
      dims.push({ id: 'novague', name: '缺具体数字', hits: numN, score: s4, note: '每百字只有 ' + (Math.round(dens * 100) / 100) + ' 个数字' });
    }

    var score = Math.max(0, Math.min(100, Math.round(total)));
    dims.sort(function (a, b) { return b.score - a.score; });
    return {
      score: score, dims: dims, avgLen: Math.round(avg), sd: Math.round(sd * 10) / 10,
      sentences: sents.length, pass: score <= 28,
      verdict: score <= 18 ? '自然' : score <= 28 ? '可用' : score <= 50 ? '偏机器' : '机器腔明显'
    };
  }

  /* ==========================================================================
     5. 去 AI 味：只减不编
     --------------------------------------------------------------------------
     升华段、反问句、无主体数据——整句删掉比换一句更"素"的写法更像人，
     因为真人写稿本来就不会硬塞这些。删句必须按句边界走：
     按正则删词会留下「…的是，随着」这种半截句子。
     ========================================================================== */

  var PLAIN = {
    '赋能': '帮上忙', '闭环': '走完一圈', '抓手': '着力点', '组合拳': '几手连着来',
    '颗粒度': '细致程度', '底层逻辑': '根上的原因', '顶层设计': '整体规划', '护城河': '别人抢不走的东西',
    '方法论': '做法', '矩阵': '一套组合', '链路': '流程', '势能': '势头', '生态位': '位置',
    '反哺': '反过来帮', '对齐': '统一', '拉通': '打通', '复用': '接着用', '降本增效': '省钱提效',
    '提质增效': '提质提效', '协同效应': '配合起来的效果', '全链路': '从头到尾', '一体化': '合成一套',
    '价值最大化': '把好处用足'
  };

  /* 按行处理，保住段落与小标题：整篇 join('') 会把稿子压成一块 */
  function dropSentences(text, pred) {
    return String(text).split('\n').map(function (line) {
      var l = line.trim();
      if (!l) return '';
      if (/^(##|#|·)/.test(l)) return l;
      return splitSentences(l).filter(function (s) { return !pred(stripPunct(s), s); }).join('');
    }).join('\n').replace(/\n{3,}/g, '\n\n');
  }

  function deAI(text, level) {
    var t = String(text || '');
    var lv = Number(level || 2);

    // 1) 升华 / 空转整句删
    t = dropSentences(t, function (plain) {
      if (RHETORIC.test(plain)) return true;
      if (/(未来可期|值得期待|让我们|共勉|致敬每一位|愿每一个|这才是真正的|这不仅是[^。]{0,30}更是)/.test(plain)) return true;
      if (/^(总之|总而言之|综上)/.test(plain) && !/\d/.test(plain)) return true;
      return false;
    });

    // 2) 句首连接词
    t = t.replace(/(^|\n|。|！|？)(首先|其次|再次|然后|此外|另外|与此同时|综上所述|总而言之|总的来说|值得注意的是|不难看出|由此可见|换句话说|换言之|具体来说|具体而言|简单来说|一方面|另一方面)[，、]?/g,
      function (m, p) { return p; });

    // 3) 大词不再「换个说法」——同义词替换是机器换皮，语义一崩就是「帮上忙公募基金」。
    //    BIGWORD 只留在 detect 里扣分，正文一个字不动。

    // 4) 空转副词
    t = t.replace(EMPTY_ADV, '');

    // 5) 「不是A，而是B」→ 倒装「B，不是A」，连句首的「这/那」一起搬走，
    //    否则会剩一个孤零零的「这」
    t = t.replace(/((?:这|那))?不是([^。！？，]{2,20})，(?:而)?是([^。！？]{2,30})/g, function (m, dem, a, b) {
      return stripPunct(b) + '，不是' + stripPunct(a);
    });

    // 6) 「不仅A，而且B」→ 拆两句
    t = t.replace(/不仅([^。！？]{2,20})，(?:而且|还|也)([^。！？]{2,26})/g, function (m, a, b) {
      return a + '。' + b + '。';
    });

    // 7) 反问 → 陈述
    t = t.replace(/(你是否|你有没有|你可曾|是不是也)([^。！？]{2,26})[？?]/g, function (m, w, rest) {
      var r = rest.replace(/^(想过|遇到过|经历过|觉得|发现)/, '');
      return '很多人问过' + r + '这件事。';
    });

    // 8) 无主体数据 → 降级，保留后面的数字
    t = t.replace(/(^|\n)(数据显示|研究表明|据统计|调查显示|有数据显示|专家表示)[，、]?/g, '$1能看到的是，');

    // 9) 四字冒号清单 → 逗号句
    t = t.replace(/^([\u4e00-\u9fa5]{2,6})：([^\n]{6,42})$/gm, function (m, a, b) {
      if (/^(先说结论|判断写在这儿|结论|边界|省流|分点|要点|站得住|要忍|优点|缺点|槽点|观察|感受|钩子|标题)/.test(a)) return m;
      return a + '这块，' + b;
    });

    // 10) 标点
    t = t.replace(/([！？])\1+/g, '$1').replace(/——[^—\n]{0,18}——/g, '，');
    t = t.replace(/([，。；：])[，。；：]/g, '$1');

    if (lv >= 2) t = breakParallel(t);
    return tidy(t);
  }

  function breakParallel(text) {
    return String(text).split('\n').map(function (line) {
      var l = line.trim();
      if (!l || /^(##|#|·)/.test(l)) return line;
      var sents = splitSentences(l);
      if (sents.length < 3) return line;
      var out = [];
      for (var i = 0; i < sents.length; i++) {
        var a = sents[i], b = sents[i + 1], c = sents[i + 2];
        if (b && c) {
          var la = nChars(stripPunct(a)), lb = nChars(stripPunct(b)), lc = nChars(stripPunct(c));
          var close = Math.abs(la - lb) <= 3 && Math.abs(lb - lc) <= 3 && la >= 12 && la <= 40;
          var sameTail = /(的|了)$/.test(stripPunct(a)) && /(的|了)$/.test(stripPunct(b));
          if (close && sameTail) {
            out.push(stripPunct(a) + '，' + stripPunct(b) + '。');
            i += 1; continue;
          }
        }
        out.push(a);
      }
      return out.join('');
    }).join('\n');
  }

  // 稿内重复句清理：同一句（相似度≥0.82）出现两次，只留第一次
  function dedupeSents(body) {
    var seen = [];
    return String(body).split('\n').map(function (para) {
      var ss = splitSentences(para);
      var keep = [];
      ss.forEach(function (t) {
        var x = stripPunct(t);
        if (nChars(x) < 8) { keep.push(t); return; }
        var dup = seen.some(function (y) {
          if (simOf(y, x) >= 0.82) return true;
          var shortOne = nChars(y) <= nChars(x) ? y : x;
          var longOne = nChars(y) <= nChars(x) ? x : y;
          return nChars(shortOne) >= 10 && (longOne.indexOf(shortOne) === 0 || longOne.indexOf(shortOne) > -1);
        });
        if (dup) return;
        seen.push(x); keep.push(t);
      });
      return keep.join('');
    }).filter(function (x) { return nChars(x) > 0; }).join('\n');
  }

  function tidy(t) {
    return tightSpace(String(t)
      .replace(/(^|\n)[，。、；：]+/g, '$1')
      .replace(/[，、]+。/g, '。').replace(/。\s*，/g, '。')
      .replace(/。。+/g, '。')
      .replace(/([？！?!])。/g, '$1')
      .replace(/，([？！])/g, '$1')
      .replace(/【|】/g, '')   // 编者注用的方括号，去掉后句子照样读
      .replace(/([^\d\s]):(?=[^\d])/g, '$1：')
      .replace(/(^|\n)(.*)$/gm, function (m) {
        var opens = (m.match(/“/g) || []).length, closes = (m.match(/”/g) || []).length;
        if (opens > closes) return m + '”';
        if (closes > opens) return m.replace(/”/, '');
        return m;
      })
      .replace(/，+，/g, '，')
      .replace(/(^|\n)[^\S\n]+/g, '$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim());
  }

  /* ==========================================================================
     6. 通顺度闸门
     --------------------------------------------------------------------------
     规则引擎最大的风险不是"不像人"，是"不像话"：拆句拆出半截、
     删连接词删出断头句。三个可测指标拦住：
       fragment 碎片句（<8 字且无数字）
       orphan   断头句（以 的/是/而/不在 开头）
       verbless 无谓语长句（≥22 字却没有动词标记）
     ========================================================================== */

  var ORPHAN_HEAD = /^(的|地|是|以及|和|与|不在|只是|才|则|并且|还有|然后)/;
  var VERB_RE = /(是|有|在|了|着|过|能|会|要|把|被|让|给|对|向|从|比|达到|增加|减少|下降|上升|超过|成为|出现|开始|继续|提供|包括|发布|表示|认为|宣布|推出|上线|停|涨|跌|掉|砍|换|改|供货|采购|签约|交付|投产|裁员|走|来|去|说|看|用|做|算|占|约为|意味|导致|造成|属于|存在|需要|决定|公布|证实|回应|透露|预计|反映|显示|标注|登上|领涨|领跌|封板|投票|入围|缩量|放量|上涨|下跌|回落|走强|走弱|净买入|收涨|收跌|成交|站住|留到|赢下|说明|拿到|放送|举行|开赛|对阵|焦点战|战胜|击败|负于|打出|拿下|夺得|收获|夺冠|获奖|提名|获胜)/;

  function fluency(text) {
    var sents = splitSentences(text).map(stripPunct)
      .filter(function (s) { return s && !/^[#·\-]/.test(s) && !/[：:]$/.test(s); })
      .filter(function (s) { return !/(你怎么看|你们怎么看|评论区|点个赞|关注我|转发|留言)/.test(s); });
    var frag = 0, orph = 0, verbless = 0;
    sents.forEach(function (s) {
      var bare = s.replace(/[\s，。！？、；：]/g, '');
      if (nChars(bare) < 8 && !/\d/.test(bare)) frag++;
      else if (ORPHAN_HEAD.test(bare)) orph++;
      else if (nChars(bare) >= 22 && !VERB_RE.test(bare)) {
        // 纯参数/数据枚举句（三个以上数字）不算病句
        var nums = (bare.match(/\d+/g) || []).length;
        if (nums < 3) verbless++;
      }
    });
    var n = Math.max(1, sents.length);
    var score = Math.round((frag * 1.6 + orph * 1.8 + verbless * 1.2) / n * 100);
    return {
      score: score, sentences: sents.length, fragment: frag, orphan: orph, verbless: verbless,
      pass: score <= 25 && frag <= 1 && orph <= 0
    };
  }

  /* 修通顺：断头句并回上一句，碎片并入邻句。只动标点，不动词序 */
  function repairFluency(text) {
    return String(text).split('\n').map(function (line) {
      var l = line.trim();
      if (!l) return '';
      if (/^(##|#|·|- )/.test(l) || /[：:]$/.test(l)) return l;   // 标题/分点/标签行不动
      var sents = splitSentences(l).map(function (s) { return s.trim(); }).filter(Boolean);
      var out = [];
      sents.forEach(function (s) {
        var bare = stripPunct(s);
        var isOrphan = ORPHAN_HEAD.test(bare) && out.length;
        var isFrag = nChars(bare) < 8 && !/\d/.test(bare) && out.length;
        if (isOrphan) {
          var join = bare.replace(ORPHAN_HEAD, '');
          if (!join) { out.pop(); return; }
          out[out.length - 1] = stripPunct(out[out.length - 1]) + '，' + stripPunct(join) + '。';
          return;
        }
        if (isFrag) {
          out[out.length - 1] = stripPunct(out[out.length - 1]) + '，' + bare + '。';
          return;
        }
        out.push(bare + '。');
      });
      return out.join('');
    }).join('\n').replace(/\n{3,}/g, '\n\n');
  }

  /* ==========================================================================
     7. 句子手术
     --------------------------------------------------------------------------
     替代「同义词替换」的核心。改的是句子骨架，用词还是原文的：
       · 长句在逗号处断，但左半句必须有谓语，否则宁可不拆
       · 含事实的句子只做最轻的处理，数字/引语先上锁
       · 「进行了研究」→「研究」「在…的情况下」→「在…时」
     ========================================================================== */

  function protect(s) {
    var store = [];
    var code = function (n) {
      var x = '';
      n += 1;
      while (n > 0) { n--; x = String.fromCharCode(65 + (n % 26)) + x; n = Math.floor(n / 26); }
      return x;
    };
    var out = String(s).replace(/\b[A-Za-z][A-Za-z0-9]*(?:\s?\d+[A-Za-z0-9]*)?\b/g, function (m) {
      store.push(m); return '\u0003' + code(store.length - 1) + '\u0003';
    }).replace(NUM_RE, function (m) {
      store.push(m); return '\u0001' + (store.length - 1) + '\u0001';
    }).replace(/“[^”]{4,80}”|「[^」]{4,60}」|《[^》]{2,30}》/g, function (m) {
      store.push(m); return '\u0002' + (store.length - 1) + '\u0002';
    });
    return { text: out, store: store };
  }
  function restore(s, store) {
    // 书名号/引号里可能又套着数字占位符，一次替换解不干净，得反复解到没有占位符为止
    var t = String(s);
    var decode = function (x) {
      var n = 0;
      for (var i = 0; i < x.length; i++) n = n * 26 + (x.charCodeAt(i) - 64);
      return n - 1;
    };
    for (var k = 0; k < 5; k++) {
      var before = t;
      t = t.replace(/\u0001(\d+)\u0001/g, function (m, i) { return store[i] || ''; })
           .replace(/\u0002(\d+)\u0002/g, function (m, i) { return store[i] || ''; })
           .replace(/\u0003([A-Z]+)\u0003/g, function (m, i) { return store[decode(i)] || ''; });
      if (t === before) break;
    }
    return t;
  }

  function dropLeadingConn(s) {
    var t = String(s);
    var conns = ['与此同时', '此外', '另外', '同时', '然后', '接着', '于是', '首先', '其次', '再次', '最后', '总之', '总的来说', '综上所述',
      '值得注意的是', '不难看出', '由此可见', '换句话说', '换言之', '具体来说', '具体而言', '简单来说', '事实上', '实际上', '其实',
      '也就是说', '另外一方面'];
    for (var i = 0; i < conns.length; i++) {
      var re = new RegExp('^' + conns[i] + '([，、]|\\s)');
      if (re.test(t)) {
        var cut = t.replace(re, '');
        if (nChars(cut) >= 10) return cut;
      }
    }
    return t;
  }

  function deVerbal(s) {
    return String(s)
      .replace(/进行(了|着)?(调查|研究|测试|分析|讨论|评估|优化|改造|升级|检查|统计|整理|核对|验证)/g, '$2$1')
      .replace(/进行了(一次|一场|一轮|一番)/g, '$1')
      .replace(/对于/g, '对')
      .replace(/在(.{2,12})的情况下/g, '在$1时')
      .replace(/在(.{2,10})的基础上/g, '在$1之上')
      .replace(/(?:非常|十分|极为|极其|相当)/g, '')
      .replace(/(?:基本上|大体上|某种程度上|在一定程度上)/g, '')
      .replace(/使得/g, '让')
      .replace(/由于/g, '因为')
      .replace(/及其/g, '和')
      .replace(/诸如/g, '像')
      .replace(/共计/g, '共')
      .replace(/高达/g, '达到');
  }

  function splitLong(s, max) {
    if (/[【《]/.test(s) && nChars(s) <= 90) return [s];
    max = max || 40;
    var t = stripPunct(s);
    if (nChars(t) <= max) return [t];
    var pieces = t.split(/，|；/).filter(function (x) { return nChars(x) > 1; });
    if (pieces.length < 2) return [t];

    // 断点必须两边都有谓语，否则就是「据…日志。」这种半截
    for (var cut = pieces.length - 1; cut >= 1; cut--) {
      var left = pieces.slice(0, cut).join('，');
      var right = pieces.slice(cut).join('，');
      // 引号没配对的地方不能断，断下去就是「先说。更不能“清退。”」
      var ql = (left.match(/[“「]/g) || []).length, qr = (left.match(/[”」]/g) || []).length;
      if (ql !== qr) continue;
      // 右半边从「让/使得/把/给」开头读起来是半句
      if (/^[让使得使把给对向由]/.test(right) || /^(?:形成|产生|成为|导致|造成|带来|变成|构成|延续|属于|用于|进而|从而|暗示|意味|表明|说明|显示|可见)/.test(right)) continue;
      if (nChars(left) >= Math.min(16, max * 0.5) && nChars(right) >= 10
        && VERB_RE.test(left) && VERB_RE.test(right)) {
        return [left, right];
      }
    }
    // 连词本身是句界，「而/但/因此」处可以安全断
    var m = t.match(/([^，]{12,})(而且|并且|但是|因此|所以|从而)([^，]{10,})/);
    if (m && nChars(m[1]) >= 12 && nChars(m[3]) >= 10) {
      return [m[1], m[3]];
    }
    return [t];
  }

  function cutDeChain(s) {
    return String(s).replace(/((?:[\u4e00-\u9fa5]{2,6}的){3,})/g, function (m) {
      var parts = m.split('的');
      var head = parts.pop();
      return parts.join('的') + '，' + head;
    });
  }

  /* 标点配对收尾：逐句检查引号/括号，缺哪边补哪边、多哪边删哪边。
     不做「句号改逗号」那种跨句拉扯，否则整段会被一串没闭合的引号粘成一大句。 */
  function fixQuoteBreaks(text) {
    return String(text).split('\n').map(function (line) {
      if (!line.trim()) return line;
      return splitSentences(line).map(function (sent) {
        var s = sent;
        [['“', '”'], ['「', '」'], ['（', '）'], ['《', '》']].forEach(function (pair) {
          var o = (s.match(new RegExp(pair[0], 'g')) || []).length;
          var c = (s.match(new RegExp(pair[1], 'g')) || []).length;
          while (o > c) { s = s.replace(pair[0], ''); o--; }          // 多出来的左符号直接去掉
          while (c > o) { s = s.replace(pair[1], ''); c--; }          // 多出来的右符号也去掉
        });
        return s;
      }).join('').replace(/。([更却也而并还又才就])([^。！？]{2,26}。)/g, '，$1$2').replace(/，。/g, '。');
    }).join('\n');
  }

  function surgery(s, opts) {
    opts = opts || {};
    var factual = !!opts.factual;
    var p = protect(s);
    var t = p.text;
    if (!factual) {
      t = dropLeadingConn(t);
      t = deVerbal(t);
      t = cutDeChain(t);
    }
    var tail = /[？?]\s*$/.test(String(s).trim()) ? '？' : (/[！!]\s*$/.test(String(s).trim()) ? '！' : '。');
    var parts = splitLong(t, opts.max || 40);
    return parts.map(function (x, i) {
      var end = i === parts.length - 1 ? tail : '。';
      var xs = restore(String(x), p.store).trim();
      // 句内本来带问号的，保留问号，不改写成句号
      if (/[？?]$/.test(xs)) end = '？';
      // 句尾的右引号/右书名号是原文的，别被 stripPunct 吃掉
      var q = /[”」》]$/.test(xs) ? xs.slice(-1) : '';
      return stripPunct(q ? xs.slice(0, -1) : xs) + q + end;
    });
  }

  /* ==========================================================================
     8. 平台形态
     ========================================================================== */

  var PLAT = {
    toutiao: { name: '今日头条', max: 760, sentMax: 34, para: 2, stage: '结论先行 · 3–5 段 · 落到普通人', tags: 0 },
    baijia: { name: '百家号', max: 900, sentMax: 38, para: 2, stage: '5W 导语 · 背景补全 · 第三人称', tags: 0 },
    wechat: { name: '公众号', max: 1200, sentMax: 42, para: 3, stage: '场景开场 · 小标题 · 收在判断', tags: 0, sub: true },
    xhs: { name: '小红书', max: 420, sentMax: 26, para: 1, stage: '钩子 · 分点 · 感受 · 标签', tags: 5 },
    douyin: { name: '抖音口播', max: 300, sentMax: 18, para: 1, stage: '3 秒钩子 · 一句一信息 · 念得顺', tags: 0 },
    zhihu: { name: '知乎', max: 1000, sentMax: 42, para: 2, stage: '结论 · 分条论据 · 边界', tags: 0 },
    bili: { name: 'B站专栏', max: 1000, sentMax: 40, para: 3, stage: '先说结论 · 小标题 · 省流', tags: 2, sub: true },
    coolapk: { name: '酷安', max: 600, sentMax: 30, para: 1, stage: '结论 · 优点 · 槽点 · 谁该买', tags: 1 },
    bee: { name: '网易小蜜蜂', max: 420, sentMax: 26, para: 1, stage: '先表态 · 观察 · 抛问题', tags: 2 },
    weibo: { name: '微博', max: 220, sentMax: 30, para: 1, stage: '一段态度 · 一个事实 · 话题词', tags: 2 }
  };

  /* 取最结实的一截：优先带数字的半句；超长在标点处断，
     绝不把「10 月 14 日」砍成两半 */
  function safeCut(str, max) {
    var s = String(str);
    if (nChars(s) <= max) return s;
    // 在 max 以内找最后一个「前后都不是数字」的位置，保证数字不被砍成两半
    var cut = 0, limit = Math.min(s.length, max + 2);
    for (var i = 1; i < limit; i++) {
      var prev = s[i - 1], next = s[i];
      if (!/[0-9A-Za-z一二三四五六七八九十百千万亿]/.test(prev) && !/[0-9A-Za-z一二三四五六七八九十百千万亿]/.test(next) && !/[，、]/.test(prev)) cut = i;
    }
    if (!cut) {
      // 往前延：宁可多两三个字，也不能停在「10月1」这种断口
      for (var j = limit; j < Math.min(s.length, max + 8); j++) {
        if (!/[0-9A-Za-z一二三四五六七八九十百千万亿]/.test(s[j - 1]) && !/[0-9A-Za-z一二三四五六七八九十百千万亿]/.test(s[j])) { cut = j; break; }
      }
      if (!cut) cut = max;
    }
    var head = s.slice(0, cut);
    // 从句中起头会读成半截：从左边的「的/在/把/与」之后重开
    var idx = head.lastIndexOf('，');
    if (idx > 3 && nChars(head.slice(idx + 1)) >= 8) head = head.slice(idx + 1);
    head = stripPunct(head);
    // 断在「首次要求选手佩」这种半截上不能忍：退到那个词之前
    for (var k = 0; k < 8; k++) {
      var m = head.match(/(?:首次要求|首次|要求|需要)(?:选手|参赛者|跑者)?$|(?:佩戴|佩|戴|参加|参与|举办|举行|报名|选)$/);
      if (!m) break;
      head = head.slice(0, head.length - m[0].length);
    }
    return head.replace(/(?:同时|并且|而且|然后|所以|因此|而)$/, '');
  }

  /* 取一句里最结实的一截。preferFirst=true 时按原文语序取前半句（分点用），
     否则优先取含数字的那一截（标题/钩子用） */
  function punchOf(s, max, preferFirst) {
    var pr = protect(stripPunct(String(s)).replace(/^(?:据悉|据了解|据报道|消息称|有消息称|实际上|事实上|目前)[，、]?/, ''));
    var t = pr.text;
    max = max || 22;
    var pieces = t.split(/，|；|、/).filter(function (x) { return nChars(x) > 3; });
    var pick;
    if (preferFirst) {
      // 从第一片开始拼，拼到接近 max 为止，保证句子从主语起头
      pick = '';
      for (var i = 0; i < pieces.length; i++) {
        if (nChars(pick + '，' + pieces[i]) > max && pick) break;
        pick = pick ? pick + '，' + pieces[i] : pieces[i];
      }
      pick = pick || pieces[0] || t;
    } else {
      var valid = pieces.filter(function (x) { return !BAD_TAIL.test(x) && !BAD_HEAD.test(x); });
      pick = valid.filter(function (x) { return /\d/.test(x); })[0] || valid[0] || pieces[0] || t;
    }
    pick = restore(nChars(pick) <= max ? pick : safeCut(pick, max), pr.store);
    return pick;
  }

  var BAD_TAIL = /(?:的|地|得|把|被|对|向|从|与|和|及|或|也|并|以及|包括|例如|比如|提到|表示|认为|指出|称|说明|显示|发现|在于|为|于|是|不|没|更|最|会|能|要|想|说|做|让|给|用|去|来|到|成|有)$/;
  var BAD_HEAD = /^(的|地|得|被|对|向|从|与|和|及|或|也|并|以及|而且|同时|就|都|而|但|却|这|那|它|其|为了|随着|因为|如果|若|让|把|将|在|靠|即|另|此外|然后|后来|接着|随后|至少|甚至|其次|再者|另外|依托|基于|通过|利用|凭借|作为|大家|各位|你们|人家|我是说|什么|其实|总之)/;

  /* 从句子里切出「能独立成句」的片段：按逗号切，只留 8–max 字、
     有谓语、不以上下文虚词开头或结尾的那些。宁可少一条，不留半截。 */
  function clausesOf(s, max) {
    var parts = String(s).split(/[，,；;：:]/);
    var expanded = [];
    parts.forEach(function (p) {
      var sub = p.split('、');
      // 只有「12月12日…、12月16日…、12月31日…」这类多条并列，才按顿号拆
      var dated = sub.filter(function (x) { return /^\s*\d{1,2}月\d{1,2}日/.test(x); });
      if (sub.length >= 3 && dated.length >= 2) { sub.forEach(function (x) { expanded.push(x); }); }
      else expanded.push(p);
    });
    return expanded.map(function (x) { return stripPunct(x); })
      .filter(function (p) {
        var n = nChars(p);
        if ((p.match(/《/g) || []).length !== (p.match(/》/g) || []).length) return false;
        // 引号没配对：先掐掉开口那截再判断；掐完只剩骨头的（没数字）就丢
        if ((p.match(/“/g) || []).length !== (p.match(/”/g) || []).length
          || (p.match(/「/g) || []).length !== (p.match(/」/g) || []).length) {
          p = balanceQuotes(p);
          if (!/\d/.test(p) || nChars(p) < 8) return false;
        }
        if (/^《[^》]{1,20}》$/.test(p)) return false;
        return n >= 8 && n <= (max || 40) && !BAD_TAIL.test(p) && !BAD_HEAD.test(p)
          && (nChars(p) >= 12 || /\d/.test(p) || VERB_RE.test(p));
      });
  }

  /* 从若干句里挑出信息量最高的一条短句，给口播/小红书分点用 */
  function clauseScore(p) {
    var n = nChars(p);
    var sc = (p.match(/\d/g) || []).length * 2 + (n >= 12 ? 1 : 0);
    if (/[万亿%％倍人台辆元]/.test(p)) sc += 2;                 // 带单位/量词，信息更具体
    if (/[名条天年个]/.test(p)) sc += 1;
    if (/^\d{4}年/.test(p)) sc -= 4;                          // 「2024年3月底4月初」是时间碎片
    return sc;
  }

  /* 从一句里挑信息量最高的那条完整片段 */
  function bestClause(s, max) {
    var list = clausesOf(s, max);
    if (!list.length) return '';
    var pick = list[0], best = -1e9;
    list.forEach(function (p) { var sc = clauseScore(p); if (sc > best) { best = sc; pick = p; } });
    return pick;
  }

  /* 钩子：优先用真标题的第一个短语（真实、短、有信息），没有再从正文提 */
  function headlineOf(s, max) {
    // 书名号里先保护起来：不能让「复仇者联盟5」被数字短语正则咬成「联盟5」
    var pr = protect(stripPunct(String(s)).replace(/^(如何看待|怎么看|如何评价|如何理解|请问|为什么|关于)/, ''));
    var t = pr.text;
    function back(x) { return restore(x, pr.store); }
    if (nChars(t) <= max) return back(t);
    var sections = t.split(/[：:]/);
    if (sections[0] && nChars(sections[0]) <= max && nChars(sections[0]) >= 6) return stripPunct(sections[0]);
    var m = t.match(/[\u4e00-\u9fa5]{2,8}\d+(?:[.,]\d+)?(?:[%％]|万|亿|个|天|日|月|年|元|倍|毫米|微米|摄氏度|小时|分钟|台|条|名|人|次)?/g);
    if (m) {
      for (var i = m.length - 1; i >= 0; i--) {
        var cand = stripPunct(m[i]);
        if (nChars(cand) <= max && nChars(cand) >= 5 && !BAD_TAIL.test(cand) && !BAD_HEAD.test(cand)) {
          var rb = back(cand);
          if (nChars(rb) >= 5) return rb;
        }
      }
    }
    return back(safeCut(t, max));
  }

  /* 取料：按节分配额度，节内取密度最高的**连续**几句（保上下文），
     不足目标字数按重要度补句并插回原位；最后去掉会断尾的收束句 */
  function pickBody(items, targetChars) {
    if (!items.length) return [];
    var secs = [], cur = null, lastKey = '__init__';
    items.forEach(function (it) {
      var k = it.key || '';
      if (!cur || (k && k !== lastKey && cur.items.length >= 2)) { cur = { items: [] }; secs.push(cur); }
      cur.items.push(it); lastKey = k;
    });

    var picked = [];
    secs.forEach(function (sec) {
      var secLen = Math.max(1, nChars(sec.items.map(function (x) { return x.t; }).join('')));
      var quotaChars = targetChars * (secLen / Math.max(1, nChars(items.map(function (x) { return x.t; }).join(''))));
      var take = Math.max(2, Math.round(quotaChars / Math.max(18, (sec.items.reduce(function (a, b) { return a + b.len; }, 0) / sec.items.length))));
      take = Math.min(sec.items.length, take);
      var best = -1, bestStart = 0;
      for (var i = 0; i + take <= sec.items.length; i++) {
        var sc = 0;
        for (var j = i; j < i + take; j++) sc += sec.items[j].rel;
        if (sc > best) { best = sc; bestStart = i; }
      }
      for (var m = bestStart; m < bestStart + take; m++) if (sec.items[m]) picked.push(sec.items[m]);
    });

    var used = {}, uniqPicked = [];
    picked.forEach(function (x) { if (!used[x.idx]) { used[x.idx] = 1; uniqPicked.push(x); } });
    uniqPicked.sort(function (a, b) { return a.idx - b.idx; });

    var guard = 0;
    while (nChars(uniqPicked.map(function (x) { return x.t; }).join('')) < targetChars * 0.9 && guard++ < 80) {
      var cand = items.filter(function (x) { return !used[x.idx]; }).sort(function (a, b) { return b.rel - a.rel; })[0];
      if (!cand) break;
      used[cand.idx] = 1;
      uniqPicked.push(cand);
      uniqPicked.sort(function (a, b) { return a.idx - b.idx; });
    }
    while (uniqPicked.length > 2) {
      var last = uniqPicked[uniqPicked.length - 1];
      if (last.rel < 0.4 && last.len < 16 && !/\d/.test(last.t)) uniqPicked.pop(); else break;
    }
    return uniqPicked;
  }

  function resay(strs) {
    var prevSub = '';
    return (strs || []).map(function (t) {
      t = String(t || '');
      var sub = subjectOf(t);
      if (sub && prevSub && sub === prevSub && sub.length <= 8) {
        var at = t.indexOf(sub);
        if (at > -1) {
          var rest = t.slice(at + sub.length);
          if (rest.length > 6 && !/^(的|地)/.test(rest)) t = '它' + rest;
        }
      }
      prevSub = sub || prevSub;
      return t;
    });
  }

  function buildToutiao(secs, ctx) {
    var paras = [], cur = [];
    resay(secs).forEach(function (s, i) {
      surgery(s, { factual: ctx.factualSet[i], max: ctx.sentMax || 34 }).forEach(function (x) { cur.push(x); });
      // 段落长短跟读者走：外行 2 句一段，同行 4–5 句一段，决策者 2 句
      var base = ctx.paraSize || 2;
      var want = base + (i % 3 === 0 && base <= 3 ? 1 : 0);
      var tooShort = nChars(stripPunct(s)) < 12;          // 「什么，人家开着车来抓的?」这种别单独成段
      if ((cur.length >= want && !tooShort) || i === secs.length - 1) { paras.push(cur.join('')); cur = []; }
    });
    if (cur.length) paras.push(cur.join(''));
    var vp = voiceParas(ctx.voice, paras.join(''));
    if (vp) paras.push(vp);
    return paras.join('\n\n');
  }

  function buildBaijia(secs, ctx) {
    var body = secs.map(function (s, i) {
      return surgery(s, { factual: ctx.factualSet[i], max: 38 }).join('');
    });
    var paras = [];
    var step = ctx.paraSize >= 4 ? 4 : 2;
    for (var i = 0; i < body.length; i += step) paras.push(body.slice(i, i + step).join(''));
    return paras.join('\n\n');
  }

  function buildWechat(secs, ctx) {
    // 原文有真实小标题才分节；没有就按段落流走，绝不自己编一个「## 电诈」出来
    if (!ctx.hasHeadings) {
      var paras = [], cur = [];
      resay(secs).forEach(function (s, i) {
        surgery(s, { factual: ctx.factualSet[i], max: ctx.sentMax || 46 }).forEach(function (x) { cur.push(x); });
        if (nChars(cur.join('')) > 150) { paras.push(cur.join('')); cur = []; }
      });
      if (cur.length) paras.push(cur.join(''));
      var vp = voiceParas(ctx.voice, paras.join(''));
      if (vp) paras.push(vp);
      if (ctx.closeLine && !secs.some(function (s) { return stripPunct(s).indexOf(stripPunct(ctx.closeLine).slice(0, 20)) > -1; })) paras.push(ctx.closeLine);
      return paras.join('\n\n');
    }
    var out = [];
    ctx.sections.forEach(function (sec) {
      if (sec.name) out.push('## ' + sec.name);
      var body = resay(sec.items.map(function (x) { return x.t; })).map(function (t) {
        return surgery(t, { max: ctx.sentMax || 46 }).join('');
      }).join('');
      if (body) out.push(body);
    });
    var vp2 = voiceParas(ctx.voice, out.join(''));
    if (vp2) out.push(vp2);
    if (ctx.closeLine) out.push(ctx.closeLine);
    return out.join('\n\n');
  }

  function buildXhs(secs, ctx) {
    if (ctx.lineStyle) {
      var lb = lineStyleBody(ctx, Math.round((ctx.lineMax || 400) * 0.88), true);
      if (nChars(lb) >= 12) return (lb + (ctx.tagsLine ? '\n' + ctx.tagsLine : '')).trim();
    }
    var lines = [headlineOf(ctx.hook, 22)];
    var bl = shortLines(ctx.items, 8, 40).filter(function (t) {
      return nChars(t) >= 8 && t !== lines[0] && simOf(stripPunct(t), stripPunct(lines[0])) < 0.7;
    });
    // 档期/片单类：同一天一行的排比太像模板，压成一条并列
    var dated = bl.filter(function (t) { return /^\d{1,2}月\d{1,2}日/.test(t); });
    if (dated.length >= 3) {
      bl = bl.filter(function (t) { return dated.indexOf(t) === -1; });
      bl.unshift('档期排到了年底：' + dated.slice(0, 4).join('；'));
    }
    bl.forEach(function (t, i) {
      // 每三行里留一行成句，不让整篇都是点
      lines.push(i % 2 === 0 ? '· ' + t : t);
    });
    if (ctx.voice && ctx.voice.short) lines.push(ctx.voice.short + '。');
    else if (ctx.feelLine) lines.push(ctx.feelLine);
    if (ctx.tagsLine) lines.push(ctx.tagsLine);
    return lines.join('\n');
  }

  function buildDouyin(secs, ctx) {
    if (ctx.lineStyle) {
      var db = lineStyleBody(ctx, Math.round((ctx.lineMax || 300) * 0.8), false);
      if (nChars(db) >= 12) return db + '\n你怎么看？';
    }
    var lines = [headlineOf(ctx.hook, 18)];
    shortLines(ctx.items, 12, 36).forEach(function (t) {
      if (nChars(t) >= 10) lines.push(t + '。');
    });
    if (ctx.voice && ctx.voice.short) lines.push(ctx.voice.short + '。');
    lines.push('你怎么看？');
    return lines.join('\n');
  }

  function buildZhihu(secs, ctx) {
    var concl = stripPunct(ctx.conclusion);
    // 结论句如果本来就是第一句，就别再"先说结论"重复一遍，直接从分条开始
    var first = stripPunct(secs[0] || '');
    var dupLead = first.indexOf(concl) > -1 || concl.indexOf(first.slice(0, 16)) > -1;
    // 不再用「先说结论/先说我的看法」当开场。第一段直接进入事实或判断，
    // 判断句本身要能接住后面的分条。
    var opener = '';
    if (ctx.voice && ctx.voice.judge) opener = ctx.voice.judge + (ctx.voice.counter ? ctx.voice.counter : '');
    else if (!dupLead) opener = (ctx.lead || ctx.conclusion || '');
    // 判词如果只是把下面的分条事实再念一遍，就不要当开场
    var allSecs = stripPunct(secs.join(''));
    if (opener) {
      var opPlain = stripPunct(opener);
      var repeat = false;
      for (var oi = 0; oi + 10 <= opPlain.length; oi++) {
        if (allSecs.indexOf(opPlain.substr(oi, 10)) > -1) { repeat = true; break; }
      }
      if (repeat) opener = '';
    }
    if (opener && !/[。！？]$/.test(opener)) opener += '。';
    var out = opener ? [opener] : [];
    // 只有一两个信息块时，不硬凑「1. 2.」列表，像正常回答一样写成段落
    if (secs.length <= 2) {
      var plain = secs.map(function (s, i) {
        return surgery(s, { factual: ctx.factualSet[i], max: ctx.sentMax || 42 }).join('');
      }).join('');
      if (plain) out.push(plain);
      if (ctx.boundary) out.push(ctx.boundary);
      return out.join('\n\n');
    }
    var n = 0, buf = [];
    secs.forEach(function (s, i) {
      var t = surgery(s, { factual: ctx.factualSet[i], max: ctx.sentMax || 42 }).join('');
      buf.push(t);
      if (buf.length >= 3 || nChars(buf.join('')) > 110) { out.push((++n) + '. ' + buf.join('')); buf = []; }
    });
    if (buf.length) out.push((++n) + '. ' + buf.join(''));
    // 只有一个信息块时，去掉「1.」——一个人回答问题时不会列一条清单
    if (out.length === 1 && /^1\. /.test(out[0])) out[0] = out[0].replace(/^1\. /, '');
    if (ctx.boundary) out.push(ctx.boundary);
    return out.join('\n\n');
  }

  function buildBili(secs, ctx) {
    var op2 = ctx.voice && ctx.voice.judge ? ctx.voice.judge : (ctx.lead || ctx.conclusion || '');
    if (op2 && !/[。！？]$/.test(op2)) op2 += '。';
    var out = [op2];
    if (ctx.sections && ctx.sections.length >= 2) {
      ctx.sections.forEach(function (sec) {
        var head = sec.name && nChars(sec.name) >= 2 ? sec.name : punchOf(sec.lead, 16);
        var body = sec.items.slice(0, 4).map(function (it) {
          return surgery(it.t, { factual: ctx.factualSet[it._pos], max: ctx.sentMax || 40 }).join('');
        }).join('');
        out.push('## ' + head + '\n\n' + body);
      });
    } else {
      out.push(secs.map(function (s, i) {
        return surgery(s, { factual: ctx.factualSet[i], max: ctx.sentMax || 40 }).join('');
      }).join('\n\n'));
    }
    var vb = voiceParas(ctx.voice, out.join(''));
    if (vb) out.push(vb);
    if (ctx.closeLine) out.push('省流：' + ctx.closeLine);
    return out.join('\n\n');
  }

  /* 短平台（小红书 / 口播）专用的取句器：
     · 只取完整片段，绝不留半截
     · 优先带数字、带动作的句子
     · 每三句里有概率把相邻两句并成一句，制造长短差
     返回按原文顺序排好的句子数组 */
  function shortLines(items, maxLines, maxChars) {
    var picked = items.slice().sort(function (a, b) {
      var da = (a.t.match(/\d/g) || []).length, db = (b.t.match(/\d/g) || []).length;
      return (b.rel + db * 0.08) - (a.rel + da * 0.08);
    }).slice(0, maxLines * 2);

    var lines = [];
    picked.forEach(function (it) {
      if (lines.length >= maxLines) return;
      var src = stripPunct(dropLeadingConn(deVerbal(it.t)));
      var all = clausesOf(src, maxChars);
      if (!all.length) return;
      all.sort(function (a, b) { return clauseScore(b) - clauseScore(a); });
      var t = all[0];
      // 没谓语又不是数字打头的短碎片，宁可不要
      if (nChars(t) < 14 && !VERB_RE.test(t) && !/^\d/.test(t)) return;
      if (lines.some(function (x) { return x.t === t; })) return;
      var prev = lines[lines.length - 1];
      if (prev && prev.idx !== it.idx && nChars(prev.t + '，' + t) <= maxChars + 6
        && Math.abs(prev.idx - it.idx) <= 1 && (prev.idx + it.idx) % 3 === 0) {
        prev.t = prev.t + '，' + t;
        return;
      }
      lines.push({ t: t, idx: it.idx });
      var films = all.slice(1).filter(function (q) {
        return /^\d{1,2}月\d{1,2}日/.test(q) && nChars(q) <= maxChars + 8;
      });
      films.slice(0, 2).forEach(function (q) {
        if (lines.length >= maxLines) return;
        if (lines.some(function (x) { return x.t === q; })) return;
        lines.push({ t: q, idx: it.idx });
      });
      // 长句里的第二条事实也别丢（同一条句子里往往有两组数字）
      if (all[1] && nChars(it.t) >= 45 && lines.length < maxLines
        && (all[1].match(/\d/g) || []).length && !lines.some(function (x) { return x.t === all[1]; })) {
        lines.push({ t: all[1], idx: it.idx });
      }
    });
    // 片单/档期型：按日期先后排，别把 12 月 31 日的片子排在最前面
    var dated = lines.filter(function (x) { return /^\d{1,2}月\d{1,2}日/.test(x.t); });
    if (dated.length >= 2) {
      dated.sort(function (a, b) {
        function key(t) { var m = t.match(/^(\d{1,2})月(\d{1,2})日/); return m ? parseInt(m[1], 10) * 100 + parseInt(m[2], 10) : 9999; }
        return key(a.t) - key(b.t);
      });
      var others = lines.filter(function (x) { return dated.indexOf(x) === -1; });
      lines = dated.concat(others);
    }
    return lines.sort(function (a, b) { return (a.idx - b.idx) || (lines.indexOf(a) - lines.indexOf(b)); }).map(function (x) { return x.t; });
  }

  /* 分点用的一句话：先按字数收，收出来要是「读不完整」就退回从句里挑，
     挑不出来就整条丢掉——宁可少一条，也不留「· 值得注意的是」这种半截 */
  function bulletOf(s, max) {
    var p = stripPunct(punchOf(s, max));
    if (nChars(p) >= 10 && VERB_RE.test(p) && !BAD_TAIL.test(p) && !BAD_HEAD.test(p)) return p;
    var c = bestClause(stripPunct(s), max);
    if (c && nChars(c) >= 10) return c;
    var full = stripPunct(s);
    if (nChars(full) <= max + 12 && VERB_RE.test(full) && !BAD_TAIL.test(full) && !BAD_HEAD.test(full)) return full;
    return '';
  }

  function buildCoolapk(secs, ctx) {
    var pos = [], neg = [];
    secs.forEach(function (s) {
      if (/(但|不过|问题|缺点|槽点|掉|跌|涨|贵|慢|差|麻烦|翻车|忍|劝退|不如|失败|投诉|延期)/.test(s)) neg.push(s);
      else pos.push(s);
    });
    var out = [ctx.conclusion + '。'];
    var posLines = pos.map(function (s) { return bulletOf(s, 70); })
      .filter(function (t) { return t && t !== stripPunct(ctx.conclusion); }).slice(0, 5);
    var negLines = neg.map(function (s) { return bulletOf(s, 70); }).filter(Boolean).slice(0, 4);
    var mark = function (arr) {
      return arr.map(function (t, i) { return (i % 3 === 2 ? '' : '· ') + t; }).join('\n');
    };
    if (posLines.length) out.push('这几条站得住——\n' + mark(posLines));
    if (negLines.length) out.push('这几条得忍——\n' + mark(negLines));
    else out.push('槽点这块，原文没给，我不替它编。');
    var CLOSE = {
      data: '就这些数字，怎么取舍看你自己的账怎么算。',
      list: '清单就这些，按自己的场景挑一条用。',
      event: '事情走到这一步，接下来看谁先松口。',
      opinion: '我的态度在上面，你的可以不一样。'
    };
    out.push(ctx.closeLine || CLOSE[ctx.docType && ctx.docType.type] || '就这些，剩下的看你自己怎么权衡。');
    return out.join('\n\n');
  }

  function buildBee(secs, ctx) {
    var out = [ctx.hook];
    secs.slice(0, 4).forEach(function (s) {
      var t = stripPunct(surgery(s, { max: 26 }).join(''));
      if (nChars(t) >= 6) out.push(t + '。');
    });
    out.push(ctx.closeLine || '你们怎么看，评论区接一句。');
    return out.join('\n');
  }

  /* 短平台收尾的去味：不是换词，是把最像模板的那几样拿掉 ——
     · 整句删掉带「某种程度上/某种意义上/不难看出/值得注意的是」的套话
     · 分点超过 4 条，多余的去掉点号改成普通行，避免整页同一开头 */
  function softenShort(body, platform) {
    var text = String(body);
    text = text.split('\n').filter(function (line) {
      var t = line.trim();
      if (!t) return true;
      return !/(某种程度上|某种意义上|从某种角度|不难看出|值得注意的是|显而易见|众所周知|众所周知|总而言之|综上所述)/.test(t);
    }).join('\n');
    if (platform === 'xhs') {
      var bullets = text.split('\n').filter(function (l) { return /^· /; }).length;
      if (bullets > 4) {
        var keep = 4;
        text = text.split('\n').map(function (l) {
          if (!/^· /.test(l)) return l;
          keep--;
          return keep >= 0 ? l : l.replace(/^· /, '');
        }).join('\n');
      }
    }
    return text.replace(/\n{3,}/g, '\n\n').trim();
  }

  /* 短平台（微博/小红书/口播）不该是长文的缩水版，而是另一种文体：
     一句导语立住 → 两三条硬事实 → 一句判断。按这个顺序组装，不靠信息密度瞎挑。 */
  /* 连续三条长度相近的句子，是机器味的头号来源（检测器专门抓这个）。
     不删内容，把其中两条并成一句，长度差就出来了。 */
  function varyLengths(facts) {
    var out = [];
    facts.forEach(function (t) {
      out.push(t);
      if (out.length >= 3) {
        var a = out[out.length - 3], b = out[out.length - 2], c = out[out.length - 1];
        var la = nChars(a), lb = nChars(b), lc = nChars(c);
        if (Math.abs(la - lb) <= 3 && Math.abs(lb - lc) <= 3 && la >= 12 && la <= 40 && nChars(a) + nChars(b) <= 64) {
          out.splice(out.length - 3, 2, stripPunct(a) + '，' + stripPunct(b));
        }
      }
    });
    return out;
  }

  /* 长稿里连续三条等长的句子，是排比味的根源（酷安、小蜜蜂最常见）。
     逐行处理：分点行不动，普通行里并一处，换行一律保留。 */
  function varyLongProse(text) {
    return String(text).split('\n').map(function (line) {
      if (!line.trim() || /^(#|·|-|>)/.test(line.trim())) return line;
      var sents = splitSentences(line);
      if (sents.length < 3) return line;
      var out = [];
      for (var i = 0; i < sents.length; i++) {
        out.push(sents[i]);
        if (out.length >= 3) {
          var a = stripPunct(out[out.length - 3]), b = stripPunct(out[out.length - 2]), c = stripPunct(out[out.length - 1]);
          var la = nChars(a), lb = nChars(b), lc = nChars(c);
          if (Math.abs(la - lb) <= 3 && Math.abs(lb - lc) <= 3 && la >= 12 && la <= 40 && la + lb <= 64) {
            out.splice(out.length - 3, 2, a + '，' + b + '。');
          }
        }
      }
      return out.join('');
    }).join('\n');
  }

  function shortPack(ctx, platform, maxChars) {
    var items = ctx.items.slice().sort(function (a, b) { return a.idx - b.idx; });
    var used = {};
    // 导语挑「冲突最集中」那条，不是随便一条带数字的
    var leadItem = null, leadScore = -1;
    items.forEach(function (x) {
      var t = stripPunct(x.t);
      if (nChars(t) < 14 || nChars(t) > 110) return;
      if (/(数字摆在这|态度也很清楚|先说结论|适合什么人|感受最明显|我的看法|先看后续|相关推荐)/.test(t)) return;
      var sc = 0;
      if (/\d/.test(t)) sc += 2;
      if (/(不能|被拒|拒绝|停课|取消|叫停|停产|下滑|下跌|延期|涨价|离职|裁员|质疑|举报|处罚|警告|通报|争议|翻车)/.test(t)) sc += 3;
      if (/(从|由).{1,12}(到|降|升|掉|变)/.test(t)) sc += 1;
      if (/^据/.test(t)) sc -= 3;   // 「据某某提供的日志」适合当出处，不适合当导语
      if (/^(然而|于是|因此|所以|但|而|同时|随后|接着)/.test(t)) sc -= 2;   // 起头就带转折，读着像从句   // 「据某某提供的日志」适合当出处，不适合当导语
      if (sc > leadScore) { leadScore = sc; leadItem = x; }
    });
    if (!leadItem) leadItem = items.filter(function (x) { return nChars(x.t) >= 12; })[0];
    if (!leadItem) return '';
    var dateAnchor = ctx.dateAnchor ? [ctx.dateAnchor, ctx.dateAnchor] : null;
    // 分节只在「确实是多条目清单」时才收窄（normalize 由 buildRoundup 负责），
    // 普通长稿的 sec 是聚类出来的，按它裁料会把上下文切碎
    if (!leadItem) return '';
    used[leadItem.idx] = 1;
    var leadMax = platform === 'weibo' ? 36 : 30;
    var leadSrc = stripPunct(leadItem.t);
    // 「据…提供的产线日志」这种只是半句，把紧跟其后的那句接上
    if (/(日志|报告|公告|邮件|通知|调查|数据显示|表示|认为|指出|提到|的)$/.test(leadSrc)) {
      var nxt = items.filter(function (x) { return x.idx > leadItem.idx; })[0];
      if (nxt) { leadSrc = leadSrc.replace(/(日志|报告|公告|邮件|通知|调查)$/, '') + '，' + stripPunct(nxt.t); }
    }
    // 句尾挂在「超/约/近/达…」上就是断头，退到上一个逗号
    var trimDangle = function (t) {
      var x = t;
      for (var i = 0; i < 4; i++) {
        if (!/(超|约|近|达|不足|至少|多达|超过|接近|约为|达至)$/.test(x)) break;
        var at = x.lastIndexOf('，');
        if (at <= 0) break;
        x = x.slice(0, at);
      }
      return x;
    };
    var lead = nChars(leadSrc) <= leadMax ? leadSrc : (function () {
      // 按逗号一截截往后拼，拼到够长为止；绝不在一句话说到一半的地方停
      var pieces = leadSrc.split('，');
      var t = pieces[0] || leadSrc;
      var k = 1;
      while (nChars(t) < leadMax - 6 && k < pieces.length && /(据|向|从|在|对|把|被|为|与|和|给|由|如果|虽然|因为|由于)$/.test(t) === false) {
        if (nChars(t) + nChars(pieces[k]) + 1 > leadMax + 6) break;
        t += '，' + pieces[k]; k++;
      }
      // 停在「…提供的日志」「…表示」这种没说完的地方，再补一截
      while (/(提供|表示|认为|指出|提到|发布|显示|强调|透露|介绍|说明|的|是|在|把|向)$/.test(stripPunct(t)) && k < pieces.length) {
        t += '，' + pieces[k]; k++;
      }
      if (nChars(t) < 12 || !VERB_RE.test(t)) t = leadSrc.slice(0, leadMax);
      t = trimDangle(t);
      // 收尾不能挂在「的/和/与/口头」这种半截词上，退到上一个逗号
      var guard = 0;
      while (/(的|和|与|及|以及|口头|以|为|对|向|从)$/.test(t) && t.indexOf('，') > 0 && guard < 4 && nChars(t) > 22) {
        t = t.slice(0, t.lastIndexOf('，')); guard++;
      }
      // 「创下14个月阶段新低」截在「14个月」上就成了病句（14个月的什么？），退到上一个逗号
      if (/(\d+(?:\.\d+)?(?:个月|年|天|周|小时|倍))$/.test(t) && t.indexOf('，') > 0) {
        t = t.slice(0, t.lastIndexOf('，'));
      }
      return t;
    })();

    var facts = [];
    var KEYF = /(万|亿|%|％|倍|\d{1,2}月\d{1,2}日)/;

    // 选料不再按原文顺序先到先得：按「数字密度」打分，先抢信息量大的那几条，
    // 选完再按原文顺序排回去，读起来仍然是顺着讲的
    var cands = [];
    items.forEach(function (x) {
      if (used[x.idx]) return;
      var t = stripPunct(x.t);
      if (nChars(t) < 10) return;
      if (facts.some(function (f) { return simOf(f, t) > 0.72; })) return;
      if (!VERB_RE.test(t) && !/[0-9]/.test(t)) return;
      var nums = (t.match(/\d+(?:\.\d+)?/g) || []).length;
      var sc = nums * 1.5 + (KEYF.test(t) ? 2 : 0) + (/(不能|被拒|拒绝|停课|叫停|停产|下滑|延期|裁员|通报|质疑)/.test(t) ? 1 : 0);
      if (!nums) sc -= 1;
      cands.push({ idx: x.idx, t: t, sc: sc });
    });
    cands.sort(function (a, b) { return b.sc - a.sc || a.idx - b.idx; });

    var room = maxChars - nChars(lead) - 34;
    cands.forEach(function (cd) {
      if (nChars(cd.t) <= room) {
        facts.push(cd.t); room -= nChars(cd.t); return;
      }
      // 放不下就挂到已选的一条上：一条事实带两个数字，比丢掉一条划算
      var host = facts.filter(function (f) { return nChars(f) + nChars(cd.t) + 1 <= 66; })[0];
      if (host && /[0-9]/.test(cd.t)) {
        facts[facts.indexOf(host)] = stripPunct(host) + '，' + cd.t;
        room -= nChars(cd.t) + 1;
      }
    });
    if (facts.length < 2) {
      var alt = items.filter(function (x) {
        var t = stripPunct(x.t);
        return x.idx !== leadItem.idx && nChars(t) >= 10 && nChars(t) <= 46 && VERB_RE.test(t);
      })[0];
      if (alt) facts.push(stripPunct(alt.t));
    }
    facts.sort(function (a, b) { return items.findIndex(function (x) { return stripPunct(x.t) === a; }) - items.findIndex(function (x) { return stripPunct(x.t) === b; }); });

    facts = facts.map(function (t) {
      return String(t).replace(/^(数据显示|研究表明|调查显示|据统计|有数据显示)[，,]?/, '原文给的口径是，');
    });
    facts = varyLengths(facts);

    var opinion = (ctx.voice && ctx.voice.short) ? ctx.voice.short : '';
    if (!opinion) {
      // 原文是主张型稿子（评论/通报/招聘），判断句按题材给；不硬编细节
      var all = items.map(function (x) { return x.t; }).join('');
      if (/(招聘|录用|编制|通报|教育局|调查|承诺|公平|公信力)/.test(all)) opinion = '话说出口那一刻，就该能兑现';
      else if (/(演出|演唱会|巡演|开票|定档|上映|票房)/.test(all)) opinion = '热闹归热闹，兑现了才算';
      else if (/(良率|停产|产线|交付|供应商|成本|毛利)/.test(all)) opinion = '停线不是意外，是信号没接住';
      else if (/(屏幕|电池|快充|重量|厚度|光圈|降噪|接口|续航|售价)/.test(all)) opinion = '参数是一回事，拿到手里是另一回事';
      else if (/(新规|政策|补贴|公积金|医保|窗口|证明|施行)/.test(all)) opinion = '纸面标准是一回事，窗口怎么执行是另一回事';
      else if (/(供暖|物业|快递|菜价|社区|充电桩|体检)/.test(all)) opinion = '通知写得清楚，落地还得看执行';
      else if (/(比赛|联赛|球员|比分|夺冠|门票)/.test(all)) opinion = '比分是一时的，状态能不能延续才关键';
      else if (/(指数|成交额|基金|金价|房价|收益率)/.test(all)) opinion = '一天的数字说明不了趋势，账要拉长看';
      else if (/(票房|剧集|综艺|演唱会|代言|收视)/.test(all)) opinion = '热度来得快，退得也快';
      else opinion = '事实摆在这，怎么判断还得看各人的处境';
    }
    // 短稿最容易丢的就是时间：导语里没日期，就补上原文的日期，不另造
    if (dateAnchor && lead.indexOf(dateAnchor[1]) < 0 && !new RegExp(dateAnchor[1]).test(lead)) {
      var dLabel = /^\d{4}年/.test(dateAnchor[1]) ? dateAnchor[1] : dateAnchor[1];
      lead = dLabel + '，' + lead;
    }
    var lines = [lead + '。'];
    if (platform === 'xhs') {
      var keep = 0;
      facts.forEach(function (t) {
        keep++;
        lines.push((keep <= 4 ? '· ' : '') + t);
      });
      if (opinion) lines.push(opinion + '。');
    } else if (platform === 'douyin') {
      facts.forEach(function (t) { lines.push(t + '。'); });
      if (opinion) lines.push(opinion + '。');
      lines.push('你怎么看？');
    } else if (platform === 'bee') {
      facts.forEach(function (t) { lines.push(t); });
      if (opinion) lines.push(opinion + '。');
    } else {
      if (facts.length) lines.push(facts.join('。') + '。');
      if (opinion) lines.push(opinion + '。');
    }
    return lines.join('\n');
  }

  function lineStyleBody(ctx, maxChars, bulleted) {
    var src = ctx.srcLines || ctx.items.map(function (x) { return x.t; });
    var out = [], total = 0;
    src.forEach(function (raw) {
      // 海报体的句尾标点就是节奏，不剥掉，只去掉行首多余符号
      var t = String(raw).replace(/^[-·•\s]+/, '').trim();
      if (nChars(t) < 2) return;
      if (total + nChars(t) > maxChars) return;
      out.push((bulleted ? '· ' : '') + t);
      total += nChars(t);
    });
    return out.join('\n');
  }

  function buildWeibo(secs, ctx) {
    var dAnchor = ctx.dateAnchor ? [ctx.dateAnchor, ctx.dateAnchor] : null;
    if (ctx.lineStyle) {
      var lbody = lineStyleBody(ctx, Math.round((ctx.lineMax || 220) * 0.9), false);
      if (nChars(lbody) >= 12) {
        if (dAnchor && !new RegExp(dAnchor[1]).test(lbody)) lbody = dAnchor[1] + '，' + lbody;
        return (lbody + (ctx.tagsLine ? '\n' + ctx.tagsLine : '')).trim();
      }
    }
    var lines = [headlineOf(ctx.hook, 22) + '。'];
    shortLines(ctx.items, 6, 42).forEach(function (t) {
      if (nChars(t) >= 12) lines.push(t + '。');    // 太短的半句不上微博，宁可少一条
    });
    if (ctx.voice && ctx.voice.short) lines.push('我的看法：' + ctx.voice.short + '。');
    if (dAnchor && !new RegExp(dAnchor[1]).test(lines[0])) lines[0] = dAnchor[1] + '，' + lines[0];
    return lines.join('') + '\n' + ctx.tagsLine;
  }

  var BUILDERS = {
    toutiao: buildToutiao, baijia: buildBaijia, wechat: buildWechat, xhs: buildXhs,
    douyin: buildDouyin, zhihu: buildZhihu, bili: buildBili, coolapk: buildCoolapk,
    bee: buildBee, weibo: buildWeibo
  };

  /* ==========================================================================
     9. 主流程
     ========================================================================== */

  function autoWords(n) {
    if (n <= 600) return Math.max(260, n);
    if (n <= 1500) return Math.round(n * 0.8);
    if (n <= 3500) return Math.round(n * 0.62);
    return Math.round(n * 0.48);
  }

  function groupSections(picked) {
    var out = [], cur = null, lastKey = '__init__';
    picked.forEach(function (it) {
      var k = it.key || '';
      if (!cur || (k && k !== lastKey && cur.items.length >= 2)) { cur = { name: k, items: [], lead: it.t }; out.push(cur); }
      cur.items.push(it); lastKey = k;
    });
    return out;
  }

  /* 主题判断句：素材里没有现成主张时，按题材给一句人话判断和一句让步 */
  function topicTake(text) {
    var t = String(text || '');
    if (/(皮肤|卡包|卡套|蛋仔|三角洲|赛季|开箱|抽卡)/.test(t))
      return { judge: '玩家掏的钱其实是每次开箱那半秒的新鲜感，外观只是壳', counter: '也有人觉得皮肤无非一层皮，这话没错，但它确实换来了讨论度' };
    if (/(英伟达|黄仁勋|OpenAI|奥特曼|GTC|H100|GPU供应)/.test(t))
      return { judge: '一个人回不回得来，成了这家公司最大的风险敞口', counter: '把赌注压在一个人身上，本来就是这个行业的通病' };
    if (/(比赛|世界杯|小组赛|冠军|夺冠|球队|对手|奖牌|比分)/.test(t))
      return { judge: '赢下这一场不难，难的是把这种状态留到决赛', counter: '也有人说小组赛说明不了什么，这话不无道理' };
    if (/(提名|入围|评选|颁奖|榜单|名单)/.test(t))
      return { judge: '名单只是名单，最后还得看作品能不能站住', counter: '也有人觉得评选本来就带倾向，认真就输了' };
    if (/(金价|黄金|盎司)/.test(t))
      return { judge: '金价这个位置，追涨杀跌都容易吃亏', counter: '真要避险的人，本来也不看这几十美元的波动' };
    return null;
  }

  function pickClose(platform, picked) {
    var concrete = picked.slice().reverse().find(function (x) { return /\d/.test(x.t) && nChars(x.t) >= 12; });
    if (platform === 'toutiao') {
      if (concrete && concrete !== picked[0]) return '落到具体处，最硬的一条是：' + punchOf(concrete.t, 46) + '。';
      return '能确认的就上面这些，剩下的要等下一轮消息。';
    }
    if (platform === 'douyin') return '';
    if (platform === 'bee') return '你们怎么看，评论区接一句。';
    if (platform === 'coolapk') return '结论先摆这儿——值不值，看更在意哪一头。';
    if (platform === 'zhihu') return '以上只在上面这些条件下成立，条件变了结论要重算。';
    if (platform === 'wechat') return '';
    return '';
  }

  function pickFeel(picked) {
    var s = picked.find(function (x) { return /(我|我们|自己)(觉得|感觉|看|试过|用过|当时)/.test(x.t); });
    return s ? stripPunct(surgery(s.t, { max: 26 }).join('')) + '。' : '';
  }

  function pickBoundary(picked) {
    var s = picked.find(function (x) { return /(如果|仅在|只在|除非|前提|适用于|不适用于|要看|取决于)/.test(x.t); });
    return s ? '边界：' + punchOf(s.t, 40) + '。' : '';
  }

  function pickOpinion(picked) {
    var s = picked.find(function (x) { return x.types.indexOf('claim') > -1; });
    return s ? punchOf(s.t, 26) : '';
  }


  /* ==========================================================================
     8.5 立场推演（voice）
     --------------------------------------------------------------------------
     这一步不是复述，是"下判断"。输入是整篇的事实和争论，输出四样东西：
       判词：把两条硬事实并到一起，直接给出主张
       让步：先把反方最强的那句摆出来，承认它不是空穴来风
       边界：说清这个判断在什么条件下才成立
       短句：一句能发朋友圈/微博的人话
     全部只从素材里取事实，不新增任何数字和事件——观点可以是新的，事实不能。
     ========================================================================== */
  /* 把 voice 落成一段人话：先下判断，再让一步，最后给边界。
     三句话里有两句带事实，读者才信这不是硬撑。 */

  /* ==========================================================================
     8.6 文档类型判断 + 多角度候选 + 编辑部自评（无模型版"想清楚再动笔"）
     -------------------------------------------------------------------------- */

  /* 先判这是哪一种稿子，再决定怎么改——不是所有原文都该按同一套拆法 */
  function docType(items) {
    var numSents = items.filter(function (x) { return x.types.indexOf('num') > -1; }).length;
    var timeline = items.filter(function (x) { return /(之后|随后|接着|到了|月底|次日|同日|后来)/.test(x.t); }).length;
    var cause = items.filter(function (x) { return /(问题出在|原因|导致|造成|因为|根源)/.test(x.t); }).length;
    var opinion = items.filter(function (x) { return /(我认为|我觉得|判断|应该说|值得|意味着|与其|不如)/.test(x.t); }).length;
    var ratio = items.length ? numSents / items.length : 0;

    // 日期多不等于档期稿：新闻事件里日期一样密集。必须配上「档期词」才算
    var dated = (items.map(function (x) { return (x.t.match(/\d{1,2}月\d{1,2}日/g) || []).length; }).reduce(function (a, b) { return a + b; }, 0));
    var schedule = items.filter(function (x) { return /(定档|上映|开播|开售|开票|首播|预售|发售|发布会|演唱会|巡演|收官|返场|上线时间|档期)/.test(x.t); }).length;
    var argue = items.filter(function (x) { return /(岂能|为何|怎么能|理应|应当|必须|不容|红线|公平|公信力|凭什么|说变就变|追问|反思|底线|责任)/.test(x.t); }).length;
    var asks = items.filter(function (x) { return /[？?]/ .test(x.t); }).length;
    if (argue >= 2 || (asks >= 2 && argue >= 1)) return { type: 'opinion', label: '评论稿', hint: '主张先行，事实随后，一路追到底' };
    if (dated >= 3 && schedule >= 1) return { type: 'list', label: '档期/清单稿', hint: '一句一条，按日期先后排，不抒情' };
    if (ratio >= 0.5 && numSents >= 4) return { type: 'data', label: '数据/事实稿', hint: '以对比和因果打头' };
    if (cause >= 2 && timeline >= 2) return { type: 'event', label: '事件稿', hint: '按起因—过程—代价—判断' };
    if (opinion >= 2) return { type: 'opinion', label: '观点稿', hint: '主张先行，事实随后' };
    if (items.length >= 8 && ratio < 0.3) return { type: 'list', label: '清单/说明稿', hint: '分点陈述，不硬凑抒情' };
    return { type: 'event', label: '事件稿', hint: '按起因—过程—代价—判断' };
  }

  /* 三个候选角度，各自算"手里有几条事实能撑"，撑不起来的角度直接淘汰 */
  function anglesFor(items, trend) {
    var list = [];
    var costRe = /(亏|损失|违约金|停产|推迟|延期|下降|跌|掉|少|费用|成本)/;
    var causeRe = /(问题出在|原因|导致|造成|因为|根源|工序|环节|流程|换|改)/;
    var compareRe = /(行业|平均|头部|中小|同行|同类|相比|而|却)/;

    var cost = items.filter(function (x) { return costRe.test(x.t); });
    var cause = items.filter(function (x) { return causeRe.test(x.t); });
    var compare = items.filter(function (x) { return compareRe.test(x.t); });

    if (cost.length >= 2) list.push({ key: 'cost', name: '代价视角', claim: '先算这件事到底花了多少钱', support: cost.length, ids: cost.map(function (x) { return x.idx; }) });
    if (cause.length >= 2) list.push({ key: 'cause', name: '机制视角', claim: '先问它是怎么坏的，再谈怎么修', support: cause.length, ids: cause.map(function (x) { return x.idx; }) });
    if (compare.length >= 2) list.push({ key: 'bench', name: '横向视角', claim: '把这一家和同行摆在一起看', support: compare.length, ids: compare.map(function (x) { return x.idx; }) });
    if (trend) list.push({ key: 'trend', name: '趋势视角', claim: '把它当成一条已经形成方向的线', support: items.filter(function (x) { return /\d/.test(x.t); }).length, ids: items.filter(function (x) { return /\d/.test(x.t); }).map(function (x) { return x.idx; }) });

    list.sort(function (a, b) { return b.support - a.support; });
    return list.slice(0, 3);
  }

  /* 编辑部自评：五个维度打分，指出这一稿最该改的地方 */
  function review(draft, voice, facts) {
    var paras = String(draft).split(/\n{2,}/).filter(Boolean);
    var isHeadOnly = function (p) {
      var t = p.trim();
      return nChars(t) <= 16 && !/[。！？，；：]/.test(t);
    };
    var firstPara = paras.filter(function (p) { return !/^(#|·|-)/.test(p.trim()) && !isHeadOnly(p); })[0] || paras[0] || '';
    var firstLines = String(firstPara).split('\n');
    if (firstLines.length > 1 && nChars(firstLines[0].trim()) <= 16 && !/[。！？，；：]/.test(firstLines[0].trim())) firstLines.shift();
    var firstParaUse = firstLines.join(' ');
    var first = stripPunct(firstParaUse);
    var issues = [];

    var hookNums = (first.match(/\d/g) || []).length;
    var hookScore = Math.min(10, hookNums * 1.6 + (/^(从|当|那|这|谁|为什么|如果)/.test(first) ? 1 : 0));
    if (!hookNums && /《|“|「/.test(first) && nChars(first) >= 18) hookScore = Math.max(hookScore, 3);
    if (hookScore < 1.5) issues.push({ id: 'hook', name: '开头不够硬', fix: '把最具体的一条事实提到第一段' });

    if (!voice || !voice.judge) issues.push({ id: 'claim', name: '没有主张', fix: '补一句判断' });
    else if (!voice.counter) issues.push({ id: 'fair', name: '没给对方留位置', fix: '补一句让步' });

    var lens = paras.map(function (p) { return nChars(p); });
    var spread = lens.length > 2 ? Math.max.apply(null, lens) / Math.max(1, Math.min.apply(null, lens)) : 1;
    if (paras.length >= 3 && spread < 1.35) issues.push({ id: 'rhythm', name: '段落太齐', fix: '合并短段或拆长段' });

    var emptyRe = /(可以说|不得不说|众所周知|值得一提的是|毋庸置疑|总的来说|综上所述)/;
    var empties = (String(draft).match(emptyRe) || []).length;
    if (empties) issues.push({ id: 'empty', name: '空话 ' + empties + ' 处', fix: '删掉套话' });

    var factDensity = facts && facts.total ? facts.kept / facts.total : 1;
    if (factDensity < 0.75) issues.push({ id: 'facts', name: '事实掉得多', fix: '把数字句补回来' });

    var score = 100 - issues.reduce(function (a, x) {
      return a + ({ hook: 30, claim: 22, fair: 12, rhythm: 10, empty: 8, facts: 18 }[x.id] || 8);
    }, 0);
    return { score: Math.max(0, score), issues: issues, hookScore: hookScore, paras: paras.length };
  }

  /* 只剩后半个书名号的碎片（"仇者联盟5"），是切句时切进书名号里了，整句丢掉 */
  function dropBrokenQuotes(text) {
    return String(text).split('\n').map(function (line) {
      var out = [];
      splitSentences(line).forEach(function (se) {
        var a = (se.match(/《/g) || []).length, b = (se.match(/》/g) || []).length;
        if (a !== b) return;
        // 没谓语、又不带数字的碎句（"复仇者联盟5"这种），是切句切出来的残渣
        if (nChars(se) < 12 && !VERB_RE.test(se) && !/\d/.test(se)) return;
        out.push(se);
      });
      return out.join('');
    }).join('\n').replace(/\n{3,}/g, '\n\n');
  }

  /* 短平台保真兜底：正文里数字太少，就把原文里最硬的数字句补进去 */
  function enforceFacts(body, picked, platform, P) {
    var short = ['xhs', 'douyin', 'weibo', 'bee', 'coolapk'].indexOf(platform) > -1;
    if (!short) return body;
    var have = (body.match(/\d/g) || []).length;
    if (have >= 6) return body;
    var cands = picked.filter(function (x) { return /\d/.test(x.t); })
      .sort(function (a, b) { return b.rel - a.rel; });
    var add = [];
    cands.forEach(function (it) {
      if (add.length >= 3) return;
      var q = balanceQuotes(bestClause(it.t, 26) || punchOf(it.t, 24));
      if (nChars(q) < 8) return;
      if (body.indexOf(q) > -1) return;
      add.push(q);
    });
    if (!add.length) return body;
    var bulleted = /^·/m.test(body) || platform === 'xhs' || platform === 'coolapk';
    var lines = add.map(function (q) { return (bulleted ? '· ' : '') + q; });
    var sep = bulleted ? '\n' : '';
    return (body + sep + lines.join('\n')).trim();
  }

  /* 引号只开不合：掐掉开口之后的部分，别留「…最后一颗“钉子」这种断口 */
  function balanceQuotes(s) {
    var t = String(s);
    var pairs = [['“', '”'], ['「', '」'], ['《', '》']];
    pairs.forEach(function (p) {
      var a = (t.split(p[0]).length - 1), b = (t.split(p[1]).length - 1);
      if (a > b) {
        var at = t.lastIndexOf(p[0]);
        if (at > -1) t = t.slice(0, at);
      } else if (b > a) {
        var bt = t.indexOf(p[1]);
        if (bt > -1) t = t.slice(bt + 1);
      }
    });
    return stripPunct(t);
  }

  /* 钩子和正文首句说的是同一件事时，删掉正文那句，别一句话说两遍 */
  function stripDupLead(body, hook) {
    if (!hook) return body;
    var h = stripPunct(hook);
    var lines = String(body).split('\n');
    for (var i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      var sents = splitSentences(lines[i]);
      if (!sents.length) break;
      var f = stripPunct(sents[0]);
      // 只有标题和首句基本等同才删。标题只是首句的前半截时，
      // 删掉会让正文从「其中/此外」开始，读者不知道前面发生了什么。
      if (h.length > 6 && (f === h || simOf(f, h) > 0.88)) {
        lines[i] = lines[i].replace(sents[0], '').replace(/^[，。；、\s]+/, '');
        if (!lines[i].trim()) { lines.splice(i, 1); }
      }
      break;
    }
    return lines.join('\n');
  }

  /* 段落太齐：把最短的一段并进相邻段，制造长短差 */
  /* 决策者画像：把「数字最密」的一段提上来，先给代价和结论 */
  function leadWithDensity(text) {
    var paras = String(text).split(/\n{2,}/).filter(Boolean);
    if (paras.length < 4) return text;
    var idx = 0, best = -1;
    paras.forEach(function (p, i) {
      if (/^(#|·|-)/.test(p.trim())) return;
      var d = (p.match(/\d/g) || []).length;
      if (d > best) { best = d; idx = i; }
    });
    if (idx === 0 || idx >= paras.length - 1) return text;
    var pick = paras.splice(idx, 1)[0];
    paras.splice(1, 0, pick);
    return paras.join('\n\n');
  }

  function rebalanceParas(text) {
    var paras = String(text).split(/\n{2,}/).filter(Boolean);
    if (paras.length < 3) return text;
    var lens = paras.map(nChars);
    var minAt = lens.indexOf(Math.min.apply(null, lens));
    var at = minAt === 0 ? 1 : minAt;
    paras[at - 1] = paras[at - 1] + paras[at];
    paras.splice(at, 1);
    return paras.join('\n\n');
  }

  function voiceParas(v, body) {
    if (!v) return '';
    var b = stripPunct(String(body || ''));
    // 判词如果只是把正文里的两条事实再念一遍，就不要了。
    // 读者已经看过数字，结尾应该给理由、让步或边界，而不是复读。
    function seen(x) {
      var t = stripPunct(String(x || ''));
      if (!t) return true;
      if (!b) return false;
      if (t.length < 12) return b.indexOf(t) > -1;
      for (var i = 0; i + 10 <= t.length; i++) {
        if (b.indexOf(t.substr(i, 10)) > -1) return true;
      }
      return false;
    }
    var out = [];
    if (v.judge && !seen(v.judge)) out.push(v.judge);
    if (v.reason && !seen(v.reason)) out.push(v.reason);
    if (v.counter && !seen(v.counter)) out.push(v.counter);
    if (v.boundary && !seen(v.boundary)) out.push(v.boundary);
    // 判词、理由、让步各是一句，中间没标点会拼成病句
    return out.map(function (x) {
      var t = String(x).trim();
      if (/[。！？]$/.test(t)) return t;
      if (/[”」]$/.test(t)) return t + '。';
      return t + '。';
    }).join('');
  }

  function think(picked, allItems) {
    var facts = picked.filter(function (x) {
      return x.types.indexOf('num') > -1 && nChars(x.t) >= 12;
    }).sort(function (a, b) { return b.rel - a.rel; });

    var worryRe = /(担心|怕|万一|风险|质疑|争议|安全吗|隐患|吐槽|不满|出事|失败|翻车)/;
    var assureRe = /(保障|确保|官方|负责人|表示|称|承诺|免费|配备|已经|介绍|回应|上线|开通|机制)/;
    var riskRe = /(转卖|园区|窝点|诈骗|事故|违规|处罚|停产|亏损|延期|违约金)/;

    var notWorry = /(不用怕|别怕|不怕|没什么可怕|不必担心|无需担心)/;
    var worries = picked.filter(function (x) { return worryRe.test(x.t) && !notWorry.test(x.t); });
    var assures = picked.filter(function (x) { return assureRe.test(x.t) && !worryRe.test(x.t); });
    var spans = picked.filter(function (x) { return /(\d+|几|两|三)\s*年/.test(x.t); });

    var evidence = assures.length + spans.length * 1.5;
    var risk = worries.length * 1.2 + picked.filter(function (x) { return riskRe.test(x.t); }).length * 0.6;
    var stance = evidence >= risk * 1.35 ? 'positive' : (risk >= evidence * 1.15 ? 'careful' : 'neutral');

    // 两条最硬的事实，各取一截，直接并成一句判词
    var riskFacts = facts.filter(function (x) { return riskRe.test(x.t); });
    var safeFacts = facts.filter(function (x) { return !riskRe.test(x.t); });
    var fa = riskFacts[0] || facts[0];
    var fb = safeFacts[0] || facts[1] || facts[0];
    if (fa === fb) fb = facts[1] || null;
    function numClause(x, max) {
      if (!x) return '';
      var cs = clausesOf(x.t, 40).filter(function (q) {
        return /\d/.test(q) && !/^([12][0-9]{3})年(?:[0-9]{1,2}月)?$/.test(q);   // 纯时间碎片不要
      });
      if (cs.length) {
        cs.sort(function (p1, p2) { return clauseScore(p2) - clauseScore(p1); });
        return nChars(cs[0]) <= max ? cs[0] : punchOf(cs[0], max);
      }
      return bestClause(x.t, max) || punchOf(x.t, max - 4);
    }
    var a = numClause(fa, 30);
    var b = numClause(fb, 30);
    if (a && b && a === b) b = '';

    /* 先看有没有「从A掉到B」这种自带张力的变化句——有就直接当判词核心，
       比硬凑两条互不相干的事实强得多 */
    var trend = null;
    var cands = [];
    var tRe = /([\u4e00-\u9fa5]{2,6})从\s*(\d+(?:\.\d+)?)\s*([%％]|毫米|微米|万元|万|亿元|元|天|个|倍)?\s*(?:掉到|降到|下滑到|跌到|上升至|涨到|提升到|提高到|变为)\s*(\d+(?:\.\d+)?)\s*([%％]|毫米|微米|万元|万|亿元|元|天|个|倍)?/;
    var pRe = /([\u4e00-\u9fa5]{2,4})(?:是|为|达)?\s*(\d+(?:\.\d+)?)\s*([%％])\s*(?:，|。|;|；)?(?:.|\n){0,22}?(降到|掉到|跌到|下滑到|升到|提升到|涨到|提高到)\s*(\d+(?:\.\d+)?)\s*([%％])/;

    picked.forEach(function (x) {
      var m = x.t.match(tRe);
      if (m) {
        var f1 = parseFloat(m[2]), t1 = parseFloat(m[4]);
        if (isFinite(f1) && isFinite(t1) && f1 && t1) {
          var unit = m[3] || m[5] || '';
          cands.push({ dir: t1 < f1 ? 'down' : 'up', name: m[1], unit: unit, from: m[2], to: m[4],
            delta: Math.abs(t1 - f1) / Math.max(f1, t1), rel: x.rel,
            text: m[1] + '从' + m[2] + unit + (t1 < f1 ? '掉到' : '升到') + m[4] + unit });
        }
      }
      var m2 = x.t.match(pRe);
      if (m2) {
        var f2 = parseFloat(m2[2]), t2 = parseFloat(m2[5]);
        if (isFinite(f2) && isFinite(t2) && f2 && t2 && t2 !== f2) {
          var nm = m2[1].replace(/^(平均|整体|其中|单条)/, '');
          cands.push({ dir: t2 < f2 ? 'down' : 'up', name: nm, unit: '%', from: m2[2], to: m2[5],
            delta: Math.abs(t2 - f2) / Math.max(f2, t2), rel: x.rel,
            text: nm + m2[2] + '%' + (t2 < f2 ? '掉到' : '升到') + m2[5] + '%' });
        }
      }
    });

    cands.forEach(function (c) {
      if (!trend || c.delta > trend.delta || (c.delta === trend.delta && c.rel > trend.rel)) trend = c;
    });

    var TREND_JUDGE = {
      down: [
        '这不是一次意外，是一条已经走完的趋势。',
        '掉下来的不是一个小数点，是整条线的确定性。',
        '这个方向一旦形成，靠加班加点是拉不回来的。'
      ],
      up: [
        '涨上去的这条线，比任何表态都说明问题。',
        '这个幅度不是运气，是有人在背后换了做法。',
        '能把这条线抬这么高，说明底子本来就在。'
      ]
    };

    var JUDGE = {
      positive: [
        '这两条指向同一个方向，变化已经发生，只是节奏比口号慢。',
        '这两条能对上，说明它不是孤立的一次波动。',
        '数字本身不站队，但放在同一张账上，轻重就出来了。'
      ],
      careful: [
        '两条并排放着，我更愿意把它看成一次有准备的冒险，不是一次被担保的旅行。',
        '这两条放在一起，说明风险是真实的，只是被人提前算计过。',
        '一边是底气，一边是没消干净的隐患，我更看重后者。'
      ],
      neutral: [
        '一边是底气，一边是担心，答案就在这两条中间。',
        '这两条谁也没法单独成立，得合起来看。',
        '说实话，光看这两条，我给不出“放心”两个字。'
      ]
    };
    var seed = (picked[0] ? picked[0].idx : 0) % 3;
    var hasCause = picked.some(function (x) { return /(问题出在|原因|导致|造成|根源|卡在|出在|由于)/.test(x.t); });
    var hasRisk = picked.some(function (x) { return riskRe.test(x.t) || /(成本|代价|违约金|亏|停产|延期|费用|花了)/.test(x.t); });
    if (!trend && (facts.length < 2 || (!hasCause && !hasRisk))) {
      return { stance: 'none', judge: '', reason: '', counter: '', boundary: '', short: '' };
    }
    var judge = '';
    if (trend) {
      judge = trend.text + '——' + TREND_JUDGE[trend.dir][seed];
      stance = trend.dir === 'down' ? 'careful' : 'positive';
    } else if (a && b) {
      judge = a + '；' + b + '——' + JUDGE[stance][seed];
    } else if (a) {
      judge = a + '——' + JUDGE[stance][seed];
    }

    var reason = '';
    var causeRe = /(问题出在|原因|导致|造成|因为|根源|卡在|出在|下滑|掉|下降)/;
    if (trend) {
      // 判词讲的是哪个指标，理由就围着那个指标找原因
      var hit = null;
      picked.forEach(function (x) {
        if (hit) return;
        clausesOf(x.t, 38).forEach(function (q) {
          if (hit) return;
          if (q.indexOf(trend.name) > -1 && (causeRe.test(q) || /是|在|为/.test(q)) && nChars(q) >= 10) hit = q;
        });
      });
      if (hit) reason = '毕竟' + hit.replace(/^(而且|同时|但|不过)/, '') + '。';
    }
    if (!reason) {
      var any = picked.filter(function (x) { return /(问题出在|原因|导致|造成|根源|卡在|出在)/.test(x.t); })[0];
      if (any) {
        var acs = clausesOf(any.t, 38);
        var ac = acs.filter(function (q) { return causeRe.test(q) && nChars(q) >= 12; })[0];
        if (ac) reason = '毕竟' + ac.replace(/^(而且|同时|但|不过)/, '') + '。';
      }
    }

    var counter = '';
    if (worries.length) {
      var wClauses = clausesOf(worries[0].t, 36);
      var w = wClauses.filter(function (p) { return worryRe.test(p); })[0] || wClauses[0] || punchOf(worries[0].t, 26);
      if (w) counter = '有人提到“' + w.replace(/[“”]/g, '') + '”，这话不是空穴来风。';
    }

    var boundary = '';
    var cond = picked.find(function (x) { return /(即使|即便|如果|前提|只要|一旦|除非|取决于)/.test(x.t); });
    if (cond) boundary = '这话有个前提——' + stripPunct(cond.t).replace(/^(这意味着|也就是说|换句话说)/, '').slice(0, 62) + '。';
    else if (spans.length) boundary = '前提是这套东西真的在运转——' + punchOf(spans[0].t, 34) + '。';

    // 「我的看法」按题材给：用演出的话去评良率，一眼就穿帮
    var bodyAll1 = picked.map(function (x) { return x.t; }).join('');
    var topic = /(演出|演唱会|巡演|开票|定档|上映|票房|歌手|舞台)/.test(bodyAll1) ? 'show'
      : (/(招聘|录用|编制|通报|教育局|调查|承诺|公平|公信力)/.test(bodyAll1) ? 'social' : 'ops');
    var SHORT = topic === 'show' ? {
      positive: ['热闹归热闹，兑现了才算', '场子是真热，别急着夸完', '票卖得好，东西得跟得上'],
      careful: ['热闹是真的，账得慢慢算', '能办，但别把热闹当实力'],
      neutral: ['看看再说，别急着下结论', '不好一句话说死，等等看']
    } : (topic === 'social' ? {
      positive: ['规则说在前面，才算数', '该追的是流程，不是情绪'],
      careful: ['话说出口那一刻，就该能兑现', '承诺兑现不了，比不给更伤人'],
      neutral: ['别急着站队，先看怎么收场', '先看调查结果，再谈结论']
    } : {
      positive: ['数摆在这儿，得看它能不能延续', '账要算，口径也得对上', '别急着为一个数字高兴'],
      careful: ['停线不是意外，是信号没接住', '这笔账还没算完，别只看一个数'],
      neutral: ['数字摆在这，取舍看各自的账', '先看下一条数据，再下判断']
    });

    return {
      stance: stance,
      trend: trend ? { name: trend.name, dir: trend.dir } : null,
      judge: judge,
      reason: reason,
      counter: counter,
      boundary: boundary,
      short: SHORT[stance][seed],
      factsUsed: [a, b].filter(Boolean)
    };
  }

  function makeTitle(srcTitle, hero, firstFact, platform, kws, items) {
    if (srcTitle) {
      var t0 = stripPunct(srcTitle).replace(/^(?:【原创】|原创)/, '');
      // 「XX摘要_2026年11月24日_财经新闻」这种是从网页标题扒下来的文件名，不是标题
      if (/[_|｜]/.test(t0) || /^(?:\S{0,12})?(?:摘要|精华|合集|盘点)_?\d{4}年/.test(t0)) {
        var dm = t0.match(/(\d{1,2}月\d{1,2}日)/);
        var topic = t0.replace(/[\u0000-\u001f]/g, '').split(/[_|｜]/).filter(function (x) { return nChars(x) >= 4 && !/\d{4}年/.test(x); })[0];
        if (dm && topic) return dm[1] + '｜' + topic.slice(0, 16);
        if (dm) return dm[1] + '｜这件事的几条要闻';
      }
      if (nChars(t0) >= 6) {
        var tSrc = (platform === 'xhs' || platform === 'weibo') ? t0.replace(/：/, '，') : t0;
        // 现成标题也别在词中间砍：先按空格/冒号断，实在没有才硬截
        var capT = platform === 'xhs' ? 20 : platform === 'douyin' ? 16 : platform === 'weibo' ? 20 : 28;
        if (nChars(tSrc) > capT) {
          // 在所有断点里挑「最长但不超过上限」的那一刀，太短的不要（不然只剩「11月24日外盘头条」）
          var best = -1, bestLen = 0;
          ['，', '：', ' ', '、', '；'].forEach(function (sp2) {
            var from = 0;
            while (true) {
              var at = tSrc.indexOf(sp2, from);
              if (at < 0) break;
              from = at + 1;
              var L = nChars(tSrc.slice(0, at));
              if (L >= 12 && L <= capT && L > bestLen) { bestLen = L; best = at; }
            }
          });
          if (best > 0) tSrc = tSrc.slice(0, best);
          else if (nChars(tSrc) <= capT + 22) { /* 没有干净断点，宁可整条留着也不砍成半句 */ }
          else tSrc = safeCut(tSrc, capT);
        }
        // 标题停在「规模以上 / 同比增长」这种半截短语上，不如退到上一个逗号
        if (/[，,][^，,]{0,14}(?:以上|以下|左右|以来|同比|环比)$/.test(tSrc)) {
          tSrc = tSrc.replace(/[，,][^，,]*$/, '');
        }
        return trimTitle(tSrc);
      }
    }
    // 没有现成标题时，别再拿首句切——首句往往是「某某在作业时」这种背景句。
    // 按新闻性挑句：极端动词 ×3、数字 ×1.5；然后把它压成「谁+怎么了」的短语，
    // 再挂一条带数字的短事实（15厘米、10小时这类），标题才有钩子。
    var VIOLENT = /(贯穿|刺入|插入|砸中|击中|撞上|压倒|烧毁|冲走|坍塌|爆炸|起火|落水|坠|停产|停线|停课|叫停|裁员|暴跌|涨停|被拒|拒聘|举报|处罚|通报|争议|翻车)/;
    var cands = [];
    [hero, firstFact].forEach(function (it) { if (it && it.t) cands.push(it.t); });
    var best = '', bestSc = -1;
    cands.forEach(function (t0) {
      var sc = 0;
      if (VIOLENT.test(t0)) sc += 3;
      if (/\d/.test(t0)) sc += 1.5;
      if (sc > bestSc) { bestSc = sc; best = t0; }
    });
    var maxT = platform === 'xhs' ? 20 : platform === 'douyin' ? 16 : 26;
    var core = '';
    if (bestSc >= 3) {
      var vp = best.split(/，|；/).filter(function (x) { return VIOLENT.test(x); })[0] || best;
      core = stripPunct(vp)
        .replace(/^(?:一根|一条|一块|一名|一位|一个|这|那)/, '')
        .replace(/^直径约?/, '直径')
        .replace(/(?:一下子|猛地|当场|突然|竟然|居然|直接)/g, '')
        .replace(/了他的|了她的|了受害者的|了他的/, '')
        .replace(/的头部$/, '头部');
      if (nChars(core) > maxT) core = safeCut(core, maxT);
    }
    if (!core) core = punchOf(best || hero.t, maxT);
    // 标题停在「规模以上 / 同比增长」这种半截短语上，退到上一个逗号
    if (/[，,][^，,]{0,14}(?:以上|以下|左右|以来|同比|环比)$/.test(core)) {
      core = core.replace(/[，,][^，,]*$/, '');
    }
    // 再补一条短数字事实，像「，颅内残留15厘米」
    var extra = '';
    var pool = [hero.t, firstFact && firstFact.t, items].filter(Boolean).join('。');
    splitSentences(pool).forEach(function (it0) {
      if (extra || !it0) return;
      var ps = String(it0).split(/，|；/);
      ps.forEach(function (x0) {
        if (extra) return;
        var x = stripPunct(x0).replace(/^(?:\d+岁的)?(?:一名|一位|这根|这根钢筋)?/, '').replace(/^(?:钢筋|其|它)/, '');
        if (extra || !/(\d+(?:\.\d+)?(?:厘米|毫米|小时|分钟|天|人|名|岁|万元|亿元|%|倍))/.test(x)) return;
        if (nChars(x) > 13) return;
        if (core.indexOf(x) > -1) return;
        extra = x;
      });
    });
    // 标题最后一个词不能停在「不只是 / 同比增长 / 规模以上」这种半截
    function trimTitle(x) {
      x = String(x || '').replace(/[，,；;：:]+$/, '');
      // 「差的不只是十几克」是半截话，标题退到逗号前
      if (/[，,][^，,]{0,18}(?:不只是|不是|而是)[^，,]{0,10}$/.test(x)) x = x.replace(/[，,][^，,]*$/, '');
      if (/[，,][^，,]{0,16}(?:同比|环比|增长|下降|达到|超过|规模以上)$/.test(x)) x = x.replace(/[，,][^，,]*$/, '');
      if (/[，,][^，,]{0,16}(?:一款|一个|一种|一项|这批|这些|这家|这个|该|其|等)$/.test(x)) x = x.replace(/[，,][^，,]*$/, '');
      x = x.replace(/(?:不只是|不是|而是|同比|环比|增长|下降|达到|超过|一款|一个|一种|一项|这批|这些|这家|这个|该|其)$/, '');
      return x.replace(/[，,；;：:]+$/, '');
    }
    var t = extra ? core + '，' + extra : core;
    t = trimTitle(t);
    if (nChars(t) > maxT + 8) t = trimTitle(core);
    return t || (kws[0] || '这件事') + '，现在能确认的几条';
  }

  /* 关键事实 = 带万/亿/%/倍的大数 + 日期。短平台字数有限，不要求全保，
     但这几条掉了就是稿子失真，所以单独算覆盖率 */
  function keyFactCoverage(outText, facts) {
    var keys = facts.filter(function (f) {
      return f.kind === 'date' || /[万亿%％倍]/.test(f.norm);
    }).slice(0, 8);
    var o = String(outText).replace(/\s/g, '');
    var kept = keys.filter(function (f) { return o.indexOf(f.norm) > -1; });
    return { total: keys.length, kept: kept.length, rate: keys.length ? kept.length / keys.length : 1, missing: keys.filter(function (f) { return o.indexOf(f.norm) < 0; }).map(function (f) { return f.raw; }) };
  }

  function fitLength(body, platform, target) {
    // 原则：宁可超一点，也不删掉带事实的句子。先删「没有数字、也不是首尾」的句子。
    var paras = body.split(/\n{2,}/).filter(Boolean);
    var guard = 0;
    while (nChars(paras.join('\n\n')) > target * 1.05 && guard < 12) {
      var longest = -1, len = -1;
      paras.forEach(function (p, i) {
        if (nChars(p) > len && splitSentences(p).length > 1) { len = nChars(p); longest = i; }
      });
      if (longest < 0) break;
      var sents = splitSentences(paras[longest]);
      var dropAt = -1;
      for (var j = sents.length - 2; j >= 1; j--) {
        if (!/\d/.test(sents[j])) { dropAt = j; break; }
      }
      if (dropAt < 0) break;
      sents.splice(dropAt, 1);
      paras[longest] = sents.join('');
      guard++;
    }
    return paras.join('\n\n');
  }

  /* 短平台补料：数字凑不满时，用「有信息但没有数字」的整句把篇幅铺起来。
     只搬原文，不写新句子；每条都要能独立读。 */
  function fillShort(body, allItems, platform, target) {
    var short = ['xhs', 'douyin', 'weibo', 'bee', 'coolapk'].indexOf(platform) > -1;
    if (!short) return body;
    var need = target * 0.85 - nChars(body);
    if (need <= 24) return body;
    var used = splitSentences(body);
    var norm = function (x) { return String(x).replace(/[\s，。、；：]/g, ''); };
    var cands = [];
    allItems.forEach(function (it) {
      var q = balanceQuotes(punchOf(it.t, 34, true));
      if (nChars(q) < 14) return;
      if (/[“”]/.test(q)) return;   // 引语片段截断风险高，补料时不搬
      if (!VERB_RE.test(q) || BAD_HEAD.test(q) || BAD_TAIL.test(q)) return;
      if (/^(觉得|认为|以为|感觉)/.test(q)) return;
      if ((q.match(/《/g) || []).length !== (q.match(/》/g) || []).length) return;
      if (/^(据|按照|截至|据悉)/.test(q)) return;                   // 半截的来源状语不要
      if (/(提供的|给出的|所说的)$/.test(q)) return;
      if (used.some(function (u) { return simOf(norm(q), norm(u)) > 0.7; })) return;
      // 和正文有 10 字以上重叠的，就是同一件事的另一种说法，不要
      var nb = norm(body), nq = norm(q);
      for (var w = 0; w + 10 <= nq.length; w++) {
        if (nb.indexOf(nq.substr(w, 10)) > -1) return;
      }
      cands.push({ q: q, rel: it.rel });
    });
    cands.sort(function (a, b) { return b.rel - a.rel; });
    var bulleted = platform === 'xhs' || platform === 'coolapk';
    var add = [], got = 0;
    cands.forEach(function (c) {
      if (got >= need || add.length >= 6) return;
      if (add.some(function (x) { return simOf(norm(x), norm(c.q)) > 0.75; })) return;
      add.push(c.q); got += nChars(c.q);
    });
    if (!add.length) return body;
    var block = add.map(function (q) { return (bulleted ? '· ' : '') + q; }).join('\n');
    var MARK = /^(我的看法|结论|你们怎么看|你怎么看|记得|槽点|要忍的|先说我的看法)/;
    var bodyLines = body.split('\n');
    var at = bodyLines.length;
    // 标签行永远在最后，补料插在它前面
    if (bodyLines.length && /^#/.test(bodyLines[bodyLines.length - 1].trim())) at = bodyLines.length - 1;
    for (var i = bodyLines.length - 1; i >= 0; i--) {
      if (MARK.test(bodyLines[i].trim())) { at = i; break; }
    }
    bodyLines.splice(at, 0, block);
    body = bodyLines.join('\n').replace(/\n{3,}/g, '\n\n');
    return body.trim();
  }

  /* 短稿改长：原文只有一两句时，不硬编事实，只补「能确认什么 / 还要看什么」的分析句。
     这是规则引擎里唯一允许的“扩写”，每一句都必须能回指原文，不新增数字和结论。 */
  function expandShort(body, ctx, target, allItems, platform) {
    var now = nChars(body);
    if (now >= target * 0.85 || now > 170) return body;
    var allText = (ctx.items || []).map(function (x) { return x.t; }).join('') + body;
    var dt = (ctx.docType && ctx.docType.type) || '';
    var adds = [], seen = {};
    var cap = Math.min(target * 1.05, (PLAT[platform] ? PLAT[platform].max : 9999) * 0.92);
    var push = function (x) {
      if (!x || seen[x] || nChars(x) < 14) return;
      if (nChars(body) + adds.join('').length + nChars(x) > cap) return;
      seen[x] = 1; adds.push(x);
    };

    // 产品稿：只补「能确认什么/还要看什么」，不替厂商写卖点。
    var productSignal = /(售价|定价|开售|发售|交付|开箱|实测|续航|车型|手机|新机|新品|配置|机型)/.test(allText)
      && /(发布|推出|亮相|上市|开售)/.test(allText);
    if (productSignal && !/(财报|利润|营收|数据|统计|报告|政策|招聘|教育|医疗|社会|文娱)/.test(dt)) {
      var price = (allText.match(/(\d{3,6})\s*元/) || [])[1] || '';
      var name = (ctx.hook || '').replace(/[，,。！？]/g, '').trim();
      if (/^(?:起售价|到手价|售价|价格)|^\d/.test(name) || nChars(name) > 18) name = '';
      var topic = (ctx.keywords && ctx.keywords[0]) || '';
      if (!topic || /^\d+$/.test(topic)) topic = '';
      if (price) push('价格之外，更值得看的是' + (topic || '实际体验') + '能不能落到日常使用里。');
      push('目前能确认的是发布和定价，真实体验还要等首批用户上手。');
      if (name) push('对同价位段的用户来说，选择不只这一款，' + name + '要靠' + (topic || '产品力') + '拉开差距。');
      push('接下来有两个观察点：首批交付后的真实反馈，以及官方会不会给出更细的配置说明。');
      push('如果' + (topic || '这些卖点') + '只停在发布会上的说法，热度很快会过去；落到实际使用，才算数。');
    } else if (/(利润|营收|财报|毛利|现金流)/.test(allText)
      && !/(AI|眼镜|手机|车型|芯片|续航|配置|开箱|售价)/.test(allText)) {
      // 财经稿：只做分析，不补事实。三句都能回指素材里的利润/成本/订单/库存。
      push('利润是结果，价格、订单和库存才是判断它能不能持续的三条线。');
      push('成本下降带来的利润，和订单增加带来的利润，质量不是一回事。');
      push('单看一个增速不够，企业愿不愿意补库存，比一个月的数字更能说明信心。');
      push('如果利润回升能持续，接下来应该看到补库存和价格一起动；只靠成本挤出来的空间，早晚会用完。');
    } else {
      return body;
    }
    if (!adds.length) return body;
    var block = adds.join('');
    if (/\n\n/.test(body)) return body.replace(/\n\n(?=[^\n]*$)/, '\n\n' + block + '\n\n');
    return body + '\n\n' + block;
  }

  /* 读者画像落到正文：外行补一句「人话」，同行删掉抬轿子的解释 */
  function adaptAudience(body, persona, allItems) {
    if (!persona) return body;
    if (persona === 'lay') {
      // 挑一句原文里没有数字、能独立站的平话，放在开场之后
      var usedAll = splitSentences(body);
      var plains = allItems.filter(function (it) {
        var q = stripPunct(it.t);
        return !/\d/.test(q) && nChars(q) >= 10 && nChars(q) <= 32 && VERB_RE.test(q);
      }).sort(function (a, b) { return b.rel - a.rel; }).slice(0, 3);
      var added = 0;
      plains.forEach(function (it) {
        if (added >= 2) return;
        var q2 = balanceQuotes(punchOf(it.t, 30, true));
        if (nChars(q2) < 8) return;
        if (usedAll.some(function (u) { return simOf(q2, u) > 0.6; })) return;
        var paras = body.split(/\n{2,}/);
        // 插在数字最密的那一段后面，给外行一口气
        var at = 1, best = -1;
        paras.forEach(function (pp, i) {
          var d = (pp.match(/\d/g) || []).length;
          if (d > best) { best = d; at = i; }
        });
        paras.splice(at + 1, 0, q2 + '。');
        body = paras.join('\n\n');
        usedAll.push(q2);
        added++;
      });
      return body;
    }
    if (persona === 'peer') {
      // 同行不用解释「也就是说」「简单说」，直接删
      var removed = 0;
      var lines2 = body.split('\n').map(function (line) {
        var l = line.trim();
        if (!l || /^(·|#|站得住|要忍)/.test(l)) return line;   // 分点和标签行不动
        var sents = splitSentences(l);
        var keep = [];
        sents.forEach(function (se) {
          if (removed < 3 && /^(也就是说|换句话说|简单说|通俗讲|说白了|简言之)/.test(se)) { removed++; return; }
          if (removed < 3 && /(你怎么看|大家怎么看|你们怎么看|评论区见|说实话|说真的)/.test(se)) { removed++; return; }
          keep.push(se);
        });
        return keep.join('');
      });
      return lines2.join('\n').replace(/\n{3,}/g, '\n\n');
    }
    return body;
  }

  function dupRatio(text) {
    var t = String(text).replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
    var map = {}, dup = 0, total = 0;
    for (var i = 0; i + 8 <= t.length; i++) {
      var k = t.substr(i, 8);
      map[k] = (map[k] || 0) + 1;
      total++;
      if (map[k] === 2) dup++;
    }
    return total ? Math.round(dup / total * 100) : 0;
  }

  /* 读者画像：同一件事，写给三种人，结构完全不同 */
  var PERSONA = {
    lay:  { name: '外行读者', sentScale: 0.85, explain: true,  firstMove: 'why',  note: '术语要落地，别默认读者懂行' },
    peer: { name: '同行',     sentScale: 1.05, explain: false, firstMove: 'how',  note: '细节可以硬，别解释常识' },
    boss: { name: '决策者',   sentScale: 1.0,  explain: false, firstMove: 'cost', note: '先给结论和代价，过程往后放' }
  };

  function pickPersona(platform, opt) {
    if (opt && PERSONA[opt]) return opt;
    var map = { toutiao: 'lay', baijia: 'lay', wechat: 'boss', zhihu: 'peer', bili: 'peer', coolapk: 'peer', xhs: 'lay', douyin: 'lay', weibo: 'lay', bee: 'lay' };
    return map[platform] || 'lay';
  }

  /* 原文缺陷体检：缺什么就说什么，绝不替它编 */
  function auditSource(items, facts, noise) {
    var gaps = [];
    var cause = items.filter(function (x) { return /(问题出在|原因|导致|造成|因为|根源|由于)/.test(x.t); });
    var counter = items.filter(function (x) { return /(担心|质疑|争议|反对|不同意见|另一方面|不过|但也有)/.test(x.t); });
    var dates = facts.filter(function (f) { return f.kind === 'date'; });
    var srcs = items.filter(function (x) { return /(据|来源|采访|通报|公告|回应)/.test(x.t); });

    if (!cause.length) gaps.push({ id: 'cause', name: '缺因果', advice: '原文只说了发生什么，没说为什么——补一句原因，稿子才立得住' });
    if (!counter.length) gaps.push({ id: 'counter', name: '缺对立面', advice: '只有一个声音。补一句不同的看法，读者才信你听过两边' });
    if (facts.length < 3) gaps.push({ id: 'num', name: '缺可核数字', advice: '几乎没有能核的数字，这条最伤可信度' });
    if (!dates.length) gaps.push({ id: 'date', name: '缺时间锚点', advice: '没有日期，读者无法判断这事有多新' });
    if (srcs.length <= 1 && items.length >= 6) gaps.push({ id: 'source', name: '单一信源', advice: '整篇基本只靠一个来源，最好再要一份' });
    return gaps;
  }

  /* 导语：从角度支撑句里挑最锋利的一截——要带数字，最好还带变化 */
  function leadOf(it) {
    var cs = clausesOf(it.t, 34);
    var ok = function (q) { return q && !BAD_TAIL.test(q) && !/^(不只是|不是|而是|就是|而是)/.test(q); };
    var sharp = cs.filter(function (q) { return ok(q) && /\d/.test(q) && /(掉|降|涨|亏|停|推迟|减少|增加|提升|下滑|跌)/.test(q); })[0];
    var num = cs.filter(function (q) { return ok(q) && /\d/.test(q); })[0];
    var best = bestClause(it.t, 30);
    if (ok(best)) return sharp || num || best;
    return sharp || num || punchOf(it.t, 26);
  }

  function ctxVoiceTrend(_ctx) { return null; }

  function rewrite(raw, opts) {
    opts = opts || {};
    var platform = PLAT[opts.platform] ? opts.platform : 'toutiao';
    var P = PLAT[platform];
    var strength = Number(opts.strength || 2);
    var t0 = nowMs();

    // 1) 降噪（含标题、署名、小标题抽取）
    var c = clean(raw);
    var src = c.text;
    if (nChars(src) < 8) {
      return {
        platform: platform, platformName: P.name,
        title: '原文没有可改写的正文', body: '这篇内容只有站点信息和推广语，没有可改写的正文。',
        tags: [], words: 23, target: 120, srcLen: nChars(raw || ''),
        noise: { title: c.title, log: c.log, stats: c.stats, blocks: [] },
        facts: { total: 0, kept: [], missing: [], rate: 1 }, keyFacts: { total: 0, kept: [], missing: [], rate: 1 },
        docType: { type: 'brief', label: '短讯' }, angles: [], persona: { key: 'peer', name: '同行', note: '' },
        sentMax: 34, paraSize: 2, lead: '', gaps: [],
        review: { score: 80, issues: [] }, ai: { score: 0, dims: [] }, fluency: { pass: true },
        rounds: 0, dup: 0, keywords: [],
        ms: Math.round(nowMs() - t0), meta: { strength: strength, sentences: 0, sections: 0 }
      };
    }

    // 2) 结构分析（用块名分节）
    var a = analyze(src, c.blocks);
    // 评论栏目名/小编署名混进正文的句子，不进取料池
    a.items = a.items.filter(function (x) {
      return !/^(?:【|（|\()?\s*(?:[^，。]{0,8})?(?:锐评|快评|时评|社评|短评)\s*[|｜]/.test(x.t)
        && !/评论员\s*[）)\]]/ .test(x.t);
    });

    // 3) 规划
    var want = Math.round(Number(opts.words || 0));
    var effLen = nChars(c.text) || a.srcLen;
    var target = want > 0 ? want : Math.min(autoWords(effLen), Math.round(P.max * 1.0));
    /* 短稿改长：允许在原文事实基础上展开到约 2.2 倍；再长就没有事实可写，只会灌水 */
    target = Math.min(target, Math.round(effLen * 2.2) + 80);
    target = Math.max(120, Math.min(target, 6000));

    // 4) 取料
    var picked = pickBody(a.items, target);
    if (picked.length < 3 && a.items.length >= 3) picked = a.items.slice(0, Math.min(6, a.items.length));

    // 事实兜底：密度最高的几条数字句必须进稿，宁可多几十字，
    // 不能让「良率每掉 1 个点亏 180 万」这种关键事实被额度算法挤掉
    var keyFactSents = a.items.filter(function (x) { return x.types.indexOf('num') > -1; })
      .sort(function (x, y) { return y.rel - x.rel; }).slice(0, 4);
    keyFactSents.forEach(function (x) {
      if (!picked.some(function (y) { return y.idx === x.idx; })) picked.push(x);
    });
    picked.sort(function (x, y) { return x.idx - y.idx; });

    // 5) 事实保护（按取料后的位置索引，供各平台调用）
    var factualSet = {};
    picked.forEach(function (it, pos) {
      it._pos = pos;
      factualSet[pos] = it.types.indexOf('num') > -1 || it.types.indexOf('quote') > -1;
    });

    // 6) 上下文要素全部从素材里长出来
    var hero = picked.slice().sort(function (x, y) { return y.rel - x.rel; })[0] || picked[0];
    var firstFact = picked.slice().sort(function (x, y) {
      return ((y.t.match(/\d/g) || []).length) - ((x.t.match(/\d/g) || []).length);
    })[0] || hero;
    var leadText = leadItem ? leadOf(leadItem) : '';
    var keepLead = (dtypeEarly && dtypeEarly.type === 'data' && leadText && nChars(leadText) <= 26 && /\d/.test(leadText));
    var hook = balanceQuotes(keepLead ? leadText : headlineOf(c.title || firstFact.t, platform === 'douyin' ? 18 : 22));
    var conclusion = punchOf(hero.t, 42);
    var kws = a.keywords.slice(0, 6);
    var tagPool = kws.concat((c.topics && c.topics.length) ? c.topics : [])
      .map(function (k) { return String(k).replace(/[^\u4e00-\u9fa5A-Za-z]/g, ''); })
      .filter(function (k, idx, arr) {
        if (nChars(k) < 2 || nChars(k) > 8 || /[0-9]/.test(k)) return false;
        return !arr.some(function (other) { return other !== k && other.indexOf(k) > -1 && nChars(other) > nChars(k); });
      });
    if (!tagPool.length) tagPool = kws.filter(function (k) { return nChars(k) >= 2 && nChars(k) <= 8; });
    var tagList = tagPool.slice(0, Math.max(2, P.tags || 3));
    var tagsLine = tagList.map(function (k) { return '#' + k + '#'; }).join(' ');

    var dtype = dtypeEarly || docType(picked);
    var angles = anglesFor(picked, null);
    var personaKey = pickPersona(platform, opts.persona);
    var persona = PERSONA[personaKey];
    var gaps = auditSource(a.items, a.facts, c);

    // 角度主导取料：选定角度的支撑句必须进稿，导语也从它里面挑
    var leadItem = null;
    if (angles[0] && angles[0].ids && angles[0].ids.length) {
      var supItems = a.items.filter(function (x) { return angles[0].ids.indexOf(x.idx) > -1; });
      supItems.sort(function (x, y) { return y.rel - x.rel; });
      supItems.slice(0, 2).forEach(function (x) {
        if (!picked.some(function (y) { return y.idx === x.idx; })) picked.push(x);
      });
      leadItem = supItems[0] || null;
      picked.sort(function (x, y) { return x.idx - y.idx; });
    }

    var dtypeEarly = docType(picked);
    var secs = picked.map(function (x) { return x.t; });
    var ctx = {
      hook: hook, conclusion: conclusion, closeLine: pickClose(platform, picked),
      feelLine: pickFeel(picked), tagsLine: tagsLine, boundary: pickBoundary(picked),
      opinion: pickOpinion(picked), factualSet: factualSet, items: picked,
      dateAnchor: (c.text.match(/(\d{1,2}月\d{1,2}日|\d{4}年\d{1,2}月)/) || [])[0] || '',
      hasHeadings: (c.blocks || []).some(function (b) { return b.name; }),
      voice: (function () {
        if (opts.voice === false) return null;
        var v = think(picked, a.items) || {};
        if (!v.judge) {
          var tt = topicTake(picked.map(function (x) { return x.t; }).join(''));
          if (tt) { v.judge = tt.judge; v.counter = v.counter || tt.counter; v.short = v.short || tt.judge; }
        } else if (!v.counter) {
          var tt2 = topicTake(picked.map(function (x) { return x.t; }).join(''));
          if (tt2) v.counter = tt2.counter;
        }
        return v;
      })(),
      docType: dtype, angles: angles, keywords: kws,
      persona: { key: personaKey, name: persona.name, note: persona.note },
      sentMax: Math.round((P.sentMax || 34) * persona.sentScale),
      paraSize: personaKey === 'peer' ? 4 : (personaKey === 'boss' ? 2 : 2),
      lead: leadItem ? balanceQuotes(leadOf(leadItem)) : '',
      lineStyle: !!c.lineStyle,
      lineMax: P.max,
      lineStyle: !!c.lineStyle,
      srcLines: c.lineStyle ? a.items.slice().sort(function (x, y) { return x.idx - y.idx; }).map(function (x) { return x.t; }).filter(function (t) {
        return nChars(t) >= 3 && t !== (c.title || '');
      }) : null,
      lineMax: P.max,
      sections: groupSections(picked)
    };

    /* 报刊摘要 / 要闻合集：一篇里十几个带小标题的短条目。
       这类稿不能揉成一篇议论文——每条讲的是不同的公司、不同的部门。
       长平台按条列（小标题 + 两句），短平台只挑三条最硬的，别的全部舍弃。 */
    function buildRoundup() {
      var secs = (c.blocks || []).filter(function (b) { return b.name && nChars(b.text) > 20; });
      var named = secs.length >= 3;
      if (!named) {
        // 外盘头条这种：六条各讲一件事，但原文没有小标题，条与条之间只隔一个链接。
        // 按空行切，切出来每段 1–3 句就是一条。
        var ps = String(c.text || '').split(/\n+/).map(function (x) { return x.trim(); }).filter(function (x) { return nChars(x) > 30; });
        if (ps.length >= 4) {
          var per = ps.map(function (x) { return splitSentences(x).length; });
          var okCount = per.filter(function (n) { return n <= 3; }).length;
          // 误判防线：评论稿、问答页也是一段一两句，但它们没有「每条都带数字」的特征，
          // 而且整篇是有主张的。合集稿反过来：条条有数、通篇不表态。
          var numParas = ps.filter(function (x) { return /\d/.test(x); }).length;
          var opinion = /(岂能|理应|呼吁|我认为|值得反思|不容|公信力|底线|该不该|怎么看|我是说|怪不得|只能说|大家可以|放心来|君子不立)/.test(String(c.text || ''))
            || /[？?]/.test(String(c.text || ''));
          if (typeof process !== 'undefined' && process.env && process.env.WJ_DEBUG) console.log('[ru]', ps.length, okCount, numParas, opinion);
          if (okCount >= Math.max(3, ps.length - 1) && numParas / ps.length >= 0.15 && !opinion) {
            secs = ps.map(function (x) { return { name: '', text: x }; });
            named = false;
          } else return null;
        } else return null;
      }
      var avg = secs.reduce(function (a, b) { return a + splitSentences(b.text).length; }, 0) / secs.length;
      if (named && avg > 4) return null;
      // 排序看「硬事实」：百分比/万亿倍/日期/金额，比单纯数字个数更能说明信息量
      var digits = function (t) {
        var key = (String(t).match(/\d+(?:\.\d+)?(?:%|％|亿|万|倍|美元)/g) || []).length;
        var dates = (String(t).match(/\d{1,2}月\d{1,2}日|\d{4}年/g) || []).length;
        var nums = (String(t).match(/\d+(?:\.\d+)?/g) || []).length;
        return key * 3 + dates * 2 + nums;
      };
      var ranked = secs.slice().sort(function (a, b) { return digits(b.text) - digits(a.text); });
      var shortP = ['weibo', 'xhs', 'douyin', 'bee'].indexOf(platform) > -1;
      var out = [];
      // 每条挑「带数字」的那句，别挑「国际金价震荡加剧」这种没有核的空话
      var numScore = function (t) { return (String(t).match(/\d+(?:\.\d+)?/g) || []).length; };
      // 引语被剥了开引号、只剩个尾巴，接上句号就成了「。”。」；统一收口
      var shut = function (x) {
        var t = stripPunct(x) || '';
        t = t.replace(/^[、，。；：…]+/, '').replace(/[、，；：…]+$/, '');
        // 只剩后半个引号（开头的被剥掉了），这个引号就没有意义了
        if (t.indexOf('“') < 0 && t.indexOf('「') < 0) t = t.replace(/[”」]/g, '');
        return t;
      };
      // 「首先就是/然后是/还有就是」是清单腔，条目内部读着像提纲；
      // 「刷卡动画是做了」这种「是+动词+了」是语病，一并收掉
      var stripSeq = function (t) {
        var x = String(t)
          .replace(/^(?:首先就是|首先是|首先|然后是|其次|还有就是|再有就是|接着是|最后是|另外|此外|还有)[，,]?/, '')
          .replace(/^(?:就)?是(做了|用|有|在|把|给|说|看)/, '$1')
          .replace(/([\u4e00-\u9fa5]{2,6})是做了/, '$1做了')
          .replace(/是专门设计过的/, '专门设计过')
          .replace(/也是专门/, '也专门');
        return x.charAt(0) ? x : t;
      };
      var endDot = function (t) {
        if (/[。！？]$/.test(t)) return t;
        if (/[”’"』」）)]$/.test(t)) return t;
        return t + '。';
      };
      var bestSents = function (b, capChars, n) {
        var ss = splitSentences(b.text).filter(function (x) { return nChars(stripPunct(x)) >= 8; });
        var withNum = ss.filter(function (x) { return numScore(x) > 0; });
        var pick = withNum.slice(0, n || 1);
        if (!pick.length && ss[0]) pick = [ss[0]];
        // 长句截到 capChars，但绝不截掉数字所在的那一截：先保住逗号前半段
        return pick.map(function (x) {
          var t1 = stripPunct(x);
          if (nChars(t1) <= (capChars || 60)) return t1;
          var parts = t1.split('，'), acc = '';
          parts.forEach(function (pp) { if (!acc || nChars(acc + '，' + pp) <= (capChars || 60)) acc = acc ? acc + '，' + pp : pp; });
          return acc || safeCut(t1, capChars || 60);
        });
      };
      var genericName = function (n) {
        return /(一览|猜想|介绍|说明|背景|回顾|盘点|汇总|附|时间|价格|玩法|外观|总结|答疑|补充)$/.test(String(n).trim());
      };
      if (shortP && (platform === 'weibo' || platform === 'xhs')) {
        // 微博/小红书：第一条讲透（标题 + 两三条硬事实），后面每条只留一句，
        // 三条平均分力反而没有重点，读者记不住任何一条
        var takeN = named ? (platform === 'weibo' ? 3 : 4) : (['weibo', 'xhs'].indexOf(platform) > -1 ? 3 : 2);
        ranked.slice(0, takeN).forEach(function (b, bi) {
          var n = bi === 0 ? (named ? 2 : 3) : 1;
          var sArr = bestSents(b, 88, n);
          var name = b.name.replace(/\s+/g, ' ').trim().replace(/《[^》]{2,40}》/g, function (mm) {
            var inner = mm.slice(1, -1);
            var qm = inner.match(/[“"「]([^”"」]{2,12})/);
            if (qm) return '《' + qm[1] + '》';
            inner = inner.replace(/[“”"「」]/g, '');
            return '《' + (nChars(inner) > 10 ? safeCut(inner, 10) : inner) + '》';
          });
          var capN = bi === 0 ? 20 : 14;
          if (nChars(name) > capN) {
            var half = name.split(' ')[0];
            var bk = name.match(/《([^》]{2,12})》/);
            if (nChars(half) >= 6 && nChars(half) <= capN) name = half;
            else if (bk) name = name.slice(0, name.indexOf('《')) + '《' + (nChars(bk[1]) > 8 ? safeCut(bk[1], 8) : bk[1]) + '》';
            else name = safeCut(name, capN);
          }
          if (genericName(name)) name = '';
          out.push((name ? name + '：' : '') + sArr.map(stripSeq).join('。') + '。');
        });
      } else if (shortP) {
        var takeS = platform === 'douyin' && !named ? 5 : 3;
        ranked.slice(0, takeS).forEach(function (b, sbi) {
          var sArr = bestSents(b, 88, named ? 2 : (platform === 'douyin' ? (sbi === 0 ? 2 : 1) : 2));
          var s0 = sArr.map(endDot).join('');
          var name = b.name.replace(/\s+/g, ' ').trim();
          if (nChars(name) > 18) {
            var half = name.split(' ')[0];
            if (nChars(half) >= 6 && nChars(half) <= 18) name = half;
            else if (name.indexOf('《') > 0 && nChars(name.slice(0, name.indexOf('《'))) <= 18) name = name.slice(0, name.indexOf('《'));
            else name = safeCut(name, 18);
          }
          name = name.replace(/《\s*[“"「]?([^》]{2,12})[”"」]?\s*》/g, '《$1》');
          if (genericName(name)) name = '';
          out.push((name ? name + '：' : '') + s0);
        });

        // 超预算就砍最后一条，短平台宁可少一条，不要挤成 400 字
        if (platform === 'douyin') out.push('你怎么看？');
        if (platform === 'xhs') out = out.map(function (x) { return '· ' + x; });
      } else {
        // 长稿要有个「头条」：把数字最硬的那条提到最前面，其余按原文顺序
        var leadSec = ranked[0];
        var ordered = secs.indexOf(leadSec) > 0 ? [leadSec].concat(secs.filter(function (b) { return b !== leadSec; })) : secs;
        ordered.forEach(function (b) {
          var ss = splitSentences(b.text).filter(function (x) { return nChars(stripPunct(x)) >= 8; });
          var nums = ss.filter(function (x) { return numScore(x) > 0; });
          var pick = nums.slice(0, 2);
          ss.forEach(function (x) { if (pick.length < 2 && pick.indexOf(x) < 0) pick.push(x); });
          if (!pick.length) return;
          // 挑完按原文语序排回去，否则「结论在前、背景在后」
          pick.sort(function (a2, b2) { return ss.indexOf(a2) - ss.indexOf(b2); });
          var name = b.name.replace(/\s+/g, ' ').trim();
          out.push((name ? name + '\n' : '') + pick.map(function (x) { return endDot(shut(stripSeq(x))); }).join(''));
        });
      }
      if (!out.length) return null;
      // 合集稿也得有一句自己的判断，不然通篇只是转述
      var allT = ranked.slice(0, 3).map(function (b) { return b.name + b.text; }).join('');
      var verdict = '';
      if (/(英伟达|黄仁勋|人工智能|AI)/.test(allT)) verdict = '一个人回不回得来，成了这家公司最大的风险敞口';
      else if (/(金价|黄金|盎司)/.test(allT)) verdict = '金价这个位置，追涨杀跌都容易吃亏';
      else if (/(指数|科创|创业板|稳市场|融资)/.test(allT)) verdict = '政策托得越密，越说明市场自己站不稳';
      else if (/(养老|托育|一老一小)/.test(allT)) verdict = '文件写得细，落地要看社区有没有人手';
      else if (/(皮肤|卡包|卡套|外观|联动|蛋仔|三角洲|版本)/.test(allT)) verdict = '玩家掏的钱其实是每次开箱那半秒的新鲜感，外观只是壳';
      else if (/(芯片|算力|PCB|供应链)/.test(allT)) verdict = '缺货既是订单，也是涨价理由';
      if (shortP && !verdict) verdict = '数字后面还有一层，是落到自己身上合不合算';
      if (shortP && verdict && !/说句实在话/.test(out.join(''))) {
        var vAt = out.filter(function (x) { return !/^你怎么看/.test(x); }).length;
        out.splice(vAt, 0, verdict + '。');
      }
      var bodyR;
      if (shortP && platform === 'xhs') {
        bodyR = out.map(function (x, i) { return i ? '· ' + stripPunct(x) : stripPunct(x); }).join('\n');
      } else if (shortP && platform === 'douyin') {
        bodyR = out.join('\n');
      } else {
        bodyR = out.join('\n\n');
      }
      // 短平台只挑了 3-4 条，事实率要按「这几条里的事实」算，不能拿全篇 20 条分母
      var pickN = shortP ? (platform === 'weibo' ? 3 : platform === 'xhs' ? 4 : (platform === 'douyin' && !named ? 5 : 3)) : secs.length;
      var usedText = shortP ? ranked.slice(0, pickN).map(function (b) { return b.text; }).join('。') : secs.map(function (b) { return b.text; }).join('。');
      var factPool = extractFacts(usedText);
      if (!shortP && /](?:\s*\n\s*)?$/.test(bodyR)) bodyR = bodyR.replace(/\s+$/, '');
      var titleR = balanceQuotes(makeTitle(c.title, hero, firstFact, platform, kws, c.text));
      if (shortP && nChars(titleR) > 18) {
        var tp = titleR.split(/[｜|]/);
        var tail = tp[1] ? tp[1].trim() : '';
        if (nChars(tail) > 10) tail = safeCut(tail, 10);
        titleR = (tp[0] || '').trim() + (tail ? '｜' + tail : '');
        // 短平台宁可要半句完整的，也不要「差的不只」这种断词
        if (nChars(titleR) > 18) {
          var cp = titleR.indexOf('，');
          if (cp > 6 && nChars(titleR.slice(0, cp)) >= 8) titleR = titleR.slice(0, cp);
          else titleR = safeCut(titleR, 18);
        }
      }
      var headNames = (c.blocks || []).map(function (b) { return (b.name || '').trim(); }).filter(Boolean);
      var flText = bodyR.split('\n').filter(function (ln) {
        var t = ln.trim();
        if (!t) return true;
        if (headNames.indexOf(t) > -1) return false;
        // 单行就是个小标题（无标点、很短），不算句子
        if (nChars(t) <= 16 && !/[。！？，；：]/.test(t)) return false;
        return true;
      }).join('\n');
      var aiR = detect(bodyR), flR = fluency(flText || bodyR);
      var voiceR = ctx.voice || think(picked, a.items);
      titleR = stripHashTitle(normalizePunct(stripControl(titleR)));
      bodyR = normalizePunct(stripControl(stripTagLines(bodyR)));
      if (bodyR && !/[。！？!?…]$/.test(bodyR.trim())) bodyR = bodyR.trim() + '。';
      var outAll = titleR + '\n' + bodyR;
      return {
        platform: platform, platformName: P.name, title: titleR, body: bodyR,
        tags: c.topics.length ? c.topics.slice(0, 3) : [],
        words: nChars(bodyR), target: shortP ? target : nChars(bodyR), srcLen: a.srcLen,
        noise: { title: c.title, log: c.log, stats: c.stats, blocks: (c.blocks || []).map(function (b) { return { name: b.name || '正文', chars: nChars(b.text) }; }) },
        facts: factCheck(outAll, factPool), keyFacts: keyFactCoverage(outAll, factPool),
        docType: { type: 'roundup', label: '要闻合集', hint: '多条目并列，按条列不按论点写' },
        angles: [], persona: { key: personaKey, name: persona.name, note: persona.note },
        sentMax: Math.round((P.sentMax || 34) * persona.sentScale),
        paraSize: 2, lead: shortP ? stripPunct(out[0]) : '', gaps: gaps,
        review: review(bodyR, { judge: verdict || (voiceR && voiceR.judge), counter: voiceR && voiceR.counter, short: voiceR && voiceR.short }, factCheck(outAll, factPool)),
        ai: aiR, fluency: flR, rounds: 0, dup: dupRatio(bodyR), keywords: kws,
        ms: Math.round(nowMs() - t0), meta: { strength: strength, sentences: picked.length, sections: secs.length, roundup: true }
      };
    }
    var roundupOut = buildRoundup();
    if (roundupOut) return roundupOut;

    // 海报式分行文案（微博/公告那类「一句一行」）：任何平台都按原有分行出，
    // 不硬套导语-论证-结论那套骨架，硬套只会写出五十个字还假装有理有据
    var body, packed = false;
    if (c.lineStyle) {
      body = lineStyleBody(ctx, Math.round(P.max * 0.92), platform === 'xhs');
      body = expandShort(body, ctx, target, a.items, platform);
      if (platform === 'douyin') body += '\n你怎么看？';
      if (ctx.tagsLine && platform !== 'douyin') body += '\n' + ctx.tagsLine;
    } else if (['weibo', 'xhs', 'douyin', 'bee'].indexOf(platform) > -1 && a.srcLen >= 60) {
      // 长文喂短平台：换成「导语—事实—判断」的短文体，而不是把长文截短
      var pk = shortPack(ctx, platform, Math.round(P.max * 1.15));
      if (pk && a.facts.length >= 5 && keyFactCoverage(pk, a.facts).rate < 0.5) pk = '';
      if (pk) { body = pk + (ctx.tagsLine ? '\n' + ctx.tagsLine : ''); packed = true; }
      else body = (BUILDERS[platform] || buildToutiao)(secs, ctx);
    } else {
      body = (BUILDERS[platform] || buildToutiao)(secs, ctx);
    }
    if (packed) body = expandShort(body, ctx, target, a.items, platform);

    // 短稿漏了时间锚点就补上（只补原文出现的日期，不另造）
    if (!c.lineStyle && ['weibo', 'xhs', 'douyin', 'bee'].indexOf(platform) > -1 &&
        ctx.dateAnchor && body.indexOf(ctx.dateAnchor) < 0) {
      body = ctx.dateAnchor + '，' + body;
    }
    // 长稿专治排比：检测器说有三条连着一样长，就并一处再看
    if (!c.lineStyle && !packed) {
      var pass = 0;
      while (pass < 2) {
        var preAI = detect(body);
        var par = preAI.dims.filter(function (d) { return d.id === 'parallel'; })[0];
        if (!par || !par.hits) break;
        var before = body;
        body = varyLongProse(body);
        if (body === before) break;
        pass++;
      }
    }

    // 7) 三道闸门：AI 味 + 通顺度，最多回修 3 轮。
    //    只要命中已知 AI 指纹就先跑一轮去味，不做「分数刚好压线」的自我安慰。
    var ai = detect(body);
    var fl = fluency(body);
    var rounds = 0;
    var hasTells = ai.dims.some(function (d) {
      return ['elevate', 'connective', 'notbut', 'notonly', 'nosource', 'bigword', 'emptyadv'].indexOf(d.id) > -1;
    });
    if (c.lineStyle) {
      // 分行体本来就是一行一句的短句，通顺闸门按「行」判，不按散文判：
      // 没有半截句、没有孤立连接词就算过
      var badLine = body.split('\n').filter(function (l) {
        var t = stripPunct(l);
        return t && (nChars(t) < 2 || /^[，。、；：]/.test(t) || /[的地得]$/.test(t));
      }).length;
      fl = { score: badLine * 6, fragment: 0, orphan: 0, verbless: 0, pass: badLine === 0, mode: 'lines' };
    }
    while (!c.lineStyle && !packed && (hasTells || ai.score > 28 || !fl.pass) && rounds < 3) {
      if (!fl.pass) body = repairFluency(body);
      if (ai.score > 28 || hasTells) body = deAI(body, 2 + rounds);
      ai = detect(body);
      fl = fluency(body);
      hasTells = ai.dims.some(function (d) { return ['elevate', 'connective', 'notbut', 'notonly', 'nosource', 'bigword', 'emptyadv'].indexOf(d.id) > -1; });
      rounds++;
    }
    body = tidy(body);
    if (!c.lineStyle && !packed) body = fixQuoteBreaks(body);
    if (!c.lineStyle && !packed) {
      if (personaKey === 'boss') body = leadWithDensity(body);
      body = stripDupLead(body, hook);
      body = stripDupLead(body, title);
      body = fitLength(body, platform, target);
      body = fillShort(body, a.items, platform, target);
      body = expandShort(body, ctx, target, a.items, platform);
      body = adaptAudience(body, personaKey, a.items);
    }
    // 分点被压成一整行的话，按顿点重新分行（不影响内容，只修版式）
    body = body.replace(/([。！？%％）])(· )/g, '$1\n$2').replace(/(：)(· )/g, '$1\n$2');

    var title = balanceQuotes(makeTitle(c.title, hero, firstFact, platform, kws, c.text));
    if (!c.lineStyle && !packed && title && splitSentences(body).length > 1) {
      var trimmed = stripDupLead(body, title);
      if (nChars(trimmed) >= Math.min(200, target * 0.6)) body = trimmed;
    }
    if (!c.lineStyle && !packed) body = dropBrokenQuotes(body);
    // 短稿兜底：关键事实一条都没进稿时，把最能核的那几条补进去（不编，只搬原文）
    if (!c.lineStyle && !packed && ['xhs', 'douyin', 'weibo', 'bee', 'coolapk'].indexOf(platform) > -1) body = softenShort(body, platform);
    if (!c.lineStyle && !packed) body = enforceFacts(body, a.items, platform, P);

    // 编辑部自评：先看这一稿哪里最差，再动手改，不是交出去就算完
    var factsNow = factCheck(title + '\n' + body, a.facts);
    var rv = review(body, ctx.voice, factsNow);
    var fixRound = 0;
    while (!packed && rv.score < 78 && fixRound < 2) {
      var fixHook = rv.issues.some(function (x) { return x.id === 'hook'; });
      var fixRhythm = rv.issues.some(function (x) { return x.id === 'rhythm'; });
      if (fixHook) {
        var lead = ctx.lead || (firstFact ? punchOf(firstFact.t, 30) : '');
        var bodyStart = body.indexOf('\n\n');
        var headBlock = bodyStart > -1 ? body.slice(0, bodyStart) : '';
        var rest = bodyStart > -1 ? body.slice(bodyStart + 2) : body;
        // 单段稿没有 \n\n，旧写法 slice(1) 会啃掉正文第一个字（「中国证监会」→「国证监会」）
        if (lead && !/\d/.test(stripPunct((headBlock || rest).slice(0, 30)))) {
          var leadPlain = stripPunct(lead);
          var head2 = rest.slice(0, leadPlain.length + 1);
          var dup = nChars(leadPlain) >= 8 && stripPunct(head2).indexOf(leadPlain.slice(0, 12)) > -1;
          body = (headBlock ? headBlock + '\n\n' : '') + lead + '。' + (dup ? rest.slice(leadPlain.length + 1) : rest);
        }
      }
      if (fixRhythm) body = rebalanceParas(body);
      body = tidy(body);
      body = dedupeSents(body);
      factsNow = factCheck(title + '\n' + body, a.facts);
      rv = review(body, ctx.voice, factsNow);
      fixRound++;
    }

    // 修完再补一次短稿展开：前面的去重/画像可能会把分析句当成冗余删掉
    body = expandShort(body, ctx, target, a.items, platform);

    // 人类写法层：只调断句、标点和语气，不新增任何事实。
    // 场景/情绪由素材判断，平台决定句长上限；选过的修辞记进 localStorage，
    // 下一稿会避开最近用过的套路。
    var humanMeta = null;
    if (H && !c.lineStyle && body) {
      var hScene = H.sceneKey(c.text);
      var hTone = (hScene === 'life' || hScene === 'health' || hScene === 'education') ? 'warm'
        : (platform === 'weibo' || platform === 'coolapk') ? 'sharp'
        : (platform === 'xhs' || platform === 'douyin' || platform === 'bee') ? 'light' : 'cool';
      body = H.polish(body, { platform: platform, scene: hScene, tone: hTone });
      humanMeta = H.lastMeta ? H.lastMeta() : null;
    }

    // 闸门数字必须是「最终这一稿」的，不能拿回修过程中的旧值交差
    ai = detect(body);
    if (!c.lineStyle) fl = fluency(packed ? body.replace(/^[#·].*$/gm, '') : body);

    body = dedupeSents(body);
    body = body.replace(/，[^，。；！？]{0,16}(至|为|达|约|超|近|降|升|增|减|涨|跌)。/g, '。');
    if (['weibo', 'xhs', 'douyin', 'bee'].indexOf(platform) > -1 && ctx.dateAnchor && body.indexOf(ctx.dateAnchor) < 0) {
      body = ctx.dateAnchor + '，' + body;
    }
    title = stripHashTitle(normalizePunct(stripControl(title))).replace(/[，,；;：:]+$/, '').trim();
    // 标题结尾不能是「差的不只是十几克」这种依赖下文的半截话
    title = title.replace(/[，,][^，,]*(?:不只是|不是|而是|同比|环比|增长|下降|达到|超过)[^，,]*$/, '')
      .replace(/[，,][^，,]*差的不只[^，,]*$/, '')
      .replace(/[，,][^，,]*(?:一款|一个|一种|一项|这批|这些|这家|这个|该|其|等)$/, '')
      .replace(/[，,][^，,]{1,2}$/, '')
      .replace(/[，,；;：:]+$/, '').trim();
    body = normalizePunct(stripControl(stripTagLines(body)));
    body = body.split('\n').map(function (l) {
      return l.replace(/^(\d{1,2}[.、)]\s*)?([·•\-]\s*)?[，,；;：:]+/, '$1$2').replace(/[，,；;：:]+$/, '');
    }).join('\n');
    body = body.replace(/([。！？；])[ \t]*\1/g, '$1').replace(/[ \t]+([，。！？；：])/g, '$1')
      .replace(/[，,；;：:]\s*。/g, '。').replace(/[，,；;：:]\s*([！？])/g, '$1')
      .replace(/([。！？；])[，,；;：:]+/g, '$1')
      .replace(/[。！？；][，,]+/g, function (m) { return m.charAt(0); })
      .replace(/，{2,}/g, '，').replace(/，\s*,/g, '，').replace(/,\s*，/g, '，')
      .replace(/[·•]\s*[，,；;：:]+/g, '')
      .replace(/。[，,][^。！？]{0,40}。/g, '。');
    if (body && !/[。！？!?…]$/.test(body.trim())) body = body.trim() + '。';
    // 最终硬闸门：任何平台都不允许超出字数上限
    body = hardCap(body, P.max);
    var output = title + '\n' + body;
    var cleanPool = extractFacts(c.title + '\n' + c.text);

    return {
      platform: platform,
      platformName: P.name,
      title: title,
      body: body,
      tags: tagList,
      words: nChars(body),
      target: target,
      srcLen: a.srcLen,
      noise: { title: c.title, log: c.log, stats: c.stats, blocks: c.blocks.map(function (b) { return { name: b.name || '正文', chars: nChars(b.text) }; }) },
      facts: factCheck(output, cleanPool),
      keyFacts: keyFactCoverage(output, cleanPool),
      docType: dtype,
      angles: angles,
      persona: { key: personaKey, name: persona.name, note: persona.note },
      sentMax: Math.round((P.sentMax || 34) * persona.sentScale),
      paraSize: personaKey === 'peer' ? 4 : (personaKey === 'boss' ? 2 : 2),
      lead: ctx.lead,
      gaps: gaps,
      review: rv,
      ai: ai,
      fluency: fl,
      rounds: rounds,
      dup: dupRatio(body),
      keywords: kws,
      ms: Math.round(nowMs() - t0),
      meta: { strength: strength, sentences: picked.length, sections: ctx.sections.length, human: humanMeta }
    };
  }


  /* ==========================================================================
     12. 标题候选（titles）
     --------------------------------------------------------------------------
     一个标题不够用：头条要信息量，微博要短促，小红书要钩子，知乎要问句。
     这里按六种写法各出一版，并标出每版有没有硬事实、长度合不合适。
     ========================================================================== */
  var META_LINE = /(本文由|转载请|关注者|阅读时长|责任编辑|来源：|作者@|^\d+\s*(天|小时|分钟)$)/;

  function titlePool(a, c) {
    return a.items.filter(function (x) {
      var t = stripPunct(x.t);
      return nChars(t) >= 16 && !META_LINE.test(t) && VERB_RE.test(t);
    }).sort(function (x, y) { return (y.rel || 0) - (x.rel || 0); });
  }

  function coreOf(t, cap) {
    // 取一句里最像导语的那一截：去掉「据…」「在…」「11月23日，」这些前置壳
    var x = stripPunct(t)
      .replace(/^据[^，。]{2,30}[，。]?/, '')
      .replace(/^(报道介绍称|报道称|据介绍|据了解|记者获悉|消息称)[，。]?/, '')
      .replace(/^(随着|日前|近日|目前|如今|当天|昨天|今天|数据显示|记者了解到)[^，。]{0,14}[，。]/, '')
      .replace(/[#＃]+/g, '')
      .replace(/^在[^，。]{2,18}(?:上|中|里|时)[，]/, '')
      .replace(/^\d{1,2}月\d{1,2}日[，、]?/, '')
      .replace(/[（(][^）)]{0,12}[）)]/g, '')
      .replace(/(?:\u4e00-\u9fa5|\u4e00-\u9fa5){0,0}/g, '');
    x = x.replace(/(?:[\u4e00-\u9fa5]{2,12}、){2,}/g, '多部门');
    x = x.replace(/《([^》]{8,})》/g, function (m, inner) { return '《' + inner.slice(0, 8) + '》'; });
    var pieces = x.split('，').filter(function (y) { return nChars(y) > 3; });
    var acc = '';
    for (var i = 0; i < pieces.length; i++) {
      var nxt = acc ? acc + '，' + pieces[i] : pieces[i];
      if (nChars(nxt) > (cap || 20)) break;
      acc = nxt;
    }
    acc = acc.replace(/[，、；：]?\s*\d{1,2}月\d{1,2}日$/, '').replace(/[，、；：\s]+$/, '');
    for (var k2 = 0; k2 < 3; k2++) {
      if (/[与和、为是在对把被从向及以及比约超至]$/.test(acc)) { acc = acc.slice(0, -1).replace(/[，、；：\s]+$/, ''); continue; }
      break;
    }
    if (!acc) acc = safeCut(pieces[0] || x, cap || 20);
    // 别切在词中间：「高性价」「十大流行语公」这类半截词退一格
    for (var k3 = 0; k3 < 2; k3++) {
      var tail = acc.charAt(acc.length - 1);
      var rest = x.slice(x.indexOf(acc) + acc.length, x.indexOf(acc) + acc.length + 1);
      if (acc.length >= (cap || 20) - 1 && /[\u4e00-\u9fa5]/.test(tail) && /^(布|式|性|率|度|额|量|比|化|者|员|品|款|机|器|局|方|国|市|区|县|省|价|能|数)$/.test(rest)) {
        acc = acc.slice(0, -1);
        continue;
      }
      break;
    }
    return acc.replace(/[。！？]$/, '');
  }

  function titles(raw, opts) {
    opts = opts || {};
    var a = analyze(raw), c = clean(raw);
    var pool = titlePool(a, c);
    var facts = pool.filter(function (x) { return x.types.indexOf('num') > -1; });
    var first = facts[0] || pool[0];
    var second = facts[1] || pool[1];
    var kws = keywords(c.text).slice(0, 6);
    var headWord = (c1 || '').split('，')[0].replace(/^(?:国家|有关|多位|一名|这位)/,'').slice(0, 10);
    var cands = [];

    var DANGLE = /(到|为|是|的|和|与|及|以及|以|从|向|对|在|由|至|比|约|超|不足|将|把|被|让|而|却|就|也|还|都|了|着|过)$/;
    function polish(t) {
      var x = String(t).replace(/[，、；：\s。！？]+$/, '');
      for (var k = 0; k < 4; k++) {
        if (DANGLE.test(x)) { x = x.slice(0, -1).replace(/[，、；：\s]+$/, ''); continue; }
        break;
      }
      return x;
    }
    function add(text, style, note) {
      var t = polish(tidy(String(text || '')));
      if (!t || nChars(t) < 8) return;
      if (META_LINE.test(t)) return;
      if (!VERB_RE.test(t) && !/[0-9]/.test(t) && t.indexOf('？') < 0) return;
      t = t.replace(/(?:与|和)[\u4e00-\u9fa5]{1,3}$/, '').replace(/(性价|可持|同比|环比|以及|并且)$/, '').replace(/[，、；：\s]+$/, '');
      cands.push({ text: t, style: style, chars: nChars(t), facts: (t.match(/\d+/g) || []).length, note: note || '' });
    }

    if (!first) return [];
    if (cands.length === 0 && pool[1]) add(coreOf(pool[1].t, 20), '信息型', '一条硬事实');
    var c1 = coreOf(first.t, 24);
    var c2 = second ? coreOf(second.t, 18) : '';

    var srcTitle = String(c.title || '').replace(/[#＃]/g, '').trim();
    if (nChars(srcTitle) >= 8 && nChars(srcTitle) <= 32) add(srcTitle, '原标题', '原文标题，最稳的一条');
    add(c1, '直陈型', '一句话说清发生了什么');
    var numM = first.t.match(/\d+(?:\.\d+)?(?:%|％|亿|万|倍|元|点|款|人|天|℃)?/g) || [];
    var num = numM.filter(function (n) {
      return !/(月|日|年)/.test(first.t.charAt(first.t.indexOf(n) + n.length)) && n.length >= 3;
    })[0];
    if (num && c1.indexOf(num) > 0) add(polish(num + '，' + c1.replace(num, '')), '数字型', '数字打头，最抗滑');
    if (c2 && simOf(c1, c2) < 0.5 && nChars(c1) <= 16 && nChars(c2) <= 14) add(c1 + '，' + c2, '冲突型', '两个事实对着放');
    if (c2 && nChars(headWord || '') >= 2) add(headWord + '：' + c2, '信息型', '冒号后直接给结论');
    if (headWord) add(headWord + '，问题到底出在哪？', '疑问型', '留一个真问题');
    if (first && second && /(涨|跌|升|降|超|不到|仅|只|先|后)/.test(first.t + second.t)) {
      var a1 = coreOf(first.t, 14), a2 = coreOf(second.t, 14);
      if (nChars(a1) >= 8 && nChars(a2) >= 8 && VERB_RE.test(a1) && VERB_RE.test(a2) &&
          !/(电|讯|^\d{1,2}月)/.test(a1 + a2)) {
        add('一边是' + a1 + '，一边是' + a2, '对比型', '两边摆一起');
      }
    }
    if (cands.length < 3 && pool[1]) {
      var kw0 = keywords(c.text)[0];
      add((kw0 && nChars(kw0) >= 2 && nChars(kw0) <= 8 ? kw0 + '：' : '') + coreOf(pool[1].t, 18), '信息型', '关键词加一条事实');
      if (pool[2]) add(coreOf(pool[2].t, 20), '直陈型', '另一条硬事实');
    }
    var caps = { weibo: 18, xhs: 20, douyin: 20, toutiao: 24, zhihu: 26, wechat: 24, baijia: 24, bili: 26, coolapk: 20, bee: 20 };
    var plat = opts.platform, capMax = (plat && caps[plat]) || 30;
    // 引擎自己出的那版标题最稳，先放进候选池
    try {
      var rw = rewrite(raw, { platform: plat || 'toutiao', persona: opts.persona });
      if (rw && rw.title) add(rw.title, '原稿首选', '引擎按平台结构生成的那版');
    } catch (e2) {}
    cands.forEach(function (x) { x.fit = x.chars <= capMax ? '合适' : '偏长'; });
    var seen = [];
    cands = cands.filter(function (x) {
      var key = x.text.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
      for (var i = 0; i < seen.length; i++) if (simOf(key, seen[i]) > 0.7) return false;
      seen.push(key); return true;
    });
    cands = cands.filter(function (x) {
      var q = (x.text.match(/《/g) || []).length === (x.text.match(/》/g) || []).length
        && (x.text.match(/“/g) || []).length === (x.text.match(/”/g) || []).length;
      if (!q) return false;
      if (x.fit === '偏长' && x.chars > capMax * 1.5) return false;
      if (x.facts === 0 && !/(停|涨|跌|发布|宣布|通过|上线|死亡|被|判|罚|破|创|公布|提名|入围|投票|获奖|举办|开赛|申遗|逮捕|打出|战胜|收获|夺冠|晋级|出线|支持|采用|搭载|实测|覆盖|惠及|压缩|调整|增长|降至|提升|突破|售罄|开售|定档|上映|开播|代言|入选|扩招|报名|参赛|出场|贡献|下行|上行|新增|取消|试行|实施|施行|新增)/.test(x.text)) return false;
      return true;
    });
    if (!cands.length) {
      var fb = coreOf((pool[0] && pool[0].t) || srcTitle || (a.items[0] && a.items[0].t) || '', 20);
      if (fb && nChars(fb) >= 8) cands.push({ text: fb, style: '信息型', chars: nChars(fb), facts: (fb.match(/\d+/g) || []).length, note: '原文主体事实', fit: '合适' });
    }
    cands.sort(function (x, y) {
      return (y.facts * 2 + (y.fit === '合适' ? 2 : 0)) - (x.facts * 2 + (x.fit === '合适' ? 2 : 0));
    });
    return cands.slice(0, opts.n || 5).map(function (x) {
      return { title: x.text, style: x.style, chars: x.chars, facts: x.facts, fit: x.fit, note: x.note };
    });
  }

  /* ==========================================================================
     13. 模拟评论区（comments）
     --------------------------------------------------------------------------
     不编故事：每条评论只建立在稿子里已有的事实和判断上，换不同人的口吻说话。
     五种腔调：共鸣 / 补充 / 质疑 / 追问 / 调侃。
     ========================================================================== */
  function comments(raw, opts) {
    opts = opts || {};
    var a = analyze(raw), c = clean(raw);
    var pool = titlePool(a, c);
    var facts = pool.filter(function (x) { return x.types.indexOf('num') > -1; })
      .map(function (x) { return coreOf(x.t, 24); })
      .filter(function (t) {
        return nChars(t) >= 8 && nChars(t) <= 30 && !/[，、；：]$/.test(t)
          && VERB_RE.test(t)
          && (t.match(/\d{4}年/g) || []).length < 2
          && !/(电，|通讯|据.*(称|表示|内容)|^人民财讯|^新华社|#)/.test(t);
      });
    var claims = a.items.filter(function (x) { return x.types.indexOf('claim') > -1 && nChars(x.t) >= 14; });
    var all = c.text;
    var kws = keywords(c.text);
    var headWord = (kws.filter(function (k) { return nChars(k) >= 2 && nChars(k) <= 6; })[0]) || '这件事';
    var f = facts.slice(0, 4);
    var claim = claims[0] ? coreOf(claims[0].t, 20) : '';
    var city = (all.match(/(重庆|上海|北京|广东|四川|西安|成都|杭州|武汉|贵州|云南|山东|江苏|湖南|福建)/) || [])[0] || '';
    var out = [];
    function add(persona, tone, text) {
      var t = tidy(text).replace(/[，、；：\s]+$/, '');
      if (!t || nChars(t) < 8 || nChars(t) > 68) return;
      if (out.some(function (x) { return simOf(stripPunct(x.text), stripPunct(t)) > 0.75; })) return;
      out.push({ persona: persona, tone: tone, text: t });
    }
    var hasNum = function (t) { return /[0-9]/.test(t); };
    var byNum = function (i, suffix) {
      var t = f[i];
      return t && hasNum(t) ? t + '，' + suffix : '';
    };

    var isSport = /(比赛|小组赛|世界杯|球员|球队|比分|夺冠|冠军|奖牌|对手|赛场)/.test(all);
    var isGame = /(玩家|游戏|皮肤|版本|赛季|卡池|开服|副本|联机|抽卡)/.test(all);
    var isMedical = /(医院|患者|医生|手术|确诊|抢救|药品|病房)/.test(all);
    var isWeather = /(气温|降温|回暖|气象|冷空气|高温|降雨|台风)/.test(all);
    var isMoney = /(股|指数|基金|房价|金价|利率|债|成交额|板块)/.test(all);
    var isCulture = /(申遗|流行语|非遗|文化|传统|博物馆|文物)/.test(all);
    var isInter = /(外媒|警方|逮捕|枪击|逃犯|BBC|报道称)/.test(all);
    var isLive = /(司机|乘客|手机|打车|网约车|报警|收费|归还)/.test(all);
    var dirTxt = all.slice(0, 240);
    var upN = (dirTxt.match(/涨|上涨|走强|回升|放量/g) || []).length;
    var downN = (dirTxt.match(/跌|下跌|走弱|回落|缩量/g) || []).length;
    var down = downN > upN;

    if (isSport) {
      add('老球迷', '共鸣', byNum(0, '这个比分看着轻松，每局其实都得咬住') || '比分看着轻松，每局其实都得咬住。');
      if (city) add(city + '观众', '补充', '在' + city + '看这种比赛，现场比转播热得多。');
      add('路人', '追问', '赢下这一场之后，下一轮对手是谁？');
      add('数据党', '补充', byNum(1, '这个分差只能说明当天状态，说明不了全部') || '单场数据只能说明当天状态。');
      add('唱反调', '质疑', '小组赛赢得漂亮，别急着把冠军提前颁了。');
    } else if (isGame) {
      add('老玩家', '质疑', byNum(0, '换皮不换手感，开箱那一下爽完就完了') || '换皮不换手感，开箱那一下爽完就完了。');
      add('收藏党', '共鸣', '限定款永远比常规款好看，这规律没变过。');
      add('白嫖党', '调侃', '好看是好看，钱包说它不同意。');
      add('路人', '追问', '所以到底改不改手感？这才是关键。');
    } else if (isMedical) {
      add('家属', '共鸣', '这种事落到谁家都扛不住，钱和人一起扛不住。');
      add('同行', '补充', '一线缺的往往不是设备，是能顶班的人。');
      add('旁观者', '质疑', '每次都是出了事才想起来补漏洞。');
      add('追问者', '追问', claim ? claim + '，后续有没有更具体的说法？' : '这类情况到底有多常见，有没有统计？');
    } else if (isWeather) {
      if (city) add(city + '本地人', '共鸣', '早上穿外套，中午穿短袖，这种天气最折腾人。');
      add('家长', '追问', '孩子这两天最容易感冒，学校有没有提醒？');
      add('数据党', '补充', byNum(0, '这个温度放在 12 月确实反常') || '这个温度放在 12 月确实反常。');
      add('较真人', '质疑', '“坏回暖”不是气象术语，媒体别自己造词。');
      add('上班族', '调侃', '升温的时候上班，降温的时候也上班。');
    } else if (isMoney) {
      add('老股民', '补充', byNum(0, '盘面还得看这个数，一天涨跌当不了趋势') || '一天的涨跌当不了趋势，仓位才是自己的事。');
      add('上班族', down ? '共鸣' : '调侃', down ? '账户又绿了，工资条还是那个数。' : '账户终于红了，可惜只红了一天。');
      add('新手', '追问', (f[0] && hasNum(f[0]) ? f[0] : '这个位置') + '，现在还能进吗？');
      add('理性派', '质疑', down ? '指数跌得不算多，个股跌得比指数狠。' : '指数涨得再好，也有个股掉队，别只看大盘。');
      add('看客', '调侃', '涨了劝别追，跌了劝别慌，分析师永远没错。');
    } else if (isCulture) {
      add('语文老师', '共鸣', '流行语年年评，最后能留下来的就那么几个。');
      if (f[0]) add('本地人', '补充', f[0] + '，这事跟本地关系不小。');
      add('较真人', '质疑', '名单里有一半词，我今年没见人真的用过。');
      add('旁观者', '追问', '评选标准到底是什么，能不能公开？');
    } else if (isLive) {
      add('打车族', '共鸣', byNum(0, '这钱不算离谱，绕路的时间和油钱都是成本') || '绕路的时间和油钱都是成本，这钱不算离谱。');
      add('司机同行', '补充', '平台派单压时间，绕路这趟基本白跑。');
      add('乘客视角', '质疑', '收费可以，但得提前说清楚，别到了才报价。');
      add('较真人', '追问', '平台规则里，送还遗失物到底怎么算费用？');
    } else if (isInter) {
      add('关注国际新闻的人', '共鸣', '这类案子拖得越久，追捕成本越高。');
      add('旁观者', '补充', byNum(0, '这个时间跨度说明搜捕并不轻松') || '搜捕拖了几个月，说明并不轻松。');
      add('较真人', '质疑', '外媒报道口径不一，先等警方通报。');
    } else {
      if (f[0]) add('旁观者', '共鸣', f[0] + '，这是稿里最硬的一条。');
      if (claim) add('理性派', '质疑', claim + '——话漂亮，执行起来未必。');
      if (f[1]) add('追问者', '追问', f[1] + '，有更细的说明吗？');
      add('老读者', '共鸣', headWord + '隔三差五上一次热搜，说明根子上的问题还在。');
      add('行业观察', '补充', '真正值得看的是后续动作，不是当天的热闹。');
    }

    // 不够条数时补两条通用视角，不硬凑数字、不重复
    if (out.length < (opts.n || 8)) {
      add('读到最后的人', '追问', '这篇里最该追问的一句，其实还没人回答。');
      add('谨慎派', '质疑', '先别急着站队，等后续通报再说。');
    }

    var order = { '共鸣': 0, '补充': 1, '质疑': 2, '追问': 3, '调侃': 4 };
    out.sort(function (x, y) { return (order[x.tone] || 0) - (order[y.tone] || 0); });
    var res = [], lastTone = '', lastPersona = '';
    out.forEach(function (x) {
      if (res.length >= (opts.n || 8)) return;
      if (x.tone === lastTone && x.persona === lastPersona) return;
      res.push(x); lastTone = x.tone; lastPersona = x.persona;
    });
    return res.map(function (x) { return { persona: x.persona, tone: x.tone, text: x.text }; });
  }

  return {
    version: '1.7.0',
    clean: clean,
    analyze: analyze,
    detect: detect,
    deAI: deAI,
    fluency: fluency,
    rewrite: rewrite,
    titles: titles,
    comments: comments,
    platforms: PLAT,
    factCheck: factCheck,
    review: review,
    think: think,
    _util: { clausesOf: clausesOf, shortLines: shortLines, stripPunct: stripPunct, splitSentences: splitSentences, keywords: keywords, punchOf: punchOf, nChars: nChars, simOf: simOf, tidy: tidy, extractFacts: extractFacts, factCheck: factCheck, keyFactCoverage: keyFactCoverage }
  };
});
