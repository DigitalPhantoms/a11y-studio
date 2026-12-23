/**
 * Block flow and fragmentation.
 *
 * Block layout produces a flat list of events: a container opens, a leaf (a
 * line of text, an image, a table row...) is placed, a container closes, or
 * a forced page break happens. Widths are already resolved, so leaves have a
 * fixed height; only their vertical position is left to decide.
 *
 * runFragment fills one fragmentainer (a page, or a cell's share of a page)
 * from those events, the way Chromium's block fragmentation does:
 *
 *  - Adjoining vertical margins collapse (all margins here are positive, so
 *    the collapsed margin is the largest one).
 *  - Margins next to an unforced break are truncated; after a forced break
 *    (and at the very start of the document) they are kept.
 *  - When a leaf does not fit, the break goes at the latest point with the
 *    best "appeal": a perfect break, then one that violates orphans/widows,
 *    then one that violates break-avoid. Parallel flows (table rows, columns)
 *    can also break inside, each lane on its own.
 */
import type { Paint } from "./paint";

export type ParaInfo = {
  /** Identifies the paragraph (inline formatting context) the line belongs to. */
  key: object;
  index: number;
  count: number;
  orphans: number;
  widows: number;
};

export type SimpleLeaf = {
  kind: "simple";
  height: number;
  /** Paint items, positioned relative to the leaf's top-left. */
  paint: Paint[];
  para?: ParaInfo;
  breakBefore?: "avoid";
  breakAfter?: "avoid";
};

export type Lane = {
  events: FlowEvent[];
  start: Resume;
  /**
   * Lane's left edge, in the parent flow's coordinates. The lane's own events
   * are laid out from x = 0 and shifted by this when painted.
   */
  x: number;
  /** Border and padding above and below the lane's content. */
  insetTop: number;
  insetBottom: number;
  align: "top" | "middle";
};

export type ParallelLeaf = {
  kind: "parallel";
  lanes: Lane[];
  avoidInside: boolean;
  breakBefore?: "avoid";
  breakAfter?: "avoid";
  /** Decorations (borders, backgrounds) for a fragment of the given height. */
  decorate(height: number): Paint[];
  /** Set for a repeated table header, whose content is an artifact. */
  repeated?: boolean;
};

export type Leaf = SimpleLeaf | ParallelLeaf;

export type Container = {
  marginTop: number;
  marginBottom: number;
  /** Border + padding at the top and bottom (never collapses). */
  fixedTop: number;
  fixedBottom: number;
  avoidInside?: boolean;
  breakBefore?: "page" | "avoid";
  breakAfter?: "avoid";
  /** A table's heading rows, repeated at the top of each later fragment. */
  repeatHeader?: ParallelLeaf[];
  /** Decorations for one fragment of the container, between top and bottom. */
  decorate?(top: number, bottom: number, opts: { first: boolean; last: boolean }): Paint[];
};

export type FlowEvent =
  | { kind: "open"; container: Container }
  | { kind: "close"; container: Container }
  | { kind: "leaf"; leaf: Leaf }
  | { kind: "forced-break" };

export type Resume = {
  index: number;
  /** Containers open at this point (outermost first). */
  stack: Container[];
  /** Keep margins at the top (after a forced break, or at the very start). */
  keepTopMargins: boolean;
  /** Replaces events[index] (the rest of a parallel leaf that was split). */
  leaf?: ParallelLeaf;
};

export type LaneFragment = { x: number; offsetY: number; fragment: Fragment };

export type Placement = {
  leaf: Leaf;
  y: number;
  height: number;
  /** For parallel leaves: what each lane placed in this fragment. */
  lanes?: LaneFragment[];
  /** Painted as an artifact (repeated table header). */
  repeated?: boolean;
};

export type ContainerFragment = {
  container: Container;
  top: number;
  bottom: number;
  first: boolean;
  last: boolean;
};

