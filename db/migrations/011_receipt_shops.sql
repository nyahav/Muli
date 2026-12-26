-- Shops whose receipts can be read, though their prices aren't loaded yet. Without branches they don't show in the settings.
insert into chains values ('7290873255550', 'טיב טעם') on conflict (id) do nothing;
