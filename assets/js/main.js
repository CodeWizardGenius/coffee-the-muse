(() => {
  "use strict";

  const documentElement = document.documentElement;
  const body = document.body;
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hasGSAP = Boolean(window.gsap);
  const hasScrollTrigger = Boolean(window.ScrollTrigger);
  const hasLenis = Boolean(window.Lenis);

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
  const pad = (value) => String(value).padStart(2, "0");

  documentElement.classList.add("js");
  documentElement.classList.toggle("no-gsap", !hasGSAP);

  /* -------------------------------------------------------
     Preloader
     ------------------------------------------------------- */
  const preloader = $("#preloader");
  let preloaderDismissed = false;

  const removePreloader = () => {
    if (preloader?.isConnected) preloader.remove();
  };

  const dismissPreloader = () => {
    if (preloaderDismissed) return;
    preloaderDismissed = true;

    body.classList.add("is-loaded");
    documentElement.classList.add("is-loaded");
    preloader?.classList.add("is-hidden");
    preloader?.setAttribute("aria-hidden", "true");

    // Soluk bir kalıntı bırakmadan DOM'dan tamamen kaldır.
    preloader?.addEventListener("transitionend", removePreloader, { once: true });
    window.setTimeout(removePreloader, 720);
  };

  // Preloader'ı hemen kaldır ama hero animasyonları için is-loaded sınıfını ver.
  const skipPreloader = () => {
    if (preloaderDismissed) return;
    preloaderDismissed = true;
    body.classList.add("is-loaded");
    documentElement.classList.add("is-loaded");
    preloader?.remove();
  };

  if (preloader) {
    let alreadyVisited = false;
    try {
      alreadyVisited = sessionStorage.getItem("muse-preloader-seen") === "1";
    } catch (error) {
      alreadyVisited = false;
    }

    // Azaltılmış hareket veya aynı oturumdaki tekrar ziyaret: preloader görünmesin.
    if (prefersReducedMotion || alreadyVisited) {
      skipPreloader();
    } else {
      try {
        sessionStorage.setItem("muse-preloader-seen", "1");
      } catch (error) {
        /* gizli mod: sorun değil */
      }

      const startedAt = performance.now();
      const minimumVisibleTime = 300;

      const finishLoading = () => {
        const elapsed = performance.now() - startedAt;
        window.setTimeout(dismissPreloader, Math.max(0, minimumVisibleTime - elapsed));
      };

      if (document.readyState === "complete") {
        finishLoading();
      } else {
        window.addEventListener("load", finishLoading, { once: true });
      }

      // Bağlantı yavaşsa kullanıcıyı bekletme.
      window.setTimeout(dismissPreloader, 900);
    }
  } else {
    body.classList.add("is-loaded");
  }

  /* -------------------------------------------------------
     Header state
     ------------------------------------------------------- */
  const header = $("#site-header");
  const scrollState = { ticking: false };

  const updateHeader = () => {
    header?.classList.toggle("is-scrolled", window.scrollY > 36);
  };

  /* -------------------------------------------------------
     Fullscreen menu
     ------------------------------------------------------- */
  const menuToggle = $("#menu-toggle");
  const menuClose = $("#nav-close");
  const navOverlay = $("#nav-overlay");
  const headerActions = $(".header__actions");
  const overlayLinks = $$("[data-overlay-link]");
  let lastFocusedElement = null;
  let isNavOpen = false;

  const getFocusableInOverlay = () => {
    if (!navOverlay) return [];
    return $$(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      navOverlay
    ).filter((element) => element.offsetParent !== null);
  };

  const setMenuLabel = (open) => {
    if (!menuToggle) return;
    menuToggle.setAttribute("aria-expanded", String(open));
    menuToggle.setAttribute("aria-label", open ? "Menüyü kapat" : "Menüyü aç");
    const label = $(".menu-toggle__label", menuToggle);
    if (label) label.textContent = open ? "Kapat" : "Menü";
  };

  const openNav = () => {
    if (!navOverlay || !menuToggle || isNavOpen) return;
    isNavOpen = true;
    lastFocusedElement = document.activeElement;
    navOverlay.inert = false;
    if (headerActions) headerActions.inert = true;
    body.classList.add("nav-open");
    navOverlay.classList.add("is-open");
    navOverlay.setAttribute("aria-hidden", "false");
    setMenuLabel(true);
    window.lenis?.stop();

    window.setTimeout(() => {
      const closeButton = $(".nav-overlay__close", navOverlay);
      closeButton?.focus({ preventScroll: true });
    }, 220);
  };

  const closeNav = (restoreFocus = true) => {
    if (!navOverlay || !menuToggle || !isNavOpen) return;
    isNavOpen = false;
    body.classList.remove("nav-open");
    navOverlay.classList.remove("is-open");
    navOverlay.setAttribute("aria-hidden", "true");
    navOverlay.inert = true;
    if (headerActions) headerActions.inert = false;
    setMenuLabel(false);
    window.lenis?.start();

    if (restoreFocus) {
      const focusTarget = menuToggle || lastFocusedElement;
      focusTarget?.focus({ preventScroll: true });
    }
  };

  menuToggle?.addEventListener("click", () => {
    if (isNavOpen) closeNav();
    else openNav();
  });

  menuClose?.addEventListener("click", () => closeNav());

  overlayLinks.forEach((link) => {
    link.addEventListener("click", () => closeNav(false));
  });

  document.addEventListener("keydown", (event) => {
    if (!isNavOpen) return;

    if (event.key === "Escape") {
      event.preventDefault();
      closeNav();
      return;
    }

    if (event.key !== "Tab") return;

    const focusable = getFocusableInOverlay();
    if (!focusable.length) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 1024 && isNavOpen) closeNav(false);
  });

  /* -------------------------------------------------------
     Hero video + fallback
     ------------------------------------------------------- */
  const hero = $(".hero");
  const heroVideo = $("#hero-video");
  const videoRetry = $("#video-retry");
  const videoSource = heroVideo ? $("source", heroVideo) : null;
  let videoObserver = null;

  const showVideoFallback = () => {
    heroVideo?.classList.remove("is-ready");
    if (videoRetry) videoRetry.hidden = false;
  };

  const hideVideoFallback = () => {
    if (videoRetry) videoRetry.hidden = true;
  };

  const attemptVideoPlayback = () => {
    if (!heroVideo || prefersReducedMotion) return;
    const playPromise = heroVideo.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        // Autoplay might be refused, but the poster stays visible. We do not
        // surface an error unless the media itself failed.
      });
    }
  };

  const loadHeroVideo = () => {
    if (!heroVideo || prefersReducedMotion || navigator.onLine === false) return;

    if (videoSource && !videoSource.src) {
      const dataSrc = videoSource.dataset.src;
      if (!dataSrc) return;
      videoSource.src = dataSrc;
    }

    if (heroVideo.readyState === 0) heroVideo.load();
    attemptVideoPlayback();
  };

  const scheduleHeroVideo = () => {
    if (!heroVideo || prefersReducedMotion) return;
    if (navigator.onLine === false) return;

    const connection = navigator.connection;
    if (connection?.saveData) return;
    if (connection?.effectiveType && /(^|-)2g$/.test(connection.effectiveType)) return;

    const start = () => window.setTimeout(loadHeroVideo, 350);
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(start, { timeout: 2500 });
    } else {
      window.setTimeout(start, 1200);
    }
  };

  if (heroVideo) {
    heroVideo.addEventListener("canplay", () => {
      heroVideo.classList.add("is-ready");
      hideVideoFallback();
    });

    heroVideo.addEventListener("playing", () => {
      heroVideo.classList.add("is-ready");
      hideVideoFallback();
    });

    heroVideo.addEventListener("error", showVideoFallback);

    videoSource?.addEventListener("error", showVideoFallback);

    if (prefersReducedMotion) {
      heroVideo.removeAttribute("autoplay");
      heroVideo.pause();
      showVideoFallback();
      if (videoRetry) videoRetry.hidden = true;
    } else {
      scheduleHeroVideo();
      document.addEventListener("pointerdown", loadHeroVideo, { once: true });
    }

    videoRetry?.addEventListener("click", () => {
      if (!heroVideo) return;
      hideVideoFallback();
      loadHeroVideo();

      window.setTimeout(() => {
        if (heroVideo.readyState < 2) showVideoFallback();
      }, 4500);
    });

    if ("IntersectionObserver" in window && !prefersReducedMotion) {
      videoObserver = new IntersectionObserver(
        ([entry]) => {
          if (!heroVideo) return;
          if (entry.isIntersecting) {
            attemptVideoPlayback();
          } else if (!heroVideo.paused) {
            heroVideo.pause();
          }
        },
        { threshold: 0.02 }
      );
      if (hero) videoObserver.observe(hero);
    }
  }

  /* -------------------------------------------------------
     Lenis smooth scrolling + GSAP integration
     ------------------------------------------------------- */
  let lenis = null;

  if (hasLenis && !prefersReducedMotion) {
    lenis = new Lenis({
      duration: 1.12,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      wheelMultiplier: 0.9,
      touchMultiplier: 1.25,
      anchors: false
    });

    window.lenis = lenis;

    if (hasGSAP && hasScrollTrigger) {
      lenis.on("scroll", ScrollTrigger.update);
      gsap.ticker.add((time) => lenis.raf(time * 1000));
      gsap.ticker.lagSmoothing(0);
    } else {
      const raf = (time) => {
        lenis.raf(time);
        requestAnimationFrame(raf);
      };
      requestAnimationFrame(raf);
    }
  }

  /* -------------------------------------------------------
     In-page anchors
     ------------------------------------------------------- */
  document.addEventListener("click", (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;

    const href = link.getAttribute("href");
    if (!href || href === "#") return;

    const target = document.querySelector(href);
    if (!target) return;

    event.preventDefault();

    if (isNavOpen) closeNav(false);

    const isSkipLink = link.classList.contains("skip-link");
    const stickySubnav = $(".menu-categories");
    const statusStrip = $(".status-strip:not([hidden]), .site-closed:not([hidden])");
    const statusOffset = statusStrip ? statusStrip.offsetHeight : 0;
    const headerOffset = header ? header.offsetHeight : 0;
    const stickyOffset = stickySubnav
      ? headerOffset + statusOffset + stickySubnav.offsetHeight + 14
      : headerOffset + statusOffset + 12;

    if (lenis && !isSkipLink) {
      lenis.scrollTo(target, {
        offset: -stickyOffset,
        duration: 1.25,
        onComplete: () => {
          if (!isSkipLink) return;
          target.setAttribute("tabindex", "-1");
          target.focus({ preventScroll: true });
        }
      });
    } else {
      const targetTop = target.getBoundingClientRect().top + window.scrollY - (isSkipLink ? 0 : stickyOffset);
      window.scrollTo({
        top: Math.max(0, targetTop),
        behavior: prefersReducedMotion ? "auto" : "smooth"
      });
    }

    if (isSkipLink) {
      target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    }

    if (history.replaceState) {
      history.replaceState(null, "", href);
    }
  });

  /* -------------------------------------------------------
     Scroll story
     ------------------------------------------------------- */
  const story = $(".story");

  if (story) {
    const scenes = $$(".story__scene", story);
    const currentLabel = $(".story__current", story);
    const topFill = $(".story__topline-fill", story);
    const railFill = $(".story__rail-fill", story);
    const railDots = $$(".story__rail-dot", story);
    let activeScene = -1;

    const setScene = (index) => {
      if (index === activeScene) return;
      activeScene = index;

      scenes.forEach((scene, sceneIndex) => {
        const isActive = sceneIndex === index;
        scene.classList.toggle("is-active", isActive);
        scene.setAttribute("aria-hidden", String(!isActive));
        scene.inert = !isActive;
      });

      if (currentLabel) currentLabel.textContent = pad(index + 1);

      railDots.forEach((dot, dotIndex) => {
        dot.classList.toggle("is-active", dotIndex === index);
      });
    };

    const enableReducedStory = () => {
      scenes.forEach((scene) => {
        scene.classList.add("is-active");
        scene.setAttribute("aria-hidden", "false");
        scene.inert = false;
      });
      if (topFill) topFill.style.transform = "scaleX(1)";
      if (railFill) railFill.style.transform = "scaleY(1)";
    };

    const updateStory = () => {
      if (prefersReducedMotion) {
        if (activeScene !== -1) return;
        activeScene = 0;
        enableReducedStory();
        return;
      }

      const stickyRange = story.offsetHeight - window.innerHeight;
      if (stickyRange <= 0) {
        setScene(0);
        return;
      }

      const progress = clamp(-story.getBoundingClientRect().top / stickyRange, 0, 1);
      const index = Math.min(scenes.length - 1, Math.floor(progress * scenes.length));

      setScene(index);

      if (topFill) topFill.style.transform = `scaleX(${progress})`;
      if (railFill) railFill.style.transform = `scaleY(${progress})`;
    };

    if (prefersReducedMotion) {
      enableReducedStory();
      activeScene = 0;
    } else {
      setScene(0);
      updateStory();
    }

    window.addEventListener("scroll", updateStory, { passive: true });
    window.addEventListener("resize", updateStory);
    window.__updateStory = updateStory;
  }

  /* -------------------------------------------------------
     Section navigation state
     ------------------------------------------------------- */
  const navLinks = $$(".desktop-nav .nav-link");
  // "menu" burada yok: Menü artık ayrı sayfa, "Menüden seçmeler" bölümünde
  // hiçbir üst menü linki aktif olmasın (Ana Sayfa aktif kalır).
  const navSections = ["top", "hakkimizda", "galeri", "ziyaret"]
    .map((id) => document.getElementById(id))
    .filter(Boolean);

  const updateActiveNav = () => {
    if (!navLinks.length || !navSections.length) return;

    const activationLine = window.scrollY + window.innerHeight * 0.38;
    let activeId = navSections[0].id;

    navSections.forEach((section) => {
      if (section.offsetTop <= activationLine) activeId = section.id;
    });

    navLinks.forEach((link) => {
      const isActive = link.dataset.nav === activeId;
      link.classList.toggle("is-active", isActive);
      if (isActive) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  };

  /* -------------------------------------------------------
     Scroll listener: header, story, nav
     ------------------------------------------------------- */
  const onScroll = () => {
    if (scrollState.ticking) return;
    scrollState.ticking = true;

    requestAnimationFrame(() => {
      updateHeader();
      updateActiveNav();
      window.__updateStory?.();
      scrollState.ticking = false;
    });
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  updateHeader();
  updateActiveNav();

  /* -------------------------------------------------------
     GSAP reveals + subtle parallax
     ------------------------------------------------------- */
  if (hasGSAP && hasScrollTrigger && !prefersReducedMotion) {
    gsap.registerPlugin(ScrollTrigger);

    const revealElements = $$("[data-reveal]");
    revealElements.forEach((element) => {
      gsap.fromTo(
        element,
        { autoAlpha: 0, y: 34 },
        {
          autoAlpha: 1,
          y: 0,
          duration: 1,
          ease: "power3.out",
          scrollTrigger: {
            trigger: element,
            start: "top 89%",
            once: true
          }
        }
      );
    });

    const aboutImage = $(".about__image-wrap img");
    if (aboutImage) {
      gsap.fromTo(
        aboutImage,
        { yPercent: -4, scale: 1.07 },
        {
          yPercent: 4,
          scale: 1.07,
          ease: "none",
          scrollTrigger: {
            trigger: ".about__media",
            start: "top bottom",
            end: "bottom top",
            scrub: true
          }
        }
      );
    }

    // Refresh once webfonts and media dimensions are settled.
    window.addEventListener("load", () => ScrollTrigger.refresh(), { once: true });
    window.setTimeout(() => ScrollTrigger.refresh(), 900);
  }

  if (!hasGSAP) {
    $$("[data-reveal]").forEach((element) => {
      element.style.opacity = "1";
      element.style.transform = "none";
    });
  }

  /* -------------------------------------------------------
     Gallery lightbox
     ------------------------------------------------------- */
  const lightbox = $("#lightbox");
  const lightboxImage = $("#lightbox-image");
  const lightboxCaption = $("#lightbox-caption");
  const lightboxClose = $("#lightbox-close");
  const lightboxPrev = $("#lightbox-prev");
  const lightboxNext = $("#lightbox-next");
  let galleryItems = $$(".gallery__item");
  const lightboxPlaceholder =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E";
  let lightboxIndex = 0;
  let lightboxTrigger = null;

  const setLightboxImageSize = () => {
    if (!lightboxImage) return;
    const width = lightboxImage.naturalWidth;
    const height = lightboxImage.naturalHeight;
    if (!width || !height) return;
    // width/height öznitelikleri yer tutucudaki 1×1 değerini ezer; fotoğraf
    // gerçek boyutunda görünür ve maks. yükseklik CSS ile sınırlanır.
    lightboxImage.setAttribute("width", String(width));
    lightboxImage.setAttribute("height", String(height));
  };

  lightboxImage?.addEventListener("load", setLightboxImageSize);

  const showLightboxItem = (index) => {
    if (!lightboxImage || !galleryItems.length) return;
    lightboxIndex = (index + galleryItems.length) % galleryItems.length;
    const item = galleryItems[lightboxIndex];
    const image = $("img", item);
    const full = item.dataset.full || image?.currentSrc || image?.src || "";
    const caption = item.dataset.caption || image?.alt || "";

    if (!full) return;

    lightboxImage.removeAttribute("width");
    lightboxImage.removeAttribute("height");
    lightboxImage.src = full;
    lightboxImage.alt = image?.alt || caption;
    if (lightboxImage.complete) setLightboxImageSize();
    if (lightboxCaption) lightboxCaption.textContent = caption;

    const position = `${lightboxIndex + 1}/${galleryItems.length}`;
    lightboxPrev?.setAttribute("aria-label", `Önceki fotoğraf (${position})`);
    lightboxNext?.setAttribute("aria-label", `Sonraki fotoğraf (${position})`);
  };

  const openLightbox = (index, trigger) => {
    if (!lightbox) return;
    lightboxTrigger = trigger || galleryItems[index] || null;
    showLightboxItem(index);
    body.classList.add("lightbox-open");
    window.lenis?.stop();
    lightbox.showModal();
    lightboxClose?.focus({ preventScroll: true });
  };

  const closeLightbox = () => {
    if (!lightbox?.open) return;
    lightbox.close();
  };

  // Galeri uygulamadan yayınlanınca kareler yeniden çizilir; tıklama ızgaradan dinlenir.
  $(".gallery__grid")?.addEventListener("click", (event) => {
    const item = event.target.closest(".gallery__item");
    if (item) openLightbox(galleryItems.indexOf(item), item);
  });
  document.addEventListener("muse:gallery-ready", () => {
    galleryItems = $$(".gallery__item");
    window.ScrollTrigger?.refresh();
  });

  lightboxClose?.addEventListener("click", closeLightbox);
  lightboxPrev?.addEventListener("click", () => showLightboxItem(lightboxIndex - 1));
  lightboxNext?.addEventListener("click", () => showLightboxItem(lightboxIndex + 1));

  lightbox?.addEventListener("click", (event) => {
    if (event.target === lightbox) closeLightbox();
  });

  lightbox?.addEventListener("close", () => {
    body.classList.remove("lightbox-open");
    window.lenis?.start();
    if (lightboxImage) {
      lightboxImage.src = lightboxPlaceholder;
      lightboxImage.alt = "";
      lightboxImage.setAttribute("width", "1");
      lightboxImage.setAttribute("height", "1");
    }

    // Odak, fotoğrafı açan galeri öğesine döner.
    const target = lightboxTrigger;
    lightboxTrigger = null;
    if (target?.isConnected) {
      requestAnimationFrame(() => target.focus({ preventScroll: true }));
    }
  });

  /* -------------------------------------------------------
     Menu page category navigation active state
     ------------------------------------------------------- */
  // Menü JSON'dan yeniden çizildiğinde linkler ve bölümler değişir; her seferinde yeniden bağlanır.
  if (document.querySelector("[data-category-link]") && "IntersectionObserver" in window) {
    const setActive = (id) => {
      $$("[data-category-link]").forEach((link) => {
        const active = link.getAttribute("href") === `#${id}`;
        link.classList.toggle("is-active", active);
        if (!active) {
          link.removeAttribute("aria-current");
          return;
        }
        link.setAttribute("aria-current", "true");
        // Kategori çoksa çubuk yana kayar: açık olan kategori ortada kalsın.
        const bar = link.parentElement;
        const [linkBox, barBox] = [link.getBoundingClientRect(), bar.getBoundingClientRect()];
        bar.scrollTo({
          left: bar.scrollLeft + linkBox.left - barBox.left - (barBox.width - linkBox.width) / 2,
          behavior: prefersReducedMotion ? "auto" : "smooth"
        });
      });
    };

    const categoryObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActive(entry.target.id);
        });
      },
      { rootMargin: "-30% 0px -55% 0px", threshold: 0 }
    );

    const observeCategories = () => {
      categoryObserver.disconnect();
      $$("[data-category-link]")
        .map((link) => document.getElementById(link.getAttribute("href").slice(1)))
        .filter(Boolean)
        .forEach((category) => categoryObserver.observe(category));
    };

    observeCategories();
    document.addEventListener("muse:menu-ready", observeCategories);
  }

  /* -------------------------------------------------------
     Keyboard: lightbox gezinme, kapatma ve odak tuzağı
     ------------------------------------------------------- */
  document.addEventListener("keydown", (event) => {
    if (!lightbox?.open) return;

    if (event.key === "Escape") {
      event.preventDefault();
      closeLightbox();
      return;
    }

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      showLightboxItem(lightboxIndex - 1);
      return;
    }

    if (event.key === "ArrowRight") {
      event.preventDefault();
      showLightboxItem(lightboxIndex + 1);
      return;
    }

    if (event.key !== "Tab") return;

    const focusable = [lightboxClose, lightboxPrev, lightboxNext].filter(
      (element) => element && element.getClientRects().length > 0
    );
    if (!focusable.length) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  /* -------------------------------------------------------
     Small enhancement: current year in footer, if needed
     ------------------------------------------------------- */
  $$("[data-current-year]").forEach((element) => {
    element.textContent = String(new Date().getFullYear());
  });
})();
