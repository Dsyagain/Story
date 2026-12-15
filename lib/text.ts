export const TITLE_MAX = 30;
export const BODY_MAX = 300;
export const STORY_CAP = 30;
export const NAME_MAX = 40;

export function countChars(value: string): number {
  return Array.from(value).length;
}

function stripControls(value: string, allowNewlines: boolean): string {
  return Array.from(value)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      if (allowNewlines && (code === 0x0a || code === 0x09)) return true;
      return code >= 0x20 && code !== 0x7f;
    })
    .join("");
}

export function cleanName(value: unknown): string {
  if (typeof value !== "string") return "";
  const collapsed = value.replace(/\s+/g, " ").trim();
  return Array.from(stripControls(collapsed, false)).slice(0, NAME_MAX).join("");
}

export function cleanTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const title = stripControls(value.replace(/\s+/g, " ").trim(), false);
  const count = countChars(title);
  if (count < 1 || count > TITLE_MAX) return null;
  return title;
}

export function cleanBody(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const body = stripControls(normalized, true).trim();
  const count = countChars(body);
  if (count < 1 || count > BODY_MAX) return null;
  return body;
}

export function clampChars(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length <= max ? value : chars.slice(0, max).join("");
}
