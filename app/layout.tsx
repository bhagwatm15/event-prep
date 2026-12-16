import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Event Prep",
  description: "Walk into any event prepared. A friendly one-page brief where every fact links to its source.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
