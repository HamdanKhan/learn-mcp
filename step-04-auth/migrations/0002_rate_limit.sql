-- Rate-limit counters for Better Auth (security review, step 04).
-- Generated with npx auth generate after adding rateLimit: { storage: "database" }.
create table "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);
