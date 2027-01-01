import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Image } from "lucide-react";
import { useContent } from "../lib/useContent";
import { combine, ContentPage } from "../components/PublishBar";
import { Field, Tabs } from "../components/ui";
import { ImageField } from "../components/ImageField";
import { Thumb } from "../components/Thumb";
import { mediaSrc } from "../api/client";
import { HERO, STORY } from "../lib/siteDefaults";
import type { HeroDoc, Scene, StoryDoc } from "../api/types";

/** Sitedeki gibi: *yıldız arası* italik ve renkli. */
const Title = ({ text }: { text: string }) => <>{text.split("*").map((t, i) => (i % 2 ? <em key={i} className="text-caramel">{t}</em> : t))}</>;

export function HomePage() {
  const hero = useContent<HeroDoc>("hero", HERO);
  const story = useContent<StoryDoc>("story", STORY);
  const [tab, setTab] = useState<"hero" | "story">("hero");
  const [open, setOpen] = useState(0);
  const h = hero.data;
  const setHero = (p: Partial<HeroDoc>) => hero.update((x) => ({ ...x, ...p }));
  // Sitede beş sabit sahne var; eksik sahneler sitedeki metinle tamamlanır.
  const scenes = STORY.scenes.map((s, i) => story.data.scenes[i] ?? s);
  const setScene = (i: number, p: Partial<Scene>) => story.update((x) => ({ scenes: STORY.scenes.map((s, n) => ({ ...(x.scenes[n] ?? s), ...(n === i ? p : {}) })) }));
  const move = (i: number, d: number) => { const a = [...scenes]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; story.update({ scenes: a }); setOpen(j); };

  return (
    <ContentPage title="Ana Sayfa" c={combine(hero, story)} sub="Sitenin ilk açılan sayfasındaki yazılar, video ve fotoğraflar.">
      <div className="space-y-6">
        <Tabs value={tab} onChange={setTab} items={[["hero", "Açılış ekranı"], ["story", "Kahve hikâyesi (5 sahne)"]]} />
        {tab === "hero" ? <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <div className="card space-y-4 lg:order-1">
            <Field label="Üstteki küçük yazı"><input className="field" value={h.eyebrow} onChange={(e) => setHero({ eyebrow: e.target.value })} /></Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Başlığın 1. satırı"><input className="field" value={h.line1} onChange={(e) => setHero({ line1: e.target.value })} /></Field>
              <Field label="Başlığın 2. satırı (italik)"><input className="field italic" value={h.line2} onChange={(e) => setHero({ line2: e.target.value })} /></Field>
            </div>
            <Field label="Başlığın altındaki yazı"><textarea className="field" value={h.subtitle} onChange={(e) => setHero({ subtitle: e.target.value })} /></Field>
            <Field label="Sayfa yüklenirken görünen yazı"><input className="field" value={h.loadingText} onChange={(e) => setHero({ loadingText: e.target.value })} /></Field>
            <div className="grid gap-4 md:grid-cols-2">
              <ImageField video label="Arka plan videosu (MP4)" value={h.video} onChange={(u) => setHero({ video: u })} />
              <ImageField label="Video açılana dek görünen fotoğraf" value={h.poster} onChange={(u) => setHero({ poster: u })} />
            </div>
          </div>
          <aside className="lg:sticky lg:top-24 lg:order-2" aria-label="Önizleme"><span className="label">Önizleme</span>
            <div className="relative flex aspect-[4/5] flex-col justify-end overflow-hidden rounded-2xl bg-espresso p-6 text-cream">
              {h.poster && <img src={mediaSrc(h.poster)} alt="" className="absolute inset-0 h-full w-full object-cover opacity-50" />}
              <div className="relative space-y-4"><p className="text-sm font-semibold uppercase tracking-wider">{h.eyebrow}</p><p className="font-serif text-4xl leading-tight">{h.line1}<br /><em className="text-caramel">{h.line2}</em></p><p>{h.subtitle}</p></div>
            </div></aside>
        </div> : <div className="space-y-4">
          <p className="opacity-80">Başlıkta italik görünmesini istediğiniz sözcüğü yıldız arasına yazın: *çekirdekle*</p>
          {scenes.map((s, i) => { const on = open === i; return (
            <article key={i} className="card !p-0">
              <div className="flex items-center gap-2 p-4">
                <button className="flex min-w-0 flex-1 items-center gap-4 rounded-xl text-left" aria-expanded={on} onClick={() => setOpen(on ? -1 : i)}>
                  <Thumb src={s.media} icon={Image} className="h-16 w-24" />
                  <span className="min-w-0 flex-1"><span className="block text-sm opacity-70">{i + 1}. sahne · {s.kicker}</span><span className="block truncate font-serif text-base"><Title text={s.title.replace(/\n/g, " ")} /></span></span>
                  <ChevronDown size={20} className={`shrink-0 transition ${on ? "rotate-180" : ""}`} />
                </button>
                <button className="btn-ghost btn-icon" disabled={!i} aria-label={`${i + 1}. sahne yukarı`} onClick={() => move(i, -1)}><ArrowUp size={18} /></button>
                <button className="btn-ghost btn-icon" disabled={i === scenes.length - 1} aria-label={`${i + 1}. sahne aşağı`} onClick={() => move(i, 1)}><ArrowDown size={18} /></button>
              </div>
              {on && <div className="space-y-4 border-t border-espresso/10 p-6 dark:border-cream/15">
                <Field label="Küçük başlık"><input className="field" value={s.kicker || ""} onChange={(e) => setScene(i, { kicker: e.target.value })} /></Field>
                <Field label="Başlık"><textarea className="field" rows={2} value={s.title} onChange={(e) => setScene(i, { title: e.target.value })} /></Field>
                <Field label="Kısa metin"><textarea className="field" value={s.text} onChange={(e) => setScene(i, { text: e.target.value })} /></Field>
                <ImageField label="Fotoğraf" value={s.media} onChange={(u) => setScene(i, { media: u })} />
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Düğme yazısı (isteğe bağlı)"><input className="field" value={s.ctaText || ""} onChange={(e) => setScene(i, { ctaText: e.target.value })} /></Field>
                  <Field label="Düğmenin açacağı adres"><input className="field" placeholder="#menu ya da https://…" value={s.ctaLink || ""} onChange={(e) => setScene(i, { ctaLink: e.target.value })} /></Field>
                </div>
              </div>}
            </article>
          ); })}
        </div>}
      </div>
    </ContentPage>
  );
}
