import { cleanValues, legacyIdentity, legacyKeys, normalizeDate, titleOf, type Entry, type ImportDraft, type Incoming, type Profile, type SupplementKind, type Values } from './profile.ts';

const paperHeading = /^(?:(?:\d+[.)、]|\[-?\d+\]|[-*•])\s*)?(?:论文(?:题目|标题|名称)|Paper Title|Publication Title)\s*[:：]\s*/i;
const paperDetail = /^(?:研究(?:内容|工作|贡献|简介)|论文(?:摘要|简介)|个人贡献|摘要|贡献|Abstract|Contribution)\s*[:：]\s*/i;
const paperMetadata: [string, RegExp][] = [
  ['venue', /^(?:期刊(?:名称)?|会议(?:名称)?|期刊或会议|发表刊物|发表期刊|发表会议|发表渠道|刊物|Venue|Journal|Conference)\s*[:：]\s*/i],
  ['status', /^(?:发表状态|投稿状态|状态|Status)\s*[:：]\s*/i],
  ['contributor', /^(?:作者身份|作者角色|作者排序|作者顺序|署名|作者|Author Role)\s*[:：]\s*/i],
  ['paperLink', /^(?:论文链接|论文地址|Paper URL)\s*[:：]\s*/i],
  ['impactFactor', /^(?:期刊影响因子|影响因子|Impact Factor)\s*[:：]\s*/i],
  ['publishedDate', /^(?:发表(?:时间|日期|年月)|出版(?:时间|日期|年月)|Publication Date|Published Date)\s*[:：]\s*/i],
  ['period', /^(?:研究(?:起止)?(?:时间|日期)|起止时间|Research Period)\s*[:：]\s*/i],
  ['doi', /^DOI\s*[:：]\s*/i],
];
const statusText = /under review|submitted|accepted|published|在审|审稿中|已投稿|已接收|已录用|已发表|已出版/i;
const contributorText = /(?:共同(?:第[一二三四五12345])?作者|第[一二三四五12345]作者|通讯作者|独立作者|co-first author|first author|corresponding author|co-author)/i;
const researchPeriod = /\b\d{4}[./-]\d{1,2}\s*(?:至|到|[-–—~～])\s*\d{4}[./-]\d{1,2}\b/;
const venueText = /(?:学报|期刊|会议|Research Track|Proceedings|Conference|Symposium|Journal|\bCCF-[ABC]\b|\b(?:SCI|EI)\b)/i;
const exactDoi = /^(?:https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i;
const citationLine = /^(?:\[\d+\]|\d{1,3}[.)、](?!\d)|[-*•●▪◦])\s*(.+)$/;

function joinWrapped(lines: string[]) {
  return lines.reduce((joined, line) => {
    if (!joined) return line;
    const needsSpace = /[A-Za-z0-9.,:;?!)]$/.test(joined) && /^[A-Za-z0-9(]/.test(line);
    return joined + (needsSpace ? ' ' : '') + line;
  }, '');
}

function item(kind: SupplementKind, values: Values, source: string): Incoming {
  return { id: crypto.randomUUID(), kind, values: cleanValues(values, kind), source };
}

