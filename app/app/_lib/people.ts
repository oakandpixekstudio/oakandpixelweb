"use client";

import { usePersisted } from "./settings-store";

/** The people who work in the workspace, set under Settings → People & Access. */
export type Member = { id: string; name: string; email: string; role: string; status: "Active" | "Invited" | "Disabled"; last: string };
export const DEFAULT_MEMBERS: Member[] = [
  { id: "m1", name: "Oak & Pixel Admin", email: "info@oakandpixel.co.za", role: "Owner", status: "Active", last: "Today" },
  { id: "m2", name: "Lerato Maseko", email: "lerato@oakandpixel.co.za", role: "Manager", status: "Active", last: "Today" },
  { id: "m3", name: "Thandi Moyo", email: "thandi@oakandpixel.co.za", role: "Member", status: "Active", last: "Yesterday" },
  { id: "m4", name: "Sizwe Dlamini", email: "sizwe@oakandpixel.co.za", role: "Member", status: "Active", last: "2 days ago" },
  { id: "m5", name: "Naledi Bhengu", email: "naledi@oakandpixel.co.za", role: "Viewer", status: "Invited", last: "Never" },
];

/** "Oak & Pixel Admin" → "OP". Words that do not start with a letter (like "&") are skipped. */
export const initialsOf = (name: string) => name.split(/\s+/).filter(w => /^\p{L}/u.test(w)).slice(0, 2).map(p => p[0].toUpperCase()).join("") || "?";

/** Everyone in the system, whether or not they are active yet. */
export function useMembers() {
  const [members] = usePersisted<Member[]>("members", DEFAULT_MEMBERS);
  return members;
}

/** The people who can be given work: the active members. */
export const useActiveMembers = () => useMembers().filter(m => m.status === "Active");
