/**
 * The browser PDF engine: template in, tagged PDF bytes out. Runs in a Web
 * Worker in the app (see worker.ts) and directly in Node for tests.
 *
 *   validate -> decode images -> build boxes + tags -> load fonts ->
 *   lay out -> paginate -> running matter -> write PDF -> self-check
 */
import type { Template } from "../../types/template";
import { resolvePdfTheme, type PdfTheme } from "../pdf-theme";
import type { Paint } from "./layout/paint";
import { validatePdfPreviewResources, validatePdfTemplate } from "../pdf-validation";
import { applyAlignmentRules, getTemplateLayout } from "../template-output";
import { normalizeTemplate } from "../template-validation";
import type { AssetSource } from "./assets";
import { FontStore } from "./fonts/font-store";
import { loadImages, type ImageConverter } from "./images";
import { BlockLayout, TextMeasurer } from "./layout/blocks";
import { buildDocument } from "./layout/build";
import {
  firstPageFooterLogoPaint,
  headerClearance,
  pageGeometry,
  paginate,
  runningMatter,
  runningParagraphs,
} from "./layout/pages";
import { paragraphFaces } from "./text/inline";
import { checkPdf } from "./pdf/check";
import { Subsetter } from "./pdf/subset";
import { writePdf } from "./pdf/writer";
import { mmToPx } from "./units";

/**
 * The theme's decoration for every page: an artifact painted first, behind
 * everything else. It stays in the outer few mm, clear of the header text
 * (at least 4.57 mm from the edge) and the page margins (at least 10 mm).
 */
function pageDecorationPaint(theme: PdfTheme, width: number, height: number): Paint[] {
  const color = theme.colors.accent;
  switch (theme.pageDecoration) {
    case "top-band":
      return [{ kind: "rect", x: 0, y: 0, w: width, h: mmToPx(2.5), color, artifact: {} }];
    case "side-stripe":
      return [{ kind: "rect", x: 0, y: 0, w: mmToPx(3), h: height, color, artifact: {} }];
    default:
      return [];
  }
}

export class PdfValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super("Fix these document issues before PDF generation.");
    this.name = "PdfValidationError";
  }
}

export type GenerateOptions = {
  /** Previews skip the final-document checks and fillable form fields. */
  preview: boolean;
};

export type EngineEnvironment = {
  assets: AssetSource;
  convertImage: ImageConverter;
};

export type GeneratedPdf = { bytes: Uint8Array; pageCount: number };

/** Long-lived engine state: fonts and the subsetter are loaded once and reused. */
export class PdfEngine {
  private readonly fonts: FontStore;
  private subsetter?: Promise<Subsetter>;

  constructor(private readonly environment: EngineEnvironment) {
    this.fonts = new FontStore(environment.assets);
  }

  private getSubsetter() {
    this.subsetter ??= Subsetter.create(this.environment.assets).catch((error) => {
      this.subsetter = undefined;
      throw error;
    });
    return this.subsetter;
  }

  async generate(input: Template, options: GenerateOptions): Promise<GeneratedPdf> {
    const template = applyAlignmentRules(normalizeTemplate(input));
    const issues = options.preview ? validatePdfPreviewResources(template) : validatePdfTemplate(template);
    if (issues.length > 0) throw new PdfValidationError(issues);

    const layout = getTemplateLayout(template);
    const orientation = template.pageOrientation === "landscape" ? "landscape" : "portrait";
    const sources = [
      ...(template.logo?.src ? [template.logo.src] : []),
      ...template.blocks.flatMap((block) => (block.type === "image" && block.imageData?.src ? [block.imageData.src] : [])),
    ];
    const subsetter = this.getSubsetter();
    const images = await loadImages(sources, this.environment.convertImage);

    const theme = resolvePdfTheme(template);
    const built = buildDocument(template, { layout, fillableFields: !options.preview, images, orientation, theme });
    const measurer = new TextMeasurer(this.fonts);
    const faces = new Set(measurer.collectFaces(built.root));
    for (const paragraph of runningParagraphs(template, layout)) {
      for (const face of paragraphFaces(measurer.prepare(paragraph))) faces.add(face);
    }
    await this.fonts.load(faces);

    // A running header that wraps taller than the top margin pushes content
    // down instead of overlapping it. Only the page width matters to measure it.
    const clearance = headerClearance({
      template,
      layout,
      geometry: pageGeometry(layout, orientation, built.firstPageHeaderLogo),
      measurer,
      images,
    });
    const logoBox = built.firstPageHeaderLogoBox;
    if (logoBox) logoBox.height = Math.max(logoBox.height, logoBox.top + logoBox.size + mmToPx(3), clearance.first);
    const geometry = pageGeometry(layout, orientation, built.firstPageHeaderLogo, clearance);
    const events = new BlockLayout(measurer).boxes([built.root], geometry.contentX, geometry.contentWidth);
    const pages = paginate(events, geometry);
    const running = { template, layout, geometry, measurer, images };
    const decoration = pageDecorationPaint(theme, geometry.width, geometry.height);
    pages.forEach((page, index) => {
      page.items.unshift(...decoration);
      const matter = runningMatter(running, index);
      if (index === 0 && built.firstPageFooterLogo) {
        page.items.unshift(firstPageFooterLogoPaint(running, built.firstPageFooterLogo.asset, built.firstPageFooterLogo.owner));
      }
      page.items.push(...matter);
    });

    const bytes = await writePdf({
      pages,
      width: geometry.width,
      height: geometry.height,
      document: built.document,
      outline: built.outline,
      title: template.title,
      language: template.language,
      fonts: this.fonts,
      subsetter: await subsetter,
    });
    await checkPdf(bytes, { template, preview: options.preview });
    return { bytes, pageCount: pages.length };
  }
}
