import type { Metadata } from "next";
import { CsvImportView } from "@/components/import/csv-import-view";

export const metadata: Metadata = { title: "Import CSV" };

export default function ImportPage() {
  return <CsvImportView />;
}
