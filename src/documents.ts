type PdfPage = { body: string; footer: string; footerStart: number };

export function joinPdfPages(pages: PdfPage[]) {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { footer } of pages) {
    if (!/^(?:实习|求职|个人|中文)简历$/.test(footer)) continue;
    if (seen.has(footer)) repeated.add(footer);
    seen.add(footer);
  }
  return pages.map(({ body, footer, footerStart }) => {
    if (!repeated.has(footer)) return body;
    const end = body.indexOf('\n', footerStart);
    if (body.slice(footerStart, end < 0 ? undefined : end).replace(/\s/g, '') !== footer) return body;
    return body.slice(0, footerStart) + (end < 0 ? '' : body.slice(end + 1));
  }).join('\n');
}

export async function readDocument(file: File): Promise<string> {
  if (/\.txt$/i.test(file.name)) {
    const buffer = await file.arrayBuffer();
    const utf = new TextDecoder().decode(buffer);
    return utf.includes('\ufffd') ? new TextDecoder('gb18030').decode(buffer) : utf;
  }
  if (/\.docx$/i.test(file.name)) {
    const { default: mammoth } = await import('mammoth');
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return result.value;
  }
  if (!/\.pdf$/i.test(file.name)) throw new Error('请选择 PDF、DOCX 或 TXT 文件。');
  const { GlobalWorkerOptions, getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdf/worker.mjs');
  const document = getDocument({
    data: await file.arrayBuffer(),
    cMapUrl: chrome.runtime.getURL('pdf/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: chrome.runtime.getURL('pdf/standard_fonts/'),
    wasmUrl: chrome.runtime.getURL('pdf/wasm/'),
    iccUrl: chrome.runtime.getURL('pdf/iccs/'),
    useWasm: false,
    enableXfa: false,
  });
  try {
    const pdf = await document.promise;
    const pages: PdfPage[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const { items } = await page.getTextContent();
      let previousY: number | undefined;
      let previousEnd: number | undefined;
      let body = '';
      // Word can emit the footer before the page's actual content in the PDF stream.
      let lowest = Infinity;
      let bottomLine = '';
      let footerStart = 0;
      for (const item of items) {
        if (!('str' in item)) continue;
        const x = item.transform[4];
        const y = item.transform[5];
        if (previousY !== undefined && Math.abs(y - previousY) > Math.max(2, item.height * 0.4) && !body.endsWith('\n')) body += '\n';
        else if (previousEnd !== undefined && x - previousEnd > Math.max(2, item.height * 0.25) && !body.endsWith('\n')) body += '  ';
        if (item.str.trim() && y <= lowest) {
          if (y < lowest) footerStart = body.lastIndexOf('\n') + 1;
          bottomLine = (y === lowest ? bottomLine : '') + item.str.trim();
          lowest = y;
        }
        body += item.str;
        if (item.hasEOL) body += '\n';
        previousY = y;
        previousEnd = x + item.width;
      }
      pages.push({ body, footer: bottomLine, footerStart });
    }
    return joinPdfPages(pages);
  } finally {
    await document.destroy();
  }
}
