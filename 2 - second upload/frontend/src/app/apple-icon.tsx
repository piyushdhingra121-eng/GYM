import { brandIcon } from "@/lib/brand-icon";

// Icon iPhones use when someone bookmarks the site (Next.js adds the <link rel="apple-touch-icon"> tag).
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return brandIcon(size.width, true);
}
