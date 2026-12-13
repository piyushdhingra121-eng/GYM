import { brandIcon } from "@/lib/brand-icon";

// Browser-tab icon (Next.js adds the <link rel="icon"> tag automatically).
export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return brandIcon(size.width);
}
