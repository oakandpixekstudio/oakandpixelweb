"use client";

import { usePersisted } from "./settings-store";

/** The services you sell, set under Settings → Services & Offerings. Forms across the CRM pick from this one list. */
export type Service = { id: string; name: string; description: string; setup: number; monthly: number; active: boolean };

export const DEFAULT_SERVICES: Service[] = [
  { id: "s1", name: "Signature Plan", description: "Custom website up to 5 pages, mobile responsive, contact forms, basic SEO, hosting and 2 monthly content updates.", setup: 12500, monthly: 1800, active: true },
  { id: "s2", name: "Growth Plan", description: "Up to 10 pages, landing pages, online booking, blog or CMS, integrations, monthly SEO report and priority support.", setup: 25000, monthly: 3200, active: true },
  { id: "s3", name: "Premium Plan", description: "Fully bespoke design, advanced animation, e-commerce or client portal, unlimited updates and a dedicated account lead.", setup: 55000, monthly: 6500, active: true },
  { id: "s4", name: "Website Scoping Call", description: "A free conversation to match the right plan to the business.", setup: 0, monthly: 0, active: true },
];

export function useServices() {
  const [services] = usePersisted<Service[]>("services", DEFAULT_SERVICES);
  return services;
}

/** The services switched on under "Offered". */
export function useOfferedServices() {
  return useServices().filter(s => s.active);
}
