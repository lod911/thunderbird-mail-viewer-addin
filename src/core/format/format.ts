/** Grösse für Menschen: ganze Kilobyte, ab einer Million Megabyte */
export function formatBytes(bytes: number): string {
  return bytes >= 1_000_000
    ? `${(bytes / 1_000_000).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1000))} KB`
}

export function formatDateTime(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  return (
    `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()} ` +
    `${two(date.getHours())}:${two(date.getMinutes())}`
  )
}
