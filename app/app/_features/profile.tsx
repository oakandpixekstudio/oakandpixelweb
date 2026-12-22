"use client";

import { signOut } from "@/_lib/sign-out";
import Link from "next/link";
import { useTheme } from "next-themes";
import { ExternalLink, LogOut, Settings } from "lucide-react";
import { PageHero, Panel } from "@/_components/shared";
import { useDemoData } from "@/_providers/demo-data-provider";
import { usePersisted } from "@/_lib/settings-store";
import { DEFAULT_MEMBERS, type Member } from "@/_features/settings-people";

export function ProfileView() {
  const { resolvedTheme, setTheme } = useTheme();
  const { live } = useDemoData();
  // The shared sign-in has no per-person identity, so the profile shows the first active person on the team.
  const [members] = usePersisted<Member[]>("members", DEFAULT_MEMBERS);
  const [org] = usePersisted<{ name?: string; phone?: string }>("organisation", {});
  const me = members.find(m => m.status === "Active") ?? members[0];
  const name = me?.name || "Oak & Pixel Admin", role = me?.role || "Owner", orgName = org.name || "Oak & Pixel Studio";
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join("") || "OP";
  return <>
    <PageHero eyebrow="Account" title="My profile" subtitle="Your details and personal preferences for this workspace."/>
    <div className="profile-grid">
      <div className="grid" style={{ alignContent: "start" }}>
        <section className="panel profile-card">
          <span className="big-avatar">{initials}</span>
          <div><h2>{name}</h2><small>{role} · {orgName}</small></div>
        </section>
        <Panel title="Details">
          <div className="kv"><span>Name</span><b>{name}</b></div>
          <div className="kv"><span>Role</span><b>{role}</b></div>
          <div className="kv"><span>Email</span><b>{me?.email || "info@oakandpixel.co.za"}</b></div>
          <div className="kv"><span>Phone</span><b>{org.phone || "+27 (75) 089 0614"}</b></div>
          <p style={{ color: "var(--muted)", fontSize: 12, margin: "14px 0 0" }}>{live ? "" : "Demonstration profile. "}Individual accounts arrive with real sign-in.</p>
        </Panel>
      </div>
      <div className="grid" style={{ alignContent: "start" }}>
        <Panel title="Preferences">
          <div className="kv"><span>Theme</span>
            <span className="theme-toggle" role="group" aria-label="Colour theme">
              <button type="button" className={resolvedTheme !== "dark" ? "on" : ""} onClick={() => setTheme("light")}>Light</button>
              <button type="button" className={resolvedTheme === "dark" ? "on" : ""} onClick={() => setTheme("dark")}>Dark</button>
            </span>
          </div>
          <div className="kv"><span>Timezone</span><b>(GMT+02:00) Africa/Johannesburg</b></div>
          <div className="kv"><span>Language</span><b>English (South Africa)</b></div>
        </Panel>
        <Panel title="Quick links">
          <div style={{ display: "grid", gap: 10 }}>
            <Link href="/settings" className="button"><Settings size={16}/>Workspace settings</Link>
            <a href="https://www.oakandpixel.co.za" target="_blank" rel="noopener noreferrer" className="button"><ExternalLink size={16}/>View website</a>
            <button type="button" className="button" onClick={() => void signOut()}><LogOut size={16}/>Sign out</button>
          </div>
        </Panel>
      </div>
    </div>
  </>;
}
