/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from "react";
import { APP_VIEWPORT_EVENT, getAppViewport } from "../utils/autoZoom";

/** Live viewport width/height as the app's layout sees it, i.e. after the
 * app-wide CSS zoom (see autoZoom.ts). Use this instead of
 * window.innerWidth or matchMedia("(min-width: …)") for layout decisions,
 * so JS agrees with the `sm:`/`md:`/`lg:` … classes in the same render. */
export function useAppViewport(): { width: number; height: number } {
  const [size, setSize] = useState(getAppViewport);

  useEffect(() => {
    const update = () => {
      const next = getAppViewport();
      setSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener(APP_VIEWPORT_EVENT, update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener(APP_VIEWPORT_EVENT, update);
    };
  }, []);

  return size;
}

export default useAppViewport;
