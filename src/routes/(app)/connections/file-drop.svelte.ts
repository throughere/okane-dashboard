const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");

class FileDrop {
  over = $state<string | null>(null);

  target(id: string, onfiles: (files: File[]) => void) {
    return {
      ondragover: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer!.dropEffect = "copy";
        this.over = id;
      },
      ondragleave: (e: DragEvent) => {
        if (!(e.currentTarget as Element).contains(e.relatedTarget as Node | null)) this.over = null;
      },
      ondrop: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        const files = [...e.dataTransfer!.files];
        this.over = null;
        if (files.length) onfiles(files);
      },
    };
  }

  page = {
    ondragover: (e: DragEvent) => {
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "none";
    },
    ondragleave: (e: DragEvent) => {
      if (!e.relatedTarget) this.over = null;
    },
    ondrop: (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
      this.over = null;
    },
  };
}

export const fileDrop = new FileDrop();
