create table if not exists rentalops.viewings (
 home_id integer references rentalops.homes, day_of_week int check (day_of_week between 1 and 7),
 starts time not null, primary key (home_id,day_of_week,starts)
);
alter table rentalops.viewings enable row level security;
