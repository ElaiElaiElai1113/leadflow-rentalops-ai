-- The same inquiry can reserve the same time again after cancellation.
alter table lf.calendar add column if not exists booking_id uuid not null default gen_random_uuid();
create unique index if not exists calendar_booking_id on lf.calendar(booking_id);
-- Recover any unprocessed reservations from an older demo. Old unbound jobs
-- cannot issue invitations and will finish as superseded.
insert into lf.jobs(reference,kind,dedup)
select reference,'calendar','booking-' || booking_id::text from lf.calendar
where title is null on conflict (dedup) do nothing;

