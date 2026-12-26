import { minidenticon } from "minidenticons";

export function identicon(seed: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(minidenticon(seed))}`;
}
