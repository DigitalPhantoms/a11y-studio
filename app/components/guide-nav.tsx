"use client";

import { useEffect, useState } from "react";
import type { GuideSection } from "./guide";

/** How far down the window a section's top must reach to count as the one being read. */
const READING_LINE_PX = 140;

/** A guide page's contents, marking the section on screen. */
export default function GuideNav({ sections }: { sections: GuideSection[] }) {
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const { scrollHeight, clientHeight } = document.documentElement;
      const scrollable = scrollHeight > clientHeight + 4;
      // The last sections may be too short to ever reach the reading line.
      if (scrollable && window.scrollY + clientHeight >= scrollHeight - 4) {
        setCurrent(sections[sections.length - 1]?.id ?? null);
        return;
      }
      const passed = sections.filter(({ id }) => {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        return top !== undefined && top <= READING_LINE_PX;
      });
      setCurrent(passed[passed.length - 1]?.id ?? null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [sections]);

  return (
    <nav aria-labelledby="guide-nav-title" className="guide-nav">
      <h2 id="guide-nav-title">On This Page</h2>
      <ol>
        {sections.map(({ id, label }) => (
          <li key={id}>
            <a aria-current={current === id ? "location" : undefined} href={`#${id}`}>
              {label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
