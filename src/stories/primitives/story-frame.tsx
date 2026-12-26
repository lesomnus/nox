import type { ReactNode } from "react";

/** A resizable parent, because primitives respond to their container's width. */
export function Frame({
  width,
  children,
}: {
  width: number;
  children: ReactNode;
}) {
  return (
    <div data-frame="" style={{ width, resize: "horizontal" }}>
      {children}
    </div>
  );
}

export const photo =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><linearGradient id="a" x2="1" y2="1"><stop stop-color="#7c67bc"/><stop offset="1" stop-color="#362a65"/></linearGradient><rect width="320" height="180" fill="url(#a)"/><circle cx="232" cy="62" r="26" fill="#ffd9a0"/><path d="M0 180 96 84l64 60 44-38 116 74Z" fill="#241c46"/></svg>`,
  );
