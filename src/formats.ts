// Parse the precision supplied by the applicant. A missing day is handled by the explicit form preference.
export function yearMonthDay(raw: string) {
  const text = raw.normalize('NFKC').trim().replace(/\s*([年月日./-])\s*/g, '$1');
  const parts = text.match(/^(\d{4})(?:年(\d{1,2})月(?:(\d{1,2})日?)?|([./-])(\d{1,2})(?:\4(\d{1,2}))?|(\d{2})(\d{2})?|年)?$/);
  if (!parts) return;
  const year = Number(parts[1]);
  const month = parts[2] ?? parts[5] ?? parts[7];
  const day = parts[3] ?? parts[6] ?? parts[8];
  if (!year || (month && (+month < 1 || +month > 12))) return;
  if (month && day && (+day < 1 || +day > new Date(Date.UTC(year, +month, 0)).getUTCDate())) return;
  return { year, month: month ? +month : null, day: day ? +day : null };
}

export function dateMask(text: string) {
  const mask = text.normalize('NFKC').toUpperCase().match(/YYYY年M{1,2}月(?:D{1,2}日)?|YYYY([./-]?)M{1,2}(?:\1D{1,2})?|MM([./-])DD\2YYYY|DD([./-])MM\3YYYY|MM[./-]YYYY/);
  return mask?.[0];
}

type DateTarget = { type: string; mask?: string; widget?: string; maxLength: number };

// Localized dates are ambiguous without an explicit mask. Native controls always return ISO values.
export function displayDate(raw: string, field: DateTarget) {
  const mask = field.mask;
  if (!mask || field.type === 'month' || field.type === 'date' || mask.startsWith('YYYY')) return raw;
  const text = raw.normalize('NFKC').trim();
  const parts = text.match(/^(\d{1,2})[./-](?:(\d{1,2})[./-])?(\d{4})$/);
  if (!parts || mask.includes('D') !== !!parts[2]) return raw;
  const [, first, second, year] = parts;
  const [month, day] = mask.startsWith('D') ? [second, first] : [first, second];
  const date = [year, month, day].filter(Boolean).join('-');
  return yearMonthDay(date) ? date : raw;
}

export function formatDate(raw: string, field: DateTarget) {
  const parts = yearMonthDay(raw);
  if (!parts) return;
  const { year, month, day } = parts;
  const mask = field.type === 'month' ? 'YYYY-MM' : field.type === 'date' ? 'YYYY-MM-DD' : field.mask
    || (field.maxLength === 4 ? 'YYYY' : field.maxLength === 6 ? 'YYYYMM' : field.maxLength === 7 ? 'YYYY-MM'
      : field.maxLength === 8 && day ? 'YYYYMMDD' : day ? 'YYYY-MM-DD' : month ? 'YYYY-MM' : 'YYYY');
  if ((mask.includes('M') && !month) || (mask.includes('D') && !day)) return;
  if (!month && field.widget === 'aui-date' && !field.mask) return;
  return mask.replace(/YYYY|MM?|DD?/g, token => {
    const part = token === 'YYYY' ? year : token[0] === 'M' ? month : day;
    return String(part).padStart(token.length, '0');
  });
}

export function sameDate(expected: string, shown: string) {
  const a = yearMonthDay(expected);
  const b = yearMonthDay(shown);
  return !!a && !!b && a.year === b.year && a.month === b.month && a.day === b.day;
}

export function phonePrefix(value: string, phone = '') {
  const raw = value.normalize('NFKC').trim();
  const match = raw.match(/^(?:\+|00)?([1-9]\d{0,2})$/);
  if (match) return '+' + match[1];
  const international = raw.replace(/[\s()-]/g, '').replace(/^00/, '+');
  if (/^\+861[3-9]\d{9}$/.test(international)) return '+86';
  const local = phone.replace(/[\s()-]/g, '');
  if (local && international.endsWith(local)) {
    const prefix = international.slice(0, -local.length);
    if (/^\+[1-9]\d{0,2}$/.test(prefix)) return prefix;
  }
}

export function studyMode(value = '') {
  const mode = value.normalize('NFKC').toLowerCase().replace(/[\s-]/g, '');
  if (/^(全日制|fulltime)$/.test(mode)) return '全日制';
  if (/^(非全日制|parttime)$/.test(mode)) return '非全日制';
}
