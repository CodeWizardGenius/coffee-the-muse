import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useContent } from "../lib/useContent";
import { PublishBar } from "../components/PublishBar";
import { Field } from "../components/ui";
import { ImageField } from "../components/ImageField";
import type { HeroDoc, StoryDoc } from "../api/types";

const HERO: HeroDoc = { eyebrow: "", line1: "", line2: "", subtitle: "", loadingText: "Kahve hikâyemiz demleniyor…" };

export function HomePage() {
  const hero = useContent<HeroDoc>("hero", HERO);
  const story = useContent<StoryDoc>("story", { scenes: [] });
  const h = hero.data, scenes = story.data.scenes;
  const both = { status: hero.status, dirty: hero.dirty || story.dirty, loading: false, stale: hero.stale, message: hero.message || story.message, error: hero.error || story.error };
  const saveAll = () => { hero.save(); story.save(); };
  const publishAll = () => { hero.publish(); story.publish(); };
  const setScene = (i: number, p: object) => story.update({ scenes: scenes.map((s, n) => (n === i ? { ...s, ...p } : s)) });
  const move = (i: number, d: number) => { const a = [...scenes]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; story.update({ scenes: a }); };

  return (
    <div>
      <PublishBar {...both} onSave={saveAll} onPublish={publishAll} />
      <h1 className="mb-4 text-3xl">Ana sayfa</h1>
      <div className="card mb-6 space-y-4">
        <h2 className="text-xl">Hero</h2>
        <Field label="Üst küçük yazı"><input className="field" value={h.eyebrow} onChange={(e) => hero.update({ ...h, eyebrow: e.target.value })} /></Field>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Başlık 1. satır"><input className="field" value={h.line1} onChange={(e) => hero.update({ ...h, line1: e.target.value })} /></Field>
          <Field label="Başlık 2. satır (italik vurgulu)"><input className="field italic" value={h.line2} onChange={(e) => hero.update({ ...h, line2: e.target.value })} /></Field>
        </div>
        <Field label="Alt metin"><textarea className="field" value={h.subtitle} onChange={(e) => hero.update({ ...h, subtitle: e.target.value })} /></Field>
        <div className="grid gap-3 md:grid-cols-2">
          <ImageField label="Arka plan videosu" value={h.video} onChange={(u) => hero.update({ ...h, video: u })} />
          <ImageField label="Poster görseli" value={h.poster} onChange={(u) => hero.update({ ...h, poster: u })} />
        </div>
        <Field label="Yükleme ekranı metni"><input className="field" value={h.loadingText} onChange={(e) => hero.update({ ...h, loadingText: e.target.value })} /></Field>
        <ImageField label="Logo" value={h.logo} onChange={(u) => hero.update({ ...h, logo: u })} />
      </div>
      <div className="card space-y-4">
        <h2 className="text-xl">Hikâye sahneleri ({scenes.length}) — 3 ile 7 arası</h2>
        {scenes.map((s, i) => (
          <div key={s.id} className="space-y-3 rounded-xl border border-espresso/10 p-4">
            <div className="flex items-center gap-2"><b>Sahne {i + 1}</b>
              <button className="btn-ghost !px-3" onClick={() => move(i, -1)}><ArrowUp size={18} /></button>
              <button className="btn-ghost !px-3" onClick={() => move(i, 1)}><ArrowDown size={18} /></button>
              <button className="btn-ghost ml-auto !px-3" disabled={scenes.length <= 3} onClick={() => story.update({ scenes: scenes.filter((_, n) => n !== i) })}><Trash2 size={18} /></button></div>
            <Field label="Başlık"><input className="field" value={s.title} onChange={(e) => setScene(i, { title: e.target.value })} /></Field>
            <Field label="Kısa metin"><textarea className="field" value={s.text} onChange={(e) => setScene(i, { text: e.target.value })} /></Field>
            <ImageField label="Görsel / video" value={s.media} onChange={(u) => setScene(i, { media: u })} />
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Buton metni (isteğe bağlı)"><input className="field" value={s.ctaText || ""} onChange={(e) => setScene(i, { ctaText: e.target.value })} /></Field>
              <Field label="Buton linki"><input className="field" value={s.ctaLink || ""} onChange={(e) => setScene(i, { ctaLink: e.target.value })} /></Field>
            </div>
          </div>
        ))}
        <button className="btn-ghost" disabled={scenes.length >= 7} onClick={() => story.update({ scenes: [...scenes, { id: String(Date.now()), title: "", text: "" }] })}><Plus /> Sahne ekle</button>
        {scenes.length < 3 && <p className="text-amber-700">Yayınlamadan önce en az 3 sahne olmalı.</p>}
      </div>
    </div>
  );
}
