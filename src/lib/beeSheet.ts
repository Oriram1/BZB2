/** One short scene, drawn as a sheet of equal cells read left to right, top to bottom. */
export type BeeSheet = { url: string; columns: number; frames: number; width: number; height: number };

/** Fetches the sheet ahead of the moment it is needed. */
export const preloadBeeSheet = (sheet: BeeSheet) => { new Image().src = sheet.url; };
