import type { Metadata } from "next";
import PdfAudit from "../components/pdf-audit";

export const metadata: Metadata = {
  title: "Audit an Existing PDF",
  description:
    "Check an existing PDF's tags, image descriptions, language and title, with a text preview of what a screen reader would read.",
};

export default function AuditPdfPage() {
  return <PdfAudit />;
}