export type Fragment = {
  placements: Placement[];
  containers: ContainerFragment[];
  /** Block size used (including the bottom border/padding of closed containers). */
  height: number;
  /** Where the next fragment starts, or null when the flow is finished. */
  next: Resume | null;
  /** Appeal of the break that ended the fragment (0 = perfect). */
  breakClass: number;
  /** Whether anything (even a zero-height leaf) was placed. */
  placedAny: boolean;
};

const EPSILON = 1 / 64;

/** Where a flow starts: the first event, with top margins kept. */
export function startOf(): Resume {
  return { index: 0, stack: [], keepTopMargins: true };
}

const laneCache = new WeakMap<ParallelLeaf, { fragments: Fragment[]; height: number }>();

/** A parallel leaf's natural (unbroken) layout and height. */
export function naturalParallel(leaf: ParallelLeaf) {
  let cached = laneCache.get(leaf);
  if (!cached) {
    const fragments = leaf.lanes.map((lane) => runFragment(lane.events, lane.start, Infinity));
    const height = Math.max(
      0,
      ...leaf.lanes.map((lane, index) => lane.insetTop + fragments[index].height + lane.insetBottom),
    );
    cached = { fragments, height };
    laneCache.set(leaf, cached);
  }
  return cached;
}

export function leafHeight(leaf: Leaf) {
  return leaf.kind === "simple" ? leaf.height : naturalParallel(leaf).height;
}

function lanePlacements(leaf: ParallelLeaf, fragments: Fragment[], height: number): LaneFragment[] {
  return leaf.lanes.map((lane, index) => {
    const fragment = fragments[index];
    const inner = height - lane.insetTop - lane.insetBottom;
    const offsetY = lane.insetTop + (lane.align === "middle" ? Math.max(0, (inner - fragment.height) / 2) : 0);
    return { x: lane.x, offsetY, fragment };
  });
}

type Snapshot = {
  placements: number;
  y: number;
  frags: Array<[Container, { top: number | null; bottom: number | null; carried: boolean }]>;
};

type Checkpoint = {
  /** Event index right after the leaf before the break. */
  index: number;
  stack: Container[];
  snapshot: Snapshot;
  breakClass: number;
};

export type FragmentOptions = {
  /** When false, a first leaf that does not fit is not placed (used for lanes). */
  placeOversized?: boolean;
};

/**
 * Lays out events from `resume` into a fragmentainer of block size `limit`.
 */
