-- The 5 euro off also works for people without Instagram: remember which sign-up uses it
ALTER TABLE updates_offers ADD COLUMN token TEXT;
