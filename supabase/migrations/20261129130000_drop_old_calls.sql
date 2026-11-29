-- Стара реалізація дзвінків замінена на call_signals. Єдиний дозволений DROP (виняток із AGENTS.md п.5).
drop function if exists public.rpc_create_call(uuid, text);
drop function if exists public.rpc_update_call_status(uuid, text, timestamptz, timestamptz);
drop table if exists public.calls cascade;