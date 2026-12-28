/** Offers a generated file. On claude.ai the page is sandboxed, so the host's download capability is used there. */
type Downloads = { save: (f: { filename: string; data: Blob | string }) => Promise<unknown> }

export async function saveFile(filename: string, data: Blob | string, type = 'text/csv;charset=utf-8'): Promise<'saved' | 'unavailable' | 'declined'> {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data
  if (window.claude?.use) {
    const downloads = (await window.claude.use('downloads')) as Downloads | null
    if (!downloads) return 'unavailable'
    try {
      await downloads.save({ filename, data: blob })
      return 'saved'
    } catch {
      return 'declined'
    }
  }
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: filename })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return 'saved'
}