export function runFragment(
  events: FlowEvent[],
  resume: Resume,
  limit: number,
  options: FragmentOptions = {},
): Fragment {
  const placeOversized = options.placeOversized ?? true;
  const placements: Placement[] = [];
  const frags = new Map<Container, { top: number | null; bottom: number | null; carried: boolean }>();
  const stack = [...resume.stack];
  for (const container of stack) frags.set(container, { top: 0, bottom: null, carried: true });
  let y = 0;
  let pending: number[] = [];
  let atTop = true;
  let placedLeaves = 0;
  let lastLeaf: Leaf | undefined;
  const checkpoints: Checkpoint[] = [];
  let gapStart = resume.index;
  let gapStack = [...stack];
  let gapAvoid = false;
  let gapSnapshot: Snapshot = snapshot();

  function snapshot(): Snapshot {
    return {
      placements: placements.length,
      y,
      frags: Array.from(frags, ([container, frag]) => [container, { ...frag }]),
    };
  }

  function restore(state: Snapshot) {
    placements.length = state.placements;
    y = state.y;
    frags.clear();
    for (const [container, frag] of state.frags) frags.set(container, { ...frag });
  }

  function resolveMargins() {
    const margin = atTop && !resume.keepTopMargins ? 0 : Math.max(0, ...pending);
    pending = [];
    return margin;
  }

  function markTop(top: number) {
    for (const frag of frags.values()) if (frag.top === null) frag.top = top;
  }

  function finish(next: Resume | null, breakClass: number): Fragment {
    const containers: ContainerFragment[] = [];
    for (const [container, frag] of frags) {
      const top = frag.top ?? y;
      containers.push({
        container,
        top,
        bottom: frag.bottom ?? y,
        first: !frag.carried,
        last: frag.bottom !== null,
      });
    }
    return { placements, containers, height: y, next, breakClass, placedAny: placedLeaves > 0 };
  }

  /** Ends the fragment at a checkpoint: closes right after the leaf stay on this page. */
  function breakAt(checkpoint: Checkpoint): Fragment {
    restore(checkpoint.snapshot);
    const openStack = [...checkpoint.stack];
    let index = checkpoint.index;
    pending = [];
    for (; index < events.length; index += 1) {
      const event = events[index];
      if (event.kind !== "close") break;
      const frag = frags.get(event.container);
      y += event.container.fixedBottom;
      if (frag) frag.bottom = y;
      openStack.pop();
    }
    return finish({ index, stack: openStack, keepTopMargins: false }, checkpoint.breakClass);
  }

  // A table that continues from an earlier fragment repeats its header row
  // (once the header itself has been placed).
  if (resume.index > 0 || resume.leaf) {
    for (const container of stack) {
      const headers = container.repeatHeader;
      if (!headers?.length || headerIndex(events, headers[headers.length - 1]) >= resume.index) continue;
      for (const header of headers) {
        const height = leafHeight(header);
        const natural = naturalParallel(header);
        placements.push({ leaf: header, y, height, lanes: lanePlacements(header, natural.fragments, height), repeated: true });
        y += height;
        markTop(0);
      }
    }
  }

  for (let index = resume.index; index < events.length; index += 1) {
    const event: FlowEvent =
      index === resume.index && resume.leaf ? { kind: "leaf", leaf: resume.leaf } : events[index];

    if (event.kind === "open") {
      const container = event.container;
      if (container.breakBefore === "page" && placedLeaves > 0) {
        return finish({ index, stack: [...stack], keepTopMargins: true }, 0);
      }
      if (container.breakBefore === "avoid") gapAvoid = true;
      pending.push(container.marginTop);
      frags.set(container, { top: null, bottom: null, carried: false });
      if (container.fixedTop > 0) {
        y += resolveMargins();
        atTop = false;
        markTop(y);
        y += container.fixedTop;
      }
      stack.push(container);
      continue;
    }

    if (event.kind === "close") {
      const container = event.container;
      const frag = frags.get(container);
      if (frag?.carried && placedLeaves === 0) {
        // The container ended exactly at the previous break.
        frags.delete(container);
      } else {
        if (container.fixedBottom > 0) {
          y += resolveMargins();
          atTop = false;
          markTop(y);
          y += container.fixedBottom;
        }
        if (frag) {
          if (frag.top === null) frag.top = y;
          frag.bottom = y;
        }
        pending.push(container.marginBottom);
      }
      if (container.breakAfter === "avoid") gapAvoid = true;
      stack.pop();
      continue;
    }

    if (event.kind === "forced-break") {
      if (placedLeaves > 0) return finish({ index: index + 1, stack: [...stack], keepTopMargins: true }, 0);
      continue;
    }

    const leaf = event.leaf;
    const margin = resolveMargins();
    const top = y + margin;
    if (placedLeaves > 0 && lastLeaf) {
      if (leaf.breakBefore === "avoid") gapAvoid = true;
      checkpoints.push({
        index: gapStart,
        stack: gapStack,
        snapshot: gapSnapshot,
        breakClass: boundaryClass(lastLeaf, leaf, gapAvoid, gapStack, stack),
      });
    }
    const height = leafHeight(leaf);
    if (top + height > limit + EPSILON && (placedLeaves > 0 || leaf.kind === "parallel" || !placeOversized)) {
      const best = bestCheckpoint(checkpoints);
      if (leaf.kind === "parallel" && limit - top > EPSILON) {
        const insideClass = leaf.avoidInside ? 2 : 0;
        if (!best || Math.max(insideClass, 0) <= best.breakClass) {
          const split = splitParallel(leaf, limit - top);
          if (split && (!best || Math.max(split.breakClass, insideClass) <= best.breakClass)) {
            markTop(top);
            const fragmentHeight = limit - top;
            placements.push({
              leaf,
              y: top,
              height: fragmentHeight,
              lanes: lanePlacements(leaf, split.fragments, fragmentHeight),
            });
            y = top + fragmentHeight;
            placedLeaves += 1;
            return finish(
              { index, stack: [...stack], keepTopMargins: false, leaf: split.rest },
              Math.max(split.breakClass, insideClass),
            );
          }
        }
      }
      if (best) return breakAt(best);
      if (!placeOversized) return finish({ ...resume }, 3);
      // Nothing fits and there is nowhere to break: let the leaf overflow.
    }

    markTop(top);
    const placement: Placement = { leaf, y: top, height };
    if (leaf.kind === "parallel") {
      const natural = naturalParallel(leaf);
      placement.lanes = lanePlacements(leaf, natural.fragments, height);
    }
    placements.push(placement);
    y = top + height;
    atTop = false;
    placedLeaves += 1;
    lastLeaf = leaf;
    gapStart = index + 1;
    gapStack = [...stack];
    gapAvoid = leaf.breakAfter === "avoid";
    gapSnapshot = snapshot();
  }
  return finish(null, 0);
}

