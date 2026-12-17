const province = /^(黑龙江|内蒙古|广西|新疆|宁夏|西藏|河北|山西|辽宁|吉林|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|海南|四川|贵州|云南|陕西|甘肃|青海)(?:省|壮族自治区|维吾尔自治区|回族自治区|自治区)?(.+)$/;
const normalize = (raw: string) => raw.normalize('NFKC').replace(/\s+/g,'').replace(/^中华人民共和国|^中国(?:大陆)?/,'')
  .replace(/^[,，/\\>·-]+/,'').replace(/[，,／\\>·|›→-]+/g,'/').replace(/\/+/g,'/').replace(/\/$/,'');
export const placeKey = (raw:string) => normalize(raw).replace(/(?:壮族|维吾尔|回族)?自治区$|[省市]$/,'');
export function placePath(raw:string) {
  const path=normalize(raw).split('/').filter(Boolean);
  if (path.length===1) {
    const match=path[0].match(province);
    if (match && !/^(?:省|市)$/.test(match[2]) && !match[2].endsWith('自治区')) path.splice(0,1,match[1],match[2]);
  }
  return path.map(placeKey).filter(Boolean);
}
export function samePlace(expected:string,shown:string) {
  if (/(?:省|自治区)$/.test(shown.trim()) && !/(?:省|自治区)$/.test(expected.trim())) return false;
  const a=placePath(expected), b=placePath(shown);
  if (!a.length || !b.length || a.at(-1)!==b.at(-1)) return false;
  return a.length===1 || b.length===1 || a.slice(0,-1).every(part=>b.slice(0,-1).includes(part));
}
export const locationKey=(key?:string)=>key==='hometown'||key==='targetCity'||key==='secondCity'||key==='schoolCity';
