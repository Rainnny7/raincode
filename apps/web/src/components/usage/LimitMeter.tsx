/**
 * The thin bar and the percentage that every compact usage limit row is built from.
 *
 * @author Braydon (Rainnny)
 */
import { AlertTriangleIcon, TrendingUpIcon } from "lucide-react";

import { cn } from "../../lib/utils";
import type { LimitReading } from "./limitReading";

/** A limit's bar, with a line where even spending would be. Rows describe it in words. */
export function LimitMeter({
  reading: { displayed, tone, tick },
  size = "thin",
}: {
  readonly reading: Pick<LimitReading, "displayed" | "tone" | "tick">;
  readonly size?: "thin" | "regular";
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative block min-w-0 rounded-full bg-muted-foreground/24 forced-colors:outline",
        size === "thin" ? "h-[3px]" : "h-1",
      )}
    >
      {displayed > 0 ? (
        <span
          className={cn(
            "absolute inset-y-0 start-0 min-w-[3px] rounded-full forced-colors:bg-[Highlight]",
            tone === "error" ? "bg-error" : tone === "warning" ? "bg-warning" : "bg-foreground/72",
          )}
          style={{ width: `${displayed}%` }}
        />
      ) : null}
      {tick !== null ? (
        <span
          className="absolute -inset-y-px w-px bg-foreground forced-colors:border-s"
          style={{ insetInlineStart: `clamp(0px, ${tick}%, calc(100% - 1px))` }}
        />
      ) : null}
    </span>
  );
}

/** A limit's percentage. A low or fast-spending limit adds an icon, so colour is never the only sign. */
export function LimitValue({
  reading: { displayed, tone, ahead },
}: {
  readonly reading: Pick<LimitReading, "displayed" | "tone" | "ahead">;
}) {
  const Icon = tone === "warning" && ahead ? TrendingUpIcon : AlertTriangleIcon;
  return (
    <span
      className={cn(
        "inline-flex items-center justify-end gap-0.5 whitespace-nowrap tabular-nums",
        tone === "error"
          ? "font-semibold text-error-foreground"
          : tone === "warning"
            ? "font-semibold text-warning-foreground"
            : "font-medium text-foreground",
      )}
    >
      {tone ? <Icon aria-hidden className="size-3 shrink-0" /> : null}
      {displayed}%
    </span>
  );
}
