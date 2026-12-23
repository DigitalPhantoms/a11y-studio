"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PDFPageProxy,
} from "pdfjs-dist";
import type {
  EventBus,
  PDFFindController,
  PDFLinkService,
  PDFViewer,
} from "pdfjs-dist/web/pdf_viewer.mjs";
import { generatePdf } from "../lib/pdf-engine/client";
import { resolveLayout } from "../lib/pdf-layout";
import { richTextPlainText } from "../lib/rich-text";
import { getTocEntries } from "../lib/template-output";
import type { Template, TemplateBlock } from "../types/template";

type DocumentPreviewProps = Pick<
  Template,
  | "title"
  | "titleAlignment"
  | "language"
  | "pageOrientation"
  | "header"
  | "headerEnabled"
  | "headerAlignment"
  | "logo"
  | "logoEnabled"
  | "logoLocation"
  | "logoAlignment"
  | "footer"
  | "footerEnabled"
  | "footerAlignment"
  | "pageNumbersEnabled"
  | "pageNumberAlignment"
  | "layout"
  | "themeStyle"
  | "themeColor"
  | "blocks"
>;

type DocumentPreviewComponentProps = DocumentPreviewProps & {
  /** The block being edited: the preview shows its page and highlights it. */
  activeBlockId?: string;
  /** Makes the blocks on the page selectable. */
  onEditBlock?: (blockId: string) => void;
};

type BlockPageRange = {
  start: number;
  end: number;
};

type BlockTextItem = {
  str: string;
  transform: number[];
  width: number;
  height: number;
};

type PageTextContent = {
  text: string;
  items: { item: BlockTextItem; start: number; end: number }[];
  pdfPage: PDFPageProxy;
};

type BlockBoundingBox = {
  pageNumber: number;
  left: number;
  top: number;
  width: number;
  height: number;
};

type ActivePdfViewer = {
  pdfUrl: string;
  slot: number;
  container: HTMLDivElement;
  viewerElement: HTMLDivElement;
  loadingTask: PDFDocumentLoadingTask;
  pdfDocument: PDFDocumentProxy;
  viewer: PDFViewer;
  eventBus: EventBus;
  linkService: PDFLinkService;
  findController: PDFFindController;
  removeListeners: () => void;
};

const PREVIEW_DEBOUNCE_MS = 700;

function getBlockSearchText(block: TemplateBlock) {
  if (block.type === "heading" || block.type === "paragraph") {
    return richTextPlainText(block.textContent ?? "");
  }
  if (block.type === "toc") return block.tocData?.title ?? "";
  if (block.type === "list") {
    return block.listData?.items.map(richTextPlainText).join(" ") ?? "";
  }
  if (block.type === "columns") {
    return (
      block.columns
        ?.map((column) => richTextPlainText(column.content))
        .join(" ") ?? ""
    );
  }
  if (block.type === "table") {
    return [
      block.tableData?.caption ?? "",
      ...(block.tableData?.headerGroups?.flat().map((group) => group.text) ?? []),
      ...(block.tableData?.headers ?? []),
      ...(block.tableData?.rows.flat() ?? []),
    ]
      .map(richTextPlainText)
      .join(" ");
  }
  if (block.type === "image") {
    return richTextPlainText(block.imageData?.caption ?? "");
  }
  if (block.type === "callout") {
    return [
      block.calloutData?.title ?? "",
      richTextPlainText(block.calloutData?.content ?? ""),
    ].join(" ");
  }
  if (block.type === "form-field" && block.fieldData) {
    const field = block.fieldData;
    return [
      field.label,
      field.required ? "(required)" : "",
      field.helperText,
    ].join(" ");
  }
  return "";
}

function getBlockChunks(block: TemplateBlock): string[] {
  let raw: string[];
  if (block.type === "list") {
    raw = (block.listData?.items ?? []).map(richTextPlainText);
  } else if (block.type === "callout") {
    raw = [
      block.calloutData?.title ?? "",
      richTextPlainText(block.calloutData?.content ?? ""),
    ];
  } else {
    raw = [getBlockSearchText(block)];
  }
  return raw.map(normalizePdfText).filter(Boolean);
}

