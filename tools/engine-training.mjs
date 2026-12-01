/* 本机引擎压力训练/回归脚本
   用法：node tools/engine-training.mjs [每个平台次数=5000]
   产物：tools/engine-training-report.json + .md
   说明：这是规则引擎的“训练”，做法是用大量脏语料做回归、找规则漏洞、修完再跑，
   不是梯度训练；每个平台独立跑，最后按平台汇总。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../assets/js/wj-local-engine.js');

const PER = Number(process.argv[2] || 5000);
const PLATFORMS = [
  ['toutiao', 760], ['baijia', 900], ['wechat', 1200], ['zhihu', 1000], ['bili', 1000],
  ['xhs', 420], ['douyin', 300], ['weibo', 220], ['coolapk', 600], ['bee', 420]
];

const BRANDS = ['华为', '小米', '苹果', '比亚迪', '特斯拉', '理想', 'OPPO', '荣耀', '三星', '蔚来'];
const MODELS = ['Mate 80', 'Xiaomi 17', 'iPhone 17 Pro', 'SU7', 'Model Y', 'L6', 'Find X9', 'Magic 8', 'Galaxy S26', 'ET5'];
const PEOPLE = ['余承东', '雷军', '库克', '王传福', '李想', '刘作虎', '赵明', '马斯克'];
const TOPICS = ['新品发布', '价格争议', '影像评测', '卫星通信', '智能驾驶', '续航实测', '发布会', '行业观察', '消费者权益', '售后体验'];
const CITIES = ['重庆', '上海', '北京', '深圳', '杭州', '成都', '武汉', '广州'];

function seed(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rnd(seedNum) {
  let a = seedNum;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const NOISE = [
  '点击查看详情',
  '广告',
  '责任编辑：张三',
  '原标题：这件事终于有结果了',
  '来源：某某财经',
  '本文来自微信公众号“科技观察”',
  '扫码关注公众号',
  '下载APP查看更多',
  '阅读原文',
  '免责声明：本文仅代表作者观点',
  '热门评论 点赞 收藏',
  '相关推荐：看完这篇再看下一篇',
  '登录 注册',
  '分享到微博 微信 QQ',
  '版权归原作者所有',
  '如有侵权请联系删除',
  '广告位招租',
  '限时秒杀 领券立减',
  '长按识别二维码加微信',
  '更多精彩内容请下载APP',
  '戳这里查看详情'
];
const TAG_LINES = [
  '#华为Mate80# #新品发布#',
  '#小米17# #价格争议# #影像评测#',
  '#比亚迪SU7# #智能驾驶#',
  '#行业观察# #消费者权益#',
  '#发布会# #卫星通信# #续航实测#'
];
const HTML = ['<p>正文开始</p>', '<div class="ad">广告位</div>', '&nbsp;&nbsp;', '<br/>', '<script>alert(1)</script>'];

function makeInput(platform, i) {
  const r = rnd(seed(platform + ':' + i));
  const brand = BRANDS[Math.floor(r() * BRANDS.length)];
  const model = MODELS[Math.floor(r() * MODELS.length)];
  const person = PEOPLE[Math.floor(r() * PEOPLE.length)];
  const topic = TOPICS[Math.floor(r() * TOPICS.length)];
  const city = CITIES[Math.floor(r() * CITIES.length)];
  const price = 1999 + Math.floor(r() * 60) * 100;
  const num = 5 + Math.floor(r() * 40);
  const tagLine = TAG_LINES[Math.floor(r() * TAG_LINES.length)];
  const junk = NOISE[Math.floor(r() * NOISE.length)] + ' ' + NOISE[Math.floor(r() * NOISE.length)];
  const html = HTML[Math.floor(r() * HTML.length)];

  const shortA = `${brand}今天在${city}发布 ${model}，起售价 ${price} 元，主打${topic}。${person}说，这是今年最重要的一款产品。${tagLine}`;
  const shortB = `${person}在发布会上回应了${topic}的争议：先把事实摆清楚，再谈判断。${brand} ${model} 的定价是 ${price} 元，参数以官方为准。`;
  const midA = `#${topic}# ${brand} ${model} 今天正式发布。发布会现场，${person}用大约二十分钟讲了三个重点：第一，${model} 的起售价是 ${price} 元；第二，新机重点升级${topic}；第三，首批用户将在下周拿到机器。\n\n有观众认为，这个价格比上一代高了不少。也有人觉得，如果${topic}真的做到了，贵一点可以接受。${brand}方面没有正面回应“涨价”的说法，只强调体验和配置。\n\n从现场演示看，${model} 在${city}的弱网环境里完成了一次连接测试。这个场景比参数表更有说服力，但还不能代表所有人的日常使用。`;
  const midB = `一场围绕${topic}的讨论，把${brand}和${person}推到了台前。\n\n事情的起点是一段发布会片段。${person}说，“最后小丑竟是我自己”。这句话被剪成十几秒的视频，在社交平台上来回传播。有人把它理解成自嘲，也有人认为是在内涵竞争对手。\n\n${brand}随后发了一份说明，确认 ${model} 的起售价为 ${price} 元，但没有解释那句话的上下文。说明很短，只强调“参数和体验以官方发布为准”。\n\n一位在${city}的经销商说，最近来问 ${model} 的人明显变多，真正下单的还在观望。另一位用户则说，他更关心${topic}在日常生活里有没有用，而不是发布会上讲得有多热闹。`;
  const longA = `#${brand}${model}# #${topic}#\n\n${brand}在${city}举行了一场发布会，主角是 ${model}。发布会持续了大约两个小时，前半段讲产品，后半段讲生态。${person}上台后先回顾了上一代产品的销量，然后才进入正题。\n\n第一个重点是价格。${model} 的起售价定在 ${price} 元，不同配置之间的差价大约在 ${num} 百元。官方给出的理由是${topic}的研发成本上升，但没有公布具体的成本结构。现场有人鼓掌，也有人低头算账。\n\n第二个重点是${topic}。${person}用了很长的时间解释这项功能怎么工作、在什么场景下有用、哪些情况下不要指望它。他提到一个细节：在${city}的一次测试里，团队在没有地面信号的地方完成了连接，但整个过程花了 ${num} 分钟。这个数字没有被写进参数表，只在演示视频里出现。\n\n第三个重点是交付。${brand}说首批用户会在下周拿到机器，线下门店会同步开体验区。至于产能，官方没有给出明确数字，只说“会比上一代更充足”。\n\n发布会结束后，社交平台上出现了两种声音。一种认为 ${price} 元的定价偏高，另一种认为${topic}值这个价。还有用户把${person}的旧发言翻出来，对比他今天说的话。\n\n${junk}\n\n${html}\n\n${tagLine}`;
  const longB = `${city}的一家门店里，${model} 被放在最显眼的位置。店员说，来看的人比上周多了不少，但真正下单的并不多。\n\n“很多人第一句就问，${topic}到底有没有用。”店员说，“第二句才问价格。”\n\n${brand}这次把 ${model} 的起售价定在 ${price} 元。相比上一代，价格变化不算小。官方解释是配置升级，尤其是${topic}相关的部分。但消费者更关心的是，日常使用能不能感受到差别。\n\n一位已经预约的用户说，他之前用的是旧款，最不满意的是续航。这次看到 ${model} 的电池参数，觉得“至少数字好看了”。但他还没有决定要不要换，因为“发布会讲的东西，要等真机才知道”。\n\n另一位用户则更直接：“${price} 元，我为什么不买别的？”这个问题，${person}在发布会上没有正面回答。他只说，${brand}会把${topic}做好，剩下的交给用户判断。\n\n从行业角度看，${model} 面临的竞争比上一代更激烈。同价位段的产品不少，消费者可选的品牌也更多。${brand}需要在${topic}上拿出真正的差异，而不是只靠发布会上的几句话。\n\n${junk}\n\n${tagLine}`;
  const listA = `关于 ${model}，先看五个事实：\n1. 起售价 ${price} 元。\n2. 主打${topic}。\n3. ${person}说这是今年最重要的产品。\n4. 首批交付在下周。\n5. 线下门店同步开体验区。\n\n${tagLine}`;
  const ad = `【推广】${brand} ${model} 限时优惠，到手价 ${price} 元，点击下方链接立即购买。\n\n${junk}\n\n${html}`;
  const quote = `“最后小丑竟是我自己。”${person}在发布会上说这句话时，现场笑了一下。\n\n但这句话很快被剪成短视频，配上${topic}的字幕，在社交平台传播。有人认为这是自嘲，有人认为是在说别人。${brand}没有解释，只在说明里写了一句：${model} 的起售价是 ${price} 元。\n\n${tagLine}`;
  const data = `据${city}方面披露，${brand} ${model} 首周订单达到 ${num} 千台，起售价 ${price} 元。数据没有说明退订比例，也没有给出统计口径。\n\n同一份材料里，${topic}被提到 ${num} 次，但只有两处给了具体数字。其余都是“显著提升”“大幅优化”这类说法。\n\n${junk}`;

  const pool = [shortA, shortB, midA, midB, longA, longB, listA, ad, quote, data];
  let text = pool[i % pool.length];
  // 叠加干扰：重复段落、乱码、多余标签、导航
  if (r() < 0.55) text += '\n\n' + text.split('\n\n').slice(0, 2).join('\n\n');
  if (r() < 0.3) text = junk + '\n\n' + text;
  if (r() < 0.25) text += '\n\n' + html;
  if (r() < 0.2) text += '\n\n' + TAG_LINES[Math.floor(r() * TAG_LINES.length)];
  if (r() < 0.1) text = text.replace(/。/g, '。\u0001');
  // 更脏的注入：标签插进句子中间、未闭合标签、零宽字符、半角标点、URL、脚本块
  if (r() < 0.35) text = text.replace(/。/, '。#' + topic + '#');
  if (r() < 0.25) text = text.replace(/。/, '。#' + brand + model.replace(/\s/g, ''));
  if (r() < 0.2) text = text.replace(/，/, ',');
  if (r() < 0.18) text = text.replace(/。/, '。\u200b\u200b');
  if (r() < 0.15) text = text.replace(/。/, '。https://example.com/ad/123 ');
  if (r() < 0.12) text = text.replace(/。/, '。<div class="ad">广告位招租</div>');
  if (r() < 0.1) text += '\n\n#' + topic;
  if (r() < 0.1) text = text.replace(/。/, '。<script>alert(1)</script>');
  return text;
}

function nchar(s) { return String(s || '').replace(/\s/g, '').length; }
function sentences(s) {
  return String(s || '').split(/[。！？!?]/).map(x => x.trim()).filter(x => x.length > 4);
}
function dupSent(s) {
  const arr = sentences(s), seen = {}, dup = [];
  for (const x of arr) {
    const k = x.replace(/[，,。！？；：\s]/g, '').slice(0, 40);
    if (!k) continue;
    if (seen[k]) dup.push(x); else seen[k] = 1;
  }
  return dup;
}

const NOISE_RE = /(点击查看|责任编辑|原标题|本文来自|扫码关注|下载APP|阅读原文|免责声明|热门评论|相关推荐|登录\s*注册|分享到|版权归|如有侵权|广告位|限时优惠|立即购买)/i;
const URL_RE = /https?:\/\/|www\./i;
const HTML_RE = /<\/?[a-z][^>]*>|&nbsp;|&[a-z]+;/i;
const BAD_PUNCT_RE = /[,;:!?](?=[\u4e00-\u9fa5])/;

function checkOne(out, platform, max, input, target) {
  const body = String(out.body || '');
  const title = String(out.title || '');
  const fails = [];
  if (!body.trim()) fails.push('empty');
  const tagLeak = /#/.test(title) || body.split('\n').some((line) => {
    const t = line.trim();
    if (/^#{2,6}\s/.test(t)) return false; // Markdown 小标题是正常结构
    return /#[^#\s]{1,20}#/.test(t) || /^#[^#\s]/.test(t) || /[。！？；]\s*#[^#\s]/.test(t);
  });
  if (tagLeak) fails.push('tag-leak');
  if (NOISE_RE.test(body) || NOISE_RE.test(title)) fails.push('noise-leak');
  if (URL_RE.test(body)) fails.push('url-leak');
  if (HTML_RE.test(body)) fails.push('html-leak');
  if (BAD_PUNCT_RE.test(body)) fails.push('half-punct');
  if (/\u0001|\u0002|\ufffd/.test(body)) fails.push('control-char');
  if (nchar(body) > max * 1.25 && platform !== 'wechat') fails.push('over-limit');
  if (dupSent(body).length) fails.push('dup-sentence');
  const src = out.srcLen || nchar(input);
  if (src < 90 && target >= src * 1.8 && nchar(body) < src * 1.1) fails.push('short-not-expanded');
  if (src > 700 && max <= 420 && nchar(body) > max * 1.2) fails.push('long-not-shortened');
  const kf = out.keyFacts || {};
  if (typeof kf.rate === 'number' && kf.rate < 0.35 && src > 120) fails.push('fact-drop');
  if (!/[。！？]$/.test(body.trim())) fails.push('no-end-punct');
  return { fails, body, title, words: nchar(body), src, target, tags: out.tags || [] };
}

const report = { generatedAt: new Date().toISOString(), perPlatform: PER, platforms: {}, totals: {} };
const allSamples = {};
for (const [platform, max] of PLATFORMS) {
  const counts = {};
  const samples = {};
  let runs = 0;
  const t0 = Date.now();
  for (let i = 0; i < PER; i++) {
    const input = makeInput(platform, i);
    const target = [120, 220, 300, 420, 600, 900][i % 6];
    let out;
    try { out = L.rewrite(input, { platform, words: target, strength: (i % 3) + 1 }); }
    catch (e) { counts['throw'] = (counts['throw'] || 0) + 1; continue; }
    const c = checkOne(out, platform, max, input, target);
    runs++;
    for (const f of c.fails) {
      counts[f] = (counts[f] || 0) + 1;
      if (!samples[f]) samples[f] = [];
      if (samples[f].length < 3) samples[f].push({ i, input: input.slice(0, 260), body: c.body.slice(0, 260), title: c.title });
    }
  }
  report.platforms[platform] = { max, runs, ms: Date.now() - t0, counts, samples };
  allSamples[platform] = samples;
  console.log(platform, runs, 'runs', Date.now() - t0, 'ms', counts);
}

const totalRuns = Object.values(report.platforms).reduce((a, p) => a + p.runs, 0);
const totalFails = Object.values(report.platforms).reduce((a, p) => a + Object.values(p.counts).reduce((x, y) => x + y, 0), 0);
report.totals = { runs: totalRuns, failureEvents: totalFails };
fs.writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'engine-training-report.json'), JSON.stringify(report, null, 2));

const lines = ['# 本机引擎压力训练报告', '', `- 时间：${report.generatedAt}`, `- 每个平台：${PER} 次`, `- 总运行：${totalRuns} 次`, `- 失败事件：${totalFails}`, '', '| 平台 | 次数 | 失败事件 | 主要问题 |', '|---|---|---|---|'];
for (const [p, v] of Object.entries(report.platforms)) {
  const main = Object.entries(v.counts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${k} ${n}`).join('；') || '无';
  lines.push(`| ${p} | ${v.runs} | ${Object.values(v.counts).reduce((a, b) => a + b, 0)} | ${main} |`);
}
lines.push('', '## 样例');
for (const [p, samples] of Object.entries(allSamples)) {
  const keys = Object.keys(samples);
  if (!keys.length) continue;
  lines.push(`### ${p}`);
  for (const k of keys.slice(0, 3)) {
    lines.push(`- ${k}：` + String(samples[k][0].body).replace(/\n/g, ' ').slice(0, 180));
  }
}
fs.writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'engine-training-report.md'), lines.join('\n'));
console.log('TOTAL', totalRuns, 'runs', totalFails, 'failure events');
