import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Download, ExternalLink, Printer } from "lucide-react";
import { api } from "../api/client";
import { Chip, Field, PageHead, Tabs } from "../components/ui";
import { menuUrl, qrCode, saveQr, tableUrl } from "../lib/qr";
import type { PosState } from "../api/types";

const MAX_TABLE = 99; // site daha büyük numarayı tanımaz
const SAVED = "muse-qr-tables";
interface CardData { id: string; title: string; number?: number; url: string }

const readSaved = (): [string, string] | null => { try { const v = JSON.parse(localStorage.getItem(SAVED) || ""); return Array.isArray(v) && v.length === 2 ? [String(v[0]), String(v[1])] : null; } catch { return null; } };

/** Sitedeki menüyü açan QR kartları. QR yalnızca adresi taşır; menü değişince yeniden basmak gerekmez. */
export function QrPage() {
  const [tab, setTab] = useState<"tables" | "menu">("tables");
  const [range, setRange] = useState<[string, string]>(() => readSaved() ?? ["1", "10"]);
  const [size, setSize] = useState({ tables: "small", menu: "big" });
  const big = size[tab] === "big";

  // İlk açılışta kasadaki masa sayısı kadar kart hazır gelsin (paket servis masa değildir)
  useEffect(() => {
    if (readSaved()) return;
    let live = true;
    api.pos<PosState>("state").then((s) => {
      const n = s.tables.filter((t) => !/paket/i.test(`${t.area} ${t.name}`)).length;
      if (live && n) setRange(["1", String(Math.min(n, MAX_TABLE))]);
    }).catch(() => {}); // bağlantı yoksa 1-10 kalır
    return () => { live = false; };
  }, []);
  const change = (v: [string, string]) => { setRange(v); localStorage.setItem(SAVED, JSON.stringify(v)); };

  const [from, to] = range.map(Number);
  const valid = [from, to].every((n) => Number.isInteger(n) && n >= 1 && n <= MAX_TABLE) && from <= to;
  const cards = useMemo<CardData[]>(() => tab === "menu" ? [{ id: "menu", title: "Menümüz", url: menuUrl() }]
    : valid ? Array.from({ length: to - from + 1 }, (_, i) => ({ id: `masa-${from + i}`, title: "Masa", number: from + i, url: tableUrl(from + i) })) : [], [tab, from, to, valid]);

  // Genel menünün küçük kartından bir sayfaya dört tane çıkar
  const sheet = tab === "menu" && !big ? [0, 1, 2, 3].map(() => cards[0]) : cards;
  const perPage = big ? 1 : 4;
  const pages = Array.from({ length: Math.ceil(sheet.length / perPage) }, (_, i) => sheet.slice(i * perPage, (i + 1) * perPage));

  return (
    <div className="space-y-5 pt-6">
      <PageHead title="Menü QR Kodları" sub="Müşteri telefonunun kamerasıyla okutur, menü açılır. Menüyü değiştirince yeniden basmanız gerekmez.">
        <button className="btn-primary" disabled={!pages.length} onClick={() => window.print()}><Printer size={18} /> Yazdır ({pages.length} sayfa)</button>
      </PageHead>
      <Tabs value={tab} onChange={setTab} items={[["tables", "Masalar için"], ["menu", "Genel menü"]]} />

      <div className="card flex flex-wrap items-end gap-x-6 gap-y-4">
        {tab === "tables" && <div className="flex gap-3">
          {(["İlk masa", "Son masa"] as const).map((label, i) => (
            <div key={label} className="w-28"><Field label={label}><input className="field" type="number" min={1} max={MAX_TABLE} value={range[i]} onChange={(e) => change(i ? [range[0], e.target.value] : [e.target.value, range[1]])} /></Field></div>
          ))}
        </div>}
        <div><span className="label">Kart boyu</span><div className="flex flex-wrap gap-2">
          <Chip on={!big} onClick={() => setSize({ ...size, [tab]: "small" })}>Küçük · A4'e 4 kart</Chip>
          <Chip on={big} onClick={() => setSize({ ...size, [tab]: "big" })}>Büyük · A4'e 1 kart</Chip>
        </div></div>
        <p className="min-w-[16rem] flex-1 text-sm opacity-80">{tab === "tables"
          ? "Her masanın kodu ayrıdır: müşteri menüyü ve Muse Kart'ını açar, garson çağırınca bildirimde kartın üstündeki masa numarası görünür."
          : "Masa numarası taşımaz. Kapıya, vitrine, kasaya ya da Instagram'a uygundur."} Yazdırırken ölçeği %100 bırakın.</p>
      </div>
      {!valid && tab === "tables" && <p role="alert" className="font-semibold text-red-600 dark:text-red-400">Masa numaraları 1 ile {MAX_TABLE} arasında olmalı ve ilk masa sondan büyük olmamalı.</p>}

      <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-5">
        {cards.map((c) => { const name = c.number ? `Masa ${c.number}` : "Genel menü"; return (
          <article key={c.id}>
            <QrCard {...c} className="w-full rounded-lg shadow-md" />
            <div className="mt-2 flex gap-2">
              <button className="btn-ghost flex-1 !px-2 text-sm" onClick={() => saveQr(c.url, `muse-qr-${c.id}`)} aria-label={`${name} QR kodunu resim olarak kaydet`}><Download size={18} /> Resim</button>
              <a className="btn-ghost flex-1 !px-2 text-sm" href={c.url} target="_blank" rel="noreferrer" aria-label={`${name} bağlantısını tarayıcıda aç`}><ExternalLink size={18} /> Aç</a>
            </div>
          </article>); })}
      </div>

      {createPortal(<section className="print-qr" aria-hidden="true">
        <style>{"@page { size: A4 portrait; margin: 0; }"}</style>
        {pages.map((p, i) => <div key={i} className={`print-qr-page ${big ? "print-qr-big" : ""}`}>{p.map((c, n) => <QrCard key={n} {...c} />)}</div>)}
      </section>, document.body)}
    </div>
  );
}

