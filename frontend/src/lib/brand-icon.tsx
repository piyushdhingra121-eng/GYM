import { ImageResponse } from "next/og";

/**
 * The site icon: a simple dumbbell mark on the brand colour.
 * `flat` gives a full square without rounded corners, which is what iPhones want for a bookmark icon.
 */
export function brandIcon(size: number, flat = false) {
  const inner = Math.round(size * 0.64);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0f9d8a",
          borderRadius: flat ? 0 : Math.round(size * 0.22),
        }}
      >
        <svg
          width={inner}
          height={inner}
          viewBox="0 0 24 24"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
