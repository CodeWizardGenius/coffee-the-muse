/** Uygulamanın kendi başlık çubuğu: sürüklenir, çift tıklayınca büyür. Küçült/büyüt/kapat düğmelerini
    Windows aynı renkte üstüne çizer (electron/main.cjs > titleBarOverlay). Tarayıcıda görünmez. */
export function TitleBar() {
  if (!(window as any).muse?.titleBar) return null;
  return (
    <div className="title-bar">
      <img src="./logo-mark.svg" alt="" />
      <span>The Muse Yönetim</span>
    </div>
  );
}
