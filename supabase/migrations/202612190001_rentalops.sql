create schema if not exists rentalops;
create table if not exists rentalops.homes (
 id int primary key, name text unique not null, area text not null,
 rent integer not null check (rent > 0), beds integer not null, sqm integer not null,
 pets boolean not null, parking boolean not null, available boolean not null,
 lease integer not null, notes text not null
);
create table if not exists rentalops.leads (
 reference text primary key, home_id int not null references rentalops.homes,
 tenant text not null, email text not null, created timestamptz default now(),
 unique (home_id, email)
);
alter table rentalops.homes enable row level security;
alter table rentalops.leads enable row level security;
revoke all on schema rentalops from public;
