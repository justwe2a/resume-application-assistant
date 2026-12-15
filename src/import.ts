import { asObject, cleanValues, defaultDestination, fields, isSupplement, normalizeDate, supplementLabels, type Entry, type ExperienceKind, type ImportDraft, type Incoming, type Kind, type Values } from './profile.ts';
import { extractSupplement } from './supplements.ts';

type Section = ExperienceKind | 'contact' | 'research' | 'skills' | 'resumeNotes';
const headings: [Section, RegExp][] = [
  ['contact', /^(?:个人信息|基本信息|联系方式|contact|personalinformation)$/i],
  ['education', /^(?:教育(?:背景|经历)?|学历背景|education)$/i],
  ['internship', /^(?:实习(?:经历|经验|简历|背景|实践)?|工作(?:经历|经验)|实习[与及/、]工作经历|工作[与及/、]实习经历|internships?|internshipexperience|(?:work|professional)?experience)$/i],
  ['project', /^(?:个人项目(?:经历)?|项目(?:经历|经验)?|projects?|projectexperience)$/i],
  ['research', /^(?:科研(?:成果|经历|经验|项目)|学术(?:成果|发表|论文|经历)|发表(?:的)?论文|代表性论文|期刊论文|论文(?:发表|成果)?|论文与专利|publications?|researchexperience|research)$/i],
  ['skills', /^(?:(?:专业|技术|个人|核心|职业)?技能(?:特长)?|技术能力|技能[与及]证书|skills|technicalskills)$/i],
  ['resumeNotes', /^(?:自我评价|个人(?:优势|总结)|荣誉(?:奖项|奖励)?|获奖(?:情况|经历)?|奖项(?:荣誉)?|证书(?:资格)?|资格证书|校园(?:经历|活动)|社会实践|社团经历|兴趣爱好|其他(?:信息|经历)?|volunteering|awards|summary|certifications)$/i],
];
const datePattern = String.raw`\d{4}(?:\s*[.\-/年]\s*\d{1,2}(?:\s*[.\-/月]\s*\d{1,2}\s*日?)?\s*月?)?`;
const dateRange = new RegExp(`(${datePattern})\\s*(?:至(?=\\s*\\d)|到|[—–~～−]|-(?=\\s*(?:\\d{4}|今|至今|present|now)))\\s*(${datePattern}|至今|今|present|now)`, 'i');
const datedTitle = new RegExp(`^(.+?)\\s+(?:[（(]\\s*)?(${datePattern})(?:\\s*(?:至|到|[—–~～−-])\\s*(${datePattern}|至今|今|present|now))?\\s*[)）]?\\s*$`, 'i');

