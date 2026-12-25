/** Eigene, schlichte Symbole: 16×16, Linien in Textfarbe. Übernommen aus Linus-Mail. */
const PATHS: Record<string, string> = {
  save: 'M2.500 2.500h8.500l2.500 2.500v8.500h-11zM5 2.500V6h5V2.500M5 13.500V9.500h6v4',
  open: 'M2.500 9.500V13.500h11V9.500M8 10.500V2.500M5 5.500l3-3 3 3',
  rotateRight: 'M12.300 4.300A5 5 0 1 0 13 8.700M12.300 1.500v2.800H9.500',
  down: 'M5 6.500 8 9.500l3-3',
  up: 'M5 9.500 8 6.500l3 3',
  search: 'M7 2.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9M10.300 10.300l3.700 3.700',
  print: 'M4.500 6V2.500h7V6M4.500 11.500h-2V6h11v5.500h-2M4.500 9.500h7v4h-7z',
  plus: 'M8 3v10M3 8h10',
  minus: 'M3 8h10',
  close: 'M4 4l8 8M12 4l-8 8',
  info: 'M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2zM8 7.300v3.700M8 5v.2',
  more: 'M3.500 8h.5M8 8h.5M12.500 8h.5',
}

export function Icon({ name }: { name: string }) {
  return (
    <svg class="icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      {(PATHS[name] ?? PATHS.more ?? '').split('|').map((part) => (
        <path key={part} d={part} class="icon-line" />
      ))}
    </svg>
  )
}
