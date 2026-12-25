/**
 * One-click pinning in the sidebar: the hover pin buttons on thread rows and on project and group
 * headings, and the middle-click toggle they share.
 *
 * @author Braydon (Rainnny)
 */
import { useGT } from "gt-react";
import { PinIcon, PinOffIcon } from "lucide-react";
import type { MouseEvent, PointerEvent } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/**
 * Handlers that make a middle-click on a row toggle its pin. A null toggle still swallows the
 * browser's own middle-click actions, so every row behaves alike.
 */
export function sidebarPinMiddleClickHandlers(onToggle: (() => void) | null) {
  // Nested links and fields keep their native middle-click (new tab, paste). Events from portaled
  // menus bubble here through React, so the target must also be inside the row.
  const isRowPress = (event: MouseEvent) =>
    event.button === 1 &&
    event.target instanceof Element &&
    event.currentTarget.contains(event.target) &&
    event.target.closest("a, input, textarea") === null;
  // Cancelling mousedown stops autoscroll; Linux only skips selection paste when mouseup is too.
  const preventNativeAction = (event: MouseEvent) => {
    if (isRowPress(event)) event.preventDefault();
  };
  return {
    onMouseDown: preventNativeAction,
    onMouseUp: preventNativeAction,
    onAuxClick: (event: MouseEvent) => {
      if (!isRowPress(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const button = (event.target as Element).closest("button");
      if (button === null || button === event.currentTarget) onToggle?.();
    },
  };
}

/** A thread row's hover control that pins an unpinned thread and unpins a pinned one. */
export function SidebarRowPinButton(props: {
  readonly pinned: boolean;
  readonly onToggle: () => void;
  readonly className: string;
  readonly iconClassName: string;
}) {
  const gt = useGT();
  const label = props.pinned ? gt`Unpin thread` : gt`Pin thread`;
  const Icon = props.pinned ? PinOffIcon : PinIcon;
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={label}
          // The press must not reach the row, where it would start a drag.
          onPointerDown={(event: PointerEvent) => event.stopPropagation()}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            props.onToggle();
          }}
          className={cn(
            "inline-flex cursor-pointer items-center rounded-md bg-transparent px-1.5 text-xs text-muted-foreground hover:text-foreground",
            props.className,
          )}
        />
      }
      label={label}
    >
      <Icon aria-hidden className={props.iconClassName} />
    </SharedTooltipTrigger>
  );
}

/**
 * Keeps a slim or folder row's pin button out of the layout until the row is hovered or the button
 * has keyboard focus, then places it before the row's own hover control.
 */
export const SIDEBAR_SLIM_PIN_CLASS_NAME =
  "pointer-events-none absolute right-0 self-stretch opacity-0 transition-opacity focus-visible:pointer-events-auto focus-visible:static focus-visible:opacity-100 group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:static group-any-hover/sidebar-row:opacity-100";

/** A project or group heading's hover pin button. Touch screens pin from the heading's menu instead. */
export function SidebarHeadingPinButton(props: {
  readonly kind: "project" | "group";
  readonly rowId: string;
  readonly pinned: boolean;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const label =
    props.kind === "group"
      ? props.pinned
        ? gt`Unpin group`
        : gt`Pin group`
      : props.pinned
        ? gt`Unpin project`
        : gt`Pin project`;
  const Icon = props.pinned ? PinOffIcon : PinIcon;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          data-sidebar-action-for={props.rowId}
          size="icon-xs"
          variant="ghost-muted"
          aria-label={label}
          className={
            // A group's menu button always shows when any pointer is touch, leaving no hover state.
            props.kind === "group" ? "any-pointer-coarse:hidden" : "pointer-coarse:hidden"
          }
          onClick={props.onToggle}
        />
      }
      label={label}
    >
      <Icon aria-hidden />
    </SharedTooltipTrigger>
  );
}

/** Room inside a project heading for its pin button, so the button never covers the name. */
export function SidebarProjectPinSpacer() {
  return (
    <span
      aria-hidden
      // The negative margin cancels the flex gap while the spacer is empty.
      className="-ml-2.5 w-0 shrink-0 not-pointer-coarse:group-hover/project-folder:w-6 not-pointer-coarse:group-has-[[data-sidebar-action-for]:focus]/project-folder:w-6"
    />
  );
}

/** Room inside a group heading for its pin button, so the button never covers the pull requests. */
export function SidebarGroupPinSpacer(props: { readonly menuOpen: boolean }) {
  return (
    <span
      aria-hidden
      // The negative margin cancels the flex gap while the spacer is empty.
      className={cn(
        "-ml-2 w-0 shrink-0 not-any-pointer-coarse:group-any-hover/thread-group:w-6 not-any-pointer-coarse:group-has-[[data-sidebar-action-for]:focus-visible]/thread-group:w-6",
        props.menuOpen && "not-any-pointer-coarse:w-6",
      )}
    />
  );
}
