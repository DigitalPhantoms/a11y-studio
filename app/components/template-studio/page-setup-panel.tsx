"use client";

import { useId, useState, type ReactNode } from "react";
import { getTemplateLayout, type Alignment } from "../../lib/template-output";
import {
  DEFAULT_PAGE_LAYOUT,
  FOOTER_TEXT_INSET_MM,
  HEADER_TEXT_INSET_MM,
  setLayoutValue,
} from "../../lib/pdf-layout";
import { readImageAsDataUrl } from "../../lib/image-upload";
import { ISO_639_1_LANGUAGES } from "../../lib/languages";
import {
  DEFAULT_PDF_PALETTE,
  DEFAULT_PDF_STYLE,
  PDF_PALETTES,
  PDF_STYLES,
  resolvePdfPalette,
  resolvePdfStyle,
  type ThemeRgb,
} from "../../lib/pdf-theme";
import type { Template } from "../../types/template";
import { RichTextEditor } from "./blocks/rich-text";
import PageLayoutControls from "./page-layout-controls";
import ToolbarNumberField from "./toolbar-number-field";

const cssColor = ([r, g, b]: ThemeRgb) => `rgb(${r} ${g} ${b})`;

const commonLanguages: string[] = ISO_639_1_LANGUAGES.map((lang) => lang.code);
const textAlignments = ["left", "center", "right"] as const;

function SetupGroup({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="setup-group">
      <h3 id={titleId}>{title}</h3>
      {children}
    </section>
  );
}

/**
 * The builder's "Document Setup" tab: everything about the whole document rather
 * than its content. Most templates set this once, so it stays out of the way
 * of the blocks.
 */
