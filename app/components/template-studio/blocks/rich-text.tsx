"use client";
import dynamic from "next/dynamic";

export const RichTextEditor = dynamic(() => import("../../rich-text-editor"), {
  ssr: false,
  loading: () => (
    <div className="rich-text-editor rich-text-editor-loading" aria-hidden="true" />
  ),
});