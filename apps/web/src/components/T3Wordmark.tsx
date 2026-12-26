import type { SVGProps } from "react";

/** Rain Code's droplet mark. fork/brand.mjs copies it over the T3 wordmark at build time. */
export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 20 26" xmlns="http://www.w3.org/2000/svg">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M10 0C12.2 4.6 20 10.2 20 16.2A10 9.8 0 0 1 0 16.2C0 10.2 7.8 4.6 10 0ZM5.2 12.4L8.6 16L5.2 19.6L6.8 21.1L11.6 16L6.8 10.9ZM11.4 19.1V21.2H15.4V19.1Z"
        fill="currentColor"
      />
    </svg>
  );
}
