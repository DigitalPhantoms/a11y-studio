/**
 * The logical structure (tag) tree. Elements are created while the document
 * is built, but only join their parent when their first content is drawn.
 * That keeps the tree in reading order, and drops elements that never draw
 * anything, unless they are marked `keep` (table rows and cells, which must
 * stay so every row has a cell per column): see attachKept.
 */

export type AttributeValue = string | number | number[] | { name: string } | Array<{ ref: StructElem }>;

export type StructKid =
  | StructElem
  | { type: "mcid"; page: number; mcid: number }
  | { type: "annot"; page: number; ref: unknown };

export class StructElem {
  kids: StructKid[] = [];
  attached = false;
  /** Joins the tree even if it draws nothing, once its parent is in the tree. */
  keep = false;
  /** Child elements in the order they were created (document order). */
  readonly declared: StructElem[] = [];
  lang?: string;
  alt?: string;
  actualText?: string;
  /** Element ID (used by TH, referenced by TD Headers). */
  id?: string;
  /** Attribute dictionaries by owner (List, Table, Layout). */
  attributes: Record<string, Record<string, AttributeValue>> = {};
  /** For Figure and Form: the drawn bounding box, PDF points [x0 y0 x1 y1] per page. */
  bbox?: { page: number; box: [number, number, number, number] };
  /** First page with content (the element's /Pg). */
  page?: number;

  constructor(
    public role: string,
    public parent?: StructElem,
  ) {
    parent?.declared.push(this);
  }

  child(role: string) {
    return new StructElem(role, this);
  }

  setAttribute(owner: string, key: string, value: AttributeValue) {
    (this.attributes[owner] ??= {})[key] = value;
    return this;
  }
}

/** Adds the element (and any ancestors not yet in the tree) in reading order. */
export function attach(elem: StructElem) {
  if (elem.attached) return;
  elem.attached = true;
  if (elem.parent) {
    attach(elem.parent);
    elem.parent.kids.push(elem);
  }
}

/**
 * Adds every `keep` element that drew nothing (an empty table cell, an empty
 * row) under its attached parent, in document order: before the next sibling
 * that is already in the tree.
 */
export function attachKept(elem: StructElem) {
  elem.declared.forEach((child, index) => {
    if (child.attached || !child.keep) return;
    const next = elem.declared.slice(index + 1).find((sibling) => sibling.attached);
    const at = next ? elem.kids.indexOf(next) : -1;
    if (at >= 0) elem.kids.splice(at, 0, child);
    else elem.kids.push(child);
    child.attached = true;
  });
  for (const kid of elem.kids) if (kid instanceof StructElem) attachKept(kid);
}

export function addContent(elem: StructElem, kid: Exclude<StructKid, StructElem>) {
  attach(elem);
  elem.kids.push(kid);
  elem.page ??= kid.page;
}

export function* walk(elem: StructElem): Generator<StructElem> {
  yield elem;
  for (const kid of elem.kids) if (kid instanceof StructElem) yield* walk(kid);
}
