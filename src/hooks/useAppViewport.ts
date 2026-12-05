/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from "react";

const read = () =>
  typeof window === "undefined" ? { width: 0, height: 0 } : { width: window.innerWidth, height: window.innerHeight };

/** Live browser viewport size, for the rare layout decision that has to be
 * made in JS. It matches the Tailwind breakpoints (sm/md/lg/xl/2xl/3xl),
 * which are plain viewport media queries. Prefer CSS classes where possible. */
export function useAppViewport(): { width: number; height: number } {
  const [size, setSize] = useState(read);

  useEffect(() => {
    const update = () => {
      const next = read();
      setSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  return size;
}

export default useAppViewport;