const headerIndexes = new WeakMap<ParallelLeaf, number>();
function headerIndex(events: FlowEvent[], header: ParallelLeaf) {
  let index = headerIndexes.get(header);
  if (index === undefined) {
    index = events.findIndex((event) => event.kind === "leaf" && event.leaf === header);
    headerIndexes.set(header, index);
  }
  return index;
}

function bestCheckpoint(checkpoints: Checkpoint[]) {
  let best: Checkpoint | undefined;
  for (const checkpoint of checkpoints) {
    if (!best || checkpoint.breakClass <= best.breakClass) best = checkpoint;
  }
  return best;
}

/** 0 perfect, 1 violates orphans/widows, 2 violates break-avoid. */
function boundaryClass(
  previous: Leaf,
  next: Leaf,
  avoid: boolean,
  stackBefore: Container[],
  stackAfter: Container[],
) {
  let result = avoid ? 2 : 0;
  for (let i = 0; i < Math.min(stackBefore.length, stackAfter.length); i += 1) {
    if (stackBefore[i] !== stackAfter[i]) break;
    if (stackBefore[i].avoidInside) result = 2;
  }
  if (
    previous.kind === "simple" &&
    next.kind === "simple" &&
    previous.para &&
    next.para &&
    previous.para.key === next.para.key
  ) {
    const before = previous.para.index + 1;
    const after = previous.para.count - before;
    if (before < previous.para.orphans || after < previous.para.widows) result = Math.max(result, 1);
  }
  return result;
}

function splitParallel(leaf: ParallelLeaf, available: number) {
  const fragments: Fragment[] = [];
  let progressed = false;
  let unfinished = false;
  let breakClass = 0;
  const rest: Lane[] = [];
  leaf.lanes.forEach((lane) => {
    const inner = available - lane.insetTop;
    const fragment = runFragment(lane.events, lane.start, Math.max(0, inner - lane.insetBottom), {
      placeOversized: false,
    });
    fragments.push(fragment);
    if (fragment.placedAny) progressed = true;
    if (fragment.next) {
      unfinished = true;
      breakClass = Math.max(breakClass, fragment.breakClass);
    }
    rest.push({
      ...lane,
      start: fragment.next ?? { index: lane.events.length, stack: [], keepTopMargins: false },
    });
  });
  if (!progressed || !unfinished) return null;
  return { fragments, breakClass, rest: { ...leaf, lanes: rest } satisfies ParallelLeaf };
}
