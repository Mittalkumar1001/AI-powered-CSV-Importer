import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CRM AI Lead Cleaner & Normalizer",
  description: "Upload lead CSVs and use Gemini AI to clean, normalize, and map records accurately into CRM ready format.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="dark">
      <body>{children}</body>
    </html>
  );
}
