/** Block fragmentation rules the engine copies from Chromium's print layout. */
import { describe, expect, it } from "vitest";
import {
  runFragment,
  startOf,
  type Container,
  type FlowEvent,
  type Lane,
  type ParallelLeaf,
  type Resume,
  type SimpleLeaf,
} from "../../app/lib/pdf-engine/layout/flow";
import { pageGeometry, paginate } from "../../app/lib/pdf-engine/layout/pages";

const leaf = (height: number, extra: Partial<SimpleLeaf> = {}): FlowEvent => ({
  kind: "leaf",
  leaf: { kind: "simple", height, paint: [], ...extra },
});

const container = (extra: Partial<Container> = {}): Container => ({
  marginTop: 0,
  marginBottom: 0,
  fixedTop: 0,
  fixedBottom: 0,
  ...extra,
});

const block = (c: Container, ...children: FlowEvent[]): FlowEvent[] => [
  { kind: "open", container: c },
  ...children,
  { kind: "close", container: c },
];

/** Lays out every fragment; returns each one's placed leaf heights and y positions. */
function fragments(events: FlowEvent[], limit: number) {
  const pages: Array<Array<{ y: number; height: number }>> = [];
  let resume: Resume | null = startOf();
  while (resume && pages.length < 50) {
    const fragment = runFragment(events, resume, limit);
    pages.push(fragment.placements.map((p) => ({ y: p.y, height: p.height })));
    resume = fragment.next;
  }
  return pages;
}

describe("block fragmentation", () => {
  it("collapses adjoining margins to the largest", () => {
    const events = [...block(container({ marginBottom: 10 }), leaf(5)), ...block(container({ marginTop: 16 }), leaf(5))];
    expect(fragments(events, 100)).toEqual([[{ y: 0, height: 5 }, { y: 21, height: 5 }]]);
  });

  it("keeps the first margin at the start of the document", () => {
    expect(fragments(block(container({ marginTop: 12 }), leaf(5)), 100)).toEqual([[{ y: 12, height: 5 }]]);
  });

  it("truncates margins at an unforced break and keeps them after a forced one", () => {
    const unforced = [leaf(90), ...block(container({ marginTop: 20 }), leaf(20))];
    expect(fragments(unforced, 100)[1]).toEqual([{ y: 0, height: 20 }]);

    const forced = [leaf(10), { kind: "forced-break" } as FlowEvent, ...block(container({ marginTop: 20 }), leaf(20))];
    expect(fragments(forced, 100)[1]).toEqual([{ y: 20, height: 20 }]);
  });

  it("honours break-before: page on a container", () => {
    const events = [leaf(10), ...block(container({ breakBefore: "page" }), leaf(10))];
    expect(fragments(events, 100)).toHaveLength(2);
  });

  it("prefers an earlier break to one that violates break-after: avoid", () => {
    // A heading (break-after: avoid) followed by a paragraph that does not fit:
    // the heading moves to the next page with it.
    const events = [leaf(50), leaf(20, { breakAfter: "avoid" }), leaf(40)];
    expect(fragments(events, 100)).toEqual([[{ y: 0, height: 50 }], [{ y: 0, height: 20 }, { y: 20, height: 40 }]]);
  });

  it("keeps orphans and widows together", () => {
    const key = {};
    const line = (index: number) => leaf(10, { para: { key, index, count: 4, orphans: 2, widows: 2 } });
    // Only three lines fit, but splitting 3 + 1 would leave a widow: break 2 + 2.
    const events = [line(0), line(1), line(2), line(3)];
    expect(fragments(events, 35).map((page) => page.length)).toEqual([2, 2]);
  });

  it("lets an oversized leaf overflow rather than loop", () => {
    expect(fragments([leaf(500)], 100)).toEqual([[{ y: 0, height: 500 }]]);
  });

  it("splits table rows between lanes and repeats the header on the next page", () => {
    const lane = (events: FlowEvent[]): Lane => ({
      events,
      start: { index: 0, stack: [], keepTopMargins: true },
      x: 0,
      insetTop: 0,
      insetBottom: 0,
      align: "top",
    });
    const row = (height: number): ParallelLeaf => ({
      kind: "parallel",
      lanes: [lane([leaf(height)])],
      avoidInside: true,
      decorate: () => [],
    });
    const header = row(10);
    const table = container({ repeatHeader: [header] });
    const events: FlowEvent[] = [
      { kind: "open", container: table },
      { kind: "leaf", leaf: header },
      ...Array.from({ length: 6 }, () => ({ kind: "leaf", leaf: row(20) }) as FlowEvent),
      { kind: "close", container: table },
    ];
    const pages = fragments(events, 75);
    // Header + 3 rows, then the repeated header + 3 rows.
    expect(pages.map((page) => page.length)).toEqual([4, 4]);
    expect(pages[1][0]).toEqual({ y: 0, height: 10 });
  });

  it("keeps several heading rows together and repeats them all", () => {
    const lane = (events: FlowEvent[]): Lane => ({
      events,
      start: { index: 0, stack: [], keepTopMargins: true },
      x: 0,
      insetTop: 0,
      insetBottom: 0,
      align: "top",
    });
    const row = (height: number, extra: Partial<ParallelLeaf> = {}): ParallelLeaf => ({
      kind: "parallel",
      lanes: [lane([leaf(height)])],
      avoidInside: true,
      decorate: () => [],
      ...extra,
    });
    const groups = row(10, { breakAfter: "avoid" });
    const headings = row(10);
    const table = container({ repeatHeader: [groups, headings] });
    const events: FlowEvent[] = [
      { kind: "open", container: table },
      { kind: "leaf", leaf: groups },
      { kind: "leaf", leaf: headings },
      ...Array.from({ length: 6 }, () => ({ kind: "leaf", leaf: row(20) }) as FlowEvent),
      { kind: "close", container: table },
    ];
    const pages = fragments(events, 85);
    // Both heading rows + 3 rows, then both repeated + 3 rows.
    expect(pages.map((page) => page.length)).toEqual([5, 5]);
    expect(pages[1].slice(0, 2)).toEqual([
      { y: 0, height: 10 },
      { y: 10, height: 10 },
    ]);
  });
});

describe("pagination", () => {
  it("places every page's content at the page's top margin", () => {
    const geometry = pageGeometry(
      { marginTopMm: 20, marginBottomMm: 20, marginLeftMm: 20, marginRightMm: 20 } as never,
      "portrait",
      false,
    );
    const text = (height: number): FlowEvent => ({
      kind: "leaf",
      leaf: { kind: "simple", height, paint: [{ kind: "rect", x: 0, y: 0, w: 1, h: 1, color: [0, 0, 0] }] },
    });
    const pages = paginate([text(600), text(600)], geometry);
    expect(pages).toHaveLength(2);
    for (const page of pages) expect(page.items[0].y).toBe(Math.round(geometry.originY(1)));
  });
});
