/* =========================================================
   Coffee The Muse — menü sayfası arama ve alerjen filtresi
   ========================================================= */
(() => {
  "use strict";

  const input = document.querySelector("#menu-page-search");
  const status = document.querySelector("#menu-filter-status");
  const clear = document.querySelector("#menu-filter-clear");
  const allergenButtons = Array.from(document.querySelectorAll("[data-exclude-allergen]"));
  const excluded = new Set();
  let query = "";

  if (!input) return;

  const apply = () => {
    const items = Array.from(document.querySelectorAll("[data-menu-full] .menu-item"));
    const normalizedQuery = query.trim().toLocaleLowerCase("tr");
    let visible = 0;
    let unknown = 0;

    items.forEach((item) => {
      const category = item.closest(".menu-category");
      const categoryName = category?.querySelector("h2")?.textContent || "";
      const haystack = `${item.textContent} ${categoryName}`.toLocaleLowerCase("tr");
      const allergens = (item.dataset.allergens || "").split(/\s+/).filter(Boolean);
      const matchesQuery = !normalizedQuery || haystack.includes(normalizedQuery);
      // Alerjeni girilmemiş ürün "içermiyor" sayılmaz: süzgeç açıkken gösterilmez, sayısı yazılır.
      const isUnknown = excluded.size > 0 && item.hasAttribute("data-allergens-unknown");
      if (isUnknown && matchesQuery) unknown += 1;
      const matchesAllergens = !isUnknown && !allergens.some((allergen) => excluded.has(allergen));
      const show = matchesQuery && matchesAllergens;

      item.hidden = !show;
      if (show) visible += 1;
    });

    document.querySelectorAll("[data-menu-full] .menu-category").forEach((category) => {
      const hasVisible = Array.from(category.querySelectorAll(".menu-item")).some((item) => !item.hidden);
      category.hidden = !hasVisible;
    });

    const filtering = Boolean(normalizedQuery) || excluded.size > 0;
    if (clear) clear.hidden = !filtering;
    if (status) {
      if (!filtering) status.textContent = "";
      else {
        status.textContent = [
          visible ? `${visible} ürün gösteriliyor.` : "Bu filtrede ürün bulunamadı.",
          unknown ? `Alerjen bilgisi girilmemiş ${unknown} ürün gizlendi; bunlar için personelimize sorun.` : ""
        ].filter(Boolean).join(" ");
      }
    }

    allergenButtons.forEach((button) => {
      button.setAttribute("aria-pressed", String(excluded.has(button.dataset.excludeAllergen)));
    });
  };

  input.addEventListener("input", () => {
    query = input.value;
    apply();
  });

  allergenButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const allergen = button.dataset.excludeAllergen;
      if (excluded.has(allergen)) excluded.delete(allergen);
      else excluded.add(allergen);
      apply();
    });
  });

  clear?.addEventListener("click", () => {
    query = "";
    input.value = "";
    excluded.clear();
    apply();
    input.focus();
  });

  document.addEventListener("muse:menu-ready", apply);
  apply();
})();
