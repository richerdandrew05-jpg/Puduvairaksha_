-- Adds conflict protection and the last editor to parking_lots. Existing rows are kept.
ALTER TABLE parking_lots ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE parking_lots ADD COLUMN updated_by TEXT NOT NULL DEFAULT 'migration';
