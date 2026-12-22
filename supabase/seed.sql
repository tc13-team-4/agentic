-- Demo identities require the Auth Admin API. Run pnpm seed after migrations.
insert into doxa.departments(name) values ('Sales') on conflict do nothing;
