/**
 * 章节树兜底：爬取/导入或生成的数据如果没有可用章节，
 * 就按题目内容自动划分章节并给每道题分配归属。
 */

const PLACEHOLDER = /^(未分类|未分组|未归章|待分类|其他|其它|无|unknown|uncategorized|n\/a)$/i;

export function isPlaceholderChapter(name) {
  const s = String(name ?? '').trim();
  return !s || PLACEHOLDER.test(s);
}

/** 是否已经存在真正的章节树（至少一道题有非占位章节名）。 */
export function hasChapterTree(questions, key = 'chapter') {
  return (Array.isArray(questions) ? questions : []).some((q) => !isPlaceholderChapter(q?.[key]));
}

/** 归一化章名：去编号、空格与标点，用于宽松匹配。 */
export function chapterKey(name) {
  return String(name ?? '')
    .replace(/^第[一二三四五六七八九十百零\d]+[章节部分]\s*[：:]?\s*/, '')
    .replace(/^\d+(\.\d+)*\s*/, '')
    .replace(/[\s（）()【】\[\]「」《》"'“”‘’，,。.、；;：:！!？?\-—_/]/g, '')
    .toLowerCase();
}

function splitBatches(list, size) {
  const batches = [];
  for (let i = 0; i < list.length; i += size) batches.push(list.slice(i, i + size));
  return batches;
}

const ASSIGN_SYSTEM = `你是题库章节整理器。用户会给出按顺序编号的题目，请按内容主题把它们划分成若干章节。

只输出 JSON：
{"chapters":[{"name":"2-12 字的章节主题","indexes":[1,2,3]}]}

硬性要求：
1. 每个题号必须且只能出现一次，不能漏题、不能重复；
2. 章节数控制在 2-8 个，按题目内容命名，不要用「第一章」「综合练习」「其他」这类空泛名称；
3. 主题相近的题目归到同一章，顺序尽量与题号顺序一致；
4. 不要输出解释或多余字段。`;

/** 用已有真实章名的字面重合度，给占位章节的题找归属。 */
function fillByExisting(questions, existing) {
  const keys = existing.map((name) => ({ name, key: chapterKey(name) })).filter((x) => x.key);
  for (const q of questions) {
    if (!isPlaceholderChapter(q.chapter)) continue;
    const stem = chapterKey(q.stem);
    let best = keys[0];
    let bestScore = -1;
    for (const item of keys) {
      let score = 0;
      for (let i = 0; i < item.key.length - 1; i++) {
        if (stem.includes(item.key.slice(i, i + 2))) score += 1;
      }
      if (score > bestScore) { best = item; bestScore = score; }
    }
    q.chapter = best ? best.name : existing[0];
  }
}

/** 没有模型时的确定性划分：优先按标签，其次按顺序分块。 */
function assignDeterministic(questions, maxChapters) {
  const tagCount = questions.filter((q) => (q.tags || []).some((t) => !isPlaceholderChapter(t))).length;
  if (tagCount >= questions.length * 0.6) {
    const groups = new Map();
    for (const q of questions) {
      const tag = (q.tags || []).find((t) => !isPlaceholderChapter(t)) || '综合练习';
      const name = String(tag).trim().slice(0, 12);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(q);
    }
    let names = [...groups.keys()];
    if (names.length > maxChapters) {
      /* 超出的标签合并进「综合练习」，避免章节过碎 */
      const keep = new Set(names.slice(0, maxChapters - 1));
      for (const q of questions) {
        const tag = (q.tags || []).find((t) => !isPlaceholderChapter(t));
        const name = tag ? String(tag).trim().slice(0, 12) : '综合练习';
        q.chapter = keep.has(name) ? name : '综合练习';
      }
      return;
    }
    for (const q of questions) {
      const tag = (q.tags || []).find((t) => !isPlaceholderChapter(t)) || '综合练习';
      q.chapter = String(tag).trim().slice(0, 12);
    }
    return;
  }
  const groups = Math.max(1, Math.min(maxChapters, Math.ceil(questions.length / 25)));
  const per = Math.ceil(questions.length / groups) || 1;
  questions.forEach((q, i) => {
    q.chapter = `综合练习 ${Math.min(groups, Math.floor(i / per) + 1)}`;
  });
}

async function assignByLLM(questions, { llm, reporter, maxChapters }) {
  const assigned = new Array(questions.length).fill('');
  const batches = splitBatches(questions.map((q, i) => ({ q, i })), 40);
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    const lines = batch.map(({ q }, i) => `${i + 1}. ${String(q.stem || '').slice(0, 60)}`).join('\n');
    try {
      reporter?.stage('import', 58, `根据内容补章节树 ${b + 1}/${batches.length}`);
      const raw = await llm.chatJSON({
        system: ASSIGN_SYSTEM,
        user: `请把下面 ${batch.length} 道题按内容划分成 2-8 个章节，题号从 1 开始：\n${lines}`,
        maxTokens: 3000,
        temperature: 0.1
      });
      const chapters = Array.isArray(raw?.chapters) ? raw.chapters : [];
      const used = new Set();
      for (const ch of chapters) {
        const name = String(ch?.name || '').trim().slice(0, 40);
        if (!name || isPlaceholderChapter(name)) continue;
        for (const n of Array.isArray(ch.indexes) ? ch.indexes : []) {
          const idx = Number(n) - 1;
          if (idx < 0 || idx >= batch.length || used.has(idx)) continue;
          used.add(idx);
          assigned[batch[idx].i] = name;
        }
      }
      /* 漏掉的题按上一题归属补齐，保证不丢题 */
      for (let i = 0; i < batch.length; i++) {
        if (used.has(i)) continue;
        const prev = i > 0 ? assigned[batch[i - 1].i] : '';
        assigned[batch[i].i] = prev || `综合练习 ${b + 1}`;
      }
    } catch {
      for (const { i } of batch) {
        if (!assigned[i]) assigned[i] = `综合练习 ${b + 1}`;
      }
    }
  }
  questions.forEach((q, i) => { q.chapter = assigned[i]; });
}

/**
 * 保证题目具备章节树：有真实章节就只补占位题，没有就按内容自动生成。
 * 直接修改传入的题目对象，返回 { generated, chapters }。
 */
export async function ensureQuestionChapters(questions, { llm = null, reporter = null, maxChapters = 8 } = {}) {
  const list = Array.isArray(questions) ? questions.filter(Boolean) : [];
  if (!list.length) return { generated: false, chapters: [] };

  const existing = [...new Set(list.map((q) => String(q.chapter ?? '').trim()).filter((n) => !isPlaceholderChapter(n)))];
  if (existing.length) {
    fillByExisting(list, existing);
    return { generated: false, chapters: [...new Set(list.map((q) => q.chapter))] };
  }

  if (llm && typeof llm.chatJSON === 'function') {
    try {
      await assignByLLM(list, { llm, reporter, maxChapters });
    } catch {
      assignDeterministic(list, maxChapters);
    }
  } else {
    assignDeterministic(list, maxChapters);
    reporter?.stage('import', 58, `题目缺少章节树，按内容自动划分 ${new Set(list.map((q) => q.chapter)).size} 章`);
  }
  return { generated: true, chapters: [...new Set(list.map((q) => q.chapter))] };
}
