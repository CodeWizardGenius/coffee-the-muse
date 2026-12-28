/** Panoya kopyalar; pano izni yoksa eski yöntemi dener. */
export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* aşağıda */ }
  const box = Object.assign(document.createElement("textarea"), { value: text });
  box.style.position = "fixed"; box.style.opacity = "0";
  document.body.append(box); box.select();
  const ok = document.execCommand("copy");
  box.remove();
  return ok;
}
