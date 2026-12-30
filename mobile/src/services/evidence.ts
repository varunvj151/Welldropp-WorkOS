// Some pickers omit byte counts. The server always validates actual content.
export function validateSelection(existing: number, sizes: (number | undefined)[]) {
  if (existing + sizes.length > 20) throw new Error('Attach up to 20 files per submission.');
  if (sizes.some(size => size !== undefined && size > 8 * 1024 * 1024)) {
    throw new Error('Choose files of 8 MB or less.');
  }
}
