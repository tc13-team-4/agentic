-- Tells apart campaigns with the same title. Null when it was not recorded.
alter table doxa.campaigns add column location text;