function normalizePdfText(value: string) {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

type PdfRect = { left: number; right: number; top: number; bottom: number };

async function getPageImages(
  pdfjsLib: typeof import("pdfjs-dist"),
  page: PDFPageProxy,
): Promise<{ height: number; rects: PdfRect[] }> {
  const { OPS, Util } = pdfjsLib;
  const viewport = page.getViewport({ scale: 1 });
  const opList = await page.getOperatorList();
  const imageOps = new Set<number>([
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject,
  ]);

  let ctm: number[] = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  const rects: PdfRect[] = [];

  for (let i = 0; i < opList.fnArray.length; i += 1) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];
    if (fn === OPS.save) {
      stack.push(ctm);
    } else if (fn === OPS.restore) {
      ctm = stack.pop() ?? ctm;
    } else if (fn === OPS.transform) {
      ctm = Util.transform(ctm, args);
    } else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      if (Array.isArray(args?.[0])) ctm = Util.transform(ctm, args[0]);
    } else if (fn === OPS.paintFormXObjectEnd) {
      ctm = stack.pop() ?? ctm;
    } else if (imageOps.has(fn)) {
      const m = Util.transform(viewport.transform, ctm);
      const xs = [m[4], m[0] + m[4], m[2] + m[4], m[0] + m[2] + m[4]];
      const ys = [m[5], m[1] + m[5], m[3] + m[5], m[1] + m[3] + m[5]];
      rects.push({
        left: Math.min(...xs),
        right: Math.max(...xs),
        top: Math.min(...ys),
        bottom: Math.max(...ys),
      });
    }
  }
  return { height: viewport.height, rects };
}

function teardownViewer(i: ActivePdfViewer) {
  i.removeListeners();
  i.viewer.setDocument(null as never);
  i.linkService.setDocument(null);
  i.viewer.cleanup();
  i.viewerElement.replaceChildren();
  void i.loadingTask.destroy();
}

