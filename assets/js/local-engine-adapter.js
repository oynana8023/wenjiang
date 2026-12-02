/* 文匠 AI · 本机引擎 v2 适配层
   作用：不替换整份 engine.js（平台提示、清洗、评论模板、工具函数仍复用原实现），
   只把「本机改写」的主入口 WJEngine.rewrite / comments 换成离线引擎 WJLocal。
   云端模型路径不受影响；WJLocal 异常时自动退回原引擎。 */
window.WJLocalAdapter = (function () {
  'use strict';
  var E = window.WJEngine;
  var L = window.WJLocal;
  if (!E || !L || !L.rewrite) {
    if (window.console) console.warn('[WJLocal] 引擎未加载，继续使用原本机引擎');
    return null;
  }
  var originalRewrite = E.rewrite;
  var originalComments = E.comments;

  function nChars(s) { return String(s || '').replace(/\s/g, '').length; }


  /* 兜底回原引擎时也要过一遍标签清洗：原引擎会把 tags 拼进正文，
     用户看到的「#话题# 混在稿子里」大多来自这条 fallback 路径。 */
  function cleanTags(s) {
    return String(s || '')
      .split('\n')
      .filter(function (line) { return !/^\s*#+[^#\s]{1,20}#(?:\s+#+[^#\s]{1,20}#)*\s*$/.test(line); })
      .map(function (line) {
        return line
          .replace(/(^|[。！？；\s])#+[^#\s，。！？；]{1,20}#+/g, '$1')
          .replace(/[ \t]*#+[^#\s，。！？；]{1,20}(?=[，。！？；]|$)/g, '')
          .replace(/[ \t]+([，。！？；：])/g, '$1')
          .replace(/^[，,；;：:]+/, '')
          .trim();
      })
      .filter(Boolean)
      .join('\n');
  }

  function cleanTagsList(arr) {
    return (arr || []).map(function (t) { return String(t || '').replace(/^[#＃\s]+|[#＃\s]+$/g, ''); })
      .filter(function (t) { return t && !/#/.test(t); });
  }

  function adapt(out, input, opts) {
    var body = cleanTags(String(out.body || '').replace(/[\u0001\u0002]/g, '')).trim();
    var titles = [];
    function addTitle(t) {
      t = cleanTags(String(t || '').replace(/^[#＃\s]+/, '').replace(/\s*[#＃]+$/, '')).trim();
      if (t && titles.indexOf(t) === -1) titles.push(t);
    }
    addTitle(out.title);
    try {
      L.titles(input, { n: 6, platform: opts.platform }).forEach(function (t) { addTitle(t && t.title); });
    } catch (e) { /* 标题候选失败不影响正文 */ }
    var tags = (out.tags || []).filter(function (t) {
      t = String(t || '').trim();
      return /^[\u4e00-\u9fa5A-Za-z0-9]{2,8}$/.test(t) && !/[把是被让给对从向于的了着过]/.test(t);
    }).slice(0, E.platTags ? E.platTags(opts.platform) : 5);
    if (!tags.length && out.keywords) tags = out.keywords.slice(0, 3);
    var sim = 0, cont = 0;
    try {
      sim = Math.round(E.similarity(input, body) * 100);
      cont = Math.round((E.copyRate ? E.copyRate(input, body, 12) : E.longSim(input, body, 12)) * 100);
    } catch (e) { sim = 0; cont = 0; }
    var target = out.target || nChars(input);
    return {
      title: titles[0] || '',
      titles: titles.slice(0, 4),
      body: body,
      summary: body.slice(0, 78) + (body.length > 78 ? '…' : ''),
      tags: tags,
      keywords: out.keywords || tags,
      // 改写幅度按「成稿里 12 字以上连续照搬的比例」算，不再用 3 字重合率，
      // 也不再把 35 分当保底——重排句子不该被算成改写。
      score: Math.max(0, Math.min(100, 100 - cont)),
      dupes: 0,
      cont: cont,
      words: E.countWords ? E.countWords(body) : nChars(body),
      target: target,
      srcLen: out.srcLen || nChars(input),
      sim: sim,
      style: opts.style || 'news',
      strength: opts.strength || 2,
      platform: opts.platform || 'toutiao',
      engine: 'local-v2'
    };
  }

  E.rewrite = function (input, opts) {
    opts = opts || {};
    var platform = opts.platform || 'toutiao';
    var words = Number(opts.words || 0);
    if (!words && E.autoWords) words = E.autoWords(nChars(input));
    try {
      var out = L.rewrite(String(input || ''), { platform: platform, words: words, strength: opts.strength || 2 });
      var local = adapt(out, String(input || ''), opts);
      var mode = window.WJ_LOCAL_MODE || 'auto';
      // 不再因为「相似度高」偷偷回退旧引擎：
      // 旧引擎同样是抽取式，回退只会让同一篇稿子出现两套语感，
      // 还会把真实的重合率藏起来。只有用户显式要求 legacy 才走旧引擎。
      if (mode === 'legacy') return originalRewrite.apply(E, arguments);
      return local;
    } catch (e) {
      if (window.console) console.warn('[WJLocal] 改写失败，退回原引擎：', e && e.message);
      return originalRewrite.apply(E, arguments);
    }
  };

  E.comments = function (text, opts) {
    opts = opts || {};
    var n = Number(opts.n || 6);
    try {
      var arr = L.comments(String(text || ''), { n: n });
      if (arr && arr.length) {
        var out = arr.map(function (x) { return String(x.text || '').trim(); }).filter(Boolean);
        if (out.length) return out.slice(0, n);
      }
    } catch (e) {
      if (window.console) console.warn('[WJLocal] 评论失败，退回原引擎：', e && e.message);
    }
    return originalComments.apply(E, arguments);
  };

  E.version = L.version || '1.7.0';
  E.engineName = 'WJLocal v' + E.version;
  return { version: E.version, rewrite: E.rewrite, comments: E.comments };
})();
