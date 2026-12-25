import { api, errorText } from "../api/client";
import { ask } from "./dialog";

/** Silmeden önce Çöp Kutusu'na yazar. Yazılamazsa sorar; false dönerse silmeyin. */
export async function toTrash(collection: string, label: string, payload: unknown) {
  try { await api.trashAdd(collection, label, payload); return true; }
  catch (e) { return ask(`Çöp Kutusu'na yazılamadı: ${errorText(e)}\n\nYine de silinsin mi? Sonra geri alınamaz.`, "Yine de sil"); }
}
