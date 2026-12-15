import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "ICNA Donor Portal",
    template: "%s · ICNA Donor Portal",
  },
  description: "One donor account for every organization you support: give, track your giving, download tax receipts, join events and volunteer.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" />
        <meta name="theme-color" content="#137a43" />
      </head>
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
