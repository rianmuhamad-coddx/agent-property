import { forwardRef, type AnchorHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

// =============================================================
// Plain `<a>` wrapper used by `app/dashboard/skills/[id]/page.tsx`
// in places where the surrounding card stack is fully
// server-rendered and we don't need Next's prefetching. Falls
// back to native browser navigation.
// =============================================================

export type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  className?: string;
};

export const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link(
  { href, className, children, ...rest },
  ref,
) {
  return (
    <a
      ref={ref}
      href={href}
      className={cn("cursor-pointer", className)}
      {...rest}
    >
      {children}
    </a>
  );
});
