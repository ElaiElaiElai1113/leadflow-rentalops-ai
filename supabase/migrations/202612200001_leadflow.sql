create schema if not exists lf;
revoke all on schema lf from public;

create table if not exists lf.cases (
 reference text primary key references rentalops.leads on delete cascade,
 preferences jsonb not null, request text not null,
 stage text not null default 'New' check(stage in ('New','Contacted','Viewing','Application','Closed')),
 agent text, summary text, model text, draft text, approved timestamptz,
 replied boolean not null default false, due timestamptz, reminder text,
 updated timestamptz not null default now()
);
create table if not exists lf.jobs (
 id bigint generated always as identity primary key,
 reference text references lf.cases on delete cascade,
 kind text not null, dedup text unique,
 state text not null default 'queued' check(state in ('queued','running','done','failed')),
 attempts int not null default 0, ready timestamptz not null default now(),
 created timestamptz not null default now(), finished timestamptz,
 error text, output jsonb, simulate boolean not null default false
);
create index if not exists jobs_ready on lf.jobs(ready,id) where state in ('queued','running');
create table if not exists lf.activity (
 id bigint generated always as identity primary key, reference text references lf.cases on delete cascade,
 message text not null, created timestamptz not null default now()
);
create table if not exists lf.contacts (email text primary key, tenant text not null);
create table if not exists lf.deals (
 reference text primary key references lf.cases on delete cascade, email text references lf.contacts,
 stage text not null, agent text, synced timestamptz default now()
);
create table if not exists lf.calendar (
 reference text primary key references lf.cases on delete cascade, home_id int not null, agent text not null,
 slot timestamptz not null, title text, unique(home_id,slot), unique(agent,slot)
);
create table if not exists lf.messages (
 id bigint generated always as identity primary key, reference text references lf.cases on delete cascade,
 channel text not null, recipient text not null, body text not null, created timestamptz default now()
);
-- Previously confirmed demo leads are safe to import once.
with missing as (
 insert into lf.cases(reference,preferences,request)
 select reference,'{}','Details' from rentalops.leads on conflict do nothing returning reference
)
insert into lf.jobs(reference,kind) select reference,'intake' from missing;