export default function DocumentPreview({
  activeBlockId,
  onEditBlock,
  ...props
}: DocumentPreviewComponentProps) {
  const templateJson = JSON.stringify({ id: "document-preview", ...props });
  const containerRefs = useRef<(HTMLDivElement | null)[]>([]);
  const viewerElementRefs = useRef<(HTMLDivElement | null)[]>([]);
  const activeViewerInstanceRef = useRef<ActivePdfViewer | null>(null);
  const activeRenderRef = useRef<{ pdfUrl: string; slot: number } | null>(null);
  const objectUrlsRef = useRef(new Set<string>());
  // The blocks each generated PDF was built from, so its viewer maps the
  // blocks that are actually in it, not newer edits still being typed.
  const pdfBlocksRef = useRef(new Map<string, TemplateBlock[]>());
  const viewerRef = useRef<PDFViewer | null>(null);
  const eventBusRef = useRef<EventBus | null>(null);
  const findControllerRef = useRef<PDFFindController | null>(null);
  const blockPagesRef = useRef(new Map<string, BlockPageRange>());
  const blockBoundingBoxesRef = useRef(new Map<string, BlockBoundingBox>());
  const activeBlockIdRef = useRef(activeBlockId);
  activeBlockIdRef.current = activeBlockId;
  const [activeRender, setActiveRender] = useState<{
    pdfUrl: string;
    slot: number;
  } | null>(null);
  const [generatedPreview, setGeneratedPreview] = useState<{
    templateJson: string;
    pdfUrl?: string;
    error?: string;
  } | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [zoomPercent, setZoomPercent] = useState(100);
  const [searchQuery, setSearchQuery] = useState("");

  const [showHighlight, setShowHighlight] = useState(true);
  const showHighlightRef = useRef(showHighlight);
  showHighlightRef.current = showHighlight;

  const onEditBlockRef = useRef(onEditBlock);
  onEditBlockRef.current = onEditBlock;

  // Page margins come from the template, so the clickable block boxes and the
  // header/footer image filter follow them. A ref keeps the callbacks stable.
  const layoutRef = useRef(resolveLayout(props.layout));
  layoutRef.current = resolveLayout(props.layout);

  const renderActiveBlockOverlay = useCallback((candidate: ActivePdfViewer) => {
    candidate.viewerElement
      .querySelectorAll(".pdfjs-block-bounds-overlay")
      .forEach((overlay) => overlay.remove());

    for (const [blockId, bounds] of blockBoundingBoxesRef.current.entries()) {
      const pageElement = candidate.viewerElement.querySelector<HTMLElement>(
        `.page[data-page-number="${bounds.pageNumber}"]`,
      );
      if (!pageElement) continue;

      const pageView = candidate.viewer.getPageView(bounds.pageNumber - 1);
      if (!pageView?.viewport) continue;

      const overlay = document.createElement("div");
      overlay.className = "pdfjs-block-bounds-overlay";
      overlay.setAttribute("aria-hidden", "true");
      overlay.style.pointerEvents = "none";
      overlay.style.zIndex = "10";

      const box = document.createElement("div");
      box.className = "pdfjs-block-bounds-box";

      const scale = pageView.viewport.scale;

      const mmToPt = 72 / 25.4;
      const marginLeftPt = layoutRef.current.marginLeftMm * mmToPt;
      const marginRightPt = layoutRef.current.marginRightMm * mmToPt;
      const buffer = 8;
      const pageWidth = pageElement.clientWidth;
      const boxLeft = marginLeftPt * scale - buffer;
      const boxWidth = pageWidth - (marginLeftPt + marginRightPt) * scale + buffer * 2;

      box.style.left = `${Math.max(0, boxLeft)}px`;
      box.style.top = `${bounds.top * scale - 4}px`;
      box.style.width = `${Math.max(100, boxWidth)}px`;
      box.style.height = `${Math.max(20, bounds.height * scale + 8)}px`;
      if (onEditBlockRef.current) {
        box.classList.add("is-editable");
        box.title = "Click to edit this block";
      }
      if (showHighlightRef.current && blockId === activeBlockIdRef.current) {
        box.classList.add("is-selected");
      }

      box.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        onEditBlockRef.current?.(blockId);
      });

      overlay.append(box);
      pageElement.append(overlay);
    }
  }, []);

  const mapBlocksToPages = useCallback(
    async (
      pdfDocument: PDFDocumentProxy,
      blocks: TemplateBlock[],
      candidate: ActivePdfViewer,
      pdfjsLib: typeof import("pdfjs-dist"),
    ) => {
      try {
        const util = pdfjsLib.Util;
        const pageContents: PageTextContent[] = await Promise.all(
          Array.from({ length: pdfDocument.numPages }, async (_, index) => {
            const pdfPage = await pdfDocument.getPage(index + 1);
            const content = await pdfPage.getTextContent();
            let text = "";
            const items: PageTextContent["items"] = [];
            for (const item of content.items) {
              if (!("str" in item) || typeof item.str !== "string") continue;
              const normalizedItem = normalizePdfText(item.str);
              if (!normalizedItem) continue;
              const start = text.length;
              text += normalizedItem;
              items.push({
                item,
                start,
                end: text.length,
              });
            }
            return { text, items, pdfPage };
          }),
        );
        if (activeViewerInstanceRef.current !== candidate) return;
        const pageTexts = pageContents.map((page) => page.text);

        const imagePages = blocks.some((b) => b.type === "image")
          ? await Promise.all(
              pageContents.map((page) => getPageImages(pdfjsLib, page.pdfPage)),
            )
          : [];
        if (activeViewerInstanceRef.current !== candidate) return;

        const blockTexts = new Map<
          string,
          {
            chunks: string[];
            prefix: string;
            startPageIndex: number;
            startOffset: number;
          }
        >();
        let previousPage = 0;
        let previousTextOffset = 0;
        for (const block of blocks) {
          const chunks = getBlockChunks(block);
          if (!chunks.length) continue;
          const prefix = chunks[0].slice(0, 60);
          let startPageIndex = -1;
          let startOffset = -1;
          for (let p = previousPage; p < pageTexts.length; p += 1) {
            const offset = pageTexts[p].indexOf(
              prefix,
              p === previousPage ? previousTextOffset : 0,
            );
            if (offset >= 0) {
              startPageIndex = p;
              startOffset = offset;
              break;
            }
          }
          if (startPageIndex < 0) {
            for (let p = 0; p < pageTexts.length; p += 1) {
              const offset = pageTexts[p].indexOf(prefix);
              if (offset >= 0) {
                startPageIndex = p;
                startOffset = offset;
                break;
              }
            }
          }
          if (startPageIndex >= 0) {
            blockTexts.set(block.id, {
              chunks,
              prefix,
              startPageIndex,
              startOffset,
            });
            if (block.type === "toc") {
              const lastEntry = getTocEntries(blocks, block.tocData?.maxLevel)
                .map((e) => normalizePdfText(e.text))
                .filter(Boolean)
                .pop();
              const tail = lastEntry
                ? pageTexts[startPageIndex].indexOf(
                    lastEntry,
                    startOffset + prefix.length,
                  )
                : -1;
              previousPage = startPageIndex;
              previousTextOffset =
                tail >= 0
                  ? tail + lastEntry!.length
                  : startOffset + prefix.length;
              continue;
            }
            previousPage = startPageIndex;
            previousTextOffset = startOffset + prefix.length;
          }
        }

        const blockPages = new Map<string, BlockPageRange>();
        for (let index = 0; index < blocks.length; index += 1) {
          const block = blocks[index];
          const mappedBlock = blockTexts.get(block.id);
          if (!mappedBlock) continue;
          const nextBlock = blocks
            .slice(index + 1)
            .map((b) => blockTexts.get(b.id))
            .find((m) => m !== undefined);
          const lastSearchablePage = nextBlock
            ? nextBlock.startPageIndex
            : pageTexts.length - 1;
          let lastPageIndex = mappedBlock.startPageIndex;
          const lastChunk = mappedBlock.chunks[mappedBlock.chunks.length - 1];

          for (const sampleLength of [120, 100, 80, 60, 40]) {
            const suffix = lastChunk.slice(-sampleLength);
            for (
              let p = lastSearchablePage;
              p >= mappedBlock.startPageIndex;
              p -= 1
            ) {
              if (pageTexts[p]?.includes(suffix)) {
                lastPageIndex = p;
                break;
              }
            }
            if (lastPageIndex !== mappedBlock.startPageIndex) break;
          }
          blockPages.set(block.id, {
            start: mappedBlock.startPageIndex + 1,
            end: lastPageIndex + 1,
          });
        }

        for (let index = blocks.length - 1; index >= 0; index -= 1) {
          const block = blocks[index];
          if (
            (block.type !== "page-break" && block.type !== "divider") ||
            blockPages.has(block.id)
          )
            continue;
          const followingBlock = blocks
            .slice(index + 1)
            .find((b) => blockPages.has(b.id));
          const followingPages = followingBlock
            ? blockPages.get(followingBlock.id)
            : undefined;
          if (followingPages) {
            blockPages.set(block.id, {
              start: followingPages.start,
              end: followingPages.start,
            });
          }
        }

        blockPagesRef.current = blockPages;
        const blockBoundingBoxes = new Map<string, BlockBoundingBox>();

        for (let index = 0; index < blocks.length; index += 1) {
          const block = blocks[index];
          const mappedBlock = blockTexts.get(block.id);
          if (!mappedBlock) continue;

          const pageContent = pageContents[mappedBlock.startPageIndex];
          const viewport = pageContent.pdfPage.getViewport({ scale: 1 });

          let endOffset =
            mappedBlock.startOffset + mappedBlock.chunks[0].length;
          let cursor = mappedBlock.startOffset;
          for (const chunk of mappedBlock.chunks) {
            const found = pageContent.text.indexOf(chunk.slice(0, 40), cursor);
            if (found < 0) continue;
            cursor = found + Math.min(chunk.length, 40);
            endOffset = Math.max(endOffset, found + chunk.length);
          }
          endOffset = Math.min(endOffset, pageContent.text.length);

          const nextOnPage = blocks
            .slice(index + 1)
            .map((b) => blockTexts.get(b.id))
            .find((m) => m?.startPageIndex === mappedBlock.startPageIndex);
          if (nextOnPage) {
            const nextOffset = pageContent.text.indexOf(
              nextOnPage.prefix,
              mappedBlock.startOffset + mappedBlock.prefix.length,
            );
            if (nextOffset >= 0) {
              endOffset =
                block.type === "list" || block.type === "callout"
                  ? nextOffset
                  : Math.min(endOffset, nextOffset);
            }
          }

          let top = Number.POSITIVE_INFINITY;
          let bottom = Number.NEGATIVE_INFINITY;
          for (const { item, start, end } of pageContent.items) {
            if (end <= mappedBlock.startOffset || start >= endOffset) continue;
            const transform = util.transform(
              viewport.transform,
              item.transform,
            );
            const baseline = transform[5];
            top = Math.min(top, baseline - Math.abs(item.height));
            bottom = Math.max(bottom, baseline);
          }

          if (Number.isFinite(top) && Number.isFinite(bottom) && bottom > top) {
            const paddingY = block.type === "callout" ? 18 : 6;
            blockBoundingBoxes.set(block.id, {
              pageNumber: mappedBlock.startPageIndex + 1,
              left: 0,
              width: 0,
              top: Math.max(0, top - paddingY),
              height: Math.max(24, bottom - top + paddingY * 2),
            });
          }
        }

        const claimed = new Set<PdfRect>();
        // Images inside the top or bottom margin band are header/footer logos, not blocks.
        const edgeBand =
          1.35 *
          Math.max(layoutRef.current.marginTopMm, layoutRef.current.marginBottomMm) *
          (72 / 25.4);
        for (let index = 0; index < blocks.length; index += 1) {
          const block = blocks[index];
          if (block.type !== "image") continue;

          const own = blockBoundingBoxes.get(block.id);
          const prev = blocks
            .slice(0, index)
            .reverse()
            .map((b) => blockBoundingBoxes.get(b.id))
            .find(Boolean);
          const next =
            own ??
            blocks
              .slice(index + 1)
              .map((b) => blockBoundingBoxes.get(b.id))
              .find(Boolean);

          const firstPage = prev?.pageNumber ?? 1;
          const lastPage = next?.pageNumber ?? pageContents.length;

          let found: { rect: PdfRect; pageNumber: number } | undefined;
          for (
            let pageNumber = firstPage;
            pageNumber <= lastPage;
            pageNumber += 1
          ) {
            const pageImages = imagePages[pageNumber - 1];
            if (!pageImages) continue;
            const candidate_ = pageImages.rects
              .filter((r) => !claimed.has(r))
              .filter(
                (r) =>
                  r.bottom > edgeBand && r.top < pageImages.height - edgeBand,
              )
              .filter(
                (r) =>
                  !(
                    prev &&
                    pageNumber === prev.pageNumber &&
                    r.top < prev.top + prev.height - 10
                  ),
              )
              .filter(
                (r) =>
                  !(
                    next &&
                    pageNumber === next.pageNumber &&
                    r.bottom > next.top + 10
                  ),
              )
              .sort((a, b) => a.top - b.top)[0];
            if (candidate_) {
              found = { rect: candidate_, pageNumber };
              break;
            }
          }
          if (!found) continue;

          let top = found.rect.top;
          let bottom = found.rect.bottom;
          if (own && own.pageNumber === found.pageNumber) {
            top = Math.min(top, own.top);
            bottom = Math.max(bottom, own.top + own.height);
          }
          claimed.add(found.rect);
          blockBoundingBoxes.set(block.id, {
            pageNumber: found.pageNumber,
            left: 0,
            width: 0,
            top: Math.max(0, top - 6),
            height: bottom - top + 12,
          });
        }

        for (let index = 0; index < blocks.length; index += 1) {
          const block = blocks[index];
          // A divider has no text to anchor a box to and nothing to quick-edit,
          // so it never gets a clickable overlay (like a page break).
          if (
            blockBoundingBoxes.has(block.id) ||
            block.type === "page-break" ||
            block.type === "divider"
          )
            continue;
          const prev = blocks
            .slice(0, index)
            .reverse()
            .map((b) => blockBoundingBoxes.get(b.id))
            .find(Boolean);
          const next = blocks
            .slice(index + 1)
            .map((b) => blockBoundingBoxes.get(b.id))
            .find(Boolean);
          if (!prev) continue;
          const top = prev.top + prev.height + 4;
          const room =
            next && next.pageNumber === prev.pageNumber
              ? next.top - top - 4
              : 120;
          if (room < 20) continue;
          blockBoundingBoxes.set(block.id, {
            pageNumber: prev.pageNumber,
            left: 0,
            width: 0,
            top,
            height: Math.min(room, block.type === "image" ? 150 : 120),
          });
        }
        for (const block of blocks) {
          const box = blockBoundingBoxes.get(block.id);
          if (!box) continue;
          const existing = blockPages.get(block.id);
          if (!existing) {
            blockPages.set(block.id, {
              start: box.pageNumber,
              end: box.pageNumber,
            });
          } else if (block.type === "image") {
            blockPages.set(block.id, {
              start: Math.min(existing.start, box.pageNumber),
              end: Math.max(existing.end, box.pageNumber),
            });
          }
        }
        if (activeViewerInstanceRef.current !== candidate) return;
        blockBoundingBoxesRef.current = blockBoundingBoxes;

        const activeRange = activeBlockIdRef.current
          ? blockPages.get(activeBlockIdRef.current)
          : undefined;
        if (activeRange) {
          candidate.viewer.currentPageNumber = activeRange.start;
        }
        renderActiveBlockOverlay(candidate);
      } catch (error) {
        console.error("Could not map document blocks to PDF pages.", error);
      }
    },
    [renderActiveBlockOverlay],
  );

  useEffect(() => {
    const controller = new AbortController();

    const timeoutId = window.setTimeout(async () => {
      try {
        // Generated in this browser by the PDF engine's worker.
        const template = JSON.parse(templateJson) as Template;
        const { blob: pdf } = await generatePdf(template, {
          preview: true,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const objectUrl = URL.createObjectURL(pdf);
        objectUrlsRef.current.add(objectUrl);
        pdfBlocksRef.current.set(objectUrl, template.blocks);
        setGeneratedPreview({ templateJson, pdfUrl: objectUrl });
      } catch (requestError) {
        if (controller.signal.aborted) return;
        setGeneratedPreview({
          templateJson,
          error:
            requestError instanceof Error
              ? requestError.message
              : "The document preview could not be generated.",
        });
      }
    }, PREVIEW_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [templateJson]);

  const previewIsCurrent = generatedPreview?.templateJson === templateJson;
  const generatedUrl = previewIsCurrent ? generatedPreview.pdfUrl : undefined;
  const pdfUrl =
    generatedUrl && objectUrlsRef.current.has(generatedUrl)
      ? generatedUrl
      : undefined;
  const apiError = previewIsCurrent ? generatedPreview.error : undefined;

  useEffect(() => {
    if (!pdfUrl) return;
    const requestPdfUrl = pdfUrl;
    const currentRender = activeRenderRef.current;
    const slot = currentRender ? 1 - currentRender.slot : 0;
    const containerElement = containerRefs.current[slot];
    const viewerElementNode = viewerElementRefs.current[slot];
    if (!containerElement || !viewerElementNode) return;
    const container: HTMLDivElement = containerElement;
    const viewerElement: HTMLDivElement = viewerElementNode;

    let disposed = false;
    let loadingTask: PDFDocumentLoadingTask | undefined;
    let candidateViewer: ActivePdfViewer | undefined;
    let fitResizeObserver: ResizeObserver | undefined;
    let pageRenderTimeout: number | undefined;
    let removePendingRenderListener: (() => void) | undefined;
    let committed = false;
    let candidateDisposed = false;

    function revokePdfUrl(url: string) {
      pdfBlocksRef.current.delete(url);
      if (!objectUrlsRef.current.delete(url)) return;
      URL.revokeObjectURL(url);
    }

    function disposeViewer(instance: ActivePdfViewer) {
      teardownViewer(instance);
    }

    function disposeCandidate() {
      if (candidateDisposed) return;
      candidateDisposed = true;
      if (candidateViewer) disposeViewer(candidateViewer);
      else if (loadingTask) void loadingTask.destroy();
      viewerElement.replaceChildren();
    }

    async function initializeViewer() {
      try {
        const pdfjs = await import("pdfjs-dist");
        if (disposed) return;
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();
        // isEvalSupported: false keeps pdf.js off new Function(), which the CSP
        // blocks; see next.config.ts.
        const task = pdfjs.getDocument({
          url: requestPdfUrl,
          isEvalSupported: false,
        });
        loadingTask = task;
        const pdfDocument = await task.promise;
        if (disposed) return;

        const viewerApi = await import("pdfjs-dist/web/pdf_viewer.mjs");
        if (disposed) return;
        const eventBus = new viewerApi.EventBus();
        const linkService = new viewerApi.PDFLinkService({ eventBus });
        const findController = new viewerApi.PDFFindController({
          eventBus,
          linkService,
        });
        const activeViewer = new viewerApi.PDFViewer({
          container,
          viewer: viewerElement,
          eventBus,
          linkService,
          findController,
        });
        let fitPending = true;
        const fitPageToContainer = () => {
          if (!viewerElement.querySelector<HTMLElement>(".page")?.offsetParent)
            return;
          activeViewer.currentScaleValue = "page-fit";
          fitPending = false;
        };
        let renderListenerActive = true;
        const handlePageChange = (event: { pageNumber: number }) => {
          if (activeViewerInstanceRef.current !== candidateViewer) return;
          setCurrentPage(event.pageNumber);
          setPageInput(String(event.pageNumber));
        };
        const handleScaleChange = (event: { scale: number }) => {
          if (activeViewerInstanceRef.current !== candidateViewer) return;
          setZoomPercent(Math.round(event.scale * 100));
          if (candidateViewer) renderActiveBlockOverlay(candidateViewer);
        };
        const handlePageRendered = () => {
          if (
            activeViewerInstanceRef.current !== candidateViewer ||
            !candidateViewer
          )
            return;
          renderActiveBlockOverlay(candidateViewer);
        };
        const handlePagesInit = () => {
          fitPageToContainer();
        };
        let resolvePageRender!: () => void;
        let rejectPageRender!: (error: Error) => void;
        const firstPageRendered = new Promise<void>((resolve, reject) => {
          resolvePageRender = resolve;
          rejectPageRender = reject;
        });
        const handleFirstPageRendered = (event: {
          pageNumber: number;
          error?: Error;
        }) => {
          if (event.pageNumber !== 1 || !renderListenerActive) return;
          renderListenerActive = false;
          eventBus.off("pagerendered", handleFirstPageRendered);
          removePendingRenderListener = undefined;
          if (pageRenderTimeout !== undefined)
            window.clearTimeout(pageRenderTimeout);
          if (event.error) rejectPageRender(event.error);
          else resolvePageRender();
        };
        const removeListeners = () => {
          eventBus.off("pagechanging", handlePageChange);
          eventBus.off("scalechanging", handleScaleChange);
          eventBus.off("pagesinit", handlePagesInit);
          eventBus.off("pagerendered", handlePageRendered);
          if (renderListenerActive) {
            eventBus.off("pagerendered", handleFirstPageRendered);
            renderListenerActive = false;
          }
          if (pageRenderTimeout !== undefined)
            window.clearTimeout(pageRenderTimeout);
          fitResizeObserver?.disconnect();
        };
        candidateViewer = {
          pdfUrl: requestPdfUrl,
          slot,
          container,
          viewerElement,
          loadingTask: task,
          pdfDocument,
          viewer: activeViewer,
          eventBus,
          linkService,
          findController,
          removeListeners,
        };
        fitResizeObserver = new ResizeObserver(() => {
          if (fitPending || activeViewer.currentScaleValue === "page-fit") {
            fitPageToContainer();
          }
        });
        fitResizeObserver.observe(container);
        eventBus.on("pagechanging", handlePageChange);
        eventBus.on("scalechanging", handleScaleChange);
        eventBus.on("pagesinit", handlePagesInit);
        eventBus.on("pagerendered", handlePageRendered);
        eventBus.on("pagerendered", handleFirstPageRendered);
        removePendingRenderListener = () => {
          if (!renderListenerActive) return;
          renderListenerActive = false;
          eventBus.off("pagerendered", handleFirstPageRendered);
          if (pageRenderTimeout !== undefined)
            window.clearTimeout(pageRenderTimeout);
          rejectPageRender(new Error("PDF preview render was canceled."));
        };
        pageRenderTimeout = window.setTimeout(() => {
          rejectPageRender(new Error("PDF.js could not render this preview."));
        }, 30000);

        linkService.setViewer(activeViewer);
        linkService.setDocument(pdfDocument);
        findController.setDocument(pdfDocument);
        activeViewer.setDocument(pdfDocument);
        await firstPageRendered;
        if (disposed) return;

        const previousViewer = activeViewerInstanceRef.current;
        if (!candidateViewer)
          throw new Error("PDF.js could not render this preview.");
        activeViewerInstanceRef.current = candidateViewer;
        activeRenderRef.current = { pdfUrl: requestPdfUrl, slot };
        viewerRef.current = activeViewer;
        eventBusRef.current = eventBus;
        findControllerRef.current = findController;
        setPageCount(pdfDocument.numPages);
        setCurrentPage(1);
        setPageInput("1");
        setZoomPercent(Math.round(activeViewer.currentScale * 100));
        blockPagesRef.current = new Map();
        blockBoundingBoxesRef.current = new Map();
        setActiveRender({ pdfUrl: requestPdfUrl, slot });
        committed = true;
        void mapBlocksToPages(
          pdfDocument,
          pdfBlocksRef.current.get(requestPdfUrl) ?? [],
          candidateViewer,
          pdfjs,
        );
        if (previousViewer) {
          window.requestAnimationFrame(() => {
            if (activeViewerInstanceRef.current !== previousViewer) {
              disposeViewer(previousViewer);
              revokePdfUrl(previousViewer.pdfUrl);
            }
          });
        }
      } catch (viewerError) {
        if (!disposed) {
          setGeneratedPreview((current) =>
            current?.pdfUrl === requestPdfUrl
              ? {
                  templateJson: current.templateJson,
                  error:
                    viewerError instanceof Error
                      ? viewerError.message
                      : "PDF.js could not render this preview.",
                }
              : current,
          );
        }
        removePendingRenderListener?.();
        disposeCandidate();
        if (!committed) revokePdfUrl(requestPdfUrl);
      }
    }

    void initializeViewer();

    return () => {
      disposed = true;
      if (activeRenderRef.current?.pdfUrl === requestPdfUrl) return;
      fitResizeObserver?.disconnect();
      removePendingRenderListener?.();
      disposeCandidate();
    };
    // Only a new PDF reloads the viewer. Typing changes the template on every
    // keystroke; reloading the current PDF for each one made inputs lag.
  }, [pdfUrl, mapBlocksToPages, renderActiveBlockOverlay]);

  useEffect(() => {
    const activeViewer = activeViewerInstanceRef.current;
    if (!activeViewer) return;
    const pageRange = activeBlockId
      ? blockPagesRef.current.get(activeBlockId)
      : undefined;
    if (pageRange) {
      const page = pageRange.start;
      if (activeViewer.viewer.currentPageNumber !== page) {
        activeViewer.viewer.currentPageNumber = page;
      }
    }
    renderActiveBlockOverlay(activeViewer);
  }, [activeBlockId, activeRender, renderActiveBlockOverlay]);

  useEffect(() => {
    if (activeViewerInstanceRef.current) renderActiveBlockOverlay(activeViewerInstanceRef.current);
  }, [showHighlight, renderActiveBlockOverlay]);

  useEffect(
  () => () => {
    const activeViewer = activeViewerInstanceRef.current;
    if (activeViewer) teardownViewer(activeViewer);
    activeViewerInstanceRef.current = null;
    activeRenderRef.current = null;
    viewerRef.current = null;
    eventBusRef.current = null;
    findControllerRef.current = null;
    for (const url of objectUrlsRef.current) URL.revokeObjectURL(url);
    objectUrlsRef.current.clear();
    pdfBlocksRef.current.clear();
  },
  [],
);

  function goToPage(page: number) {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      setPageInput(String(currentPage));
      return;
    }
    viewer.currentPageNumber = page;
  }

  function searchDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;
    eventBusRef.current?.dispatch("find", {
      source: eventBusRef.current,
      type: "again",
      query,
      phraseSearch: true,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: false,
    });
  }

  function setZoom(delta: number) {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.currentScale = Math.min(
      3,
      Math.max(0.25, viewer.currentScale + delta),
    );
  }

  const viewerIsReady = activeRender !== null;
  const hasPreview = viewerIsReady || Boolean(pdfUrl);
  const isUpdating =
    !previewIsCurrent ||
    (Boolean(pdfUrl) && activeRender?.pdfUrl !== pdfUrl) ||
    (!viewerIsReady && !apiError);

  return (
    <section className="document-pdf-preview" aria-label="PDF document preview">
      <p
        aria-busy={isUpdating}
        className="document-pdf-preview-status"
        role="status"
      >
        {isUpdating
          ? "Updating PDF preview…"
          : apiError
            ? "Preview update failed"
            : "PDF updated"}
      </p>
      {apiError && (
        <p className="storage-alert" role="alert">
          {apiError}
        </p>
      )}
      {hasPreview && (
        <>
          <div
            className="pdfjs-toolbar"
            role="toolbar"
            aria-label="PDF viewer controls"
          >
            <form
              className="pdfjs-search"
              onSubmit={searchDocument}
              role="search"
            >
              <label className="sr-only" htmlFor="pdfjs-search">
                Find in document
              </label>
              <input
                autoComplete="off"
                disabled={!viewerIsReady}
                id="pdfjs-search"
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Find in document"
                type="search"
                value={searchQuery}
              />
              <button
                className="button button-secondary button-small"
                disabled={!viewerIsReady || !searchQuery.trim()}
                type="submit"
              >
                Find
              </button>
            </form>
            <div className="pdfjs-page-controls">
              <button
                aria-label="Previous page"
                className="button button-secondary button-small"
                disabled={!viewerIsReady || currentPage <= 1}
                onClick={() => goToPage(currentPage - 1)}
                type="button"
              >
                Previous
              </button>
              <label className="sr-only" htmlFor="pdfjs-page">
                Page number
              </label>
              <input
                disabled={!viewerIsReady}
                id="pdfjs-page"
                max={pageCount || undefined}
                min={1}
                onBlur={() => goToPage(Number(pageInput))}
                onChange={(event) => setPageInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") goToPage(Number(pageInput));
                }}
                type="number"
                value={pageInput}
              />
              <span aria-live="polite">of {pageCount || "—"}</span>
              <button
                aria-label="Next page"
                className="button button-secondary button-small"
                disabled={!viewerIsReady || currentPage >= pageCount}
                onClick={() => goToPage(currentPage + 1)}
                type="button"
              >
                Next
              </button>
            </div>
            <div className="pdfjs-zoom-controls">
              <button
                aria-label="Zoom out"
                className="button button-secondary button-small"
                disabled={!viewerIsReady || zoomPercent <= 25}
                onClick={() => setZoom(-0.1)}
                type="button"
              >
                −
              </button>
              <span aria-live="polite">{zoomPercent}%</span>
              <button
                aria-label="Zoom in"
                className="button button-secondary button-small"
                disabled={!viewerIsReady || zoomPercent >= 300}
                onClick={() => setZoom(0.1)}
                type="button"
              >
                +
              </button>
              <button
                className="button button-secondary button-small"
                disabled={!viewerIsReady}
                onClick={() => {
                  if (viewerRef.current)
                    viewerRef.current.currentScaleValue = "page-fit";
                }}
                type="button"
              >
                Fit page
              </button>
              {onEditBlock && (
                <button
                  aria-pressed={showHighlight}
                  className="button button-secondary button-small"
                  disabled={!viewerIsReady}
                  onClick={() => setShowHighlight((current) => !current)}
                  type="button"
                >
                  Highlight block
                </button>
              )}
            </div>
          </div>
          <div className="pdfjs-viewer-container">
            {[0, 1].map((slot) => {
              const isActiveSlot = activeRender?.slot === slot;
              return (
              // The visible slot is a labelled, keyboard-focusable scroll
              // region so keyboard users can scroll the PDF pages (WCAG 2.1.1).
              // The staging slot stays hidden from assistive technology.
              <div
                {...(isActiveSlot
                  ? {
                      role: "region",
                      tabIndex: 0,
                      "aria-label": `PDF pages, page ${currentPage} of ${pageCount || "unknown"}`,
                    }
                  : { "aria-hidden": true })}
                className={`pdfjs-viewer-scroll ${isActiveSlot ? "is-active" : "is-staging"}`}
                key={slot}
                ref={(element) => {
                  containerRefs.current[slot] = element;
                }}
              >
                <div
                  className="pdfViewer"
                  ref={(element) => {
                    viewerElementRefs.current[slot] = element;
                  }}
                />
              </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
