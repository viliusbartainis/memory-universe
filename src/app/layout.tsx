import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Memory Universe",
  description: "Your personal AI memory — every star is a piece of your knowledge.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#04030a", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
