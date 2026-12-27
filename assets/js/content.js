/* =========================================================
   Coffee The Muse — yönetim uygulamasından yayınlanan içerik
   Hero, hikâye, galeri, duyuru şeridi, SEO ve bakım modu.
   Yayınlanmış kayıt yoksa HTML'deki varsayılan içerik aynen kalır.
   ========================================================= */
(() => {
  "use strict";

  const load = window.MUSE_CONTENT;
  if (!load) return;

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));
  const text = (value) => String(value ?? "").trim();

  // Yalnızca https adresleri ve sitenin kendi dosyaları kabul edilir.
  const mediaUrl = (value) => (/^(https:\/\/|assets\/)[^\s"'<>]+$/.test(text(value)) ? text(value) : "");
  const linkUrl = (value) => (/^(https:\/\/|tel:|mailto:|#|[a-z0-9-]+\.html)/i.test(text(value)) ? text(value) : "");
  const isVideo = (url) => /\.mp4(\?|$)/i.test(url);

  const setText = (node, value) => {
    if (node && text(value)) node.textContent = text(value);
  };

  // "Her şey bir *çekirdekle* başlar." → yıldızlar arası vurgulanır, satır sonu korunur.
  const setTitle = (node, value) => {
    if (!node || !text(value)) return;
    node.replaceChildren();
    text(value).split(/(\*[^*]+\*|\n)/).forEach((part) => {
      if (!part) return;
      if (part === "\n") node.append(document.createElement("br"));
      else if (/^\*[^*]+\*$/.test(part)) {
        const em = document.createElement("em");
        em.textContent = part.slice(1, -1);
        node.append(em);
      } else node.append(part);
    });
  };

  const setImage = (img, url) => {
    if (!img || !url || img.getAttribute("src") === url) return;
    img.removeAttribute("srcset");
    img.removeAttribute("sizes");
    img.src = url;
  };

  const applyHero = (hero) => {
    const root = $(".hero");
    if (!hero || !root) return;
    setText($(".hero__eyebrow > span:last-child", root), hero.eyebrow);
    const lines = $$(".hero__line-inner", root);
    setText(lines[0], hero.line1);
    setText(lines[1], hero.line2);
    setText($(".hero__lead", root), hero.subtitle);
    setText($(".preloader__tagline"), hero.loadingText);

    const poster = mediaUrl(hero.poster);
    const video = $("#hero-video");
    setImage($(".hero__poster", root), poster);
    if (video && poster) video.poster = poster;

    const source = video && $("source", video);
    const url = mediaUrl(hero.video);
    if (source && url && source.dataset.src !== url) {
      source.dataset.src = url;
      if (source.src) {
        source.src = url;
        video.load();
      }
    }
  };

  const applyStory = (story) => {
    const nodes = $$(".story__scene");
    const scenes = Array.isArray(story?.scenes) ? story.scenes : [];
    const transcript = $$(".transcript__list > li");
    nodes.forEach((node, index) => {
      const scene = scenes[index];
      if (!scene) return;
      const kicker = $(".story__kicker", node);
      if (kicker?.lastChild && text(scene.kicker)) kicker.lastChild.textContent = ` ${text(scene.kicker)}`;
      setTitle($(".story__title", node), scene.title);
      setText($(".story__desc", node), scene.text);
      const media = mediaUrl(scene.media);
      if (media && !isVideo(media)) setImage($(".story__image", node), media);

      const href = linkUrl(scene.ctaLink);
      if (text(scene.ctaText) && href) {
        let actions = $(".story__actions", node);
        if (!actions) {
          actions = document.createElement("div");
          actions.className = "story__actions";
          $(".story__content", node)?.append(actions);
        }
        const link = $("a", actions) || actions.appendChild(document.createElement("a"));
        link.className = "btn btn--light";
        link.href = href;
        link.textContent = text(scene.ctaText);
      }

      const item = transcript[index];
      if (item) {
        setText($("h3", item), scene.kicker);
        const plain = [text(scene.title).replace(/\*/g, "").replace(/\n/g, " "), text(scene.text)].filter(Boolean).join(" ");
        setText($("p", item), plain);
      }
    });
  };

  const applyGallery = (gallery) => {
    const grid = $(".gallery__grid");
    const items = (Array.isArray(gallery?.items) ? gallery.items : []).filter((item) => item?.visible !== false && mediaUrl(item?.src));
    if (!grid || !items.length) return;
    grid.replaceChildren(
      ...items.map((item, index) => {
        const src = mediaUrl(item.src);
        const local = src.startsWith("assets/img/800/");
        const full = local ? src.replace("/800/", "/1400/") : src;
        const caption = text(item.caption);
        const button = document.createElement("button");
        button.type = "button";
        // 4 sütunlu ızgarada boşluk kalmasın: ilk kare 4, geniş son kare 4 hücre kaplar.
        const wide = index === items.length - 1 && items.length > 1 && items.length % 4 === 2;
        button.className = `gallery__item${index === 0 ? " gallery__item--hero" : wide ? " gallery__item--wide" : ""}`;
        button.dataset.full = full;
        button.dataset.caption = caption || text(item.alt);
        button.setAttribute("aria-label", `${caption || text(item.alt) || "Galeri"} fotoğrafını büyüt`);
        const img = document.createElement("img");
        img.alt = text(item.alt);
        img.loading = "lazy";
        img.decoding = "async";
        if (local) {
          img.srcset = `${src} 800w, ${full} 1400w`;
          img.sizes = index === 0 ? "(min-width: 900px) 50vw, 100vw" : "(min-width: 900px) 25vw, 50vw";
        }
        img.src = src;
        button.append(img);
        if (caption) {
          const label = document.createElement("span");
          label.className = "gallery__caption";
          label.textContent = `${caption} `;
          const plus = document.createElement("span");
          plus.setAttribute("aria-hidden", "true");
          plus.textContent = "+";
          label.append(plus);
          button.append(label);
        }
        return button;
      })
    );
    document.dispatchEvent(new CustomEvent("muse:gallery-ready"));
  };

  const applySeo = (seo) => {
    if (!seo || !$(".hero")) return; // yalnızca ana sayfa
    const title = text(seo.title);
    const description = text(seo.description);
    if (title) document.title = title;
    if (description) $('meta[name="description"]')?.setAttribute("content", description);
  };

  const applyBanner = (items) => {
    const header = $(".site-header");
    const active = items.filter((item) => item.banner);
    if (!header || !active.length) return;
    const banner = document.createElement("div");
    banner.className = "site-banner";
    banner.setAttribute("role", "note");
    banner.textContent = active.map((item) => [text(item.title), text(item.text)].filter(Boolean).join(": ")).join("  ·  ");
    header.after(banner);
    window.dispatchEvent(new Event("resize")); // şerit yüksekliği yeniden hesaplanır
  };

  const applyMaintenance = (maintenance) => {
    if (maintenance?.enabled !== true) return;
    const screen = document.createElement("div");
    screen.className = "site-maintenance";
    screen.setAttribute("role", "alertdialog");
    screen.setAttribute("aria-label", "Bakım modu");
    screen.innerHTML = '<img src="assets/img/logo.webp" width="220" height="221" alt="Coffee The Muse"><h1>Kısa bir mola veriyoruz ☕</h1><p>Sitemizi yeniliyoruz, birazdan buradayız.</p>';
    Array.from(document.body.children).forEach((node) => { node.inert = true; });
    document.body.append(screen);
    document.documentElement.classList.add("is-maintenance");
    window.lenis?.stop();
  };

  load("maintenance").then(applyMaintenance);
  window.MUSE_ANNOUNCEMENTS().then(applyBanner);
  if ($(".hero")) {
    load("hero").then(applyHero);
    load("story").then(applyStory);
    load("gallery").then(applyGallery);
    load("seo").then(applySeo);
  }
})();
