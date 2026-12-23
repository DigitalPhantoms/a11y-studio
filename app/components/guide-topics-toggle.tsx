"use client";

import { useState } from "react";

/** Opens or closes every collapsible topic on the page, for reading straight through or printing. */
export default function GuideTopicsToggle() {
  const [open, setOpen] = useState(false);

  function toggleAll() {
    for (const topic of document.querySelectorAll<HTMLDetailsElement>("details.guide-topic")) {
      topic.open = !open;
    }
    setOpen(!open);
  }

  return (
    <button className="button button-secondary button-small guide-toggle" onClick={toggleAll} type="button">
      {open ? "Close all topics" : "Open all topics"}
    </button>
  );
}
