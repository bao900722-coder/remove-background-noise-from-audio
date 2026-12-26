-- trial_task settlement needs the entitlement actually reserved for each job,
-- recorded at job creation (tier row incl. pack tiers), so settlement never
-- infers access from the account's current plan.
ALTER TABLE cloud_jobs ADD COLUMN access TEXT;
