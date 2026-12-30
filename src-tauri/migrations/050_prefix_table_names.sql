-- Prefixes each table with the area it belongs to.
ALTER TABLE entries RENAME TO story_lorebook_entries;
ALTER TABLE characters RENAME TO story_characters;
ALTER TABLE locations RENAME TO story_locations;
ALTER TABLE items RENAME TO story_items;
ALTER TABLE chapters RENAME TO story_chapters;
ALTER TABLE branches RENAME TO story_branches;
ALTER TABLE checkpoints RENAME TO story_checkpoints;
ALTER TABLE time_anchors RENAME TO story_time_anchors;
ALTER TABLE style_reviews RENAME TO story_style_reviews;
ALTER TABLE world_state_changes RENAME TO story_world_state_changes;
ALTER TABLE world_state_snapshots RENAME TO story_world_state_snapshots;
ALTER TABLE kept_separate RENAME TO story_duplicate_dismissals;
ALTER TABLE embedded_images RENAME TO story_entry_images;
ALTER TABLE background_images RENAME TO story_backgrounds;
ALTER TABLE character_vault RENAME TO vault_characters;
ALTER TABLE lorebook_vault RENAME TO vault_lorebooks;
ALTER TABLE scenario_vault RENAME TO vault_scenarios;
ALTER TABLE preset_packs RENAME TO packs;

-- Unused since prompt packs replaced it.
DROP TABLE templates;
