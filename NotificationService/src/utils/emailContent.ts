const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (character) => entities[character] ?? character);

export const emailContent = (name: string, title: string, body: string) => ({
  subject: title,
  text: `Hello ${name},\n\n${body}\n\nMunchMap`,
  html: `<p>Hello ${escapeHtml(name)},</p><p>${escapeHtml(body)}</p><p>MunchMap</p>`,
});