function publication(block: string[]) {
  const [first, ...rest] = block;
  const values: Values = {};
  const description: string[] = [];
  const [heading, ...metadataParts] = first.replace(paperHeading, '').split(/\s*[|｜]\s*/);
  const title = [heading.replace(citationLine, '$1')].filter(Boolean);
  let readingTitle = true;
  let readingDescription = false;
  for (const line of [...(metadataParts.length ? [metadataParts.join(' | ')] : []), ...rest]) {
    if (paperDetail.test(line)) {
      readingTitle = false;
      readingDescription = true;
      description.push(line.replace(paperDetail, ''));
      continue;
    }
    const metadata = paperMetadata.find(([, prefix]) => prefix.test(line));
    if (metadata) {
      const [key, prefix] = metadata;
      const value = line.replace(prefix, '');
      values[key] = key === 'publishedDate' ? normalizeDate(value) : key === 'doi' ? value.match(exactDoi)?.[1] || value : value;
      readingTitle = false;
      continue;
    }
    const author = line.match(contributorText)?.[0];
    const status = line.match(statusText)?.[0];
    const period = line.match(researchPeriod)?.[0];
    const doi = line.match(exactDoi)?.[1];
    if (readingDescription || !(author || status || period || doi || (title.length && venueText.test(line) && /[|｜]/.test(line)))) {
      (readingTitle ? title : description).push(line);
      continue;
    }
    if (author) values.contributor ||= author;
    if (status) values.status ||= status;
    if (period) values.period ||= period;
    if (doi) values.doi ||= doi;
    const venue = line.split(/\s*[|｜]\s*/, 1)[0].replace(researchPeriod, '').replace(new RegExp('[(（]?\\s*(?:' + statusText.source + ')\\s*[)）]?', 'i'), '').trim();
    if (venue && !contributorText.test(venue) && !doi && (venueText.test(venue) || /[|｜]/.test(line) || status)) values.venue ||= venue;
    readingTitle = false;
  }
  values.title = joinWrapped(title);
  if (!values.title) return undefined;
  if (description.some(Boolean)) values.description = joinWrapped(description.filter(Boolean));
  return item('publication', values, block.join('\n'));
}

function publications(lines: string[]) {
  const entries: Incoming[] = [];
  const remainder: string[] = [];
  let block: string[] = [];
  function flush() {
    if (!block.length) return;
    const record = publication(block);
    if (record) entries.push(record);
    else remainder.push(...block);
    block = [];
  }
  for (const [index, line] of lines.entries()) {
    const numbered = line.match(citationLine)?.[1];
    const following = lines[index + 1] || '';
    const citation = (!block.length || !!numbered) && /[|｜]/.test(line) && venueText.test(line.split(/[|｜]/).slice(1).join('|'))
      || numbered && (paperMetadata.some(([, prefix]) => prefix.test(following)) || paperDetail.test(following))
      || (!block.length && !paperMetadata.some(([, prefix]) => prefix.test(line)) && !paperDetail.test(line) && paperMetadata[0][1].test(following));
    if (paperHeading.test(line) || citation) {
      flush();
      block.push(line);
    } else if (block.length) block.push(line);
    else remainder.push(line);
  }
  flush();
  return { entries, remainder };
}

