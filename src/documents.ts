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
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const { items } = await page.getTextContent();
      let previousY: number | undefined;
      let previousEnd: number | undefined;
      let body = '';
      for (const item of items) {
        if (!('str' in item)) continue;
        const x = item.transform[4];
        const y = item.transform[5];
        if (previousY !== undefined && Math.abs(y - previousY) > Math.max(2, item.height * 0.4) && !body.endsWith('\n')) body += '\n';
        else if (previousEnd !== undefined && x - previousEnd > Math.max(2, item.height * 0.25) && !body.endsWith('\n')) body += '  ';
        body += item.str;
        if (item.hasEOL) body += '\n';
        previousY = y;
        previousEnd = x + item.width;
      }
      pages.push(body);
    }
    return pages.join('\n');
  } finally {
    await document.destroy();
  }
}
