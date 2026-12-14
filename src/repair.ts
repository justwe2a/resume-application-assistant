import { localImport, sectionHeading, splitDescription } from './import.ts';
import { acceptImport, defaultDestination, isSupplement, supplementLabels, titleOf, type Profile, type ReviewChoice } from './profile.ts';

export function repairProjectSections(profile: Profile) {
  let next = structuredClone(profile);
  const repairs: { id: string; title: string; sections: string[] }[] = [];
  for (const project of profile.entries.filter(entry => entry.kind === 'project')) {
    const split = splitDescription(project.values.description || '', 'project');
    if (!split || !split.description.trim()) continue;
    const draft = localImport(split.tail);
    const sections: string[] = [];
    const choices: Record<string, ReviewChoice> = {};
    const parentTargets = new Map<string, string>();
    let preserveTail = false;
    function append(key: string, text?: string) {
      if (!text) return;
      const prior = next.personal[key];
      if (!prior?.includes(text)) next.personal[key] = [prior, text].filter(Boolean).join('\n\n');
    }
    for (const [key, label] of Object.entries(supplementLabels)) {
      if (key === 'resumeNotes') continue;
      const lines = split.tail.split(/\r?\n/);
      let segment: string[] | undefined;
      for (const line of lines) {
        const header = sectionHeading(line);
        if (header) {
          if (segment) append(key, segment.join('\n').trim());
          segment = header.section === key ? [header.rest].filter(Boolean) : undefined;
        } else segment?.push(line);
      }
      if (segment) append(key, segment.join('\n').trim());
      if (lines.some(line => sectionHeading(line)?.section === key)) sections.push(label);
    }
    for (const item of draft.entries) {
      if (isSupplement(item.kind)) continue;
      const parent = item.parentId ? parentTargets.get(item.parentId) : undefined;
      const destination = item.parentId && !parent ? '' : defaultDestination(item, next.entries, parent);
      const previous = next.entries.find(entry => entry.id === destination);
      if (!destination) {
        preserveTail = true;
        continue;
      }
      const incomingKeys = Object.keys(item.values);
      const accepted = previous ? incomingKeys.filter(key => !previous.values[key]) : incomingKeys;
      if (previous && incomingKeys.some(key => previous.values[key] && previous.values[key] !== item.values[key])) preserveTail = true;
      choices[item.id] = { destination, accepted };
      parentTargets.set(item.id, destination === 'new' ? item.id : destination);
    }
    for (const [key, label] of Object.entries(supplementLabels)) {
      if (draft.personal[key] && !sections.includes(label)) {
        append(key, draft.personal[key]);
        sections.push(label);
      }
    }
    if (draft.entries.some(item => item.kind === 'internship' && choices[item.id])) sections.unshift('实习经历');
    if (draft.entries.some(item => item.kind === 'education' && choices[item.id])) sections.unshift('教育经历');
    if (draft.entries.some(item => item.kind === 'project' && !item.parentId && choices[item.id])) sections.unshift('项目经历');
    if (preserveTail || !sections.length) {
      append('resumeNotes', split.tail);
      if (!sections.includes('其他简历资料')) sections.push('其他简历资料');
    }
    next = acceptImport(next, draft, [], choices);
    const saved = next.entries.find(entry => entry.id === project.id)!;
    saved.values.description = split.description;
    repairs.push({ id: project.id, title: titleOf(project), sections });
  }
  return { profile: next, repairs };
}
