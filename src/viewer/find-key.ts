/**
 * Strg+F: im gezeigten Anhang suchen. Auch wo es nichts zu suchen gibt, bleibt die Taste hier;
 * sonst ginge Thunderbirds Suche hinter dem Overlay auf. Die übrigen Tasten zum Suchen fängt
 * schon das Experiment ab (`viewer-hook.js`).
 */
export const isFindKey = (event: KeyboardEvent): boolean =>
  (event.ctrlKey || event.metaKey) &&
  !event.altKey &&
  !event.shiftKey &&
  event.key.toLowerCase() === 'f'
