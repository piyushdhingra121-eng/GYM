import type { Metadata, Viewport } from "next";
import "./globals.css";
import { BRAND } from "@backend/types";

export const metadata: Metadata = {
  title: { default: `${BRAND.name} — gym & studio management`, template: `%s · ${BRAND.name}` },
  description: "Members, memberships, follow-ups and revenue for your gym, on desktop and phone.",
  applicationName: BRAND.name,
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1020" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        {children}
      </body>
    </html>
  );
}