export function sectionHeading(line: string) {
  const [prefix, rest] = /^([^:：]+)[:：](.*)$/.exec(line.trim())?.slice(1) ?? [line.trim(), ''];
  const title = prefix.normalize('NFKC').replace(/^(?:[#•●▪◦*\s]+|(?:\d{1,2}|[一二三四五六七八九十]+)[.、)]\s*)+/, '')
    .replace(/^[\[【(]|[\]】)]$/g, '').trim();
  const section = headings.find(([, expression]) => expression.test(title.replace(/\s+/g, '')))?.[0];
  return section && { section, title, rest: rest.trim() };
}

export function splitDescription(text: string, kind: Kind) {
  const lines = text.split(/\r?\n/);
  const boundary = lines.findIndex(line => {
    const heading = sectionHeading(line);
    return heading && !heading.rest && heading.section !== kind && heading.section !== 'contact';
  });
  return boundary < 0 ? undefined : { description: lines.slice(0, boundary).join('\n').trimEnd(), tail: lines.slice(boundary).join('\n') };
}

const keys: Record<ExperienceKind, Record<string, string>> = {
  education: { 学校: 'school', 院校: 'school', 毕业院校: 'school', 就读院校: 'school', 专业: 'major', 院系: 'department', 就读院系: 'department', 学院: 'department', 学历: 'level', 学位: 'degree', 入学时间: 'startDate', 毕业时间: 'endDate', 预计毕业时间: 'endDate', GPA: 'gpa', 绩点: 'gpa', 学制: 'duration', 研究方向: 'researchDirection', 导师姓名: 'advisor', 成绩排名: 'rank', 学习成绩排名: 'rank' },
  internship: { 公司: 'company', 公司名称: 'company', 实习单位: 'company', 岗位: 'role', 职位: 'role', 实习岗位: 'role', 部门: 'department', 开始时间: 'startDate', 结束时间: 'endDate', 实习职责: 'description', 工作内容: 'description', 实习内容: 'description' },
  project: { 项目名称: 'name', 项目名: 'name', 项目角色: 'role', 角色: 'role', 版本: 'version', 开始时间: 'startDate', 结束时间: 'endDate', 技术栈: 'stack', 项目链接: 'link', 项目描述: 'description', 项目成果: 'description', 成果: 'description' },
};

function linesOf(text: string) {
  return text.split(/\r?\n/).map(line => line.replace(/^\s*[•●▪◦]\s*/, '').trim()).filter(Boolean);
}

function readPersonal(text: string): Values {
  const lines = linesOf(text);
  const name = text.match(/(?:^|\n)\s*(?:姓名|name)\s*[:：]\s*([^\n|｜,，;；]+)/i)?.[1].trim();
  const first = lines[0];
  const possibleName = first && !/^(?:个人简历|求职简历|中文简历|简历助手)$/.test(first) && /^[\p{Script=Han}·]{2,4}$/u.test(first)
    && !sectionHeading(first) ? first : undefined;
  const contact = text;
  const candidates = {
    name: name || possibleName,
    phone: contact.match(/(?<!\d)(?:(?:\+86|0086)[\s-]*)?1[3-9]\d(?:[\s-]?\d{4}){2}(?!\d)/)?.[0],
    email: contact.match(/[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/i)?.[0],
    englishName: contact.match(/(?:英文姓名|English Name)\s*[:：]\s*([^\n|｜]+)/i)?.[1],
    birthDate: contact.match(/(?:出生日期|出生年月)\s*[:：]\s*([^\n|｜,，]+)/)?.[1],
    city: contact.match(/(?:现居城市|现居地|所在城市)\s*[:：]\s*([^\n|｜,，]+)/)?.[1],
    github: contact.match(/https?:\/\/github\.com\/[A-Za-z\d-]+(?=\s|[|｜,，]|$)/i)?.[0],
  };
  if (candidates.birthDate) candidates.birthDate = normalizeDate(candidates.birthDate);
  return cleanValues(candidates, 'personal');
}

function recordHeader(line: string, kind: ExperienceKind) {
  const explicit = line.match(/^([^:：]+)\s*[:：]/)?.[1]?.trim();
  if (explicit && [ 'school', 'company', 'name' ].includes(keys[kind][explicit])) return true;
  if (kind === 'education' && /^[^，。；;:：]{2,40}(?:大学|学院|研究院)(?:\s|[|｜,，]|$)/.test(line)) return true;
  const withoutDates = line.replace(dateRange, '').trim();
  if (kind === 'internship' && companyRole.test(withoutDates) && dateRange.test(line)) return true;
  return dateRange.test(line) && /^[^。]{2,100}$/.test(withoutDates) && /[\p{L}]/u.test(withoutDates) && !explicit;
}

const companyRole = /^(.+(?:公司|集团|科技|实验室|研究院|研究所|中心))\s*[:：]\s*([^：:，。；]+)$/;
const projectLabel = /^(?:实习项目|项目名称|项目名)\s*[:：]\s*(.+)$/;
const projectIntro = /^项目(?:背景|介绍|概述|简介|描述|目标)\s*[:：]/;
const projectLink = /https?:\/\/[^\s|｜，,）)]+/i;

// A title can sit directly above the project introduction, or above a source/contest line.
function projectHeading(lines: string[], index: number) {
  const line = lines[index];
  if (projectLabel.test(line)) return true;
  const next = lines[index + 1] || '';
  const dated = line.match(datedTitle);
  if (!projectIntro.test(next)) {
    if (!dated || !/[|｜]|^(?:GitHub|项目链接)\s*[:：]/i.test(next) || !projectIntro.test(lines[index + 2] || '')) return false;
  }
  // The contest/organization + repository line is metadata, not a second title.
  if (!dated && /[|｜]|^GitHub\s*[:：]/i.test(line) && index && datedTitle.test(lines[index - 1])) return false;
  const title = (dated?.[1] || line).split(/[|｜]/)[0].trim();
  const prefix = title.split(/[:：]/)[0].trim();
  return !!title && !keys.internship[prefix] && !keys.project[prefix] && !companyRole.test(title)
    && !/[，。；;！？]|https?:\/\/|^(?:GitHub|项目背景|项目介绍|项目简介)\s*[:：]/i.test(title);
}

function internshipHeadline(first?: string, metadata?: string) {
  if (!first || !metadata) return undefined;
  const headline = first.match(datedTitle);
  const parts = metadata.split(/\s*[|｜]\s*/);
  const explicitCompany = metadata.match(/^(?:公司(?:名称)?|实习单位|单位(?:名称)?|机构)\s*[:：]\s*([^|｜]+)/)?.[1]?.trim();
  const entity = parts[0].trim();
  const organization = explicitCompany || (parts.length > 1 && /(?:实验室|研究院|研究所|研究中心|公司|集团|科技|企业|有限公司)$/.test(entity) ? entity : '');
  if (!headline || !organization || keys.internship[first.split(/[:：]/)[0].trim()]) return undefined;
  const [, name, from, to] = headline;
  const dates = { startDate: normalizeDate(from), ...(to ? { endDate: normalizeDate(to) } : {}) };
  const link = metadata.match(projectLink)?.[0];
  return { organization, dates, name, link };
}

function internshipProject(block: string[]) {
  const [first, metadata, ...description] = block;
  const parsed = internshipHeadline(first, metadata);
  if (!parsed) return undefined;
  const { organization, dates, name, link } = parsed;
  const source = block.join('\n');
  const parent = incoming('internship', { company: organization, ...dates }, source);
  const child = incoming('project', { name, ...dates, ...(link ? { link } : {}), description: [metadata, ...description].join('\n') }, source, parent.id);
  return [parent, child];
}

function parseBlock(lines: string[], kind: ExperienceKind, targeted = false): Values {
  const values: Values = {};
  const notes: string[] = [];
  const titleKey = kind === 'education' ? 'school' : kind === 'internship' ? 'company' : 'name';
  lines.forEach((line, index) => {
    const pair = line.match(/^([^:：]+)\s*[:：]\s*(.+)$/);
    const key = pair && keys[kind][pair[1].trim().toUpperCase()];
    if (key && pair) {
      const value = pair[2].trim();
      if (key === 'description') notes.push(value);
      else values[key] = key.endsWith('Date') ? normalizeDate(value) : value;
      return;
    }
    if (index === 0 && !targeted) {
      const dated = kind === 'project' && line.match(datedTitle);
      const range = line.match(dateRange);
      if (range) {
        values.startDate = normalizeDate(range[1]);
        values.endDate = normalizeDate(range[2]);
      } else if (dated) {
        values.startDate = normalizeDate(dated[2]);
      }
      const header = dated ? dated[1] : line.replace(dateRange, '').trim();
      const employer = kind === 'internship' && header.match(companyRole);
      if (employer) {
        values.company = employer[1].trim();
        values.role = employer[2].trim();
        return;
      }
      const bits = header.split(/\s*[|｜\t]\s*| {2,}/).map(part => part.trim()).filter(Boolean);
      if (bits[0]) values[titleKey] = bits[0];
      if (kind === 'education' && bits.length > 1) {
        for (const bit of bits.slice(1)) {
          if (/^(?:本科|专科|大专|硕士研究生|博士研究生|研究生)$/.test(bit)) values.level = bit;
          else if (/^(?:[\p{Script=Han}]{1,4})?(?:学士|硕士|博士)$/u.test(bit)) values.degree = bit;
          else if (!values.major) values.major = bit;
        }
      }
      if (kind === 'internship' && bits[1]) values.role = bits[1];
      if (kind === 'project') {
        const link = header.match(projectLink)?.[0];
        if (link) values.link = link;
        if (bits[1] && !projectLink.test(bits[1])) values.role = bits[1];
      }
      return;
    }
    if (kind === 'project' && index === 1 && !targeted && !values.link && /[|｜]|^GitHub\s*[:：]/i.test(line)) {
      const link = line.match(projectLink)?.[0];
      if (link) values.link = link;
    }
    if (kind !== 'education') {
      const version = kind === 'project' && line.match(/^(v\d+(?:\.\d+)*)\b\s*[：:，,、-]?\s*(.*)$/i);
      if (version) {
        values.version = version[1];
        if (version[2]) notes.push(version[2]);
      } else notes.push(line);
    }
  });
  if (notes.length) values.description = notes.join('\n');
  return cleanValues(values, kind);
}

function incoming(kind: Kind, values: Values, source: string, parentId?: string): Incoming {
  return { id: crypto.randomUUID(), kind, values, source, ...(parentId ? { parentId } : {}) };
}

function resumeSections(text: string) {
  const blocks: { section: Section; title: string; lines: string[] }[] = [{ section: 'contact', title: '', lines: [] }];
  for (const line of text.split(/\r?\n/).map(value => value.trim()).filter(Boolean)) {
    const heading = sectionHeading(line);
    if (heading) blocks.push({ section: heading.section, title: heading.title, lines: heading.rest ? [heading.rest] : [] });
    else if (blocks.at(-1)?.section === 'resumeNotes' && /^(?:荣誉|获奖|奖项)$/.test(blocks.at(-1)!.title)
      && blocks.at(-2)?.section === 'education' && recordHeader(line, 'education') && dateRange.test(line)) {
      blocks.push({ section: 'education', title: '', lines: [line] });
    } else {
      const block = blocks.at(-1)!;
      block.lines.push(block.section === 'skills' || block.section === 'research' ? line : line.replace(/^[•●▪◦]\s*/, ''));
    }
  }
  return blocks;
}

export function localImport(text: string, target?: Entry): ImportDraft {
  if (target) {
    const input = splitDescription(text, target.kind)?.description ?? text;
    const values = isSupplement(target.kind) ? {} : parseBlock(linesOf(input), target.kind, true);
    return { personal: {}, entries: [{ ...incoming(target.kind, values, text), targetId: target.id }] };
  }
  const entries: Incoming[] = [];
  const personal: Values = {};
  const contact: string[] = [];
  for (const { section, title, lines } of resumeSections(text)) {
    if (!lines.length) continue;
    if (section === 'contact') {
      contact.push(...lines);
      continue;
    }
    if (section === 'research' || section === 'skills' || section === 'resumeNotes') {
      const supplement = section === 'resumeNotes' ? { entries: [], remainder: [title, ...lines] } : extractSupplement(section === 'research' ? 'publication' : 'skill', lines);
      entries.push(...supplement.entries);
      if (supplement.remainder.length) personal[section] = [personal[section], supplement.remainder.join('\n')].filter(Boolean).join('\n\n');
      continue;
    }
    const records: string[][] = [[]];
    for (const [index, line] of lines.entries()) {
      const project = section !== 'education' && projectHeading(lines, index);
      const startsRecord = section === 'internship'
        ? internshipHeadline(line, lines[index + 1]) || (!project && recordHeader(line, section))
        : project || recordHeader(line, section);
      if (records.at(-1)!.length && startsRecord) records.push([]);
      records.at(-1)!.push(line);
    }
    for (const block of records) {
      const publishedProject = section === 'internship' && internshipProject(block);
      if (publishedProject) {
        entries.push(...publishedProject);
        continue;
      }
      const groups: string[][] = [[]];
      for (const [index, line] of block.entries()) {
        if (section === 'internship' && index && projectHeading(block, index)) {
          const label = line.match(projectLabel);
          groups.push([label ? '项目名称：' + label[1] : line]);
        } else groups.at(-1)!.push(line);
      }
      const values = parseBlock(groups[0], section);
      if (Object.keys(values).length) {
        const parent = incoming(section, values, groups[0].join('\n'));
        entries.push(parent);
        for (const child of groups.slice(1)) entries.push(incoming('project', parseBlock(child, 'project'), child.join('\n'), parent.id));
      }
    }
  }
  return { personal: { ...readPersonal(contact.join('\n')), ...personal }, entries };
}

function cleanModelEntry(value: unknown, kind: Kind) {
  const values = cleanValues(value, kind);
  const split = values.description && splitDescription(values.description, kind);
  if (split) {
    if (split.description) values.description = split.description;
    else delete values.description;
  }
  return values;
}

const normalized = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

// Use only projects with an explicit name or an introduction in the source.
// Bare paragraphs guessed by the local parser do not override the model.
function reconcileProjects(local: Incoming[], entries: Incoming[], candidates: Incoming[], exclude: (name: string) => boolean) {
  const projects = local.filter(item => item.kind === 'project' && item.values.name
    && item.source.split('\n').some(line => projectLabel.test(line) || projectIntro.test(line)));
  const remaining = new Set(candidates);
  for (const project of projects) {
    const owner = project.parentId ? local.find(item => item.id === project.parentId) : undefined;
    let parent: Incoming | undefined;
    if (owner) {
      if (!owner.values.company) continue;
      const matches = entries.filter(item => item.kind === 'internship' && normalized(item.values.company || '') === normalized(owner.values.company));
      const matchId = defaultDestination(owner, matches);
      parent = matches.find(item => item.id === matchId);
      if (!parent) {
        // Do not turn a lab/contest credit into a new employer.
        const explicit = /^(?:公司(?:名称)?|实习单位)\s*[:：]/.test(owner.source) || owner.values.role;
        if (matches.length || !explicit) continue;
        parent = owner;
        entries.push(parent);
      }
    }
    const name = normalized(project.values.name);
    const aliases = new Set([name, name.split(':')[0], name.match(/\(([^()]+)\)$/)?.[1]]);
    const unique = projects.filter(p => normalized(p.values.name) === name).length === 1;
    const matches = [...remaining].filter(candidate => {
      const title = normalized(candidate.values.name || '');
      const sameLink = project.values.link && project.values.link === candidate.values.link;
      if (!sameLink && (!title || !aliases.has(title))) return false;
      return candidate.parentId === parent?.id || unique;
    });
    const values = { ...project.values };
    for (const item of matches) {
      remaining.delete(item);
      for (const [key, value] of Object.entries(item.values)) if (!values[key]) values[key] = value;
      const description = item.values.description;
      if (description && normalized(description) === normalized(values.description.replace(projectIntro, ''))) {
        values.description = description;
      }
    }
    if (parent?.values.description && normalized(parent.values.description).includes(name)) {
      if (owner?.values.description) parent.values.description = owner.values.description;
      else delete parent.values.description;
    }
    entries.push(incoming('project', values, project.source, parent?.id));
  }
  for (const item of remaining) {
    const name = normalized(item.values.name || '');
    if (!item.parentId && name && exclude(name)) continue;
    entries.push(item);
  }
}

export function modelImport(data: unknown, source: string, target?: Entry): ImportDraft {
  const raw = asObject(data);
  if (target) return {
    personal: {},
    entries: [{ ...incoming(target.kind, cleanModelEntry(raw.values, target.kind), source), targetId: target.id }],
  };
  const local = localImport(source);
  const blocks = resumeSections(source);
  const sourceText = (sections: Section[]) => normalized(blocks.filter(block => sections.includes(block.section)).flatMap(block => [block.title, ...block.lines]).join('\n'));
  const nonProjectText = sourceText(['research', 'skills', 'resumeNotes', 'internship']);
  const projectText = sourceText(['project']);
  const entries: Incoming[] = [];
  const candidates: Incoming[] = [];
  for (const [section, kind] of [['education', 'education'], ['internships', 'internship'], ['projects', 'project']] as const) {
    for (const item of Array.isArray(raw[section]) ? raw[section] as unknown[] : []) {
      const object = asObject(item);
      const values = cleanModelEntry(object, kind);
      if (!Object.keys(values).length) continue;
      const parent = incoming(kind, values, evidenceFor(object.source, source));
      if (kind === 'project') candidates.push(parent);
      else entries.push(parent);
      if (kind !== 'internship' || !Array.isArray(object.projects)) continue;
      for (const project of object.projects as unknown[]) {
        const child = asObject(project);
        const projectValues = cleanModelEntry(child, 'project');
        if (Object.keys(projectValues).length) candidates.push(incoming('project', projectValues, evidenceFor(child.source, source), parent.id));
      }
    }
  }
  reconcileProjects(local.entries, entries, candidates, name => nonProjectText.includes(name) && !projectText.includes(name));
  const personal = cleanValues(raw.personal, 'personal');
  for (const key of Object.keys(supplementLabels)) {
    delete personal[key];
    if (local.personal[key]) personal[key] = local.personal[key];
  }
  const structured = local.entries.filter(entry => isSupplement(entry.kind));
  // DeepSeek can recover citations in the research section that lack explicit title markers.
  for (const item of Array.isArray(raw.publications) ? raw.publications : []) {
    const object = asObject(item);
    const evidence = evidenceFor(object.source, source);
    const values = cleanValues(object, 'publication');
    const research = sourceText(['research']);
    if (!evidence || !values.title || !research.includes(normalized(evidence)) || !normalized(evidence).includes(normalized(values.title))) continue;
    for (const key of Object.keys(values)) if (!normalized(evidence).includes(normalized(values[key]))) delete values[key];
    if (values.publishedDate) values.publishedDate = normalizeDate(values.publishedDate);
    const record = incoming('publication', values, evidence);
    if (defaultDestination(record, structured) === 'new') structured.push(record);
  }
  entries.push(...structured);
  return { personal, entries };
}

function evidenceFor(value: unknown, text: string) {
  const evidence = typeof value === 'string' ? value.trim() : '';
  return evidence && text.includes(evidence) ? evidence : '';
}

export function redactForModel(text: string) {
  return text.replace(/(?<!\d)\d{17}[\dXx](?!\d)/g, '[证件号已移除]')
    .replace(/(?<!\d)\d{15}(?!\d)/g, '[证件号已移除]');
}

export function reviewKeys(kind: Kind | 'personal', current: Values, proposed: Values) {
  return fields[kind].filter(field => proposed[field.key] && proposed[field.key] !== current[field.key]);
}