export default function PageSetupPanel({
  template,
  setTemplate,
}: {
  template: Template;
  setTemplate: (update: (current: Template) => Template) => void;
}) {
  const hasLogo = Boolean(template.logo);
  const logoLocation = template.logoLocation ?? "header";
  const pdfStyle = resolvePdfStyle(template.themeStyle);
  const pdfPalette = resolvePdfPalette(template.themeColor);
  const logoAlignmentValue: Alignment = template.logoAlignment ?? "left";
  const headerOn = template.headerEnabled ?? Boolean(template.header);
  const footerOn = template.footerEnabled ?? Boolean(template.footer);
  const headerAlignmentValue: Alignment = template.headerAlignment ?? "left";
  const footerAlignmentValue: Alignment = template.footerAlignment ?? "left";
  const pageNumberAlignmentValue: Alignment =
    template.pageNumberAlignment ?? "right";
  const logoInHeader = hasLogo && logoLocation === "header";
  const logoInFooter = hasLogo && logoLocation === "footer";
  // What the PDF will actually use, after it is kept inside the margins.
  const effectiveLayout = getTemplateLayout(template);
  // Where the header or footer sits, in mm from the edge of the page. It is
  // shown in the text editor's toolbar, or on its own when there is no editor.
  const distanceField = (side: "header" | "footer") => {
    const key = side === "header" ? "headerOffsetMm" : "footerOffsetMm";
    const typed = template.layout?.[key];
    const used = effectiveLayout[key];
    return (
      <ToolbarNumberField
        id={`document-${side}-distance`}
        hint={
          typed !== undefined && Math.abs(typed - used) > 0.05
            ? `Using ${used.toFixed(1)} mm so the ${side} stays inside the ${side === "header" ? "top" : "bottom"} margin.`
            : undefined
        }
        label={`Distance from ${side === "header" ? "top" : "bottom"} of page (mm)`}
        max={40}
        min={side === "header" ? HEADER_TEXT_INSET_MM : FOOTER_TEXT_INSET_MM}
        onChange={(value) =>
          setTemplate((current) => ({
            ...current,
            layout: setLayoutValue(current.layout, key, value),
          }))
        }
        placeholder={String(DEFAULT_PAGE_LAYOUT[key])}
        step={0.5}
        value={typed}
      />
    );
  };
  // An alignment the logo cannot move to because text already uses it.
  const isLogoAlignmentTaken = (alignment: Alignment) =>
    logoLocation === "footer"
      ? (footerOn && alignment === footerAlignmentValue) ||
        (Boolean(template.pageNumbersEnabled) &&
          alignment === pageNumberAlignmentValue)
      : headerOn && alignment === headerAlignmentValue;
  const [logoUploadError, setLogoUploadError] = useState("");

  async function uploadLogo(file?: File) {
    setLogoUploadError("");
    if (!file) return;
    const dataUrl = await readImageAsDataUrl(file).catch((error: unknown) => {
      setLogoUploadError(
        error instanceof Error
          ? error.message
          : "The image file could not be read.",
      );
      return "";
    });
    if (!dataUrl) return;

    setTemplate((current) => ({
      ...current,
      logo: {
        src: dataUrl,
        altText: current.logo?.altText ?? "",
        everyPage: current.logo?.everyPage ?? false,
      },
    }));
  }

  return (
    <>
      <SetupGroup title="Page">
        <label className="field-label" htmlFor="document-language">
          Document language
        </label>
        <select
          id="document-language"
          className="text-input"
          value={
            commonLanguages.includes(template.language)
              ? template.language
              : "custom"
          }
          onChange={(event) =>
            setTemplate((current) => ({
              ...current,
              language:
                event.target.value === "custom" ? "" : event.target.value,
            }))
          }
        >
          {ISO_639_1_LANGUAGES.map((lang) => (
            <option key={lang.code} value={lang.code}>
              {lang.name} ({lang.code})
            </option>
          ))}
          <option value="custom">Other — enter a language code</option>
        </select>
        {!commonLanguages.includes(template.language) && (
          <div className="custom-language-field">
            <label className="field-label" htmlFor="document-language-code">
              Language code
            </label>
            <input
              id="document-language-code"
              className="text-input"
              list="languages-list"
              value={template.language}
              onChange={(event) =>
                setTemplate((current) => ({
                  ...current,
                  language: event.target.value,
                }))
              }
              placeholder="Type or select a language code (e.g. en, es, ht)"
            />
            <datalist id="languages-list">
              {ISO_639_1_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name} ({lang.code})
                </option>
              ))}
            </datalist>
            <p className="field-hint">
              Type to search or enter any valid ISO 639-1 / BCP 47 language
              code (e.g. en, es, ht).
            </p>
          </div>
        )}
        {/* Document Page Orientation */}
        <label className="field-label" htmlFor="document-orientation">
          Page orientation
        </label>
        <select
          id="document-orientation"
          className="text-input"
          value={template.pageOrientation ?? "portrait"}
          onChange={(event) =>
            setTemplate((current) => ({
              ...current,
              pageOrientation: event.target.value as NonNullable<
                typeof current.pageOrientation
              >,
            }))
          }
        >
          <option value="portrait">Portrait</option>
          <option value="landscape">Landscape</option>
        </select>
          {/* Title alignment */}
          <label className="field-label" htmlFor="document-title-alignment">
            Title alignment
          </label>
          <select
            id="document-title-alignment"
            className="text-input"
            value={template.titleAlignment ?? "left"}
            onChange={(event) =>
              setTemplate((current) => ({
                ...current,
                titleAlignment: event.target.value as NonNullable<
                  typeof current.titleAlignment
                >,
              }))
            }
          >
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
      </SetupGroup>

      <SetupGroup title="Style and Color">
        {/* PDF style (how elements are drawn) and color, chosen separately */}
        <label className="field-label" htmlFor="document-theme-style">
          PDF style
        </label>
        <select
          id="document-theme-style"
          className="text-input"
          aria-describedby="document-theme-style-hint"
          value={pdfStyle.id}
          onChange={(event) =>
            setTemplate((current) => ({
              ...current,
              // Defaults are stored as unset, like other options.
              themeStyle:
                event.target.value === DEFAULT_PDF_STYLE.id
                  ? undefined
                  : event.target.value,
            }))
          }
        >
          {PDF_STYLES.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
        <p className="field-hint" id="document-theme-style-hint">
          {pdfStyle.description}
        </p>

        <fieldset
          className="pdf-color-options"
          aria-describedby="document-theme-color-hint"
        >
          <legend className="field-label">PDF color</legend>
          {PDF_PALETTES.map((palette) => (
            <label className="pdf-color-option" key={palette.id}>
              <input
                type="radio"
                name="document-theme-color"
                value={palette.id}
                checked={pdfPalette.id === palette.id}
                onChange={() =>
                  setTemplate((current) => ({
                    ...current,
                    themeColor:
                      palette.id === DEFAULT_PDF_PALETTE.id
                        ? undefined
                        : palette.id,
                  }))
                }
              />
              <span
                aria-hidden="true"
                className="pdf-color-swatch"
                style={{
                  background: `linear-gradient(90deg, ${cssColor(palette.dark)} 0 50%, ${cssColor(palette.tint)} 50%)`,
                  borderColor: cssColor(palette.accent),
                }}
              />
              {palette.name}
            </label>
          ))}
          <p className="field-hint" id="document-theme-color-hint">
            Every style and color pair meets WCAG AA color contrast.
          </p>
        </fieldset>
      </SetupGroup>

      <SetupGroup title="Logo, Header and Footer">
        {/* Document Logo */}
        <div className="optional-document-field">
          <label
            className="optional-document-toggle"
            htmlFor="document-logo-enabled"
          >
            <input
              id="document-logo-enabled"
              type="checkbox"
              checked={template.logoEnabled ?? Boolean(template.logo?.src)}
              onChange={(event) =>
                setTemplate((current) => ({
                  ...current,
                  logoEnabled: event.target.checked,
                  logo: event.target.checked
                    ? (current.logo ?? {
                        src: "",
                        altText: "",
                        everyPage: false,
                      })
                    : undefined,
                }))
              }
            />
            <span>Include a logo</span>
          </label>

          {(template.logoEnabled ?? Boolean(template.logo?.src)) && (
            <div className="optional-document-input">
              <label className="field-label" htmlFor="document-logo-file">
                Logo image
              </label>
              <input
                id="document-logo-file"
                className="text-input file-input"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(event) => void uploadLogo(event.target.files?.[0])}
                type="file"
              />
              <p className="field-hint">
                Embed a PNG, JPEG, WebP, or GIF file up to 1 MB. The logo
                appears in the{" "}
                {logoLocation === "footer" ? "footer" : "top header"}.
              </p>
              {template.logo?.src && (
                <button
                  className="remove-block"
                  onClick={() =>
                    setTemplate((current) => ({
                      ...current,
                      logo: current.logo
                        ? { ...current.logo, src: "" }
                        : undefined,
                    }))
                  }
                  type="button"
                >
                  Remove logo image
                </button>
              )}

              <label className="field-label" htmlFor="document-logo-alt">
                Alternative text
              </label>
              <input
                id="document-logo-alt"
                className="text-input"
                aria-required="true"
                value={template.logo?.altText ?? ""}
                onChange={(event) =>
                  setTemplate((current) => ({
                    ...current,
                    logo: {
                      src: current.logo?.src ?? "",
                      altText: event.target.value,
                      everyPage: current.logo?.everyPage ?? false,
                    },
                  }))
                }
                placeholder="Example: Facebook logo."
              />

              {/* Logo Header/Footer Dropdown */}
              <label className="field-label" htmlFor="document-logo-location">
                Logo Location
              </label>
              <select
                id="document-logo-location"
                className="text-input"
                value={template.logoLocation ?? "header"}
                onChange={(event) =>
                  setTemplate((current) => ({
                    ...current,
                    logoLocation: event.target.value as NonNullable<
                      typeof current.logoLocation
                    >,
                  }))
                }
              >
                <option value="header">Header</option>
                <option value="footer">Footer</option>
              </select>

              {/* Logo Alignment Dropdown */}
              <label
                className="field-label"
                htmlFor="document-logo-alignment"
              >
                Logo Alignment
              </label>
              <select
                id="document-logo-alignment"
                className="text-input"
                value={template.logoAlignment ?? "left"}
                onChange={(event) =>
                  setTemplate((current) => ({
                    ...current,
                    logoAlignment: event.target.value as NonNullable<
                      typeof current.logoAlignment
                    >,
                  }))
                }
              >
                {textAlignments.map((alignment) => (
                  <option
                    disabled={isLogoAlignmentTaken(alignment)}
                    key={alignment}
                    value={alignment}
                  >
                    {alignment[0].toUpperCase() + alignment.slice(1)}
                  </option>
                ))}
              </select>
              <p className="field-hint">
                An alignment used by{" "}
                {logoLocation === "footer"
                  ? "the footer text or page numbers"
                  : "the header text"}{" "}
                is unavailable.
              </p>

              {logoUploadError && (
                <p className="storage-alert" role="alert">
                  {logoUploadError}
                </p>
              )}

              <label
                className="optional-document-toggle"
                htmlFor="document-logo-every-page"
              >
                <input
                  id="document-logo-every-page"
                  type="checkbox"
                  checked={template.logo?.everyPage ?? false}
                  onChange={(event) =>
                    setTemplate((current) => ({
                      ...current,
                      logo: {
                        src: current.logo?.src ?? "",
                        altText: current.logo?.altText ?? "",
                        everyPage: event.target.checked,
                      },
                    }))
                  }
                />
                <span>
                  Show logo on every page{" "}
                  <span className="optional-label">
                    otherwise first page only
                  </span>
                </span>
              </label>
              {template.logo?.everyPage && (
                <p className="field-hint">
                  A repeated logo is marked as a PDF artifact so it is skipped
                  by assistive technology.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Document Header */}
        <div className="optional-document-field">
          <label
            className="optional-document-toggle"
            htmlFor="document-header-enabled"
          >
            <input
              id="document-header-enabled"
              type="checkbox"
              checked={template.headerEnabled ?? Boolean(template.header)}
              onChange={(event) =>
                setTemplate((current) => ({
                  ...current,
                  headerEnabled: event.target.checked,
                  header: event.target.checked
                    ? (current.header ?? "")
                    : current.header,
                }))
              }
            />
            <span>
              Include a header{" "}
              <span className="optional-label">all pages</span>
            </span>
          </label>
          {(template.headerEnabled ?? Boolean(template.header)) && (
            <div className="optional-document-input">
              <label className="field-label" htmlFor="document-header">
                Header text
              </label>
              <RichTextEditor
                id="document-header"
                value={template.header ?? ""}
                onChange={(header) =>
                  setTemplate((current) => ({ ...current, header }))
                }
                placeholder="Add a header for every page"
                toolbarExtrasLabel="Header position"
                toolbarExtras={distanceField("header")}
              />
              <label
                className="field-label"
                htmlFor="document-header-alignment"
              >
                Header alignment
              </label>
              <select
                id="document-header-alignment"
                className="text-input"
                value={template.headerAlignment ?? "left"}
                onChange={(event) =>
                  setTemplate((current) => ({
                    ...current,
                    headerAlignment: event.target.value as NonNullable<
                      typeof current.headerAlignment
                    >,
                  }))
                }
              >
                {textAlignments.map((alignment) => (
                  <option
                    disabled={
                      logoInHeader && alignment === logoAlignmentValue
                    }
                    key={alignment}
                    value={alignment}
                  >
                    {alignment[0].toUpperCase() + alignment.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          )}
          {!headerOn && logoInHeader && (
            <div className="optional-document-input">{distanceField("header")}</div>
          )}
        </div>

        {/* Document Footer */}
        <div className="optional-document-field">
          <label
            className="optional-document-toggle"
            htmlFor="document-footer-enabled"
          >
            <input
              id="document-footer-enabled"
              type="checkbox"
              checked={template.footerEnabled ?? Boolean(template.footer)}
              onChange={(event) =>
                setTemplate((current) => ({
                  ...current,
                  footerEnabled: event.target.checked,
                  footer: event.target.checked
                    ? (current.footer ?? "")
                    : current.footer,
                }))
              }
            />
            <span>
              Include a footer{" "}
              <span className="optional-label">all pages</span>
            </span>
          </label>
          {(template.footerEnabled ?? Boolean(template.footer)) && (
            <div className="optional-document-input">
              <label className="field-label" htmlFor="document-footer">
                Footer text
              </label>
              <RichTextEditor
                id="document-footer"
                value={template.footer ?? ""}
                onChange={(footer) =>
                  setTemplate((current) => ({ ...current, footer }))
                }
                placeholder="Add a footer for every page"
                toolbarExtrasLabel="Footer position"
                toolbarExtras={distanceField("footer")}
              />
              <label
                className="field-label"
                htmlFor="document-footer-alignment"
              >
                Footer alignment
              </label>
              <select
                id="document-footer-alignment"
                className="text-input"
                value={template.footerAlignment ?? "left"}
                onChange={(event) =>
                  setTemplate((current) => ({
                    ...current,
                    footerAlignment: event.target.value as NonNullable<
                      typeof current.footerAlignment
                    >,
                  }))
                }
              >
                {textAlignments.map((alignment) => (
                  <option
                    disabled={Boolean(
                      (template.pageNumbersEnabled &&
                        alignment === pageNumberAlignmentValue) ||
                      (logoInFooter && alignment === logoAlignmentValue),
                    )}
                    key={alignment}
                    value={alignment}
                  >
                    {alignment[0].toUpperCase() + alignment.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!footerOn && (template.pageNumbersEnabled || logoInFooter) && (
            <div className="optional-document-input">{distanceField("footer")}</div>
          )}

          {/* Document Footer Page Number */}
          <div className="footer-page-number-option">
            <label
              className="optional-document-toggle"
              htmlFor="document-page-numbers-enabled"
            >
              <input
                id="document-page-numbers-enabled"
                type="checkbox"
                checked={template.pageNumbersEnabled ?? false}
                onChange={(event) =>
                  setTemplate((current) => ({
                    ...current,
                    pageNumbersEnabled: event.target.checked,
                  }))
                }
              />
              <span>
                Include page numbers{" "}
                <span className="optional-label">all pages</span>
              </span>
            </label>
            {template.pageNumbersEnabled && (
              <div className="optional-document-input">
                <label
                  className="field-label"
                  htmlFor="document-page-number-alignment"
                >
                  Page number alignment
                </label>
                <select
                  id="document-page-number-alignment"
                  className="text-input"
                  value={template.pageNumberAlignment ?? "right"}
                  onChange={(event) =>
                    setTemplate((current) => ({
                      ...current,
                      pageNumberAlignment: event.target.value as NonNullable<
                        typeof current.pageNumberAlignment
                      >,
                    }))
                  }
                >
                  {textAlignments.map((alignment) => (
                    <option
                      disabled={Boolean(
                        (footerOn && alignment === footerAlignmentValue) ||
                        (logoInFooter && alignment === logoAlignmentValue),
                      )}
                      key={alignment}
                      value={alignment}
                    >
                      {alignment[0].toUpperCase() + alignment.slice(1)}
                    </option>
                  ))}
                </select>
                <p className="field-hint">
                  Page numbers appear on every page. When footer text is
                  enabled, choose a different alignment so they stay separate.
                </p>
              </div>
            )}
          </div>
        </div>
      </SetupGroup>

      <SetupGroup title="Margins and Text Sizes">
        <PageLayoutControls
          layout={template.layout}
          onChange={(layout) =>
            setTemplate((current) => ({ ...current, layout }))
          }
        />
      </SetupGroup>
    </>
  );
}
