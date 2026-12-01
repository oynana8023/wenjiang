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

  function adapt(out, input, opts) {
    var body = String(out.body || '').replace(/[\u0001\u0002]/g, '').trim();
    var titles = [];
    function addTitle(t) {
      t = String(t || '').replace(/^[#＃\s]+/, '').replace(/\s*[#＃]+$/, '').trim();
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
    var sim = 0;
    try { sim = Math.round(E.similarity(input, body) * 100); } catch (e) { sim = 0; }
    var target = out.target || nChars(input);
    return {
      title: titles[0] || '',
      titles: titles.slice(0, 4),
      body: body,
      summary: body.slice(0, 78) + (body.length > 78 ? '…' : ''),
      tags: tags,
      keywords: out.keywords || tags,
      score: Math.max(35, Math.min(96, 100 - sim)),
      dupes: 0,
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
      // auto：原创度太低的稿子（长合集/通稿）仍交给原引擎，避免「换了引擎但稿子没变」
      if (mode === 'auto' && local.sim > 72) {
        var fb = originalRewrite.apply(E, arguments);
        fb.engine = 'local-v2-fallback';
        fb.fallbackReason = '原创度 ' + local.sim + '% 过高';
        return fb;
      }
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

  E.version = L.version || '1.6.9';
  E.engineName = 'WJLocal v' + E.version;
  return { version: E.version, rewrite: E.rewrite, comments: E.comments };
})();
