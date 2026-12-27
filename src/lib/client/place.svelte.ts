import { tick } from "svelte";
import { snapshot } from "$app/navigation";

export function keepPlace(id: string) {
  let box: HTMLElement | undefined;
  snapshot({
    id,
    capture: () => box?.scrollTop ?? 0,
    restore: async (y) => {
      await tick();
      box?.scrollTo(0, y);
    },
  });
  return (el: HTMLElement) => {
    box = el;
    return () => {
      box = undefined;
    };
  };
}
