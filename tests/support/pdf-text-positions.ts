/**
 * Positions of every text run in a PDF, from pdf.js. Used to compare the
 * layout of two PDFs (for example the browser engine against a baseline)
 * line by line.
 */
export type TextRun = { page: number; text: string; x: number; y: number; fontSize: number; width: number; font: string };

export async function getTextRuns(bytes: Uint8Array): Promise<TextRun[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, verbosity: 0 });
  const document = await task.promise;
  const runs: TextRun[] = [];
  for (let index = 1; index <= document.numPages; index += 1) {
    const page = await document.getPage(index);
    const { height } = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const [a, b, , , e, f] = item.transform;
      runs.push({
        page: index,
        text: item.str,
        x: Math.round(e * 100) / 100,
        // Distance of the baseline from the top of the page, in points.
        y: Math.round((height - f) * 100) / 100,
        fontSize: Math.round(Math.hypot(a, b) * 100) / 100,
        width: Math.round(item.width * 100) / 100,
        font: item.fontName,
      });
    }
  }
  await task.destroy();
  return runs;
}
