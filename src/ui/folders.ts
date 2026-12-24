/* Folders that are dropped on the page. Browsers hand over their files only when they are asked for each folder. */

/** More files than any spectrometer writes for a sample. Somebody dropped a whole drive. */
const MOST = 5000;

/** All dropped files, with the path of those that came in a folder where `webkitRelativePath` would say it. */
export async function filesIn(data: DataTransfer): Promise<File[]> {
  const plain = [...data.files];
  // the list empties as soon as this function waits for something
  const entries = [...data.items].map((i) => (i.kind === "file" ? i.webkitGetAsEntry?.() : null)).filter((e) => e != null);
  if (!entries.some((e) => e.isDirectory)) return plain;
  const out: File[] = [];
  const walk = async (e: FileSystemEntry): Promise<void> => {
    if (out.length > MOST) return;
    if (e.isFile) {
      const file = await new Promise<File | null>((done) => (e as FileSystemFileEntry).file(done, () => done(null)));
      if (!file) return;
      if (e.fullPath.lastIndexOf("/") > 0) Object.defineProperty(file, "webkitRelativePath", { value: e.fullPath.slice(1) });
      out.push(file);
      return;
    }
    const reader = (e as FileSystemDirectoryEntry).createReader();
    // it gives up to a hundred at a time, and none when there are no more
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((done) => reader.readEntries(done, () => done([])));
      if (!some.length) break;
      for (const s of some) if (!s.name.startsWith(".")) await walk(s);
    }
  };
  for (const e of entries) await walk(e);
  return out;
}
