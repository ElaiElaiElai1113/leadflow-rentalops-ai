-- Only explicit conversions start onboarding. Preserve historical Closed rows.
alter table lf.cases drop constraint if exists cases_stage_check;
alter table lf.cases add constraint cases_stage_check
  check(stage in ('New','Contacted','Viewing','Application','Closed','Won'));
alter table lf.cases add column if not exists won_on date;
alter table lf.cases add column if not exists onboarding_id text unique;
