"use client";

import { usePersisted } from "./settings-store";

/** The services you sell, set under Settings → Services & Offerings. Forms across the CRM pick from this one list. */
export type Service = { id: string; name: string; description: string; setup: number; monthly: number; active: boolean; projects: string[] };

export const DEFAULT_SERVICES: Service[] = [
  { id: "s1", name: "Signature Plan", description: "Custom website up to 5 pages, mobile responsive, contact forms, basic SEO, hosting and 2 monthly content updates.", setup: 12500, monthly: 1800, active: true, projects: ["Website Design & Build", "Basic SEO Setup", "Lead Capture (Contact Form & WhatsApp)", "Hosting, Domain & SSL", "Monthly Content Updates"] },
  { id: "s2", name: "Growth Plan", description: "Up to 10 pages, landing pages, online booking, blog or CMS, integrations, monthly SEO report and priority support.", setup: 25000, monthly: 3200, active: true, projects: ["Website Design & Build", "SEO Setup & Monthly Report", "Campaign Landing Pages", "Online Booking", "Blog / CMS", "Payment & CRM Integration", "Lead Capture (Contact Form & WhatsApp)", "Hosting, Domain & SSL", "Monthly Content Updates"] },
  { id: "s3", name: "Premium Plan", description: "Fully bespoke design, advanced animation, e-commerce or client portal, unlimited updates and a dedicated account lead.", setup: 55000, monthly: 6500, active: true, projects: ["Bespoke Website Design & Build", "Interactive Sections & Animation", "E-commerce / Client Portal", "Advanced Integrations & Custom Features", "SEO Setup & Monthly Report", "Online Booking", "Blog / CMS", "Lead Capture (Contact Form & WhatsApp)", "Hosting, Domain & SSL", "Monthly Content Updates & Optimisation Review"] },
  { id: "s4", name: "Website Scoping Call", description: "A free conversation to match the right plan to the business.", setup: 0, monthly: 0, active: true, projects: ["Website Scoping Call"] },
];

export function useServices() {
  const [services] = usePersisted<Service[]>("services", DEFAULT_SERVICES);
  return services;
}

/** The services switched on under "Offered". */
export function useOfferedServices() {
  return useServices().filter(s => s.active);
}

/** Find a service by name. */
export const serviceNamed = (services: Service[], name: string) => services.find(s => s.name === name);

/** The projects a package creates. Falls back to the built-in list, then to the service's own name. */
export const projectsOf = (service: Service) =>
  service.projects?.length ? service.projects : DEFAULT_SERVICES.find(s => s.name === service.name)?.projects ?? [service.name];

/** Names of the offered services, for the Service filters. */
export const useServiceNames = () => useOfferedServices().map(s => s.name);
