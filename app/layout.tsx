import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "event-prep",
  description: "One-page event prep briefs, every fact linked to its source.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
