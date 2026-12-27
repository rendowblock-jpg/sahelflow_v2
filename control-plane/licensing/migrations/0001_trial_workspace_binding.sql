-- Bind each trial entitlement to its original workspace_id and installation_id
-- so one device cannot mint multiple workspace IDs to multiply backup quotas (P2-CP).
ALTER TABLE trial_entitlement ADD COLUMN workspace_id TEXT;
ALTER TABLE trial_entitlement ADD COLUMN installation_id TEXT;
