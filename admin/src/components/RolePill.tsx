import { ChefHat, HandPlatter, PenLine, ShieldCheck, UserCog } from "lucide-react";
import type { Role } from "../api/types";
import { roleName, type WithRole } from "./nav";
import { Pill } from "./ui";

const ICONS = { admin: UserCog, editor: PenLine, waiter: HandPlatter, kitchen: ChefHat } satisfies Record<Role, unknown>;

/** Kişinin rolü. Sunucu rolleri göremeyene göndermez; rol gelmediyse etiket çıkmaz. */
export function RolePill({ of: u }: { of: WithRole }) {
  if (!u.role) return null;
  const Icon = u.super ? ShieldCheck : ICONS[u.role];
  return <Pill tone={u.super ? "info" : "role"}><Icon size={14} aria-hidden="true" /> {roleName(u)}</Pill>;
}
