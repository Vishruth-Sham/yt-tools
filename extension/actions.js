// Helpers shared by the popup and the transcript tab.

export function flash(button, text) {
  const original = button.textContent;
  button.textContent = text;
  setTimeout(() => (button.textContent = original), 1500);
}

// The popup stores the fetched video here so the transcript tab can render it.
export const videoKey = (id) => `video:${id}`;
export const summaryKey = (id) => `summary:${id}`;
