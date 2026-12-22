-- Searchable evidence derived from stored CVs: redacted passages with their
-- page, section and highlight boxes, and one embedding per passage. Built by
-- `doxa-api index`, read only by Axum after its own access checks. Derived
-- data never leaves the database.

-- One row per indexed CV. `pipeline` names the extraction and redaction rules
-- and the embedder, so a rule change reindexes an unchanged file.
create table doxa.evidence_documents (
  document_id uuid primary key references doxa.application_documents(id),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  pipeline text not null check (pipeline ~ '^[a-z0-9.:/_-]{1,80}$'),
  status text not null check (status in ('indexed', 'no_text', 'failed')),
  passages integer not null default 0 check (passages >= 0),
  -- Passages left out because redaction could not be verified.
  withheld integer not null default 0 check (withheld >= 0),
  indexed_at timestamptz not null default now()
);

create table doxa.evidence_passages (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references doxa.evidence_documents(document_id) on delete cascade,
  ordinal integer not null check (ordinal >= 0),
  page integer not null check (page > 0),
  section text not null check (section in ('experience', 'training', 'projects', 'skills', 'other')),
  -- Redacted text. `search_text` is the same, lower case without accents.
  content text not null check (length(content) between 1 and 2000),
  search_text text not null,
  -- [[x0, y0, x1, y1], ...] in PDF points from the top left of the page.
  boxes jsonb not null check (jsonb_typeof(boxes) = 'array'),
  page_width real not null check (page_width > 0),
  page_height real not null check (page_height > 0),
  embedder text not null check (embedder ~ '^[a-z0-9.:/_-]{1,40}$'),
  -- Unit length, so a dot product is the cosine similarity.
  embedding real[] not null check (cardinality(embedding) = 1024),
  unique (document_id, ordinal)
);

-- Used where pgvector is missing, as in the local portable Postgres.
create function doxa.evidence_similarity(a real[], b real[]) returns double precision
language sql immutable strict parallel safe set search_path = '' as $$
  select sum(x::double precision * y) from unnest(a, b) as t(x, y)
$$;

-- Supabase and CI have pgvector: keep a vector copy with a cosine index.
do $$
begin
  if exists (select from pg_available_extensions where name = 'vector') then
    create schema if not exists extensions;
    create extension if not exists vector with schema extensions;
    alter table doxa.evidence_passages add column vector extensions.vector(1024)
      generated always as (extensions.array_to_vector(embedding, 1024, true)) stored;
    create index evidence_passages_vector on doxa.evidence_passages
      using hnsw (vector extensions.vector_cosine_ops);
  end if;
end
$$;

revoke all on doxa.evidence_documents, doxa.evidence_passages from public, anon, authenticated;
revoke all on function doxa.evidence_similarity(real[], real[]) from public, anon, authenticated;