const proficiencyText = '熟练使用|熟练掌握|精通|熟练|熟悉|掌握|理解|了解|具备|擅长|会使用';
const proficiencyPrefix = new RegExp('^(' + proficiencyText + ')\\s*');
const skillSeparator = new RegExp('[；;。]|[，,]\\s*(?=(?:' + proficiencyText + '))');
const skillList = /\s*(?:[、,，]|\s+\/\s+|\s+(?:和|与|及|and)\s+)\s*/i;
const skillName = /^[A-Za-z0-9.+#][A-Za-z0-9.+#_/-]*(?:[ \t]+[A-Za-z0-9.+#_/-]+)*/;
const useBoundary = /(?:等(?=核心|主流|常见|技术|AI|工具|框架|推理|模型)|(?:用于|进行)(?=\S))/;
const usageContinuation = /^(?:能够|能用于|可(?:以|用于)|用于|进行|结合|基于|围绕|并(?:能|可|用)|训练$|复现(?:及|与|和|$)|(?:及|与|和)改进|部署(?:与|及|$)|效果评估$)/;
const ownUsage = /^(?:进行|用于|搭建|开发|部署|实现|训练|微调|推理|复现|改进|优化|处理|分析|教学|的|模型|框架|等|基础|经验|流程|仿真|统计|绘图)/;

function skillClause(clause: string, category: string) {
  const prefix = clause.match(proficiencyPrefix);
  const proficiency = prefix?.[1] || '';
  const body = prefix ? clause.slice(prefix[0].length).trim() : clause;
  if (!body) return [];
  const fragments = body.split(skillList).filter(Boolean);
  const parts: { name: string; description?: string }[] = [];
  for (const [index, fragment] of fragments.entries()) {
    const last = parts.at(-1);
    if (last && usageContinuation.test(fragment)) {
      last.description = [last.description, fragment].filter(Boolean).join('、');
      continue;
    }
    const english = fragment.match(skillName)?.[0];
    const rest = english && fragment.slice(english.length).trimStart();
    const boundary = fragment.search(useBoundary);
    const part = english && rest && ownUsage.test(rest) ? { name: english, description: rest }
      : boundary > 0 ? { name: fragment.slice(0, boundary).trim(), description: fragment.slice(boundary) } : { name: fragment };
    if (part.description?.startsWith('等')) {
      const shared = [part.description, ...fragments.slice(index + 1)].join('、');
      for (const existing of parts) if (!existing.description) existing.description = shared;
      parts.push({ ...part, description: shared });
      break;
    }
    parts.push(part);
  }
  const source = category ? category + '：' + clause : clause;
  return parts.map(({ name, description }) => item('skill', { skillName: name, category, proficiency, ...(description ? { description } : {}) }, source));
}

function skills(lines: string[]) {
  const entries: Incoming[] = [];
  let category = '';
  let paragraphs: string[] = [];
  function flush() {
    for (const clause of joinWrapped(paragraphs).split(skillSeparator)) {
      const text = clause.replace(/^\s*(?:[-*•●▪◦]|\d+[.)、])\s*/, '').trim();
      if (text) entries.push(...skillClause(text, category));
    }
    paragraphs = [];
  }
  for (const line of lines) {
    const heading = line.match(/^([^:：；;。，,]+)[:：]\s*(.*)$/);
    if (heading && /^(?=.*[\p{L}])[\p{L}\p{N}\s+/#&·与及、-]+$/u.test(heading[1]) && !proficiencyPrefix.test(heading[1])) {
      flush();
      category = heading[1].trim();
      if (heading[2]) paragraphs.push(heading[2]);
    } else {
      if (/^(?:[-*•●▪◦]\s*|\d+[.)、]\s+)/.test(line) || (paragraphs.length && proficiencyPrefix.test(line))) flush();
      else if (paragraphs.length && /^(?:[\w+#.-]+(?: +[\w+#.-]+)*)$/.test(line) && paragraphs.every(value => /^(?:[\w+#.-]+(?: +[\w+#.-]+)*)$/.test(value))) flush();
      paragraphs.push(line);
    }
  }
  flush();
  return { entries, remainder: [] };
}

export function extractSupplement(kind: SupplementKind, lines: string[]) {
  return kind === 'publication' ? publications(lines) : skills(lines);
}

export function legacyDraft(profile: Profile, kind: SupplementKind): ImportDraft {
  const legacy = legacyKeys[kind];
  const lines = (profile.personal[legacy] || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const { entries } = extractSupplement(kind, lines);
  const reviewed = new Set(profile.reviewedLegacy?.[legacy]);
  return { personal: {}, legacy, entries: entries.filter(entry => !reviewed.has(legacyIdentity(entry))) };
}

export type SupplementSelection = { ids: string[]; allowGeneric: boolean; skipPublications?: boolean };

export function formatSupplement(entries: Entry[]) {
  const papers: string[] = [];
  const skillGroups = new Map<string, string[]>();
  for (const entry of entries) {
    const values = entry.values;
    if (entry.kind === 'publication') {
      const info = [values.venue, values.status, values.contributor, values.publishedDate && ('发表 ' + values.publishedDate),
        values.period && ('研究时间 ' + values.period), values.doi && ('DOI ' + values.doi),
        values.impactFactor && ('影响因子 ' + values.impactFactor), values.paperLink].filter(Boolean).join(' ｜ ');
      papers.push([titleOf(entry), info, values.description].filter(Boolean).join('\n'));
    } else if (entry.kind === 'skill') {
      const group = values.category || '';
      if (!skillGroups.has(group)) skillGroups.set(group, []);
      skillGroups.get(group)!.push(titleOf(entry) + (values.proficiency ? '（' + values.proficiency + '）' : '') + (values.description ? '：' + values.description : ''));
    }
  }
  const skills = [...skillGroups].map(([category, lines]) => (category ? '【' + category + '】\n' : '') + lines.join('\n')).join('\n\n');
  if (papers.length && skills) return ['论文成果\n' + papers.join('\n\n'), '专业技能\n' + skills].join('\n\n');
  return papers.join('\n\n') || skills;
}
