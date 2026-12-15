import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { PanelLeft, PanelRight, ExternalLink, PanelsTopLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { OwnerWindowContext } from "../../lib/ownerWindow";
import { openPanelWindow } from "../../threadPopoutStore";
import { Button } from "../ui/button";
import { PortalContainerContext } from "../ui/portal-container";
import { SharedTooltipProvider } from "../ui/shared-tooltip";
import { usePreviewPanelInlineSize } from "../../hooks/usePreviewPanelInlineSize";
import { RightPanelSheet } from "../RightPanelSheet";
import { RightPanelTabs, type RightPanelTabsProps } from "../RightPanelTabs";

type ChatRightPanelProps = Omit<RightPanelTabsProps, "mode" | "inlineSize" | "maximized"> & {
  readonly sheet: boolean;
  readonly maximized: boolean;
  readonly workspaceLayoutElement: HTMLElement | null;
  readonly widthStorageKey: string;
  readonly sheetAnimationDurationMs: number;
  readonly onCloseSheet: () => void;
};

/**
 * The right panel, inline beside the chat column or as a sheet on narrow
 * layouts. Its width follows a resize drag every frame, so the width state
 * lives here rather than in ChatView.
 */
export function ChatRightPanel(props: ChatRightPanelProps) {
  const {
    sheet,
    workspaceLayoutElement,
    widthStorageKey,
    sheetAnimationDurationMs,
    onCloseSheet,
    maximized,
    layoutControls,
    ...tabs
  } = props;
  const gt = useGT();
  const [left, setLeft] = useLocalStorage("t3code:panel-left", true, Schema.Boolean);
  const [popup, setPopup] = useState<Awaited<ReturnType<typeof openPanelWindow>>>(null);
  const request = useRef<AbortController | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- close the native panel window on unmount
  useEffect(() => () => request.current?.abort(), []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Maximizing from the main title bar brings the panel back into that window.
  useEffect(() => {
    if (maximized) popup?.view.close();
  }, [maximized, popup]);
  const detach = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    try {
      const result = await openPanelWindow(controller.signal);
      if (!result || controller.signal.aborted) {
        request.current = null;
        return;
      }
      result.view.addEventListener(
        "pagehide",
        () => {
          request.current = null;
          setPopup(null);
        },
        { once: true },
      );
      setPopup(result);
    } catch {
      controller.abort();
      request.current = null;
      window.alert(gt`Could not open the panel window. Check your pop-up permissions.`);
    }
  };
  const dockLeft = left && !maximized && !sheet && !popup;
  const dock = dockLeft
    ? workspaceLayoutElement
        ?.closest('[data-slot="sidebar-wrapper"]')
        ?.querySelector<HTMLElement>(":scope > [data-panel-dock]")
    : null;
  const inlineSize = usePreviewPanelInlineSize({
    container: workspaceLayoutElement,
    dockLeft,
    widthStorageKey,
  });
  const move = left ? gt`Move panel right` : gt`Move panel left`;
  const detachLabel = popup ? gt`Reattach panel` : gt`Detach panel`;
  const controls = (
    <div className="flex shrink-0 items-center [-webkit-app-region:no-drag]">
      {!popup && !maximized && (
        <Button
          variant="ghost"
          size="icon-xs"
          title={move}
          aria-label={move}
          onClick={() => setLeft(!left)}
        >
          {left ? <PanelRight /> : <PanelLeft />}
        </Button>
      )}
      {(!maximized || popup) && (
        <Button
          variant="ghost"
          size="icon-xs"
          title={detachLabel}
          aria-label={detachLabel}
          onClick={() => (popup ? popup.view.close() : void detach())}
        >
          {popup ? <PanelsTopLeft /> : <ExternalLink />}
        </Button>
      )}
    </div>
  );
  if (popup) {
    return createPortal(
      <OwnerWindowContext value={popup.view}>
        <PortalContainerContext value={popup.popups}>
          <SharedTooltipProvider>
            <div className="flex h-dvh min-h-0 bg-background text-foreground">
              <RightPanelTabs
                {...tabs}
                mode="inline"
                maximized
                detached
                inlineSize={inlineSize}
                dockControls={controls}
              />
            </div>
          </SharedTooltipProvider>
        </PortalContainerContext>
      </OwnerWindowContext>,
      popup.host,
    );
  }
  if (!sheet) {
    const panel = (
      <RightPanelTabs
        {...tabs}
        mode="inline"
        maximized={maximized}
        inlineSize={inlineSize}
        dockControls={controls}
      />
    );
    return dock ? createPortal(panel, dock) : panel;
  }
  return (
    <RightPanelSheet
      animationDurationMs={sheetAnimationDurationMs}
      open={tabs.open === true}
      onClose={onCloseSheet}
    >
      <RightPanelTabs
        {...tabs}
        mode="sheet"
        inlineSize={inlineSize}
        layoutControls={layoutControls}
      />
    </RightPanelSheet>
  );
}
