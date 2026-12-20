/**
 * One message, both languages side by side — so a string can't exist in
 * English without an Arabic counterpart, and a translator sees the English
 * next to the Arabic they are editing.
 *
 * Placeholders are written `{name}`. Arabic is written for the patient site in
 * clear Modern Standard Arabic with a warm, plain tone (the WhatsApp assistant
 * uses Kuwaiti dialect; a website reads better in standard Arabic).
 */
export type Message = { en: string; ar: string };

export function defineMessages<T extends Record<string, Message>>(messages: T): T {
  return messages;
}
