-- appearance.readerFontScale held a free number and is now one of four keys. Boot parses the whole
-- blob and stops at the recovery screen on any other value, so the retype alone would stop every
-- database that stored a number. A number maps by its multiplier, anything else present becomes
-- 'md', and an absent key stays absent for boot to default. Each guard keeps json_valid first:
-- json_type and json_extract raise on a blob nested past SQLite's parser depth, where json_valid
-- returns 0, and one raise aborts migrate() at boot. One statement a chunk: Android prepares a
-- chunk as one.
UPDATE app_settings
SET appearance = json_set(
	appearance,
	'$.readerFontScale',
	CASE
		WHEN json_type(appearance, '$.readerFontScale') NOT IN ('integer', 'real') THEN 'md'
		WHEN json_extract(appearance, '$.readerFontScale') = 1 THEN 'md'
		WHEN json_extract(appearance, '$.readerFontScale') = 0.85 THEN 'sm'
		WHEN json_extract(appearance, '$.readerFontScale') = 1.2 THEN 'lg'
		WHEN json_extract(appearance, '$.readerFontScale') = 1.4 THEN 'xl'
		ELSE 'md'
	END
)
WHERE appearance IS NOT NULL
	AND json_valid(appearance)
	AND json_type(appearance) = 'object'
	AND json_type(appearance, '$.readerFontScale') IS NOT NULL
	AND (
		json_type(appearance, '$.readerFontScale') <> 'text'
		OR json_extract(appearance, '$.readerFontScale') NOT IN ('sm', 'md', 'lg', 'xl')
	);
