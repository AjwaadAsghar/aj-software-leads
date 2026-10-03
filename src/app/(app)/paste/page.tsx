import type { Metadata } from "next";
import { PasteView } from "@/components/import/paste-view";

export const metadata: Metadata = { title: "Paste and extract" };

export default function PastePage() {
  return <PasteView />;
}
