export type Role = "admin" | "editor";
export interface User { id: string; email: string; name: string; role: Role; active?: boolean; hasPassword?: boolean; created_at?: number }

export interface Category { id: string; name: string; title?: string; accent?: string; short?: string; description?: string; order: number }
export interface MenuItem {
  id: string; category: string; name: string; portion?: string; description?: string;
  price: number | null; temperature?: "sicak" | "soguk" | "tatli"; signature?: boolean;
  allergens: string[]; available: boolean; featured?: boolean; featuredOrder?: number;
  image?: string; imageLarge?: string;
  sizes?: { name: "Small" | "Medium" | "Large"; price: number | null }[];
  tags?: string[];
}
export interface MenuDoc { updated?: string; currency?: string; note?: string; categories: Category[]; items: MenuItem[] }

export interface DayHours { open: string; close: string; closed?: boolean }
export interface SpecialDay { date: string; label: string; closed: boolean; open?: string; close?: string }
export interface SiteDoc {
  name: string; description: string; phone: string; whatsapp: string; email?: string; instagram: string;
  googleMapsUrl: string; address: { full: string; [k: string]: string };
  hours: Record<string, DayHours>; specialDays?: SpecialDay[];
  coordinates?: { latitude: number; longitude: number }; [k: string]: unknown;
}
export interface Announcement { id: string; title: string; text: string; image?: string; start?: string; end?: string; banner: boolean; active: boolean }
export interface AnnouncementsDoc { items: Announcement[] }
export interface GalleryPhoto { id: string; src: string; alt: string; visible: boolean }
export interface GalleryDoc { items: GalleryPhoto[] }
export interface HeroDoc { eyebrow: string; line1: string; line2: string; subtitle: string; video?: string; poster?: string; loadingText: string; logo?: string }
export interface Scene { id: string; title: string; text: string; media?: string; ctaText?: string; ctaLink?: string }
export interface StoryDoc { scenes: Scene[] }
export interface SeoDoc { title: string; description: string; ogImage?: string }
export interface MaintenanceDoc { enabled: boolean }

export type ContentStatus = "draft" | "published" | "modified";
export interface ContentRecord<T> { key: string; status: ContentStatus; draft: T | null; published: T | null; updated_at: number; updated_by: string }
export interface AuditRow { id: number; ts: number; user_id: string; user_name: string; action: string; target: string; detail: string }
export interface TrashRow { id: string; collection: string; label: string; payload: unknown; deleted_at: number; deleted_by: string }
export interface GReview { id: string; author: string; rating: number; text: string; time: string; reply: { text: string; time: string } | null }