/** A6 kart (105 × 148 mm); büyüğü aynı oranla A4'ü doldurur. */
function QrCard({ title, number, url, className }: CardData & { className?: string }) {
  const qr = useMemo(() => qrCode(url), [url]);
  const text = (y: number, fontSize: number, children: React.ReactNode, props: React.SVGProps<SVGTextElement> = {}) => <text x={52.5} y={y} fontSize={fontSize} textAnchor="middle" fill="#1E1410" {...props}>{children}</text>;
  return (
    <svg viewBox="0 0 105 148" className={className} role="img" aria-label={`${title}${number ? ` ${number}` : ""} QR kartı`}>
      <rect width={105} height={148} fill="#FFFDF8" />
      <rect x={6} y={6} width={93} height={136} fill="none" stroke="#1E1410" strokeOpacity={0.25} strokeWidth={0.2} />
      <svg x={45} y={11} width={15} height={15} viewBox="76 76 370 370">
        <path d="M350 268h20a47 47 0 0 1 0 94h-36" fill="none" stroke="#1E1410" strokeWidth={32} strokeLinecap="round" />
        <path d="M101 208h40l87 104 87-104h40v90a127 127 0 0 1-254 0Z" fill="#1E1410" stroke="#1E1410" strokeWidth={22} strokeLinejoin="round" />
        <path d="M228 86Q241.1 154.9 310 168Q241.1 181.1 228 250Q214.9 181.1 146 168Q214.9 154.9 228 86Z" fill="#E08A4B" />
      </svg>
      {text(31, 2.4, "COFFEE", { letterSpacing: 0.8, fontWeight: 600, fill: "#8A5526" })}
      {text(37.5, 6.4, "The Muse", { className: "font-serif" })}
      {text(53, 12.5, <>{title}{number && <tspan fill="#A8652F"> {number}</tspan>}</>, { className: "font-serif" })}
      <rect x={25} y={59} width={55} height={55} fill="#fff" stroke="#1E1410" strokeOpacity={0.2} strokeWidth={0.2} />
      <svg x={25} y={59} width={55} height={55} viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges"><path d={qr.path} fill="#1E1410" /></svg>
      {text(122.5, 4, "MENÜ İÇİN OKUTUN", { fontWeight: 600, letterSpacing: 0.3 })}
      {text(128, 3.2, "Telefonunuzun kamerasını karekoda tutun")}
      {text(137, 2.4, "MURATLI · TEKİRDAĞ", { letterSpacing: 0.5, fontWeight: 600, fill: "#8A5526" })}
    </svg>
  );
}
