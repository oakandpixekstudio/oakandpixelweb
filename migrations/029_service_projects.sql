-- Each service is a package of named projects. Adding a project for a client
-- creates every project listed here. Editable in Settings > Services & Offerings.
alter table crm.services add column if not exists projects jsonb not null default '[]'::jsonb;

update crm.services set projects = '["Website Design & Build","Basic SEO Setup","Lead Capture (Contact Form & WhatsApp)","Hosting, Domain & SSL","Monthly Content Updates"]'::jsonb where lower(name) = 'signature plan' and projects = '[]'::jsonb;
update crm.services set projects = '["Website Design & Build","SEO Setup & Monthly Report","Campaign Landing Pages","Online Booking","Blog / CMS","Payment & CRM Integration","Lead Capture (Contact Form & WhatsApp)","Hosting, Domain & SSL","Monthly Content Updates"]'::jsonb where lower(name) = 'growth plan' and projects = '[]'::jsonb;
update crm.services set projects = '["Bespoke Website Design & Build","Interactive Sections & Animation","E-commerce / Client Portal","Advanced Integrations & Custom Features","SEO Setup & Monthly Report","Online Booking","Blog / CMS","Lead Capture (Contact Form & WhatsApp)","Hosting, Domain & SSL","Monthly Content Updates & Optimisation Review"]'::jsonb where lower(name) = 'premium plan' and projects = '[]'::jsonb;
update crm.services set projects = '["Clients, Contacts & Sales Pipeline","Projects, Tasks & Team Roles","Quotes, Invoices & Payment Tracking","Email, Templates & Reports","Branding & Secure Sign-in","Hosting, Updates & Support"]'::jsonb where lower(name) = 'crm plan' and projects = '[]'::jsonb;
update crm.services set projects = '["Website Scoping Call"]'::jsonb where lower(name) = 'website scoping call' and projects = '[]'::jsonb;
